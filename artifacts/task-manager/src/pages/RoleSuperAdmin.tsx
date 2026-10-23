import { Shield } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useResizableColumns } from "@/hooks/useResizableColumns";
import { AccessRightsCard } from "@/components/AccessRightsCard";
import { LenogIntegrationCard } from "@/components/LenogIntegrationCard";

const FR_WEIGHTS = [0.1, 1, 1, 1];

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  createdAt: string;
};

type UserPermission = { canCreate: boolean; parentDeptId: string | null; subDeptId: string | null; role: string | null };

async function fetchUsers(): Promise<{ users: UserRecord[] }> {
  const res = await fetch("/api/users", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

async function fetchPermissions(): Promise<{ permissions: Record<string, UserPermission> }> {
  const res = await fetch("/api/users/permissions", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch permissions");
  return res.json();
}

export default function RoleSuperAdmin() {
  const { data: userData, isLoading } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });
  const { data: permData } = useQuery({ queryKey: ["user-permissions"], queryFn: fetchPermissions });

  const allUsers = userData?.users ?? [];
  const permissions = permData?.permissions ?? {};
  const users = allUsers.filter((u) => permissions[u.id]?.role === "super_admin");

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-amber-100 rounded-xl text-amber-600">
          <Shield size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Super Admin</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            {isLoading ? "Loading…" : `${users.length} user${users.length !== 1 ? "s" : ""} with Super Admin access`}
          </p>
        </div>
      </div>

      <AccessRightsCard role="super_admin" />

      <LenogIntegrationCard />

      <UserTable users={users} isLoading={isLoading} emptyLabel="No Super Admins assigned yet." avatarColor="bg-amber-100 text-amber-700" />
    </div>
  );
}

function UserTable({ users, isLoading, emptyLabel, avatarColor }: { users: UserRecord[]; isLoading: boolean; emptyLabel: string; avatarColor: string }) {
  const { gridTemplate, startResize, containerRef } = useResizableColumns(FR_WEIGHTS);

  if (isLoading) return <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-8 text-center text-slate-400 text-sm">Loading…</div>;
  if (users.length === 0) return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-12 text-center text-slate-400 text-sm">{emptyLabel}</div>
  );
  return (
    <div ref={containerRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
      <div className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4" style={{ gridTemplateColumns: gridTemplate }}>
        {["", "Name", "Email", "Registered"].map((label, i) => (
          <div key={i} className="relative group flex items-center overflow-hidden">
            {i === 0 ? <span className="w-8" /> : (
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
            )}
            {i < 3 && (
              <div className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-amber-300/40 transition-colors select-none" onMouseDown={startResize(i)} />
            )}
          </div>
        ))}
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
        {users.map((user) => {
          const initials = (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "") || user.email?.[0]?.toUpperCase() || "?";
          const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";
          return (
            <li key={user.id} className="grid items-center px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4" style={{ gridTemplateColumns: gridTemplate }}>
              {user.profileImageUrl
                ? <img src={user.profileImageUrl} alt={fullName} className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover" />
                : <div className={`w-8 h-8 rounded-full ${avatarColor} flex items-center justify-center text-xs font-bold`}>{initials}</div>}
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{fullName}</span>
              <span className="text-sm text-slate-500 dark:text-slate-400 truncate">{user.email ?? "—"}</span>
              <span className="text-sm text-slate-400 tabular-nums">{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
