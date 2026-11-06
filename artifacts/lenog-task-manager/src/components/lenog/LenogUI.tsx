import { useState, type ReactNode, type CSSProperties } from "react";
import { FileDown, LayoutDashboard, ListTodo, Table2 } from "lucide-react";
import { Link } from "wouter";
import type { Task } from "@workspace/api-client-react";

export function LenogBrand() {
  return (
    <div className="lenog-brand">
      <svg
        viewBox="0 0 36 36"
        width="30"
        height="30"
        aria-label="LENOG logo"
        role="img"
      >
        <path fill="#76cbb8" d="M15 3 2 25h8L19 9z" />
        <path fill="#168e75" d="m22 4 13 22h-9L17 11z" />
        <path fill="#17b294" d="m12 26-5 8h23l-5-8z" />
      </svg>
      <div className="lenog-brand-text">
        <strong>Lenog Task MS</strong>
        <span>Task Management System</span>
      </div>
    </div>
  );
}
export function PageHeader({
  title,
  live = false,
  children,
}: {
  title: string;
  live?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="lenog-page-header">
      <div className="flex items-center gap-3 min-w-0">
        <LayoutDashboard size={21} className="text-[#00856a] shrink-0" />
        <h1>{title}</h1>
        {live && <span className="lenog-live">Live data</span>}
      </div>
      <div className="flex items-center gap-2 flex-wrap">{children}</div>
    </div>
  );
}
export function ExportPDFButton() {
  return (
    <button
      type="button"
      className="lenog-button"
      onClick={() => window.print()}
    >
      <FileDown size={15} />
      Export PDF
    </button>
  );
}
export function KPICard({
  title,
  value,
  note,
  color = "#00856a",
}: {
  title: string;
  value: string | number;
  note: string;
  color?: string;
}) {
  return (
    <article
      className="lenog-kpi"
      style={{ "--kpi-color": color } as CSSProperties}
    >
      <p>{title}</p>
      <strong>{value}</strong>
      <span>{note}</span>
    </article>
  );
}
export function AnalyticsCard({
  title,
  note,
  children,
  table,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  table?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="lenog-analytics">
      <div className="lenog-card-heading">
        <div>
          <h3>{title}</h3>
          {note && <p>{note}</p>}
        </div>
        {table && (
          <button
            className="lenog-table-toggle"
            type="button"
            aria-pressed={showTable}
            onClick={() => setShowTable((v) => !v)}
          >
            <Table2 size={14} />
            {showTable ? "Chart" : "Table"}
          </button>
        )}
      </div>
      {showTable ? table : children}
    </section>
  );
}
export function EmptyState({
  title = "No tasks to display",
  description = "Try adjusting the dashboard filters.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="lenog-empty">
      <ListTodo size={27} />
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}
export function isComplete(task: Task) {
  return task.status === "done" || task.currentStatus === "completed";
}
export function isOverdue(task: Task, now = new Date()) {
  if (isComplete(task) || !task.dueDate) return false;
  const due = new Date(task.dueDate);
  due.setHours(23, 59, 59, 999);
  return due.getTime() < now.getTime();
}
export function taskStatus(task: Task) {
  if (isComplete(task)) return "Completed";
  if (isOverdue(task)) return "Overdue";
  if (task.currentStatus === "pending") return "Pending";
  if (task.currentStatus === "delayed") return "Delayed";
  if (
    task.currentStatus === "in_progress" ||
    (!task.currentStatus && task.status === "in_progress")
  )
    return "In Progress";
  return "Open";
}
export function StatusBadge({ value }: { value: string }) {
  return (
    <span
      className={`lenog-badge status-${value.toLowerCase().replaceAll(" ", "-")}`}
    >
      {value}
    </span>
  );
}
export function PriorityBadge({ value }: { value: string }) {
  return <span className={`lenog-badge priority-${value}`}>{value}</span>;
}
export function BreakdownTable({
  data,
}: {
  data: { name: string; value: number }[];
}) {
  return (
    <div className="overflow-auto">
      <table className="lenog-data-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.name}>
              <td>{d.name}</td>
              <td>{d.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function TaskDataTable({
  tasks,
  userName,
  departmentName,
  emptyTitle,
  showSource = false,
}: {
  tasks: Task[];
  userName: (id?: string | null) => string;
  departmentName: (id?: string | null) => string;
  emptyTitle?: string;
  showSource?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<"asc" | "desc">("asc");
  const sorted = [...tasks].sort(
    (a, b) =>
      (sort === "asc" ? 1 : -1) *
      ((a.dueDate ? new Date(a.dueDate).getTime() : Infinity) -
        (b.dueDate ? new Date(b.dueDate).getTime() : Infinity)),
  );
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(tasks.length / 8) - 1),
  );
  if (!tasks.length) return <EmptyState title={emptyTitle} />;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="lenog-data-table">
          <thead>
            <tr>
              <th>Task ID</th>
              <th>Task / Action</th>
              <th>Owner</th>
              <th>Department</th>
              {showSource && <th>Source</th>}
              <th>
                <button
                  type="button"
                  onClick={() => setSort((v) => (v === "asc" ? "desc" : "asc"))}
                >
                  Due Date {sort === "asc" ? "↑" : "↓"}
                </button>
              </th>
              <th>Priority</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sorted.slice(currentPage * 8, currentPage * 8 + 8).map((task) => (
              <tr key={task.id}>
                <td className="font-mono text-xs" title={task.id}>
                  {task.id.slice(0, 8).toUpperCase()}
                </td>
                <td className="min-w-48">
                  <Link
                    href={`/tasks/${task.id}`}
                    className="font-medium text-[#00856a] hover:underline"
                  >
                    {task.title || task.description}
                  </Link>
                </td>
                <td>{userName(task.picUserId)}</td>
                <td>{departmentName(task.departmentId)}</td>
                {showSource && (
                  <td>{task.source?.replaceAll("_", " ") || "Parking lot"}</td>
                )}
                <td className="whitespace-nowrap">
                  {formatDate(task.dueDate)}
                </td>
                <td>
                  <PriorityBadge value={task.priority} />
                </td>
                <td>
                  <StatusBadge value={taskStatus(task)} />
                </td>
                <td>
                  <Link
                    href={`/tasks/${task.id}`}
                    className="text-[#00856a] hover:underline"
                  >
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tasks.length > 8 && (
        <div className="lenog-pagination">
          <span>
            {currentPage * 8 + 1}–{Math.min(currentPage * 8 + 8, tasks.length)}{" "}
            of {tasks.length}
          </span>
          <button
            className="lenog-button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </button>
          <button
            className="lenog-button"
            disabled={(currentPage + 1) * 8 >= tasks.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
export function formatDate(date?: string | null) {
  return date
    ? new Date(date).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";
}
