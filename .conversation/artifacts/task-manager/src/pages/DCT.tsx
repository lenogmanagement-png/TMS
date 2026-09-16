import { useState, useEffect, Fragment } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useListDepartments, useListTasks, useCreateTask, useUpdateTask, useDeleteTask, getListTasksQueryKey, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { TaskForm, type UserOption } from "@/components/TaskForm";
import { Plus, ArrowUpDown, ArrowUp, ArrowDown, ChevronRight, Edit, Trash2, Archive } from "lucide-react";
import { Link } from "wouter";
import { ConfirmDialog } from "@/components/ConfirmDialog";

type TaskType = "new" | "current" | "archive";

type IncompleteTask = {
  id: string;
  title: string;
  description?: string | null;
  status: "todo" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  dueDate?: Date | null;
  departmentId?: string | null;
  currentStatus?: string | null;
  picUserId?: string | null;
};

type UserRecord    = { id: string; email: string | null; firstName: string | null; lastName: string | null; profileImageUrl: string | null };
type UserPermission = { canCreate: boolean; parentDeptId: string | null; subDeptId: string | null; role: string | null; secondaryDeptId?: string | null };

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

const TASK_TYPE_OPTIONS: { value: TaskType; label: string }[] = [
  { value: "new",     label: "New" },
  { value: "current", label: "Current" },
  { value: "archive", label: "Archive" },
];

const STATUS_BADGE: Record<string, string> = {
  todo:        "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",
  in_progress: "bg-brand-100 text-brand-700",
};
const STATUS_LABEL: Record<string, string> = {
  todo:        "To Do",
  in_progress: "In Progress",
};
const PRIORITY_BADGE: Record<string, string> = {
  low:    "bg-green-100 text-green-700",
  medium: "bg-amber-100 text-amber-700",
  high:   "bg-red-100 text-red-700",
};
const AVATAR_PALETTE = [
  "bg-brand-100 text-brand-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-emerald-100 text-emerald-700",
  "bg-sky-100 text-sky-700",
];

function currentPeriod(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${yy}${mm}`;
}

function peekNextDctCode(abbreviation: string): string {
  const period = currentPeriod();
  const abbr = abbreviation.trim().toUpperCase() || "DCT";
  const key = `dct_counter_${abbr}_${period}`;
  const current = parseInt(localStorage.getItem(key) ?? "0", 10);
  return `${abbr}-${period}-${String(current + 1).padStart(3, "0")}`;
}

function generateDctCode(abbreviation: string): string {
  const period = currentPeriod();
  const abbr = abbreviation.trim().toUpperCase() || "DCT";
  const key = `dct_counter_${abbr}_${period}`;
  const current = parseInt(localStorage.getItem(key) ?? "0", 10);
  const next = current + 1;
  localStorage.setItem(key, String(next));
  return `${abbr}-${period}-${String(next).padStart(3, "0")}`;
}

type AddDCTPayload = {
  title: string;
  deptId: string;
  deptName: string;
  deptAbbreviation: string;
  linkedTasks: IncompleteTask[];
  permDeptIds: string[];
  assignee: string;
};

type EditDCTPayload = {
  description: string;
  subTasks: IncompleteTask[];
  permDeptIds: string[];
  assignee: string;
};

function AddDCTForm({
  departments,
  usersForForm,
  incompleteTasks,
  tasksLoading,
  onClose,
  onAdd,
  lockedDeptId,
}: {
  departments: import("@workspace/api-client-react").Department[];
  usersForForm: UserOption[];
  incompleteTasks: IncompleteTask[];
  tasksLoading: boolean;
  onClose: () => void;
  onAdd: (payload: AddDCTPayload) => void;
  lockedDeptId?: string | null;
}) {
  const queryClient                    = useQueryClient();
  const createTask                     = useCreateTask();

  const [dctTitle, setDctTitle]       = useState("");
  const [titleError, setTitleError]   = useState("");
  const [dctDept, setDctDept]         = useState<string>(() => lockedDeptId ?? "");
  const [deptError, setDeptError]     = useState("");
  const [taskType, setTaskType]       = useState<TaskType | "">("");
  const [typeError, setTypeError]     = useState("");
  const [permDeptIds, setPermDeptIds]     = useState<Set<string>>(new Set());
  const [showSubDepts, setShowSubDepts]   = useState<boolean>(false);
  const [selectedIds, setSelectedIds]     = useState<Set<string>>(new Set());
  const [selError, setSelError]       = useState("");

  function togglePermDept(id: string) {
    setPermDeptIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const [deptFilter, setDeptFilter]       = useState<string>(() => lockedDeptId ?? "all");
  const [subDeptFilter, setSubDeptFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery]     = useState<string>("");
  const [taskPage, setTaskPage]           = useState<number>(0);

  useEffect(() => { setTaskPage(0); }, [deptFilter, subDeptFilter, searchQuery]);

  const subDepartments = deptFilter === "all"
    ? []
    : departments.filter((d) => d.parentId === deptFilter);

  const visibleTasks = incompleteTasks.filter((t) => {
    const subDeptIdsForFilter = deptFilter === "all"
      ? []
      : departments.filter((d) => d.parentId === deptFilter).map((d) => d.id);
    const matchesDept =
      deptFilter === "all" ||
      t.departmentId === deptFilter ||
      subDeptIdsForFilter.includes(t.departmentId ?? "");
    const matchesSubDept = subDeptFilter === "all" || t.departmentId === subDeptFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q
      || t.title.toLowerCase().includes(q)
      || (t.description ?? "").toLowerCase().includes(q);
    return matchesDept && matchesSubDept && matchesSearch;
  });

  const TASKS_PER_PAGE = 10;
  const totalTaskPages = Math.max(1, Math.ceil(visibleTasks.length / TASKS_PER_PAGE));
  const pagedTasks = visibleTasks.slice(taskPage * TASKS_PER_PAGE, (taskPage + 1) * TASKS_PER_PAGE);

  function toggleTask(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
    setSelError("");
  }

  function validateParent() {
    let ok = true;
    if (taskType !== "new" && !dctTitle.trim()) { setTitleError("DCT title is required."); ok = false; }
    if (!dctDept)         { setDeptError("Please select a department."); ok = false; }
    if (!taskType)        { setTypeError("Please select a task type."); ok = false; }
    return ok;
  }

  function buildPayload(): AddDCTPayload | null {
    const dept = departments.find((d) => d.id === dctDept);
    if (!dept) return null;
    const linked = incompleteTasks.filter((t) => selectedIds.has(t.id));
    return {
      title:            dctTitle.trim(),
      deptId:           dept.id,
      deptName:         dept.name,
      deptAbbreviation: dept.dctAbbreviation ?? "",
      linkedTasks:      linked,
      permDeptIds:      [...permDeptIds],
      assignee:         "",
    };
  }

  function handleSimpleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (taskType !== "new" && !dctTitle.trim()) { setTitleError("DCT title is required."); return; }
    if (!dctDept)         { setDeptError("Please select a department."); return; }
    if (!taskType)        { setTypeError("Please select a task type."); return; }
    if (taskType === "current" && selectedIds.size === 0) {
      setSelError("Please select at least one task.");
      return;
    }
    const payload = buildPayload();
    if (payload) onAdd(payload);
    onClose();
  }

  return (
    <div className="flex-1 overflow-y-auto space-y-5 py-2 pr-6 -mr-6 min-h-0">

      {/* ── Parent section ── */}
      {taskType !== "new" && (
      <div className="space-y-1.5">
        <Label htmlFor="dct-parent-title" className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Title <span className="text-red-500">*</span>
        </Label>
        <Input
          id="dct-parent-title"
          placeholder="Enter DCT title"
          value={dctTitle}
          onChange={(e) => { setDctTitle(e.target.value); setTitleError(""); }}
          className={`h-9 border-slate-200 dark:border-slate-700 ${titleError ? "border-red-400" : ""}`}
        />
        {titleError && <p className="text-xs text-red-500">{titleError}</p>}
      </div>
      )}

      {/* ── Department ownership ── */}
      <div className="space-y-1.5">
        <Label htmlFor="dct-dept" className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Department <span className="text-red-500">*</span>
        </Label>
        {lockedDeptId ? (
          <div className="h-9 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-300 font-medium">
            {departments.find((d) => d.id === lockedDeptId)?.name ?? "—"}
          </div>
        ) : (
          <Select
            value={dctDept}
            onValueChange={(v) => { setDctDept(v); setDeptError(""); }}
          >
            <SelectTrigger
              id="dct-dept"
              className={`h-9 border-slate-200 dark:border-slate-700 ${deptError ? "border-red-400" : ""}`}
            >
              <SelectValue placeholder="Select department" />
            </SelectTrigger>
            <SelectContent>
              {departments.filter((d) => !d.parentId).map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {deptError && <p className="text-xs text-red-500">{deptError}</p>}
        {dctDept && (() => {
          const dept = departments.find((d) => d.id === dctDept);
          const abbr = dept?.dctAbbreviation ?? "";
          const preview = peekNextDctCode(abbr);
          return (
            <p className="text-[11px] text-slate-400 mt-1">
              Generated code: <span className="font-mono font-semibold text-slate-600 dark:text-slate-400">{preview}</span>
            </p>
          );
        })()}
      </div>

      {/* ── Divider ── */}
      <div className="border-t border-slate-100 dark:border-slate-700/50" />

      {/* ── Tasks Type ── */}
      <div className="space-y-1.5">
        <Label htmlFor="dct-task-type" className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Task Type <span className="text-red-500">*</span>
        </Label>
        <Select
          value={taskType}
          onValueChange={(v) => { setTaskType(v as TaskType); setTypeError(""); }}
        >
          <SelectTrigger
            id="dct-task-type"
            className={`h-9 border-slate-200 dark:border-slate-700 ${typeError ? "border-red-400" : ""}`}
          >
            <SelectValue placeholder="Select type" />
          </SelectTrigger>
          <SelectContent>
            {TASK_TYPE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {typeError && <p className="text-xs text-red-500">{typeError}</p>}
      </div>

      {/* ── Department Access Permission (hidden for "Current" — shown inside its form) ── */}
      {taskType !== "current" && (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Department Access Permission
          </Label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Sub-Department</span>
            <button
              type="button"
              role="switch"
              aria-checked={showSubDepts}
              onClick={() => setShowSubDepts((v) => !v)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                showSubDepts ? "bg-brand-600" : "bg-slate-200 dark:bg-slate-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white dark:bg-slate-800 shadow-sm transition-transform ${
                  showSubDepts ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {departments.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No departments available.</p>
        ) : (() => {
          const parents = departments.filter((d) => !d.parentId);
          const allVisibleIds = [
            ...parents.map((p) => p.id),
            ...(showSubDepts ? departments.filter((d) => !!d.parentId).map((d) => d.id) : []),
          ];
          const allChecked = allVisibleIds.length > 0 && allVisibleIds.every((id) => permDeptIds.has(id));

          function toggleAll() {
            if (allChecked) {
              setPermDeptIds(new Set());
            } else {
              setPermDeptIds(new Set(allVisibleIds));
            }
          }

          return (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 space-y-3">
              {/* All Departments */}
              <label className="flex items-center gap-2 cursor-pointer group pb-2 border-b border-slate-200 dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={toggleAll}
                  className="accent-brand-600 w-3.5 h-3.5 shrink-0"
                />
                <span className={`text-xs font-semibold leading-tight transition-colors ${
                  allChecked ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"
                }`}>
                  All Departments
                </span>
              </label>

              {parents.map((parent) => {
                const subs = departments.filter((d) => d.parentId === parent.id);
                return (
                  <div key={parent.id}>
                    {/* Parent dept checkbox */}
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={permDeptIds.has(parent.id)}
                        onChange={() => togglePermDept(parent.id)}
                        className="accent-brand-600 w-3.5 h-3.5 shrink-0"
                      />
                      <span className={`text-xs font-medium leading-tight truncate transition-colors ${
                        permDeptIds.has(parent.id) ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"
                      }`}>
                        {parent.name}
                      </span>
                    </label>

                    {/* Sub-dept checkboxes (only when toggle is on and subs exist) */}
                    {showSubDepts && subs.length > 0 && (
                      <div className="ml-5 mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
                        {subs.map((sub) => (
                          <label key={sub.id} className="flex items-center gap-2 cursor-pointer group">
                            <input
                              type="checkbox"
                              checked={permDeptIds.has(sub.id)}
                              onChange={() => togglePermDept(sub.id)}
                              className="accent-brand-600 w-3 h-3 shrink-0"
                            />
                            <span className={`text-[11px] leading-tight truncate transition-colors ${
                              permDeptIds.has(sub.id) ? "text-brand-600 font-medium" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200"
                            }`}>
                              {sub.name}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
      )}

      {/* ── When "New" — full Master List fields ── */}
      {taskType === "new" && (
        <>
          <div className="border-t border-dashed border-slate-200 dark:border-slate-700" />
          <p className="text-xs text-slate-400 -mt-2">Fill in the task details below</p>
          <TaskForm
            defaultValues={{ status: "todo", priority: "medium" }}
            hideTitle
            isLoading={createTask.isPending}
            onSubmit={(data) => {
              if (!dctDept) { setDeptError("Please select a department."); return; }
              const dept = departments.find((d) => d.id === dctDept);
              if (!dept) return;
              const taskTitle = (data.description?.trim() || "DCT Task");
              createTask.mutate(
                {
                  data: {
                    title:        taskTitle,
                    description:  data.description ?? undefined,
                    status:       (data.status as "todo" | "in_progress") ?? "todo",
                    priority:     (data.priority as "low" | "medium" | "high") ?? "medium",
                    dueDate:      data.dueDate ? new Date(data.dueDate) : undefined,
                    departmentId: data.departmentId ?? null,
                    picUserId:    data.picUserId ?? null,
                  },
                },
                {
                  onSuccess: (createdTask) => {
                    const linkedTask: IncompleteTask = {
                      id:            createdTask.id,
                      title:         createdTask.title ?? "",
                      description:   createdTask.description ?? null,
                      status:        (createdTask.status as IncompleteTask["status"]) ?? "todo",
                      priority:      (createdTask.priority as "low" | "medium" | "high") ?? "medium",
                      dueDate:       createdTask.dueDate ? new Date(createdTask.dueDate) : null,
                      departmentId:  createdTask.departmentId ?? null,
                      currentStatus: null,
                      picUserId:     createdTask.picUserId ?? null,
                    };
                    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
                    onAdd({
                      title:            dctTitle.trim() || taskTitle,
                      deptId:           dept.id,
                      deptName:         dept.name,
                      deptAbbreviation: dept.dctAbbreviation ?? "",
                      linkedTasks:      [linkedTask],
                      permDeptIds:      [...permDeptIds],
                      assignee:         "",
                    });
                    onClose();
                  },
                }
              );
            }}
            departments={departments}
            users={usersForForm}
          />
        </>
      )}

      {/* ── When "Current" — task checklist ── */}
      {taskType === "current" && (
        <form onSubmit={handleSimpleSubmit} className="space-y-3">
          <div className="border-t border-dashed border-slate-200 dark:border-slate-700" />

          {/* Search */}
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <Input
              placeholder="Search tasks…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 pl-8 text-xs border-slate-200 dark:border-slate-700"
            />
          </div>

          {/* Department filter */}
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500 dark:text-slate-400 font-medium shrink-0 w-28">Department</label>
            {lockedDeptId ? (
              <div className="h-8 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300 font-medium flex-1">
                {departments.find((d) => d.id === lockedDeptId)?.name ?? "—"}
              </div>
            ) : (
              <Select
                value={deptFilter}
                onValueChange={(v) => { setDeptFilter(v); setSubDeptFilter("all"); }}
              >
                <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 flex-1">
                  <SelectValue placeholder="All departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All departments</SelectItem>
                  {departments.filter((d) => !d.parentId).map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Sub-Department filter */}
          <div className="flex items-center gap-2">
            <label className={`text-xs font-medium shrink-0 w-28 ${deptFilter === "all" ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
              Sub-Department
            </label>
            <Select
              value={subDeptFilter}
              onValueChange={(v) => setSubDeptFilter(v)}
              disabled={deptFilter === "all"}
            >
              <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 flex-1 disabled:opacity-40 disabled:cursor-not-allowed">
                <SelectValue placeholder={deptFilter === "all" ? "Select department first" : "All sub-departments"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sub-departments</SelectItem>
                {subDepartments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Select tasks to link</p>
            {!tasksLoading && visibleTasks.length > 0 && (
              <p className="text-[11px] text-slate-400">
                {visibleTasks.length} task{visibleTasks.length !== 1 ? "s" : ""}
                {selectedIds.size > 0 && <span className="ml-1 text-brand-600 font-medium">· {selectedIds.size} selected</span>}
              </p>
            )}
          </div>
          {tasksLoading ? (
            <div className="space-y-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-10 bg-slate-100 dark:bg-slate-800 animate-pulse rounded-lg" />
              ))}
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-400 bg-slate-50 dark:bg-slate-900 rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
              {incompleteTasks.length === 0 ? "No tasks found in Master List." : "No tasks found for this department."}
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/50">
                {pagedTasks.map((task) => (
                  <label
                    key={task.id}
                    className={`flex items-start gap-3 px-3 py-2.5 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                      selectedIds.has(task.id) ? "bg-brand-50" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(task.id)}
                      onChange={() => toggleTask(task.id)}
                      className="mt-0.5 accent-brand-600 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-snug line-clamp-2">
                        {task.description ?? <span className="italic text-slate-400">No description</span>}
                      </p>
                    </div>
                  </label>
                ))}
              </div>

              {/* Pagination controls */}
              {totalTaskPages > 1 && (
                <div className="flex items-center justify-between pt-0.5">
                  <button
                    type="button"
                    onClick={() => setTaskPage((p) => Math.max(0, p - 1))}
                    disabled={taskPage === 0}
                    className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                    Prev
                  </button>
                  <span className="text-[11px] text-slate-400">
                    Page {taskPage + 1} of {totalTaskPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTaskPage((p) => Math.min(totalTaskPages - 1, p + 1))}
                    disabled={taskPage >= totalTaskPages - 1}
                    className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    Next
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
                  </button>
                </div>
              )}
            </>
          )}
          {selError && <p className="text-xs text-red-500">{selError}</p>}

          {/* ── Department Access Permission (inside Current form) ── */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Department Access Permission
              </Label>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Sub-Department</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showSubDepts}
                  onClick={() => setShowSubDepts((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                    showSubDepts ? "bg-brand-600" : "bg-slate-200 dark:bg-slate-700"
                  }`}
                >
                  <span className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white dark:bg-slate-800 shadow-sm transition-transform ${
                    showSubDepts ? "translate-x-4" : "translate-x-0"
                  }`} />
                </button>
              </div>
            </div>
            {departments.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No departments available.</p>
            ) : (() => {
              const parents = departments.filter((d) => !d.parentId);
              const allVisibleIds = [
                ...parents.map((p) => p.id),
                ...(showSubDepts ? departments.filter((d) => !!d.parentId).map((d) => d.id) : []),
              ];
              const allChecked = allVisibleIds.length > 0 && allVisibleIds.every((id) => permDeptIds.has(id));

              function toggleAll() {
                if (allChecked) {
                  setPermDeptIds(new Set());
                } else {
                  setPermDeptIds(new Set(allVisibleIds));
                }
              }

              return (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 space-y-3">
                  {/* All Departments */}
                  <label className="flex items-center gap-2 cursor-pointer group pb-2 border-b border-slate-200 dark:border-slate-700">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={toggleAll}
                      className="accent-brand-600 w-3.5 h-3.5 shrink-0"
                    />
                    <span className={`text-xs font-semibold leading-tight transition-colors ${
                      allChecked ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"
                    }`}>
                      All Departments
                    </span>
                  </label>

                  {parents.map((parent) => {
                    const subs = departments.filter((d) => d.parentId === parent.id);
                    return (
                      <div key={parent.id}>
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <input
                            type="checkbox"
                            checked={permDeptIds.has(parent.id)}
                            onChange={() => togglePermDept(parent.id)}
                            className="accent-brand-600 w-3.5 h-3.5 shrink-0"
                          />
                          <span className={`text-xs font-medium leading-tight truncate transition-colors ${
                            permDeptIds.has(parent.id) ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"
                          }`}>{parent.name}</span>
                        </label>
                        {showSubDepts && subs.length > 0 && (
                          <div className="ml-5 mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
                            {subs.map((sub) => (
                              <label key={sub.id} className="flex items-center gap-2 cursor-pointer group">
                                <input
                                  type="checkbox"
                                  checked={permDeptIds.has(sub.id)}
                                  onChange={() => togglePermDept(sub.id)}
                                  className="accent-brand-600 w-3 h-3 shrink-0"
                                />
                                <span className={`text-[11px] leading-tight truncate transition-colors ${
                                  permDeptIds.has(sub.id) ? "text-brand-600 font-medium" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200"
                                }`}>{sub.name}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-400">
              {selectedIds.size > 0 ? `${selectedIds.size} selected` : ""}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">
                Add DCT
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* ── When "Archive" — just submit ── */}
      {taskType === "archive" && (
        <form onSubmit={handleSimpleSubmit}>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
              Cancel
            </Button>
            <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">
              Add DCT
            </Button>
          </div>
        </form>
      )}

      {/* ── No type selected yet — just Cancel ── */}
      {taskType === "" && (
        <div className="flex justify-end pt-1">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

function EditDCTForm({
  row,
  departments,
  usersForForm,
  availableTasks,
  tasksLoading,
  onClose,
  onSave,
  lockedDeptId,
}: {
  row: DCTRow;
  departments: import("@workspace/api-client-react").Department[];
  usersForForm: UserOption[];
  availableTasks: IncompleteTask[];
  tasksLoading: boolean;
  onClose: () => void;
  onSave: (rowId: string, payload: EditDCTPayload) => void;
  lockedDeptId?: string | null;
}) {
  const [title, setTitle]             = useState(row.description);
  const [titleError, setTitleError]   = useState("");
  const [linkedTasks, setLinkedTasks] = useState<IncompleteTask[]>(row.subTasks);
  const [permDeptIds, setPermDeptIds] = useState<Set<string>>(new Set(row.permDeptIds));
  const [showSubDepts, setShowSubDepts] = useState(() => {
    const subIds = new Set(departments.filter((d) => !!d.parentId).map((d) => d.id));
    return (row.permDeptIds ?? []).some((id) => subIds.has(id));
  });

  const [deptFilter, setDeptFilter]       = useState<string>(lockedDeptId ?? "all");
  const [subDeptFilter, setSubDeptFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery]     = useState<string>("");
  const [taskPage, setTaskPage]           = useState<number>(0);

  useEffect(() => { setTaskPage(0); }, [deptFilter, subDeptFilter, searchQuery]);

  const linkedIds = new Set(linkedTasks.map((t) => t.id));

  const subDepartments = deptFilter === "all"
    ? []
    : departments.filter((d) => d.parentId === deptFilter);

  const pickableTasks = availableTasks.filter((t) => {
    if (linkedIds.has(t.id)) return false;
    const subDeptIdsForFilter = deptFilter === "all"
      ? []
      : departments.filter((d) => d.parentId === deptFilter).map((d) => d.id);
    const matchesDept =
      deptFilter === "all" ||
      t.departmentId === deptFilter ||
      subDeptIdsForFilter.includes(t.departmentId ?? "");
    const matchesSubDept = subDeptFilter === "all" || t.departmentId === subDeptFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q
      || t.title.toLowerCase().includes(q)
      || (t.description ?? "").toLowerCase().includes(q);
    return matchesDept && matchesSubDept && matchesSearch;
  });

  const TASKS_PER_PAGE = 8;
  const totalTaskPages = Math.max(1, Math.ceil(pickableTasks.length / TASKS_PER_PAGE));
  const pagedTasks = pickableTasks.slice(taskPage * TASKS_PER_PAGE, (taskPage + 1) * TASKS_PER_PAGE);

  function togglePermDept(id: string) {
    setPermDeptIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function handleSubmit() {
    if (!title.trim()) { setTitleError("Title is required."); return; }
    onSave(row.id, { description: title.trim(), subTasks: linkedTasks, permDeptIds: [...permDeptIds], assignee: row.assignee });
    onClose();
  }

  return (
    <div className="flex-1 overflow-y-auto space-y-5 py-2 pr-6 -mr-6 min-h-0">

      {/* Title */}
      <div className="space-y-1.5">
        <Label htmlFor="edit-dct-title" className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Title <span className="text-red-500">*</span>
        </Label>
        <Input
          id="edit-dct-title"
          placeholder="Enter DCT title"
          value={title}
          onChange={(e) => { setTitle(e.target.value); setTitleError(""); }}
          className={`h-9 border-slate-200 dark:border-slate-700 ${titleError ? "border-red-400" : ""}`}
        />
        {titleError && <p className="text-xs text-red-500">{titleError}</p>}
      </div>

      {/* Department — readonly */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">Department</Label>
        <div className="h-9 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-300 font-medium">
          {row.department}
        </div>
      </div>

      <div className="border-t border-slate-100 dark:border-slate-700/50" />

      {/* Currently linked tasks */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Linked Tasks
          {linkedTasks.length > 0 && (
            <span className="ml-1 text-xs font-normal text-slate-400">({linkedTasks.length})</span>
          )}
        </Label>
        {linkedTasks.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No tasks linked yet.</p>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/50">
            {linkedTasks.map((t) => (
              <div key={t.id} className="flex items-start gap-2 px-3 py-2.5">
                <p className="flex-1 text-sm text-slate-700 dark:text-slate-300 leading-snug line-clamp-2 min-w-0">
                  {t.description ?? <span className="italic text-slate-400">No description</span>}
                </p>
                <button
                  type="button"
                  onClick={() => setLinkedTasks((prev) => prev.filter((x) => x.id !== t.id))}
                  className="shrink-0 p-0.5 rounded text-slate-300 hover:text-red-500 transition-colors"
                  title="Remove"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add more tasks */}
      <div className="space-y-2.5">
        <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">Add Tasks</Label>

        <div className="relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
          </svg>
          <Input
            placeholder="Search tasks…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-8 text-xs border-slate-200 dark:border-slate-700"
          />
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-500 dark:text-slate-400 font-medium shrink-0 w-28">Department</label>
          {lockedDeptId ? (
            <div className="h-8 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300 font-medium flex-1">
              {departments.find((d) => d.id === lockedDeptId)?.name ?? "—"}
            </div>
          ) : (
            <Select value={deptFilter} onValueChange={(v) => { setDeptFilter(v); setSubDeptFilter("all"); }}>
              <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 flex-1">
                <SelectValue placeholder="All departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All departments</SelectItem>
                {departments.filter((d) => !d.parentId).map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className={`text-xs font-medium shrink-0 w-28 ${deptFilter === "all" ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
            Sub-Department
          </label>
          <Select value={subDeptFilter} onValueChange={(v) => setSubDeptFilter(v)} disabled={deptFilter === "all"}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 flex-1 disabled:opacity-40 disabled:cursor-not-allowed">
              <SelectValue placeholder={deptFilter === "all" ? "Select department first" : "All sub-departments"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sub-departments</SelectItem>
              {subDepartments.map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {tasksLoading ? (
          <div className="space-y-1">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 dark:bg-slate-800 animate-pulse rounded-lg" />
            ))}
          </div>
        ) : pickableTasks.length === 0 ? (
          <div className="py-5 text-center text-sm text-slate-400 bg-slate-50 dark:bg-slate-900 rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
            No additional tasks available.
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/50">
              {pagedTasks.map((task) => (
                <label key={task.id} className="flex items-start gap-3 px-3 py-2.5 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => setLinkedTasks((prev) => [...prev, task])}
                    className="mt-0.5 accent-brand-600 shrink-0"
                  />
                  <p className="flex-1 text-sm text-slate-700 dark:text-slate-300 leading-snug line-clamp-2">
                    {task.description ?? <span className="italic text-slate-400">No description</span>}
                  </p>
                </label>
              ))}
            </div>
            {totalTaskPages > 1 && (
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={() => setTaskPage((p) => Math.max(0, p - 1))}
                  disabled={taskPage === 0}
                  className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                  Prev
                </button>
                <span className="text-[11px] text-slate-400">Page {taskPage + 1} of {totalTaskPages}</span>
                <button
                  type="button"
                  onClick={() => setTaskPage((p) => Math.min(totalTaskPages - 1, p + 1))}
                  disabled={taskPage >= totalTaskPages - 1}
                  className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  Next
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Department Access Permission */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium text-slate-700 dark:text-slate-300">Department Access Permission</Label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Sub-Department</span>
            <button
              type="button"
              role="switch"
              aria-checked={showSubDepts}
              onClick={() => setShowSubDepts((v) => !v)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${showSubDepts ? "bg-brand-600" : "bg-slate-200 dark:bg-slate-700"}`}
            >
              <span className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white dark:bg-slate-800 shadow-sm transition-transform ${showSubDepts ? "translate-x-4" : "translate-x-0"}`} />
            </button>
          </div>
        </div>
        {departments.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No departments available.</p>
        ) : (() => {
          const parents = departments.filter((d) => !d.parentId);
          const allVisibleIds = [
            ...parents.map((p) => p.id),
            ...(showSubDepts ? departments.filter((d) => !!d.parentId).map((d) => d.id) : []),
          ];
          const allChecked = allVisibleIds.length > 0 && allVisibleIds.every((id) => permDeptIds.has(id));
          function toggleAll() {
            if (allChecked) setPermDeptIds(new Set());
            else setPermDeptIds(new Set(allVisibleIds));
          }
          return (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 space-y-3">
              <label className="flex items-center gap-2 cursor-pointer group pb-2 border-b border-slate-200 dark:border-slate-700">
                <input type="checkbox" checked={allChecked} onChange={toggleAll} className="accent-brand-600 w-3.5 h-3.5 shrink-0" />
                <span className={`text-xs font-semibold leading-tight transition-colors ${allChecked ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"}`}>
                  All Departments
                </span>
              </label>
              {parents.map((parent) => {
                const subs = departments.filter((d) => d.parentId === parent.id);
                return (
                  <div key={parent.id}>
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <input type="checkbox" checked={permDeptIds.has(parent.id)} onChange={() => togglePermDept(parent.id)} className="accent-brand-600 w-3.5 h-3.5 shrink-0" />
                      <span className={`text-xs font-medium leading-tight truncate transition-colors ${permDeptIds.has(parent.id) ? "text-brand-700" : "text-slate-700 dark:text-slate-300 group-hover:text-slate-900"}`}>
                        {parent.name}
                      </span>
                    </label>
                    {showSubDepts && subs.length > 0 && (
                      <div className="ml-5 mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
                        {subs.map((sub) => (
                          <label key={sub.id} className="flex items-center gap-2 cursor-pointer group">
                            <input type="checkbox" checked={permDeptIds.has(sub.id)} onChange={() => togglePermDept(sub.id)} className="accent-brand-600 w-3 h-3 shrink-0" />
                            <span className={`text-[11px] leading-tight truncate transition-colors ${permDeptIds.has(sub.id) ? "text-brand-600 font-medium" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200"}`}>
                              {sub.name}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pt-1 pb-1">
        <Button type="button" variant="outline" size="sm" onClick={onClose} className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={handleSubmit} className="bg-brand-600 hover:bg-brand-700 text-white">
          Save Changes
        </Button>
      </div>

    </div>
  );
}

const CUSTOM_STATUS_OPTIONS = [
  { value: "completed",    label: "Completed",    colors: "bg-green-100 text-green-700" },
  { value: "in_progress",  label: "In Progress",  colors: "bg-brand-100 text-brand-700" },
  { value: "pending",      label: "Pending",      colors: "bg-amber-100 text-amber-700" },
  { value: "delayed",      label: "Delayed",      colors: "bg-red-100 text-red-700" },
  { value: "yet_to_start", label: "Yet to Start", colors: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400" },
] as const;

function customStatusColors(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.colors ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
}
function customStatusLabel(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.label ?? "—";
}

type DCTRow = {
  id: string;
  dctCode: string;
  description: string;
  department: string;
  assignee: string;
  linkedDSO: string;
  progress: number;
  status: "on_track" | "at_risk" | "delayed" | "completed" | "not_started";
  subTasks: IncompleteTask[];
  permDeptIds: string[];
};

const SAMPLE_DATA: DCTRow[] = [];

const STATUS_CONFIG = {
  on_track:    { label: "On Track",    colors: "bg-green-100 text-green-700",  dot: "bg-green-500" },
  at_risk:     { label: "At Risk",     colors: "bg-amber-100 text-amber-700",  dot: "bg-amber-500" },
  delayed:     { label: "Delayed",     colors: "bg-red-100 text-red-700",      dot: "bg-red-500" },
  completed:   { label: "Completed",   colors: "bg-brand-100 text-brand-700",  dot: "bg-brand-500" },
  not_started: { label: "Not Started", colors: "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",  dot: "bg-slate-400" },
} as const;

type SortField = keyof Pick<DCTRow, "dctCode" | "department" | "progress" | "status">;
type SortDir = "asc" | "desc";

const COLUMNS: { label: string; field: SortField | null; align?: "center"; width?: string }[] = [
  { label: "DCT Code",    field: "dctCode",    width: "120px" },
  { label: "Description", field: null },
  { label: "Department",  field: "department", align: "center", width: "110px" },
  { label: "Assignee",    field: null,         align: "center", width: "130px" },
  { label: "Linked DSO",  field: null,         align: "center", width: "110px" },
  { label: "Progress (%)",field: "progress",   align: "center", width: "110px" },
  { label: "Status",      field: "status",     align: "center", width: "110px" },
  { label: "Action",      field: null,         align: "center", width: "100px" },
];

function toRoman(n: number): string {
  const vals = [1000,900,500,400,100,90,50,40,10,9,5,4,1];
  const syms = ["m","cm","d","cd","c","xc","l","xl","x","ix","v","iv","i"];
  let result = "";
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]) { result += syms[i]; n -= vals[i]; }
  }
  return result;
}

function progressColor(p: number) {
  if (p >= 100) return "bg-brand-500";
  if (p >= 60)  return "bg-green-500";
  if (p >= 30)  return "bg-amber-400";
  return "bg-red-400";
}

export default function DCT() {
  const queryClient  = useQueryClient();
  const updateTask   = useUpdateTask();
  const deleteTask   = useDeleteTask({
    mutation: {
      onSuccess: (_data, variables) => {
        const deletedId = variables.id;
        setRows((prev) =>
          prev
            .map((r) => ({ ...r, subTasks: r.subTasks.filter((s) => s.id !== deletedId) }))
            .filter((r) => r.subTasks.length > 0 || true)
        );
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      },
    },
  });

  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir]     = useState<SortDir>("asc");
  const [rows, setRows]           = useState<DCTRow[]>(() => {
    try {
      const saved = localStorage.getItem("dct_rows");
      if (!saved) return SAMPLE_DATA;
      const parsed = JSON.parse(saved) as DCTRow[];
      return parsed.map((r) => {
        const subTasks = r.subTasks ?? [];
        const completedCount = subTasks.filter((s) => s.currentStatus === "completed").length;
        const progress =
          subTasks.length > 0
            ? Math.round((completedCount / subTasks.length) * 100)
            : r.progress ?? 0;
        return { permDeptIds: [], assignee: "", ...r, progress };
      });
    } catch {
      return SAMPLE_DATA;
    }
  });
  const [addOpen, setAddOpen]         = useState(false);
  const [editingRow, setEditingRow]   = useState<DCTRow | null>(null);
  const [rowDeptFilter, setRowDeptFilter] = useState<string>("all");
  const [rowSearch, setRowSearch]         = useState<string>("");
  const [pageSize, setPageSize]           = useState<number>(25);
  const [currentPage, setCurrentPage]     = useState<number>(1);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    try {
      const fromDetail = sessionStorage.getItem("dct_from_detail");
      if (fromDetail === "1") {
        sessionStorage.removeItem("dct_from_detail");
        const stored = sessionStorage.getItem("dct_expanded_ids");
        return stored ? new Set<string>(JSON.parse(stored)) : new Set<string>();
      }
      return new Set<string>();
    } catch {
      return new Set<string>();
    }
  });
  const [pendingUnlinkId, setPendingUnlinkId] = useState<string | null>(null);
  const [pendingDeleteRowId, setPendingDeleteRowId] = useState<string | null>(null);
  const [isDeletingAllRow, setIsDeletingAllRow] = useState(false);
  const [newTaskRowId, setNewTaskRowId]           = useState<string | null>(null);
  const createNewTask                              = useCreateTask();

  function unlinkSubTask(subId: string) {
    setRows((prev) =>
      prev.map((r) => ({ ...r, subTasks: r.subTasks.filter((s) => s.id !== subId) }))
    );
  }

  function removeRow(rowId: string) {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
  }

  useEffect(() => {
    localStorage.setItem("dct_rows", JSON.stringify(rows));
  }, [rows]);

  useEffect(() => {
    sessionStorage.setItem("dct_expanded_ids", JSON.stringify([...expandedIds]));
  }, [expandedIds]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function handleAdd(payload: AddDCTPayload) {
    const code = generateDctCode(payload.deptAbbreviation);
    const newRow: DCTRow = {
      id:          crypto.randomUUID(),
      dctCode:     code,
      description: payload.title,
      department:  payload.deptName,
      assignee:    payload.assignee,
      linkedDSO:   "—",
      progress:    0,
      status:      "not_started",
      subTasks:    payload.linkedTasks,
      permDeptIds: payload.permDeptIds,
    };
    setRows((prev) => [...prev, newRow]);
    if (payload.linkedTasks.length > 0) {
      setExpandedIds((prev) => new Set([...prev, newRow.id]));
    }
  }

  function handleEditSave(rowId: string, payload: EditDCTPayload) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const completedCount = payload.subTasks.filter((s) => s.currentStatus === "completed").length;
        const progress =
          payload.subTasks.length > 0
            ? Math.round((completedCount / payload.subTasks.length) * 100)
            : r.progress;
        return { ...r, description: payload.description, assignee: payload.assignee, subTasks: payload.subTasks, permDeptIds: payload.permDeptIds, progress };
      })
    );
  }

  const { data: authData }                     = useGetCurrentAuthUser();
  const currentUser                            = authData?.user ?? null;
  const isRestrictedUser                       = currentUser != null && !!currentUser.parentDeptId;

  const { data: deptData }                     = useListDepartments();
  const { data: userData }                     = useQuery({ queryKey: ["users"],            queryFn: fetchUsers });
  const { data: permData }                     = useQuery({ queryKey: ["user-permissions"], queryFn: fetchPermissions });
  const { data: tasksData, isLoading: tasksLoading } = useListTasks();

  // Sync picUserId from live API task data into sub-task rows whenever tasks refresh
  useEffect(() => {
    if (!tasksData?.tasks) return;
    const taskMap = new Map(tasksData.tasks.map((t) => [t.id, t]));
    setRows((prev) => {
      let changed = false;
      const next = prev.map((r) => {
        const nextSubs = r.subTasks.map((s) => {
          const live = taskMap.get(s.id);
          if (!live) return s;
          const livePic    = live.picUserId ?? null;
          const liveStatus = live.status as IncompleteTask["status"];
          if (livePic === (s.picUserId ?? null) && liveStatus === s.status) return s;
          changed = true;
          return { ...s, picUserId: livePic, status: liveStatus };
        });
        return { ...r, subTasks: nextSubs };
      });
      return changed ? next : prev;
    });
  }, [tasksData]);

  const lockedDeptId = isRestrictedUser ? (currentUser?.parentDeptId ?? null) : null;

  const alreadyLinkedIds = new Set(rows.flatMap((r) => r.subTasks.map((s) => s.id)));

  const incompleteTasks: IncompleteTask[] = (tasksData?.tasks ?? [])
    .filter((t) =>
      !t.parentTaskId &&
      t.status !== "done" &&
      t.status !== "parking_lot" &&
      !alreadyLinkedIds.has(t.id)
    )
    .map((t) => ({
      id:            t.id,
      title:         t.title,
      description:   t.description ?? null,
      status:        t.status as "todo" | "in_progress",
      priority:      t.priority,
      dueDate:       t.dueDate ?? null,
      departmentId:  t.departmentId ?? null,
      currentStatus: t.currentStatus ?? null,
    }));

  const editAvailableTasks: IncompleteTask[] = editingRow
    ? (tasksData?.tasks ?? [])
        .filter((t) => {
          if (t.parentTaskId) return false;
          if (t.status === "done" || t.status === "parking_lot") return false;
          const otherRowIds = new Set(
            rows
              .filter((r) => r.id !== editingRow.id)
              .flatMap((r) => r.subTasks.map((s) => s.id))
          );
          return !otherRowIds.has(t.id);
        })
        .map((t) => ({
          id:            t.id,
          title:         t.title,
          description:   t.description ?? null,
          status:        t.status as "todo" | "in_progress",
          priority:      t.priority,
          dueDate:       t.dueDate ?? null,
          departmentId:  t.departmentId ?? null,
          currentStatus: t.currentStatus ?? null,
        }))
    : [];

  const allDepartments = deptData?.departments ?? [];
  const deptMap = new Map(allDepartments.map((d) => [d.id, d]));

  const userMap = new Map(
    (userData?.users ?? []).map((u) => [
      u.id,
      [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "—",
    ])
  );

  function getPicUsers(taskDepartmentId: string | null | undefined) {
    return (userData?.users ?? []).filter((u) => {
      if (!taskDepartmentId) return true;
      const dept = deptMap.get(taskDepartmentId);
      const effectiveParentId = dept?.parentId ?? taskDepartmentId;
      const perm = permData?.permissions[u.id];
      return (
        (perm != null && !perm.parentDeptId) ||
        perm?.parentDeptId === effectiveParentId ||
        perm?.parentDeptId === taskDepartmentId ||
        perm?.subDeptId === taskDepartmentId
      );
    });
  }

  function getDCTSubTaskPicUsers(subDeptId: string | null | undefined, rowPermDeptIds: string[]) {
    const ownUsers = getPicUsers(subDeptId);
    if (rowPermDeptIds.length === 0) return { ownUsers, permGroups: [] as { deptId: string; deptName: string; users: typeof ownUsers }[] };
    const ownSet = new Set(ownUsers.map((u) => u.id));
    const permGroups: { deptId: string; deptName: string; users: typeof ownUsers }[] = [];
    for (const deptId of rowPermDeptIds) {
      const dept = deptMap.get(deptId);
      if (!dept) continue;
      const effectiveParentId = dept.parentId ?? deptId;
      const deptName = dept.name;
      const users = (userData?.users ?? []).filter((u) => {
        if (ownSet.has(u.id)) return false;
        if (permGroups.some((g) => g.users.some((gu) => gu.id === u.id))) return false;
        const perm = permData?.permissions[u.id];
        if (!perm) return false;
        if (!perm.parentDeptId) return false;
        return (
          perm.parentDeptId === effectiveParentId ||
          perm.parentDeptId === deptId ||
          perm.subDeptId === deptId
        );
      });
      if (users.length > 0) permGroups.push({ deptId, deptName, users });
    }
    return { ownUsers, permGroups };
  }

  const userImageMap = new Map(
    (userData?.users ?? []).map((u) => [u.id, u.profileImageUrl ?? null])
  );

  const usersForForm: UserOption[] = (userData?.users ?? []).map((u) => {
    const perm = permData?.permissions[u.id];
    return {
      id: u.id,
      firstName:   u.firstName ?? null,
      lastName:    u.lastName  ?? null,
      email:       u.email     ?? null,
      profileImageUrl: u.profileImageUrl ?? null,
      parentDeptId: perm?.parentDeptId ?? null,
      subDeptId:    perm?.subDeptId    ?? null,
    };
  });

  function handleSort(field: SortField | null) {
    if (!field) return;
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  const sorted = [...rows].sort((a, b) => {
    if (!sortField) return 0;
    const av = a[sortField];
    const bv = b[sortField];
    if (typeof av === "number" && typeof bv === "number")
      return sortDir === "asc" ? av - bv : bv - av;
    return sortDir === "asc"
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av));
  });

  const userDeptId = currentUser?.parentDeptId ?? null;
  const visibleRows = sorted.filter((row) => {
    if (isRestrictedUser && userDeptId) {
      if ((row.permDeptIds ?? []).length > 0 && !row.permDeptIds.includes(userDeptId)) return false;
    }
    if (rowDeptFilter !== "all" && row.department !== rowDeptFilter) return false;
    if (rowSearch.trim()) {
      const q = rowSearch.trim().toLowerCase();
      if (!row.description.toLowerCase().includes(q) && !row.dctCode.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const safePage   = Math.min(currentPage, totalPages);
  const paginatedRows = visibleRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const deptFilterOptions = allDepartments
    .filter((d) => !d.parentId)
    .map((d) => d.name)
    .sort();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Department Collaborative Tasks</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Track departmental contribution targets and progress</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <input
              type="text"
              placeholder="Search DCT…"
              value={rowSearch}
              onChange={(e) => setRowSearch(e.target.value)}
              className="h-8 pl-8 pr-3 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-brand-400 w-44"
            />
          </div>
          <Select value={rowDeptFilter} onValueChange={setRowDeptFilter}>
            <SelectTrigger className="h-8 w-44 text-xs border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <SelectValue placeholder="All departments" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All departments</SelectItem>
              {deptFilterOptions.map((name) => (
                <SelectItem key={name} value={name}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5">
                <Plus size={15} />
                Add DCT
              </Button>
            </DialogTrigger>
          <DialogContent className="sm:max-w-[620px] h-[680px] flex flex-col overflow-hidden border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
            <DialogHeader className="shrink-0 pb-2 border-b border-slate-100 dark:border-slate-700/50">
              <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Add DCT</DialogTitle>
            </DialogHeader>
            <AddDCTForm
              departments={allDepartments}
              usersForForm={usersForForm}
              incompleteTasks={incompleteTasks}
              tasksLoading={tasksLoading}
              onClose={() => setAddOpen(false)}
              onAdd={handleAdd}
              lockedDeptId={lockedDeptId}
            />
          </DialogContent>
        </Dialog>

        {editingRow && (
          <Dialog open={!!editingRow} onOpenChange={(open) => { if (!open) setEditingRow(null); }}>
            <DialogContent className="sm:max-w-[620px] h-[680px] flex flex-col overflow-hidden border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
              <DialogHeader className="shrink-0 pb-2 border-b border-slate-100 dark:border-slate-700/50">
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Edit DCT</DialogTitle>
              </DialogHeader>
              <EditDCTForm
                row={editingRow}
                departments={allDepartments}
                usersForForm={usersForForm}
                availableTasks={editAvailableTasks}
                tasksLoading={tasksLoading}
                onClose={() => setEditingRow(null)}
                onSave={handleEditSave}
                lockedDeptId={lockedDeptId}
              />
            </DialogContent>
          </Dialog>
        )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
        <table className="text-sm w-full" style={{ tableLayout: "auto" }}>
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
              {COLUMNS.map((col, i) => {
                const active = sortField === col.field && col.field !== null;
                const SortIcon = active
                  ? sortDir === "asc" ? ArrowUp : ArrowDown
                  : ArrowUpDown;
                return (
                  <th
                    key={i}
                    style={col.width ? { width: col.width } : undefined}
                    className={`px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap ${
                      col.align === "center" ? "text-center" : "text-left"
                    }`}
                  >
                    {col.field ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.field)}
                        className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                      >
                        {col.label}
                        <SortIcon
                          size={10}
                          className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"}
                        />
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-16 text-center text-sm text-slate-400">
                  No DCT records found. Click <strong>Add DCT</strong> to get started.
                </td>
              </tr>
            ) : (
              paginatedRows.flatMap((row) => {
                const statusCfg = STATUS_CONFIG[row.status];
                const isExpanded = expandedIds.has(row.id);
                const hasSubTasks = row.subTasks.length > 0;
                return [
                  <tr
                    key={row.id}
                    className={`hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors ${hasSubTasks ? "cursor-pointer select-none" : ""}`}
                    onClick={() => hasSubTasks && toggleExpand(row.id)}
                  >
                    {/* DCT Code */}
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {hasSubTasks && (
                          <span
                            className="text-slate-400 shrink-0"
                            title={isExpanded ? "Collapse sub-tasks" : "Expand sub-tasks"}
                          >
                            <span className={`text-[10px] inline-block transition-transform duration-200 ${isExpanded ? "rotate-90" : ""}`}>
                              ▶
                            </span>
                          </span>
                        )}
                        {!hasSubTasks && <span className="w-[13px] shrink-0" />}
                        <span style={{ fontFamily: "Arial, sans-serif" }}>{row.dctCode}</span>
                      </div>
                    </td>
                    {/* Description */}
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      <span className="line-clamp-2 leading-snug font-bold">{row.description}</span>
                    </td>
                    {/* Department */}
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400 text-center whitespace-nowrap">
                      {row.department}
                    </td>
                    {/* Assignee */}
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {(() => {
                        const uniquePicIds = [...new Set(
                          row.subTasks.map((s) => s.picUserId).filter((id): id is string => !!id)
                        )];
                        if (uniquePicIds.length > 0) {
                          const MAX_SHOW = 4;
                          const shown = uniquePicIds.slice(0, MAX_SHOW);
                          const overflow = uniquePicIds.length - MAX_SHOW;
                          const allNames = uniquePicIds.map((id) => userMap.get(id) ?? id).join(", ");
                          return (
                            <div className="inline-flex items-center justify-center" title={allNames}>
                              <div className="flex -space-x-2">
                                {shown.map((id, i) => {
                                  const name = userMap.get(id) ?? "?";
                                  const initials = name.split(" ").map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
                                  const color = AVATAR_PALETTE[i % AVATAR_PALETTE.length];
                                  return (
                                    <span
                                      key={id}
                                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${color} text-[10px] font-bold ring-2 ring-white shrink-0`}
                                      title={name}
                                    >
                                      {initials || "?"}
                                    </span>
                                  );
                                })}
                                {overflow > 0 && (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-bold ring-2 ring-white shrink-0">
                                    +{overflow}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        }
                        return <span className="text-xs text-slate-400">—</span>;
                      })()}
                    </td>
                    {/* Linked DSO */}
                    <td className="px-4 py-3 text-center">
                      <span className="inline-block bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                        {row.linkedDSO}
                      </span>
                    </td>
                    {/* Progress */}
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-center gap-1 min-w-[80px]">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">{row.progress}%</span>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${progressColor(row.progress)} transition-all duration-500`}
                            style={{ width: `${row.progress}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    {/* Status — auto-derived from progress */}
                    <td className="px-4 py-3 text-center">
                      {(() => {
                        const autoStatus =
                          row.progress >= 100 ? "completed" :
                          row.progress > 0    ? "in_progress" :
                                               "yet_to_start";
                        return (
                          <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${customStatusColors(autoStatus)}`}>
                            {customStatusLabel(autoStatus)}
                          </span>
                        );
                      })()}
                    </td>
                    {/* Action */}
                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          title="New Task"
                          onClick={(e) => { e.stopPropagation(); setNewTaskRowId(row.id); }}
                          className="p-1.5 rounded-md text-brand-600 hover:text-brand-700 hover:bg-brand-50 transition-colors"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10"/>
                            <line x1="12" y1="8" x2="12" y2="16"/>
                            <line x1="8" y1="12" x2="16" y2="12"/>
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="Edit"
                          onClick={(e) => { e.stopPropagation(); setEditingRow(row); }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                          onClick={(e) => { e.stopPropagation(); setPendingDeleteRowId(row.id); }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>,
                  ...(isExpanded && hasSubTasks
                    ? row.subTasks.map((sub, subIdx) => (
                        <tr key={`${row.id}-sub-${sub.id}`} className="bg-slate-50/70 dark:bg-slate-800/60">
                          {/* Indent under DCT Code */}
                          <td className="pl-10 pr-4 py-2">
                            <span className="text-xs text-slate-400 font-mono select-none">{toRoman(subIdx + 1)}.</span>
                          </td>
                          {/* Sub-task description + status badge */}
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-slate-700 dark:text-slate-300 truncate leading-snug pl-4">{sub.description}</span>
                              {sub.status === "done" ? (
                                <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                                  <Archive size={10} />
                                  Archived
                                </span>
                              ) : (
                                <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_BADGE[sub.status] ?? "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"}`}>
                                  {STATUS_LABEL[sub.status] ?? sub.status}
                                </span>
                              )}
                            </div>
                          </td>
                          {/* Department — show parent dept */}
                          <td className="px-4 py-2 text-center">
                            <span className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {(() => {
                                const dept = allDepartments.find((d) => d.id === sub.departmentId);
                                if (!dept) return "—";
                                if (!dept.parentId) return dept.name;
                                return allDepartments.find((d) => d.id === dept.parentId)?.name ?? dept.name;
                              })()}
                            </span>
                          </td>
                          {/* Assignee — PIC select */}
                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            {(() => {
                              const { ownUsers, permGroups } = getDCTSubTaskPicUsers(sub.departmentId, row.permDeptIds);
                              const allValid = [...ownUsers, ...permGroups.flatMap((g) => g.users)];
                              const picName = sub.picUserId ? (userMap.get(sub.picUserId) ?? "—") : null;
                              const picOutOfDept = sub.picUserId != null && !allValid.some((u) => u.id === sub.picUserId);
                              return (
                                <div className="flex justify-center">
                                <Select
                                  value={sub.picUserId ?? "__none__"}
                                  onValueChange={(val) => {
                                    const newPicId = val === "__none__" ? null : val;
                                    setRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, subTasks: r.subTasks.map((s) => s.id === sub.id ? { ...s, picUserId: newPicId } : s) }
                                          : r
                                      )
                                    );
                                    updateTask.mutate(
                                      { id: sub.id, data: { picUserId: newPicId } },
                                      { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }) }
                                    );
                                  }}
                                >
                                  <SelectTrigger
                                    className={`w-7 h-7 p-0 rounded-full flex items-center justify-center [&>svg]:hidden border-0 shadow-none focus:ring-0 focus:ring-offset-0 ${
                                      picName
                                        ? picOutOfDept
                                          ? "ring-2 ring-amber-400"
                                          : ""
                                        : ""
                                    }`}
                                    title={
                                      picName
                                        ? picOutOfDept
                                          ? `${picName} (outside permitted departments)`
                                          : picName
                                        : "Select assignee"
                                    }
                                  >
                                    <SelectValue placeholder="">
                                      {picName ? (() => {
                                        const colorIdx = (sub.picUserId ?? "").charCodeAt(0) % AVATAR_PALETTE.length;
                                        const color = AVATAR_PALETTE[colorIdx];
                                        const initials = picName.split(" ").map((w: string) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
                                        const imgUrl = sub.picUserId ? (userImageMap.get(sub.picUserId) ?? null) : null;
                                        return imgUrl ? (
                                          <img src={imgUrl} alt={picName} className={`w-7 h-7 rounded-full object-cover transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg${picOutOfDept ? " ring-2 ring-amber-400" : ""}`} />
                                        ) : (
                                          <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full ${color} text-[10px] font-bold leading-none transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg${picOutOfDept ? " ring-2 ring-amber-400" : ""}`}>
                                            {initials || "?"}
                                          </span>
                                        );
                                      })() : (
                                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-dashed border-slate-300 text-slate-300 text-[10px] leading-none">
                                          +
                                        </span>
                                      )}
                                    </SelectValue>
                                  </SelectTrigger>
                                  <SelectContent className="max-h-96 overflow-y-auto">
                                    <SelectItem value="__none__" className="text-xs text-slate-400">— Unassigned</SelectItem>
                                    {ownUsers.length === 0 && permGroups.length === 0 && (
                                      <div className="px-2 py-1.5 text-xs text-slate-400 italic">No users available</div>
                                    )}
                                    {ownUsers.length > 0 && (
                                      <SelectGroup>
                                        {permGroups.length > 0 && (
                                          <SelectLabel className="text-[10px] text-slate-400 uppercase tracking-wide px-2 py-1">
                                            {allDepartments.find((d) => d.id === sub.departmentId)?.name ?? "Own Department"}
                                          </SelectLabel>
                                        )}
                                        {ownUsers.map((u) => (
                                          <SelectItem key={u.id} value={u.id} className="text-xs">
                                            {[u.firstName, u.lastName].filter(Boolean).join(" ") || u.email}
                                          </SelectItem>
                                        ))}
                                      </SelectGroup>
                                    )}
                                    {permGroups.map((group, gi) => (
                                      <Fragment key={group.deptId}>
                                        {(gi === 0 ? ownUsers.length > 0 : true) && <SelectSeparator />}
                                        <SelectGroup>
                                          <SelectLabel className="text-[10px] text-slate-400 uppercase tracking-wide px-2 py-1">
                                            {group.deptName}
                                          </SelectLabel>
                                          {group.users.map((u) => (
                                            <SelectItem key={u.id} value={u.id} className="text-xs">
                                              {[u.firstName, u.lastName].filter(Boolean).join(" ") || u.email}
                                            </SelectItem>
                                          ))}
                                        </SelectGroup>
                                      </Fragment>
                                    ))}
                                  </SelectContent>
                                </Select>
                                </div>
                              );
                            })()}
                          </td>
                          {/* Priority badge — under Linked DSO col */}
                          <td className="px-4 py-2 text-center">
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${PRIORITY_BADGE[sub.priority] ?? "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"}`}>
                              {sub.priority}
                            </span>
                          </td>
                          {/* Due Date — under Progress (%) col */}
                          <td className="px-4 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="date"
                              disabled={sub.status === "done"}
                              value={sub.dueDate ? new Date(sub.dueDate).toISOString().slice(0, 10) : ""}
                              onChange={(e) => {
                                const newDate = e.target.value || null;
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          subTasks: r.subTasks.map((s) =>
                                            s.id === sub.id
                                              ? { ...s, dueDate: newDate ? new Date(newDate) : null }
                                              : s
                                          ),
                                        }
                                      : r
                                  )
                                );
                                updateTask.mutate(
                                  { id: sub.id, data: { dueDate: newDate ?? undefined } },
                                  { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }) }
                                );
                              }}
                              className={`w-full text-xs border rounded-md px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-brand-400 ${sub.status === "done" ? "text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-60" : "text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 cursor-pointer"}`}
                            />
                          </td>
                          {/* Status Select — linked to Master List */}
                          <td className="px-4 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <Select
                              disabled={sub.status === "done"}
                              value={sub.currentStatus ?? ""}
                              onValueChange={(val) => {
                                const newStatus = val || null;
                                setRows((prev) =>
                                  prev.map((r) => {
                                    if (r.id !== row.id) return r;
                                    const updatedSubTasks = r.subTasks.map((s) =>
                                      s.id === sub.id ? { ...s, currentStatus: newStatus } : s
                                    );
                                    const completedCount = updatedSubTasks.filter(
                                      (s) => s.currentStatus === "completed"
                                    ).length;
                                    const newProgress =
                                      updatedSubTasks.length > 0
                                        ? Math.round((completedCount / updatedSubTasks.length) * 100)
                                        : 0;
                                    return { ...r, subTasks: updatedSubTasks, progress: newProgress };
                                  })
                                );
                                updateTask.mutate(
                                  { id: sub.id, data: { currentStatus: newStatus } },
                                  { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }) }
                                );
                              }}
                            >
                              <SelectTrigger className="h-7 w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium shadow-none focus:ring-1 focus:ring-brand-400 rounded-md px-2">
                                {sub.currentStatus ? (
                                  <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${customStatusColors(sub.currentStatus)}`}>
                                    {customStatusLabel(sub.currentStatus)}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </SelectTrigger>
                              <SelectContent>
                                {CUSTOM_STATUS_OPTIONS.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${opt.colors}`}>{opt.label}</span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          {/* Action — edit + delete */}
                          <td className="px-3 py-2 text-center">
                            {sub.status === "done" ? (
                              <span className="text-xs text-slate-300 select-none">—</span>
                            ) : (
                              <div className="flex items-center justify-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  asChild
                                  className="h-7 w-7 text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                                  onClick={() => sessionStorage.setItem("dct_from_detail", "1")}
                                >
                                  <Link href={`/tasks/${sub.id}?from=dct`}>
                                    <Edit size={13} />
                                  </Link>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50"
                                  onClick={() => setPendingUnlinkId(sub.id)}
                                >
                                  <Trash2 size={13} />
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    : []),
                ];
              })
            )}
          </tbody>
        </table>

        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-700/50 flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          {/* Left: record count + rows-per-page */}
          <div className="flex items-center gap-3">
            <span className="whitespace-nowrap">
              {visibleRows.length === 0
                ? "0 records"
                : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, visibleRows.length)} of ${visibleRows.length} record${visibleRows.length !== 1 ? "s" : ""}`}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 whitespace-nowrap">Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                className="border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-400"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Right: page navigation */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentPage(1)}
              disabled={safePage === 1}
              className="h-6 w-6 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed"
              title="First page"
            >
              «
            </button>
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="h-6 w-6 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Previous page"
            >
              ‹
            </button>
            <span className="px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Page {safePage} of {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="h-6 w-6 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Next page"
            >
              ›
            </button>
            <button
              onClick={() => setCurrentPage(totalPages)}
              disabled={safePage === totalPages}
              className="h-6 w-6 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Last page"
            >
              »
            </button>
          </div>
        </div>
      </div>

      {/* Parent DCT row — Unlink All / Unlink All & Delete dialog */}
      <AlertDialog open={pendingDeleteRowId !== null} onOpenChange={(open) => { if (!open && !isDeletingAllRow) setPendingDeleteRowId(null); }}>
        <AlertDialogContent className="max-w-sm border-slate-200 dark:border-slate-700 shadow-lg">
          <AlertDialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100">
                <Trash2 size={16} className="text-amber-600" />
              </div>
              <AlertDialogTitle className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Are you sure you would like to remove{" "}
                {rows.find((r) => r.id === pendingDeleteRowId)?.dctCode ?? "this DCT row"}?
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm text-slate-500 dark:text-slate-400 pl-12">
              Choose how to remove this DCT row and its linked sub-tasks.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 flex-col gap-2 sm:flex-col">
            <Button
              variant="outline"
              className="w-full border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 justify-center"
              disabled={isDeletingAllRow}
              onClick={() => {
                if (pendingDeleteRowId) {
                  removeRow(pendingDeleteRowId);
                  setPendingDeleteRowId(null);
                }
              }}
            >
              Unlink All
            </Button>
            <Button
              variant="outline"
              className="w-full border-red-200 dark:border-red-900/50 text-red-600 hover:bg-red-50 hover:text-red-700 justify-center"
              disabled={isDeletingAllRow}
              onClick={async () => {
                if (!pendingDeleteRowId) return;
                const target = rows.find((r) => r.id === pendingDeleteRowId);
                if (!target) { setPendingDeleteRowId(null); return; }
                setIsDeletingAllRow(true);
                removeRow(pendingDeleteRowId);
                await Promise.allSettled(
                  target.subTasks.map((s) =>
                    new Promise<void>((resolve) => {
                      deleteTask.mutate({ id: s.id }, { onSettled: () => resolve() });
                    })
                  )
                );
                queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
                setIsDeletingAllRow(false);
                setPendingDeleteRowId(null);
              }}
            >
              {isDeletingAllRow ? "Deleting…" : "Unlink All & Delete"}
            </Button>
            <Button
              variant="ghost"
              className="w-full text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 justify-center"
              disabled={isDeletingAllRow}
              onClick={() => setPendingDeleteRowId(null)}
            >
              Cancel
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* New Task dialog — create & link to parent row */}
      {newTaskRowId !== null && (
        <Dialog open={newTaskRowId !== null} onOpenChange={(open) => { if (!open) setNewTaskRowId(null); }}>
          <DialogContent className="sm:max-w-[520px] flex flex-col overflow-hidden border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
            <DialogHeader className="shrink-0 pb-2 border-b border-slate-100 dark:border-slate-700/50">
              <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">New Task</DialogTitle>
            </DialogHeader>
            <div className="flex-1 overflow-y-auto py-2">
              <TaskForm
                hideTitle
                defaultValues={{ status: "todo", priority: "medium" }}
                isLoading={createNewTask.isPending}
                departments={allDepartments}
                users={usersForForm}
                onSubmit={(data) => {
                  const rowId = newTaskRowId;
                  const parentTitle = rows.find((r) => r.id === rowId)?.dctCode ?? "DCT Task";
                  const taskTitle = parentTitle;
                  createNewTask.mutate(
                    {
                      data: {
                        title:        taskTitle,
                        description:  data.description ?? undefined,
                        status:       (data.status as "todo" | "in_progress") ?? "todo",
                        priority:     (data.priority as "low" | "medium" | "high") ?? "medium",
                        dueDate:      data.dueDate ? new Date(data.dueDate) : undefined,
                        departmentId: data.departmentId ?? null,
                        picUserId:    data.picUserId ?? null,
                      },
                    },
                    {
                      onSuccess: (createdTask) => {
                        const linkedTask: IncompleteTask = {
                          id:            createdTask.id,
                          title:         createdTask.title ?? "",
                          description:   createdTask.description ?? null,
                          status:        (createdTask.status as IncompleteTask["status"]) ?? "todo",
                          priority:      (createdTask.priority as "low" | "medium" | "high") ?? "medium",
                          dueDate:       createdTask.dueDate ? new Date(createdTask.dueDate) : null,
                          departmentId:  createdTask.departmentId ?? null,
                          currentStatus: null,
                          picUserId:     createdTask.picUserId ?? null,
                        };
                        setRows((prev) =>
                          prev.map((r) => {
                            if (r.id !== rowId) return r;
                            const updatedSubs = [...r.subTasks, linkedTask];
                            const completedCount = updatedSubs.filter((s) => s.currentStatus === "completed").length;
                            const progress = updatedSubs.length > 0
                              ? Math.round((completedCount / updatedSubs.length) * 100)
                              : 0;
                            return { ...r, subTasks: updatedSubs, progress };
                          })
                        );
                        setExpandedIds((prev) => new Set([...prev, rowId]));
                        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
                        setNewTaskRowId(null);
                      },
                    }
                  );
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Sub-task unlink dialog */}
      <AlertDialog open={pendingUnlinkId !== null} onOpenChange={(open) => { if (!open) setPendingUnlinkId(null); }}>
        <AlertDialogContent className="max-w-sm border-slate-200 dark:border-slate-700 shadow-lg">
          <AlertDialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100">
                <Trash2 size={16} className="text-amber-600" />
              </div>
              <AlertDialogTitle className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Remove sub-task?
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm text-slate-500 dark:text-slate-400 pl-12">
              Choose how to remove this task from the DCT row.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 flex-col gap-2 sm:flex-col">
            <Button
              variant="outline"
              className="w-full border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 justify-center"
              disabled={deleteTask.isPending}
              onClick={() => {
                if (pendingUnlinkId) {
                  unlinkSubTask(pendingUnlinkId);
                  setPendingUnlinkId(null);
                }
              }}
            >
              Unlink
            </Button>
            <Button
              variant="outline"
              className="w-full border-red-200 dark:border-red-900/50 text-red-600 hover:bg-red-50 hover:text-red-700 justify-center"
              disabled={deleteTask.isPending}
              onClick={() => {
                if (pendingUnlinkId) {
                  const id = pendingUnlinkId;
                  unlinkSubTask(id);
                  deleteTask.mutate({ id }, { onSettled: () => setPendingUnlinkId(null) });
                }
              }}
            >
              {deleteTask.isPending ? "Deleting…" : "Unlink & Delete"}
            </Button>
            <Button
              variant="ghost"
              className="w-full text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 justify-center"
              disabled={deleteTask.isPending}
              onClick={() => setPendingUnlinkId(null)}
            >
              Cancel
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
