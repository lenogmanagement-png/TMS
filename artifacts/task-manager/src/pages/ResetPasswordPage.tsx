import { useState } from "react";
import { useSearch, useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { Lock, CheckCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMutation } from "@tanstack/react-query";
import logoImg from "@assets/image_1775065335375.png";

const resetSchema = z
  .object({
    newPassword: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type ResetForm = z.infer<typeof resetSchema>;

async function apiResetPassword(token: string, newPassword: string): Promise<{ success: boolean }> {
  const res = await fetch("/api/auth/reset-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error ?? "Password reset failed.");
  return data;
}

export default function ResetPasswordPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const token = params.get("token") ?? "";

  const [done, setDone] = useState(false);

  const form = useForm<ResetForm>({
    resolver: zodResolver(resetSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const mutation = useMutation({
    mutationFn: ({ newPassword }: { newPassword: string }) =>
      apiResetPassword(token, newPassword),
    onSuccess: () => setDone(true),
  });

  const onSubmit = (data: ResetForm) => {
    mutation.mutate({ newPassword: data.newPassword });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex flex-col items-center justify-center px-4">
      <div className="mb-8 flex items-center gap-2.5">
        <img src={logoImg} alt="Lenog logo" className="w-8 h-8 object-contain" />
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">Lenog Task Management</span>
      </div>

      <motion.div
        className="w-full max-w-md bg-white dark:bg-slate-800 rounded-3xl shadow-xl shadow-slate-900/10 border border-slate-200 dark:border-slate-700 p-8"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        {!token ? (
          <div className="text-center space-y-4">
            <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle size={26} className="text-red-500" />
            </div>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">Invalid reset link</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              This reset link is missing or malformed. Please request a new one.
            </p>
            <Button
              onClick={() => setLocation("/")}
              className="mt-2 bg-brand-600 hover:bg-brand-700 text-white"
            >
              Back to sign in
            </Button>
          </div>
        ) : done ? (
          <div className="text-center space-y-4">
            <div className="w-14 h-14 bg-brand-50 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle size={26} className="text-brand-600" />
            </div>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">Password updated</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Your password has been reset. You can now sign in with your new password.
            </p>
            <Button
              onClick={() => setLocation("/")}
              className="mt-2 bg-brand-600 hover:bg-brand-700 text-white w-full h-12"
            >
              Go to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="mb-1">
              <p className="text-xl font-bold text-slate-900 dark:text-slate-100">Reset your password</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Choose a new password for your account.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-slate-700 dark:text-slate-300 font-medium text-base">
                New Password
              </Label>
              <div className="relative">
                <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Min. 8 characters"
                  className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                  data-testid="input-new-password"
                  {...form.register("newPassword")}
                />
              </div>
              {form.formState.errors.newPassword && (
                <p className="text-xs text-red-500">{form.formState.errors.newPassword.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-slate-700 dark:text-slate-300 font-medium text-base">
                Confirm Password
              </Label>
              <div className="relative">
                <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  className="pl-10 h-12 text-base border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
                  data-testid="input-confirm-password"
                  {...form.register("confirmPassword")}
                />
              </div>
              {form.formState.errors.confirmPassword && (
                <p className="text-xs text-red-500">{form.formState.errors.confirmPassword.message}</p>
              )}
            </div>

            {mutation.isError && (
              <div className="flex items-center gap-2 bg-red-50 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2.5">
                <AlertCircle size={15} className="text-red-500 shrink-0" />
                <p className="text-xs text-red-600">
                  {(mutation.error as Error)?.message ?? "Something went wrong. Please try again."}
                </p>
              </div>
            )}

            <Button
              type="submit"
              className="w-full bg-brand-600 hover:bg-brand-700 text-white h-12 text-base"
              disabled={mutation.isPending}
              data-testid="button-reset-password"
            >
              {mutation.isPending ? "Resetting..." : "Reset Password"}
            </Button>

            <button
              type="button"
              onClick={() => setLocation("/")}
              className="w-full text-center text-sm text-slate-400 hover:text-slate-600 transition-colors"
            >
              Back to sign in
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
