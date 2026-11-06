import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useListTasks,
  useListDepartments,
  getListTasksQueryKey,
  type Task,
} from "@workspace/api-client-react";
import { useSearch } from "wouter";
import {
  Activity,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  LineChart,
  Line,
} from "recharts";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  AnalyticsCard,
  BreakdownTable,
  EmptyState,
  ExportPDFButton,
  KPICard,
  PageHeader,
  TaskDataTable,
  isComplete,
  isOverdue,
  taskStatus,
} from "@/components/lenog/LenogUI";
import MyTasksWorkspace from "./MyTasksWorkspace";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import { OpenActionsContent } from "./OpenActions";

const COLORS = ["#18bca0", "#137fa1", "#d4b20b", "#00835e", "#cf4b35", "#c77425"];
export default function Dashboard() {
  const { data, isLoading, isError, refetch, isFetching } = useListTasks({
    query: { queryKey: getListTasksQueryKey(), refetchInterval: 60_000 },
  });
  const { data: departments } = useListDepartments();
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: async () => {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) throw new Error("Unable to load users");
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
  const { can } = useRoleAccess();
  const search = useSearch();
  const [year, setYear] = useState("all");
  const [department, setDepartment] = useState("all");
  const [owner, setOwner] = useState("all");
  const [priority, setPriority] = useState("all");
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const all = (data?.tasks ?? []).filter((t) => t.status !== "parking_lot");
  const userName = (id?: string | null) => {
    const u = users?.users.find((u) => u.id === id);
    return u
      ? [u.firstName, u.lastName].filter(Boolean).join(" ") ||
          u.email ||
          "Unnamed user"
      : id
        ? "User unavailable"
        : "Unassigned";
  };
  const departmentName = (id?: string | null) =>
    departments?.departments.find((d) => d.id === id)?.name ?? "Unassigned";
  const matchesDepartment = (t: Task) => {
    if (department === "all") return true;
    let id = t.departmentId;
    const visited = new Set<string>();
    while (id && !visited.has(id)) {
      if (id === department) return true;
      visited.add(id);
      id = departments?.departments.find((d) => d.id === id)?.parentId;
    }
    return false;
  };
  const filtered = all.filter(
    (t) =>
      (year === "all" ||
        new Date(t.createdAt).getFullYear().toString() === year) &&
      matchesDepartment(t) &&
      (owner === "all" || t.picUserId === owner) &&
      (priority === "all" || t.priority === priority) &&
      (status === "all" || taskStatus(t) === status) &&
      (source === "all" || (t.source || "master_list") === source),
  );
  const completed = filtered.filter(isComplete).length;
  const active = filtered.filter((t) => !isComplete(t));
  const overdue = active.filter((t) => isOverdue(t));
  const upcoming = active.filter((t) => t.dueDate && !isOverdue(t));
  const distribution = [
    "Open",
    "In Progress",
    "Pending",
    "Completed",
    "Overdue",
    "Delayed",
  ].map((name) => ({
    name,
    value: filtered.filter((t) => taskStatus(t) === name).length,
  }));
  const byDepartment = Array.from(
    new Set(filtered.map((t) => departmentName(t.departmentId))),
  )
    .map((name) => ({
      name,
      value: filtered.filter((t) => departmentName(t.departmentId) === name)
        .length,
    }))
    .sort((a, b) => b.value - a.value);
  const priorities = ["High", "Medium", "Low"].map((name) => ({
    name,
    value: filtered.filter((t) => t.priority === name.toLowerCase()).length,
  }));
  const trendYear = year === "all" ? new Date().getFullYear() : Number(year);
  const trend = Array.from({ length: 12 }, (_, month) => ({
    name: new Date(trendYear, month).toLocaleDateString("en", {
      month: "short",
    }),
    created: filtered.filter(
      (t) =>
        new Date(t.createdAt).getFullYear() === trendYear &&
        new Date(t.createdAt).getMonth() === month,
    ).length,
    completed: filtered.filter(
      (t) =>
        isComplete(t) &&
        t.completedAt &&
        new Date(t.completedAt).getFullYear() === trendYear &&
        new Date(t.completedAt).getMonth() === month,
    ).length,
  }));
  const fields = [
    {
      label: "Reporting Year",
      value: year,
      set: setYear,
      options: [
        { value: "all", label: "All years" },
        ...Array.from(
          new Set(
            all.map((t) => new Date(t.createdAt).getFullYear().toString()),
          ),
        )
          .sort()
          .reverse()
          .map((value) => ({ value, label: value })),
      ],
    },
    {
      label: "Department",
      value: department,
      set: setDepartment,
      options: [
        { value: "all", label: "All departments" },
        ...(departments?.departments ?? []).map((d) => ({
          value: d.id,
          label: d.name,
        })),
      ],
    },
    {
      label: "Source / Workstream",
      value: source,
      set: setSource,
      options: [
        { value: "all", label: "All sources" },
        ...Array.from(new Set(all.map((t) => t.source || "master_list"))).map(
          (value) => ({ value, label: value.replaceAll("_", " ") }),
        ),
      ],
    },
    {
      label: "Assigned To",
      value: owner,
      set: setOwner,
      options: [
        { value: "all", label: "All owners" },
        ...(users?.users ?? []).map((u) => ({
          value: u.id,
          label: userName(u.id),
        })),
      ],
    },
    {
      label: "Priority",
      value: priority,
      set: setPriority,
      options: [
        { value: "all", label: "All priorities" },
        ...["high", "medium", "low"].map((value) => ({ value, label: value })),
      ],
    },
    {
      label: "Status",
      value: status,
      set: setStatus,
      options: [
        { value: "all", label: "All statuses" },
        ...distribution.map((d) => ({ value: d.name, label: d.name })),
      ],
    },
  ];
  const reset = () => {
    setYear("all");
    setDepartment("all");
    setSource("all");
    setOwner("all");
    setPriority("all");
    setStatus("all");
  };
  const tableProps = { userName, departmentName };
  return (
    <div className="lenog-dashboard space-y-5 pb-6">
      <PageHeader
        title="TASK MANAGEMENT DASHBOARD"
        live={!isError && !isLoading}
      >
        <span className="lenog-date">
          {new Date().toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
        <ExportPDFButton />
      </PageHeader>
      <div className="lenog-filter-bar">
        <span className="lenog-filter-label">
          <SlidersHorizontal size={15} />
          Analytics Filters
        </span>
        {fields.map((field) => (
          <label key={field.label}>
            <span>{field.label}</span>
            <select
              aria-label={field.label}
              value={field.value}
              onChange={(e) => field.set(e.target.value)}
            >
              {field.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button type="button" className="lenog-button ml-auto" onClick={reset}>
          <RotateCcw size={14} />
          Reset
        </button>
      </div>
      <Tabs
        key={search}
        defaultValue={
          new URLSearchParams(search).get("tab") === "my-tasks"
            ? "my-tasks"
            : new URLSearchParams(search).get("tab") === "performance"
              ? "performance"
              : "overview"
        }
      >
        <TabsList className="lenog-dashboard-tabs">
          <TabsTrigger value="overview">
            <LayoutDashboard size={14} />
            Overview
          </TabsTrigger>
          <TabsTrigger value="my-tasks">
            <ClipboardList size={14} />
            My Tasks
          </TabsTrigger>
          {can("master_list") &&
            (can("meeting_tracker") || can("parking_lot")) && (
              <TabsTrigger value="actions">
                <ListChecks size={14} />
                Open Actions
              </TabsTrigger>
            )}
          <TabsTrigger value="performance">
            <Activity size={14} />
            Performance
          </TabsTrigger>
        </TabsList>
        {isError && (
          <div role="alert" className="lenog-error">
            Dashboard data could not be loaded.{" "}
            <button
              onClick={() => void refetch()}
              disabled={isFetching}
              className="underline"
            >
              Retry
            </button>
          </div>
        )}
        <TabsContent value="overview" className="space-y-4 mt-5">
          <h2 className="lenog-section-title">Dashboard Overview</h2>
          {isLoading ? (
            <div
              aria-label="Loading dashboard"
              className="lenog-kpi-grid animate-pulse"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="lenog-kpi h-28 bg-muted" />
              ))}
            </div>
          ) : (
            !isError && (
              <>
                <div className="lenog-kpi-grid">
                  <KPICard
                    title="TOTAL TASKS"
                    value={filtered.length}
                    note="Registered tasks and subtasks"
                  />
                  <KPICard
                    title="OPEN TASKS"
                    value={active.length}
                    note="All tasks awaiting completion"
                    color="#137f83"
                  />
                  <KPICard
                    title="IN PROGRESS"
                    value={
                      filtered.filter(
                        (t) =>
                          !isComplete(t) &&
                          (t.currentStatus === "in_progress" ||
                            (!t.currentStatus && t.status === "in_progress")),
                      ).length
                    }
                    note="Tasks actively being worked on"
                    color="#2455e8"
                  />
                  <KPICard
                    title="COMPLETED"
                    value={completed}
                    note="Including completed archives"
                    color="#00835e"
                  />
                  <KPICard
                    title="OVERDUE"
                    value={overdue.length}
                    note="Past due and incomplete"
                    color="#c44916"
                  />
                  <KPICard
                    title="COMPLETION RATE"
                    value={
                      filtered.length
                        ? `${Math.round((completed / filtered.length) * 100)}%`
                        : "—"
                    }
                    note="Completed / registered tasks"
                    color="#7529df"
                  />
                </div>
                <p className="lenog-caption">
                  {filtered.length} tasks in scope · Parking lot records
                  excluded · Reporting year uses registration date · Refreshes
                  every minute
                </p>
                <div className="lenog-chart-grid">
                  <AnalyticsCard
                    title="Task Status Distribution"
                    table={<BreakdownTable data={distribution} />}
                  >
                    {filtered.length ? (
                      <>
                        <div className="lenog-chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                isAnimationActive={false}
                                data={distribution.filter((d) => d.value)}
                                dataKey="value"
                                nameKey="name"
                                innerRadius="56%"
                                outerRadius="82%"
                                paddingAngle={3}
                              >
                                {distribution
                                  .filter((d) => d.value)
                                  .map((d) => (
                                    <Cell
                                      key={d.name}
                                      fill={COLORS[distribution.indexOf(d)]}
                                    />
                                  ))}
                              </Pie>
                              <Tooltip />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="lenog-legend">
                          {distribution.map((d, i) => (
                            <span key={d.name}>
                              <i style={{ background: COLORS[i] }} />
                              {d.name} <b>{d.value}</b>
                            </span>
                          ))}
                        </div>
                      </>
                    ) : (
                      <EmptyState />
                    )}
                  </AnalyticsCard>
                  <AnalyticsCard
                    title="Tasks by Department"
                    note="Task volume across departments"
                    table={<BreakdownTable data={byDepartment} />}
                  >
                    {filtered.length ? (
                      <div className="lenog-chart">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={byDepartment}
                            layout="vertical"
                            margin={{ left: 0, right: 20 }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 4"
                              horizontal={false}
                            />
                            <XAxis type="number" allowDecimals={false} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              width={110}
                              tick={{ fontSize: 10 }}
                            />
                            <Tooltip />
                            <Bar
                              isAnimationActive={false}
                              dataKey="value"
                              name="Tasks"
                              fill="#18bca0"
                              radius={[0, 3, 3, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <EmptyState />
                    )}
                  </AnalyticsCard>
                  <AnalyticsCard
                    title="Priority Breakdown"
                    note="Existing task priority levels"
                    table={<BreakdownTable data={priorities} />}
                  >
                    {filtered.length ? (
                      <div className="lenog-chart">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={priorities}
                            margin={{ left: -20, right: 15 }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 4"
                              vertical={false}
                            />
                            <XAxis dataKey="name" />
                            <YAxis allowDecimals={false} />
                            <Tooltip />
                            <Bar
                              isAnimationActive={false}
                              dataKey="value"
                              name="Tasks"
                              radius={[4, 4, 0, 0]}
                            >
                              {priorities.map((d, i) => (
                                <Cell
                                  key={d.name}
                                  fill={["#cf4b35", "#d4b20b", "#18bca0"][i]}
                                />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <EmptyState />
                    )}
                  </AnalyticsCard>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <CompletionTrend trend={trend} year={trendYear} />
                  <AnalyticsCard
                    title="Overdue Tasks"
                    note="Past due and requiring attention"
                  >
                    <TaskDataTable
                      tasks={overdue}
                      {...tableProps}
                      emptyTitle="No overdue tasks"
                    />
                  </AnalyticsCard>
                </div>
                <AnalyticsCard
                  title="Upcoming Deadlines"
                  note="Nearest deadlines first"
                >
                  <TaskDataTable
                    tasks={upcoming}
                    {...tableProps}
                    emptyTitle="No upcoming deadlines"
                  />
                </AnalyticsCard>
              </>
            )
          )}
        </TabsContent>
        <TabsContent value="my-tasks" className="mt-5">
          <MyTasksWorkspace />
        </TabsContent>
        <TabsContent value="actions" className="mt-5">
          <OpenActionsContent
            tasks={data?.tasks ?? []}
            isLoading={isLoading}
            isError={isError}
          />
        </TabsContent>
        <TabsContent value="performance" className="space-y-4 mt-5">
          {!isError && !isLoading && (
            <>
              <CompletionTrend trend={trend} year={trendYear} />
              <AnalyticsCard
                title="Department Completion"
                note="Completed tasks / registered tasks in the selected scope"
              >
                <div className="space-y-4">
                  {byDepartment.length ? (
                    byDepartment.map((d) => {
                      const count = filtered.filter(
                        (t) =>
                          departmentName(t.departmentId) === d.name &&
                          isComplete(t),
                      ).length;
                      return (
                        <div key={d.name} className="lenog-progress-row">
                          <span>{d.name}</span>
                          <progress
                            max={d.value}
                            value={count}
                            aria-label={`${d.name} completion`}
                          />
                          <span>
                            {count}/{d.value}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <EmptyState />
                  )}
                </div>
              </AnalyticsCard>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
function CompletionTrend({
  trend,
  year,
}: {
  trend: { name: string; created: number; completed: number }[];
  year: number;
}) {
  return (
    <AnalyticsCard
      title="Task Completion Trend"
      note={`${year} · Completion series uses recorded completion dates only`}
      table={
        <div className="overflow-auto">
          <table className="lenog-data-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Created</th>
                <th>Completed</th>
              </tr>
            </thead>
            <tbody>
              {trend.map((d) => (
                <tr key={d.name}>
                  <td>{d.name}</td>
                  <td>{d.created}</td>
                  <td>{d.completed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    >
      <div className="lenog-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={trend} margin={{ left: -20, right: 15, top: 15 }}>
            <CartesianGrid strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Line
              isAnimationActive={false}
              type="monotone"
              dataKey="created"
              name="Tasks created"
              stroke="#137fa1"
              strokeWidth={2}
              dot={false}
            />
            <Line
              isAnimationActive={false}
              type="monotone"
              dataKey="completed"
              name="Tasks completed"
              stroke="#18bca0"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </AnalyticsCard>
  );
}
