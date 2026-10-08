import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Code2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTheme } from "@/hooks/useTheme";
import logoImg from "@assets/image_1775065335375.png";

async function signInAsDeveloper(code: string): Promise<void> {
  const res = await fetch("/api/auth/dev-login", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? "Could not sign in. Please try again.");
  }
}

export default function DevLoginPage() {
  useTheme();
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [validationError, setValidationError] = useState("");
  const login = useMutation({
    mutationFn: signInAsDeveloper,
    onSuccess: () => {
      setCode("");
      window.location.assign(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/dashboard`);
    },
  });
  const error = validationError || login.error?.message;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (login.isPending) return;
    if (!code) {
      setValidationError("Enter your developer login code.");
      return;
    }
    setValidationError("");
    login.mutate(code);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <img src={logoImg} alt="" className="h-8 w-8 object-contain" />
            <span className="text-sm font-bold tracking-tight sm:text-lg">Lenog Task Management</span>
          </Link>
          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 font-mono text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            <Code2 size={14} aria-hidden="true" /> developer
          </span>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-12 sm:py-20">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-7 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100" data-testid="link-back-sign-in">
            <ArrowLeft size={16} aria-hidden="true" /> Back to sign in
          </Link>

          <section aria-labelledby="dev-login-heading" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 dark:border-slate-700 dark:bg-slate-900 sm:p-9">
            <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950 dark:text-brand-300">
              <Code2 size={25} aria-hidden="true" />
            </div>
            <h1 id="dev-login-heading" className="text-2xl font-bold tracking-tight">Developer login</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">Enter your secret code to sign in as Super Admin. Use the same code each time.</p>

            <form onSubmit={onSubmit} className="mt-7 space-y-5" data-testid="form-dev-login">
              <div className="space-y-2">
                <Label htmlFor="dev-login-code" className="font-medium text-slate-700 dark:text-slate-300">Developer code</Label>
                <div className="relative">
                  <KeyRound size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <Input
                    id="dev-login-code"
                    name="code"
                    type={showCode ? "text" : "password"}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={4096}
                    placeholder="Enter your secret code"
                    value={code}
                    disabled={login.isPending}
                    aria-invalid={!!error}
                    aria-describedby={error ? "dev-login-error" : undefined}
                    onChange={(event) => {
                      setCode(event.target.value);
                      setValidationError("");
                      if (login.isError) login.reset();
                    }}
                    className="h-12 border-slate-200 pl-10 pr-12 text-base focus-visible:ring-brand-500 dark:border-slate-700"
                    data-testid="input-dev-login-code"
                  />
                  <button type="button" onClick={() => setShowCode(!showCode)} aria-label={showCode ? "Hide developer code" : "Show developer code"} aria-pressed={showCode} className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:text-slate-200">
                    {showCode ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
                {error && <p id="dev-login-error" role="alert" className="text-sm text-red-600 dark:text-red-400" data-testid="dev-login-error">{error}</p>}
              </div>
              <Button type="submit" disabled={login.isPending} className="h-12 w-full gap-2 bg-brand-600 text-base text-white hover:bg-brand-700" data-testid="button-submit-dev-login">
                {login.isPending ? <><Loader2 size={17} className="animate-spin" aria-hidden="true" /> Signing in…</> : <>Sign in as developer <ArrowRight size={17} aria-hidden="true" /></>}
              </Button>
            </form>

            <div className="mt-7 flex items-start gap-2.5 border-t border-slate-100 pt-5 text-xs leading-5 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p>Your secret code stays valid until you change it. Sessions last one hour; sign in again with the same code.</p>
            </div>
          </section>
        </div>
      </main>
      <footer className="px-5 pb-7 text-center text-xs text-slate-400">© {new Date().getFullYear()} Lenog Task Management</footer>
    </div>
  );
}
