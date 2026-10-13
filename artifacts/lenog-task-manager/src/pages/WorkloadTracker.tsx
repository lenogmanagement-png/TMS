import { useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/hooks/use-toast";
import {
  departmentScope,
  fullName,
  resolveTasks,
  staffInDepartment,
  taskDailyHours,
  workloadRequest,
  WORKDAYS,
  WORKLOAD_QUERY_KEY,
  type RoutineInput,
  type RoutineWork,
  type WorkloadData,
} from "@/lib/workload-tracker";

const sections = [
  { path: "/workload-tracker", label: "Workload Dashboard", icon: BarChart3 },
  {
    path: "/workload-tracker/routine-work",
    label: "Routine work update",
    icon: ListChecks,
  },
  {
    path: "/workload-tracker/activity-calendar",
    label: "Activity Calendar",
    icon: CalendarDays,
  },
];
const panelClass =
  "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800";
const hours = (value: number) => Number(value.toFixed(2)).toLocaleString();

export default function WorkloadTracker() {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({
    queryKey: WORKLOAD_QUERY_KEY,
    queryFn: () => workloadRequest<WorkloadData>(),
    refetchInterval: 30_000,
  });
  const data = query.data;
  const requestedDepartment = new URLSearchParams(search).get("department");
  const departmentId =
    requestedDepartment ?? data?.currentDepartmentId ?? "all";
  const validDepartmentId =
    departmentId === "all" ||
    data?.departments.some((department) => department.id === departmentId)
      ? departmentId
      : "all";
  const section =
    sections.find((item) => item.path === location) ?? sections[0];
  const [workloadDay, setWorkloadDay] = useState(() =>
    format(new Date(), "yyyy-MM-dd"),
  );
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());
  const [form, setForm] = useState<(RoutineInput & { id?: string }) | null>(
    null,
  );
  const [formError, setFormError] = useState("");
  const [deleteRoutine, setDeleteRoutine] = useState<RoutineWork | null>(null);
  const scope = useMemo(
    () => departmentScope(validDepartmentId, data?.departments ?? []),
    [validDepartmentId, data?.departments],
  );
  const tasks = useMemo(
    () =>
      resolveTasks(data?.tasks ?? [], data?.staff ?? []).filter(
        (task) =>
          validDepartmentId === "all" ||
          (task.departmentId && scope.has(task.departmentId)),
      ),
    [data?.tasks, data?.staff, validDepartmentId, scope],
  );
  const activeTasks = tasks.filter(
    (task) =>
      task.status !== "done" &&
      task.status !== "parking_lot" &&
      task.currentStatus !== "completed",
  );
  const routines = (data?.routines ?? []).filter(
    (routine) => validDepartmentId === "all" || scope.has(routine.departmentId),
  );
  const weekday = parseISO(workloadDay).getDay();
  const dailyRoutines = routines.filter((routine) =>
    routine.weekdays.includes(weekday),
  );
  const dailyTasks = activeTasks.map((task) => ({
    task,
    hours: taskDailyHours(task, workloadDay),
  }));
  const incompleteTasks = dailyTasks.filter((item) => item.hours === null).length;
  const staffMap = new Map(
    (data?.staff ?? []).map((person) => [person.id, person]),
  );
  const departmentMap = new Map(
    (data?.departments ?? []).map((department) => [department.id, department]),
  );
  const rows = (data?.staff ?? [])
    .filter((person) => !person.isDisabled)
    .filter(
      (person) =>
        validDepartmentId === "all" ||
        staffInDepartment(person, scope) ||
        tasks.some((task) => task.picUserId === person.id) ||
        routines.some((routine) => routine.staffUserId === person.id),
    )
    .map((person) => {
      const taskHours = dailyTasks
        .filter((item) => item.task.picUserId === person.id)
        .reduce((sum, item) => sum + (item.hours ?? 0), 0);
      const routineHours = dailyRoutines
        .filter((routine) => routine.staffUserId === person.id)
        .reduce((sum, routine) => sum + routine.hoursPerDay, 0);
      return {
        person,
        taskHours,
        routineHours,
        total: taskHours + routineHours,
      };
    })
    .sort(
      (a, b) =>
        b.total - a.total ||
        fullName(a.person).localeCompare(fullName(b.person)),
    );
  const totalRoutineHours = rows.reduce(
    (sum, row) => sum + row.routineHours,
    0,
  );
  const totalTaskHours = rows.reduce((sum, row) => sum + row.taskHours, 0);
  const barMaximum = Math.max(
    8,
    Math.ceil(Math.max(...rows.map((row) => row.total), 0) / 2) * 2,
  );
  const unassignedTasks = activeTasks.filter(
    (task) =>
      !task.picUserId ||
      !staffMap.has(task.picUserId) ||
      staffMap.get(task.picUserId)?.isDisabled,
  ).length;
  const manageableIds = data?.manageableDepartmentIds ?? [];
  const canManageSelected =
    validDepartmentId === "all"
      ? manageableIds.length > 0
      : manageableIds.includes(validDepartmentId);
  const formScope = departmentScope(
    form?.departmentId ?? "",
    data?.departments ?? [],
  );
  const eligibleStaff = (data?.staff ?? []).filter(
    (person) => !person.isDisabled && staffInDepartment(person, formScope),
  );
  const href = (path: string) =>
    `${path}?department=${encodeURIComponent(validDepartmentId)}`;

  const saveRoutine = useMutation({
    mutationFn: ({ id, ...body }: RoutineInput & { id?: string }) =>
      workloadRequest<RoutineWork>(
        `/routine-work${id ? `/${encodeURIComponent(id)}` : ""}`,
        {
          method: id ? "PUT" : "POST",
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
      setForm(null);
      toast({
        title: "Routine work saved",
        description: "The hours are included in the workload dashboard.",
      });
    },
    onError: (error: Error) => setFormError(error.message),
  });
  const removeRoutine = useMutation({
    mutationFn: (id: string) =>
      workloadRequest<void>(`/routine-work/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
      setDeleteRoutine(null);
      toast({ title: "Routine work removed" });
    },
    onError: (error: Error) =>
      toast({
        title: "Could not remove routine work",
        description: error.message,
        variant: "destructive",
      }),
  });

  function newRoutine() {
    const defaultDepartmentId =
      validDepartmentId !== "all" && manageableIds.includes(validDepartmentId)
        ? validDepartmentId
        : (manageableIds.find((id) => id === data?.currentDepartmentId) ??
          manageableIds[0]);
    setFormError("");
    setForm({
      departmentId: defaultDepartmentId,
      staffUserId: "",
      title: "",
      hoursPerDay: 1,
      weekdays: [1, 2, 3, 4, 5],
    });
  }

  function changeMonth(offset: number) {
    const nextMonth = addMonths(month, offset);
    setMonth(nextMonth);
    setSelectedDay(nextMonth);
  }

  const dueTasks = tasks.filter(
    (task) =>
      task.dueDate && task.status !== "done" && task.status !== "parking_lot",
  );
  const monthTasks = dueTasks.filter((task) =>
    isSameMonth(parseISO(task.dueDate!), month),
  );
  const dayTasks = dueTasks.filter((task) =>
    isSameDay(parseISO(task.dueDate!), selectedDay),
  );
  const calendarDays = eachDayOfInterval({
    start: startOfWeek(month, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });

  return (
    <div className="space-y-6 text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-400">
            Task Management / Workload Tracker
          </p>
          <h1 className="text-2xl font-bold tracking-tight">{section.label}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {location.endsWith("routine-work")
              ? "Manage staff routine jobs and their daily hourly commitments."
              : location.endsWith("activity-calendar")
                ? "Department due dates from the master list, kept up to date automatically."
                : "See each staff member’s daily routine work and master list allocation."}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => query.refetch()}
          disabled={query.isFetching}
          aria-label="Refresh workload data"
        >
          <RefreshCw
            size={15}
            className={query.isFetching ? "animate-spin" : ""}
          />{" "}
          Refresh
        </Button>
      </div>

      <nav
        aria-label="Workload Tracker submodules"
        className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
      >
        {sections.map((item) => (
          <Link
            key={item.path}
            href={href(item.path)}
            aria-current={section.path === item.path ? "page" : undefined}
            className={`flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors ${section.path === item.path ? "bg-white text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-400" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`}
          >
            <item.icon size={16} />
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full space-y-1.5 sm:w-72">
          <Label htmlFor="workload-department">Department</Label>
          <Select
            value={validDepartmentId}
            onValueChange={(value) =>
              setLocation(`${location}?department=${encodeURIComponent(value)}`)
            }
          >
            <SelectTrigger
              id="workload-department"
              className="bg-white dark:bg-slate-800"
            >
              <SelectValue placeholder="Select department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All departments</SelectItem>
              {(data?.departments ?? []).map((department) => (
                <SelectItem key={department.id} value={department.id}>
                  {department.parentId
                    ? `${departmentMap.get(department.parentId)?.name ?? "Department"} / `
                    : ""}
                  {department.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {section.path === "/workload-tracker" && (
          <div className="space-y-1.5">
            <Label htmlFor="workload-day">Workload day</Label>
            <Input
              id="workload-day"
              type="date"
              value={workloadDay}
              onChange={(event) => {
                if (event.target.value) setWorkloadDay(event.target.value);
              }}
              className="w-44 bg-white dark:bg-slate-800"
            />
          </div>
        )}
        <p className="pb-2 text-xs text-slate-500 dark:text-slate-400">
          Parent departments include their subdepartments.
        </p>
      </div>

      {query.isPending ? (
        <div
          className={`${panelClass} flex items-center justify-center gap-2 p-12 text-sm text-slate-500`}
        >
          <Loader2 className="animate-spin" size={18} />
          Loading workload data…
        </div>
      ) : query.isError ? (
        <div role="alert" className={`${panelClass} p-6`}>
          <p className="text-red-600 dark:text-red-400">
            {query.error.message}
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => query.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <>
          {section.path === "/workload-tracker" && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  {
                    label: "Department staff",
                    value: rows.length.toLocaleString(),
                    icon: Users,
                  },
                  {
                    label: "Routine hours / day",
                    value: `${hours(totalRoutineHours)} h`,
                    icon: Clock,
                  },
                  {
                    label: "Task hours / day",
                    value: `${hours(totalTaskHours)} h`,
                    icon: ListChecks,
                  },
                  {
                    label: "Total hours / day",
                    value: `${hours(totalRoutineHours + totalTaskHours)} h`,
                    icon: BarChart3,
                  },
                ].map((metric) => (
                  <div key={metric.label} className={`${panelClass} p-5`}>
                    <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">
                        {metric.label}
                      </span>
                      <metric.icon size={17} />
                    </div>
                    <p className="mt-3 text-2xl font-bold">{metric.value}</p>
                  </div>
                ))}
              </div>
              <div className={`${panelClass} p-5 sm:p-6`}>
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Daily workload by staff</h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Routine hours for {format(parseISO(workloadDay), "EEEE")},
                      plus each open task’s total estimated hours divided by
                      its registration-to-due-date calendar days, including both dates.
                    </p>
                  </div>
                  <div className="flex gap-4 text-xs text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-brand-500" />
                      Routine work
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                      Master list tasks
                    </span>
                  </div>
                </div>
                {rows.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    No staff assigned to this department yet.
                  </div>
                ) : (
                  <>
                    <div className="mb-4 hidden grid-cols-[minmax(180px,240px)_1fr_80px] gap-4 text-xs text-slate-400 sm:grid">
                      <span>Full name</span>
                      <div className="flex justify-between">
                        {Array.from({ length: 5 }, (_, index) => (
                          <span key={index}>
                            {hours((barMaximum * index) / 4)} h
                          </span>
                        ))}
                      </div>
                      <span className="text-right">Hours / day</span>
                    </div>
                    <div className="space-y-5">
                      {rows.map((row) => (
                        <div
                          key={row.person.id}
                          data-testid={`workload-staff-${row.person.id}`}
                          className="grid items-center gap-2 sm:grid-cols-[minmax(180px,240px)_1fr_80px] sm:gap-4"
                        >
                          <div>
                            <p className="break-words text-sm font-semibold">
                              {fullName(row.person)}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {hours(row.routineHours)} h routine ·{" "}
                              {hours(row.taskHours)} h tasks
                            </p>
                          </div>
                          <div
                            role="img"
                            aria-label={`${fullName(row.person)}: ${hours(row.total)} hours per day, ${hours(row.routineHours)} routine hours and ${hours(row.taskHours)} task hours`}
                            className="relative flex h-6 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-900"
                          >
                            <div
                              className="h-full bg-brand-500 transition-all"
                              style={{
                                width: `${(row.routineHours / barMaximum) * 100}%`,
                              }}
                            />
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{
                                width: `${(row.taskHours / barMaximum) * 100}%`,
                              }}
                            />
                            <div
                              className="pointer-events-none absolute inset-y-0 border-l border-dashed border-slate-500/50"
                              style={{
                                left: `calc(${(8 / barMaximum) * 100}% - 1px)`,
                              }}
                            />
                          </div>
                          <p
                            className={`text-right text-sm font-bold ${row.total > 8 ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200"}`}
                          >
                            {hours(row.total)} h
                          </p>
                        </div>
                      ))}
                    </div>
                    <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
                      The dashed line marks an 8-hour reference day. Completed
                      and archived tasks do not add workload. Task hours apply
                      from registration through the due date, including weekends.
                    </p>
                  </>
                )}
                {incompleteTasks > 0 && (
                  <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    {incompleteTasks} open {incompleteTasks === 1 ? "task needs" : "tasks need"}{" "}
                    total estimated hours and a due date on or after registration
                    before task hours can be calculated. Update them in the{" "}
                    <Link href="/tasks" className="font-semibold underline">master list</Link>.
                  </p>
                )}
                {unassignedTasks > 0 && (
                  <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    {unassignedTasks} open{" "}
                    {unassignedTasks === 1 ? "task has" : "tasks have"} no
                    active staff assignment and{" "}
                    {unassignedTasks === 1 ? "is" : "are"} excluded from staff
                    hours. Assign a person in charge in the master list.
                  </p>
                )}
              </div>
            </>
          )}

          {section.path.endsWith("routine-work") && (
            <div className={panelClass}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 dark:border-slate-700">
                <div>
                  <h2 className="font-semibold">Staff routine work</h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Hours recur on the selected workdays and feed the workload
                    dashboard.
                  </p>
                </div>
                {canManageSelected && (
                  <Button
                    onClick={newRoutine}
                    className="bg-brand-600 text-white hover:bg-brand-700"
                  >
                    <Plus size={16} />
                    Add routine work
                  </Button>
                )}
              </div>
              {!canManageSelected && (
                <p className="m-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                  Management can add and update routine work for their
                  department. You can view the commitments here.
                </p>
              )}
              {routines.length === 0 ? (
                <div className="p-12 text-center">
                  <Clock className="mx-auto mb-3 text-slate-400" size={28} />
                  <p className="text-sm font-medium">
                    No routine work added yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Add staff jobs and their daily hours to start tracking
                    commitments.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                      <tr>
                        {[
                          "Full name",
                          "Routine work",
                          "Department",
                          "Hours / day",
                          "Workdays",
                          "Actions",
                        ].map((title) => (
                          <th
                            key={title}
                            className="whitespace-nowrap px-5 py-3 font-semibold"
                          >
                            {title}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {routines.map((routine) => (
                        <tr key={routine.id}>
                          <td className="px-5 py-4 font-medium">
                            {fullName(staffMap.get(routine.staffUserId))}
                          </td>
                          <td className="min-w-48 px-5 py-4">
                            {routine.title}
                          </td>
                          <td className="px-5 py-4 text-slate-500 dark:text-slate-400">
                            {departmentMap.get(routine.departmentId)?.name ??
                              "Department unavailable"}
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 font-semibold">
                            {hours(routine.hoursPerDay)} h
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex flex-wrap gap-1">
                              {WORKDAYS.filter((day) =>
                                routine.weekdays.includes(day.value),
                              ).map((day) => (
                                <span
                                  key={day.value}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                                >
                                  {day.short}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-5 py-4">
                            {manageableIds.includes(routine.departmentId) && (
                              <div className="flex gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Edit ${routine.title}`}
                                  onClick={() => {
                                    setFormError("");
                                    setForm({
                                      id: routine.id,
                                      departmentId: routine.departmentId,
                                      staffUserId: routine.staffUserId,
                                      title: routine.title,
                                      hoursPerDay: routine.hoursPerDay,
                                      weekdays: [...routine.weekdays],
                                    });
                                  }}
                                >
                                  <Edit size={15} />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Delete ${routine.title}`}
                                  className="text-red-500"
                                  onClick={() => setDeleteRoutine(routine)}
                                >
                                  <Trash2 size={15} />
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section.path.endsWith("activity-calendar") && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className={`${panelClass} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-700">
                  <div>
                    <h2 className="font-semibold">
                      {format(month, "MMMM yyyy")}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {monthTasks.length} master list{" "}
                      {monthTasks.length === 1 ? "due date" : "due dates"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Previous month"
                      onClick={() => changeMonth(-1)}
                    >
                      <ChevronLeft size={18} />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMonth(startOfMonth(new Date()));
                        setSelectedDay(new Date());
                      }}
                    >
                      Today
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Next month"
                      onClick={() => changeMonth(1)}
                    >
                      <ChevronRight size={18} />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-7 border-b border-slate-100 dark:border-slate-700">
                  {WORKDAYS.map((day) => (
                    <div
                      key={day.value}
                      className="py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
                    >
                      {day.short}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {calendarDays.map((day) => {
                    const items = dueTasks.filter((task) =>
                      isSameDay(parseISO(task.dueDate!), day),
                    );
                    const selected = isSameDay(day, selectedDay);
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        aria-label={`${format(day, "EEEE, d MMMM yyyy")}, ${items.length} tasks due`}
                        aria-pressed={selected}
                        onClick={() => setSelectedDay(day)}
                        className={`min-h-24 min-w-0 border-b border-r border-slate-100 p-1.5 text-left transition-colors sm:min-h-28 sm:p-2 dark:border-slate-700 ${selected ? "bg-brand-50 ring-1 ring-inset ring-brand-400 dark:bg-brand-900/30" : "hover:bg-slate-50 dark:hover:bg-slate-700/40"} ${!isSameMonth(day, month) ? "bg-slate-50/70 text-slate-400 dark:bg-slate-900/40" : ""}`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${isSameDay(day, new Date()) ? "bg-brand-600 text-white" : ""}`}
                        >
                          {format(day, "d")}
                        </span>
                        <div className="mt-1 space-y-1">
                          {items.slice(0, 2).map((task) => (
                            <div
                              key={task.id}
                              title={task.title}
                              className={`truncate rounded px-1 py-0.5 text-[10px] sm:text-xs ${task.currentStatus === "completed" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"}`}
                            >
                              <span className="hidden sm:inline">
                                {task.title}
                              </span>
                              <span className="sm:hidden">Due</span>
                            </div>
                          ))}
                          {items.length > 2 && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              +{items.length - 2} more
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  Select a date to see its tasks. Master list tasks without a
                  due date do not appear on the calendar.
                </p>
              </div>
              <div className={`${panelClass} self-start p-5`}>
                <h2 className="font-semibold">
                  {format(selectedDay, "EEEE, d MMMM")}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {dayTasks.length} {dayTasks.length === 1 ? "task" : "tasks"}{" "}
                  due
                </p>
                {dayTasks.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    <CalendarDays
                      className="mx-auto mb-3 opacity-40"
                      size={28}
                    />
                    No due dates on this day.
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {dayTasks.map((task) => (
                      <Link
                        key={task.id}
                        href={`/tasks/${encodeURIComponent(task.id)}`}
                        className="block rounded-lg border border-slate-200 p-3 transition-colors hover:border-brand-400 dark:border-slate-700 dark:hover:border-brand-500"
                      >
                        <p className="break-words text-sm font-semibold">
                          {task.title}
                        </p>
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          {task.picUserId
                            ? fullName(staffMap.get(task.picUserId))
                            : "No person in charge"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {departmentMap.get(task.departmentId ?? "")?.name ??
                            "No department"}
                        </p>
                        <span
                          className={`mt-2 inline-block rounded px-2 py-0.5 text-xs ${task.currentStatus === "completed" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300"}`}
                        >
                          {task.currentStatus === "completed"
                            ? "Completed"
                            : "Open"}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open && !saveRoutine.isPending) setForm(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {form?.id ? "Edit routine work" : "Add routine work"}
            </DialogTitle>
            <DialogDescription>
              Enter the staff member’s hours per day and the days this job
              repeats.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (
                  !form.staffUserId ||
                  !form.title.trim() ||
                  !Number.isFinite(form.hoursPerDay) ||
                  form.hoursPerDay <= 0 ||
                  form.hoursPerDay > 24 ||
                  !form.weekdays.length
                ) {
                  setFormError(
                    "Choose a staff member, enter a routine name and valid daily hours, and select at least one workday.",
                  );
                  return;
                }
                setFormError("");
                saveRoutine.mutate(form);
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="routine-department">Department</Label>
                <Select
                  value={form.departmentId}
                  onValueChange={(value) =>
                    setForm({ ...form, departmentId: value, staffUserId: "" })
                  }
                >
                  <SelectTrigger id="routine-department">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(data?.departments ?? [])
                      .filter((department) =>
                        manageableIds.includes(department.id),
                      )
                      .map((department) => (
                        <SelectItem key={department.id} value={department.id}>
                          {department.parentId
                            ? `${departmentMap.get(department.parentId)?.name} / `
                            : ""}
                          {department.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="routine-staff">Staff full name</Label>
                <Select
                  value={form.staffUserId}
                  onValueChange={(value) =>
                    setForm({ ...form, staffUserId: value })
                  }
                >
                  <SelectTrigger id="routine-staff">
                    <SelectValue placeholder="Select a staff member" />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleStaff.map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {fullName(person)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {eligibleStaff.length === 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    No active staff are assigned to this department.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="routine-title">Routine work name</Label>
                <Input
                  id="routine-title"
                  required
                  maxLength={500}
                  placeholder="e.g. Daily reporting and administration"
                  value={form.title}
                  onChange={(event) =>
                    setForm({ ...form, title: event.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="routine-hours">Hours per day</Label>
                <Input
                  id="routine-hours"
                  type="number"
                  required
                  min="0.01"
                  max="24"
                  step="0.01"
                  value={Number.isNaN(form.hoursPerDay) ? "" : form.hoursPerDay}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      hoursPerDay: event.target.valueAsNumber,
                    })
                  }
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Use decimals for partial hours, for example 0.5 for 30
                  minutes.
                </p>
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Repeats on</legend>
                <div className="flex flex-wrap gap-2">
                  {WORKDAYS.map((day) => (
                    <label
                      key={day.value}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs ${form.weekdays.includes(day.value) ? "border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-900/40 dark:text-brand-300" : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={day.label}
                        checked={form.weekdays.includes(day.value)}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            weekdays: event.target.checked
                              ? [...form.weekdays, day.value]
                              : form.weekdays.filter(
                                  (value) => value !== day.value,
                                ),
                          })
                        }
                        className="accent-brand-600"
                      />
                      {day.short}
                    </label>
                  ))}
                </div>
              </fieldset>
              {formError && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-sm text-red-600 dark:bg-red-950/40 dark:text-red-400"
                >
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm(null)}
                  disabled={saveRoutine.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saveRoutine.isPending || !eligibleStaff.length}
                  className="bg-brand-600 text-white hover:bg-brand-700"
                >
                  {saveRoutine.isPending ? "Saving…" : "Save routine work"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!deleteRoutine}
        onOpenChange={(open) => {
          if (!open) setDeleteRoutine(null);
        }}
        title="Delete routine work?"
        description={`Remove “${deleteRoutine?.title ?? ""}” and its hours from the workload dashboard?`}
        isLoading={removeRoutine.isPending}
        onConfirm={() => {
          if (deleteRoutine) removeRoutine.mutate(deleteRoutine.id);
        }}
      />
    </div>
  );
}
