import { useAuth } from "@workspace/replit-auth-web";
import { Link, useLocation } from "wouter";
import { useEffect, useState } from "react";
import logoImg from "@assets/image_1775065335375.png";
import heroBg from "@assets/stock_images/oil_gas_hero_bg_v2.jpg";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle, LayoutDashboard, Zap, Mail, Lock, User, ArrowLeft, ExternalLink, Code2 } from "lucide-react";
import { SiGoogle } from "react-icons/si";
import { useRegisterWithEmail, useLoginWithEmail } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useMutation } from "@tanstack/react-query";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

const registerSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().optional(),
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

async function apiForgotPassword(email: string): Promise<{ resetUrl?: string; message?: string }> {
  const res = await fetch("/api/auth/forgot-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error ?? "Request failed");
  return data;
}

function ForgotPasswordPanel({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [resetUrl, setResetUrl] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: apiForgotPassword,
    onSuccess: (data) => {
      if (data.resetUrl) setResetUrl(data.resetUrl);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError("");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError("Enter a valid email address");
      return;
    }
    mutation.mutate(email);
  };

  if (resetUrl) {
    return (
      <motion.div
        key="forgot-success"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-5 text-center"
      >
        <div className="w-14 h-14 bg-brand-50 rounded-full flex items-center justify-center mx-auto">
          <CheckCircle size={26} className="text-brand-600" />
        </div>
        <div>
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Reset link ready</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Click the link below to set a new password. This link expires in 1 hour.
          </p>
        </div>
        <a
          href={resetUrl}
          className="inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700 underline underline-offset-2"
        >
          <ExternalLink size={14} />
          Open password reset page
        </a>
        <div className="pt-2">
          <button
            type="button"
            onClick={onBack}
            className="text-sm text-slate-400 hover:text-slate-600 transition-colors"
          >
            Back to sign in
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key="forgot-form"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <div className="text-center mb-1">
        <p className="text-base font-semibold text-slate-900 dark:text-slate-100">Forgot your password?</p>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Enter your email and we'll generate a reset link for you.
        </p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="forgot-email" className="text-slate-700 dark:text-slate-300 font-medium text-base">Email</Label>
          <div className="relative">
            <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              id="forgot-email"
              type="email"
              placeholder="you@example.com"
              className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {emailError && <p className="text-xs text-red-500">{emailError}</p>}
          {mutation.isError && (
            <p className="text-xs text-red-500">
              {(mutation.error as Error)?.message ?? "Something went wrong. Please try again."}
            </p>
          )}
        </div>
        <Button
          type="submit"
          className="w-full bg-brand-600 hover:bg-brand-700 text-white h-12 text-base"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Generating link..." : "Send Reset Link"}
        </Button>
      </form>
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-600 transition-colors mx-auto"
      >
        <ArrowLeft size={14} />
        Back to sign in
      </button>
    </motion.div>
  );
}

// Set by /api/auth/lenog/callback when "Sign in with Lenog" does not end in a session.
const LENOG_NOTICES: Record<string, { tone: "info" | "error"; text: string }> = {
  rejected: {
    tone: "error",
    text: "Your Task Management access request was declined by an administrator. Please contact an administrator.",
  },
  denied: {
    tone: "error",
    text: "Your Lenog account hasn't been given access to Task Management. Ask a Lenog superadmin to grant it.",
  },
  disabled: {
    tone: "error",
    text: "Your account has been disabled. Please contact an administrator.",
  },
  error: {
    tone: "error",
    text: "Sign in with Lenog didn't complete. Please try again.",
  },
};

function AuthCard({ onSuccess }: { onSuccess: () => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [lenogNotice] = useState(() => LENOG_NOTICES[new URLSearchParams(window.location.search).get("lenog") ?? ""]);
  const { toast } = useToast();

  const registerMutation = useRegisterWithEmail();
  const loginMutation = useLoginWithEmail();

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const registerForm = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { firstName: "", lastName: "", email: "", password: "" },
  });

  const onLogin = async (data: LoginForm) => {
    loginMutation.mutate(
      { data: { email: data.email, password: data.password } },
      {
        onSuccess: () => {
          onSuccess();
        },
        onError: (err: unknown) => {
          const message =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
            "Invalid email or password";
          toast({ title: "Sign in failed", description: message, variant: "destructive" });
        },
      },
    );
  };

  const onRegister = async (data: RegisterForm) => {
    registerMutation.mutate(
      {
        data: {
          email: data.email,
          password: data.password,
          firstName: data.firstName,
          lastName: data.lastName ?? undefined,
        },
      },
      {
        onSuccess: () => {
          onSuccess();
        },
        onError: (err: unknown) => {
          const message =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
            "Registration failed. Please try again.";
          toast({ title: "Registration failed", description: message, variant: "destructive" });
        },
      },
    );
  };

  return (
    <div className="w-full max-w-xl mx-auto">
      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-xl shadow-slate-900/10 border border-slate-200 dark:border-slate-700 overflow-hidden">
        {/* Tab toggle — hidden when in forgot-password mode */}
        {mode !== "forgot" && (
          <div className="flex border-b border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setMode("login")}
              data-testid="tab-login"
              className={`flex-1 py-5 text-base font-semibold transition-colors ${
                mode === "login"
                  ? "text-brand-600 border-b-2 border-brand-600 bg-brand-50/50"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode("register")}
              data-testid="tab-register"
              className={`flex-1 py-5 text-base font-semibold transition-colors ${
                mode === "register"
                  ? "text-brand-600 border-b-2 border-brand-600 bg-brand-50/50"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        <div className="p-8">
          {lenogNotice && (
            <div
              role="status"
              data-testid="lenog-notice"
              className={`mb-6 rounded-xl border px-4 py-3 text-sm font-medium ${
                lenogNotice.tone === "info"
                  ? "bg-amber-50 border-amber-200 text-amber-800"
                  : "bg-red-50 border-red-200 text-red-700 dark:border-red-900/50"
              }`}
            >
              {lenogNotice.text}
            </div>
          )}
          <AnimatePresence mode="wait">
            {mode === "forgot" ? (
              <ForgotPasswordPanel key="forgot" onBack={() => setMode("login")} />
            ) : mode === "login" ? (
              <motion.form
                key="login"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.18 }}
                onSubmit={loginForm.handleSubmit(onLogin)}
                className="space-y-5"
                data-testid="form-login"
              >
                <div className="space-y-2">
                  <Label htmlFor="login-email" className="text-slate-700 dark:text-slate-300 font-medium text-base">Email</Label>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                      data-testid="input-login-email"
                      {...loginForm.register("email")}
                    />
                  </div>
                  {loginForm.formState.errors.email && (
                    <p className="text-xs text-red-500">{loginForm.formState.errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="login-password" className="text-slate-700 dark:text-slate-300 font-medium text-base">Password</Label>
                  <div className="relative">
                    <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                      data-testid="input-login-password"
                      {...loginForm.register("password")}
                    />
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="text-xs text-red-500">{loginForm.formState.errors.password.message}</p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setMode("forgot")}
                      className="text-xs text-brand-600 hover:text-brand-700 font-medium transition-colors"
                      data-testid="link-forgot-password"
                    >
                      Forgot password?
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full bg-brand-600 hover:bg-brand-700 text-white h-12 text-base"
                  disabled={loginMutation.isPending}
                  data-testid="button-submit-login"
                >
                  {loginMutation.isPending ? "Signing in..." : "Sign In"}
                </Button>

                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  <span className="text-sm text-slate-400 font-medium">or</span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                </div>

                <LenogButton />
                <GoogleButton />
              </motion.form>
            ) : (
              <motion.form
                key="register"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.18 }}
                onSubmit={registerForm.handleSubmit(onRegister)}
                className="space-y-5"
                data-testid="form-register"
              >
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="reg-firstname" className="text-slate-700 dark:text-slate-300 font-medium text-base">First Name</Label>
                    <div className="relative">
                      <User size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="reg-firstname"
                        type="text"
                        autoComplete="given-name"
                        placeholder="Jane"
                        className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                        data-testid="input-register-firstname"
                        {...registerForm.register("firstName")}
                      />
                    </div>
                    {registerForm.formState.errors.firstName && (
                      <p className="text-xs text-red-500">{registerForm.formState.errors.firstName.message}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reg-lastname" className="text-slate-700 dark:text-slate-300 font-medium text-base">Last Name</Label>
                    <Input
                      id="reg-lastname"
                      type="text"
                      autoComplete="family-name"
                      placeholder="Doe"
                      className="h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                      data-testid="input-register-lastname"
                      {...registerForm.register("lastName")}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-email" className="text-slate-700 dark:text-slate-300 font-medium text-base">Email</Label>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                      data-testid="input-register-email"
                      {...registerForm.register("email")}
                    />
                  </div>
                  {registerForm.formState.errors.email && (
                    <p className="text-xs text-red-500">{registerForm.formState.errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-password" className="text-slate-700 dark:text-slate-300 font-medium text-base">Password</Label>
                  <div className="relative">
                    <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="reg-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Min. 8 characters"
                      className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                      data-testid="input-register-password"
                      {...registerForm.register("password")}
                    />
                  </div>
                  {registerForm.formState.errors.password && (
                    <p className="text-xs text-red-500">{registerForm.formState.errors.password.message}</p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full bg-brand-600 hover:bg-brand-700 text-white h-12 text-base"
                  disabled={registerMutation.isPending}
                  data-testid="button-submit-register"
                >
                  {registerMutation.isPending ? "Creating account..." : "Create Account"}
                </Button>

                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  <span className="text-sm text-slate-400 font-medium">or</span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                </div>

                <GoogleButton />
              </motion.form>
            )}
          </AnimatePresence>
          <Button
            asChild
            variant="outline"
            className="mt-5 w-full h-10 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 font-medium gap-2"
          >
            <Link href="/dev-login" data-testid="link-dev-login">
              <Code2 size={16} aria-hidden="true" />
              Developer sign in
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function LenogButton() {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => { window.location.href = "/api/auth/lenog/login"; }}
      className="w-full h-10 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 font-medium gap-2"
      data-testid="button-lenog-login"
    >
      <img src={logoImg} alt="" className="w-4 h-4 object-contain" />
      Sign in with Lenog
    </Button>
  );
}

function GoogleButton() {
  const { login } = useAuth();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={login}
      className="w-full h-10 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 font-medium gap-2"
      data-testid="button-google-login"
    >
      <SiGoogle size={16} className="text-[#4285F4]" />
      Continue with Google
    </Button>
  );
}

export default function LandingPage() {
  const { isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (isAuthenticated) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, setLocation]);

  const handleAuthSuccess = () => {
    window.location.href = "/dashboard";
  };

  if (isAuthenticated) return null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
      <nav className="fixed top-0 w-full z-50 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <div className="w-full px-4 sm:px-10 h-16 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src={logoImg} alt="Lenog logo" className="w-8 h-8 object-contain" />
            <span className="truncate text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">Lenog Task Management</span>
          </div>
          <div className="flex shrink-0 items-center gap-3 lg:gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <Link href="/dev-login" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors" data-testid="link-dev-login-header">
              <Code2 size={16} aria-hidden="true" />
              Developer sign in
            </Link>
            <a href="#features" className="hidden lg:block hover:text-slate-900 dark:hover:text-slate-100 transition-colors">Features</a>
            <a
              href="#get-started"
              className="hidden lg:block bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg transition-colors text-sm font-semibold"
            >
              Get Started
            </a>
          </div>
        </div>
      </nav>

      <main>
        {/* Hero — full viewport height, two-column */}
        <section
          className="min-h-screen flex items-center px-10 pt-16 relative"
          style={{ backgroundImage: `url(${heroBg})`, backgroundSize: "cover", backgroundPosition: "center" }}
        >
          {/* Dark overlay for readability */}
          <div className="absolute inset-0 bg-black/60" />

          <div className="relative z-10 w-full max-w-[1600px] mx-auto flex flex-col lg:flex-row items-center gap-12 xl:gap-24 py-16">

            {/* Left: hero copy */}
            <motion.div
              className="flex-1 min-w-0 text-center lg:text-left"
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, ease: "easeOut" }}
            >
              <p className="text-brand-300 font-semibold text-sm uppercase tracking-widest mb-5">Personal Task Management</p>
              <h1 className="text-6xl md:text-7xl xl:text-8xl font-extrabold tracking-tight text-white mb-7 leading-[1.05]">
                Quiet confidence<br />for your work.
              </h1>
              <p className="text-xl xl:text-2xl text-slate-200 mb-10 leading-relaxed font-medium max-w-2xl mx-auto lg:mx-0">
                A personal task manager for people who take their work seriously. Purposeful, calm, and crafted to respect your focus.
              </p>
              <div className="flex flex-wrap gap-4 justify-center lg:justify-start">
                <span className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-full px-4 py-2 text-sm text-white font-medium backdrop-blur-sm">
                  <CheckCircle size={15} className="text-brand-300" /> Priority tracking
                </span>
                <span className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-full px-4 py-2 text-sm text-white font-medium backdrop-blur-sm">
                  <CheckCircle size={15} className="text-brand-300" /> Status management
                </span>
                <span className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-full px-4 py-2 text-sm text-white font-medium backdrop-blur-sm">
                  <CheckCircle size={15} className="text-brand-300" /> Clean dashboard
                </span>
              </div>
            </motion.div>

            {/* Right: auth card */}
            <motion.div
              id="get-started"
              className="w-full lg:w-[580px] shrink-0"
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
            >
              <AuthCard onSuccess={handleAuthSuccess} />
            </motion.div>

          </div>
        </section>

        {/* Feature Highlights */}
        <section id="features" className="bg-white dark:bg-slate-800 py-24 border-y border-slate-200 dark:border-slate-700">
          <div className="w-full max-w-[1600px] mx-auto px-10">
            <motion.div
              className="text-center mb-16"
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ ease: "easeOut" }}
            >
              <h2 className="text-4xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight mb-3">
                Built for how you actually work
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-lg font-medium">Everything you need. Nothing you don't.</p>
            </motion.div>

            <div className="grid md:grid-cols-3 gap-8 xl:gap-14">
              {[
                {
                  icon: <LayoutDashboard size={26} />,
                  title: "Organized Overview",
                  desc: "Your dashboard gives you a clear snapshot of what needs attention without overwhelming you.",
                  delay: 0.1,
                },
                {
                  icon: <Zap size={26} />,
                  title: "Fast Interactions",
                  desc: "Create, edit, and organize tasks with zero friction. Built for speed and minimal context switching.",
                  delay: 0.2,
                },
                {
                  icon: <CheckCircle size={26} />,
                  title: "Purposeful Tracking",
                  desc: "Sort by priority and status to ensure you're always working on the most impactful tasks.",
                  delay: 0.3,
                },
              ].map((f) => (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: f.delay, ease: "easeOut" }}
                  className="space-y-5 p-8 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700/50"
                >
                  <div className="w-14 h-14 bg-brand-50 rounded-2xl flex items-center justify-center text-brand-600">
                    {f.icon}
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">{f.title}</h3>
                  <p className="text-slate-500 dark:text-slate-400 leading-relaxed font-medium">{f.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="px-10 py-28 text-center">
          <motion.div
            className="max-w-3xl mx-auto"
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            <h2 className="text-4xl font-extrabold mb-5 text-slate-900 dark:text-slate-100 tracking-tight">Ready to find your focus?</h2>
            <p className="text-xl text-slate-500 dark:text-slate-400 mb-10 font-medium">
              Join professionals who trust Lenog Task Management to manage their daily work.
            </p>
            <a href="#get-started">
              <Button
                size="lg"
                className="bg-brand-600 hover:bg-brand-700 text-white text-base px-10 h-13 rounded-full shadow-xl shadow-brand-600/20"
                data-testid="button-cta-getstarted"
              >
                Get Started — it's free
              </Button>
            </a>
          </motion.div>
        </section>
      </main>

      <footer className="py-8 text-center text-slate-400 text-sm font-medium border-t border-slate-200 dark:border-slate-700">
        <p>© {new Date().getFullYear()} Lenog Task Management. Crafted with intention.</p>
      </footer>
    </div>
  );
}
