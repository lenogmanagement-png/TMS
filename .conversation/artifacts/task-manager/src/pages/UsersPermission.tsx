import { useState, useEffect } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useListDepartments, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { ShieldCheck, Search, Inbox, Clock, CheckCircle2, XCircle, Building2, ArrowUpDown, ArrowUp, ArrowDown, Crown } from "lucide-react";
import { useResizableColumns } from "@/hooks/useResizableColumns";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

// Roles sub-tab
const ROLES_HEADERS = ["Created Date", "User", "Position", "Action"];
const ROLES_HEADER_FIELDS = ["createdAt", "name", null, null];
const ROLES_FR = [1, 2.5, 2.5, 1.2];

// Access sub-tab
const ACCESS_HEADERS = ["Created Date", "User", "Role", "Can Create", "Department Access", "Sub-Department Access", "Secondary Department Access", "Action"];
const ACCESS_HEADER_FIELDS = ["createdAt", "name", "role", null, "department", "subDepartment", null, null];
const ACCESS_FR = [0.9, 2, 1.2, 0.9, 2, 2, 2, 1.2];

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  createdAt: string;
};

type UserPermission = {
  canCreate: boolean;
  parentDeptId: string | null;
  subDeptId: string | null;
  role: string | null;
  isDisabled: boolean;
  isMasterDepartment: boolean;
  secondaryDeptId: string | null;
};

type AccessRequestItem = {
  id: string;
  userId: string;
  requestedDeptId: string | null;
  requestedSubDeptId: string | null;
  status: string;
  createdAt: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
};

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

async function fetchAccessRequests(): Promise<{ requests: AccessRequestItem[] }> {
  const res = await fetch("/api/access-requests", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch access requests");
  return res.json();
}

async function resolveRequest(id: string, action: "approve" | "reject"): Promise<void> {
  const res = await fetch(`/api/access-requests/${id}/${action}`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error((json as { error?: string }).error ?? `Failed to ${action}`);
  }
}

async function savePermission(userId: string, perm: UserPermission): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/users/${userId}/permissions`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(perm),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    return { ok: false, error: (json as { error?: string }).error ?? "Failed to save permission" };
  }
  return { ok: true };
}

export default function UsersPermission() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { gridTemplate: rolesGrid, startResize: startRolesResize, containerRef: rolesRef } = useResizableColumns(ROLES_FR);
  const { gridTemplate: accessGrid, startResize: startAccessResize, containerRef: accessRef } = useResizableColumns(ACCESS_FR);
  const { data: authData } = useGetCurrentAuthUser();
  const currentUserId = authData?.user?.id ?? null;
  const currentUserRole = authData?.user?.role ?? null;
  const isAdminOrAbove = currentUserRole === "super_admin" || currentUserRole === "admin";
  // Access Requests management requires super_admin, or admin explicitly granted Master Department
  const canManageAccessRequests =
    currentUserRole === "super_admin" ||
    (currentUserRole === "admin" && authData?.user?.isMasterDepartment === true);

  const [activeTab, setActiveTab] = useState<"permissions" | "access-requests">("permissions");
  const [permSubTab, setPermSubTab] = useState<"roles" | "access">("roles");

  // Job Role titles for Position dropdown
  const jobRoleRows: { id: string; title: string }[] = (() => {
    try { return JSON.parse(localStorage.getItem("job_role_rows") ?? "[]"); } catch { return []; }
  })();
  const [userPositions, setUserPositions] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("user_positions") ?? "{}"); } catch { return {}; }
  });
  function setUserPosition(userId: string, title: string) {
    setUserPositions((prev) => {
      const next = { ...prev, [userId]: title };
      localStorage.setItem("user_positions", JSON.stringify(next));
      return next;
    });
  }

  const { data: userData, isLoading: usersLoading } = useQuery({
    queryKey: ["users"],
    queryFn: fetchUsers,
  });

  const { data: permData } = useQuery({
    queryKey: ["user-permissions"],
    queryFn: fetchPermissions,
  });

  const { data: accessRequestsData, isLoading: requestsLoading } = useQuery({
    queryKey: ["access-requests"],
    queryFn: fetchAccessRequests,
    enabled: isAdminOrAbove,
  });

  const pendingRequests = (accessRequestsData?.requests ?? []).filter((r) => r.status === "pending");
  const allRequests = accessRequestsData?.requests ?? [];

  const pendingRequestByUserId = Object.fromEntries(
    pendingRequests.map((r) => [r.userId, r])
  );

  const resolveMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) =>
      resolveRequest(id, action),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ["access-requests"] });
      queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast({
        title: action === "approve" ? "Access approved" : "Request rejected",
        description:
          action === "approve"
            ? "The user's department access has been granted."
            : "The access request has been rejected.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Failed", description: err.message, variant: "destructive" });
    },
  });

  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];
  const topLevelDepts = allDepartments.filter((d) => !d.parentId);

  // Org-chart position reverse-lookup: userId → position label
  const orgAssignments: Record<string, string> = (() => {
    try { return JSON.parse(localStorage.getItem("org_chart_assignments") ?? "{}"); } catch { return {}; }
  })();
  const deptNameById = new Map(allDepartments.map((d) => [d.id, d.name]));
  function getPosition(userId: string): string | null {
    for (const [slotKey, uid] of Object.entries(orgAssignments)) {
      if (uid === userId) {
        if (slotKey === "__center__") return "Top Management";
        return deptNameById.get(slotKey) ?? null;
      }
    }
    return null;
  }

  const [permissions, setPermissions] = useState<Record<string, UserPermission>>({});
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (permData?.permissions) {
      setPermissions(permData.permissions);
    }
  }, [permData]);

  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  function handleSort(field: string) {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir("asc"); }
  }

  const allUsers = userData?.users ?? [];
  const users = allUsers.filter((u) => {
    const q = search.toLowerCase();
    const name = [u.firstName, u.lastName].filter(Boolean).join(" ").toLowerCase();
    return !q || name.includes(q) || (u.email ?? "").toLowerCase().includes(q);
  });

  const sortedUsers = sortField === null ? users : [...users].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1;
    const deptMap = new Map((deptData?.departments ?? []).map((d) => [d.id, d]));
    const getPermLocal = (uid: string) => permissions[uid] ?? { canCreate: false, parentDeptId: null, subDeptId: null, role: null, isDisabled: false, isMasterDepartment: false, secondaryDeptId: null };
    let av = "", bv = "";
    if (sortField === "name") {
      av = [a.firstName, a.lastName].filter(Boolean).join(" ") || a.email || "";
      bv = [b.firstName, b.lastName].filter(Boolean).join(" ") || b.email || "";
    } else if (sortField === "createdAt") {
      return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (sortField === "role") {
      av = getPermLocal(a.id).role ?? "";
      bv = getPermLocal(b.id).role ?? "";
    } else if (sortField === "department") {
      const pa = getPermLocal(a.id).parentDeptId;
      const pb = getPermLocal(b.id).parentDeptId;
      av = pa ? (deptMap.get(pa)?.name ?? "") : "";
      bv = pb ? (deptMap.get(pb)?.name ?? "") : "";
    } else if (sortField === "subDepartment") {
      const sa = getPermLocal(a.id).subDeptId;
      const sb = getPermLocal(b.id).subDeptId;
      av = sa ? (deptMap.get(sa)?.name ?? "") : "";
      bv = sb ? (deptMap.get(sb)?.name ?? "") : "";
    }
    return dir * av.localeCompare(bv);
  });

  function getPerm(userId: string): UserPermission {
    return permissions[userId] ?? { canCreate: false, parentDeptId: null, subDeptId: null, role: null, isDisabled: false, isMasterDepartment: false, secondaryDeptId: null };
  }

  async function toggleDisable(userId: string, disable: boolean) {
    const previous = getPerm(userId);
    setPermissions((prev) => ({ ...prev, [userId]: { ...previous, isDisabled: disable } }));

    const res = await fetch(`/api/users/${userId}/disable`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDisabled: disable }),
    });
    if (!res.ok) {
      setPermissions((prev) => ({ ...prev, [userId]: previous }));
      const json = await res.json().catch(() => ({}));
      toast({ title: "Failed", description: (json as { error?: string }).error ?? "Could not update account status", variant: "destructive" });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
  }

  async function setPerm(userId: string, patch: Partial<UserPermission>) {
    const previous = getPerm(userId);
    const updated = { ...previous, ...patch };
    setPermissions((prev) => ({ ...prev, [userId]: updated }));

    const result = await savePermission(userId, updated);

    if (!result.ok) {
      setPermissions((prev) => ({ ...prev, [userId]: previous }));
      toast({ title: "Failed to save", description: result.error, variant: "destructive" });
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
    if (userId === currentUserId) {
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    }
  }

  function getSubDepts(parentDeptId: string | null) {
    if (!parentDeptId) return [];
    return allDepartments.filter((d) => d.parentId === parentDeptId);
  }

  return (
    <div className="space-y-8 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <ShieldCheck size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Users Permission</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Configure access rights for each user
          </p>
        </div>
      </div>

      {/* ── Tabs ── */}
      {canManageAccessRequests && (
        <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab("permissions")}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
              activeTab === "permissions"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            }`}
          >
            Permissions
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("access-requests")}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
              activeTab === "access-requests"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            }`}
          >
            Access Requests
            {pendingRequests.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[11px] font-bold rounded-full bg-brand-600 text-white">
                {pendingRequests.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* ── Access Requests Tab ── */}
      {canManageAccessRequests && activeTab === "access-requests" && (
        <div className="space-y-4">
          {requestsLoading && (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-8 text-center text-slate-400 text-sm">
              Loading requests…
            </div>
          )}

          {!requestsLoading && allRequests.length === 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-12 flex flex-col items-center justify-center text-center gap-3">
              <div className="p-4 bg-brand-50 rounded-full">
                <Inbox size={32} className="text-brand-300" />
              </div>
              <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">No access requests</h2>
              <p className="text-sm text-slate-400 max-w-xs">Department access requests from users will appear here.</p>
            </div>
          )}

          {!requestsLoading && allRequests.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 grid gap-4 items-center" style={{ gridTemplateColumns: "2fr 2fr 1.5fr 1.2fr" }}>
                {["User", "Requested Department", "Status", "Action"].map((h) => (
                  <span key={h} className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">{h}</span>
                ))}
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {allRequests.map((req) => {
                  const fullName = [req.firstName, req.lastName].filter(Boolean).join(" ") || "—";
                  const initials = (req.firstName?.[0] ?? "") + (req.lastName?.[0] ?? "") || req.email?.[0]?.toUpperCase() || "?";
                  const deptName = allDepartments.find((d) => d.id === req.requestedDeptId)?.name ?? "—";
                  const subDeptName = allDepartments.find((d) => d.id === req.requestedSubDeptId)?.name ?? null;
                  const isPending = req.status === "pending";
                  const isResolving = resolveMutation.isPending && resolveMutation.variables?.id === req.id;

                  return (
                    <li key={req.id} className="grid gap-4 items-center px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors" style={{ gridTemplateColumns: "2fr 2fr 1.5fr 1.2fr" }}>
                      <div className="flex items-center gap-3 min-w-0">
                        {req.profileImageUrl ? (
                          <img src={req.profileImageUrl} alt={fullName} className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-xs font-bold shrink-0">{initials}</div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{fullName}</p>
                          <p className="text-xs text-slate-400 truncate">{req.email ?? "—"}</p>
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Building2 size={13} className="text-slate-400 shrink-0" />
                          <span className="text-sm text-slate-700 dark:text-slate-300 truncate">{deptName}</span>
                        </div>
                        {subDeptName && (
                          <p className="text-xs text-slate-400 truncate mt-0.5 pl-4.5">{subDeptName}</p>
                        )}
                      </div>

                      <div>
                        {req.status === "pending" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock size={11} /> Pending
                          </span>
                        )}
                        {req.status === "approved" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-green-50 text-green-700 border border-green-200">
                            <CheckCircle2 size={11} /> Approved
                          </span>
                        )}
                        {req.status === "rejected" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200 dark:border-red-900/50">
                            <XCircle size={11} /> Rejected
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {isPending ? (
                          <>
                            <Button
                              size="sm"
                              className="bg-brand-600 hover:bg-brand-700 text-white text-xs px-3 h-7"
                              disabled={isResolving}
                              onClick={() => resolveMutation.mutate({ id: req.id, action: "approve" })}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-red-200 dark:border-red-900/50 text-red-600 hover:bg-red-50 text-xs px-3 h-7"
                              disabled={isResolving}
                              onClick={() => resolveMutation.mutate({ id: req.id, action: "reject" })}
                            >
                              Reject
                            </Button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400 italic">—</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* ── Permissions Tab ── */}
      {(!isAdminOrAbove || activeTab === "permissions") && usersLoading && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-8 text-center text-slate-400 text-sm">
          Loading users…
        </div>
      )}

      {(!isAdminOrAbove || activeTab === "permissions") && !usersLoading && users.length === 0 && !search && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-12 flex flex-col items-center justify-center text-center gap-3">
          <div className="p-4 bg-brand-50 rounded-full">
            <ShieldCheck size={32} className="text-brand-300" />
          </div>
          <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">No users found</h2>
          <p className="text-sm text-slate-400 max-w-xs">Registered users will appear here.</p>
        </div>
      )}

      {(!isAdminOrAbove || activeTab === "permissions") && !usersLoading && allUsers.length > 0 && (
        <>
          {/* Secondary sub-tab bar */}
          <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1 w-fit">
            {(["roles", "access"] as const).map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setPermSubTab(sub)}
                className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                  permSubTab === sub
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                }`}
              >
                {sub.charAt(0).toUpperCase() + sub.slice(1)}
              </button>
            ))}
          </div>

          {/* Search */}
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

          {/* ── Roles table ── */}
          {permSubTab === "roles" && (
            <div ref={rolesRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
              <div className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4" style={{ gridTemplateColumns: rolesGrid }}>
                {ROLES_HEADERS.map((label, i) => {
                  const field = ROLES_HEADER_FIELDS[i];
                  const active = sortField === field && field !== null;
                  const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                  return (
                    <div key={label} className={`relative group flex items-center overflow-hidden ${i === 1 ? "justify-center" : ""}`}>
                      {field ? (
                        <button type="button" onClick={() => handleSort(field)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
                          <span className="truncate">{label}</span>
                          <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                      )}
                      {i < ROLES_HEADERS.length - 1 && (
                        <div className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-brand-300/40 transition-colors select-none" onMouseDown={startRolesResize(i)} />
                      )}
                    </div>
                  );
                })}
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {sortedUsers.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">No users match "{search}"</li>}
                {sortedUsers.map((user) => {
                  const initials = (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "") || user.email?.[0]?.toUpperCase() || "?";
                  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";
                  const isSelf = user.id === currentUserId;
                  return (
                    <li key={user.id} className="grid items-center px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4" style={{ gridTemplateColumns: rolesGrid }}>
                      {/* Created Date */}
                      <div className="min-w-0">
                        <p className="text-sm text-slate-700 dark:text-slate-300">{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</p>
                        <p className="text-xs text-slate-400">{new Date(user.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>
                      </div>
                      {/* User */}
                      <div className="flex items-center gap-3 min-w-0">
                        {user.profileImageUrl ? (
                          <img src={user.profileImageUrl} alt={fullName} className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-xs font-bold shrink-0">{initials}</div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{fullName}</p>
                            {isSelf && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-100 text-brand-600">You</span>}
                          </div>
                          <p className="text-xs text-slate-400 truncate">{user.email ?? "—"}</p>
                        </div>
                      </div>
                      {/* Position */}
                      <select
                        value={userPositions[user.id] ?? ""}
                        onChange={(e) => setUserPosition(user.id, e.target.value)}
                        className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
                      >
                        <option value="">— Select —</option>
                        {jobRoleRows.map((r) => <option key={r.id} value={r.title}>{r.title}</option>)}
                      </select>
                      {/* Action */}
                      <div className="flex items-center justify-center">
                        {currentUserRole === "super_admin" && !isSelf ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/users/impersonation-start/${user.id}`, { method: "POST", credentials: "include" });
                              if (res.ok) { window.location.href = "/"; }
                              else { const d = await res.json().catch(() => ({})); toast({ title: "Impersonation failed", description: (d as { error?: string }).error ?? "Unknown error", variant: "destructive" }); }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold rounded-md bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors"
                          >
                            Impersonate
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400 italic">—</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* ── Access table ── */}
          {permSubTab === "access" && (
            <div ref={accessRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
              <div className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4" style={{ gridTemplateColumns: accessGrid }}>
                {ACCESS_HEADERS.map((label, i) => {
                  const field = ACCESS_HEADER_FIELDS[i];
                  const active = sortField === field && field !== null;
                  const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                  return (
                    <div key={label} className={`relative group flex items-center overflow-hidden ${i === 1 ? "justify-center" : ""}`}>
                      {field ? (
                        <button type="button" onClick={() => handleSort(field)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
                          <span className="truncate">{label}</span>
                          <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                      )}
                      {i < ACCESS_HEADERS.length - 1 && (
                        <div className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-brand-300/40 transition-colors select-none" onMouseDown={startAccessResize(i)} />
                      )}
                    </div>
                  );
                })}
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {sortedUsers.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">No users match "{search}"</li>}
                {sortedUsers.map((user) => {
                  const perm = getPerm(user.id);
                  const subDepts = getSubDepts(perm.parentDeptId);
                  const isSelf = user.id === currentUserId;
                  const isProtected =
                    (currentUserRole === "user" && (perm.role === "super_admin" || perm.role === "admin")) ||
                    (currentUserRole === "admin" && perm.role === "super_admin");
                  const initials = (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "") || user.email?.[0]?.toUpperCase() || "?";
                  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";
                  const pendingRequest = pendingRequestByUserId[user.id] ?? null;
                  return (
                    <li key={user.id} className="grid items-center px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4" style={{ gridTemplateColumns: accessGrid }}>
                      {/* Created Date */}
                      <div className="min-w-0">
                        <p className="text-sm text-slate-700 dark:text-slate-300">{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</p>
                        <p className="text-xs text-slate-400">{new Date(user.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>
                      </div>
                      {/* User */}
                      <div className="flex items-center gap-3 min-w-0">
                        {user.profileImageUrl ? (
                          <img src={user.profileImageUrl} alt={fullName} className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-xs font-bold shrink-0">{initials}</div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{fullName}</p>
                            {isSelf && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-100 text-brand-600">You</span>}
                          </div>
                          <p className="text-xs text-slate-400 truncate">{user.email ?? "—"}</p>
                        </div>
                      </div>
                      {/* Role */}
                      <div className="min-w-0">
                        {isAdminOrAbove && !isSelf && !isProtected ? (
                          <select
                            value={perm.role ?? "user"}
                            onChange={(e) => setPerm(user.id, { role: e.target.value as "super_admin" | "admin" | "user" })}
                            disabled={currentUserRole !== "super_admin" && perm.role === "super_admin"}
                            className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {currentUserRole === "super_admin" && <option value="super_admin">Super Admin</option>}
                            <option value="admin">Admin</option>
                            <option value="user">User</option>
                          </select>
                        ) : (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                            perm.role === "super_admin"
                              ? "bg-purple-50 text-purple-700 border-purple-200"
                              : perm.role === "admin"
                              ? "bg-brand-50 text-brand-700 border-brand-200"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                          }`}>
                            {perm.role === "super_admin" ? "Super Admin" : perm.role === "admin" ? "Admin" : "User"}
                          </span>
                        )}
                      </div>
                      {/* Can Create */}
                      <div className="flex justify-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={perm.canCreate}
                          onClick={() => setPerm(user.id, { canCreate: !perm.canCreate })}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${perm.canCreate ? "bg-brand-600" : "bg-slate-200 dark:bg-slate-700"}`}
                        >
                          <span className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white dark:bg-slate-800 shadow-sm ring-0 transition-transform ${perm.canCreate ? "translate-x-4" : "translate-x-0"}`} />
                        </button>
                      </div>
                      {/* Department Access */}
                      {pendingRequest ? (
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                            <Clock size={11} /> Pending review
                          </span>
                          {(() => {
                            const reqDept = allDepartments.find((d) => d.id === pendingRequest.requestedDeptId);
                            return reqDept ? <span className="text-xs text-slate-500 dark:text-slate-400 truncate" title={reqDept.name}>({reqDept.name})</span> : null;
                          })()}
                        </div>
                      ) : (
                        <div className="flex items-center min-w-0">
                          {perm.isMasterDepartment ? (
                            <div className="w-full flex items-center gap-1 text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-800 opacity-40 cursor-not-allowed select-none truncate">
                              <span className="truncate text-slate-700 dark:text-slate-300">{topLevelDepts.find((d) => d.id === perm.parentDeptId)?.name ?? "All Departments"}</span>
                              <Crown size={13} className="shrink-0 text-amber-500" title="Master Department" />
                            </div>
                          ) : (
                            <select
                              value={perm.parentDeptId ?? ""}
                              onChange={(e) => setPerm(user.id, { parentDeptId: e.target.value || null, subDeptId: null })}
                              disabled={isProtected}
                              className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {perm.role !== "admin" && perm.role !== "user" && (
                                <option value="" disabled={currentUserRole !== "super_admin"}>All Departments</option>
                              )}
                              {topLevelDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                            </select>
                          )}
                        </div>
                      )}
                      {/* Sub-Department Access */}
                      <select
                        value={perm.subDeptId ?? ""}
                        onChange={(e) => setPerm(user.id, { subDeptId: e.target.value || null })}
                        disabled={isProtected || !!pendingRequest || perm.isMasterDepartment || !perm.parentDeptId || subDepts.length === 0}
                        className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {pendingRequest ? "Pending review" : !perm.parentDeptId ? "Select a department first" : subDepts.length === 0 ? "No sub-departments" : "All Sub-departments"}
                        </option>
                        {!pendingRequest && subDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                      {/* Secondary Department Access */}
                      <select
                        value={perm.secondaryDeptId ?? ""}
                        onChange={(e) => setPerm(user.id, { secondaryDeptId: e.target.value || null })}
                        disabled={isProtected || perm.role !== "admin"}
                        className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <option value="">None</option>
                        {topLevelDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                      {/* Action */}
                      <div className="flex flex-row items-center justify-center gap-1.5">
                        {isSelf || isProtected ? (
                          <span className="text-xs text-slate-400 italic">—</span>
                        ) : perm.isDisabled ? (
                          <button type="button" onClick={() => toggleDisable(user.id, false)} className="px-3 py-1.5 text-xs font-semibold rounded-md bg-brand-50 text-brand-700 border border-brand-200 hover:bg-brand-100 transition-colors">Enable Account</button>
                        ) : (
                          <button type="button" onClick={() => toggleDisable(user.id, true)} className="px-3 py-1.5 text-xs font-semibold rounded-md bg-red-50 text-red-700 border border-red-200 dark:border-red-900/50 hover:bg-red-100 transition-colors">Disable Account</button>
                        )}
                        {!isSelf && !isProtected && perm.role === "admin" && !perm.isMasterDepartment && !!perm.parentDeptId && (
                          <button type="button" onClick={() => setPerm(user.id, { isMasterDepartment: true })} className="px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 hover:bg-slate-200 transition-colors">Master Department</button>
                        )}
                        {!isSelf && !isProtected && perm.role === "admin" && perm.isMasterDepartment && (
                          <button type="button" onClick={() => setPerm(user.id, { isMasterDepartment: false })} className="px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors">Disable Master Dept</button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}

    </div>
  );
}
