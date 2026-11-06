import { useQuery } from "@tanstack/react-query";
import type { Task } from "@workspace/api-client-react";
import {
  AnalyticsCard,
  PriorityBadge,
  StatusBadge,
  formatDate,
  isComplete,
  isOverdue,
  taskStatus,
} from "./LenogUI";

type Remark = {
  id: string;
  text: string;
  createdAt: string;
  userName: string | null;
  userEmail: string | null;
};
export function TaskSummary({
  task,
  userName,
  departmentName,
}: {
  task: Task;
  userName: (id?: string | null) => string;
  departmentName: string;
}) {
  const due = task.dueDate ? new Date(task.dueDate) : null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (due) due.setHours(0, 0, 0, 0);
  const days = due
    ? Math.round((due.getTime() - today.getTime()) / 86400000)
    : null;
  return (
    <div className="lenog-detail-info">
      <AnalyticsCard title="Task Information">
        <dl>
          <dt>Task ID</dt>
          <dd title={task.id}>{task.id.slice(0, 8).toUpperCase()}</dd>
          <dt>Department</dt>
          <dd>{departmentName}</dd>
          <dt>Priority</dt>
          <dd>
            <PriorityBadge value={task.priority} />
          </dd>
          <dt>Source</dt>
          <dd>{task.source?.replaceAll("_", " ") || "Master list"}</dd>
        </dl>
      </AnalyticsCard>
      <AnalyticsCard title="Responsibility & Schedule">
        <dl>
          <dt>Assigned by</dt>
          <dd>{userName(task.userId)}</dd>
          <dt>Assigned to</dt>
          <dd>{userName(task.picUserId)}</dd>
          <dt>Registered</dt>
          <dd>{formatDate(task.createdAt)}</dd>
          <dt>Due date</dt>
          <dd>{formatDate(task.dueDate)}</dd>
          <dt>Completed</dt>
          <dd>{formatDate(task.completedAt)}</dd>
        </dl>
      </AnalyticsCard>
      <AnalyticsCard title="Progress">
        <dl>
          <dt>Current status</dt>
          <dd>
            <StatusBadge value={taskStatus(task)} />
          </dd>
          <dt>Estimated hours</dt>
          <dd>{task.estimatedHours ?? "Not recorded"}</dd>
          <dt>{isOverdue(task) ? "Days overdue" : "Days remaining"}</dt>
          <dd>
            {isComplete(task)
              ? "—"
              : days === null
                ? "No due date"
                : Math.abs(days)}
          </dd>
          <dt>Last updated</dt>
          <dd>{formatDate(task.updatedAt)}</dd>
        </dl>
      </AnalyticsCard>
    </div>
  );
}
export function TaskTimeline({ task }: { task: Task }) {
  const {
    data: remarks,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["task-remarks", task.id],
    queryFn: async () => {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/remarks`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error("Unable to load history");
      return res.json() as Promise<Remark[]>;
    },
  });
  const events = [
    { id: "created", title: "Task created", date: task.createdAt, text: "" },
    ...(task.completedAt
      ? [
          {
            id: "completed",
            title: "Completion recorded",
            date: task.completedAt,
            text: "",
          },
        ]
      : []),
    ...(remarks ?? []).map((r) => ({
      id: r.id,
      title: `Comment · ${r.userName || r.userEmail || "User"}`,
      date: r.createdAt,
      text: r.text,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return (
    <AnalyticsCard
      title="Activity Timeline"
      note="Recorded creation, completion and comments"
    >
      <div className="lenog-timeline">
        {events.map((e) => (
          <div key={e.id}>
            <strong>{e.title}</strong>
            <time dateTime={e.date}>
              {new Date(e.date).toLocaleString("en-GB")}
            </time>
            {e.text && <p>{e.text}</p>}
          </div>
        ))}
      </div>
      {isLoading && (
        <p role="status" className="lenog-caption mt-4">
          Loading comments…
        </p>
      )}
      {isError && (
        <p role="alert" className="lenog-caption mt-4">
          Comments could not be loaded.{" "}
          <button
            type="button"
            onClick={() => void refetch()}
            className="underline"
          >
            Retry
          </button>
        </p>
      )}
    </AnalyticsCard>
  );
}
