/**
 * The tutorial's fake server and fake browser storage.
 *
 * While a lesson runs, every request the app makes to `/api/...` is answered
 * here, in the browser, from dummy data held in memory. Nothing reaches the
 * real API except the learner's own tutorial progress (PASSTHROUGH). Writes
 * change the in-memory copy only, so the real screens behave as if the save
 * worked, and the whole copy is thrown away when the lesson ends.
 *
 * TMS screens also keep data in the browser's own storage: the Strategic Goal
 * Tracker, DCT, Meeting Tracker, Org Chart and Job Role read and write
 * `localStorage` first and sync to the server after, retrying failed saves
 * later. So during a lesson `localStorage` is swapped for an in-memory copy
 * seeded with dummy data too. Nothing a lesson writes lands in the real
 * storage, so nothing can be synced to the real server once the lesson ends.
 *
 * Four layers keep real records safe, and each one alone is enough for
 * server writes:
 *   1. `fetch`, `XMLHttpRequest` and `sendBeacon` are replaced, so requests
 *      are answered locally instead of being sent.
 *   2. `localStorage` reads and writes go to an in-memory copy.
 *   3. The `tms_tutorial` cookie is set for the whole lesson. Cookies ride on
 *      every request the browser makes, however a screen makes it.
 *   4. The server refuses any write that carries that cookie
 *      (api-server `middlewares/tutorial.ts`).
 */
import type { SandboxRequest } from "./types";
import { Routes, type SandboxContext, type SandboxResponse, type Json } from "./sandbox-kit";
import { registerFixtures, strategicSeed } from "./fixtures";

export const TUTORIAL_COOKIE = "tms_tutorial";

/** Calls that still go to the real server: only the learner's own tutorial progress. */
const PASSTHROUGH: { method: string; path: RegExp }[] = [
  { method: "GET", path: /^\/api\/tutorial\// },
  { method: "POST", path: /^\/api\/tutorial\// },
  { method: "GET", path: /^\/api\/app-version$/ },
];

export type { SandboxResponse };

export interface SandboxHooks {
  /** Return a refusal to make the fake server answer with that error instead. */
  before?: (req: SandboxRequest) => SandboxResponse | null;
  after?: (req: SandboxRequest, res: SandboxResponse) => void;
}

/** What the sandbox saw. Read by the automated lesson test through `window`. */
export interface SandboxLog {
  handled: string[];
  unknown: string[];
  blocked: string[];
}

class FakeServer {
  routes = new Routes();
  ctx: SandboxContext;
  constructor(user: Json, seed: Record<string, unknown>) {
    const userName = [user.firstName, user.lastName].filter(Boolean).join(" ") || String(user.email ?? "You");
    this.ctx = { user, userName };
    registerFixtures(this.routes, this.ctx, seed);
  }
  handle(req: SandboxRequest): SandboxResponse | null {
    return this.routes.handle(req);
  }
}

// ─── Installing over the browser's own network calls ────────────────────────

let server: FakeServer | null = null;
let hooks: SandboxHooks = {};
let originalFetch: typeof window.fetch | null = null;
let originalXhrOpen: typeof XMLHttpRequest.prototype.open | null = null;
let originalXhrSend: typeof XMLHttpRequest.prototype.send | null = null;
let originalBeacon: typeof navigator.sendBeacon | null = null;
export const sandboxLog: SandboxLog = { handled: [], unknown: [], blocked: [] };

export function isSandboxInstalled(): boolean {
  return server !== null;
}

function isApi(url: URL): boolean {
  return url.origin === window.location.origin && url.pathname.startsWith("/api/");
}

function parseBody(raw: unknown): Json | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : { value: parsed };
    } catch {
      return { raw };
    }
  }
  // File uploads and other non-JSON bodies: record that something was sent,
  // never what (the dummy server does not keep files).
  return { nonJsonBody: true };
}

function jsonResponse(res: SandboxResponse): Response {
  if (res.status === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(res.body), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}

async function answer(method: string, url: URL, rawBody: unknown): Promise<Response> {
  const req: SandboxRequest = {
    method,
    path: url.pathname.replace(/\/+$/, ""),
    query: url.searchParams,
    body: parseBody(rawBody),
  };
  const label = `${method} ${req.path}`;
  // A short pause so loading states show, as they do against the real API.
  await new Promise((r) => setTimeout(r, 80));
  const refusal = hooks.before?.(req) ?? null;
  if (refusal) {
    sandboxLog.blocked.push(label);
    return jsonResponse(refusal);
  }
  const handled = server?.handle(req) ?? null;
  const res: SandboxResponse =
    handled ??
    (method === "GET"
      ? { status: 404, body: { error: "This screen does not have tutorial data yet." } }
      : {
          status: 403,
          body: { error: "Tutorial mode: this action is not part of the lesson, so nothing happened." },
        });
  (handled ? sandboxLog.handled : sandboxLog.unknown).push(label);
  hooks.after?.(req, res);
  return jsonResponse(res);
}

/**
 * `storage` adds raw values to the lesson's fake browser storage, e.g. to
 * mark today's due task reminder as already shown.
 */
export function installSandbox(user: Json, nextHooks: SandboxHooks, storage: Record<string, string> = {}): void {
  // Fresh dummy data for every lesson run.
  const seed = strategicSeed(String(user.id));
  server = new FakeServer(user, seed);
  hooks = nextHooks;
  sandboxLog.handled = [];
  sandboxLog.unknown = [];
  sandboxLog.blocked = [];
  (window as unknown as { __tmsTutorialSandbox?: SandboxLog }).__tmsTutorialSandbox = sandboxLog;
  installStorage(seed, storage);
  if (originalFetch) return;

  originalFetch = window.fetch;
  const passthroughFetch = originalFetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.href);
    if (!server || !isApi(url)) return passthroughFetch(input, init);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/\/+$/, "");
    if (PASSTHROUGH.some((p) => p.method === method && p.path.test(path))) {
      return passthroughFetch(input, init);
    }
    const body = init?.body ?? (request && method !== "GET" ? await request.clone().text() : null);
    return answer(method, url, body);
  };

  // Nothing in TMS uses XHR or beacons for /api today. If a screen ever
  // does, the request fails here instead of reaching the real server.
  originalXhrOpen = XMLHttpRequest.prototype.open;
  originalXhrSend = XMLHttpRequest.prototype.send;
  const open = originalXhrOpen;
  const send = originalXhrSend;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    (this as unknown as { __tutorialUrl?: URL }).__tutorialUrl = new URL(String(url), window.location.href);
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const url = (this as unknown as { __tutorialUrl?: URL }).__tutorialUrl;
    if (server && url && isApi(url)) {
      sandboxLog.blocked.push(`XHR ${url.pathname}`);
      setTimeout(() => this.dispatchEvent(new ProgressEvent("error")), 0);
      return;
    }
    return send.call(this, body);
  };
  if (navigator.sendBeacon) {
    originalBeacon = navigator.sendBeacon.bind(navigator);
    const beacon = originalBeacon;
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      if (server && isApi(new URL(String(url), window.location.href))) {
        sandboxLog.blocked.push(`beacon ${String(url)}`);
        return false;
      }
      return beacon(url, data);
    };
  }
}

export function uninstallSandbox(): void {
  server = null;
  hooks = {};
  uninstallStorage();
  if (originalFetch) window.fetch = originalFetch;
  if (originalXhrOpen) XMLHttpRequest.prototype.open = originalXhrOpen;
  if (originalXhrSend) XMLHttpRequest.prototype.send = originalXhrSend;
  if (originalBeacon) navigator.sendBeacon = originalBeacon;
  originalFetch = null;
  originalXhrOpen = null;
  originalXhrSend = null;
  originalBeacon = null;
}

// ─── Browser storage ────────────────────────────────────────────────────────

/** The tutorial's own settings (language, run state) stay in the real storage. */
const REAL_KEYS = /^tms\.tutorial\./;
/** Display preferences copied in, so the lesson looks like the learner's own screen. */
const COPY_IN = ["theme"];

let overlay: Map<string, string> | null = null;
let realStorage: Storage | null = null;
type StorageFns = {
  getItem: Storage["getItem"];
  setItem: Storage["setItem"];
  removeItem: Storage["removeItem"];
  clear: Storage["clear"];
  key: Storage["key"];
  length: PropertyDescriptor | undefined;
};
let originalStorage: StorageFns | null = null;

/** Exposed for the automated test: what the lesson wrote to (fake) storage. */
export function tutorialStorageKeys(): string[] {
  return overlay ? [...overlay.keys()] : [];
}

function installStorage(seed: Record<string, unknown>, raw: Record<string, string>): void {
  let local: Storage;
  try {
    local = window.localStorage;
  } catch {
    return; // Storage blocked: the screens cannot use it either.
  }
  realStorage = local;
  const proto = Storage.prototype;
  if (!originalStorage) {
    originalStorage = {
      getItem: proto.getItem,
      setItem: proto.setItem,
      removeItem: proto.removeItem,
      clear: proto.clear,
      key: proto.key,
      length: Object.getOwnPropertyDescriptor(proto, "length"),
    };
  }
  const o = originalStorage;
  // Fresh copy for every lesson run.
  overlay = new Map<string, string>();
  for (const k of COPY_IN) {
    const v = o.getItem.call(local, k);
    if (v !== null) overlay.set(k, v);
  }
  for (const [k, v] of Object.entries(seed)) overlay.set(k, JSON.stringify(v));
  for (const [k, v] of Object.entries(raw)) overlay.set(k, v);

  const faked = (s: Storage, key?: string) => overlay !== null && s === realStorage && !(key && REAL_KEYS.test(key));
  proto.getItem = function (this: Storage, key: string) {
    if (faked(this, key)) return overlay!.has(String(key)) ? overlay!.get(String(key))! : null;
    return o.getItem.call(this, key);
  };
  proto.setItem = function (this: Storage, key: string, value: string) {
    if (faked(this, key)) {
      overlay!.set(String(key), String(value));
      return;
    }
    o.setItem.call(this, key, value);
  };
  proto.removeItem = function (this: Storage, key: string) {
    if (faked(this, key)) {
      overlay!.delete(String(key));
      return;
    }
    o.removeItem.call(this, key);
  };
  proto.clear = function (this: Storage) {
    if (faked(this)) {
      overlay!.clear();
      return;
    }
    o.clear.call(this);
  };
  proto.key = function (this: Storage, index: number) {
    if (faked(this)) return [...overlay!.keys()][index] ?? null;
    return o.key.call(this, index);
  };
  if (o.length?.get) {
    const getLength = o.length.get;
    Object.defineProperty(proto, "length", {
      configurable: true,
      get(this: Storage) {
        if (faked(this)) return overlay!.size;
        return getLength.call(this);
      },
    });
  }
}

function uninstallStorage(): void {
  overlay = null;
  if (!originalStorage) return;
  const proto = Storage.prototype;
  proto.getItem = originalStorage.getItem;
  proto.setItem = originalStorage.setItem;
  proto.removeItem = originalStorage.removeItem;
  proto.clear = originalStorage.clear;
  proto.key = originalStorage.key;
  if (originalStorage.length) Object.defineProperty(proto, "length", originalStorage.length);
  originalStorage = null;
}

// ─── The cookie the server checks ───────────────────────────────────────────

export function setTutorialCookie(): void {
  document.cookie = `${TUTORIAL_COOKIE}=1; path=/; SameSite=Lax`;
}

export function clearTutorialCookie(): void {
  document.cookie = `${TUTORIAL_COOKIE}=; path=/; SameSite=Lax; max-age=0`;
}
