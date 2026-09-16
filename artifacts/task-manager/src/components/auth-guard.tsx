import { useAuth } from "@workspace/replit-auth-web";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import { useLocation } from "wouter";
import { useEffect } from "react";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      setLocation("/");
    }
  }, [isLoading, isAuthenticated, setLocation]);

  if (isLoading || !isAuthenticated) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">Loading...</div>;
  }

  return <>{children}</>;
}

export function RoleGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  const isRestricted = !isLoading && (user?.role === "Users" || user?.role === "user");

  useEffect(() => {
    if (isRestricted) {
      setLocation("/dashboard");
    }
  }, [isRestricted, setLocation]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">Loading...</div>;
  }

  if (isRestricted) return null;

  return <>{children}</>;
}

export function AccessGuard({ section, children }: { section: string; children: React.ReactNode }) {
  const { can, isLoading } = useRoleAccess();
  const [, setLocation] = useLocation();

  const allowed = isLoading ? true : can(section);

  useEffect(() => {
    if (!isLoading && !allowed) {
      setLocation("/dashboard");
    }
  }, [isLoading, allowed, setLocation]);

  if (!isLoading && !allowed) return null;

  return <>{children}</>;
}
