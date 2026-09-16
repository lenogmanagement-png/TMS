import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { saveStrategicData, loadAllStrategicData } from "@/lib/strategic-storage";
import { useListTasks, useCreateTask, useListDepartments, useDeleteTask, useUpdateTask, getListTasksQueryKey, getGetTaskStatsQueryKey, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TaskForm, type UserOption } from "@/components/TaskForm";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Plus, ClipboardList, ArrowUpDown, ArrowUp, ArrowDown, Trash2, ChevronDown, ParkingCircle, ListChecks, FileText, Check, Pencil, AlertTriangle } from "lucide-react";
import { HiCalendarDays } from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { useResizableColumns } from "@/hooks/useResizableColumns";

// Known-good MAT data recovered from screenshot backup (2026-07-28).
// Applied on load only when the stored field is blank — never overwrites user-entered data.
const MAT_DATA_PATCH: Record<string, { dueDate?: string; recoveryPlan?: string }> = {
  "ACT-001": { dueDate: "2027-01-04", recoveryPlan: "Cancel - make it next year" },
  "ACT-002": { dueDate: "2026-08-24" },
  "ACT-004": { dueDate: "2026-12-01", recoveryPlan: "Pending" },
  "ACT-005": { dueDate: "2026-08-28", recoveryPlan: "Revert email" },
  "ACT-006": { recoveryPlan: "Done" },
  "ACT-007": { dueDate: "2026-08-31", recoveryPlan: "In Progress" },
  "ACT-008": { recoveryPlan: "On hold and in discussion with another Vendor" },
  "ACT-009": { recoveryPlan: "It is the website - Done" },
  "ACT-010": { recoveryPlan: "Done and remove later" },
  "ACT-011": { recoveryPlan: "Remove this" },
  "ACT-012": { dueDate: "2026-08-04", recoveryPlan: "To be discussed on Digital Day" },
  "ACT-013": { recoveryPlan: "Remove this" },
  "ACT-014": { dueDate: "2026-08-14" },
};

function applyMATDataPatch(entries: MATEntry[]): { patched: MATEntry[]; changed: boolean } {
  let changed = false;
  const patched = entries.map((e) => {
    const p = MAT_DATA_PATCH[e.taskId];
    if (!p) return e;
    const next = { ...e };
    if (p.dueDate && !e.dueDate) { next.dueDate = p.dueDate; changed = true; }
    if (p.recoveryPlan && !e.recoveryPlan) { next.recoveryPlan = p.recoveryPlan; changed = true; }
    return next;
  });
  return { patched, changed };
}

const ATTENDANCE_HEADERS = ["Name", "Department", "Sub-department", "Email", "Status"];
const ATTENDANCE_FIELDS = ["name", "department", "subDepartment", "email", "status"];
const ATTENDANCE_FR = [2, 1.5, 1.5, 2, 1.5];
const PARKING_HEADERS = ["Timestamp", "Description", "Requested By", "Actions"];
const PARKING_FIELDS = ["createdAt", "title", "requestedBy", null];
const PARKING_FR = [1, 8.5, 1.5, 0.7];
const MAT_HEADERS = ["Task ID", "Agenda Ref", "Description", "Owner", "Status", "Due Date", "Recovery Plan", "Minutes Link"];
const MAT_FIELDS = ["taskId", "agendaRef", "description", "owner", "status", "dueDate", "recoveryPlan", "minutesLink"];
const MAT_FR = [0.7, 0.8, 3.0, 1, 0.7, 0.7, 1.5, 0.7];
const MM_HEADERS = ["Date", "Agenda Ref", "Discussion / Key Update", "Decision / Directive", "Owner", "Linked Task ID", "Create Task", "Action"];
const MM_FIELDS = ["date", "agendaRef", "discussion", "decision", "owner", "linkedTaskId", null, null];
const MM_FR = [0.7, 0.9, 2.1, 2.1, 1.2, 0.7, 0.7, 0.7];
const PRIORITY_ORDER: Record<string, number> = { low: 0, medium: 1, high: 2 };

type MeetingMinuteEntry = {
  id: string;
  date: string;
  agendaRef: string;
  discussion: string;
  decision: string;
  owner: string[];
  linkedTaskId: string;
  createTask: boolean;
};
type AgendaRefParam = { id: string; description: string; createdBy: string; createdDate: string };
function loadAgendaRefs(): AgendaRefParam[] {
  try { return JSON.parse(localStorage.getItem("params_mgmt_agenda_ref") ?? "[]"); } catch { return []; }
}
const MM_STORAGE_KEY = "meeting_minutes_entries";
function loadMinutesStorage(): MeetingMinuteEntry[] {
  try {
    const raw: Array<MeetingMinuteEntry & { owner: string | string[] }> =
      JSON.parse(localStorage.getItem(MM_STORAGE_KEY) ?? "[]");
    return raw.map((e) => ({
      ...e,
      owner: Array.isArray(e.owner) ? e.owner : e.owner ? [e.owner] : [],
    }));
  } catch { return []; }
}
function saveMinutesStorage(entries: MeetingMinuteEntry[]) {
  localStorage.setItem(MM_STORAGE_KEY, JSON.stringify(entries));
  saveStrategicData(MM_STORAGE_KEY, entries);
}

const COLOR_KEY_MAP: Record<string, { bg: string; text: string; border: string; hoverBg: string; dot: string }> = {
  green:  { bg: "bg-green-50",   text: "text-green-700",  border: "border-green-200",  hoverBg: "hover:bg-green-100",  dot: "bg-green-500"  },
  cyan:   { bg: "bg-cyan-50",    text: "text-cyan-700",   border: "border-cyan-200",   hoverBg: "hover:bg-cyan-100",   dot: "bg-cyan-500"   },
  blue:   { bg: "bg-blue-50",    text: "text-blue-700",   border: "border-blue-200",   hoverBg: "hover:bg-blue-100",   dot: "bg-blue-500"   },
  teal:   { bg: "bg-brand-50",    text: "text-brand-700",   border: "border-brand-200",   hoverBg: "hover:bg-brand-100",   dot: "bg-brand-500"   },
  purple: { bg: "bg-purple-50",  text: "text-purple-700", border: "border-purple-200", hoverBg: "hover:bg-purple-100", dot: "bg-purple-500" },
  pink:   { bg: "bg-pink-50",    text: "text-pink-700",   border: "border-pink-200",   hoverBg: "hover:bg-pink-100",   dot: "bg-pink-500"   },
  yellow: { bg: "bg-amber-50",   text: "text-amber-700",  border: "border-amber-200",  hoverBg: "hover:bg-amber-100",  dot: "bg-amber-400"  },
  orange: { bg: "bg-orange-50",  text: "text-orange-700", border: "border-orange-200", hoverBg: "hover:bg-orange-100", dot: "bg-orange-500" },
  red:    { bg: "bg-red-50",     text: "text-red-600",    border: "border-red-200 dark:border-red-900/50",    hoverBg: "hover:bg-red-100",    dot: "bg-red-500"    },
  slate:  { bg: "bg-slate-100 dark:bg-slate-800",  text: "text-slate-500 dark:text-slate-400",  border: "border-slate-200 dark:border-slate-700",  hoverBg: "hover:bg-slate-200",  dot: "bg-slate-400"  },
};

function getStatusColors(label: string, colorKey?: string): { bg: string; text: string; border: string; hoverBg: string; dot: string } {
  if (colorKey && COLOR_KEY_MAP[colorKey]) return COLOR_KEY_MAP[colorKey];
  const l = label.toLowerCase();
  if (l.includes("complet") || l.includes("done") || l.includes("closed"))
    return COLOR_KEY_MAP.green;
  if (l.includes("progress") || l.includes("ongoing") || l.includes("active") || l.includes("open"))
    return COLOR_KEY_MAP.cyan;
  if (l.includes("pending") || l.includes("review") || l.includes("hold") || l.includes("wait"))
    return COLOR_KEY_MAP.yellow;
  if (l.includes("delay") || l.includes("overdue") || l.includes("block") || l.includes("cancel"))
    return COLOR_KEY_MAP.red;
  return COLOR_KEY_MAP.slate;
}

const MAT_STORAGE_KEY = "meeting_tracker_mat_entries";
const MAT_STATUS_KEY = "params_mgmt_status";
type MATEntry = {
  id: string;
  taskId: string;
  agendaRef: string;
  description: string;
  owner: string;
  status: string;
  dueDate: string;
  recoveryPlan: string;
  minutesLink: string;
};
type MATStatusParam = { id: string; label: string; color?: string };
function loadMATStorage(): MATEntry[] {
  try { return JSON.parse(localStorage.getItem(MAT_STORAGE_KEY) ?? "[]"); } catch { return []; }
}
function saveMATStorage(entries: MATEntry[]) {
  localStorage.setItem(MAT_STORAGE_KEY, JSON.stringify(entries));
  saveStrategicData(MAT_STORAGE_KEY, entries);
}
function loadMATStatuses(): MATStatusParam[] {
  try { return JSON.parse(localStorage.getItem(MAT_STATUS_KEY) ?? "[]"); } catch { return []; }
}

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
};

type AttendanceStatus = "present" | "late" | "absent" | "";

type UserPermission = {
  canCreate: boolean;
  parentDeptId: string | null;
  subDeptId: string | null;
  secondaryDeptId?: string | null;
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

export default function MeetingTracker() {
  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user ?? null;
  const { data, isLoading } = useListTasks();
  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];
  const departments = allDepartments.filter((d) => !d.parentId);
  const isRestrictedUser = currentUser != null && currentUser.role !== "super_admin" && !!currentUser.parentDeptId;
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const deleteTask = useDeleteTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        toast({ title: "Task deleted", description: "The parking lot item has been removed." });
      },
      onError: () => {
        toast({ title: "Delete failed", description: "Could not delete the task.", variant: "destructive" });
      },
    },
  });

  const updateTask = useUpdateTask({
    mutation: {
      onSuccess: () => { queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }); },
      onError: () => { toast({ title: "Failed to update", variant: "destructive" }); },
    },
  });

  const [minutes, setMinutes] = useState<MeetingMinuteEntry[]>(loadMinutesStorage);
  function commitMinutes(next: MeetingMinuteEntry[]) { setMinutes(next); saveMinutesStorage(next); }
  function updateMinuteEntry(id: string, patch: Partial<MeetingMinuteEntry>) {
    const next = minutes.map((m) => m.id === id ? { ...m, ...patch } : m);
    commitMinutes(next);
  }
  const [deleteLinkWarningEntry, setDeleteLinkWarningEntry] = useState<MeetingMinuteEntry | null>(null);

  function deleteMinuteEntry(id: string, alsoDeleteMAT = false) {
    if (alsoDeleteMAT) {
      const entry = minutes.find((m) => m.id === id);
      if (entry?.linkedTaskId) {
        commitMAT(loadMATStorage().filter((mat) => mat.taskId !== entry.linkedTaskId));
      }
    }
    commitMinutes(minutes.filter((m) => m.id !== id));
    setEditingIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
    setDeleteLinkWarningEntry(null);
  }

  function handleDeleteClick(entry: MeetingMinuteEntry) {
    if (entry.linkedTaskId) {
      setDeleteLinkWarningEntry(entry);
    } else {
      deleteMinuteEntry(entry.id);
    }
  }
  const [editingIds, setEditingIds] = useState<Set<string>>(new Set());
  const [isBulkEditMode, setIsBulkEditMode] = useState(false);
  function enterEdit(id: string) { setEditingIds((prev) => new Set(prev).add(id)); }
  function confirmEdit(id: string) { setEditingIds((prev) => { const next = new Set(prev); next.delete(id); return next; }); }

  const [matEntries, setMatEntries] = useState<MATEntry[]>(loadMATStorage);
  const [matStatuses, setMatStatuses] = useState<MATStatusParam[]>(loadMATStatuses);
  function commitMAT(next: MATEntry[]) { setMatEntries(next); saveMATStorage(next); }
  function updateMATEntry(id: string, patch: Partial<MATEntry>) {
    const next = matEntries.map((e) => e.id === id ? { ...e, ...patch } : e);
    commitMAT(next);
  }
  function refreshMATStatuses() { setMatStatuses(loadMATStatuses()); }

  // Load shared data from server on mount so all users see the same state
  useEffect(() => {
    loadAllStrategicData().then((data) => {
      let loadedMinutes: MeetingMinuteEntry[] = [];
      if (Array.isArray(data[MM_STORAGE_KEY])) {
        const raw = data[MM_STORAGE_KEY] as Array<MeetingMinuteEntry & { owner: string | string[] }>;
        loadedMinutes = raw.map((e) => ({ ...e, owner: Array.isArray(e.owner) ? e.owner : e.owner ? [e.owner] : [] }));
        setMinutes(loadedMinutes);
        localStorage.setItem(MM_STORAGE_KEY, JSON.stringify(loadedMinutes));
      }
      if (Array.isArray(data[MAT_STORAGE_KEY]) && (data[MAT_STORAGE_KEY] as MATEntry[]).length > 0) {
        const raw = data[MAT_STORAGE_KEY] as MATEntry[];
        const { patched: entries, changed } = applyMATDataPatch(raw);
        setMatEntries(entries);
        localStorage.setItem(MAT_STORAGE_KEY, JSON.stringify(entries));
        if (changed) saveStrategicData(MAT_STORAGE_KEY, entries);
      } else {
        // MAT entries missing — reconstruct from any meeting minutes that have a linkedTaskId
        const source = loadedMinutes.length > 0 ? loadedMinutes : (Array.isArray(data[MM_STORAGE_KEY]) ? (data[MM_STORAGE_KEY] as MeetingMinuteEntry[]) : []);
        const linked = source.filter((m) => m.linkedTaskId);
        if (linked.length > 0) {
          // Sort by ACT number so they appear in creation order
          linked.sort((a, b) => {
            const nA = parseInt((a.linkedTaskId ?? "").replace(/^ACT-/, ""), 10) || 0;
            const nB = parseInt((b.linkedTaskId ?? "").replace(/^ACT-/, ""), 10) || 0;
            return nA - nB;
          });
          const base: MATEntry[] = linked.map((m) => ({
            id: crypto.randomUUID(),
            taskId: m.linkedTaskId!,
            agendaRef: m.agendaRef ?? "",
            description: m.decision ?? "",
            owner: Array.isArray(m.owner) ? m.owner.join(", ") : (m.owner ?? ""),
            status: "",
            dueDate: "",
            recoveryPlan: "",
            minutesLink: m.id,
          }));
          const { patched: reconstructed } = applyMATDataPatch(base);
          setMatEntries(reconstructed);
          localStorage.setItem(MAT_STORAGE_KEY, JSON.stringify(reconstructed));
          saveStrategicData(MAT_STORAGE_KEY, reconstructed);
        }
      }
      if (Array.isArray(data[MAT_STATUS_KEY])) {
        const statuses = data[MAT_STATUS_KEY] as MATStatusParam[];
        setMatStatuses(statuses);
        localStorage.setItem(MAT_STATUS_KEY, JSON.stringify(statuses));
      }
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setMatStatuses(loadMATStatuses());
    function onParamsStatusUpdated() { setMatStatuses(loadMATStatuses()); }
    window.addEventListener("params_status_updated", onParamsStatusUpdated);
    return () => window.removeEventListener("params_status_updated", onParamsStatusUpdated);
  }, []);

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("attendance-pl");
  const [highlightedMmId, setHighlightedMmId] = useState<string | null>(null);
  const [matEditMode, setMatEditMode] = useState(false);
  const [matSnapshot, setMatSnapshot] = useState<MATEntry[]>([]);
  const [matSyncWarningOpen, setMatSyncWarningOpen] = useState(false);

  function enterMatEditMode() {
    setMatSnapshot(matEntries.map((e) => ({ ...e })));
    setMatEditMode(true);
  }

  function hasMmLinkedChanges(): boolean {
    return matEntries.some((entry) => {
      const snap = matSnapshot.find((s) => s.id === entry.id);
      if (!snap) return false;
      const isLinked = minutes.some((m) => m.linkedTaskId === entry.taskId);
      if (!isLinked) return false;
      return (
        entry.agendaRef !== snap.agendaRef ||
        entry.description !== snap.description ||
        entry.owner !== snap.owner
      );
    });
  }

  function handleMatDone() {
    setMatEditMode(false);
    setMatSyncWarningOpen(false);
    setMatSnapshot([]);
    const updatedMinutes = minutes.map((m) => {
      const linked = matEntries.find((e) => e.taskId === m.linkedTaskId);
      if (!linked) return m;
      return {
        ...m,
        agendaRef: linked.agendaRef,
        decision: linked.description,
        owner: linked.owner ? linked.owner.split(", ").filter(Boolean) : m.owner,
      };
    });
    commitMinutes(updatedMinutes);
  }

  function handleMatDoneClick() {
    if (hasMmLinkedChanges()) {
      setMatSyncWarningOpen(true);
    } else {
      handleMatDone();
    }
  }

  useEffect(() => {
    if (!highlightedMmId) return;
    const el = document.querySelector(`[data-mm-id="${highlightedMmId}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setHighlightedMmId(null), 2500);
    return () => clearTimeout(timer);
  }, [highlightedMmId]);

  const hasCheckedCreateTask = minutes.some((m) => m.createTask && !m.linkedTaskId);
  const toCreate = minutes.filter((m) => m.createTask && !m.linkedTaskId);

  function executeCreateTask() {
    if (toCreate.length === 0) return;
    const existing = loadMATStorage();
    const maxId = existing.reduce((max, e) => {
      const n = parseInt(e.taskId.replace(/^ACT-/, ""), 10);
      return isNaN(n) ? max : Math.max(max, n);
    }, 0);
    const newEntries: MATEntry[] = toCreate.map((m, i) => ({
      id: crypto.randomUUID(),
      taskId: `ACT-${String(maxId + i + 1).padStart(3, "0")}`,
      agendaRef: m.agendaRef,
      description: m.decision,
      owner: m.owner.join(", "),
      status: "",
      dueDate: "",
      recoveryPlan: "",
      minutesLink: m.id,
    }));
    commitMAT([...existing, ...newEntries]);
    const taskIdMap = new Map(toCreate.map((m, i) => [m.id, newEntries[i].taskId]));
    commitMinutes(minutes.map((m) =>
      taskIdMap.has(m.id) ? { ...m, createTask: false, linkedTaskId: taskIdMap.get(m.id)! } : m
    ));
    setConfirmCreateOpen(false);
    toast({ title: `${newEntries.length} task${newEntries.length !== 1 ? "s" : ""} added to Master Action Tracker` });
  }

  function uncheckAllCreateTask() {
    commitMinutes(minutes.map((m) => ({ ...m, createTask: false })));
    setCancelDialogOpen(false);
  }

  function addBlankMinute() {
    const entry: MeetingMinuteEntry = {
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      agendaRef: "",
      discussion: "",
      decision: "",
      owner: [],
      linkedTaskId: "",
      createTask: false,
    };
    commitMinutes([...loadMinutesStorage(), entry]);
    setEditingIds((prev) => new Set(prev).add(entry.id));
  }
  const [agendaRefs, setAgendaRefs] = useState<AgendaRefParam[]>(loadAgendaRefs);
  // Refresh agenda refs when the Meeting Minutes tab becomes visible
  function refreshAgendaRefs() { setAgendaRefs(loadAgendaRefs()); }

  const [openOwnerDropdownId, setOpenOwnerDropdownId] = useState<string | null>(null);
  const [ownerDropdownPos, setOwnerDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [openMatOwnerDropdownId, setOpenMatOwnerDropdownId] = useState<string | null>(null);
  const [matOwnerDropdownPos, setMatOwnerDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null);
  useEffect(() => {
    if (!openOwnerDropdownId) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-owner-dropdown]") && !target.closest("[data-owner-trigger]")) {
        setOpenOwnerDropdownId(null);
        setOwnerDropdownPos(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [openOwnerDropdownId]);

  useEffect(() => {
    if (!openMatOwnerDropdownId) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-mat-owner-dropdown]") && !target.closest("[data-mat-owner-trigger]")) {
        setOpenMatOwnerDropdownId(null);
        setMatOwnerDropdownPos(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [openMatOwnerDropdownId]);

  const [deletePopoverId, setDeletePopoverId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});
  const [parkedTaskMmIds, setParkedTaskMmIds] = useState<Record<string, string>>({});
  const [selectedDeptId, setSelectedDeptId] = useState<string>("all");
  const [selectedSubDeptId, setSelectedSubDeptId] = useState<string>("all");
  const defaultApplied = useRef(false);
  const cLevelApplied = useRef(false);
  const [attendanceSortField, setAttendanceSortField] = useState<string | null>(null);
  const [attendanceSortDir, setAttendanceSortDir] = useState<"asc" | "desc">("asc");
  const [parkingSortField, setParkingSortField] = useState<string | null>(null);
  const [parkingSortDir, setParkingSortDir] = useState<"asc" | "desc">("asc");
  const [useSecondaryDept, setUseSecondaryDept] = useState(false);

  function handleAttendanceSort(field: string) {
    if (attendanceSortField === field) setAttendanceSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setAttendanceSortField(field); setAttendanceSortDir("asc"); }
  }
  function handleParkingSort(field: string) {
    if (parkingSortField === field) setParkingSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setParkingSortField(field); setParkingSortDir("asc"); }
  }

  const { gridTemplate: attendanceGrid, startResize: startAttendanceResize, containerRef: attendanceRef } = useResizableColumns(ATTENDANCE_FR);
  const { gridTemplate: parkingGrid, startResize: startParkingResize, containerRef: parkingRef } = useResizableColumns(PARKING_FR);
  const { gridTemplate: matGrid, startResize: startMatResize, containerRef: matRef } = useResizableColumns(MAT_FR, { flexibleIndices: [2] });
  const { gridTemplate: mmGrid, startResize: startMmResize, containerRef: mmRef } = useResizableColumns(MM_FR, { flexibleIndices: [2, 3] });

  function toggleTaskChecked(task: { id: string; title: string; userId: string; createdAt: string }) {
    const alreadyChecked = !!checkedTasks[task.id];
    if (!alreadyChecked) {
      const mmId = crypto.randomUUID();
      const newEntry: MeetingMinuteEntry = {
        id: mmId,
        date: task.createdAt ?? new Date().toISOString(),
        agendaRef: "",
        discussion: task.title,
        decision: "",
        owner: [task.userId].filter(Boolean),
        linkedTaskId: "",
        createTask: false,
      };
      commitMinutes([...loadMinutesStorage(), newEntry]);
      setParkedTaskMmIds((prev) => ({ ...prev, [task.id]: mmId }));
    } else {
      const mmId = parkedTaskMmIds[task.id];
      if (mmId) {
        commitMinutes(loadMinutesStorage().filter((m) => m.id !== mmId));
        setParkedTaskMmIds((prev) => { const next = { ...prev }; delete next[task.id]; return next; });
      }
    }
    setCheckedTasks((prev) => ({ ...prev, [task.id]: !prev[task.id] }));
  }

  const { data: userData } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });
  const attendanceUsers = userData?.users ?? [];
  const { data: permData } = useQuery({ queryKey: ["user-permissions"], queryFn: fetchPermissions });
  const userPermissions = permData?.permissions ?? {};
  const currentUserSecondaryDeptId = currentUser ? (userPermissions[currentUser.id]?.secondaryDeptId ?? null) : null;
  const activeScopedDeptId = useSecondaryDept && currentUserSecondaryDeptId ? currentUserSecondaryDeptId : currentUser?.parentDeptId ?? null;
  const isEffectivelyRestricted = currentUser != null && currentUser.role !== "super_admin" && !!activeScopedDeptId;

  useEffect(() => {
    if (defaultApplied.current || !currentUser) return;
    if (currentUser.role === "super_admin" || (currentUser.role === "admin" && !currentUser.parentDeptId)) {
      defaultApplied.current = true;
      return;
    }
    if (currentUser.parentDeptId) setSelectedDeptId(currentUser.parentDeptId);
    if (currentUser.subDeptId) setSelectedSubDeptId(currentUser.subDeptId);
    defaultApplied.current = true;
  }, [currentUser]);

  // Default Attendance filter to C-Level for unrestricted users
  useEffect(() => {
    if (cLevelApplied.current || allDepartments.length === 0 || !currentUser) return;
    const isUnrestricted = currentUser.role === "super_admin" || (currentUser.role === "admin" && !currentUser.parentDeptId);
    if (!isUnrestricted) return;
    const cLevel = allDepartments.find((d) => d.name.toLowerCase() === "c-level" && !d.parentId);
    if (cLevel) {
      setSelectedDeptId(cLevel.id);
      setSelectedSubDeptId("all");
    }
    cLevelApplied.current = true;
  }, [allDepartments, currentUser]);

  const [attendance, setAttendance] = useState<Record<string, AttendanceStatus>>({});

  function setStatus(userId: string, status: AttendanceStatus) {
    setAttendance((prev) => ({ ...prev, [userId]: status }));
  }

  function getDeptName(deptId: string | null | undefined): string {
    if (!deptId) return "—";
    return deptMap.get(deptId)?.name ?? "—";
  }

  const userMap = new Map(
    attendanceUsers.map((u) => [
      u.id,
      [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "—",
    ])
  );

  const usersForForm: UserOption[] = attendanceUsers.map((u) => {
    const perm = userPermissions[u.id];
    return {
      id: u.id,
      firstName: u.firstName ?? null,
      lastName: u.lastName ?? null,
      email: u.email ?? null,
      parentDeptId: perm?.parentDeptId ?? null,
      subDeptId: perm?.subDeptId ?? null,
    };
  });

  function getPicUsers(taskDepartmentId: string | null | undefined) {
    return attendanceUsers.filter((u) => {
      if (!taskDepartmentId) return true;
      const dept = deptMap.get(taskDepartmentId);
      const effectiveParentId = dept?.parentId ?? taskDepartmentId;
      const perm = userPermissions[u.id];
      return (
        (perm != null && !perm.parentDeptId) ||
        perm?.parentDeptId === effectiveParentId ||
        perm?.parentDeptId === taskDepartmentId ||
        perm?.subDeptId === taskDepartmentId
      );
    });
  }

  function statusStyle(status: AttendanceStatus) {
    if (status === "present") return "text-green-700 bg-green-50 border-green-200";
    if (status === "late") return "text-amber-700 bg-amber-50 border-amber-200";
    if (status === "absent") return "text-red-700 bg-red-50 border-red-200 dark:border-red-900/50";
    return "text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700";
  }

  const createTask = useCreateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        setIsCreateOpen(false);
        toast({ title: "Added to Parking Lot" });
      },
      onError: () => {
        toast({ title: "Error adding task", variant: "destructive" });
      },
    },
  });

  const parkedTasks = (data?.tasks || []).filter((t) => t.status === "parking_lot");
  const deptMap = new Map(allDepartments.map((d) => [d.id, d]));
  const subDepartments = selectedDeptId === "all"
    ? []
    : allDepartments.filter((d) => d.parentId === selectedDeptId);
  const allDeptDepartments = departments.filter((d) => d.isAllDepartment);
  const allDeptIds = new Set(allDeptDepartments.map((d) => d.id));
  const ownerDropdownUsers = attendanceUsers.filter((u) => {
    const perm = userPermissions[u.id];
    return !perm?.parentDeptId || allDeptIds.has(perm.parentDeptId);
  });
  const ownerByLabel = new Map(
    ownerDropdownUsers.map((u) => {
      const label = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
      return [label, u];
    })
  );
  // Resolution maps built from ALL users so any stored ID or name (even for
  // users outside the dropdown filter) can still be displayed correctly.
  const ownerById = new Map(attendanceUsers.map((u) => [u.id, u]));
  const ownerByFullName = new Map(
    attendanceUsers.map((u) => {
      const label = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
      return [label, u];
    })
  );
  // Resolves a stored value (UUID or legacy name string) to a user record.
  // Falls back to first-name-only fuzzy match so entries survive a last-name change.
  function resolveOwner(val: string) {
    const byId = ownerById.get(val);
    if (byId) return byId;
    const byLabel = ownerByFullName.get(val) ?? ownerByLabel.get(val);
    if (byLabel) return byLabel;
    // Fuzzy: first-name only — safe when the result is unambiguous
    const firstName = val.split(" ")[0]?.trim().toLowerCase();
    if (firstName) {
      const matches = attendanceUsers.filter(
        (u) => (u.firstName ?? "").toLowerCase() === firstName
      );
      if (matches.length === 1) return matches[0];
    }
    return null;
  }
  function ownerDisplayName(val: string) {
    const u = resolveOwner(val);
    return u ? ([u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || val) : val;
  }

  // One-time migration: convert legacy name-based owner strings → user IDs
  const ownerMigratedRef = useRef(false);
  useEffect(() => {
    if (ownerMigratedRef.current || attendanceUsers.length === 0) return;
    ownerMigratedRef.current = true;
    const nameToId = new Map(
      attendanceUsers.map((u) => {
        const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "";
        return [name, u.id];
      })
    );
    const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    function migrateVal(v: string): string {
      if (isId(v)) return v;
      // Exact current name match
      const exact = nameToId.get(v);
      if (exact) return exact;
      // Fuzzy: first-name only (handles last-name changes), safe if unambiguous
      const firstName = v.split(" ")[0]?.trim().toLowerCase();
      if (firstName) {
        const matches = attendanceUsers.filter(
          (u) => (u.firstName ?? "").toLowerCase() === firstName
        );
        if (matches.length === 1) return matches[0].id;
      }
      return v;
    }

    const matRaw = loadMATStorage();
    let matChanged = false;
    const matMigrated = matRaw.map((e) => {
      if (!e.owner) return e;
      const parts = e.owner.split(", ").filter(Boolean);
      const migrated = parts.map(migrateVal);
      if (migrated.join(", ") !== e.owner) { matChanged = true; return { ...e, owner: migrated.join(", ") }; }
      return e;
    });
    if (matChanged) { setMatEntries(matMigrated); saveMATStorage(matMigrated); }

    const mmRaw = loadMinutesStorage();
    let mmChanged = false;
    const mmMigrated = mmRaw.map((e) => {
      const migrated = e.owner.map(migrateVal);
      if (migrated.join() !== e.owner.join()) { mmChanged = true; return { ...e, owner: migrated }; }
      return e;
    });
    if (mmChanged) commitMinutes(mmMigrated);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendanceUsers.length]);

  const visibleDepartments = isEffectivelyRestricted
    ? allDeptDepartments.filter((d) => d.id === activeScopedDeptId)
    : allDeptDepartments;
  const visibleSubDepartments = isEffectivelyRestricted && !useSecondaryDept && currentUser?.subDeptId
    ? subDepartments.filter((d) => d.id === currentUser!.subDeptId)
    : subDepartments;

  const filteredParkedTasks = parkedTasks
    .filter((task) => task.source === "meeting_tracker")
    .sort((a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());

  const filteredAttendanceUsers = attendanceUsers.filter((user) => {
    const perm = userPermissions[user.id];
    if (selectedDeptId !== "all" && perm?.parentDeptId !== selectedDeptId) return false;
    if (selectedSubDeptId !== "all" && perm?.subDeptId !== selectedSubDeptId) return false;
    return true;
  });

  const sortedAttendanceUsers = attendanceSortField === null ? filteredAttendanceUsers : [...filteredAttendanceUsers].sort((a, b) => {
    const dir = attendanceSortDir === "asc" ? 1 : -1;
    const pa = userPermissions[a.id];
    const pb = userPermissions[b.id];
    let av = "", bv = "";
    if (attendanceSortField === "name") {
      av = [a.firstName, a.lastName].filter(Boolean).join(" ") || a.email || "";
      bv = [b.firstName, b.lastName].filter(Boolean).join(" ") || b.email || "";
    } else if (attendanceSortField === "department") {
      av = pa?.parentDeptId ? (deptMap.get(pa.parentDeptId)?.name ?? "") : "";
      bv = pb?.parentDeptId ? (deptMap.get(pb.parentDeptId)?.name ?? "") : "";
    } else if (attendanceSortField === "subDepartment") {
      av = pa?.subDeptId ? (deptMap.get(pa.subDeptId)?.name ?? "") : "";
      bv = pb?.subDeptId ? (deptMap.get(pb.subDeptId)?.name ?? "") : "";
    } else if (attendanceSortField === "email") { av = a.email ?? ""; bv = b.email ?? ""; }
    return dir * av.localeCompare(bv);
  });

  const sortedParkedTasks = parkingSortField === null ? filteredParkedTasks : [...filteredParkedTasks].sort((a, b) => {
    const dir = parkingSortDir === "asc" ? 1 : -1;
    if (parkingSortField === "createdAt") return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (parkingSortField === "dueDate") return dir * ((a.dueDate ? new Date(a.dueDate).getTime() : Infinity) - (b.dueDate ? new Date(b.dueDate).getTime() : Infinity));
    if (parkingSortField === "priority") return dir * ((PRIORITY_ORDER[a.priority ?? ""] ?? -1) - (PRIORITY_ORDER[b.priority ?? ""] ?? -1));
    let av = "", bv = "";
    if (parkingSortField === "title") { av = a.title; bv = b.title; }
    else if (parkingSortField === "requestedBy") { av = userMap.get(a.userId ?? "") ?? ""; bv = userMap.get(b.userId ?? "") ?? ""; }
    else if (parkingSortField === "department") { av = getDeptDisplay(a.departmentId).parentName ?? ""; bv = getDeptDisplay(b.departmentId).parentName ?? ""; }
    else if (parkingSortField === "subDepartment") { av = getDeptDisplay(a.departmentId).subName ?? ""; bv = getDeptDisplay(b.departmentId).subName ?? ""; }
    return dir * av.localeCompare(bv);
  });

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

  async function handleMeetingClosure() {
    setIsClosing(true);
    try {
      const attendanceEntries = filteredAttendanceUsers.map((user) => {
        const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "—";
        const perm = userPermissions[user.id];
        const deptName = getDeptName(perm?.parentDeptId);
        const subDeptName = getDeptName(perm?.subDeptId);
        return {
          userId: user.id,
          name: fullName,
          department: deptName === "—" ? null : deptName,
          subDepartment: subDeptName === "—" ? null : subDeptName,
          email: user.email ?? null,
          status: attendance[user.id] || "absent",
        };
      });

      const unchecked = filteredParkedTasks.filter((t) => !checkedTasks[t.id]);
      const parkingEntries = unchecked.map((task) => {
        const { parentName, subName } = getDeptDisplay(task.departmentId);
        return {
          taskId: task.id,
          title: task.title,
          description: task.description ?? null,
          requestedBy: userMap.get(task.userId) ?? null,
          priority: task.priority ?? null,
          department: parentName ?? null,
          subDepartment: subName ?? null,
          createdAt: task.createdAt,
        };
      });

      const requests: Promise<Response>[] = [];

      const closureSessionId = crypto.randomUUID();
      if (attendanceEntries.length > 0) {
        requests.push(fetch("/api/attendance", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries: attendanceEntries, source: "meeting_tracker", sessionId: closureSessionId }),
        }));
      }
      if (parkingEntries.length > 0) {
        requests.push(fetch("/api/parking-lot-archive", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries: parkingEntries, source: "meeting_tracker", sessionId: closureSessionId }),
        }));
      }
      const results = await Promise.all(requests);
      if (results.some((r) => !r.ok)) throw new Error("One or more requests failed");

      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });

      toast({ title: "Meeting closed and records saved" });
      setAttendance({});
      setCheckedTasks({});
      setParkedTaskMmIds({});
    } catch {
      toast({ title: "Failed to close meeting", variant: "destructive" });
    } finally {
      setIsClosing(false);
    }
  }

  return (
    <div className="pb-8">
      <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); if (v === "meeting-minutes") refreshAgendaRefs(); if (v === "mat") refreshMATStatuses(); }}>
        <TabsList className="mb-6 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg gap-1">
          <TabsTrigger value="attendance-pl" className="flex items-center gap-1.5 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-700 data-[state=active]:text-brand-700 dark:data-[state=active]:text-brand-400 data-[state=active]:shadow-sm rounded-md px-4 py-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
            <HiCalendarDays size={15} />
            Attendance &amp; PL
          </TabsTrigger>
          <TabsTrigger value="master-action-tracker" className="flex items-center gap-1.5 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-700 data-[state=active]:text-brand-700 dark:data-[state=active]:text-brand-400 data-[state=active]:shadow-sm rounded-md px-4 py-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
            <ListChecks size={15} />
            Master Action Tracker
          </TabsTrigger>
          <TabsTrigger value="meeting-minutes" className="flex items-center gap-1.5 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-700 data-[state=active]:text-brand-700 dark:data-[state=active]:text-brand-400 data-[state=active]:shadow-sm rounded-md px-4 py-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
            <FileText size={15} />
            Meeting Minutes
          </TabsTrigger>
        </TabsList>

        <TabsContent value="attendance-pl" className="space-y-8">

          {/* ── Attendance ── */}
          <div className="space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-3 shrink-0">
            <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
              <ClipboardList size={24} />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Attendance</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                {filteredAttendanceUsers.length} user{filteredAttendanceUsers.length !== 1 ? "s" : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="w-32 justify-between border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-sm bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 px-3">
                  <span>{useSecondaryDept ? "Switch" : "View All"}</span>
                  <ChevronDown size={14} className="opacity-50 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-32">
                <DropdownMenuItem
                  onClick={() => {
                    setUseSecondaryDept(false);
                    if (currentUser?.parentDeptId) setSelectedDeptId(currentUser.parentDeptId);
                    setSelectedSubDeptId("all");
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
                    }
                    setSelectedSubDeptId("all");
                  }}
                >
                  Switch
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Select
              value={selectedDeptId}
              onValueChange={(val) => {
                setSelectedDeptId(val);
                setSelectedSubDeptId("all");
              }}
              disabled={isEffectivelyRestricted}
            >
              <SelectTrigger className="w-[160px] bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-sm">
                <SelectValue placeholder="Department" />
              </SelectTrigger>
              <SelectContent>
                {!isEffectivelyRestricted && <SelectItem value="all">All Departments</SelectItem>}
                {visibleDepartments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={selectedSubDeptId}
              onValueChange={setSelectedSubDeptId}
              disabled={selectedDeptId === "all" || subDepartments.length === 0 || (isEffectivelyRestricted && !useSecondaryDept && !!currentUser?.subDeptId)}
            >
              <SelectTrigger className="w-[160px] bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-sm">
                <SelectValue placeholder="Sub-department" />
              </SelectTrigger>
              <SelectContent>
                {!(isEffectivelyRestricted && !useSecondaryDept && currentUser?.subDeptId) && <SelectItem value="all">All Sub-depts</SelectItem>}
                {visibleSubDepartments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            {(currentUser?.role === "super_admin" || currentUser?.role === "admin") && (
              <Button
                className="bg-brand-600 hover:bg-brand-700 text-white shadow-sm shrink-0 disabled:opacity-60"
                disabled={isClosing}
                onClick={handleMeetingClosure}
              >
                {isClosing ? "Saving…" : "Meeting Closure"}
              </Button>
            )}
          </div>
        </div>

        <div ref={attendanceRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
          <div
            className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
            style={{ gridTemplateColumns: attendanceGrid }}
          >
            {ATTENDANCE_HEADERS.map((label, i) => {
              const field = ATTENDANCE_FIELDS[i];
              const active = attendanceSortField === field && !!field;
              const SortIcon = active ? (attendanceSortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <div key={label} className="relative group flex items-center overflow-hidden">
                  {field ? (
                    <button type="button" onClick={() => handleAttendanceSort(field)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
                      <span className="truncate">{label}</span>
                      <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                    </button>
                  ) : (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                  )}
                  {i < ATTENDANCE_HEADERS.length - 1 && (
                    <div
                      className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-brand-400/15 transition-colors select-none"
                      onMouseDown={startAttendanceResize(i)}
                    >
                      <span className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-full bg-slate-300/70 group-hover/handle:bg-brand-500 transition-colors" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedDeptId === "all" ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Select a department to view attendance.</p>
            </div>
          ) : filteredAttendanceUsers.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-400">
              No users found in this department.
            </div>
          ) : null}

          <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
            {selectedDeptId !== "all" && sortedAttendanceUsers.map((user) => {
              const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";
              const initials =
                (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "") ||
                user.email?.[0]?.toUpperCase() || "?";
              const perm = userPermissions[user.id];
              const deptName = getDeptName(perm?.parentDeptId);
              const subDeptName = getDeptName(perm?.subDeptId);
              const currentStatus = attendance[user.id] ?? "";

              return (
                <li
                  key={user.id}
                  className="grid items-center px-5 py-3 gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  style={{ gridTemplateColumns: attendanceGrid }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {user.profileImageUrl ? (
                      <img src={user.profileImageUrl} alt={fullName} className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-brand-100 dark:bg-[#0F1E17] flex items-center justify-center text-brand-700 dark:text-white text-xs font-bold shrink-0">
                        {initials}
                      </div>
                    )}
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{fullName}</span>
                  </div>
                  <span className="text-sm text-slate-600 dark:text-slate-400 truncate">{deptName}</span>
                  <span className="text-sm text-slate-600 dark:text-slate-400 truncate">{subDeptName}</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400 truncate">{user.email ?? "—"}</span>
                  <select
                    value={currentStatus}
                    onChange={(e) => setStatus(user.id, e.target.value as AttendanceStatus)}
                    className={`text-sm border rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400 w-full font-medium ${statusStyle(currentStatus)}`}
                  >
                    <option value="">— Select —</option>
                    <option value="present">Present</option>
                    <option value="late">Late</option>
                    <option value="absent">Absent</option>
                  </select>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* ── Parking Lot ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-violet-100 rounded-xl text-violet-600">
            <ParkingCircle size={24} />
          </div>
          <div>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Parking Lot</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
              Ideas and tasks set aside for later — {filteredParkedTasks.length} item{filteredParkedTasks.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger asChild>
              <Button
                className="bg-violet-600 hover:bg-violet-700 text-white shadow-sm"
                data-testid="button-create-parked-task-mt"
              >
                <Plus size={18} className="mr-2" />
                Add to Parking Lot
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px] border-slate-200 dark:border-slate-700">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Add to Parking Lot</DialogTitle>
              </DialogHeader>
              <TaskForm
                defaultValues={{
                  status: "parking_lot",
                  departmentId: selectedDeptId !== "all" ? selectedDeptId : (currentUser?.parentDeptId ?? null),
                }}
                onSubmit={(data) => {
                  const title = data.description?.trim().slice(0, 100) || "Parking Lot Item";
                  createTask.mutate({ data: { ...data, title, source: "meeting_tracker" } });
                }}
                isLoading={createTask.isPending}
                departments={
                  isRestrictedUser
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
                lockedParentId={isRestrictedUser && !currentUserSecondaryDeptId ? currentUser!.parentDeptId : null}
                hideNoDepartment
                hideTitle
                hideDepartment
                hidePic
                hidePriority
                hideDueDate
              />
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-14 bg-slate-200 dark:bg-slate-700 animate-pulse rounded-lg border border-slate-100 dark:border-slate-700/50" />
          ))}
        </div>
      ) : filteredParkedTasks.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-center py-28 bg-white dark:bg-slate-800 rounded-2xl border border-violet-100 border-dashed"
        >
          <div className="w-16 h-16 bg-violet-50 rounded-full flex items-center justify-center mx-auto mb-4 text-violet-400">
            <ParkingCircle size={28} />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">Nothing parked yet</h3>
          <p className="text-slate-500 dark:text-slate-400 font-medium text-sm max-w-xs mx-auto">
            Add ideas and tasks you want to revisit later without cluttering your active work.
          </p>
          <Button
            className="mt-6 bg-violet-600 hover:bg-violet-700 text-white"
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus size={16} className="mr-2" />
            Add first item
          </Button>
        </motion.div>
      ) : (
        <>
          <div ref={parkingRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
            <div
              className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
              style={{ gridTemplateColumns: parkingGrid }}
            >
              {PARKING_HEADERS.map((label, i) => {
                const field = PARKING_FIELDS[i];
                const active = parkingSortField === field && field !== null;
                const SortIcon = active ? (parkingSortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <div key={label} className="relative group flex items-center overflow-hidden">
                    {field ? (
                      <button type="button" onClick={() => handleParkingSort(field)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
                        <span className="truncate">{label}</span>
                        <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                    )}
                    {i < PARKING_HEADERS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-violet-400/15 transition-colors select-none"
                        onMouseDown={startParkingResize(i)}
                      >
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-full bg-slate-300/70 group-hover/handle:bg-violet-500 transition-colors" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
              <AnimatePresence>
                {sortedParkedTasks.map((task, i) => {

                  return (
                    <motion.li
                      key={task.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -16 }}
                      transition={{ delay: i * 0.04 }}
                      className="group grid items-center px-5 py-3.5 hover:bg-violet-50/40 transition-colors gap-4"
                      style={{ gridTemplateColumns: parkingGrid }}
                      data-testid={`parked-task-mt-${task.id}`}
                    >
                      <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                      </span>

                      <span className="text-sm text-slate-900 dark:text-slate-100 truncate text-left">
                        {task.description || <span className="text-slate-200">—</span>}
                      </span>

                      <span className="text-sm text-slate-600 dark:text-slate-400 truncate font-medium">
                        {userMap.get(task.userId) ?? "—"}
                      </span>

                      <div className="flex items-center justify-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={!!checkedTasks[task.id]}
                          onChange={() => toggleTaskChecked(task)}
                          className="h-4 w-4 rounded border-slate-300 text-violet-600 accent-violet-600 cursor-pointer"
                          onClick={(e) => e.stopPropagation()}
                        />
                        {(currentUser?.role === "super_admin" || currentUser?.role === "admin") && (
                          <Popover
                            open={deletePopoverId === task.id}
                            onOpenChange={(open) => setDeletePopoverId(open ? task.id : null)}
                          >
                            <PopoverTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Trash2 size={13} />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              side="left"
                              align="center"
                              className="w-64 p-4 shadow-lg"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <p className="text-sm text-slate-700 dark:text-slate-300 mb-4">Do you want to delete the Parking Lot task?</p>
                              <div className="flex justify-end gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs"
                                  onClick={(e) => { e.stopPropagation(); setDeletePopoverId(null); }}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 text-xs bg-red-600 hover:bg-red-700 text-white"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteTask.mutate({ id: task.id });
                                    setDeletePopoverId(null);
                                  }}
                                >
                                  Delete
                                </Button>
                              </div>
                            </PopoverContent>
                          </Popover>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </div>
        </>
      )}

        </TabsContent>

        <TabsContent value="master-action-tracker">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
                <ListChecks size={24} />
              </div>
              <div>
                <h2 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Master Action Tracker</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">All action items across meetings</p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => matEditMode ? handleMatDoneClick() : enterMatEditMode()}
                className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  matEditMode
                    ? "bg-brand-600 text-white hover:bg-brand-700"
                    : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:border-slate-300"
                }`}
              >
                {matEditMode ? <><Check size={14} /> Done</> : <><Pencil size={14} /> Edit</>}
              </button>
            </div>

            <div ref={matRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
              {/* Header */}
              <div
                className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
                style={{ gridTemplateColumns: matGrid }}
              >
                {MAT_HEADERS.map((label, i) => (
                  <div key={label} className="relative group flex items-center overflow-hidden">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                    {i < MAT_HEADERS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-brand-400/15 transition-colors select-none"
                        onMouseDown={startMatResize(i)}
                      >
                        <div className="absolute right-0.5 top-1/2 -translate-y-1/2 h-4 w-px bg-slate-200 dark:bg-slate-700 group-hover/handle:bg-brand-400 transition-colors" />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {matEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
                  <ListChecks size={32} className="opacity-30" />
                  <p className="text-sm font-medium">No action items yet</p>
                  <p className="text-xs">Check "Create Task" on Meeting Minutes rows to add items here</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {matEntries.map((entry) => (
                    <li
                      key={entry.id}
                      className="grid items-center px-5 py-3 gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      style={{ gridTemplateColumns: matGrid }}
                    >
                      {/* Task ID — always read-only */}
                      <span className="text-xs font-mono font-semibold text-brand-700 bg-brand-50 px-2 py-0.5 rounded-md w-fit">{entry.taskId}</span>

                      {/* Agenda Ref */}
                      {matEditMode ? (
                        <select
                          value={entry.agendaRef}
                          onChange={(e) => updateMATEntry(entry.id, { agendaRef: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="h-7 w-full border border-slate-200 dark:border-slate-700 rounded-md px-2 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-400"
                        >
                          <option value="">— Select —</option>
                          {agendaRefs.map((ref) => (
                            <option key={ref.id} value={ref.description}>{ref.description}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-sm text-slate-600 dark:text-slate-400 truncate">{entry.agendaRef || "—"}</span>
                      )}

                      {/* Description */}
                      {matEditMode ? (
                        <input
                          type="text"
                          value={entry.description}
                          placeholder="Description"
                          onChange={(e) => updateMATEntry(entry.id, { description: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="h-7 w-full border border-slate-200 dark:border-slate-700 rounded-md px-2 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 placeholder:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-400"
                        />
                      ) : (
                        <span className="text-sm text-slate-800 dark:text-slate-200 truncate">{entry.description || "—"}</span>
                      )}

                      {/* Owner */}
                      {matEditMode ? (
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            data-mat-owner-trigger
                            type="button"
                            onClick={(e) => {
                              if (openMatOwnerDropdownId === entry.id) {
                                setOpenMatOwnerDropdownId(null);
                                setMatOwnerDropdownPos(null);
                              } else {
                                const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                                setMatOwnerDropdownPos({ top: rect.bottom + window.scrollY + 4, left: rect.left + window.scrollX, width: Math.max(rect.width, 200) });
                                setOpenMatOwnerDropdownId(entry.id);
                              }
                            }}
                            className="w-full flex items-center gap-1 h-7 border border-slate-200 dark:border-slate-700 rounded-md px-2 bg-white dark:bg-slate-800 text-left focus:outline-none focus:ring-1 focus:ring-brand-400"
                          >
                            {(() => {
                              const vals = entry.owner ? entry.owner.split(", ").filter(Boolean) : [];
                              if (vals.length === 0) return <span className="text-xs text-slate-400">— Select owners —</span>;
                              return (
                                <div className="flex items-center gap-1">
                                  {vals.slice(0, 3).map((val) => {
                                    const u = resolveOwner(val);
                                    const dn = ownerDisplayName(val);
                                    const ini = u
                                      ? ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?"
                                      : dn.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
                                    return u?.profileImageUrl
                                      ? <img key={val} src={u.profileImageUrl} alt={dn} title={dn} className="w-5 h-5 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                                      : <div key={val} title={dn} className="w-5 h-5 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-[9px] font-bold shrink-0">{ini}</div>;
                                  })}
                                  {vals.length > 3 && <span className="text-[10px] text-slate-500 dark:text-slate-400">+{vals.length - 3}</span>}
                                </div>
                              );
                            })()}
                          </button>
                        </div>
                      ) : (
                        (() => {
                          const vals = entry.owner ? entry.owner.split(", ").filter(Boolean) : [];
                          if (vals.length === 0) return <span className="text-sm text-slate-400">—</span>;
                          const visible = vals.slice(0, 3);
                          const overflow = vals.length - visible.length;
                          return (
                            <div className="flex items-center" title={vals.map(ownerDisplayName).join(", ")}>
                              {visible.map((val, idx) => {
                                const u = resolveOwner(val);
                                const dn = ownerDisplayName(val);
                                const ini = u
                                  ? ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?"
                                  : dn.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
                                return u?.profileImageUrl ? (
                                  <img key={val} src={u.profileImageUrl} alt={dn} className="w-7 h-7 rounded-full border-2 border-white object-cover transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg" style={{ marginLeft: idx === 0 ? 0 : -8 }} />
                                ) : (
                                  <div key={val} className="w-7 h-7 rounded-full bg-brand-100 border-2 border-white flex items-center justify-center text-brand-700 text-xs font-bold shrink-0 transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg" style={{ marginLeft: idx === 0 ? 0 : -8 }}>{ini}</div>
                                );
                              })}
                              {overflow > 0 && (
                                <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 border-2 border-white flex items-center justify-center text-slate-600 dark:text-slate-400 text-xs font-bold shrink-0" style={{ marginLeft: -8 }}>+{overflow}</div>
                              )}
                            </div>
                          );
                        })()
                      )}

                      {/* Status */}
                      {(() => {
                        const sc = getStatusColors(entry.status || "");
                        const StatusBadge = ({ label, colors }: { label: string; colors: typeof sc }) => (
                          <span className="inline-flex items-center gap-2">
                            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 shadow-sm ${colors.dot}`} />
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
                          </span>
                        );
                        const staticPill = entry.status
                          ? <StatusBadge label={entry.status} colors={sc} />
                          : <span className="text-slate-300 text-xs">—</span>;
                        if (!matEditMode) return staticPill;
                        const fallbackStatuses: MATStatusParam[] = [
                          { id: "open", label: "Open" },
                          { id: "in-progress", label: "In Progress" },
                          { id: "on-hold", label: "On Hold" },
                          { id: "completed", label: "Completed" },
                          { id: "cancelled", label: "Cancelled" },
                        ];
                        const statusOptions = matStatuses.length > 0 ? matStatuses : fallbackStatuses;
                        return (
                          <div onClick={(e) => e.stopPropagation()}>
                            <Select value={entry.status || ""} onValueChange={(val) => updateMATEntry(entry.id, { status: val })}>
                              <SelectTrigger className="h-8 min-w-0 w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-none focus:ring-1 focus:ring-brand-400 rounded-md px-2.5">
                                {entry.status ? (
                                  (() => {
                                    const matchedParam = statusOptions.find((s) => s.label === entry.status);
                                    const sc2 = getStatusColors(entry.status, matchedParam?.color);
                                    return <StatusBadge label={entry.status} colors={sc2} />;
                                  })()
                                ) : (
                                  <span className="text-slate-400 text-sm">Select status…</span>
                                )}
                              </SelectTrigger>
                              <SelectContent>
                                {statusOptions.map((s) => {
                                  const sc2 = getStatusColors(s.label, s.color);
                                  return (
                                    <SelectItem key={s.id} value={s.label}>
                                      <StatusBadge label={s.label} colors={sc2} />
                                    </SelectItem>
                                  );
                                })}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })()}

                      {/* Due Date */}
                      {matEditMode ? (
                        <input
                          type="date"
                          value={entry.dueDate}
                          onChange={(e) => updateMATEntry(entry.id, { dueDate: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="h-7 w-full border border-slate-200 dark:border-slate-700 rounded-md px-2 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-400"
                        />
                      ) : (
                        <span className="text-sm text-slate-600 dark:text-slate-400">
                          {entry.dueDate ? new Date(entry.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                        </span>
                      )}

                      {/* Recovery Plan */}
                      {matEditMode ? (
                        <textarea
                          value={entry.recoveryPlan}
                          placeholder="—"
                          rows={2}
                          onChange={(e) => updateMATEntry(entry.id, { recoveryPlan: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 placeholder:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-400 resize-none"
                        />
                      ) : (
                        <span className="text-sm text-slate-600 dark:text-slate-400 whitespace-normal break-words">{entry.recoveryPlan || "—"}</span>
                      )}
                      {(() => {
                        const linkedMm = minutes.find((m) => m.linkedTaskId === entry.taskId);
                        return (
                          <div className="flex items-center justify-center">
                            {linkedMm ? (
                              <button
                                type="button"
                                title={`View Meeting Minute linked to ${entry.taskId}`}
                                onClick={() => {
                                  setActiveTab("meeting-minutes");
                                  refreshAgendaRefs();
                                  setHighlightedMmId(linkedMm.id);
                                }}
                                className="p-1.5 rounded-md text-brand-600 hover:text-brand-700 hover:bg-brand-50 transition-colors"
                              >
                                <FileText size={15} />
                              </button>
                            ) : (
                              <span className="text-slate-300 text-xs">—</span>
                            )}
                          </div>
                        );
                      })()}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="meeting-minutes">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
                <FileText size={24} />
              </div>
              <div>
                <h2 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Meeting Minutes</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Record of discussions, decisions, and linked tasks</p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addBlankMinute}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors shadow-sm"
                  >
                    <Plus size={14} />
                    Add
                  </button>
                  {/* Create Task / Cancel — visible when any checkbox is ticked */}
                  {hasCheckedCreateTask && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const missing = toCreate.filter(
                            (m) => !m.agendaRef.trim() || !m.decision.trim() || m.owner.length === 0
                          );
                          if (missing.length > 0) {
                            const fields = (m: typeof toCreate[0]) => {
                              const f: string[] = [];
                              if (!m.agendaRef.trim()) f.push("Agenda Ref");
                              if (!m.decision.trim()) f.push("Decision / Directive");
                              if (m.owner.length === 0) f.push("Owner");
                              return f.join(", ");
                            };
                            toast({
                              title: `${missing.length} row${missing.length !== 1 ? "s" : ""} incomplete`,
                              description: missing.map((m, i) => `Row ${i + 1}: missing ${fields(m)}`).join(" • "),
                              variant: "destructive",
                            });
                            return;
                          }
                          setConfirmCreateOpen(true);
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors shadow-sm"
                      >
                        <Plus size={14} />
                        Create Task
                      </button>
                      <button
                        type="button"
                        onClick={() => setCancelDialogOpen(true)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 hover:border-red-300 hover:text-red-600 hover:bg-red-50 transition-colors shadow-sm"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                  {/* Edit / Done */}
                  {isBulkEditMode ? (
                    <button
                      type="button"
                      onClick={() => { setEditingIds(new Set()); setIsBulkEditMode(false); }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors shadow-sm"
                    >
                      <Check size={14} />
                      Done
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setEditingIds(new Set(minutes.map((m) => m.id))); setIsBulkEditMode(true); }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 hover:border-brand-400 hover:text-brand-700 hover:bg-brand-50 transition-colors shadow-sm"
                    >
                      <Pencil size={14} />
                      Edit
                    </button>
                  )}
                </div>
            </div>

            <div ref={mmRef} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
              {/* Header */}
              <div
                className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
                style={{ gridTemplateColumns: mmGrid }}
              >
                {MM_HEADERS.map((label, i) => (
                  <div key={label} className="relative group flex items-center overflow-hidden">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide truncate">{label}</span>
                    {i < MM_HEADERS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/handle hover:bg-brand-400/15 transition-colors select-none"
                        onMouseDown={startMmResize(i)}
                      >
                        <div className="absolute right-0.5 top-1/2 -translate-y-1/2 h-4 w-px bg-slate-200 dark:bg-slate-700 group-hover/handle:bg-brand-400 transition-colors" />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {minutes.length === 0 ? (
                <div
                  className="grid items-center px-5 py-3 gap-4"
                  style={{ gridTemplateColumns: mmGrid }}
                >
                  <div>
                    <button
                      type="button"
                      onClick={addBlankMinute}
                      className="flex items-center justify-center w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-brand-100 text-slate-400 hover:text-brand-600 transition-colors"
                      title="Add row"
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                  {MM_HEADERS.slice(1).map((h) => (
                    <span key={h} className="text-sm text-slate-200">—</span>
                  ))}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {minutes.map((entry) => {
                    const dateStr = entry.date
                      ? new Date(entry.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                      : "—";
                    const isEditing = editingIds.has(entry.id);
                    return (
                      <li
                        key={entry.id}
                        data-mm-id={entry.id}
                        className={`grid items-center px-5 py-3 gap-4 transition-all ${
                          highlightedMmId === entry.id
                            ? "bg-brand-50 ring-2 ring-inset ring-brand-400"
                            : isEditing
                            ? "bg-brand-50/40"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        }`}
                        style={{ gridTemplateColumns: mmGrid }}
                      >
                        {/* Date — always read-only */}
                        <span className="text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">{dateStr}</span>

                        {/* Agenda Ref */}
                        {isEditing ? (
                          <div onClick={(e) => e.stopPropagation()}>
                            <select
                              value={entry.agendaRef}
                              onChange={(e) => updateMinuteEntry(entry.id, { agendaRef: e.target.value })}
                              className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
                            >
                              <option value="">— Select —</option>
                              {agendaRefs.map((ref) => (
                                <option key={ref.id} value={ref.description}>{ref.description}</option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <span className="text-sm text-slate-700 dark:text-slate-300 truncate">{entry.agendaRef || "—"}</span>
                        )}

                        {/* Discussion / Key Update */}
                        {isEditing ? (
                          <div onClick={(e) => e.stopPropagation()}>
                            <textarea
                              rows={2}
                              value={entry.discussion}
                              onChange={(e) => updateMinuteEntry(entry.id, { discussion: e.target.value })}
                              placeholder="Discussion / Key Update…"
                              className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 resize-none focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
                            />
                          </div>
                        ) : (
                          <span className="text-sm text-slate-800 dark:text-slate-200 line-clamp-2">{entry.discussion || "—"}</span>
                        )}

                        {/* Decision / Directive */}
                        {isEditing ? (
                          <div onClick={(e) => e.stopPropagation()}>
                            <textarea
                              rows={2}
                              value={entry.decision}
                              onChange={(e) => updateMinuteEntry(entry.id, { decision: e.target.value })}
                              placeholder="Decision / Directive…"
                              className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
                            />
                          </div>
                        ) : (
                          <span className="text-sm text-slate-500 dark:text-slate-400 line-clamp-2">{entry.decision || "—"}</span>
                        )}

                        {/* Owner */}
                        {isEditing ? (
                          <div className="relative" onClick={(e) => e.stopPropagation()}>
                            {/* trigger button */}
                            <button
                              data-owner-trigger
                              type="button"
                              onClick={(e) => {
                                if (openOwnerDropdownId === entry.id) {
                                  setOpenOwnerDropdownId(null);
                                  setOwnerDropdownPos(null);
                                } else {
                                  const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                                  setOwnerDropdownPos({ top: rect.bottom + window.scrollY + 4, left: rect.left + window.scrollX, width: Math.max(rect.width, 224) });
                                  setOpenOwnerDropdownId(entry.id);
                                }
                              }}
                              className="w-full flex items-center gap-1.5 text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-800 text-left focus:outline-none focus:ring-2 focus:ring-brand-400 min-h-[34px]"
                            >
                              {entry.owner.length === 0 ? (
                                <span className="text-slate-400">— Select owners —</span>
                              ) : (
                                <div className="flex items-center gap-1 flex-wrap">
                                  {entry.owner.map((val) => {
                                    const u = resolveOwner(val);
                                    const dn = ownerDisplayName(val);
                                    const ini = u
                                      ? ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?"
                                      : dn.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
                                    return u?.profileImageUrl ? (
                                      <img key={val} src={u.profileImageUrl} alt={dn} title={dn} className="w-5 h-5 rounded-full border border-slate-200 dark:border-slate-700 object-cover" />
                                    ) : (
                                      <div key={val} title={dn} className="w-5 h-5 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-[9px] font-bold shrink-0">{ini}</div>
                                    );
                                  })}
                                </div>
                              )}
                            </button>
                          </div>
                        ) : (
                          (() => {
                            if (entry.owner.length === 0) return <span className="text-sm text-slate-400">—</span>;
                            const visible = entry.owner.slice(0, 3);
                            const overflow = entry.owner.length - visible.length;
                            return (
                              <div className="flex items-center" title={entry.owner.map(ownerDisplayName).join(", ")}>
                                {visible.map((val, idx) => {
                                  const u = resolveOwner(val);
                                  const dn = ownerDisplayName(val);
                                  const ini = u
                                    ? ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?"
                                    : dn.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
                                  return u?.profileImageUrl ? (
                                    <img key={val} src={u.profileImageUrl} alt={dn} className="w-7 h-7 rounded-full border-2 border-white object-cover transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg" style={{ marginLeft: idx === 0 ? 0 : -8 }} />
                                  ) : (
                                    <div key={val} className="w-7 h-7 rounded-full bg-brand-100 border-2 border-white flex items-center justify-center text-brand-700 text-xs font-bold shrink-0 transition-transform duration-150 hover:scale-150 hover:z-10 hover:shadow-lg" style={{ marginLeft: idx === 0 ? 0 : -8 }}>{ini}</div>
                                  );
                                })}
                                {overflow > 0 && (
                                  <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 border-2 border-white flex items-center justify-center text-slate-600 dark:text-slate-400 text-xs font-bold shrink-0" style={{ marginLeft: -8 }}>+{overflow}</div>
                                )}
                              </div>
                            );
                          })()
                        )}

                        {/* Linked Task ID — always read-only */}
                        <span className="text-xs text-slate-400 font-mono truncate">{entry.linkedTaskId || "—"}</span>

                        {/* Create Task — disabled once a linked task exists */}
                        <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                          {entry.linkedTaskId ? (
                            <span title="Task already created" className="inline-flex items-center gap-1 text-[10px] font-semibold text-brand-700 bg-brand-50 border border-brand-200 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                              Linked
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={!!entry.createTask}
                              onChange={(e) => updateMinuteEntry(entry.id, { createTask: e.target.checked })}
                              className="w-4 h-4 accent-brand-600 cursor-pointer rounded"
                            />
                          )}
                        </div>

                        {/* Action — tick (confirm) in edit mode, pencil (edit) in view mode + trash always */}
                        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                          {isEditing ? (
                            isBulkEditMode ? (
                              <button
                                type="button"
                                disabled
                                title="Use the Done button above to confirm all changes"
                                className="p-1.5 rounded-md text-slate-300 cursor-not-allowed"
                              >
                                <Check size={14} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => confirmEdit(entry.id)}
                                className="p-1.5 rounded-md text-brand-600 hover:text-brand-700 hover:bg-brand-100 transition-colors"
                                title="Confirm"
                              >
                                <Check size={14} />
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => enterEdit(entry.id)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                              title="Edit"
                            >
                              <Pencil size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(entry)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>

                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Delete with linked task warning dialog */}
          <Dialog open={!!deleteLinkWarningEntry} onOpenChange={(open) => { if (!open) setDeleteLinkWarningEntry(null); }}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-red-600">
                  <Trash2 size={18} className="shrink-0" />
                  Delete meeting minute?
                </DialogTitle>
              </DialogHeader>
              <div className="mt-2 space-y-3">
                <div className="flex items-start gap-3 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200">
                  <AlertTriangle className="text-amber-500 mt-0.5 shrink-0" size={16} />
                  <p className="text-sm text-amber-800">
                    This row has a linked task{" "}
                    <span className="font-mono font-semibold text-amber-900">{deleteLinkWarningEntry?.linkedTaskId}</span>{" "}
                    in the <strong>Master Action Tracker</strong>. Deleting this minute will also permanently remove that task from the tracker.
                  </p>
                </div>
                {deleteLinkWarningEntry?.decision && (
                  <p className="text-sm text-slate-600 dark:text-slate-400 px-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Entry:</span> {deleteLinkWarningEntry.decision}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 mt-5">
                <button
                  type="button"
                  onClick={() => setDeleteLinkWarningEntry(null)}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => deleteLinkWarningEntry && deleteMinuteEntry(deleteLinkWarningEntry.id, true)}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  Delete minute & linked task
                </button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Confirm Create Task dialog */}
          <Dialog open={confirmCreateOpen} onOpenChange={setConfirmCreateOpen}>
            <DialogContent className="max-w-3xl w-full">
              <DialogHeader>
                <DialogTitle className="text-xl">Confirm task creation</DialogTitle>
              </DialogHeader>
              <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
                The following {toCreate.length} item{toCreate.length !== 1 ? "s" : ""} will be added to the Master Action Tracker:
              </p>
              <ul className="mt-4 space-y-3 max-h-[50vh] overflow-y-auto pr-1">
                {(() => {
                  const existingMAT = loadMATStorage();
                  const previewMaxId = existingMAT.reduce((max, e) => {
                    const n = parseInt(e.taskId.replace(/^ACT-/, ""), 10);
                    return isNaN(n) ? max : Math.max(max, n);
                  }, 0);
                  return toCreate.map((m, i) => {
                  const previewId = `ACT-${String(previewMaxId + i + 1).padStart(3, "0")}`;
                  return (
                    <li key={m.id} className="flex items-start gap-4 px-5 py-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="text-sm font-mono font-bold text-brand-700 bg-brand-100 px-3 py-1 rounded-lg mt-0.5 shrink-0">{previewId}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-slate-800 dark:text-slate-200">{m.decision || "—"}</p>
                        <div className="flex items-center gap-4 mt-1.5">
                          {m.owner.length > 0 && (
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-600 dark:text-slate-400 text-sm">Owner:</span>
                              <div className="flex items-center">
                                {m.owner.slice(0, 3).map((val, idx) => {
                                  const u = resolveOwner(val);
                                  const dn = ownerDisplayName(val);
                                  const ini = u
                                    ? ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?"
                                    : dn.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
                                  return u?.profileImageUrl ? (
                                    <img key={val} src={u.profileImageUrl} alt={dn} title={dn} className="w-5 h-5 rounded-full border-2 border-white object-cover" style={{ marginLeft: idx === 0 ? 0 : -6 }} />
                                  ) : (
                                    <div key={val} title={dn} className="w-5 h-5 rounded-full bg-brand-100 border-2 border-white flex items-center justify-center text-brand-700 text-[9px] font-bold shrink-0" style={{ marginLeft: idx === 0 ? 0 : -6 }}>{ini}</div>
                                  );
                                })}
                                {m.owner.length > 3 && (
                                  <div className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 border-2 border-white flex items-center justify-center text-slate-600 dark:text-slate-400 text-[9px] font-bold" style={{ marginLeft: -6 }}>+{m.owner.length - 3}</div>
                                )}
                              </div>
                              <span className="text-sm text-slate-500 dark:text-slate-400">{m.owner.slice(0, 2).map(ownerDisplayName).join(", ")}{m.owner.length > 2 ? ` +${m.owner.length - 2}` : ""}</span>
                            </div>
                          )}
                          {m.agendaRef && <p className="text-sm text-slate-500 dark:text-slate-400"><span className="font-medium text-slate-600 dark:text-slate-400">Agenda:</span> {m.agendaRef}</p>}
                          {m.discussion && <p className="text-sm text-slate-500 dark:text-slate-400"><span className="font-medium text-slate-600 dark:text-slate-400">Discussion:</span> {m.discussion}</p>}
                        </div>
                      </div>
                    </li>
                  );
                  });
                })()}
              </ul>
              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setConfirmCreateOpen(false)}
                  className="px-5 py-2.5 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={executeCreateTask}
                  className="px-5 py-2.5 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors shadow-sm"
                >
                  Confirm — Create {toCreate.length} Task{toCreate.length !== 1 ? "s" : ""}
                </button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Cancel dialog */}
          <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Cancel task creation</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                What would you like to do with the checked "Create Task" rows?
              </p>
              <div className="flex flex-col gap-3 mt-4">
                <button
                  type="button"
                  onClick={uncheckAllCreateTask}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/50 text-red-700 bg-red-50 hover:bg-red-100 hover:border-red-300 transition-colors text-sm font-medium"
                >
                  <Check size={16} className="shrink-0" />
                  <div className="text-left">
                    <p className="font-semibold">Uncheck all</p>
                    <p className="text-xs text-red-500 font-normal mt-0.5">Remove all ticks from the Create Task column</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCancelDialogOpen(false)}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:border-slate-300 transition-colors text-sm font-medium"
                >
                  <Pencil size={16} className="shrink-0" />
                  <div className="text-left">
                    <p className="font-semibold">Leave as is</p>
                    <p className="text-xs text-slate-400 font-normal mt-0.5">Keep the checkboxes as they are to decide later</p>
                  </div>
                </button>
              </div>
            </DialogContent>
          </Dialog>
        </TabsContent>

      </Tabs>

      {/* MAT sync warning dialog */}
      <Dialog open={matSyncWarningOpen} onOpenChange={setMatSyncWarningOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-amber-100 text-amber-600 shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              </span>
              Changes will update Meeting Minutes
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            You've modified <span className="font-medium text-slate-800 dark:text-slate-200">Agenda Ref</span>, <span className="font-medium text-slate-800 dark:text-slate-200">Description</span>, or <span className="font-medium text-slate-800 dark:text-slate-200">Owner</span> on one or more tasks that are linked to Meeting Minutes. Confirming will overwrite those fields in the linked Meeting Minutes rows.
          </p>
          <div className="flex justify-end gap-2 mt-4">
            <button
              type="button"
              onClick={() => setMatSyncWarningOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleMatDone}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 transition-colors"
            >
              Confirm &amp; Save
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* MAT Owner multi-select portal */}
      {openMatOwnerDropdownId && matOwnerDropdownPos && (() => {
        const entry = matEntries.find((e) => e.id === openMatOwnerDropdownId);
        if (!entry) return null;
        const selectedIds = entry.owner ? entry.owner.split(", ").filter(Boolean) : [];
        return createPortal(
          <div
            data-mat-owner-dropdown
            style={{ position: "absolute", top: matOwnerDropdownPos.top, left: matOwnerDropdownPos.left, width: matOwnerDropdownPos.width, zIndex: 9999 }}
            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-52 overflow-y-auto"
          >
            {ownerDropdownUsers.map((u) => {
              const label = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
              const ini = ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?";
              const checked = selectedIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const next = checked
                      ? selectedIds.filter((o) => o !== u.id)
                      : [...selectedIds, u.id];
                    updateMATEntry(entry.id, { owner: next.join(", ") });
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${checked ? "bg-brand-50" : ""}`}
                >
                  <input type="checkbox" readOnly checked={checked} className="w-3.5 h-3.5 accent-brand-600 shrink-0" />
                  {u.profileImageUrl ? (
                    <img src={u.profileImageUrl} alt={label} className="w-5 h-5 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                  ) : (
                    <div className="w-5 h-5 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-[9px] font-bold shrink-0">{ini}</div>
                  )}
                  <span className="truncate text-slate-700 dark:text-slate-300">{label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        );
      })()}

      {/* Owner multi-select portal — rendered outside overflow containers */}
      {openOwnerDropdownId && ownerDropdownPos && (() => {
        const entry = minutes.find((m) => m.id === openOwnerDropdownId);
        if (!entry) return null;
        return createPortal(
          <div
            data-owner-dropdown
            style={{ position: "absolute", top: ownerDropdownPos.top, left: ownerDropdownPos.left, width: ownerDropdownPos.width, zIndex: 9999 }}
            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-52 overflow-y-auto"
          >
            {ownerDropdownUsers.map((u) => {
              const label = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
              const ini = ((u.firstName?.[0] ?? "") + (u.lastName?.[0] ?? "")).toUpperCase() || u.email?.[0]?.toUpperCase() || "?";
              const checked = entry.owner.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const next = checked
                      ? entry.owner.filter((o) => o !== u.id)
                      : [...entry.owner, u.id];
                    updateMinuteEntry(entry.id, { owner: next });
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${checked ? "bg-brand-50" : ""}`}
                >
                  <input type="checkbox" readOnly checked={checked} className="w-3.5 h-3.5 accent-brand-600 shrink-0" />
                  {u.profileImageUrl ? (
                    <img src={u.profileImageUrl} alt={label} className="w-5 h-5 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                  ) : (
                    <div className="w-5 h-5 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-[9px] font-bold shrink-0">{ini}</div>
                  )}
                  <span className="truncate text-slate-700 dark:text-slate-300">{label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
