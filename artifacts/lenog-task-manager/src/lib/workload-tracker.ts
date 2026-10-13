import { differenceInCalendarDays, isValid, parseISO } from "date-fns";

export type WorkloadDepartment = {
  id: string;
  name: string;
  parentId: string | null;
};
export type WorkloadStaff = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  parentDeptId: string | null;
  subDeptId: string | null;
  secondaryDeptId: string | null;
  isDisabled?: boolean | null;
};
export type WorkloadTask = {
  id: string;
  title: string;
  description: string | null;
  departmentId: string | null;
  picUserId: string | null;
  dueDate: string | null;
  createdAt: string;
  estimatedHours: number | null;
  status: string;
  currentStatus: string | null;
  parentTaskId: string | null;
};
export type RoutineWork = {
  id: string;
  departmentId: string;
  staffUserId: string;
  title: string;
  hoursPerDay: number;
  weekdays: number[];
};
export type RoutineInput = Omit<RoutineWork, "id">;
export type WorkloadData = {
  departments: WorkloadDepartment[];
  staff: WorkloadStaff[];
  tasks: WorkloadTask[];
  routines: RoutineWork[];
  currentDepartmentId: string | null;
  manageableDepartmentIds: string[];
};

export const WORKLOAD_QUERY_KEY = ["workload-tracker"];
export const WORKDAYS = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 0, label: "Sunday", short: "Sun" },
];

export function fullName(person?: WorkloadStaff) {
  return (
    [person?.firstName?.trim(), person?.lastName?.trim()]
      .filter(Boolean)
      .join(" ") || "Name not set"
  );
}

export function departmentScope(
  departmentId: string,
  departments: WorkloadDepartment[],
) {
  if (departmentId === "all")
    return new Set(departments.map((department) => department.id));
  const ids = new Set([departmentId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const department of departments) {
      if (
        department.parentId &&
        ids.has(department.parentId) &&
        !ids.has(department.id)
      ) {
        ids.add(department.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function staffInDepartment(person: WorkloadStaff, ids: Set<string>) {
  return [person.parentDeptId, person.subDeptId, person.secondaryDeptId].some(
    (id) => id && ids.has(id),
  );
}

// Use the ISO calendar dates shown in task date inputs. Time-of-day and daylight
// saving changes must not shorten or extend the inclusive allocation period.
export function taskDailyHours(task: WorkloadTask, day: string): number | null {
  if (
    task.status === "done" ||
    task.status === "parking_lot" ||
    task.currentStatus === "completed"
  ) return 0;
  if (
    !task.createdAt ||
    !task.dueDate ||
    task.estimatedHours == null ||
    !Number.isFinite(task.estimatedHours) ||
    task.estimatedHours <= 0
  ) return null;

  const registered = parseISO(task.createdAt.slice(0, 10));
  const due = parseISO(task.dueDate.slice(0, 10));
  if (!isValid(registered) || !isValid(due)) return null;
  const duration = differenceInCalendarDays(due, registered) + 1;
  if (duration <= 0) return null;

  const selected = parseISO(day);
  if (
    !isValid(selected) ||
    differenceInCalendarDays(selected, registered) < 0 ||
    differenceInCalendarDays(due, selected) < 0
  ) return 0;
  return task.estimatedHours / duration;
}

export function resolveTasks(tasks: WorkloadTask[], staff: WorkloadStaff[]) {
  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const staffMap = new Map(staff.map((person) => [person.id, person]));
  return tasks.map((task) => {
    let departmentId = task.departmentId;
    let picUserId = task.picUserId;
    let parentId = task.parentTaskId;
    const visited = new Set([task.id]);
    while (
      parentId &&
      !visited.has(parentId) &&
      (!departmentId || !picUserId)
    ) {
      visited.add(parentId);
      const parent = taskMap.get(parentId);
      if (!parent) break;
      departmentId ??= parent.departmentId;
      picUserId ??= parent.picUserId;
      parentId = parent.parentTaskId;
    }
    const person = picUserId ? staffMap.get(picUserId) : undefined;
    departmentId ??= person?.subDeptId ?? person?.parentDeptId ?? null;
    return { ...task, departmentId, picUserId };
  });
}

export async function workloadRequest<T>(
  path = "",
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/workload-tracker${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body.error || "Could not load or save workload data. Please try again.",
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
