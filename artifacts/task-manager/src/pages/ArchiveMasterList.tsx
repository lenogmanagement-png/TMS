import { useQuery } from "@tanstack/react-query";
import { useListTasks, useListDepartments, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { CheckSquare, Search, AlertCircle, CheckCircle2, MinusCircle, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useResizableColumns } from "@/hooks/useResizableColumns";

type UserRecord = {
  id: string;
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

const CUSTOM_STATUS_OPTIONS = [
  { value: "completed",   label: "Completed",   colors: "bg-green-100 text-green-700" },
  { value: "in_progress", label: "In Progress",  colors: "bg-brand-100 text-brand-700" },
  { value: "pending",     label: "Pending",      colors: "bg-amber-100 text-amber-700" },
  { value: "delayed",     label: "Delayed",      colors: "bg-red-100 text-red-700" },
] as const;

function customStatusColors(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.colors ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
}

function customStatusLabel(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.label ?? "—";
}

const HEADERS = ["Timestamp", "Description", "PIC", "Priority", "Department", "Sub-department", "Previous Status", "Current Status", "Due Date", "Complete Date"];
const HEADER_FIELDS = ["createdAt", "title", "pic", "priority", "department", "subDepartment", "previousStatus", "currentStatus", "dueDate", "completedAt"];
const FR_WEIGHTS = [1, 2, 1.5, 1, 1.5, 1.5, 1.2, 1.2, 1.2, 1.2];
const PRIORITY_ORDER: Record<string, number> = { low: 0, medium: 1, high: 2 };

export default function ArchiveMasterList() {
  const { data, isLoading } = useListTasks();
  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];
  const [search, setSearch] = useState("");
  const [selectedDeptId, setSelectedDeptId] = useState("all");
  const [selectedSubDeptId, setSelectedSubDeptId] = useState("all");
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const today = new Date();
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 6);
  const toDateStr = (d: Date) => d.toISOString().split("T")[0];

  const [dateFrom, setDateFrom] = useState<string>(toDateStr(sevenDaysAgo));
  const [dateTo, setDateTo] = useState<string>(toDateStr(today));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  function handleSort(field: string) {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir("asc"); }
  }

  const { gridTemplate, startResize, containerRef } = useResizableColumns(FR_WEIGHTS);

  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user ?? null;
  const isRestrictedUser = currentUser != null && currentUser.role !== "super_admin" && currentUser.role !== "admin" && !!currentUser.parentDeptId;
  const isAdminOrAbove = currentUser?.role === "super_admin" || currentUser?.role === "admin";

  const { data: userData } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });
  const userMap = new Map(
    (userData?.users ?? []).map((u) => [
      u.id,
      [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "—",
    ])
  );

  const deptMap = new Map(allDepartments.map((d) => [d.id, d]));
  const parentDepts = allDepartments.filter((d) => !d.parentId);
  const subDepts = selectedDeptId !== "all"
    ? allDepartments.filter((d) => d.parentId === selectedDeptId)
    : [];

  function getDeptDisplay(departmentId: string | null | undefined): { parentName: string | null; subName: string | null } {
    if (!departmentId) return { parentName: null, subName: null };
    const dept = deptMap.get(departmentId);
    if (!dept) return { parentName: null, subName: null };
    if (dept.parentId) {
      const parent = deptMap.get(dept.parentId);
      return { parentName: parent?.name ?? null, subName: dept.name };
    }
    return { parentName: dept.name, subName: null };
  }

  const completedTasks = (data?.tasks ?? []).filter((t) => {
    if (t.status !== "done") return false;
    if (isRestrictedUser) {
      const dept = deptMap.get(t.departmentId ?? "");
      const rootId = dept?.parentId ?? dept?.id ?? null;
      if (rootId !== currentUser!.parentDeptId) return false;
      if (currentUser!.subDeptId && t.departmentId !== currentUser!.subDeptId) return false;
    }
    return true;
  });

  const filteredTasks = completedTasks.filter((task) => {
    if (search && !task.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (isAdminOrAbove && selectedDeptId !== "all") {
      const dept = deptMap.get(task.departmentId ?? "");
      if (!dept) return false;
      const rootId = dept.parentId ?? dept.id;
      if (rootId !== selectedDeptId) return false;
      if (selectedSubDeptId !== "all" && task.departmentId !== selectedSubDeptId) return false;
    }
    const taskDate = task.createdAt ? task.createdAt.split("T")[0] : null;
    if (dateFrom && taskDate && taskDate < dateFrom) return false;
    if (dateTo && taskDate && taskDate > dateTo) return false;
    return true;
  });

  const sortedTasks = sortField === null ? filteredTasks : [...filteredTasks].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortField === "createdAt") return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (sortField === "completedAt") return dir * (new Date(a.updatedAt ?? a.createdAt).getTime() - new Date(b.updatedAt ?? b.createdAt).getTime());
    if (sortField === "dueDate") {
      const ad = a.dueDate ? new Date(a.dueDate).getTime() : (dir > 0 ? Infinity : -Infinity);
      const bd = b.dueDate ? new Date(b.dueDate).getTime() : (dir > 0 ? Infinity : -Infinity);
      return dir * (ad - bd);
    }
    if (sortField === "priority") return dir * ((PRIORITY_ORDER[a.priority ?? ""] ?? -1) - (PRIORITY_ORDER[b.priority ?? ""] ?? -1));
    let av = "", bv = "";
    if (sortField === "title") { av = a.title; bv = b.title; }
    else if (sortField === "pic") { av = userMap.get(a.picUserId ?? "") ?? ""; bv = userMap.get(b.picUserId ?? "") ?? ""; }
    else if (sortField === "department") { av = getDeptDisplay(a.departmentId).parentName ?? ""; bv = getDeptDisplay(b.departmentId).parentName ?? ""; }
    else if (sortField === "subDepartment") { av = getDeptDisplay(a.departmentId).subName ?? ""; bv = getDeptDisplay(b.departmentId).subName ?? ""; }
    else if (sortField === "previousStatus") { av = a.previousStatus ?? ""; bv = b.previousStatus ?? ""; }
    else if (sortField === "currentStatus") { av = a.currentStatus ?? ""; bv = b.currentStatus ?? ""; }
    return dir * av.localeCompare(bv);
  });

  const totalPages = Math.max(1, Math.ceil(sortedTasks.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedTasks = sortedTasks.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-green-100 rounded-xl text-green-600 dark:bg-[#2D4A35] dark:text-white">
          <CheckSquare size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Master List (Complete)</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            {filteredTasks.length} completed task{filteredTasks.length !== 1 ? "s" : ""}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="relative flex-1 min-w-48">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search completed tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 border-none shadow-none focus-visible:ring-1 focus-visible:ring-green-600 bg-slate-50 dark:bg-slate-900 font-medium"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">From</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 cursor-pointer"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">To</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 cursor-pointer"
          />
        </div>
        {isAdminOrAbove && (
          <>
            <Select value={selectedDeptId} onValueChange={(v) => { setSelectedDeptId(v); setSelectedSubDeptId("all"); }}>
              <SelectTrigger className="w-44 text-sm h-9">
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {parentDepts.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {subDepts.length > 0 && (
              <Select value={selectedSubDeptId} onValueChange={setSelectedSubDeptId}>
                <SelectTrigger className="w-44 text-sm h-9">
                  <SelectValue placeholder="All Sub-Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sub-Departments</SelectItem>
                  {subDepts.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-14 bg-slate-200 dark:bg-slate-700 animate-pulse rounded-lg border border-slate-100 dark:border-slate-700/50" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-center py-24 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 border-dashed"
        >
          <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-4 text-green-400 border border-green-100">
            <CheckSquare size={24} />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">No completed tasks</h3>
          <p className="text-slate-500 dark:text-slate-400 font-medium">Tasks marked as "Done" will appear here.</p>
        </motion.div>
      ) : (
        <>
        <div ref={containerRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
          <div
            className="grid items-center px-5 py-3 bg-green-50 border-b border-green-100 gap-4"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {HEADERS.map((label, i) => {
              const field = HEADER_FIELDS[i];
              const active = sortField === field && field !== null;
              const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <div key={label} className="relative group flex items-center overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleSort(field)}
                    className="flex items-center gap-1 text-xs font-semibold text-green-700 uppercase tracking-wide truncate hover:text-green-900 transition-colors"
                  >
                    <span className="truncate">{label}</span>
                    <SortIcon size={10} className={active ? "text-green-600 shrink-0" : "text-green-300 shrink-0"} />
                  </button>
                  {i < HEADERS.length - 1 && (
                    <div
                      className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-green-400/15 transition-colors select-none"
                      onMouseDown={startResize(i)}
                    >
                      <span className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-full bg-slate-300/70 group-hover/handle:bg-green-500 transition-colors" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
            <AnimatePresence>
              {pagedTasks.map((task, i) => {
                const priorityConfig = {
                  high: { icon: AlertCircle, color: "text-red-500", label: "High" },
                  medium: { icon: MinusCircle, color: "text-amber-500", label: "Medium" },
                  low: { icon: CheckCircle2, color: "text-green-500", label: "Low" },
                }[task.priority] ?? { icon: MinusCircle, color: "text-slate-400", label: task.priority };
                const PriorityIcon = priorityConfig.icon;
                const { parentName, subName } = getDeptDisplay(task.departmentId);

                return (
                  <motion.li
                    key={task.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ delay: i * 0.03 }}
                    className="grid items-center px-5 py-3.5 hover:bg-green-50/40 transition-colors gap-4"
                    style={{ gridTemplateColumns: gridTemplate }}
                  >
                    <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                    <span className="text-sm text-slate-900 dark:text-slate-100 truncate">
                      {task.description || <span className="text-slate-200">—</span>}
                    </span>
                    <span className="text-sm text-slate-600 dark:text-slate-400 truncate font-medium">
                      {task.picUserId ? (userMap.get(task.picUserId) ?? "—") : <span className="text-slate-300">—</span>}
                    </span>
                    <div className={`flex items-center gap-1.5 text-sm font-medium ${priorityConfig.color}`}>
                      <PriorityIcon size={14} />
                      <span>{priorityConfig.label}</span>
                    </div>
                    <div>
                      {parentName ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 text-xs font-medium truncate max-w-full">
                          {parentName}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    <div>
                      {subName ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs font-medium truncate max-w-full">
                          {subName}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    <div>
                      {task.previousStatus ? (
                        <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium ${customStatusColors(task.previousStatus)}`}>
                          {customStatusLabel(task.previousStatus)}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    <div>
                      {task.currentStatus ? (
                        <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium ${customStatusColors(task.currentStatus)}`}>
                          {customStatusLabel(task.currentStatus)}
                        </span>
                      ) : (
                        <span className="text-slate-200 text-sm">—</span>
                      )}
                    </div>
                    <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      {task.dueDate
                        ? new Date(task.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                        : <span className="text-slate-300">—</span>}
                    </span>
                    <span className="text-sm text-green-700 tabular-nums font-medium">
                      {task.completedAt
                        ? new Date(task.completedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                        : <span className="text-slate-300">—</span>}
                    </span>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        </div>

        {/* Pagination controls */}
        <div className="flex items-center justify-between px-1 pt-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Rows per page</span>
            <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
              <SelectTrigger className="h-8 w-20 text-xs border-slate-200 dark:border-slate-700">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 25, 50, 100].map((n) => (
                  <SelectItem key={n} value={String(n)} className="text-xs">{n}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {sortedTasks.length === 0 ? "0" : `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, sortedTasks.length)}`} of {sortedTasks.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="h-8 w-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed text-xs font-medium"
              >
                ‹
              </button>
              <span className="text-xs text-slate-600 dark:text-slate-400 px-1 tabular-nums">{currentPage} / {totalPages}</span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="h-8 w-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed text-xs font-medium"
              >
                ›
              </button>
            </div>
          </div>
        </div>
        </>
      )}
    </div>
  );
}
