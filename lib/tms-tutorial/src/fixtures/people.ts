/**
 * Dummy organisation for the tutorial: departments and people.
 *
 * Every name is invented and every department says DEMO, so nothing here can
 * be mistaken for a real record. Ids start with "tut-", which no real id does
 * (real ids are UUIDs), so a dummy record can never match a real one.
 */
import type { Json } from "../sandbox-kit";

export const DEPT = {
  ops: "tut-dept-ops",
  field: "tut-dept-ops-field",
  planning: "tut-dept-ops-planning",
  fin: "tut-dept-fin",
  hr: "tut-dept-hr",
  /** An "all departments" department, as management sits in: its people can be meeting action owners. */
  mgmt: "tut-dept-mgmt",
} as const;

const CREATED = "2026-01-05T01:00:00.000Z";

export function departments(): Json[] {
  const row = (id: string, name: string, parentId: string | null, dct: string | null, description: string, isAllDepartment = false) => ({
    id,
    userId: "tut-user-admin",
    parentId,
    name,
    description,
    dctAbbreviation: dct,
    isAllDepartment,
    createdAt: CREATED,
    updatedAt: CREATED,
  });
  return [
    row(DEPT.ops, "DEMO Operations", null, "OPS", "Site work and field crews (tutorial data)"),
    row(DEPT.field, "DEMO Field Services", DEPT.ops, null, "Field crews"),
    row(DEPT.planning, "DEMO Planning", DEPT.ops, null, "Job planning and scheduling"),
    row(DEPT.fin, "DEMO Finance", null, "FIN", "Billing and payments (tutorial data)"),
    row(DEPT.hr, "DEMO Human Resources", null, "HRD", "People and training (tutorial data)"),
    row(DEPT.mgmt, "DEMO Management", null, "MGT", "Management team across all departments (tutorial data)", true),
  ];
}

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  parentDeptId: string;
  subDeptId: string | null;
  role: "user" | "admin";
}

/** Colleagues the learner works with. The learner is added from the real account. */
export const PEOPLE: Person[] = [
  { id: "tut-user-aisyah", firstName: "Aisyah", lastName: "Rahman", email: "aisyah.demo@example.invalid", parentDeptId: DEPT.ops, subDeptId: DEPT.field, role: "user" },
  { id: "tut-user-daniel", firstName: "Daniel", lastName: "Lim", email: "daniel.demo@example.invalid", parentDeptId: DEPT.ops, subDeptId: DEPT.planning, role: "user" },
  { id: "tut-user-admin", firstName: "Farid", lastName: "Hassan", email: "farid.demo@example.invalid", parentDeptId: DEPT.mgmt, subDeptId: null, role: "admin" },
  { id: "tut-user-mei", firstName: "Mei Ling", lastName: "Tan", email: "meiling.demo@example.invalid", parentDeptId: DEPT.fin, subDeptId: null, role: "user" },
  { id: "tut-user-ravi", firstName: "Ravi", lastName: "Kumar", email: "ravi.demo@example.invalid", parentDeptId: DEPT.hr, subDeptId: null, role: "user" },
];

export const PERSON = {
  aisyah: "tut-user-aisyah",
  daniel: "tut-user-daniel",
  farid: "tut-user-admin",
  mei: "tut-user-mei",
  ravi: "tut-user-ravi",
} as const;

/** The learner's name as other screens show it. */
export function learnerName(user: Json): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || String(user.email ?? "You");
}

/** GET /api/users: the learner first, then colleagues. */
export function users(learner: Json): Json[] {
  return [
    {
      id: learner.id,
      email: learner.email ?? null,
      firstName: learner.firstName ?? null,
      lastName: learner.lastName ?? null,
      profileImageUrl: null,
      createdAt: CREATED,
    },
    ...PEOPLE.map((p) => ({
      id: p.id,
      email: p.email,
      firstName: p.firstName,
      lastName: p.lastName,
      profileImageUrl: null,
      createdAt: CREATED,
    })),
  ];
}

/** GET /api/users/permissions. */
export function permissions(learner: Json): Record<string, Json> {
  const out: Record<string, Json> = {
    [String(learner.id)]: {
      canCreate: true,
      parentDeptId: DEPT.ops,
      subDeptId: DEPT.field,
      role: learner.role ?? "user",
      isDisabled: false,
      isMasterDepartment: false,
      secondaryDeptId: null,
    },
  };
  for (const p of PEOPLE) {
    out[p.id] = {
      canCreate: true,
      parentDeptId: p.parentDeptId,
      subDeptId: p.subDeptId,
      role: p.role,
      isDisabled: false,
      isMasterDepartment: false,
      secondaryDeptId: null,
    };
  }
  return out;
}

/** Display name by id, for screens that store names (attendance, deleted by). */
export function nameOf(id: string, learner: Json): string {
  if (id === learner.id) return learnerName(learner);
  const p = PEOPLE.find((x) => x.id === id);
  return p ? `${p.firstName} ${p.lastName}` : "—";
}
