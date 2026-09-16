import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users as UsersIcon, Mail, Calendar, Search } from "lucide-react";
import { useResizableColumns } from "@/hooks/useResizableColumns";

const FR_WEIGHTS = [0.1, 1, 1, 1];

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  createdAt: string;
};

async function fetchUsers(): Promise<{ users: UserRecord[] }> {
  const res = await fetch("/api/users", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

export default function Users() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["users"],
    queryFn: fetchUsers,
  });

  const [search, setSearch] = useState("");
  const { gridTemplate, startResize, containerRef } = useResizableColumns(FR_WEIGHTS);

  const allUsers = data?.users ?? [];
  const users = allUsers.filter((u) => {
    const q = search.toLowerCase();
    const name = [u.firstName, u.lastName].filter(Boolean).join(" ").toLowerCase();
    return !q || name.includes(q) || (u.email ?? "").toLowerCase().includes(q);
  });

  return (
    <div className="space-y-8 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <UsersIcon size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Users</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            {isLoading ? "Loading…" : `${allUsers.length} registered user${allUsers.length !== 1 ? "s" : ""}`}
          </p>
        </div>
      </div>

      {isLoading && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-8 text-center text-slate-400 text-sm">
          Loading users…
        </div>
      )}

      {isError && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-red-100 shadow-sm p-8 text-center text-red-400 text-sm">
          Failed to load users.
        </div>
      )}

      {!isLoading && !isError && allUsers.length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-12 flex flex-col items-center justify-center text-center gap-3">
          <div className="p-4 bg-brand-50 rounded-full">
            <UsersIcon size={32} className="text-brand-300" />
          </div>
          <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">No users yet</h2>
          <p className="text-sm text-slate-400 max-w-xs">Registered users will appear here.</p>
        </div>
      )}

      {!isLoading && !isError && allUsers.length > 0 && (
        <>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by name or email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
            />
          </div>

          <div ref={containerRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
            <div
              className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
              style={{ gridTemplateColumns: gridTemplate }}
            >
              {["", "Name", "Email", "Registered"].map((label, i) => (
                <div key={i} className="relative group flex items-center overflow-hidden">
                  {i === 0 ? <span className="w-8" /> : (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                  )}
                  {i < 3 && (
                    <div
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-brand-300/40 transition-colors select-none"
                      onMouseDown={startResize(i)}
                    />
                  )}
                </div>
              ))}
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {users.length === 0 && (
                <li className="px-5 py-8 text-center text-sm text-slate-400">
                  No users match "{search}"
                </li>
              )}
              {users.map((user) => {
                const initials =
                  (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "") ||
                  user.email?.[0]?.toUpperCase() ||
                  "?";
                const fullName =
                  [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";

                return (
                  <li
                    key={user.id}
                    className="grid items-center px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4"
                    style={{ gridTemplateColumns: gridTemplate }}
                  >
                    {user.profileImageUrl ? (
                      <img
                        src={user.profileImageUrl}
                        alt={fullName}
                        className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-[#0F1E17] flex items-center justify-center text-brand-700 dark:text-white text-xs font-bold">
                        {initials}
                      </div>
                    )}

                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{fullName}</span>

                    <span className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400 truncate">
                      <Mail size={13} className="shrink-0 text-slate-400" />
                      <span className="truncate">{user.email ?? "—"}</span>
                    </span>

                    <span className="flex items-center gap-1.5 text-sm text-slate-400 tabular-nums">
                      <Calendar size={13} className="shrink-0" />
                      {new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
