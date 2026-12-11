/**
 * Dummy data for the screens that keep their records as JSON in the browser
 * and in the server's key value store (`/api/strategic-data/:key`): the
 * Strategic Goal Tracker (SG, DSO, OKR, Action Plan), DCT, Meeting Tracker
 * minutes and action items, Parameters, Org Chart and Job Role.
 *
 * The same seed fills both the fake server and the fake browser storage, so
 * the screens see one consistent picture whichever they read first.
 */
import type { Json } from "../sandbox-kit";
import { DEPT, PERSON } from "./people";
import { TASK, day } from "./tasks";

const dateOnly = (offset: number) => day(offset).slice(0, 10);

export const STRATEGIC = {
  sg: "SG-DEMO-01",
  dsoOps: "OPS-DSO-001",
  okrOps: "OPS-OKR-001",
  okrOps2: "OPS-OKR-002",
} as const;

export function strategicSeed(learnerId: string): Record<string, unknown> {
  const sg_rows = [
    {
      id: "tut-sg-1",
      sgCode: STRATEGIC.sg,
      description: "DEMO Zero lost time injuries across all sites",
      targetYear: 2027,
      progress: 40,
      status: "on_track",
    },
    {
      id: "tut-sg-2",
      sgCode: "SG-DEMO-02",
      description: "DEMO Collect every invoice within 60 days",
      targetYear: 2027,
      progress: 25,
      status: "at_risk",
    },
  ];
  const dso_rows = [
    {
      id: "tut-dso-1",
      dsoId: STRATEGIC.dsoOps,
      department: "DEMO Operations",
      objective: "DEMO Make every site audit-ready",
      primarySG: STRATEGIC.sg,
      secondarySG: "",
      tertiarySG: "",
      weightage: 60,
      progress: 35,
    },
    {
      id: "tut-dso-2",
      dsoId: "FIN-DSO-001",
      department: "DEMO Finance",
      objective: "DEMO Shorten the billing cycle",
      primarySG: "SG-DEMO-02",
      secondarySG: "",
      tertiarySG: "",
      weightage: 100,
      progress: 25,
    },
  ];
  const okr_rows = [
    {
      id: "tut-okr-1",
      okrId: STRATEGIC.okrOps,
      linkedDso: `${STRATEGIC.dsoOps} — DEMO Make every site audit-ready`,
      objective: "DEMO Audit every active site each quarter",
      keyResult: "4 of 4 sites audited with no critical findings",
      weightage: 60,
      progress: 50,
      remarks: [],
    },
    {
      id: "tut-okr-2",
      okrId: STRATEGIC.okrOps2,
      linkedDso: `${STRATEGIC.dsoOps} — DEMO Make every site audit-ready`,
      objective: "DEMO Train every crew on the new checklist",
      keyResult: "100% of crew members trained",
      weightage: 40,
      progress: 20,
      remarks: [],
    },
  ];
  const ap_rows = [
    {
      id: "tut-ap-1",
      apId: "OPS-AP-001",
      okrId: STRATEGIC.okrOps,
      description: "DEMO Draft the site audit checklist",
      assignee: learnerId,
      dueDate: dateOnly(7),
      priority: "High",
      weightage: 50,
      status: "Ongoing",
      progress: 60,
      remarks: [],
    },
    {
      id: "tut-ap-2",
      apId: "OPS-AP-002",
      okrId: STRATEGIC.okrOps,
      description: "DEMO Book auditors for Block B and Block C",
      assignee: PERSON.aisyah,
      dueDate: dateOnly(14),
      priority: "Medium",
      weightage: 50,
      status: "Yet to Start",
      progress: 0,
      remarks: [],
    },
  ];
  const task_okr_map = { [TASK.siteAudit]: STRATEGIC.okrOps };
  const master_list_weightage_map = { [TASK.siteAudit]: 100 };

  const dct_rows = [
    {
      id: "tut-dct-1",
      dctCode: "OPS-DCT-001",
      description: "DEMO Site readiness for the client audit",
      department: "DEMO Operations",
      assignee: learnerId,
      linkedDSO: `${STRATEGIC.dsoOps} — DEMO Make every site audit-ready`,
      progress: 0,
      status: "on_track",
      subTasks: [
        { id: TASK.siteAudit, title: "DEMO Site safety audit, Block B", status: "in_progress", priority: "high", dueDate: day(2), departmentId: DEPT.field, currentStatus: "yet_to_start", picUserId: learnerId },
        { id: TASK.toolboxTalk, title: "Weekly toolbox talk slides", status: "in_progress", priority: "low", dueDate: day(-6), departmentId: DEPT.field, currentStatus: "completed", picUserId: learnerId },
      ],
      permDeptIds: [DEPT.ops, DEPT.field, DEPT.planning],
    },
  ];

  const params_mgmt_agenda_ref = [
    { id: "tut-agenda-1", description: "Safety", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
    { id: "tut-agenda-2", description: "Client and vendors", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
    { id: "tut-agenda-3", description: "Manpower", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
  ];
  const params_mgmt_status = [
    { id: "tut-status-1", label: "Open", color: "cyan", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
    { id: "tut-status-2", label: "On Hold", color: "yellow", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
    { id: "tut-status-3", label: "Closed", color: "green", createdBy: "Farid Hassan", createdDate: dateOnly(-60) },
  ];
  const meeting_minutes_entries = [
    {
      id: "tut-mm-1",
      date: dateOnly(-7),
      agendaRef: "Client and vendors",
      discussion: "DEMO Crane vendor has not confirmed hire dates for Block C.",
      decision: "Daniel to confirm dates this week.",
      owner: [PERSON.daniel],
      linkedTaskId: "ACT-001",
      createTask: false,
    },
    {
      id: "tut-mm-2",
      date: dateOnly(-7),
      agendaRef: "Safety",
      discussion: "DEMO Two near misses reported at Block B last month.",
      decision: "Site safety audit to go ahead before the client visit.",
      owner: [learnerId],
      linkedTaskId: "",
      createTask: false,
    },
  ];
  const meeting_tracker_mat_entries = [
    {
      id: "tut-mat-1",
      taskId: "ACT-001",
      agendaRef: "Client and vendors",
      description: "DEMO Confirm crane hire dates with the vendor",
      owner: PERSON.daniel,
      status: "Open",
      dueDate: dateOnly(3),
      recoveryPlan: "",
      minutesLink: "tut-mm-1",
    },
  ];

  const job_role_categories = [
    { id: "tut-cat-1", name: "Executive" },
    { id: "tut-cat-2", name: "Non-Executive" },
  ];
  const job_role_grades = [
    { id: "tut-grade-1", category: "Executive", name: "E1" },
    { id: "tut-grade-2", category: "Executive", name: "E2" },
    { id: "tut-grade-3", category: "Non-Executive", name: "N1" },
  ];
  const job_role_rows = [
    { id: "tut-role-1", category: "Executive", title: "DEMO Site Engineer", departmentId: DEPT.ops, subDepartmentId: DEPT.field, grade: "E1" },
    { id: "tut-role-2", category: "Executive", title: "DEMO Planner", departmentId: DEPT.ops, subDepartmentId: DEPT.planning, grade: "E1" },
    { id: "tut-role-3", category: "Executive", title: "DEMO Operations Manager", departmentId: DEPT.ops, subDepartmentId: "", grade: "E2" },
    { id: "tut-role-4", category: "Non-Executive", title: "DEMO Billing Clerk", departmentId: DEPT.fin, subDepartmentId: "", grade: "N1" },
  ];
  const org_chart_assignments = { __center__: PERSON.farid, [DEPT.ops]: PERSON.farid, [DEPT.fin]: PERSON.mei, [DEPT.hr]: PERSON.ravi };
  const user_positions = {
    [learnerId]: "DEMO Site Engineer",
    [PERSON.aisyah]: "DEMO Site Engineer",
    [PERSON.daniel]: "DEMO Planner",
    [PERSON.farid]: "DEMO Operations Manager",
    [PERSON.mei]: "DEMO Billing Clerk",
    [PERSON.ravi]: "DEMO HR Executive",
  };

  return {
    sg_rows,
    dso_rows,
    okr_rows,
    ap_rows,
    task_okr_map,
    master_list_weightage_map,
    dct_rows,
    params_mgmt_agenda_ref,
    params_mgmt_status,
    meeting_minutes_entries,
    meeting_tracker_mat_entries,
    job_role_categories,
    job_role_grades,
    job_role_rows,
    org_chart_assignments,
    user_positions,
  };
}

/** Keys the server's key value store holds (DCT, Job Role and Org Chart live only in the browser). */
export const SERVER_KEYS = [
  "sg_rows",
  "dso_rows",
  "okr_rows",
  "ap_rows",
  "task_okr_map",
  "master_list_weightage_map",
  "params_mgmt_agenda_ref",
  "params_mgmt_status",
  "meeting_minutes_entries",
  "meeting_tracker_mat_entries",
];

export type StrategicStore = Map<string, unknown>;

export function serverStore(seed: Record<string, unknown>): StrategicStore {
  const store: StrategicStore = new Map();
  for (const k of SERVER_KEYS) if (k in seed) store.set(k, structuredClone(seed[k]));
  return store;
}

export type { Json };
