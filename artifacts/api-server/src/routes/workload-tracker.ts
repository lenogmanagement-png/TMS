import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  departmentsTable,
  routineWorkTable,
  tasksTable,
  userPermissionsTable,
  usersTable,
} from "@workspace/db";
import { and, asc, eq, ne } from "drizzle-orm";

const router: IRouter = Router();

async function loadContext(user: Express.User) {
  const [departments, permissions] = await Promise.all([
    db.select().from(departmentsTable).orderBy(asc(departmentsTable.name)),
    db
      .select()
      .from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, user.id)),
  ]);
  const permission = permissions[0];
  const role = permission ? permission.role : user.role;
  const parentDeptId = permission ? permission.parentDeptId : user.parentDeptId;
  const subDeptId = permission ? permission.subDeptId : user.subDeptId;
  const isManagement =
    !permission?.isDisabled && (role === "admin" || role === "super_admin");
  const departmentIds = new Set<string>();
  if (isManagement) {
    const allDepartments =
      role === "super_admin" ||
      permission?.isMasterDepartment ||
      departments.some((d) => d.id === parentDeptId && d.isAllDepartment);
    if (allDepartments) departments.forEach((d) => departmentIds.add(d.id));
    else {
      for (const id of [parentDeptId, subDeptId, permission?.secondaryDeptId]) {
        if (id) departmentIds.add(id);
      }
      // Include descendants even when department rows arrive out of order.
      let changed = true;
      while (changed) {
        changed = false;
        for (const department of departments) {
          if (
            department.parentId &&
            departmentIds.has(department.parentId) &&
            !departmentIds.has(department.id)
          ) {
            departmentIds.add(department.id);
            changed = true;
          }
        }
      }
    }
  }
  return {
    departments,
    currentDepartmentId: subDeptId ?? parentDeptId ?? null,
    manageableDepartmentIds: [...departmentIds],
  };
}

function serializeRoutine(row: typeof routineWorkTable.$inferSelect) {
  return { ...row, hoursPerDay: Number(row.hoursPerDay) };
}

router.get("/workload-tracker", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.set("Cache-Control", "no-store");
  const [context, staff, tasks, routines] = await Promise.all([
    loadContext(req.user),
    db
      .select({
        id: usersTable.id,
        firstName: usersTable.firstName,
        lastName: usersTable.lastName,
        parentDeptId: userPermissionsTable.parentDeptId,
        subDeptId: userPermissionsTable.subDeptId,
        secondaryDeptId: userPermissionsTable.secondaryDeptId,
        isDisabled: userPermissionsTable.isDisabled,
      })
      .from(usersTable)
      .leftJoin(
        userPermissionsTable,
        eq(usersTable.id, userPermissionsTable.userId),
      )
      .where(eq(usersTable.approvalStatus, "approved"))
      .orderBy(asc(usersTable.firstName), asc(usersTable.lastName)),
    db
      .select({
        id: tasksTable.id,
        title: tasksTable.title,
        description: tasksTable.description,
        departmentId: tasksTable.departmentId,
        picUserId: tasksTable.picUserId,
        dueDate: tasksTable.dueDate,
        createdAt: tasksTable.createdAt,
        estimatedHours: tasksTable.estimatedHours,
        status: tasksTable.status,
        currentStatus: tasksTable.currentStatus,
        parentTaskId: tasksTable.parentTaskId,
      })
      .from(tasksTable)
      .where(
        and(
          ne(tasksTable.status, "done"),
          ne(tasksTable.status, "parking_lot"),
        ),
      ),
    db.select().from(routineWorkTable).orderBy(asc(routineWorkTable.title)),
  ]);
  res.json({
    ...context,
    staff,
    tasks,
    routines: routines.map(serializeRoutine),
  });
});

type RoutineBody = {
  departmentId: string;
  staffUserId: string;
  title: string;
  hoursPerDay: number;
  weekdays: number[];
};
function parseRoutine(body: unknown): RoutineBody | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (
    typeof value.departmentId !== "string" ||
    !value.departmentId ||
    typeof value.staffUserId !== "string" ||
    !value.staffUserId ||
    typeof value.title !== "string" ||
    !value.title.trim() ||
    value.title.trim().length > 500 ||
    typeof value.hoursPerDay !== "number" ||
    !Number.isFinite(value.hoursPerDay) ||
    value.hoursPerDay <= 0 ||
    value.hoursPerDay > 24 ||
    Math.abs(value.hoursPerDay * 100 - Math.round(value.hoursPerDay * 100)) >
      0.000001 ||
    !Array.isArray(value.weekdays) ||
    value.weekdays.length === 0 ||
    value.weekdays.length > 7 ||
    value.weekdays.some(
      (day) => !Number.isInteger(day) || day < 0 || day > 6,
    ) ||
    new Set(value.weekdays).size !== value.weekdays.length
  )
    return null;
  return {
    departmentId: value.departmentId,
    staffUserId: value.staffUserId,
    title: value.title.trim(),
    hoursPerDay: value.hoursPerDay,
    weekdays: value.weekdays as number[],
  };
}

async function checkStaff(body: RoutineBody) {
  const [staff] = await db
    .select({
      parentDeptId: userPermissionsTable.parentDeptId,
      subDeptId: userPermissionsTable.subDeptId,
      secondaryDeptId: userPermissionsTable.secondaryDeptId,
      isDisabled: userPermissionsTable.isDisabled,
    })
    .from(usersTable)
    .innerJoin(
      userPermissionsTable,
      eq(usersTable.id, userPermissionsTable.userId),
    )
    .where(
      and(
        eq(usersTable.id, body.staffUserId),
        eq(usersTable.approvalStatus, "approved"),
      ),
    );
  if (!staff || staff.isDisabled) return false;
  const departments = await db
    .select({ id: departmentsTable.id, parentId: departmentsTable.parentId })
    .from(departmentsTable);
  const ids = new Set([body.departmentId]);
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
  return [staff.parentDeptId, staff.subDeptId, staff.secondaryDeptId].some(
    (id) => id && ids.has(id),
  );
}

router.post(
  "/workload-tracker/routine-work",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const body = parseRoutine(req.body);
    if (!body) {
      res.status(400).json({
        error:
          "Enter a staff member, routine name, valid workdays, and hours between 0.01 and 24 (up to two decimal places).",
      });
      return;
    }
    const context = await loadContext(req.user);
    if (!context.manageableDepartmentIds.includes(body.departmentId)) {
      res.status(403).json({
        error: "Only management can update routine work for their departments.",
      });
      return;
    }
    if (!(await checkStaff(body))) {
      res
        .status(400)
        .json({ error: "Choose an active staff member in this department." });
      return;
    }
    const [routine] = await db
      .insert(routineWorkTable)
      .values({
        ...body,
        hoursPerDay: String(body.hoursPerDay),
        createdByUserId: req.user.id,
      })
      .returning();
    res.status(201).json(serializeRoutine(routine));
  },
);

router.put(
  "/workload-tracker/routine-work/:id",
  async (req: Request<{ id: string }>, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const body = parseRoutine(req.body);
    if (!body) {
      res.status(400).json({
        error:
          "Enter a staff member, routine name, valid workdays, and hours between 0.01 and 24 (up to two decimal places).",
      });
      return;
    }
    const [routine] = await db
      .select()
      .from(routineWorkTable)
      .where(eq(routineWorkTable.id, req.params.id));
    if (!routine) {
      res.status(404).json({ error: "Routine work not found." });
      return;
    }
    const context = await loadContext(req.user);
    if (
      ![routine.departmentId, body.departmentId].every((id) =>
        context.manageableDepartmentIds.includes(id),
      )
    ) {
      res.status(403).json({
        error: "Only management can update routine work for their departments.",
      });
      return;
    }
    if (!(await checkStaff(body))) {
      res
        .status(400)
        .json({ error: "Choose an active staff member in this department." });
      return;
    }
    const [updated] = await db
      .update(routineWorkTable)
      .set({
        ...body,
        hoursPerDay: String(body.hoursPerDay),
        updatedAt: new Date(),
      })
      .where(eq(routineWorkTable.id, routine.id))
      .returning();
    res.json(serializeRoutine(updated));
  },
);

router.delete(
  "/workload-tracker/routine-work/:id",
  async (req: Request<{ id: string }>, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const [routine] = await db
      .select()
      .from(routineWorkTable)
      .where(eq(routineWorkTable.id, req.params.id));
    if (!routine) {
      res.status(404).json({ error: "Routine work not found." });
      return;
    }
    const context = await loadContext(req.user);
    if (!context.manageableDepartmentIds.includes(routine.departmentId)) {
      res.status(403).json({
        error: "Only management can update routine work for their departments.",
      });
      return;
    }
    await db
      .delete(routineWorkTable)
      .where(eq(routineWorkTable.id, routine.id));
    res.status(204).end();
  },
);

export default router;
