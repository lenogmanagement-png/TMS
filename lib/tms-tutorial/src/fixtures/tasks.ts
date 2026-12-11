/**
 * Dummy tasks for the Master List, My Tasks, Dashboard, Workload, Parking Lot
 * and Meeting Tracker screens. Dates are worked out from today, so "overdue"
 * and "due soon" always mean the same thing whenever a lesson is taken.
 */
import type { Json } from "../sandbox-kit";
import { DEPT, PERSON } from "./people";

/** An ISO time `offset` days from today, at 9 am Malaysia time. */
export function day(offset: number): string {
  const d = new Date();
  d.setUTCHours(1, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString();
}

/** The task ids lessons refer to. */
export const TASK = {
  vendorReport: "tut00001-vendor-report",
  vendorReportSub: "tut00002-vendor-chase",
  siteAudit: "tut00003-site-audit",
  toolboxTalk: "tut00004-toolbox-talk",
  pumpSchedule: "tut00005-pump-schedule",
  invoiceBacklog: "tut00006-invoice-backlog",
  trainingPlan: "tut00007-training-plan",
  ppeStock: "tut00008-ppe-stock",
  parkingCanteen: "tut00009-idea-canteen",
  parkingShuttle: "tut00010-idea-shuttle",
  meetingAction: "tut00011-crane-dates",
  doneMonthly: "tut00012-october-report",
  doneCrew: "tut00013-crew-roster",
} as const;

export function tasks(learnerId: string): Json[] {
  const t = (
    id: string,
    fields: Partial<Record<string, unknown>> & { title: string },
  ): Json => ({
    id,
    userId: PERSON.farid,
    departmentId: DEPT.field,
    status: "in_progress",
    priority: "medium",
    previousStatus: null,
    currentStatus: "in_progress",
    picUserId: learnerId,
    dueDate: day(10),
    estimatedHours: 8,
    closureDueDate: null,
    completedAt: null,
    remarks: null,
    parentTaskId: null,
    source: null,
    odosContractId: null,
    createdAt: day(-20),
    updatedAt: day(-2),
    ...fields,
    // The Master List shows the description; most tasks use the title as it.
    description: fields.description ?? fields.title,
  });
  return [
    t(TASK.vendorReport, {
      title: "DEMO Monthly vendor performance report",
      priority: "high",
      previousStatus: "in_progress",
      currentStatus: "in_progress",
      dueDate: day(-3),
      estimatedHours: 12,
      remarks: "Two of three vendor scores received.",
      createdAt: day(-25),
    }),
    t(TASK.vendorReportSub, {
      title: "Chase missing vendor score (DEMO Vendor C)",
      parentTaskId: TASK.vendorReport,
      priority: "high",
      currentStatus: "pending",
      dueDate: day(-1),
      estimatedHours: 2,
      createdAt: day(-10),
    }),
    t(TASK.siteAudit, {
      title: "DEMO Site safety audit, Block B",
      priority: "high",
      previousStatus: "yet_to_start",
      currentStatus: "yet_to_start",
      dueDate: day(2),
      estimatedHours: 6,
      createdAt: day(-8),
    }),
    t(TASK.toolboxTalk, {
      title: "Weekly toolbox talk slides",
      priority: "low",
      previousStatus: "completed",
      currentStatus: "completed",
      dueDate: day(-6),
      estimatedHours: 3,
      createdAt: day(-30),
    }),
    t(TASK.pumpSchedule, {
      title: "DEMO Pump maintenance schedule 2027",
      departmentId: DEPT.planning,
      picUserId: PERSON.daniel,
      priority: "medium",
      previousStatus: "in_progress",
      currentStatus: "delayed",
      dueDate: day(-9),
      estimatedHours: 16,
      createdAt: day(-40),
    }),
    t(TASK.ppeStock, {
      title: "Check PPE stock levels",
      picUserId: PERSON.aisyah,
      priority: "medium",
      previousStatus: "yet_to_start",
      currentStatus: "in_progress",
      dueDate: day(5),
      estimatedHours: 4,
      createdAt: day(-6),
    }),
    t(TASK.invoiceBacklog, {
      title: "DEMO Clear invoice backlog for November",
      departmentId: DEPT.fin,
      picUserId: PERSON.mei,
      priority: "high",
      previousStatus: "pending",
      currentStatus: "in_progress",
      dueDate: day(4),
      estimatedHours: 20,
      createdAt: day(-15),
    }),
    t(TASK.trainingPlan, {
      title: "DEMO 2027 training plan",
      departmentId: DEPT.hr,
      picUserId: PERSON.ravi,
      priority: "medium",
      previousStatus: "yet_to_start",
      currentStatus: "yet_to_start",
      dueDate: day(30),
      estimatedHours: 10,
      createdAt: day(-4),
    }),
    // Parking Lot: ideas raised for later, not yet planned.
    t(TASK.parkingCanteen, {
      title: "DEMO Idea: shaded parking near the canteen",
      status: "parking_lot",
      previousStatus: null,
      currentStatus: null,
      picUserId: null,
      dueDate: null,
      estimatedHours: null,
      priority: "low",
      departmentId: DEPT.field,
      createdAt: day(-12),
    }),
    t(TASK.parkingShuttle, {
      title: "DEMO Idea: morning shuttle from the LRT station",
      status: "parking_lot",
      previousStatus: null,
      currentStatus: null,
      picUserId: null,
      dueDate: null,
      estimatedHours: null,
      priority: "medium",
      departmentId: DEPT.field,
      createdAt: day(-5),
    }),
    // Raised from a meeting.
    t(TASK.meetingAction, {
      title: "DEMO Confirm crane hire dates with the vendor",
      source: "meeting_tracker",
      picUserId: PERSON.daniel,
      departmentId: DEPT.planning,
      previousStatus: "yet_to_start",
      currentStatus: "in_progress",
      dueDate: day(3),
      estimatedHours: 2,
      createdAt: day(-7),
    }),
    // Closed in earlier periods: Archive > Master List (Complete).
    t(TASK.doneMonthly, {
      title: "DEMO October site inspection report",
      status: "done",
      previousStatus: "completed",
      currentStatus: "completed",
      dueDate: day(-40),
      completedAt: day(-2),
      createdAt: day(-70),
    }),
    t(TASK.doneCrew, {
      title: "DEMO Crew roster for Q4",
      status: "done",
      picUserId: PERSON.aisyah,
      previousStatus: "completed",
      currentStatus: "completed",
      dueDate: day(-50),
      completedAt: day(-52),
      createdAt: day(-80),
    }),
  ];
}

export function remarks(learnerId: string, learnerFirstName: string | null): Json[] {
  return [
    {
      id: "tut-remark-1",
      taskId: TASK.vendorReport,
      text: "Two of three vendor scores received.",
      createdAt: day(-2),
      userId: learnerId,
      userName: learnerFirstName,
      userEmail: null,
    },
    {
      id: "tut-remark-2",
      taskId: TASK.vendorReport,
      text: "Vendor list confirmed with Farid.",
      createdAt: day(-9),
      userId: PERSON.farid,
      userName: "Farid",
      userEmail: null,
    },
  ];
}

/** Archive > Recently Deleted. */
export function deletedTasks(): Json[] {
  return [
    {
      id: "tut-deleted-1",
      taskId: "tut00090-forklift-licence",
      title: "DEMO Forklift licence renewal for crew",
      deletedByName: "Daniel Lim",
      deletedAt: day(-1),
      subtaskCount: 1,
      snapshot: {
        id: "tut00090-forklift-licence",
        userId: PERSON.daniel,
        departmentId: DEPT.field,
        title: "DEMO Forklift licence renewal for crew",
        description: "Deleted by mistake while tidying the list.",
        status: "in_progress",
        priority: "high",
        previousStatus: "in_progress",
        currentStatus: "pending",
        picUserId: PERSON.daniel,
        dueDate: day(6),
        estimatedHours: 3,
        closureDueDate: null,
        completedAt: null,
        remarks: null,
        parentTaskId: null,
        source: null,
        odosContractId: null,
        createdAt: day(-14),
        updatedAt: day(-1),
      },
    },
    {
      id: "tut-deleted-2",
      taskId: "tut00091-toolbox-duplicate",
      title: "Weekly toolbox talk slides (duplicate)",
      deletedByName: "Farid Hassan",
      deletedAt: day(-4),
      subtaskCount: 0,
      snapshot: null,
    },
  ];
}

/** Routine work for the Workload Tracker. */
export function routines(learnerId: string): Json[] {
  const r = (id: string, staffUserId: string, departmentId: string, title: string, hoursPerDay: number, weekdays: number[]) => ({
    id,
    departmentId,
    staffUserId,
    title,
    hoursPerDay,
    weekdays,
    createdByUserId: PERSON.farid,
    createdAt: day(-60),
    updatedAt: day(-60),
  });
  return [
    r("tut-routine-1", learnerId, DEPT.field, "DEMO Daily site walk", 1.5, [1, 2, 3, 4, 5]),
    r("tut-routine-2", PERSON.aisyah, DEPT.field, "DEMO Crew briefing", 1, [1, 2, 3, 4, 5]),
    r("tut-routine-3", PERSON.daniel, DEPT.planning, "DEMO Weekly schedule update", 3, [1]),
  ];
}

/** The bell. */
export function notifications(learnerId: string): Json[] {
  return [
    {
      id: "tut-notif-1",
      userId: learnerId,
      taskId: TASK.siteAudit,
      message: "You were assigned: DEMO Site safety audit, Block B",
      read: false,
      createdAt: day(-1),
    },
    {
      id: "tut-notif-2",
      userId: learnerId,
      taskId: TASK.vendorReport,
      message: "Overdue: DEMO Monthly vendor performance report",
      read: false,
      createdAt: day(-2),
    },
    {
      id: "tut-notif-3",
      userId: learnerId,
      taskId: TASK.toolboxTalk,
      message: "Farid Hassan commented on Weekly toolbox talk slides",
      read: true,
      createdAt: day(-6),
    },
  ];
}
