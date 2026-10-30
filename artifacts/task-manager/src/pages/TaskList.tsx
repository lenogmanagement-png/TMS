import { useState, useEffect, useRef, useCallback } from "react";
import { saveStrategicData } from "@/lib/strategic-storage";
import { useListTasks, useCreateTask, useDeleteTask, useUpdateTask, useListDepartments, getListTasksQueryKey, getGetTaskStatsQueryKey, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import {
  Search, Trash2, Edit, ListChecks,
  AlertCircle, CheckCircle2, MinusCircle, Archive, MessageSquare, Plus, Upload, Download, FileUp, Loader2, Send, Clock, CalendarDays, X, ArrowUpDown, ArrowUp, ArrowDown, ChevronDown, ChevronUp, BookOpen,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { TaskForm, type UserOption } from "@/components/TaskForm";
import { WORKLOAD_QUERY_KEY } from "@/lib/workload-tracker";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { useResizableColumns } from "@/hooks/useResizableColumns";
import * as XLSX from "xlsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const CUSTOM_STATUS_OPTIONS = [
  { value: "completed",    label: "Completed",    colors: "bg-green-100 text-green-700",  dot: "bg-green-500" },
  { value: "in_progress",  label: "In Progress",  colors: "bg-brand-100 text-brand-700",  dot: "bg-brand-500" },
  { value: "pending",      label: "Pending",      colors: "bg-amber-100 text-amber-700",  dot: "bg-amber-400" },
  { value: "delayed",      label: "Delayed",      colors: "bg-red-100 text-red-700",      dot: "bg-red-500" },
  { value: "yet_to_start", label: "Yet to Start", colors: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",  dot: "bg-slate-400" },
] as const;

function customStatusColors(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.colors ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
}

function customStatusDot(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.dot ?? "bg-slate-400";
}

function customStatusLabel(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.label ?? "—";
}

function StatusDotLabel({ value }: { value: string | null | undefined }) {
  return (
    <div className="flex items-center gap-2.5 flex-1 min-w-0">
      <span className={`inline-block w-2.5 h-2.5 rounded-full flex-shrink-0 ${value ? customStatusDot(value) : "bg-slate-400"}`} />
      <span className={`text-xs font-medium truncate ${value ? "text-slate-800 dark:text-slate-200" : "text-slate-400"}`}>
        {value ? customStatusLabel(value) : "— Select —"}
      </span>
    </div>
  );
}

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
};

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

function statusLabel(status: string) {
  const map: Record<string, string> = {
    todo: "To Do",
    in_progress: "In Progress",
    done: "Done",
  };
  return map[status] ?? status;
}

function statusColors(status: string) {
  const map: Record<string, string> = {
    todo: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
    in_progress: "bg-brand-100 text-brand-700",
    done: "bg-green-100 text-green-700",
  };
  return map[status] ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function isOverdue(task: { dueDate?: string | null; previousStatus?: string | null; currentStatus?: string | null }, today: Date) {
  if (!task.dueDate || (task.previousStatus === "completed" && task.currentStatus === "completed")) return false;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return false;
  // Use the same calendar date displayed in the Due Date input, including ISO dates from the API.
  const dueDay = new Date(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return dueDay < today;
}

const HEADERS = ["Timestamp", "Description", "Assignee", "Priority", "Department", "Sub-department", "Previous Status", "Current Status", "Due Date", "Remark", "Actions"];
const HEADER_FIELDS = ["createdAt", "title", "pic", "priority", "department", "subDepartment", "previousStatus", "currentStatus", "dueDate", null, null];
const FR_WEIGHTS = [1, 2, 1, 1, 1.5, 1.5, 1.2, 1.2, 1.2, 1.5, 0.7];
const PRIORITY_ORDER: Record<string, number> = { low: 0, medium: 1, high: 2 };
const AVATAR_PALETTE = [
  "bg-brand-100 text-brand-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-emerald-100 text-emerald-700",
  "bg-sky-100 text-sky-700",
];

const SUMMARIZE_HEADERS = ["Timestamp", "Description", "Department", "Assignee", "Current Status", "Due Date"];
const SUMMARIZE_HEADER_FIELDS = ["createdAt", "title", "department", null, "currentStatus", "dueDate"];
const SUMMARIZE_FR_WEIGHTS = [0.75, 5.85, 0.75, 1.0, 0.75, 0.75];

interface AssigneeComboboxProps {
  value: string | null;
  picName: string | null;
  picImageUrl?: string | null;
  outOfDept: boolean;
  users: UserOption[];
  onChange: (id: string | null) => void;
}

function AssigneeCombobox({ value, picName, picImageUrl, outOfDept, users, onChange }: AssigneeComboboxProps) {
  const [open, setOpen] = useState(false);
  const colorIdx = value ? value.charCodeAt(0) % AVATAR_PALETTE.length : 0;
  const color = AVATAR_PALETTE[colorIdx];
  const initials = picName
    ? picName.split(" ").map((w: string) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase()
    : "";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        {picName ? (
          <button
            className={`w-7 h-7 rounded-full border-0 shadow-none ring-2 ${outOfDept ? "ring-amber-400" : "ring-white"} cursor-pointer shrink-0 flex items-center justify-center focus:outline-none overflow-hidden transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg`}
            title={outOfDept ? `${picName} — not in this department` : picName}
          >
            {picImageUrl ? (
              <img src={picImageUrl} alt={picName} className="w-7 h-7 rounded-full object-cover" />
            ) : (
              <span className={`w-7 h-7 rounded-full ${color} text-[11px] font-bold leading-none flex items-center justify-center`}>
                {initials || "?"}
              </span>
            )}
          </button>
        ) : (
          <button
            className="w-7 h-7 rounded-full border-2 border-dashed border-slate-300 shadow-none bg-transparent text-slate-400 cursor-pointer hover:border-brand-400 hover:text-brand-500 transition-colors flex items-center justify-center focus:outline-none"
            title="Assign"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
            </svg>
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-52 p-0" align="start" onClick={(e) => e.stopPropagation()}>
        <Command>
          <CommandInput placeholder="Search name…" className="h-8 text-xs" />
          <CommandList className="max-h-[272px]">
            <CommandEmpty className="text-xs py-3 text-center text-slate-400">No match</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__unassigned__"
                onSelect={() => { onChange(null); setOpen(false); }}
                className="text-xs text-slate-400 cursor-pointer"
              >
                — Unassigned
              </CommandItem>
              {users.map((u) => {
                const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
                return (
                  <CommandItem
                    key={u.id}
                    value={name}
                    onSelect={() => { onChange(u.id); setOpen(false); }}
                    className="text-xs cursor-pointer"
                  >
                    {name}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default function TaskList() {
  const [today, setToday] = useState(startOfToday);
  useEffect(() => {
    const refreshDay = () => {
      const next = startOfToday();
      setToday((previous) => previous.getTime() === next.getTime() ? previous : next);
    };
    const interval = window.setInterval(refreshDay, 60_000);
    window.addEventListener("focus", refreshDay);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshDay);
    };
  }, []);

  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user ?? null;
  const { data, isLoading } = useListTasks();
  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createTask = useCreateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        setIsCreateOpen(false);
        toast({ title: "Task added" });
      },
      onError: () => {
        toast({ title: "Error adding task", variant: "destructive" });
      },
    },
  });
  const searchString = useSearch();

  const [search, setSearch] = useState("");
  const [picFilter, setPicFilter] = useState<string>("all");
  const [prevStatusFilter, setPrevStatusFilter] = useState<string>("all");
  const [currStatusFilter, setCurrStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [dueDateFrom, setDueDateFrom] = useState<string>("");
  const [dueDateTo, setDueDateTo] = useState<string>("");
  const [selectedDeptId, setSelectedDeptId] = useState<string>("all");
  const [selectedSubDeptId, setSelectedSubDeptId] = useState<string>("all");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [addTaskOkrId, setAddTaskOkrId] = useState<string>("");
  const [addTaskWeightage, setAddTaskWeightage] = useState<string>("");
  const [closureDialogOpen, setClosureDialogOpen] = useState(false);
  const [closureLoading, setClosureLoading] = useState(false);
  const [remarksOpen, setRemarksOpen] = useState(false);
  const [remarksTaskId, setRemarksTaskId] = useState<string | null>(null);
  const [newRemarkText, setNewRemarkText] = useState("");
  const [remarksHistory, setRemarksHistory] = useState<{ id: string; text: string; createdAt: string; userId: string; userName: string | null; userEmail: string | null }[]>([]);
  const [remarksLoading, setRemarksLoading] = useState(false);
  const [remarksSubmitting, setRemarksSubmitting] = useState(false);
  const [bulkUploadOpen, setBulkUploadOpen] = useState(false);
  const [bulkFile, setBulkFile]             = useState<File | null>(null);
  const [bulkUploading, setBulkUploading]   = useState(false);
  const [bulkProgress, setBulkProgress]     = useState(0);
  type BulkTaskRowResult = { rowNum: number; description: string; department: string; status: "complete" | "failed"; error?: string };
  type ParsedTaskRow = { rowNum: number; title: string; description: string; priority: "low" | "medium" | "high"; departmentId: string | null; dueDate?: string; previousStatus?: string; currentStatus?: string; department: string };
  const [bulkResult, setBulkResult]           = useState<{ rows: BulkTaskRowResult[]; totalSuccess: number; totalFailed: number } | null>(null);
  const [bulkPendingRows, setBulkPendingRows] = useState<ParsedTaskRow[]>([]);
  const [bulkConfirmed, setBulkConfirmed]     = useState(false);
  const [bulkRefOpen, setBulkRefOpen]         = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [batchSelectMode, setBatchSelectMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const [pendingDeleteTaskId, setPendingDeleteTaskId] = useState<string | null>(null);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [useSecondaryDept, setUseSecondaryDept] = useState(false);
  const [viewMode, setViewMode] = useState<"detailed" | "summarize">("detailed");

  const [taskOkrMap, setTaskOkrMap] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("task_okr_map") ?? "{}"); } catch { return {}; }
  });
  const [okrRows, setOkrRows] = useState<{ id: string; okrId: string; linkedDso: string; objective: string; keyResult: string; weightage?: number }[]>(() => {
    try { return JSON.parse(localStorage.getItem("okr_rows") ?? "[]"); } catch { return []; }
  });
  const okrWeightageMap = new Map(okrRows.map((r) => [r.okrId, r.weightage ?? null]));
  const [mlWeightageMap, setMlWeightageMap] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}"); } catch { return {}; }
  });
  const [dsoOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("dso_rows");
      const parsed = saved ? (JSON.parse(saved) as { dsoId: string; objective: string }[]) : [];
      return parsed.map((d) => `${d.dsoId} — ${d.objective}`);
    } catch { return []; }
  });

  const [wtAdjOpen, setWtAdjOpen]       = useState(false);
  const [wtAdjDso, setWtAdjDso]             = useState<string>("__none__");
  const [wtAdjOkrOpen, setWtAdjOkrOpen]     = useState(false);
  const [openTaskOkrPicker, setOpenTaskOkrPicker] = useState<string | null>(null);
  const [wtAdjEdits, setWtAdjEdits]     = useState<Record<string, string>>({});
  const [wtAdjErrors, setWtAdjErrors]   = useState<Record<string, string>>({});
  const [wtAdjPage, setWtAdjPage]       = useState(0);

  function setTaskOkr(taskId: string, okrId: string) {
    setTaskOkrMap((prev) => {
      const next = { ...prev };
      if (okrId) next[taskId] = okrId; else delete next[taskId];
      saveStrategicData("task_okr_map", next);
      return next;
    });
  }

  function handleSort(field: string) {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  const { gridTemplate, startResize, containerRef } = useResizableColumns(FR_WEIGHTS);
  const { gridTemplate: summarizeGridTemplate, startResize: summarizeStartResize, containerRef: summarizeContainerRef } = useResizableColumns(SUMMARIZE_FR_WEIGHTS);

  const setContainerRef = useCallback((el: HTMLDivElement | null) => {
    (containerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
    (summarizeContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const status = params.get("status");
    if (status) setStatusFilter(status);
  }, [searchString]);

  const { data: userData } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });
  const { data: permData } = useQuery({ queryKey: ["user-permissions"], queryFn: fetchPermissions });
  const currentUserSecondaryDeptId = currentUser ? (permData?.permissions[currentUser.id]?.secondaryDeptId ?? null) : null;
  const activeScopedDeptId = useSecondaryDept && currentUserSecondaryDeptId ? currentUserSecondaryDeptId : currentUser?.parentDeptId ?? null;
  const isEffectivelyRestricted = currentUser != null && !!activeScopedDeptId;

  const appliedDefaultDeptRef = useRef(false);
  useEffect(() => {
    if (appliedDefaultDeptRef.current || !currentUser) return;
    if (currentUser.parentDeptId) {
      setSelectedDeptId(currentUser.parentDeptId);
      appliedDefaultDeptRef.current = true;
    }
  }, [currentUser]);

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

  const deptMap = new Map(allDepartments.map((d) => [d.id, d]));
  const departments = allDepartments.filter((d) => !d.parentId);

  const allDeptDeptIds = new Set(allDepartments.filter((d) => d.isAllDepartment).map((d) => d.id));
  const userImageMap = new Map(
    (userData?.users ?? []).map((u) => [u.id, u.profileImageUrl ?? null])
  );

  const usersForForm: UserOption[] = (userData?.users ?? []).map((u) => {
    const perm = permData?.permissions[u.id];
    const parentDeptId = perm?.parentDeptId ?? null;
    return {
      id: u.id,
      firstName: u.firstName ?? null,
      lastName: u.lastName ?? null,
      email: u.email ?? null,
      profileImageUrl: u.profileImageUrl ?? null,
      parentDeptId,
      subDeptId: perm?.subDeptId ?? null,
      isAllDeptUser: parentDeptId != null && allDeptDeptIds.has(parentDeptId),
    };
  });
  const isRestrictedUser = currentUser != null && !!currentUser.parentDeptId;
  const activeScopedDept = activeScopedDeptId ? deptMap.get(activeScopedDeptId) : null;
  const scopedDeptIsAllDept = activeScopedDept?.isAllDepartment === true;
  const visibleDepartments = isEffectivelyRestricted && !scopedDeptIsAllDept
    ? departments.filter((d) => d.id === activeScopedDeptId)
    : departments;
  const effectiveParentForSubs = (isEffectivelyRestricted && !scopedDeptIsAllDept) ? activeScopedDeptId ?? null : (selectedDeptId === "all" ? null : selectedDeptId);
  const subDepartments = effectiveParentForSubs ? allDepartments.filter((d) => d.parentId === effectiveParentForSubs) : [];
  const visibleSubDepartments = subDepartments;
  const userParentDept = allDepartments.find((d) => d.id === currentUser?.parentDeptId);
  const userParentDeptIsAllDept = userParentDept?.isAllDepartment === true;
  const userDeptAbbr = (userParentDept?.dctAbbreviation ?? "").trim().toUpperCase();
  const filteredOkrIds = userDeptAbbr
    ? okrRows.filter((r) => r.okrId.startsWith(userDeptAbbr + "-OKR-")).map((r) => r.okrId)
    : okrRows.map((r) => r.okrId);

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

  async function openRemarks(taskId: string) {
    setRemarksTaskId(taskId);
    setNewRemarkText("");
    setRemarksHistory([]);
    setRemarksOpen(true);
    setRemarksLoading(true);
    try {
      const res = await fetch(`/api/tasks/${taskId}/remarks`, { credentials: "include" });
      if (res.ok) setRemarksHistory(await res.json());
    } finally {
      setRemarksLoading(false);
    }
  }

  async function submitRemark() {
    if (!remarksTaskId || !newRemarkText.trim()) return;
    setRemarksSubmitting(true);
    try {
      const res = await fetch(`/api/tasks/${remarksTaskId}/remarks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text: newRemarkText.trim() }),
      });
      if (res.ok) {
        const added = await res.json();
        setRemarksHistory((prev) => [added, ...prev]);
        setNewRemarkText("");
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
      }
    } finally {
      setRemarksSubmitting(false);
    }
  }

  function exportToExcel() {
    const timestamp = new Date().toISOString().slice(0, 10);
    if (viewMode === "summarize") {
      const sheetData = sortedTasks.map((task) => {
        const { parentName, subName } = getDeptDisplay(task.departmentId);
        const deptStr = [parentName, subName].filter(Boolean).join(" / ") || "—";
        return {
          "Timestamp":               fmtDate(task.createdAt),
          "Description":             task.title || "—",
          "Department":              deptStr,
          "Assignee":       userMap.get(task.picUserId ?? "") || "—",
          "Current Status": customStatusLabel(task.currentStatus),
          "Due Date":                fmtDate(task.dueDate),
        };
      });
      const ws = XLSX.utils.json_to_sheet(sheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Master List Summarize");
      XLSX.writeFile(wb, `master_list_summarize_${timestamp}.xlsx`);
    } else {
      const sheetData = sortedTasks.map((task) => {
        const { parentName, subName } = getDeptDisplay(task.departmentId);
        return {
          "Timestamp":       fmtDate(task.createdAt),
          "Description":     task.title || "—",
          "Assignee":        userMap.get(task.picUserId ?? "") || "—",
          "Priority":        task.priority ? task.priority.charAt(0).toUpperCase() + task.priority.slice(1) : "—",
          "Department":      parentName || "—",
          "Sub-department":  subName || "—",
          "Previous Status": customStatusLabel(task.previousStatus),
          "Current Status":  customStatusLabel(task.currentStatus),
          "Due Date":        fmtDate(task.dueDate),
        };
      });
      const ws = XLSX.utils.json_to_sheet(sheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Master List");
      XLSX.writeFile(wb, `master_list_${timestamp}.xlsx`);
    }
  }

  function downloadTemplate() {
    const headers = ["Description", "Priority", "Department", "Sub-Department", "Previous Status", "Current Status", "Due Date (DD/MM/YYYY)"];
    const sample = ["Users cannot log in via mobile", "high", "Operations", "IT Support", "pending", "in_progress", "30/04/2026"];
    const note = ["# Previous Status & Current Status valid values: yet_to_start | completed | in_progress | pending | delayed | (leave blank for none)", "", "", "", "", "", ""];
    const csv = [headers, note, sample].map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bulk_upload_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
        else { inQuotes = !inQuotes; }
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  }

  async function processBulkUpload() {
    if (!bulkFile) return;
    setBulkUploading(true);
    setBulkProgress(0);
    setBulkResult(null);
    setBulkPendingRows([]);

    const text = await bulkFile.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const [headerLine, ...dataLines] = lines;
    const headers = parseCSVLine(headerLine).map((h) => h.toLowerCase());
    const col = (cells: string[], name: string) => (cells[headers.indexOf(name)] ?? "").trim();

    const VALID_PRIORITIES = ["low", "medium", "high"];
    const VALID_STATUSES = ["yet_to_start", "completed", "in_progress", "pending", "delayed"];

    const validRows: ParsedTaskRow[] = [];
    const rowResults: BulkTaskRowResult[] = [];
    const total = dataLines.length;

    for (let i = 0; i < total; i++) {
      const raw = dataLines[i];
      if (!raw.trim()) continue;
      const cells = parseCSVLine(raw);
      if (cells[0]?.startsWith("#")) continue;
      if (cells.every((c) => !c.trim())) continue;

      const rowNum = i + 2;
      const rowErrors: string[] = [];

      const descVal = col(cells, "description");
      if (!descVal) rowErrors.push("Description is required");

      const prioRaw = col(cells, "priority").toLowerCase();
      if (prioRaw && !VALID_PRIORITIES.includes(prioRaw)) {
        rowErrors.push(`Invalid Priority "${prioRaw}" — must be low, medium, or high`);
      }

      const deptName  = col(cells, "department");
      const subDeptName = col(cells, "sub-department");
      let departmentId: string | null = null;
      let deptDisplay = deptName || "—";
      if (!deptName) {
        rowErrors.push("Department is required");
      } else {
        const parentDept = allDepartments.find((d) => !d.parentId && d.name.toLowerCase() === deptName.toLowerCase());
        if (!parentDept) {
          rowErrors.push(`Department "${deptName}" does not exist`);
        } else {
          departmentId = parentDept.id;
          if (subDeptName) {
            const sub = allDepartments.find((d) => d.parentId === parentDept.id && d.name.toLowerCase() === subDeptName.toLowerCase());
            if (!sub) {
              rowErrors.push(`Sub-Department "${subDeptName}" does not exist under "${deptName}"`);
            } else {
              departmentId = sub.id;
              deptDisplay = `${deptName} / ${subDeptName}`;
            }
          }
        }
      }

      const normalizeStatus = (v: string) => v.toLowerCase().replace(/\s+/g, "_");
      const prevStatusRaw = normalizeStatus(col(cells, "previous status"));
      const currStatusRaw = normalizeStatus(col(cells, "current status"));
      if (prevStatusRaw && !VALID_STATUSES.includes(prevStatusRaw)) {
        rowErrors.push(`Invalid Previous Status "${col(cells, "previous status")}" — valid: yet_to_start, completed, in_progress, pending, delayed`);
      }
      if (currStatusRaw && !VALID_STATUSES.includes(currStatusRaw)) {
        rowErrors.push(`Invalid Current Status "${col(cells, "current status")}" — valid: yet_to_start, completed, in_progress, pending, delayed`);
      }

      if (rowErrors.length > 0) {
        rowResults.push({ rowNum, description: descVal || "—", department: deptDisplay, status: "failed", error: rowErrors.join("; ") });
      } else {
        const dueDateRaw = col(cells, "due date (dd/mm/yyyy)");
        let dueDate: string | undefined;
        if (dueDateRaw) {
          const parts = dueDateRaw.split("/");
          if (parts.length === 3) {
            const [dd, mm, yyyy] = parts;
            dueDate = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`).toISOString();
          } else {
            dueDate = new Date(dueDateRaw).toISOString();
          }
        }
        validRows.push({ rowNum, title: descVal.slice(0, 100) || "Task", description: descVal, priority: (prioRaw || "medium") as "low" | "medium" | "high", departmentId, dueDate, previousStatus: prevStatusRaw || undefined, currentStatus: currStatusRaw || undefined, department: deptDisplay });
        rowResults.push({ rowNum, description: descVal, department: deptDisplay, status: "complete" });
      }

      setBulkProgress(Math.round(((i + 1) / total) * 100));
      await new Promise((res) => setTimeout(res, 20));
    }

    setBulkPendingRows(validRows);
    setBulkResult({
      rows: rowResults,
      totalSuccess: validRows.length,
      totalFailed: rowResults.filter((r) => r.status === "failed").length,
    });
    setBulkUploading(false);
  }

  async function confirmBulkImport() {
    if (bulkPendingRows.length === 0) return;
    setBulkUploading(true);
    setBulkProgress(0);

    const importResults: BulkTaskRowResult[] = [];
    let successCount = 0;

    for (let i = 0; i < bulkPendingRows.length; i++) {
      const { rowNum, title, description, priority, departmentId, dueDate, previousStatus, currentStatus, department } = bulkPendingRows[i];
      try {
        await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ title, description, priority, departmentId, dueDate, previousStatus, currentStatus, status: "todo" }),
        }).then((r) => { if (!r.ok) throw new Error("API error"); });
        importResults.push({ rowNum, description, department, status: "complete" });
        successCount++;
      } catch {
        importResults.push({ rowNum, description, department, status: "failed", error: `Failed to create task` });
      }
      setBulkProgress(Math.round(((i + 1) / bulkPendingRows.length) * 100));
    }

    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
    setBulkResult({
      rows: importResults,
      totalSuccess: successCount,
      totalFailed: importResults.filter((r) => r.status === "failed").length,
    });
    setBulkConfirmed(true);
    setBulkUploading(false);
  }

  const deleteTask = useDeleteTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        toast({ title: "Task deleted" });
      }
    }
  });

  const updateTask = useUpdateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
      },
      onError: () => {
        toast({ title: "Failed to update status", variant: "destructive" });
      },
    },
  });

  async function runMasterClosure() {
    setClosureLoading(true);
    try {
      const res = await fetch("/api/tasks/master-closure", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed");
      const { archived } = await res.json();
      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
      toast({
        title: `Master Closure complete`,
        description: archived === 0
          ? "No tasks were eligible for archiving."
          : `${archived} task${archived !== 1 ? "s" : ""} archived to Master List (Complete).`,
      });
    } catch {
      toast({ title: "Master Closure failed", variant: "destructive" });
    } finally {
      setClosureLoading(false);
      setClosureDialogOpen(false);
    }
  }

  const tasks = (data?.tasks || []).filter((t) => t.status !== "parking_lot" && t.status !== "done");

  const dueDateChangedTasks = tasks.filter((t) => {
    if (!t.closureDueDate) return false;
    const baseline = new Date(t.closureDueDate).getTime();
    const current = t.dueDate ? new Date(t.dueDate).getTime() : null;
    return current !== baseline;
  });
  const picOptions = Array.from(
    tasks.reduce((map, task) => {
      if (task.picUserId && !map.has(task.picUserId)) {
        map.set(task.picUserId, userMap.get(task.picUserId) ?? task.picUserId);
      }
      return map;
    }, new Map<string, string>())
  ).sort((a, b) => a[1].localeCompare(b[1]));

  const filteredTasks = tasks.filter(task => {
    if (picFilter !== "all" && task.picUserId !== picFilter) return false;
    if (prevStatusFilter !== "all" && task.previousStatus !== prevStatusFilter) return false;
    if (currStatusFilter !== "all" && task.currentStatus !== currStatusFilter) return false;
    if (priorityFilter !== "all" && task.priority !== priorityFilter) return false;
    if (search && !task.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (dateFrom) {
      const from = new Date(dateFrom);
      from.setHours(0, 0, 0, 0);
      if (new Date(task.createdAt) < from) return false;
    }
    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      if (new Date(task.createdAt) > to) return false;
    }
    if (dueDateFrom) {
      if (!task.dueDate) return false;
      const from = new Date(dueDateFrom);
      from.setHours(0, 0, 0, 0);
      if (new Date(task.dueDate) < from) return false;
    }
    if (dueDateTo) {
      if (!task.dueDate) return false;
      const to = new Date(dueDateTo);
      to.setHours(23, 59, 59, 999);
      if (new Date(task.dueDate) > to) return false;
    }
    const activeDeptId = (isEffectivelyRestricted && !scopedDeptIsAllDept) ? activeScopedDeptId! : selectedDeptId;
    if (activeDeptId !== "all") {
      const dept = deptMap.get(task.departmentId ?? "");
      if (!dept) return false;
      const rootId = dept.parentId ?? dept.id;
      if (rootId !== activeDeptId) return false;
      const activeSubDeptId = selectedSubDeptId;
      if (activeSubDeptId !== "all" && task.departmentId !== activeSubDeptId) return false;
    }
    return true;
  });

  const sortedTasks = sortField === null ? filteredTasks : [...filteredTasks].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortField === "createdAt") return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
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

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedTasks = sortedTasks.slice((safePage - 1) * pageSize, safePage * pageSize);

  const allFilteredIds = filteredTasks.map((t) => t.id);
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => selectedTaskIds.has(id));
  const someSelected = allFilteredIds.some((id) => selectedTaskIds.has(id));

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedTaskIds(new Set());
    } else {
      setSelectedTaskIds(new Set(allFilteredIds));
    }
  }

  function toggleSelectTask(id: string) {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function deleteSelectedTasks() {
    setDeletingSelected(true);
    const ids = Array.from(selectedTaskIds);
    await Promise.all(ids.map((id) => fetch(`/api/tasks/${id}`, { method: "DELETE", credentials: "include" })));
    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
    setSelectedTaskIds(new Set());
    setDeleteSelectedOpen(false);
    setDeletingSelected(false);
    toast({ title: `${ids.length} task${ids.length !== 1 ? "s" : ""} deleted` });
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <ListChecks size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Master List</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            {filteredTasks.length} task{filteredTasks.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-32 justify-between border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-sm bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 px-3 h-9">
                <span>{useSecondaryDept ? "Switch" : "View All"}</span>
                <ChevronDown size={14} className="opacity-50 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-32">
              <DropdownMenuItem
                onClick={() => {
                  setUseSecondaryDept(false);
                  setSelectedSubDeptId("all");
                  if (!isRestrictedUser) setSelectedDeptId("all");
                }}
              >
                View All
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!currentUserSecondaryDeptId}
                onClick={() => {
                  if (!currentUserSecondaryDeptId) return;
                  const next = !useSecondaryDept;
                  setUseSecondaryDept(next);
                  if (next) {
                    setSelectedDeptId(currentUserSecondaryDeptId);
                  } else if (currentUser?.parentDeptId) {
                    setSelectedDeptId(currentUser.parentDeptId);
                  } else {
                    setSelectedDeptId("all");
                  }
                  setSelectedSubDeptId("all");
                }}
              >
                Switch
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {(isEffectivelyRestricted && !scopedDeptIsAllDept) ? (
            <>
              <div className="flex items-center h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-300 font-medium select-none">
                {departments.find((d) => d.id === activeScopedDeptId)?.name ?? "My Department"}
              </div>
              {subDepartments.length > 0 && (
                <Select
                  value={selectedSubDeptId}
                  onValueChange={setSelectedSubDeptId}
                >
                  <SelectTrigger className="w-44 text-sm h-9">
                    <SelectValue placeholder="All Sub-Departments" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Sub-Departments</SelectItem>
                    {subDepartments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          ) : (
            <>
              <Select
                value={selectedDeptId}
                onValueChange={(v) => { setSelectedDeptId(v); setSelectedSubDeptId("all"); }}
              >
                <SelectTrigger className="w-44 text-sm h-9">
                  <SelectValue placeholder="All Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {visibleDepartments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {subDepartments.length > 0 && (
                <Select
                  value={selectedSubDeptId}
                  onValueChange={setSelectedSubDeptId}
                >
                  <SelectTrigger className="w-44 text-sm h-9">
                    <SelectValue placeholder="All Sub-Departments" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Sub-Departments</SelectItem>
                    {visibleSubDepartments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          )}


          <Dialog open={isCreateOpen} onOpenChange={(o) => { setIsCreateOpen(o); if (!o) { setAddTaskOkrId(""); setAddTaskWeightage(""); } }}>
            <DialogTrigger asChild>
              <Button className="bg-brand-600 hover:bg-brand-700 text-white shadow-sm gap-2">
                <Plus size={16} />
                Add New Task
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[600px] border-slate-200 dark:border-slate-700">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Add New Task</DialogTitle>
              </DialogHeader>
              <TaskForm
                defaultValues={{
                  status: "todo",
                  departmentId: currentUser?.parentDeptId ?? null,
                }}
                onSubmit={(data) => {
                  const title = data.description?.trim().slice(0, 100) || "Task";
                  const pendingOkr = addTaskOkrId;
                  const pendingWt = addTaskWeightage !== "" ? Number(addTaskWeightage) : null;
                  createTask.mutate({ data: { ...data, title } }, {
                    onSuccess: (result) => {
                      const newId = (result as { id?: string }).id;
                      if (pendingOkr && newId) setTaskOkr(newId, pendingOkr);
                      if (pendingWt !== null && newId) {
                        setMlWeightageMap((prev) => {
                          const next = { ...prev, [newId]: pendingWt };
                          saveStrategicData("master_list_weightage_map", next);
                          return next;
                        });
                      }
                    },
                  });
                }}
                isLoading={createTask.isPending}
                departments={
                  isRestrictedUser && !userParentDeptIsAllDept
                    ? allDepartments.filter((d) => {
                        const primaryId = currentUser!.parentDeptId!;
                        const secondaryId = currentUserSecondaryDeptId;
                        return (
                          d.id === primaryId ||
                          d.parentId === primaryId ||
                          (secondaryId != null && (d.id === secondaryId || d.parentId === secondaryId))
                        );
                      })
                    : allDepartments
                }
                users={usersForForm}
                lockedParentId={isRestrictedUser && !userParentDeptIsAllDept && !currentUserSecondaryDeptId ? currentUser!.parentDeptId : null}
                hideNoDepartment
                hideTitle
                requireDescription
                requireDepartment
                okrIds={okrRows.filter((r) => r.linkedDso).map((r) => r.okrId)}
                okrId={addTaskOkrId || null}
                onOkrChange={(id) => setAddTaskOkrId(id)}
                weightage={addTaskWeightage}
                onWeightageChange={(val) => setAddTaskWeightage(val)}
                okrUsedWeightage={
                  addTaskOkrId
                    ? Object.entries(taskOkrMap)
                        .filter(([, oid]) => oid === addTaskOkrId)
                        .reduce((sum, [tid]) => sum + (mlWeightageMap[tid] ?? 0), 0)
                    : undefined
                }
              />
            </DialogContent>
          </Dialog>

          <Dialog
            open={bulkUploadOpen}
            onOpenChange={(o) => {
              setBulkUploadOpen(o);
              if (!o) {
                setBulkFile(null);
                setBulkResult(null);
                setBulkPendingRows([]);
                setBulkConfirmed(false);
                setBulkRefOpen(false);
                setBulkProgress(0);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }
            }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm">
                <Upload size={16} />
                Bulk-Upload
              </Button>
            </DialogTrigger>
            <DialogContent
              className={`border-slate-200 dark:border-slate-700 transition-all duration-200 ${bulkRefOpen ? "sm:max-w-[960px]" : "sm:max-w-[720px]"}`}
              aria-describedby={undefined}
            >
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Bulk Upload Tasks</DialogTitle>
              </DialogHeader>
              <div className="space-y-5 py-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Upload a CSV file to create multiple tasks at once. Download the template to see the required format.
                </p>

                {/* ── Action buttons row ── */}
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 text-brand-600 border-brand-200 hover:bg-brand-50"
                    onClick={downloadTemplate}
                  >
                    <Download size={14} />
                    Download Template
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={`gap-2 border-slate-200 dark:border-slate-700 transition-colors ${bulkRefOpen ? "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200" : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                    onClick={() => setBulkRefOpen((v) => !v)}
                  >
                    <BookOpen size={14} />
                    Reference
                    {bulkRefOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </Button>
                </div>

                {/* ── Column reference panel ── */}
                {bulkRefOpen && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Column Reference</p>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-700/50 max-h-[320px] overflow-y-auto">
                      {(() => {
                        const parentDepts = allDepartments.filter((d) => !d.parentId).map((d) => d.name);
                        const refRows: { col: string; required: boolean; desc: string; allowed: string[] | "freetext" | "date" }[] = [
                          { col: "Description",           required: true,  desc: "Full description of the task.",                                       allowed: "freetext" },
                          { col: "Priority",              required: false, desc: "Task priority level.",                                                allowed: ["low", "medium", "high"] },
                          { col: "Department",            required: true,  desc: "Must exactly match an existing department name.",                     allowed: parentDepts.length > 0 ? parentDepts : [] },
                          { col: "Sub-Department",        required: false, desc: "Must belong to the specified Department. Leave blank if none.",        allowed: "freetext" },
                          { col: "Previous Status",       required: false, desc: "Task status before the current period.",                              allowed: ["yet_to_start", "completed", "in_progress", "pending", "delayed"] },
                          { col: "Current Status",        required: false, desc: "Current task status.",                                                allowed: ["yet_to_start", "completed", "in_progress", "pending", "delayed"] },
                          { col: "Due Date (DD/MM/YYYY)", required: false, desc: "Deadline for the task in DD/MM/YYYY format.",                         allowed: "date" },
                        ];
                        return refRows.map(({ col: colName, required, desc, allowed }) => (
                          <div key={colName} className="px-4 py-3 space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">{colName}</span>
                              {required
                                ? <span className="text-[10px] font-semibold text-red-500 uppercase tracking-wide">Required</span>
                                : <span className="text-[10px] text-slate-400 uppercase tracking-wide">Optional</span>}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{desc}</p>
                            <div className="flex flex-wrap gap-1.5">
                              {allowed === "freetext" ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[11px] font-medium italic">Free Text</span>
                              ) : allowed === "date" ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[11px] font-medium italic">Date (DD/MM/YYYY)</span>
                              ) : allowed.length === 0 ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-600 text-[11px] font-medium">No entries yet — add some first</span>
                              ) : (
                                allowed.map((val, i) => (
                                  <span key={`${val}-${i}`} className="inline-flex items-center px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-mono shadow-sm">{val}</span>
                                ))
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                {/* ── Drop zone ── */}
                <div
                  className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer hover:border-brand-300 hover:bg-brand-50/40 transition-colors"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files[0];
                    if (f) { setBulkFile(f); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); }
                  }}
                >
                  <FileUp size={32} className="text-slate-400" />
                  {bulkFile
                    ? <p className="text-sm font-medium text-brand-700">{bulkFile.name}</p>
                    : <><p className="text-sm text-slate-500 dark:text-slate-400 font-medium">Click or drag &amp; drop your CSV file here</p>
                        <p className="text-xs text-slate-400">Accepts .csv files only</p></>}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { setBulkFile(f); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); }
                    }}
                  />
                </div>

                {/* ── Progress bar ── */}
                {bulkUploading && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>{bulkConfirmed ? "Importing tasks…" : "Validating rows…"}</span>
                      <span className="font-semibold text-brand-600">{bulkProgress}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand-500 rounded-full transition-all duration-200 ease-out"
                        style={{ width: `${bulkProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* ── Per-row results table ── */}
                {bulkResult && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                        {bulkConfirmed ? "Import Complete" : "Validation Preview"}
                      </p>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="flex items-center gap-1 font-semibold text-green-600">
                          <span className="inline-block w-2 h-2 rounded-full bg-green-500" />
                          {bulkResult.totalSuccess} {bulkConfirmed ? "Imported" : "Valid"}
                        </span>
                        {bulkResult.totalFailed > 0 && (
                          <span className="flex items-center gap-1 font-semibold text-red-500">
                            <span className="inline-block w-2 h-2 rounded-full bg-red-400" />
                            {bulkResult.totalFailed} Failed
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="max-h-[220px] overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 w-10">Row</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Description</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">Department</th>
                            <th className="px-3 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-24">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bulkResult.rows.map((r) => (
                            <tr key={`${r.rowNum}-${r.description}`} className={r.status === "failed" ? "bg-red-50" : "bg-white dark:bg-slate-800"}>
                              <td className="px-3 py-2 text-slate-400 font-mono">{r.rowNum}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-400 max-w-[220px]">
                                <span className="line-clamp-1 font-medium">{r.description || <span className="italic text-slate-300">—</span>}</span>
                                {r.error && <span className="block text-red-500 mt-0.5 line-clamp-2">{r.error}</span>}
                              </td>
                              <td className="px-3 py-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">{r.department || <span className="italic text-slate-300">—</span>}</td>
                              <td className="px-3 py-2 text-center">
                                {r.status === "complete"
                                  ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-700 font-semibold text-[10px]">&#10003; {bulkConfirmed ? "Imported" : "Valid"}</span>
                                  : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 dark:border-red-900/50 text-red-600 font-semibold text-[10px]">&#10007; Failed</span>
                                }
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter>
                {bulkConfirmed ? (
                  <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={() => setBulkUploadOpen(false)}>
                    Done
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" onClick={() => setBulkUploadOpen(false)} disabled={bulkUploading}>Cancel</Button>

                    {(bulkFile || bulkResult) && (
                      <Button
                        variant="ghost"
                        className="text-slate-500 dark:text-slate-400 hover:text-red-600 gap-1.5"
                        disabled={bulkUploading}
                        onClick={() => {
                          setBulkFile(null);
                          setBulkResult(null);
                          setBulkPendingRows([]);
                          setBulkProgress(0);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                      >
                        <X size={14} /> Clear
                      </Button>
                    )}

                    {bulkResult ? (
                      <>
                        <Button
                          variant="outline"
                          className="gap-2 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          disabled={bulkUploading}
                          onClick={() => {
                            setBulkFile(null);
                            setBulkResult(null);
                            setBulkPendingRows([]);
                            setBulkProgress(0);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                        >
                          <Upload size={14} /> Re-upload
                        </Button>
                        <Button
                          className="bg-brand-600 hover:bg-brand-700 text-white gap-2"
                          disabled={bulkPendingRows.length === 0 || bulkUploading}
                          onClick={confirmBulkImport}
                        >
                          Confirm Import ({bulkPendingRows.length} row{bulkPendingRows.length !== 1 ? "s" : ""})
                        </Button>
                      </>
                    ) : (
                      <Button
                        className="bg-brand-600 hover:bg-brand-700 text-white gap-2"
                        onClick={processBulkUpload}
                        disabled={!bulkFile || bulkUploading}
                      >
                        {bulkUploading ? "Validating…" : <><Upload size={14} /> Validate</>}
                      </Button>
                    )}
                  </>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button
            variant="outline"
            className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm"
            onClick={exportToExcel}
            disabled={sortedTasks.length === 0}
          >
            <Download size={16} />
            Export
          </Button>

          {(currentUser?.role === "super_admin" || currentUser?.role === "admin") && (
            <Button
              onClick={() => setClosureDialogOpen(true)}
              className="bg-green-600 hover:bg-green-700 text-white gap-2 font-semibold shadow-sm"
            >
              <Archive size={16} />
              Master Closure
            </Button>
          )}
        </div>
      </div>

      <AlertDialog open={closureDialogOpen} onOpenChange={setClosureDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run Master Closure?</AlertDialogTitle>
            <AlertDialogDescription>
              All tasks with a Current Status of <span className="font-semibold text-green-700">Completed</span> will be archived to <span className="font-semibold">Archive &rsaquo; Master List (Complete)</span>. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={closureLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={closureLoading}
              onClick={(e) => { e.preventDefault(); runMasterClosure(); }}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              {closureLoading ? "Archiving..." : "Yes, Archive"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteSelectedOpen} onOpenChange={setDeleteSelectedOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Selected Tasks</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you would like to delete all the selected task?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingSelected}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingSelected}
              onClick={(e) => { e.preventDefault(); deleteSelectedTasks(); }}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deletingSelected ? "Deleting..." : `Delete ${selectedTaskIds.size} task${selectedTaskIds.size !== 1 ? "s" : ""}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Filters */}
      <div className="flex flex-col gap-2 bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
        {/* Search row */}
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 border-none shadow-none focus-visible:ring-1 focus-visible:ring-brand-600 bg-slate-50 dark:bg-slate-900 font-medium"
            data-testid="input-search-tasks"
          />
        </div>
        {/* Timestamp + Status + Priority row */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-700/50">
          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 shrink-0 w-28">
            <CalendarDays size={15} />
            <span className="text-sm font-medium whitespace-nowrap">Timestamp</span>
          </div>
          <div className="flex items-center gap-2 flex-1 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-slate-400 shrink-0">From</span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-8 border border-slate-200 dark:border-slate-700 rounded-md px-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-400"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-slate-400 shrink-0">To</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 border border-slate-200 dark:border-slate-700 rounded-md px-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-400"
              />
            </div>
            {(dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 gap-1"
                onClick={() => { setDateFrom(""); setDateTo(""); }}
              >
                <X size={13} />
                Clear
              </Button>
            )}
            <div className="flex items-center gap-2">
              <Select value={picFilter} onValueChange={setPicFilter}>
                <SelectTrigger className="h-8 w-[160px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 shadow-none focus:ring-1 focus:ring-brand-400" data-testid="select-filter-pic">
                  <SelectValue placeholder="Assignee" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Assignees</SelectItem>
                  {picOptions.map(([id, name]) => (
                    <SelectItem key={id} value={id}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={prevStatusFilter} onValueChange={setPrevStatusFilter}>
                <SelectTrigger className="h-8 w-[160px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 shadow-none focus:ring-1 focus:ring-brand-400" data-testid="select-filter-status">
                  <SelectValue placeholder="Previous Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Previous Status</SelectItem>
                  {CUSTOM_STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${opt.colors}`}>{opt.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={currStatusFilter} onValueChange={setCurrStatusFilter}>
                <SelectTrigger className="h-8 w-[160px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 shadow-none focus:ring-1 focus:ring-brand-400" data-testid="select-filter-curr-status">
                  <SelectValue placeholder="Current Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Current Status</SelectItem>
                  {CUSTOM_STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${opt.colors}`}>{opt.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger className="h-8 w-[140px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 shadow-none focus:ring-1 focus:ring-brand-400" data-testid="select-filter-priority">
                  <SelectValue placeholder="Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Priority</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        {/* Due Date filter */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-700/50">
          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 shrink-0 w-28">
            <CalendarDays size={15} />
            <span className="text-sm font-medium whitespace-nowrap">Due Date</span>
          </div>
          <div className="flex items-center gap-2 flex-1 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-slate-400 shrink-0">From</span>
              <input
                type="date"
                value={dueDateFrom}
                max={dueDateTo || undefined}
                onChange={(e) => setDueDateFrom(e.target.value)}
                className="h-8 border border-slate-200 dark:border-slate-700 rounded-md px-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-400"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-slate-400 shrink-0">To</span>
              <input
                type="date"
                value={dueDateTo}
                min={dueDateFrom || undefined}
                onChange={(e) => setDueDateTo(e.target.value)}
                className="h-8 border border-slate-200 dark:border-slate-700 rounded-md px-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-400"
              />
            </div>
            {(dueDateFrom || dueDateTo) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 gap-1"
                onClick={() => { setDueDateFrom(""); setDueDateTo(""); }}
              >
                <X size={13} />
                Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Selection action bar */}
      {someSelected && (
        <div className="flex items-center justify-between px-4 py-2.5 bg-red-50 border border-red-200 dark:border-red-900/50 rounded-xl shadow-sm">
          <span className="text-sm font-medium text-red-700">
            {selectedTaskIds.size} task{selectedTaskIds.size !== 1 ? "s" : ""} selected
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs" onClick={() => setSelectedTaskIds(new Set())}>
              Clear
            </Button>
            <Button
              size="sm"
              className="bg-red-600 hover:bg-red-700 text-white gap-1.5 text-xs font-semibold"
              onClick={() => setDeleteSelectedOpen(true)}
            >
              <Trash2 size={13} />
              Delete selected
            </Button>
          </div>
        </div>
      )}

      {/* View mode toggle */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => { setBatchSelectMode((v) => !v); setSelectedTaskIds(new Set()); }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
            batchSelectMode
              ? "bg-brand-600 text-white border-brand-600 hover:bg-brand-700"
              : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 hover:border-brand-400 hover:text-brand-700 hover:bg-brand-50"
          }`}
        >
          <input
            type="checkbox"
            readOnly
            checked={batchSelectMode}
            className="w-3 h-3 accent-white pointer-events-none"
          />
          Batch Select
        </button>
        {viewMode === "summarize" && (
          <button
            onClick={() => { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(true); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 transition-colors"
          >
            Weightage Adjustment
          </button>
        )}
        <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => setViewMode("detailed")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${viewMode === "detailed" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
          >
            Detailed
          </button>
          <button
            onClick={() => setViewMode("summarize")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${viewMode === "summarize" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
          >
            Summarize
          </button>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-14 bg-slate-200 dark:bg-slate-700 animate-pulse rounded-lg border border-slate-100 dark:border-slate-700/50" />
          ))}
        </div>
      ) : (
        <div ref={setContainerRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
          {/* Column headers — always visible */}
          {viewMode === "summarize" ? (
            <div
              className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
              style={{ gridTemplateColumns: summarizeGridTemplate }}
            >
              {SUMMARIZE_HEADERS.map((label, i) => {
                const field = SUMMARIZE_HEADER_FIELDS[i];
                const active = sortField === field && field !== null;
                const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <div key={label} className={`relative group flex items-center overflow-hidden ${[2,3,4,5].includes(i) ? "justify-center" : ""}`}>
                    <button
                      type="button"
                      onClick={() => handleSort(field)}
                      className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      <span className="truncate">{label}</span>
                      <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                    </button>
                    {i < SUMMARIZE_HEADERS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-brand-400/15 transition-colors select-none"
                        onMouseDown={summarizeStartResize(i)}
                      >
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-full bg-slate-300/70 group-hover/handle:bg-brand-400 transition-colors" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
              style={{ gridTemplateColumns: gridTemplate + (batchSelectMode ? " 40px" : "") }}
            >
              {HEADERS.map((label, i) => {
                const field = HEADER_FIELDS[i];
                const active = sortField === field && field !== null;
                const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <div key={label} className={`relative group flex items-center overflow-hidden ${[2,3,4,5,6,7].includes(i) ? "justify-center" : ""}`}>
                    {field ? (
                      <button
                        type="button"
                        onClick={() => handleSort(field)}
                        className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                      >
                        <span className="truncate">{label}</span>
                        <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                    )}
                    {i < HEADERS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-brand-400/15 transition-colors select-none"
                        onMouseDown={startResize(i)}
                      >
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-full bg-slate-300/70 group-hover/handle:bg-brand-400 transition-colors" />
                      </div>
                    )}
                  </div>
                );
              })}
              {batchSelectMode && (
                <div className="flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => { if (el) el.indeterminate = someSelected && !allSelected; }}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 cursor-pointer accent-brand-600"
                    title={allSelected ? "Deselect all" : "Select all"}
                  />
                </div>
              )}
            </div>
          )}

          {filteredTasks.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-center py-20"
            >
              <div className="w-14 h-14 bg-slate-50 dark:bg-slate-900 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-400 border border-slate-100 dark:border-slate-700/50">
                <Search size={22} />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1">No tasks found</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">Try adjusting your filters or create a new task to get started.</p>
            </motion.div>
          ) : (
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
                const validPicUsers = getPicUsers(task.departmentId);
                const _taskDept = deptMap.get(task.departmentId ?? "");
                const _taskParentDept = _taskDept?.parentId ? deptMap.get(_taskDept.parentId) : _taskDept;
                const _taskDeptAbbr = (_taskParentDept?.dctAbbreviation ?? "").trim().toUpperCase();
                const taskOkrIds = _taskDeptAbbr
                  ? okrRows.filter((r) => r.okrId.startsWith(_taskDeptAbbr + "-OKR-")).map((r) => r.okrId)
                  : okrRows.map((r) => r.okrId);
                const picName = task.picUserId ? (userMap.get(task.picUserId) ?? "—") : null;
                const picOutOfDept = task.picUserId != null && !validPicUsers.some((u) => u.id === task.picUserId);
                const overdue = isOverdue(task, today);
                const rowBackground = "hover:bg-brand-50/40";
                const dueDateColors = overdue
                  ? "border-red-300 dark:border-red-700 bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300";

                return viewMode === "summarize" ? (
                  <motion.li
                    key={task.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ delay: i * 0.04 }}
                    className={`grid items-center px-5 py-3 transition-colors gap-4 ${rowBackground}`}
                    style={{ gridTemplateColumns: summarizeGridTemplate }}
                    data-testid={`task-card-${task.id}`}
                    data-overdue={overdue}
                  >
                    <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                    <span className="text-sm text-slate-900 dark:text-slate-100 break-words whitespace-normal leading-snug min-w-0">
                      {task.description || <span className="text-slate-300">—</span>}
                    </span>
                    <div className="flex justify-center">
                      {parentName ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 text-xs font-medium truncate max-w-full">
                          {parentName}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    {/* Assignee */}
                    <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
                      <AssigneeCombobox
                        value={task.picUserId ?? null}
                        picName={picName}
                        picImageUrl={task.picUserId ? (userImageMap.get(task.picUserId) ?? null) : null}
                        outOfDept={picOutOfDept}
                        users={validPicUsers}
                        onChange={(id) => {
                          const prevId = task.picUserId ?? null;
                          updateTask.mutate({ id: task.id, data: { picUserId: id } });
                          if (id && id !== prevId) {
                            fetch("/api/notifications", {
                              method: "POST",
                              credentials: "include",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                userId: id,
                                taskId: task.id,
                                message: `You have been assigned to: "${task.description || task.title || "a task"}"`,
                              }),
                            });
                          }
                        }}
                      />
                    </div>
                    <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={task.currentStatus ?? ""}
                        onValueChange={(val) =>
                          updateTask.mutate({ id: task.id, data: { currentStatus: val || null } })
                        }
                      >
                        <SelectTrigger className="h-7 min-w-0 w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 shadow-none focus:ring-1 focus:ring-brand-400 rounded-full px-2.5 cursor-pointer [&>svg]:opacity-100 [&>svg]:text-slate-500 [&>svg]:flex-shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5">
                          <StatusDotLabel value={task.currentStatus} />
                        </SelectTrigger>
                        <SelectContent>
                          {CUSTOM_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              <StatusDotLabel value={opt.value} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="relative pr-5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="date"
                        value={task.dueDate ? new Date(task.dueDate).toISOString().split("T")[0] : ""}
                        onChange={(e) =>
                          updateTask.mutate({ id: task.id, data: { dueDate: e.target.value || null } })
                        }
                        className={`h-7 w-full border rounded-md px-2 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400 ${dueDateColors}`}
                      />
                      {task.closureDueDate && task.dueDate && new Date(task.dueDate).getTime() !== new Date(task.closureDueDate).getTime() && (
                        <Tooltip delayDuration={100}>
                          <TooltipTrigger asChild>
                            <span className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex w-4 h-4 rounded-full bg-amber-400 border border-amber-500 cursor-default" />
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-[200px] text-xs p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-black dark:text-slate-100 shadow-md">
                            <p className="font-semibold text-black dark:text-slate-100 mb-1">Changed after Master Closure</p>
                            <p className="text-black dark:text-slate-200">
                              <span className="line-through text-slate-400">{fmtDate(task.closureDueDate)}</span>
                              <span className="mx-1 text-slate-300">→</span>
                              <span className="text-amber-600 font-medium">{fmtDate(task.dueDate)}</span>
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </motion.li>
                ) : (
                  <motion.li
                    key={task.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ delay: i * 0.04 }}
                    className={`group grid items-center px-5 py-3.5 transition-colors gap-4 ${rowBackground}`}
                    style={{ gridTemplateColumns: gridTemplate + (batchSelectMode ? " 40px" : "") }}
                    data-testid={`task-card-${task.id}`}
                    data-overdue={overdue}
                  >
                    <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                    <span className="text-sm text-slate-900 dark:text-slate-100 break-words whitespace-normal leading-snug min-w-0">
                      {task.description || <span className="text-slate-200">—</span>}
                    </span>
                    <div className="flex justify-center">
                      <AssigneeCombobox
                        value={task.picUserId ?? null}
                        picName={picName}
                        picImageUrl={task.picUserId ? (userImageMap.get(task.picUserId) ?? null) : null}
                        outOfDept={picOutOfDept}
                        users={validPicUsers}
                        onChange={(id) => {
                          const prevId = task.picUserId ?? null;
                          updateTask.mutate({ id: task.id, data: { picUserId: id } });
                          if (id && id !== prevId) {
                            fetch("/api/notifications", {
                              method: "POST",
                              credentials: "include",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                userId: id,
                                taskId: task.id,
                                message: `You have been assigned to: "${task.description || task.title || "a task"}"`,
                              }),
                            });
                          }
                        }}
                      />
                    </div>
                    <div className={`flex items-center justify-center gap-1.5 text-sm font-medium ${priorityConfig.color}`}>
                      <PriorityIcon size={14} />
                      <span>{priorityConfig.label}</span>
                    </div>
                    <div className="flex justify-center">
                      {parentName ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 text-xs font-medium truncate max-w-full">
                          {parentName}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    <div className="flex justify-center">
                      {subName ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs font-medium truncate max-w-full">
                          {subName}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </div>
                    <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={task.previousStatus ?? ""}
                        onValueChange={(val) =>
                          updateTask.mutate({ id: task.id, data: { previousStatus: val || null } })
                        }
                      >
                        <SelectTrigger className="h-7 min-w-0 w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 shadow-none focus:ring-1 focus:ring-brand-400 rounded-full px-2.5 cursor-pointer [&>svg]:opacity-100 [&>svg]:text-slate-500 [&>svg]:flex-shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5">
                          <StatusDotLabel value={task.previousStatus} />
                        </SelectTrigger>
                        <SelectContent>
                          {CUSTOM_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              <StatusDotLabel value={opt.value} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={task.currentStatus ?? ""}
                        onValueChange={(val) =>
                          updateTask.mutate({ id: task.id, data: { currentStatus: val || null } })
                        }
                      >
                        <SelectTrigger className="h-7 min-w-0 w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 shadow-none focus:ring-1 focus:ring-brand-400 rounded-full px-2.5 cursor-pointer [&>svg]:opacity-100 [&>svg]:text-slate-500 [&>svg]:flex-shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5">
                          <StatusDotLabel value={task.currentStatus} />
                        </SelectTrigger>
                        <SelectContent>
                          {CUSTOM_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              <StatusDotLabel value={opt.value} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {/* Due Date */}
                    <div className="relative pr-5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="date"
                        value={task.dueDate ? new Date(task.dueDate).toISOString().split("T")[0] : ""}
                        onChange={(e) =>
                          updateTask.mutate({ id: task.id, data: { dueDate: e.target.value || null } })
                        }
                        className={`h-7 w-full border rounded-md px-2 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400 ${dueDateColors}`}
                      />
                      {task.closureDueDate && task.dueDate && new Date(task.dueDate).getTime() !== new Date(task.closureDueDate).getTime() && (
                        <Tooltip delayDuration={100}>
                          <TooltipTrigger asChild>
                            <span className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex w-4 h-4 rounded-full bg-amber-400 border border-amber-500 cursor-default" />
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-[200px] text-xs p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-black dark:text-slate-100 shadow-md">
                            <p className="font-semibold text-black dark:text-slate-100 mb-1">Changed after Master Closure</p>
                            <p className="text-black dark:text-slate-200">
                              <span className="line-through text-slate-400">{fmtDate(task.closureDueDate)}</span>
                              <span className="mx-1 text-slate-300">→</span>
                              <span className="text-amber-600 font-medium">{fmtDate(task.dueDate)}</span>
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                    {/* Remark */}
                    <div className="flex items-center overflow-hidden" onClick={(e) => e.stopPropagation()}>
                      {task.remarks ? (
                        <span
                          className="text-xs text-slate-600 dark:text-slate-400 truncate leading-snug cursor-default"
                          title={task.remarks}
                        >
                          {task.remarks}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 justify-center">
                      <Button
                        variant="ghost"
                        size="sm"
                        className={`h-7 px-2 text-xs font-medium gap-1 ${task.remarks ? "text-brand-600 hover:text-brand-700 hover:bg-brand-50" : "text-slate-400 hover:text-brand-600 hover:bg-brand-50"}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openRemarks(task.id);
                        }}
                      >
                        <MessageSquare size={12} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        asChild
                        className="h-7 w-7 text-slate-400 hover:text-brand-600 hover:bg-brand-50 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <Link href={`/tasks/${task.id}`}>
                          <Edit size={14} />
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={() => setPendingDeleteTaskId(task.id)}
                        data-testid={`button-delete-${task.id}`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    {batchSelectMode && (
                      <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedTaskIds.has(task.id)}
                          onChange={() => toggleSelectTask(task.id)}
                          className="w-4 h-4 cursor-pointer accent-brand-600"
                        />
                      </div>
                    )}
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
          )}

          {/* Pagination bar */}
          <div className="flex items-center justify-between px-5 py-3 border-t border-slate-100 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                className="border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-sm text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-400"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <span className="ml-2 text-slate-400">
                {filteredTasks.length === 0 ? "0" : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredTasks.length)}`} of {filteredTasks.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={safePage === 1}
                className="px-2 py-1 text-sm rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="First page"
              >
                «
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className="px-2 py-1 text-sm rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Previous page"
              >
                ‹
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                .reduce<(number | "…")[]>((acc, p, idx, arr) => {
                  if (idx > 0 && p - (arr[idx - 1] as number) > 1) acc.push("…");
                  acc.push(p);
                  return acc;
                }, [])
                .map((p, idx) =>
                  p === "…" ? (
                    <span key={`ellipsis-${idx}`} className="px-2 py-1 text-sm text-slate-400">…</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrentPage(p as number)}
                      className={`px-3 py-1 text-sm rounded-md font-medium transition-colors ${
                        safePage === p
                          ? "bg-brand-600 text-white"
                          : "text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                      }`}
                    >
                      {p}
                    </button>
                  )
                )}

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                className="px-2 py-1 text-sm rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Next page"
              >
                ›
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={safePage === totalPages}
                className="px-2 py-1 text-sm rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Last page"
              >
                »
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Remarks Dialog */}
      <Dialog open={remarksOpen} onOpenChange={(open) => { setRemarksOpen(open); if (!open) setNewRemarkText(""); }}>
        <DialogContent className="max-w-lg flex flex-col max-h-[80vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <MessageSquare size={16} className="text-brand-500" />
              Remarks History
            </DialogTitle>
          </DialogHeader>

          {/* History */}
          <div className="flex-1 overflow-y-auto min-h-0 border border-slate-100 dark:border-slate-700/50 rounded-md bg-slate-50 dark:bg-slate-900 px-3 py-2 space-y-3">
            {remarksLoading ? (
              <div className="flex items-center justify-center py-8 text-slate-400">
                <Loader2 size={18} className="animate-spin mr-2" />
                <span className="text-sm">Loading remarks…</span>
              </div>
            ) : remarksHistory.length === 0 ? (
              <p className="text-center text-slate-400 text-sm py-8">No remarks yet. Add the first one below.</p>
            ) : (
              remarksHistory.map((r) => {
                const author = r.userName || r.userEmail || "Unknown";
                const date = new Date(r.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
                return (
                  <div key={r.id} className="bg-white dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 px-3 py-2.5 shadow-sm">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1.5">
                      <Clock size={11} />
                      <span>{date}</span>
                      <span className="mx-1 text-slate-200">·</span>
                      <span className="font-medium text-slate-500 dark:text-slate-400">{author}</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">{r.text}</p>
                  </div>
                );
              })
            )}
          </div>

          {/* Add new remark */}
          <div className="space-y-2 pt-1">
            <Textarea
              className="min-h-[80px] text-sm resize-none focus:ring-brand-400"
              placeholder="Add a new remark…"
              value={newRemarkText}
              onChange={(e) => setNewRemarkText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitRemark();
              }}
            />
            <div className="flex justify-between items-center">
              <span className="text-[11px] text-slate-400">Ctrl+Enter to submit</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setRemarksOpen(false)}>Close</Button>
                <Button
                  size="sm"
                  className="bg-brand-600 hover:bg-brand-700 text-white gap-1"
                  disabled={!newRemarkText.trim() || remarksSubmitting}
                  onClick={submitRemark}
                >
                  {remarksSubmitting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  Add Remark
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Weightage Adjustment Dialog ──────────────────────────────────────── */}
      <Dialog open={wtAdjOpen} onOpenChange={(open) => { if (!open) { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjPage(0); } setWtAdjOpen(open); }}>
        <DialogContent className="sm:max-w-[900px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Weightage Adjustment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            {/* OKR ID selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                OKR ID <span className="text-red-500">*</span>
              </Label>
              <Popover open={wtAdjOkrOpen} onOpenChange={setWtAdjOkrOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="flex h-auto min-h-9 w-full items-start justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-brand-400"
                  >
                    <span className={`whitespace-normal break-words text-left ${wtAdjDso === "__none__" ? "text-slate-400" : ""}`}>
                      {wtAdjDso === "__none__" ? "Select an OKR ID…" : wtAdjDso}
                    </span>
                    <ChevronDown size={14} className="text-slate-400 shrink-0 mt-0.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search OKR ID…" className="h-8 text-sm" />
                    <CommandList>
                      <CommandEmpty className="py-4 text-center text-sm text-slate-400">No OKR ID found.</CommandEmpty>
                      <CommandGroup>
                        <div
                          className="max-h-[260px] overflow-y-scroll"
                          onWheel={(e) => e.stopPropagation()}
                        >
                          {okrRows.map((r) => (
                            <CommandItem
                              key={r.id}
                              value={r.okrId}
                              onSelect={(v) => {
                                const tagged = tasks.filter((t) => taskOkrMap[t.id] === v);
                                const initEdits: Record<string, string> = {};
                                tagged.forEach((t) => { initEdits[t.id] = String(mlWeightageMap[t.id] ?? 0); });
                                setWtAdjDso(v);
                                setWtAdjEdits(initEdits);
                                setWtAdjErrors({});
                                setWtAdjPage(0);
                                setWtAdjOkrOpen(false);
                              }}
                              className="whitespace-normal break-words"
                            >
                              {r.okrId}
                            </CommandItem>
                          ))}
                        </div>
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            {/* Content after selection */}
            {(() => {
              if (wtAdjDso === "__none__") return (
                <p className="text-sm text-slate-400 text-center py-6">Select an OKR ID to view and adjust its weightage.</p>
              );
              const selectedRow = okrRows.find((r) => r.okrId === wtAdjDso);
              if (!selectedRow) return (
                <p className="text-sm text-slate-400 text-center py-6">OKR entry not found.</p>
              );

              const taggedTasks = tasks.filter((t) => taskOkrMap[t.id] === wtAdjDso);
              const okrWeightage = selectedRow.weightage ?? 0;
              const WT_PAGE_SIZE = 15;
              const totalPages = Math.max(1, Math.ceil(taggedTasks.length / WT_PAGE_SIZE));
              const safePage = Math.min(wtAdjPage, totalPages - 1);
              const pageTasks = taggedTasks.slice(safePage * WT_PAGE_SIZE, (safePage + 1) * WT_PAGE_SIZE);

              // Sum of ALL per-task edited values for this OKR (across all pages)
              const totalEdited = taggedTasks.reduce((sum, t) => {
                const v = Number(wtAdjEdits[t.id] ?? 0);
                return sum + (isNaN(v) ? 0 : v);
              }, 0);
              const overLimit = totalEdited > 100;

              return (
                <div className="space-y-3">
                  {/* Context: OKR's own weightage */}
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 rounded-lg px-3 py-2 border border-slate-200 dark:border-slate-700">
                    <span className="font-medium">OKR Weightage:</span>
                    <span className="font-bold text-brand-700">{okrWeightage}%</span>
                    <span className="text-slate-400">— Task allocations below must sum to 100% of this OKR's budget.</span>
                  </div>

                  {/* Budget bar — sum of task % against 100% */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Total task allocation for this OKR</span>
                      <span className={`font-semibold ${overLimit ? "text-red-600" : totalEdited === 100 ? "text-green-600" : totalEdited >= 80 ? "text-amber-600" : "text-slate-700 dark:text-slate-300"}`}>
                        {totalEdited}% / 100%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${overLimit ? "bg-red-500" : totalEdited >= 80 ? "bg-amber-400" : "bg-brand-500"}`}
                        style={{ width: `${Math.min(totalEdited, 100)}%` }}
                      />
                    </div>
                    {overLimit && (
                      <p className="text-[11px] text-red-500 font-semibold">Over limit by {totalEdited - 100}% — adjust values before saving.</p>
                    )}
                  </div>

                  {/* Per-task editable table */}
                  {taggedTasks.length > 0 ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                            <th className="text-left px-3 py-2 font-semibold text-slate-600 dark:text-slate-400">Description</th>
                            <th className="text-left px-3 py-2 font-semibold text-slate-600 dark:text-slate-400">Department</th>
                            <th className="text-left px-3 py-2 font-semibold text-slate-600 dark:text-slate-400">Status</th>
                            <th className="text-center px-3 py-2 font-semibold text-slate-600 dark:text-slate-400 w-28">Weightage (%)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                          {pageTasks.map((t) => {
                            const { parentName } = getDeptDisplay(t.departmentId);
                            const rawVal = wtAdjEdits[t.id] ?? "0";
                            const hasErr = !!wtAdjErrors[t.id];
                            return (
                              <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                                <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{t.description ?? t.title ?? "—"}</td>
                                <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{parentName ?? "—"}</td>
                                <td className="px-3 py-2">
                                  <StatusDotLabel value={t.currentStatus} />
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-col items-center gap-0.5">
                                    <Input
                                      type="number"
                                      min={0}
                                      max={100}
                                      value={rawVal}
                                      onChange={(e) => {
                                        const v = e.target.value;
                                        setWtAdjEdits((prev) => ({ ...prev, [t.id]: v }));
                                        const n = Number(v);
                                        if (v === "" || isNaN(n) || n < 0 || n > 100) {
                                          setWtAdjErrors((prev) => ({ ...prev, [t.id]: "0–100" }));
                                        } else {
                                          setWtAdjErrors((prev) => { const next = { ...prev }; delete next[t.id]; return next; });
                                        }
                                      }}
                                      className={`h-8 w-20 text-center text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 ${hasErr ? "border-red-400" : ""}`}
                                    />
                                    {hasErr && <span className="text-[10px] text-red-500">{wtAdjErrors[t.id]}</span>}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 text-center py-3 border border-slate-100 dark:border-slate-700/50 rounded-lg">No tasks in Master List are tagged with this OKR ID.</p>
                  )}

                  {/* Pagination */}
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        Page {safePage + 1} of {totalPages}
                        <span className="ml-1 text-slate-400">({taggedTasks.length} tasks total)</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={safePage === 0}
                          onClick={() => setWtAdjPage(safePage - 1)}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
                        >
                          ← Prev
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages - 1}
                          onClick={() => setWtAdjPage(safePage + 1)}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Footer total */}
                  <div className="flex justify-end pr-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Task Total: <span className={`font-bold ${overLimit ? "text-red-600" : totalEdited === 100 ? "text-green-600" : "text-slate-800 dark:text-slate-200"}`}>{totalEdited}%</span>
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(false); }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-brand-600 hover:bg-brand-700 text-white"
                disabled={
                  wtAdjDso === "__none__" ||
                  Object.keys(wtAdjErrors).length > 0 ||
                  (() => {
                    const tagged = tasks.filter((t) => taskOkrMap[t.id] === wtAdjDso);
                    const total = tagged.reduce((s, t) => s + Number(wtAdjEdits[t.id] ?? 0), 0);
                    return total > 100;
                  })()
                }
                onClick={() => {
                  if (Object.keys(wtAdjErrors).length > 0) return;
                  const tagged = tasks.filter((t) => taskOkrMap[t.id] === wtAdjDso);
                  const updated = { ...mlWeightageMap };
                  tagged.forEach((t) => {
                    const v = Number(wtAdjEdits[t.id] ?? 0);
                    updated[t.id] = isNaN(v) ? 0 : v;
                  });
                  setMlWeightageMap(updated);
                  saveStrategicData("master_list_weightage_map", updated);
                  setWtAdjOpen(false);
                  setWtAdjDso("__none__");
                  setWtAdjEdits({});
                  setWtAdjErrors({});
                }}
              >
                Save Changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pendingDeleteTaskId !== null}
        onOpenChange={(open) => { if (!open) setPendingDeleteTaskId(null); }}
        title="Delete task?"
        description="This will permanently remove the task from the system. This action cannot be undone."
        isLoading={deleteTask.isPending}
        onConfirm={() => {
          if (pendingDeleteTaskId) {
            deleteTask.mutate({ id: pendingDeleteTaskId }, { onSettled: () => setPendingDeleteTaskId(null) });
          }
        }}
      />
    </div>
  );
}
