import React, { useState, useRef, useCallback } from "react";
import { useGetTaskStats, useListTasks, useListDepartments, useGetCurrentAuthUser, useCreateTask, useDeleteTask, useUpdateTask, getListTasksQueryKey, getGetTaskStatsQueryKey } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useSearch } from "wouter";
import {
  Clock, ListTodo, AlertCircle, ArrowRight,
  CalendarDays, LayoutDashboard, UserCheck, Filter, Plus, CornerDownRight, Trash2,
  ArrowUp, ArrowDown, ArrowUpDown,
} from "lucide-react";

type UserRecord = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
};

async function fetchUsers(): Promise<{ users: UserRecord[] }> {
  const res = await fetch("/api/users", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    todo: "To Do",
    in_progress: "In Progress",
    done: "Done",
    parking_lot: "Parking Lot",
  };
  return map[status] ?? status;
}

const CUSTOM_STATUS_OPTIONS = [
  { value: "completed",    label: "Completed",    colors: "bg-green-100 text-green-700",   dot: "bg-green-500" },
  { value: "in_progress",  label: "In Progress",  colors: "bg-brand-100 text-brand-700",   dot: "bg-brand-500" },
  { value: "pending",      label: "Pending",      colors: "bg-amber-100 text-amber-700",   dot: "bg-amber-500" },
  { value: "delayed",      label: "Delayed",      colors: "bg-red-100 text-red-700",       dot: "bg-red-500" },
  { value: "yet_to_start", label: "Yet to Start", colors: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",   dot: "bg-slate-400" },
] as const;

function customStatusColors(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.colors ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
}
function customStatusLabel(value: string | null | undefined) {
  return CUSTOM_STATUS_OPTIONS.find((o) => o.value === value)?.label ?? "—";
}

export default function Dashboard() {
  const { data: stats, isLoading: statsLoading } = useGetTaskStats();
  const { data: tasksData, isLoading: tasksLoading } = useListTasks();
  const { data: deptData } = useListDepartments();
  const { data: authData } = useGetCurrentAuthUser();
  const { data: userData } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });

  const queryClient = useQueryClient();
  const createTask = useCreateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        setSubTaskDialogOpen(false);
        setSubTaskDescription("");
        setSubTaskParentId(null);
      },
    },
  });

  const deleteTask = useDeleteTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        setDeleteSubTaskId(null);
      },
    },
  });

  const completeTask = useUpdateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
      },
    },
  });

  const search = useSearch();
  const initialTab = new URLSearchParams(search).get("tab") ?? "overview";

  const [overviewDeptId, setOverviewDeptId] = useState("all");
  const [overviewSubDeptId, setOverviewSubDeptId] = useState("all");
  const [subTaskDialogOpen, setSubTaskDialogOpen] = useState(false);
  const [subTaskParentId, setSubTaskParentId] = useState<string | null>(null);
  const [subTaskDescription, setSubTaskDescription] = useState("");
  const [deleteSubTaskId, setDeleteSubTaskId] = useState<string | null>(null);

  const MY_TASKS_COLS = ["Timestamp", "Description", "Priority", "Department", "Sub-Department", "Due Date", "Status", "Action"];
  const ARCHIVE_COLS = ["Timestamp", "Description", "Priority", "Department", "Sub-Department", "Due Date", "Status", "Action"];

  const [colWidths, setColWidths] = useState<number[]>([50, 250, 100, 100, 100, 100, 100, 140]);
  const [archiveColWidths, setArchiveColWidths] = useState<number[]>([50, 250, 100, 100, 100, 100, 100, 140]);

  const [myTasksSortField, setMyTasksSortField] = useState<string | null>(null);
  const [myTasksSortDir, setMyTasksSortDir] = useState<"asc" | "desc">("asc");
  const [archiveSortField, setArchiveSortField] = useState<string | null>(null);
  const [archiveSortDir, setArchiveSortDir] = useState<"asc" | "desc">("asc");

  const TABLE_SORT_FIELDS = ["createdAt", "description", "priority", "department", "subDepartment", "dueDate", "currentStatus", null];
  const PRIORITY_ORDER: Record<string, number> = { low: 0, medium: 1, high: 2 };

  function handleMyTasksSort(field: string | null) {
    if (!field) return;
    if (myTasksSortField === field) setMyTasksSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setMyTasksSortField(field); setMyTasksSortDir("asc"); }
  }

  function handleArchiveSort(field: string | null) {
    if (!field) return;
    if (archiveSortField === field) setArchiveSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setArchiveSortField(field); setArchiveSortDir("asc"); }
  }

  function getSortValue(task: { createdAt: string; title: string; description?: string | null; priority: string; departmentId?: string | null; dueDate?: string | null; currentStatus?: string | null }, field: string, deptMap: Map<string, { id: string; name: string; parentId: string | null }>) {
    if (field === "createdAt") return new Date(task.createdAt).getTime();
    if (field === "priority") return PRIORITY_ORDER[task.priority] ?? -1;
    if (field === "dueDate") return task.dueDate ? new Date(task.dueDate).getTime() : -Infinity;
    if (field === "department") {
      const dept = deptMap.get(task.departmentId ?? "");
      if (!dept) return "";
      return dept.parentId ? (deptMap.get(dept.parentId)?.name ?? "") : dept.name;
    }
    if (field === "subDepartment") {
      const dept = deptMap.get(task.departmentId ?? "");
      return dept?.parentId ? dept.name : "";
    }
    if (field === "currentStatus") return task.currentStatus ?? "";
    if (field === "description") return task.description ?? task.title ?? "";
    return "";
  }

  const resizingRef = useRef<{ col: number; startX: number; initWidths: number[] } | null>(null);
  const archiveResizingRef = useRef<{ col: number; startX: number; initWidths: number[] } | null>(null);

  const DEPT_COLS = [3, 4]; // Department and Sub-Department always stay equal width
  const MIN_COL = 50;

  const makeResizeHandler = useCallback((
    ref: React.MutableRefObject<{ col: number; startX: number; initWidths: number[] } | null>,
    setter: React.Dispatch<React.SetStateAction<number[]>>,
    linkedCols?: number[]
  ) => (e: React.MouseEvent<HTMLDivElement>, colIndex: number) => {
    e.preventDefault();
    const th = (e.currentTarget as HTMLElement).closest("th") as HTMLElement;
    const allThs = Array.from(th.closest("tr")!.querySelectorAll("th")) as HTMLElement[];
    const initWidths = allThs.map((t) => t.offsetWidth);
    setter(initWidths);
    ref.current = { col: colIndex, startX: e.clientX, initWidths };
    const onMouseMove = (ev: MouseEvent) => {
      if (!ref.current) return;
      const { col, startX, initWidths: init } = ref.current;
      const delta = ev.clientX - startX;
      const maxShrinkA = init[col] - MIN_COL;
      const maxShrinkB = col + 1 < init.length ? init[col + 1] - MIN_COL : 0;
      const clamped = Math.max(-maxShrinkA, Math.min(maxShrinkB, delta));
      setter(() => {
        const next = [...init];
        next[col] = init[col] + clamped;
        if (col + 1 < next.length) next[col + 1] = init[col + 1] - clamped;
        if (linkedCols?.includes(col)) linkedCols.forEach((c) => { next[c] = next[col]; });
        return next;
      });
    };
    const onMouseUp = () => {
      ref.current = null;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  const onResizeStart = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, colIndex: number) =>
      makeResizeHandler(resizingRef, setColWidths, DEPT_COLS)(e, colIndex),
    [makeResizeHandler]
  );

  const onArchiveResizeStart = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, colIndex: number) =>
      makeResizeHandler(archiveResizingRef, setArchiveColWidths, DEPT_COLS)(e, colIndex),
    [makeResizeHandler]
  );

  const currentUser = authData?.user ?? null;
  const allDepartments = deptData?.departments ?? [];
  const deptMap = new Map(allDepartments.map((d) => [d.id, d]));
  const userMap = new Map(
    (userData?.users ?? []).map((u) => [
      u.id,
      [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "—",
    ])
  );

  const parentDepts = allDepartments.filter((d) => !d.parentId);
  const overviewSubDepts = overviewDeptId !== "all"
    ? allDepartments.filter((d) => d.parentId === overviewDeptId)
    : [];

  const allTasks = tasksData?.tasks || [];
  const activeTasks = allTasks.filter((t) => t.status !== "parking_lot" && t.status !== "done");

  const filteredActiveTasks = activeTasks.filter((t) => {
    if (overviewDeptId === "all") return true;
    const taskDept = deptMap.get(t.departmentId ?? "");
    if (!taskDept) return false;
    const taskParentId = taskDept.parentId ?? taskDept.id;
    if (taskParentId !== overviewDeptId) return false;
    if (overviewSubDeptId !== "all" && t.departmentId !== overviewSubDeptId) return false;
    return true;
  });

  const recentTasks = filteredActiveTasks.slice(0, 5);

  const filteredStats = {
    total: filteredActiveTasks.length,
    todo: filteredActiveTasks.filter((t) => t.status === "todo").length,
    in_progress: filteredActiveTasks.filter((t) => t.status === "in_progress").length,
    high_priority: filteredActiveTasks.filter((t) => t.priority === "high").length,
  };

  const myTasks = currentUser
    ? activeTasks.filter((t) => t.picUserId === currentUser.id)
    : [];

  const subTaskMap = new Map<string, typeof activeTasks>();
  activeTasks.forEach((t) => {
    if (t.parentTaskId) {
      const siblings = subTaskMap.get(t.parentTaskId) ?? [];
      siblings.push(t);
      subTaskMap.set(t.parentTaskId, siblings);
    }
  });
  const topLevelMyTasksRaw = myTasks.filter((t) => !t.parentTaskId);

  const myTaskIds = new Set(myTasks.map((t) => t.id));
  const archivedSubTasksRaw = allTasks.filter(
    (t) => t.parentTaskId && myTaskIds.has(t.parentTaskId) && t.currentStatus === "completed"
  );

  function sortItems<T extends Parameters<typeof getSortValue>[0]>(items: T[], field: string | null, dir: "asc" | "desc"): T[] {
    if (!field) return items;
    return [...items].sort((a, b) => {
      const av = getSortValue(a, field, deptMap);
      const bv = getSortValue(b, field, deptMap);
      const d = dir === "asc" ? 1 : -1;
      if (typeof av === "number" && typeof bv === "number") return d * (av - bv);
      return d * String(av).localeCompare(String(bv));
    });
  }

  const topLevelMyTasks = sortItems(topLevelMyTasksRaw, myTasksSortField, myTasksSortDir);
  const archivedSubTasks = sortItems(archivedSubTasksRaw, archiveSortField, archiveSortDir);

  function getDeptLabel(departmentId: string | null | undefined): string {
    if (!departmentId) return "—";
    const dept = deptMap.get(departmentId);
    if (!dept) return "—";
    if (dept.parentId) {
      const parent = deptMap.get(dept.parentId);
      return parent ? `${parent.name} › ${dept.name}` : dept.name;
    }
    return dept.name;
  }

  const isLoading = statsLoading || tasksLoading;

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-8">
        <div className="h-8 w-48 bg-slate-200 dark:bg-slate-700 rounded" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-32 bg-slate-200 dark:bg-slate-700 rounded-xl border border-slate-100 dark:border-slate-700/50" />
          ))}
        </div>
        <div className="h-64 bg-slate-200 dark:bg-slate-700 rounded-xl border border-slate-100 dark:border-slate-700/50" />
      </div>
    );
  }

  const isDeptFiltered = overviewDeptId !== "all";
  const displayStats = isDeptFiltered ? filteredStats : {
    total: stats?.total || 0,
    todo: stats?.todo || 0,
    in_progress: stats?.in_progress || 0,
    high_priority: stats?.high_priority || 0,
  };

  const statCards = [
    { title: "Total Tasks", value: displayStats.total, icon: ListTodo, color: "text-slate-600 dark:text-slate-400", bg: "bg-slate-100 dark:bg-slate-800" },
    { title: "To Do", value: displayStats.todo, icon: Clock, color: "text-brand-600", bg: "bg-brand-50" },
    { title: "In Progress", value: displayStats.in_progress, icon: ArrowRight, color: "text-amber-600", bg: "bg-amber-50" },
    { title: "High Priority", value: displayStats.high_priority, icon: AlertCircle, color: "text-red-600", bg: "bg-red-50" },
  ];

  const priorityDot: Record<string, string> = {
    high: "bg-red-500",
    medium: "bg-amber-500",
    low: "bg-green-500",
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <LayoutDashboard size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Welcome back{currentUser?.firstName ? `, ${currentUser.firstName}` : ""}</p>
        </div>
      </div>

      <Tabs defaultValue={initialTab} className="space-y-6">
        <TabsList className="bg-slate-100 dark:bg-slate-800 p-1 rounded-xl h-auto gap-1">
          <TabsTrigger
            value="overview"
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 dark:text-slate-400 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-700 data-[state=active]:text-brand-700 dark:data-[state=active]:text-brand-400 data-[state=active]:shadow-sm"
          >
            <LayoutDashboard size={15} />
            Overview
          </TabsTrigger>
          <TabsTrigger
            value="my-tasks"
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 dark:text-slate-400 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-700 data-[state=active]:text-brand-700 dark:data-[state=active]:text-brand-400 data-[state=active]:shadow-sm"
          >
            <UserCheck size={15} />
            My Tasks
            {myTasks.length > 0 && (
              <span className="ml-0.5 inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-brand-600 text-white text-xs font-bold">
                {myTasks.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── OVERVIEW TAB ── */}
        <TabsContent value="overview" className="space-y-6 mt-0">
          {/* Department filter bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              <Filter size={13} />
              Filter
            </div>
            <Select
              value={overviewDeptId}
              onValueChange={(v) => { setOverviewDeptId(v); setOverviewSubDeptId("all"); }}
            >
              <SelectTrigger className="w-48 h-9 text-sm">
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {parentDepts.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {overviewSubDepts.length > 0 && (
              <Select value={overviewSubDeptId} onValueChange={setOverviewSubDeptId}>
                <SelectTrigger className="w-48 h-9 text-sm">
                  <SelectValue placeholder="All Sub-Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sub-Departments</SelectItem>
                  {overviewSubDepts.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {isDeptFiltered && (
              <button
                onClick={() => { setOverviewDeptId("all"); setOverviewSubDeptId("all"); }}
                className="text-xs font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline underline-offset-2 transition-colors"
              >
                Clear
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {statCards.map((stat, i) => (
              <motion.div
                key={stat.title}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.08 }}
              >
                <Card className="border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-semibold text-slate-600 dark:text-slate-400">{stat.title}</CardTitle>
                    <div className={`p-2 rounded-lg ${stat.bg} ${stat.color}`}>
                      <stat.icon size={18} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div
                      className="text-4xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight"
                      data-testid={`stat-${stat.title.replace(/\s+/g, "-").toLowerCase()}`}
                    >
                      {stat.value}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Recent Tasks</h2>
                {isDeptFiltered && (
                  <p className="text-xs text-slate-400 font-medium mt-0.5">
                    {filteredActiveTasks.length} task{filteredActiveTasks.length !== 1 ? "s" : ""} in{" "}
                    <span className="text-brand-600 font-semibold">
                      {overviewSubDeptId !== "all"
                        ? allDepartments.find((d) => d.id === overviewSubDeptId)?.name
                        : allDepartments.find((d) => d.id === overviewDeptId)?.name}
                    </span>
                  </p>
                )}
              </div>
              <Link
                href="/tasks"
                className="text-sm font-semibold text-brand-600 hover:text-brand-700"
                data-testid="link-view-all"
              >
                View all
              </Link>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
              {recentTasks.length === 0 ? (
                <div className="p-12 text-center text-slate-500 dark:text-slate-400 font-medium">
                  {isDeptFiltered ? "No tasks found for this department." : "No active tasks yet. Get started by creating one!"}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {recentTasks.map((task) => (
                    <li key={task.id} className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                      <Link
                        href={`/tasks/${task.id}`}
                        className="flex items-start justify-between group"
                        data-testid={`recent-task-${task.id}`}
                      >
                        <div className="space-y-1.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-brand-600 transition-colors">
                            {task.title}
                          </p>
                          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-medium">
                            <span className="flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${priorityDot[task.priority] ?? "bg-slate-400"}`} />
                              <span className="capitalize">{task.priority} Priority</span>
                            </span>
                            <span className="text-slate-300">•</span>
                            <span>{statusLabel(task.status)}</span>
                          </div>
                        </div>
                        {task.dueDate && (
                          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md">
                            <Clock size={12} />
                            {new Date(task.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                          </div>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        </TabsContent>

        {/* ── MY TASKS TAB ── */}
        <TabsContent value="my-tasks" className="mt-0">
          <AnimatePresence mode="wait">
            <motion.div
              key="my-tasks"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="space-y-4"
            >
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700/50 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">My Tasks</h2>
                  {myTasks.length > 0 && (
                    <span className="text-xs font-semibold text-slate-400">
                      {myTasks.length} task{myTasks.length !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                {myTasks.length === 0 ? (
                  <div className="p-16 flex flex-col items-center justify-center text-center gap-3">
                    <div className="p-4 bg-brand-50 rounded-full">
                      <UserCheck size={32} className="text-brand-300" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200">No tasks assigned to you</h3>
                    <p className="text-sm text-slate-400 max-w-xs">
                      Tasks where you are set as the Person-in-Charge (PIC) will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="text-sm" style={{ tableLayout: "fixed", width: "100%" }}>
                      <colgroup>
                        {colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
                      </colgroup>
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
                          {MY_TASKS_COLS.map((label, i) => {
                            const field = TABLE_SORT_FIELDS[i];
                            const active = myTasksSortField === field && field !== null;
                            const SortIcon = active ? (myTasksSortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                            return (
                              <th
                                key={label}
                                className={`relative px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap overflow-hidden select-none ${i >= 5 ? "text-center" : "text-left"}`}
                              >
                                {field ? (
                                  <button
                                    type="button"
                                    onClick={() => handleMyTasksSort(field)}
                                    className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                                  >
                                    {label}
                                    <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                                  </button>
                                ) : (
                                  label
                                )}
                                {i < MY_TASKS_COLS.length - 1 && (
                                  <div
                                    onMouseDown={(e) => onResizeStart(e, i)}
                                    className="absolute top-0 right-0 h-full w-3 flex items-center justify-center cursor-col-resize select-none group/handle z-10"
                                  >
                                    <span className="w-px h-4 rounded-full bg-slate-300 group-hover/handle:bg-brand-400 group-hover/handle:h-5 transition-all duration-150" />
                                  </div>
                                )}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {topLevelMyTasks.map((task, i) => {
                          const dept = deptMap.get(task.departmentId ?? "");
                          const parentDeptName = dept
                            ? dept.parentId
                              ? deptMap.get(dept.parentId)?.name ?? "—"
                              : dept.name
                            : "—";
                          const subDeptName = dept?.parentId ? dept.name : "—";
                          const subTasks = subTaskMap.get(task.id) ?? [];
                          return (
                            <React.Fragment key={task.id}>
                              <motion.tr
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ delay: i * 0.03 }}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                              >
                                <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap text-xs">
                                  {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                </td>
                                <td className="px-4 py-3 text-slate-800 dark:text-slate-200 font-medium max-w-xs">
                                  <span className="line-clamp-2">{task.description || task.title || "—"}</span>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${priorityDot[task.priority] ?? "bg-slate-400"}`} />
                                    <span className="capitalize text-slate-700 dark:text-slate-300">{task.priority}</span>
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-400 whitespace-nowrap text-xs">{parentDeptName}</td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-400 whitespace-nowrap text-xs">{subDeptName}</td>
                                <td className="px-4 py-3 whitespace-nowrap text-xs text-center">
                                  {task.dueDate ? (
                                    <span className="inline-flex items-center justify-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
                                      <CalendarDays size={11} />
                                      {new Date(task.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap text-center">
                                  {task.currentStatus ? (
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${customStatusColors(task.currentStatus)}`}>
                                      {customStatusLabel(task.currentStatus)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 text-xs">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap text-center">
                                  <div className="inline-flex items-center gap-2">
                                    {task.currentStatus === "completed" ? (
                                      <button
                                        disabled={completeTask.isPending}
                                        onClick={() => completeTask.mutate({ id: task.id, data: { currentStatus: null } })}
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 hover:text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                                      >
                                        Revert
                                      </button>
                                    ) : (
                                      <button
                                        disabled={completeTask.isPending}
                                        onClick={() => completeTask.mutate({ id: task.id, data: { currentStatus: "completed" } })}
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                                      >
                                        Complete
                                      </button>
                                    )}
                                    <button
                                      onClick={() => {
                                        setSubTaskParentId(task.id);
                                        setSubTaskDescription("");
                                        setSubTaskDialogOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700 bg-brand-50 hover:bg-brand-100 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap"
                                    >
                                      <Plus size={11} />
                                      Create Sub-Task
                                    </button>
                                  </div>
                                </td>
                              </motion.tr>
                              {subTasks.map((sub, si) => {
                                const subDept = deptMap.get(sub.departmentId ?? "");
                                const subParentDeptName = subDept
                                  ? subDept.parentId
                                    ? deptMap.get(subDept.parentId)?.name ?? "—"
                                    : subDept.name
                                  : "—";
                                const subSubDeptName = subDept?.parentId ? subDept.name : "—";
                                return (
                                  <motion.tr
                                    key={sub.id}
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    transition={{ delay: i * 0.03 + (si + 1) * 0.02 }}
                                    className="bg-slate-50/60 dark:bg-slate-800/60 hover:bg-slate-100/60 transition-colors"
                                  >
                                    <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap text-xs">
                                      {new Date(sub.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                    </td>
                                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 max-w-xs">
                                      <span className="flex items-start gap-2">
                                        <CornerDownRight size={13} className="text-slate-300 shrink-0 mt-0.5" />
                                        <span className="line-clamp-2 text-xs">{sub.description || sub.title || "—"}</span>
                                      </span>
                                    </td>
                                    <td className="px-4 py-2.5 whitespace-nowrap">
                                      <span className="inline-flex items-center gap-1.5 text-xs">
                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${priorityDot[sub.priority] ?? "bg-slate-400"}`} />
                                        <span className="capitalize text-slate-500 dark:text-slate-400">{sub.priority}</span>
                                      </span>
                                    </td>
                                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap text-xs">{subParentDeptName}</td>
                                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap text-xs">{subSubDeptName}</td>
                                    <td className="px-4 py-2.5 whitespace-nowrap text-xs text-center">
                                      {sub.dueDate ? (
                                        <span className="inline-flex items-center justify-center gap-1 text-slate-400">
                                          <CalendarDays size={11} />
                                          {new Date(sub.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                        </span>
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2.5 whitespace-nowrap text-center">
                                      {sub.currentStatus ? (
                                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${customStatusColors(sub.currentStatus)}`}>
                                          {customStatusLabel(sub.currentStatus)}
                                        </span>
                                      ) : (
                                        <span className="text-slate-300 text-xs">—</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2.5 whitespace-nowrap text-center">
                                      <div className="inline-flex items-center gap-2">
                                      {sub.currentStatus === "completed" ? (
                                        <button
                                          disabled={completeTask.isPending}
                                          onClick={() => completeTask.mutate({ id: sub.id, data: { currentStatus: null } })}
                                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 hover:text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                                        >
                                          Revert
                                        </button>
                                      ) : (
                                        <button
                                          disabled={completeTask.isPending}
                                          onClick={() => completeTask.mutate({ id: sub.id, data: { currentStatus: "completed" } })}
                                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 hover:text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                                        >
                                          Complete
                                        </button>
                                      )}
                                      <Popover
                                        open={deleteSubTaskId === sub.id}
                                        onOpenChange={(open) => setDeleteSubTaskId(open ? sub.id : null)}
                                      >
                                        <PopoverTrigger asChild>
                                          <button className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                                            <Trash2 size={13} />
                                          </button>
                                        </PopoverTrigger>
                                        <PopoverContent side="left" align="center" className="w-56 p-3 shadow-lg border-slate-200 dark:border-slate-700">
                                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">Delete sub-task?</p>
                                          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">This action cannot be undone.</p>
                                          <div className="flex gap-2">
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="flex-1 h-7 text-xs border-slate-200 dark:border-slate-700"
                                              onClick={() => setDeleteSubTaskId(null)}
                                            >
                                              Cancel
                                            </Button>
                                            <Button
                                              size="sm"
                                              disabled={deleteTask.isPending}
                                              className="flex-1 h-7 text-xs bg-red-500 hover:bg-red-600 text-white border-0"
                                              onClick={() => deleteTask.mutate({ id: sub.id })}
                                            >
                                              {deleteTask.isPending ? "Deleting…" : "Delete"}
                                            </Button>
                                          </div>
                                        </PopoverContent>
                                      </Popover>
                                      </div>
                                    </td>
                                  </motion.tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Archive Table */}
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700/50 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">Archive</h2>
                  {archivedSubTasks.length > 0 && (
                    <span className="text-xs font-semibold text-slate-400">
                      {archivedSubTasks.length} completed
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="text-sm" style={{ tableLayout: "fixed", width: "100%" }}>
                    <colgroup>
                      {archiveColWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
                    </colgroup>
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
                        {ARCHIVE_COLS.map((label, i) => {
                          const field = TABLE_SORT_FIELDS[i];
                          const active = archiveSortField === field && field !== null;
                          const SortIcon = active ? (archiveSortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                          return (
                            <th
                              key={label}
                              className="relative px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide whitespace-nowrap select-none text-left"
                            >
                              {field ? (
                                <button
                                  type="button"
                                  onClick={() => handleArchiveSort(field)}
                                  className="inline-flex items-center gap-1 hover:text-slate-600 transition-colors"
                                >
                                  {label}
                                  <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                                </button>
                              ) : (
                                label
                              )}
                              {i < ARCHIVE_COLS.length - 1 && (
                                <div
                                  onMouseDown={(e) => onArchiveResizeStart(e, i)}
                                  className="absolute top-0 right-0 h-full w-3 flex items-center justify-center cursor-col-resize select-none group/handle z-10"
                                >
                                  <span className="w-px h-4 rounded-full bg-slate-300 group-hover/handle:bg-brand-400 group-hover/handle:h-5 transition-all duration-150" />
                                </div>
                              )}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                      {archivedSubTasks.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">
                            No completed sub-tasks yet
                          </td>
                        </tr>
                      ) : (
                        archivedSubTasks.map((sub, i) => {
                          const subDept = deptMap.get(sub.departmentId ?? "");
                          const archParentDeptName = subDept
                            ? subDept.parentId
                              ? deptMap.get(subDept.parentId)?.name ?? "—"
                              : subDept.name
                            : "—";
                          const archSubDeptName = subDept?.parentId ? subDept.name : "—";
                          return (
                            <motion.tr
                              key={sub.id}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              transition={{ delay: i * 0.03 }}
                              className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors"
                            >
                              <td className="px-4 py-3 text-slate-400 whitespace-nowrap text-xs">
                                {new Date(sub.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                              </td>
                              <td className="px-4 py-3 text-slate-500 dark:text-slate-400 max-w-xs">
                                <span className="line-clamp-2 text-xs">{sub.description || sub.title || "—"}</span>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-xs">
                                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${priorityDot[sub.priority] ?? "bg-slate-300"}`} />
                                  <span className="capitalize text-slate-400">{sub.priority}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3 text-slate-400 whitespace-nowrap text-xs">{archParentDeptName}</td>
                              <td className="px-4 py-3 text-slate-400 whitespace-nowrap text-xs">{archSubDeptName}</td>
                              <td className="px-4 py-3 whitespace-nowrap text-xs">
                                {sub.dueDate ? (
                                  <span className="flex items-center gap-1 text-slate-400">
                                    <CalendarDays size={11} />
                                    {new Date(sub.dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap text-center">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${customStatusColors(sub.currentStatus)}`}>
                                  {customStatusLabel(sub.currentStatus)}
                                </span>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap text-center">
                              </td>
                            </motion.tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </TabsContent>
      </Tabs>

      {/* Create Sub-Task Dialog */}
      <Dialog open={subTaskDialogOpen} onOpenChange={(o) => { setSubTaskDialogOpen(o); if (!o) setSubTaskParentId(null); }}>
        <DialogContent className="sm:max-w-[400px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Create Sub-Task</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300 text-sm font-medium">Description</Label>
              <Textarea
                placeholder="Add details..."
                className="resize-none h-24 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                value={subTaskDescription}
                onChange={(e) => setSubTaskDescription(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setSubTaskDialogOpen(false)} className="border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                Cancel
              </Button>
              <Button
                disabled={createTask.isPending}
                onClick={() => {
                  if (!subTaskParentId) return;
                  createTask.mutate({
                    data: {
                      title: "Sub-task",
                      description: subTaskDescription.trim() || undefined,
                      status: "todo",
                      priority: "medium",
                      parentTaskId: subTaskParentId,
                    },
                  });
                }}
                className="bg-brand-600 hover:bg-brand-700 text-white"
              >
                {createTask.isPending ? "Creating…" : "Create Sub-Task"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
