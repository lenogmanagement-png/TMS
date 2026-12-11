import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Clock, GraduationCap, X } from "lucide-react";
import { TButton as Button } from "./ui";
import { UI, tr } from "./i18n";
import { useOptionalTutorial, useTutorial } from "./tutorial-provider";
import { MODULE_ORDER, type Lang } from "./types";

function LangSwitch({ lang, setLang, short }: { lang: Lang; setLang: (l: Lang) => void; short?: boolean }) {
  return (
    <div className="flex rounded-md border border-border overflow-hidden text-[11px] font-semibold shrink-0">
      {(["en", "ms"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          className={`px-2.5 py-1 ${lang === l ? "bg-amber-500 text-black" : "text-muted-foreground hover:bg-muted"}`}
        >
          {short ? (l === "en" ? "EN" : "BM") : l === "en" ? "English" : "Bahasa Melayu"}
        </button>
      ))}
    </div>
  );
}

/** Every lesson grouped by module, with time needed and the learner's own completion. */
export function TutorialPicker() {
  const { pickerOpen, setPickerOpen, lessons, progress, start, lang, setLang, run } = useTutorial();
  const done = new Map(progress.map((p) => [p.lessonId, p.completedAt]));
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString(lang === "ms" ? "ms-MY" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen, setPickerOpen]);

  if (!pickerOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/50 p-4"
      style={{ zIndex: 2147482000 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setPickerOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr(UI.pickerTitle, lang)}
        data-testid="tutorial-picker"
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl border border-border bg-card text-card-foreground shadow-2xl p-5"
      >
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <GraduationCap className="h-5 w-5 text-amber-500" />
              {tr(UI.pickerTitle, lang)}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground text-justify">{tr(UI.pickerIntro, lang)}</p>
          </div>
          <LangSwitch lang={lang} setLang={setLang} />
          <button
            type="button"
            onClick={() => setPickerOpen(false)}
            aria-label="Close"
            className="p-1 rounded hover:bg-muted text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-5 mt-4">
          {MODULE_ORDER.map((mod) => {
            const built = lessons.filter((l) => l.module === mod);
            if (built.length === 0) return null;
            return (
              <section key={mod}>
                <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
                  {tr(UI.module[mod], lang)}
                </h3>
                <div className="space-y-2">
                  {built.map((l) => {
                    const completedAt = done.get(l.id);
                    const running = run?.lesson.id === l.id;
                    return (
                      <div
                        key={l.id}
                        className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5"
                        data-testid={`lesson-${l.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm flex flex-wrap items-center gap-x-2">
                            {tr(l.title, lang)}
                            {completedAt && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                {tr(UI.completed, lang)} {fmt(completedAt)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">{tr(l.summary, lang)}</div>
                        </div>
                        <span className="text-[11px] text-muted-foreground flex items-center gap-1 shrink-0">
                          <Clock className="h-3 w-3" />
                          {l.minutes} {tr(UI.minutes, lang)}
                        </span>
                        <Button
                          className="shrink-0"
                          variant={completedAt ? "outline" : "default"}
                          onClick={() => start(l.id)}
                          data-testid={`start-${l.id}`}
                        >
                          {completedAt || running ? tr(UI.restart, lang) : tr(UI.start, lang)}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The header button, beside "Back to Lenog", on every page and for every
 * role. `variant` matches the header it sits in: the dark teal desktop bar
 * or the light phone bar.
 */
export function TutorialButton({ variant = "light" }: { variant?: "light" | "dark" }) {
  const tutorial = useOptionalTutorial();
  if (!tutorial) return null;
  const { setPickerOpen, active, lang } = tutorial;
  const tone =
    variant === "dark"
      ? active
        ? "bg-amber-400/25 text-white"
        : "text-white/85 hover:bg-white/10 hover:text-white"
      : active
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
        : "text-slate-600 dark:text-slate-300 hover:bg-muted";
  return (
    <button
      type="button"
      onClick={() => setPickerOpen(true)}
      data-tour="header-tutorial"
      data-testid="tutorial-button"
      title={tr(UI.openTutorial, lang)}
      aria-label={tr(UI.openTutorial, lang)}
      className={`shrink-0 flex items-center gap-1.5 px-2 py-1.5 rounded-md transition-colors text-xs ${tone}`}
    >
      <GraduationCap className="h-4 w-4 text-amber-400" />
      <span className="hidden sm:inline font-medium">{tr(UI.tutorial, lang)}</span>
    </button>
  );
}

const WELCOME_KEY = "tms.tutorial.welcomeDismissed";

/**
 * Offered once to someone who has never finished a lesson: a button alone is
 * easy to miss on a first visit. Dismissing it is remembered per person in
 * this browser; finishing any lesson hides it everywhere.
 */
export function TutorialWelcome() {
  const { progress, start, lang, setLang, userId } = useTutorial();
  const key = `${WELCOME_KEY}.${userId ?? "anon"}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return true;
    }
  });
  if (!userId || dismissed || progress.length > 0) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // ignore
    }
    setDismissed(true);
  };
  return createPortal(
    <div
      data-testid="tutorial-welcome"
      className="fixed bottom-4 right-4 w-[340px] max-w-[calc(100vw-32px)] rounded-xl border border-amber-500/60 bg-card text-card-foreground shadow-2xl p-4 space-y-3"
      style={{ zIndex: 60 }}
    >
      <div className="flex items-start gap-2">
        <GraduationCap className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
        <div className="flex-1">
          <div className="font-semibold text-sm">{tr(UI.welcomeTitle, lang)}</div>
          <p className="text-xs text-muted-foreground mt-1 text-justify">{tr(UI.welcomeBody, lang)}</p>
        </div>
        <button type="button" onClick={dismiss} aria-label="Close" className="p-1 rounded hover:bg-muted text-muted-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <LangSwitch lang={lang} setLang={setLang} short />
        <div className="flex-1" />
        <Button variant="ghost" onClick={dismiss}>
          {tr(UI.welcomeLater, lang)}
        </Button>
        <Button
          data-testid="tutorial-welcome-start"
          onClick={() => {
            dismiss();
            start("basics");
          }}
        >
          {tr(UI.welcomeStart, lang)}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
