import { useState, useEffect, useRef } from "react";
import { useListTasks, useCreateTask, useListDepartments, useDeleteTask, useUpdateTask, getListTasksQueryKey, getGetTaskStatsQueryKey, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TaskForm, type UserOption } from "@/components/TaskForm";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Plus, ParkingCircle, Building2, AlertCircle, CheckCircle2, MinusCircle, ClipboardList, ArrowUpDown, ArrowUp, ArrowDown, Trash2, ChevronDown } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { useResizableColumns } from "@/hooks/useResizableColumns";

const ATTENDANCE_HEADERS = ["Name", "Department", "Sub-department", "Email", "Status"];
const ATTENDANCE_FIELDS = ["name", "department", "subDepartment", "email", "status"];
const ATTENDANCE_FR = [2, 1.5, 1.5, 2, 1.5];
const PARKING_HEADERS = ["Timestamp", "Description", "Requested By", "PIC", "Priority", "Department", "Sub-department", "Due Date", "Actions"];
const PARKING_FIELDS = ["createdAt", "title", "requestedBy", "pic", "priority", "department", "subDepartment", "dueDate", null];
const PARKING_FR = [1, 2, 1.5, 1.5, 1, 1.5, 1.5, 1, 0.7];
const PRIORITY_ORDER: Record<string, number> = { low: 0, medium: 1, high: 2 };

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

export default function ParkingLot() {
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
  const [deletePopoverId, setDeletePopoverId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});
  const [selectedDeptId, setSelectedDeptId] = useState<string>("all");
  const [selectedSubDeptId, setSelectedSubDeptId] = useState<string>("all");
  const defaultApplied = useRef(false);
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

  function toggleTaskChecked(taskId: string) {
    setCheckedTasks((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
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
    if (currentUser.parentDeptId) {
      setSelectedDeptId(currentUser.parentDeptId);
    }
    if (currentUser.subDeptId) {
      setSelectedSubDeptId(currentUser.subDeptId);
    }
    defaultApplied.current = true;
  }, [currentUser]);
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
  const visibleDepartments = isEffectivelyRestricted
    ? departments.filter((d) => d.id === activeScopedDeptId)
    : departments;
  const visibleSubDepartments = isEffectivelyRestricted && !useSecondaryDept && currentUser?.subDeptId
    ? subDepartments.filter((d) => d.id === currentUser!.subDeptId)
    : subDepartments;
  const filteredParkedTasks = parkedTasks.filter((task) => {
    if (task.source === "meeting_tracker") return false;
    if (selectedDeptId === "all") return true;
    const dept = deptMap.get(task.departmentId ?? "");
    if (!dept) return false;
    const rootId = dept.parentId ?? dept.id;
    if (rootId !== selectedDeptId) return false;
    if (selectedSubDeptId !== "all" && task.departmentId !== selectedSubDeptId) return false;
    return true;
  });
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
    else if (parkingSortField === "pic") { av = userMap.get(a.picUserId ?? "") ?? ""; bv = userMap.get(b.picUserId ?? "") ?? ""; }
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
      const parkingEntries = filteredParkedTasks.map((task) => {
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

      // 3. Move checked parking lot items to Master List
      const checked = filteredParkedTasks.filter((t) => checkedTasks[t.id]);

      const closureSessionId = crypto.randomUUID();
      const archiveRequests: Promise<Response>[] = [];
      if (attendanceEntries.length > 0) {
        archiveRequests.push(fetch("/api/attendance", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries: attendanceEntries, source: "parking_lot", sessionId: closureSessionId }),
        }));
      }
      if (parkingEntries.length > 0) {
        archiveRequests.push(fetch("/api/parking-lot-archive", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries: parkingEntries, source: "parking_lot", sessionId: closureSessionId }),
        }));
      }
      // Save the complete meeting snapshot before moving or deleting live items.
      const archived = await Promise.all(archiveRequests);
      if (archived.some((response) => !response.ok)) throw new Error("Could not archive the meeting");

      const requests: Promise<Response>[] = [];
      for (const task of checked) {
        requests.push(fetch(`/api/tasks/${task.id}`, {
          method: "PATCH", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "todo" }),
        }));
      }
      for (const task of unchecked) {
        requests.push(fetch(`/api/tasks/${task.id}`, {
          method: "DELETE", credentials: "include",
        }));
      }

      const results = await Promise.all(requests);
      if (results.some((r) => !r.ok)) throw new Error("One or more requests failed");

      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
      queryClient.invalidateQueries({ queryKey: ["archive-attendance", "parking_lot"] });
      queryClient.invalidateQueries({ queryKey: ["archive-pl", "parking_lot"] });
      queryClient.invalidateQueries({ queryKey: ["archive-attendance-pl"] });
      queryClient.invalidateQueries({ queryKey: ["parking-lot-archive"] });

      toast({ title: "Meeting closed and records saved", description: "View the meeting in Meeting → Meeting Archive." });
      setAttendance({});
      setCheckedTasks({});
    } catch {
      toast({ title: "Failed to close meeting", variant: "destructive" });
    } finally {
      setIsClosing(false);
    }
  }

  return (
    <div className="space-y-8 pb-8">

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
          {/* Table header */}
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
                  {/* Name */}
                  <div className="flex items-center gap-2.5 min-w-0">
                    {user.profileImageUrl ? (
                      <img src={user.profileImageUrl} alt={fullName} className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0" />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-brand-100 flex items-center justify-center text-brand-700 text-xs font-bold shrink-0">
                        {initials}
                      </div>
                    )}
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{fullName}</span>
                  </div>

                  {/* Department — read-only from permissions */}
                  <span className="text-sm text-slate-600 dark:text-slate-400 truncate">{deptName}</span>

                  {/* Sub-department — read-only from permissions */}
                  <span className="text-sm text-slate-600 dark:text-slate-400 truncate">{subDeptName}</span>

                  {/* Email */}
                  <span className="text-sm text-slate-500 dark:text-slate-400 truncate">{user.email ?? "—"}</span>

                  {/* Status */}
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
      {/* Header */}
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
              data-testid="button-create-parked-task"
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
                departmentId: currentUser?.parentDeptId ?? null,
              }}
              onSubmit={(data) => {
                const title = data.description?.trim().slice(0, 100) || "Parking Lot Item";
                createTask.mutate({ data: { ...data, title } });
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
            />
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Task table */}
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
          {/* Column headers */}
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
                    transition={{ delay: i * 0.04 }}
                    className="group grid items-center px-5 py-3.5 hover:bg-violet-50/40 transition-colors gap-4"
                    style={{ gridTemplateColumns: parkingGrid }}
                    data-testid={`parked-task-${task.id}`}
                  >
                    {/* Timestamp */}
                    <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>

                    {/* Description */}
                    <span className="text-sm text-slate-900 dark:text-slate-100 truncate text-left">
                      {task.description || <span className="text-slate-200">—</span>}
                    </span>

                    {/* Requested By */}
                    <span className="text-sm text-slate-600 dark:text-slate-400 truncate font-medium">
                      {userMap.get(task.userId) ?? "—"}
                    </span>

                    {/* PIC */}
                    {(() => {
                      const validPicUsers = getPicUsers(task.departmentId);
                      const picName = task.picUserId ? (userMap.get(task.picUserId) ?? "—") : null;
                      const picOutOfDept = task.picUserId != null && !validPicUsers.some((u) => u.id === task.picUserId);
                      return (
                        <div onClick={(e) => e.stopPropagation()}>
                          <Select
                            value={task.picUserId ?? "__none__"}
                            onValueChange={(val) =>
                              updateTask.mutate({ id: task.id, data: { picUserId: val === "__none__" ? null : val } })
                            }
                          >
                            <SelectTrigger
                              className={`h-7 text-xs w-full truncate ${picOutOfDept ? "border-amber-400 bg-amber-50" : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"}`}
                              title={picOutOfDept ? `${picName} is no longer in this department` : undefined}
                            >
                              <SelectValue placeholder="Select PIC">
                                {picName
                                  ? picOutOfDept
                                    ? <span className="text-amber-700 font-medium">(!) {picName}</span>
                                    : picName
                                  : <span className="text-slate-400">Select PIC</span>}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__" className="text-xs text-slate-400">— Unassigned</SelectItem>
                              {validPicUsers.length === 0
                                ? <div className="px-2 py-1.5 text-xs text-slate-400 italic">No users in this department</div>
                                : validPicUsers.map((u) => (
                                  <SelectItem key={u.id} value={u.id} className="text-xs">
                                    {[u.firstName, u.lastName].filter(Boolean).join(" ") || u.email}
                                  </SelectItem>
                                ))
                              }
                            </SelectContent>
                          </Select>
                        </div>
                      );
                    })()}

                    {/* Priority */}
                    <div className={`flex items-center justify-start gap-1.5 text-sm font-medium ${priorityConfig.color}`}>
                      <PriorityIcon size={14} />
                      {priorityConfig.label}
                    </div>

                    {/* Department */}
                    <div className="flex items-center justify-start gap-1.5 text-sm overflow-hidden">
                      {parentName ? (
                        <>
                          <Building2 size={13} className="shrink-0 text-brand-600" />
                          <span className="truncate text-brand-600 font-medium">{parentName}</span>
                        </>
                      ) : (
                        <span className="text-slate-200">—</span>
                      )}
                    </div>

                    {/* Sub-department */}
                    <div className="flex items-center justify-start gap-1.5 text-sm overflow-hidden">
                      {subName ? (
                        <>
                          <Building2 size={13} className="shrink-0 text-violet-500" />
                          <span className="truncate text-violet-600 font-medium">{subName}</span>
                        </>
                      ) : (
                        <span className="text-slate-200">—</span>
                      )}
                    </div>

                    {/* Due Date */}
                    <div onClick={(e) => e.stopPropagation()}>
                      <input
                        type="date"
                        className="w-full h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-slate-600 dark:text-slate-400 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 cursor-pointer"
                        value={task.dueDate ? new Date(task.dueDate).toISOString().split("T")[0] : ""}
                        onChange={(e) =>
                          updateTask.mutate({
                            id: task.id,
                            data: { dueDate: e.target.value ? new Date(e.target.value).toISOString() : null },
                          })
                        }
                      />
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={!!checkedTasks[task.id]}
                        onChange={() => toggleTaskChecked(task.id)}
                        className="h-4 w-4 rounded border-slate-300 text-violet-600 accent-violet-600 cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                      />
                      {(currentUser?.role === "super_admin" || currentUser?.role === "admin") && (
                        <Popover
                          open={deletePopoverId === task.id}
                          onOpenChange={(open) => {
                            setDeletePopoverId(open ? task.id : null);
                          }}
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
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletePopoverId(null);
                                }}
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
    </div>
  );
}
