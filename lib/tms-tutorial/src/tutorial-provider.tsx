import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DEPT } from "./fixtures/people";
import { LESSONS, findLesson } from "./lessons";
import { setTutorialActive } from "./mode";
import {
  clearTutorialCookie,
  installSandbox,
  setTutorialCookie,
  uninstallSandbox,
  type SandboxResponse,
} from "./sandbox";
import { readLang, storeLang, tr } from "./i18n";
import { fetchTutorialProgress, markLessonComplete, type LessonProgress } from "./progress-api";
import type { Lang, Lesson, LessonMemory, SandboxRequest, Text } from "./types";
import { TutorialOverlay } from "./tutorial-overlay";
import { TutorialPicker, TutorialWelcome } from "./tutorial-launcher";

const RUN_KEY = "tms.tutorial.run";
export const WRONG_ATTEMPTS_BEFORE_ANSWER = 3;

/** Pages where nobody is signed in yet, so the tutorial offers nothing. */
const PUBLIC_PAGES = [/^\/$/, /^\/reset-password/, /^\/dev-login/, /^\/test\//];

// A tab that is not running a lesson must never carry the tutorial cookie,
// or the server would refuse its real saves. It can be left behind when a
// lesson tab is closed abruptly, so clear it whenever the app starts without
// a lesson to resume.
try {
  if (!sessionStorage.getItem(RUN_KEY)) clearTutorialCookie();
} catch {
  clearTutorialCookie();
}

// The automated lesson test reads the lesson and step ids from here, so it
// plays exactly what ships. Ids only: nothing a learner could use.
(window as unknown as { __tmsTutorialLessons?: unknown }).__tmsTutorialLessons = LESSONS.map((l) => ({
  id: l.id,
  steps: l.steps.map((s) => ({ id: s.id })),
}));

export interface RunState {
  lesson: Lesson;
  index: number;
  attempts: number;
  errors: Text[];
  hintShown: boolean;
  /** Briefly true after a step passes, so the card can say "Correct". */
  justPassed: boolean;
  finished: boolean;
  restored: boolean;
}

interface TutorialContextValue {
  active: boolean;
  run: RunState | null;
  lang: Lang;
  setLang: (lang: Lang) => void;
  lessons: Lesson[];
  progress: LessonProgress[];
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
  start: (lessonId: string) => void;
  exit: () => void;
  next: () => void;
  /** Answers a "choice" step with the option at `index`. */
  choose: (index: number) => void;
  showHint: () => void;
  memory: LessonMemory;
  navigate: (to: string) => void;
  userId: string | null;
}

const TutorialContext = createContext<TutorialContextValue | null>(null);

export function useTutorial(): TutorialContextValue {
  const ctx = useContext(TutorialContext);
  if (!ctx) throw new Error("useTutorial must be used within TutorialProvider");
  return ctx;
}

/** Same as useTutorial, but null outside the provider (for shared header code). */
export function useOptionalTutorial(): TutorialContextValue | null {
  return useContext(TutorialContext);
}

type RealUser = Record<string, unknown> & { id: string };

/** Same day format as the app's due task reminder (components/DueTaskPopup.tsx). */
function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The account as a lesson presents it: the learner's own name, as an
 * ordinary member of the DEMO Field Services team, with every section open
 * except the admin settings screens. Safe because nothing reaches the real
 * API while it is in use, and the server still applies the real account to
 * everything.
 */
function tutorialUserFor(user: RealUser, lesson: Lesson): RealUser {
  return {
    ...user,
    role: lesson.presentAs ?? "user",
    parentDeptId: DEPT.ops,
    subDeptId: DEPT.field,
    isMasterDepartment: false,
  };
}

export interface TutorialProviderProps {
  children: ReactNode;
  /** The app's router hook (wouter's useLocation). */
  useLocation: () => [string, (to: string) => void];
  /** The app's query client: cleared on start and exit so no real or dummy data lingers. */
  queryClient: { clear: () => void };
  /** Where "Back to work" goes when a lesson ends. */
  homePath?: string;
}

export function TutorialProvider({ children, useLocation, queryClient, homePath = "/dashboard" }: TutorialProviderProps) {
  const [location, navigate] = useLocation();
  const [realUser, setRealUser] = useState<RealUser | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [lang, setLangState] = useState<Lang>(readLang);
  const [progress, setProgress] = useState<LessonProgress[]>([]);
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Bumped on every start and exit. The app below is keyed on it, so every
  // screen remounts and fetches again: from the fake server when a lesson
  // starts, from the real one when it ends. Nothing from one side can linger
  // on screen in the other.
  const [epoch, setEpoch] = useState(0);
  const memoryRef = useRef<LessonMemory>({});
  const runRef = useRef<RunState | null>(null);
  runRef.current = run;
  const locationRef = useRef(location);
  locationRef.current = location;
  // The request a step's check accepted, waiting for the fake server's answer.
  const pendingPass = useRef<SandboxRequest | null>(null);

  const onPublicPage = PUBLIC_PAGES.some((p) => p.test(location));

  // The real account, read before any lesson runs. Asked again when the
  // learner leaves a public page (they have just signed in).
  useEffect(() => {
    if (onPublicPage || realUser || runRef.current) return;
    let cancelled = false;
    fetch("/api/auth/user", { credentials: "include" })
      .then((res) => (res.ok ? (res.json() as Promise<{ user: RealUser | null }>) : { user: null }))
      .then((data) => {
        if (!cancelled) setRealUser(data.user ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [onPublicPage, realUser]);

  const setLang = useCallback((next: Lang) => {
    storeLang(next);
    setLangState(next);
  }, []);

  const refreshProgress = useCallback(async () => {
    try {
      setProgress(await fetchTutorialProgress());
    } catch {
      // Progress is a nicety; the tutorial works without it.
    } finally {
      setProgressLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (realUser) void refreshProgress();
  }, [realUser?.id, refreshProgress]);

  const advance = useCallback(() => {
    const current = runRef.current;
    if (!current || current.finished) return;
    const last = current.index >= current.lesson.steps.length - 1;
    if (last) {
      setRun({ ...current, finished: true, errors: [], justPassed: false });
      void markLessonComplete(current.lesson.id)
        .then(() => refreshProgress())
        .catch(() => {});
      return;
    }
    setRun({
      ...current,
      index: current.index + 1,
      attempts: 0,
      errors: [],
      hintShown: false,
      justPassed: true,
      restored: false,
    });
  }, [refreshProgress]);

  // Clear the "Correct" flash shortly after a step passes.
  useEffect(() => {
    if (!run?.justPassed) return;
    const t = setTimeout(() => {
      setRun((r) => (r ? { ...r, justPassed: false } : r));
    }, 1400);
    return () => clearTimeout(t);
  }, [run?.justPassed, run?.index]);

  const sandboxBefore = useCallback((req: SandboxRequest): SandboxResponse | null => {
    const current = runRef.current;
    if (!current || current.finished) return null;
    const step = current.lesson.steps[current.index];
    const check = step.check;
    if (check.kind !== "request") return null;
    if (check.method !== req.method || !check.path.test(req.path)) return null;
    // Screens that save field by field send many small writes; only the ones
    // the step is about are judged, the rest go through unremarked.
    if (check.when && !check.when(req, memoryRef.current)) return null;
    const errors = check.validate?.(req, memoryRef.current) ?? [];
    if (errors.length > 0) {
      setRun({
        ...current,
        attempts: current.attempts + 1,
        errors,
        justPassed: false,
      });
      return {
        status: 422,
        body: { error: `Tutorial check: ${errors.map((e) => tr(e, readLang())).join(" ")}` },
      };
    }
    pendingPass.current = req;
    return null;
  }, []);

  const sandboxAfter = useCallback(
    (req: SandboxRequest, res: SandboxResponse) => {
      if (pendingPass.current !== req) return;
      pendingPass.current = null;
      const current = runRef.current;
      if (!current || res.status >= 400) return;
      const check = current.lesson.steps[current.index].check;
      if (check.kind === "request") check.onPass?.(req, res.body, memoryRef.current);
      advance();
    },
    [advance],
  );

  const stopSandbox = useCallback(() => {
    uninstallSandbox();
    setTutorialActive(false);
    clearTutorialCookie();
    try {
      sessionStorage.removeItem(RUN_KEY);
    } catch {
      // ignore
    }
  }, []);

  const start = useCallback(
    (lessonId: string, restored = false) => {
      const lesson = findLesson(lessonId);
      if (!lesson || !realUser) return;
      // Fresh dummy data for every lesson: install replaces the fake server.
      installSandbox(
        tutorialUserFor(realUser, lesson),
        { before: sandboxBefore, after: sandboxAfter },
        lesson.showDueReminder ? {} : { [`tms.dueTaskPopup.lastShown.${realUser.id}`]: localDay(new Date()) },
      );
      setTutorialActive(true);
      setTutorialCookie();
      try {
        sessionStorage.setItem(RUN_KEY, JSON.stringify({ lessonId }));
      } catch {
        // ignore
      }
      // Lessons check some saves against the learner's own id.
      memoryRef.current = { learnerId: realUser.id };
      pendingPass.current = null;
      // Drop every cached real response so no real record shows in the lesson.
      queryClient.clear();
      setEpoch((e) => e + 1);
      setRun({
        lesson,
        index: 0,
        attempts: 0,
        errors: [],
        hintShown: false,
        justPassed: false,
        finished: false,
        restored,
      });
      setPickerOpen(false);
      navigate(lesson.startPath);
    },
    [realUser, sandboxBefore, sandboxAfter, queryClient, navigate],
  );

  const exit = useCallback(() => {
    if (!runRef.current) return;
    stopSandbox();
    setRun(null);
    // And drop every dummy response, so none is mistaken for real data.
    queryClient.clear();
    setEpoch((e) => e + 1);
    navigate(homePath);
  }, [stopSandbox, queryClient, navigate, homePath]);

  // Resume after a reload: the dummy data lived in memory, so the lesson
  // starts again from step 1.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !realUser) return;
    resumed.current = true;
    try {
      const saved = sessionStorage.getItem(RUN_KEY);
      if (saved) {
        const { lessonId } = JSON.parse(saved) as { lessonId: string };
        start(lessonId, true);
      }
    } catch {
      // ignore
    }
  }, [realUser, start]);

  // Back on a sign in page during a lesson (signed out): stop the lesson.
  useEffect(() => {
    if (onPublicPage && runRef.current) {
      stopSandbox();
      setRun(null);
      setRealUser(null);
      queryClient.clear();
      setEpoch((e) => e + 1);
    }
  }, [onPublicPage, stopSandbox, queryClient]);

  // Keep the cookie present for as long as the lesson runs (another tab
  // starting up clears it), and take it away when this tab goes.
  const active = run !== null;
  useEffect(() => {
    if (!active) return;
    const keep = setInterval(setTutorialCookie, 2000);
    const onHide = () => clearTutorialCookie();
    const onShow = () => setTutorialCookie();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      clearInterval(keep);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    };
  }, [active]);

  // Route and on-screen checks are polled while their step is open.
  useEffect(() => {
    if (!run || run.finished) return;
    const check = run.lesson.steps[run.index].check;
    if (check.kind !== "route" && check.kind !== "dom") return;
    const evaluate = () => {
      const passed =
        check.kind === "route"
          ? check.path.test(locationRef.current + window.location.search)
          : check.test(memoryRef.current);
      if (passed) advance();
    };
    const t = setInterval(evaluate, 300);
    return () => clearInterval(t);
  }, [run?.index, run?.finished, run?.lesson.id, advance]);

  const next = useCallback(() => {
    const current = runRef.current;
    if (!current) return;
    if (current.lesson.steps[current.index].check.kind === "next") advance();
  }, [advance]);

  const choose = useCallback(
    (index: number) => {
      const current = runRef.current;
      if (!current || current.finished) return;
      const check = current.lesson.steps[current.index].check;
      if (check.kind !== "choice") return;
      if (index === check.correct) {
        advance();
        return;
      }
      setRun({
        ...current,
        attempts: current.attempts + 1,
        errors: [
          check.why ?? {
            en: "That is not the right answer. Look at the screen again.",
            ms: "Itu bukan jawapan yang betul. Lihat skrin sekali lagi.",
          },
        ],
        justPassed: false,
      });
    },
    [advance],
  );

  const showHint = useCallback(() => {
    setRun((r) => (r ? { ...r, hintShown: true } : r));
  }, []);

  const value = useMemo<TutorialContextValue>(
    () => ({
      active,
      run,
      lang,
      setLang,
      lessons: LESSONS,
      progress,
      pickerOpen,
      setPickerOpen,
      start: (id: string) => start(id),
      exit,
      next,
      choose,
      showHint,
      memory: memoryRef.current,
      navigate,
      userId: realUser?.id ?? null,
    }),
    [active, run, lang, setLang, progress, pickerOpen, start, exit, next, choose, showHint, navigate, realUser?.id],
  );

  return (
    <TutorialContext.Provider value={value}>
      <Fragment key={epoch}>{children}</Fragment>
      {realUser && <TutorialOverlay />}
      {realUser && <TutorialPicker />}
      {realUser && progressLoaded && !active && !onPublicPage && <TutorialWelcome />}
    </TutorialContext.Provider>
  );
}
