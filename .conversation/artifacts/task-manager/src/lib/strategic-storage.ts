const BASE = import.meta.env.BASE_URL ?? "/";

/** localStorage key used to persist the set of keys with pending saves across
 *  page loads.  Stored as a JSON array of strings. */
const PENDING_KEYS_STORAGE_KEY = "strategic_pending_keys";

/** Pending saves that failed due to a network error, keyed by storage key.
 *  Storing by key means a later value always supersedes an earlier one for
 *  the same key — no point retrying stale data. */
const failedSaves = new Map<string, unknown>();

/**
 * Keys whose retry PUTs are currently in-flight.
 *
 * Race condition guarded here:
 *   retryFailedSaves() snapshots failedSaves and clears it before issuing
 *   PUT requests.  During that in-flight window failedSaves is empty, so a
 *   concurrent loadAllStrategicData() call would not filter those keys and
 *   could return (and overwrite) the stale server value before the retry
 *   confirms the edit.
 *
 *   By tracking keys here from the moment they are moved out of failedSaves
 *   until their PUT completes (either way), loadAllStrategicData() can filter
 *   the union of both sets and guarantee local edits are never clobbered while
 *   they are pending OR in-flight.
 */
const inFlightKeys = new Set<string>();

/** Guard so we only attach the `online` listener once. */
let onlineListenerAttached = false;

function attachOnlineListener() {
  if (onlineListenerAttached) return;
  onlineListenerAttached = true;
  window.addEventListener("online", retryFailedSaves);
}

/** Sync the in-memory failedSaves queue to localStorage so it survives a tab
 *  close.  Writes the array of pending keys; removes the entry when the queue
 *  is empty.
 *
 *  If localStorage is full (QuotaExceededError) the persistence silently fails
 *  for the pending-keys list and a `strategic_storage_quota_exceeded` event is
 *  dispatched so the UI can warn the user that their offline edits may not
 *  survive a tab close. */
function persistPendingKeys(): void {
  const keys = Array.from(failedSaves.keys());
  if (keys.length > 0) {
    try {
      localStorage.setItem(PENDING_KEYS_STORAGE_KEY, JSON.stringify(keys));
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent("strategic_storage_quota_exceeded"));
      }
    }
  } else {
    localStorage.removeItem(PENDING_KEYS_STORAGE_KEY);
  }
}

/** Returns true when `err` is a storage quota error across all browsers. */
function isQuotaError(err: unknown): boolean {
  if (!(err instanceof DOMException)) return false;
  // Firefox: "NS_ERROR_DOM_QUOTA_REACHED", Chrome/Safari: "QuotaExceededError"
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22
  );
}

async function retryFailedSaves() {
  if (failedSaves.size === 0) return;

  // Snapshot and clear the queue immediately so new failures during the retry
  // loop are queued fresh rather than lost.
  const toRetry = new Map(failedSaves);
  failedSaves.clear();
  persistPendingKeys(); // reflect the cleared queue right away

  // Mark all retrying keys as in-flight BEFORE any await so that
  // loadAllStrategicData() — which may resolve concurrently — sees them.
  for (const key of toRetry.keys()) {
    inFlightKeys.add(key);
  }

  // Track outcome categories separately:
  //   networkFailed  — fetch rejected (still offline); re-queue these
  //   serverRejected — server replied but not ok (401, 5xx); don't re-queue
  //                    (retrying immediately won't help), and don't claim success
  let networkFailed = false;
  let serverRejected = false;

  for (const [key, data] of toRetry) {
    try {
      const res = await fetch(`${BASE}api/strategic-data/${key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: data }),
        credentials: "include",
      });

      if (res.status === 401) {
        // Session expired — let the existing session guard handle this.
        window.dispatchEvent(new CustomEvent("strategic_save_unauthorised"));
        serverRejected = true;
      } else if (!res.ok) {
        // Other server error (5xx, etc.) — don't re-queue but don't claim success.
        serverRejected = true;
      }
      // res.ok → this key synced successfully; nothing more to do.
    } catch {
      // Still offline (or transport failure) — put it back in the queue.
      failedSaves.set(key, data);
      networkFailed = true;
    } finally {
      // Key is no longer in-flight regardless of outcome.
      inFlightKeys.delete(key);
    }
  }

  // Persist the updated queue (may have re-entries if network is still down).
  persistPendingKeys();

  if (!networkFailed && !serverRejected) {
    // Every queued write was accepted by the server — notify the UI.
    window.dispatchEvent(new CustomEvent("strategic_save_retry_success"));
  }
  // If only network failures remain, the online listener is still attached and
  // will fire retryFailedSaves again on the next reconnect.
}

export function saveStrategicData(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    if (isQuotaError(err)) {
      // The local copy cannot be written — the user's edit is in-memory only.
      // Dispatch so the UI can warn the user immediately.
      window.dispatchEvent(new CustomEvent("strategic_storage_quota_exceeded"));
    }
    // Even if localStorage is full, still attempt the network save so the
    // edit is not silently dropped.
  }
  fetch(`${BASE}api/strategic-data/${key}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: data }),
    credentials: "include",
  }).then((res) => {
    if (res.status === 401) {
      // Session expired — broadcast so the UI can warn the user
      window.dispatchEvent(new CustomEvent("strategic_save_unauthorised"));
    }
  }).catch(() => {
    // Queue the save so it is retried when connectivity returns.
    failedSaves.set(key, data);
    persistPendingKeys(); // survive a tab close
    attachOnlineListener();
    window.dispatchEvent(new CustomEvent("strategic_save_network_error"));
  });
}

/**
 * Returns the set of keys that currently have unsaved offline edits — either
 * queued for retry or currently in-flight.  Callers that merge server data into
 * local state can use this to avoid overwriting the user's pending changes with
 * stale server values.
 */
export function getPendingKeys(): ReadonlySet<string> {
  if (inFlightKeys.size === 0) return new Set(failedSaves.keys());
  const all = new Set(failedSaves.keys());
  for (const k of inFlightKeys) all.add(k);
  return all;
}

/**
 * Fetches all strategic data from the server and returns it, **excluding** any
 * keys that have unsaved offline edits — either queued in failedSaves or
 * currently being retried (inFlightKeys).
 *
 * Race condition guarded here:
 *   On startup, rehydratePendingKeys() re-queues locally-stored edits and fires
 *   retryFailedSaves().  retryFailedSaves() immediately clears failedSaves and
 *   marks those keys as in-flight before issuing PUT requests.  If
 *   loadAllStrategicData() resolves during that in-flight window it would
 *   silently overwrite the user's edits with the older server value for those
 *   same keys.  By filtering against the union of failedSaves ∪ inFlightKeys we
 *   ensure local edits always win until the server has confirmed them.
 */
export async function loadAllStrategicData(): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(`${BASE}api/strategic-data`, { credentials: "include" });
    if (!res.ok) return {};
    const data = await (res.json() as Promise<Record<string, unknown>>);

    // Strip out any keys whose local edits are still pending or in-flight.
    // Those values already live in localStorage and will be applied by the
    // page's own rehydration logic — returning the (older) server copy would
    // overwrite them.
    for (const key of failedSaves.keys()) {
      delete data[key];
    }
    for (const key of inFlightKeys) {
      delete data[key];
    }

    return data;
  } catch {
    return {};
  }
}

/** Called once at app startup.
 *
 *  Reads the persisted list of pending keys from a previous session (written by
 *  persistPendingKeys when a save failed).  For each key that still has data in
 *  localStorage the current value is re-queued into failedSaves.
 *
 *  - If the device is online the retry fires immediately.
 *  - If still offline the online listener is (re-)attached so the retry fires
 *    automatically when connectivity returns.
 */
export function rehydratePendingKeys(): void {
  const raw = localStorage.getItem(PENDING_KEYS_STORAGE_KEY);
  if (!raw) return;

  let keys: string[];
  try {
    keys = JSON.parse(raw) as string[];
  } catch {
    localStorage.removeItem(PENDING_KEYS_STORAGE_KEY);
    return;
  }

  if (!Array.isArray(keys) || keys.length === 0) {
    localStorage.removeItem(PENDING_KEYS_STORAGE_KEY);
    return;
  }

  // Re-queue each pending key using whatever value is currently in localStorage.
  for (const key of keys) {
    if (failedSaves.has(key)) continue; // already in-memory (shouldn't happen on fresh load)
    const stored = localStorage.getItem(key);
    if (stored === null) continue; // key was deleted — nothing to retry
    try {
      failedSaves.set(key, JSON.parse(stored));
    } catch {
      // Corrupt localStorage value — skip this key.
    }
  }

  if (failedSaves.size === 0) {
    localStorage.removeItem(PENDING_KEYS_STORAGE_KEY);
    return;
  }

  if (navigator.onLine) {
    // Device is online — retry straight away.
    void retryFailedSaves();
  } else {
    // Still offline — wait for connectivity.
    attachOnlineListener();
  }
}
