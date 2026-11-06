import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useListTasks,
  useListDepartments,
  type Task,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import {
  AnalyticsCard,
  EmptyState,
  KPICard,
  PageHeader,
  TaskDataTable,
  isComplete,
  isOverdue,
} from "@/components/lenog/LenogUI";

export default function OpenActions() {
  const { data, isLoading, isError, refetch } = useListTasks();
  return (
    <div className="space-y-5">
      <PageHeader title="OPEN ACTION ITEMS" />
      {isError && (
        <div role="alert" className="lenog-error">
          Unable to load action items.{" "}
          <button className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      )}
      <OpenActionsContent
        tasks={data?.tasks ?? []}
        isLoading={isLoading}
        isError={isError}
      />
    </div>
  );
}
export function OpenActionsContent({
  tasks,
  isLoading,
  isError,
}: {
  tasks: Task[];
  isLoading?: boolean;
  isError?: boolean;
}) {
  const { can } = useRoleAccess();
  const { data: departments } = useListDepartments();
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: async () => {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) throw new Error("Unable to load owners");
      return res.json() as Promise<{
        users: {
          id: string;
          firstName: string | null;
          lastName: string | null;
          email: string | null;
        }[];
      }>;
    },
  });
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("open");
  const actions = tasks.filter((t) =>
    t.source === "meeting_tracker"
      ? can("meeting_tracker")
      : t.status === "parking_lot" && can("parking_lot"),
  );
  const visible = actions.filter(
    (t) =>
      (scope === "all" ||
        (scope === "overdue" ? isOverdue(t) : !isComplete(t))) &&
      `${t.title} ${t.description ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  if (!can("meeting_tracker") && !can("parking_lot"))
    return (
      <EmptyState
        title="Action items are unavailable for your role"
        description="Contact your administrator for access."
      />
    );
  if (isError) return null;
  if (isLoading)
    return (
      <div role="status" className="lenog-empty animate-pulse">
        Loading action items…
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <KPICard
          title="OPEN ACTIONS"
          value={actions.filter((t) => !isComplete(t)).length}
          note="Awaiting completion"
        />
        <KPICard
          title="IN PROGRESS"
          value={
            actions.filter(
              (t) =>
                !isComplete(t) &&
                (t.currentStatus === "in_progress" ||
                  (!t.currentStatus && t.status === "in_progress")),
            ).length
          }
          note="Actively being worked on"
          color="#137fa1"
        />
        <KPICard
          title="COMPLETED"
          value={actions.filter(isComplete).length}
          note="Existing completed records"
        />
        <KPICard
          title="OVERDUE"
          value={actions.filter((t) => isOverdue(t)).length}
          note="Calculated from target date"
          color="#c44916"
        />
      </div>
      <AnalyticsCard
        title="Action Item Register"
        note="Existing meeting and parking lot records. Updates remain in their source workflow."
      >
        <div className="lenog-register-tools">
          <label className="flex-1">
            <span className="sr-only">Search actions</span>
            <input
              className="lenog-input w-full"
              placeholder="Search action items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="Action scope"
            className="lenog-input"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="open">Open actions</option>
            <option value="overdue">Overdue actions</option>
            <option value="all">All actions</option>
          </select>
          {can("meeting_tracker") && (
            <Link href="/meeting-tracker" className="lenog-button">
              Meeting Tracker
            </Link>
          )}
          {can("parking_lot") && (
            <Link href="/parking-lot" className="lenog-button">
              Parking Lot
            </Link>
          )}
        </div>
        <TaskDataTable
          tasks={visible}
          showSource
          userName={(id) => {
            const u = users?.users.find((u) => u.id === id);
            return u
              ? [u.firstName, u.lastName].filter(Boolean).join(" ") ||
                  u.email ||
                  "Unnamed user"
              : id
                ? "User unavailable"
                : "Unassigned";
          }}
          departmentName={(id) =>
            departments?.departments.find((d) => d.id === id)?.name ??
            "Unassigned"
          }
          emptyTitle="No matching action items"
        />
      </AnalyticsCard>
    </div>
  );
}
