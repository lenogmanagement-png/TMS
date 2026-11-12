// Matches CreateTaskBody and the existing task/department schema. No database writes here.
export const HEADERS = ["Description", "Priority", "Department", "Sub-Department", "Previous Status", "Current Status", "Due Date (DD/MM/YYYY)"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export const STATUSES = ["yet_to_start", "completed", "in_progress", "pending", "delayed"] as const;
export const MAX_ROWS = 1000;
export type Department = { id: string; name: string; parentId?: string | null };
export type RawTaskRow = { rowNum: number; values: string[] };
export type RowResult = { rowNum: number; description: string; department: string; status: "complete" | "failed"; error?: string; preview?: string };
export type ParsedTaskRow = {
  rowNum: number; title: string; description: string; priority: typeof PRIORITIES[number];
  departmentId: string; dueDate?: string; previousStatus?: typeof STATUSES[number];
  currentStatus?: typeof STATUSES[number]; department: string; source: RawTaskRow;
};
const normalize = (s: string) => s.trim().toLowerCase();

export function parseDueDate(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (!match) throw new Error("Enter a real calendar date as DD/MM/YYYY, for example 30/04/2026.");
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 9999 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new Error("Enter a real calendar date as DD/MM/YYYY (years 1900–9999).");
  return date.toISOString();
}

export function validateTaskRows(rows: RawTaskRow[], departments: Department[]) {
  if (!rows.length) throw new Error("No task rows found. Enter tasks below the header row.");
  if (rows.length > MAX_ROWS) throw new Error(`Import at most ${MAX_ROWS} tasks per file.`);
  const tasks: ParsedTaskRow[] = [];
  const results: RowResult[] = [];
  for (const row of rows) {
    const values = row.values.map((v) => v.trim());
    const [description, priorityInput, department, subDepartment, previousInput, currentInput, dueInput] = values;
    const errors: string[] = [];
    const error = (index: number, correction: string) => errors.push(`${HEADERS[index]}: ${JSON.stringify(values[index] || "(blank)")} — ${correction}`);
    if (!description) error(0, "Enter a task description.");
    const priority = normalize(priorityInput) || "medium";
    if (!PRIORITIES.includes(priority as typeof PRIORITIES[number])) error(1, `Choose ${PRIORITIES.join(", ")} (blank defaults to medium).`);
    const parents = departments.filter((d) => !d.parentId && normalize(d.name) === normalize(department));
    if (parents.length !== 1) error(2, parents.length > 1 ? "Department name is ambiguous. Ask an administrator to make configuration names unique." : "Choose an existing top-level Department from a fresh template.");
    let departmentId = parents[0]?.id;
    if (subDepartment) {
      const children = departments.filter((d) => d.parentId === departmentId && normalize(d.name) === normalize(subDepartment));
      if (!departmentId || children.length !== 1) error(3, "Choose a Sub-Department belonging to the selected Department, or leave blank.");
      else departmentId = children[0].id;
    }
    const previousStatus = normalize(previousInput).replace(/\s+/g, "_");
    const currentStatus = normalize(currentInput).replace(/\s+/g, "_");
    for (const [index, status] of [[4, previousStatus], [5, currentStatus]] as const) {
      if (status && !STATUSES.includes(status as typeof STATUSES[number])) error(index, `Choose ${STATUSES.join(", ")}, or leave blank for none.`);
    }
    let dueDate: string | undefined;
    try { dueDate = parseDueDate(dueInput); } catch (e) { error(6, (e as Error).message); }
    const deptDisplay = [department, subDepartment].filter(Boolean).join(" / ");
    results.push({ rowNum: row.rowNum, description, department: deptDisplay, status: errors.length ? "failed" : "complete", error: errors.length ? errors.join("; ") : undefined,
      preview: `Priority: ${priority} · Previous: ${previousStatus || "none"} · Current: ${currentStatus || "none"} · Due: ${dueInput || "none"}` });
    if (!errors.length) tasks.push({ rowNum: row.rowNum, title: description.slice(0, 100), description, priority: priority as ParsedTaskRow["priority"], departmentId: departmentId!, dueDate,
      previousStatus: previousStatus as ParsedTaskRow["previousStatus"] || undefined, currentStatus: currentStatus as ParsedTaskRow["currentStatus"] || undefined, department: deptDisplay, source: row });
  }
  return { tasks, results };
}
