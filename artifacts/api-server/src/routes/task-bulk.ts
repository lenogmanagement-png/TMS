import { Router, type IRouter } from "express";
import { db, departmentsTable, tasksTable } from "@workspace/db";
import { CreateTaskBody } from "@workspace/api-zod";
import { MAX_ROWS, validateTaskRows, type RawTaskRow } from "@workspace/task-bulk";

const router: IRouter = Router();
router.post("/tasks/bulk", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  const rows: unknown = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS || rows.some((r) =>
    !r || !Number.isInteger(r.rowNum) || r.rowNum < 2 || !Array.isArray(r.values) || r.values.length !== 7 || r.values.some((v: unknown) => typeof v !== "string"))) {
    res.status(400).json({ error: `Provide 1–${MAX_ROWS} rows with an Excel row number and seven text values.` }); return;
  }
  try {
    const outcome = await db.transaction(async (tx) => {
      // Keep configuration stable between validation and insertion. No existing task is updated.
      const departments = await tx.select().from(departmentsTable).for("share");
      const validated = validateTaskRows(rows as RawTaskRow[], departments);
      if (validated.results.some((r) => r.status === "failed")) return { errors: validated.results };
      const values = validated.tasks.map((task) => {
        const { title, description, priority, departmentId, dueDate, previousStatus, currentStatus } = task;
        const parsed = CreateTaskBody.parse({ title, description, priority, departmentId, dueDate, previousStatus, currentStatus, status: "todo" });
        return { ...parsed, userId: req.user.id };
      });
      await tx.insert(tasksTable).values(values);
      return { rows: validated.results, totalSuccess: values.length, totalFailed: 0 };
    });
    if (outcome.errors) res.status(400).json({ error: "Import blocked. Correct the reported cells and validate again. No tasks were created.", rows: outcome.errors });
    else res.status(201).json(outcome);
  } catch {
    res.status(500).json({ error: "Import failed and was rolled back. No tasks were created. Refresh the template and validate again." });
  }
});
export default router;
