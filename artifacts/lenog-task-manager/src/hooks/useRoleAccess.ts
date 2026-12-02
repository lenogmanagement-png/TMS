import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";

type AccessMatrix = Record<string, Record<string, boolean>>;

async function fetchAccessMatrix(): Promise<AccessMatrix> {
  const res = await fetch("/api/role-access", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch access config");
  return res.json();
}

function roleKey(userRole: string | null | undefined): string {
  // No role means the lowest access, matching the server.
  if (userRole === "super_admin" || userRole === "admin") return userRole;
  return "user";
}

export function useRoleAccess() {
  const { user, isLoading: authLoading } = useAuth();

  const { data: matrix, isLoading: matrixLoading } = useQuery<AccessMatrix>({
    queryKey: ["role-access"],
    queryFn: fetchAccessMatrix,
    staleTime: 30_000,
    enabled: !authLoading,
  });

  const myRole = roleKey(user?.role);
  const access = matrix?.[myRole] ?? null;
  const isLoading = authLoading || matrixLoading;

  function can(section: string): boolean {
    if (isLoading || access === null) return true;
    return access[section] ?? true;
  }

  return { can, isLoading, myRole };
}
