import { useGetTask, useUpdateTask, useDeleteTask, useListDepartments, useGetCurrentAuthUser, getGetTaskQueryKey, getListTasksQueryKey, getGetTaskStatsQueryKey } from "@workspace/api-client-react";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserOption } from "@/components/TaskForm";
import { useLocation, useParams, useSearch, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { TaskForm } from "@/components/TaskForm";
import { WORKLOAD_QUERY_KEY } from "@/lib/workload-tracker";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Trash2, Calendar, AlertCircle } from "lucide-react";
import { motion } from "framer-motion";
import { TaskSummary, TaskTimeline } from "@/components/lenog/TaskSummary";
import { PageHeader } from "@/components/lenog/LenogUI";
import { ConfirmDialog } from "@/components/ConfirmDialog";

export default function TaskDetail() {
  const params = useParams();
  const id = params.id as string;
  const [, setLocation] = useLocation();
  const search = useSearch();
  const fromParam = new URLSearchParams(search).get("from");
  const fromDashboard = fromParam === "dashboard";
  const fromDct = fromParam === "dct";
  const backHref = fromDashboard ? "/?tab=my-tasks" : fromDct ? "/dct" : "/tasks";
  const backLabel = fromDashboard ? "Back to Task To Do" : fromDct ? "Back to DCT" : "Back to tasks";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const [taskOkrMap, setTaskOkrMap] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("task_okr_map") ?? "{}"); } catch { return {}; }
  });
  const [okrRows] = useState<{ id: string; okrId: string }[]>(() => {
    try { return JSON.parse(localStorage.getItem("okr_rows") ?? "[]"); } catch { return []; }
  });

  function setTaskOkr(taskId: string, okrId: string) {
    setTaskOkrMap((prev) => {
      const next = { ...prev };
      if (okrId) next[taskId] = okrId; else delete next[taskId];
      localStorage.setItem("task_okr_map", JSON.stringify(next));
      return next;
    });
  }

  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user ?? null;
  const isAdminOrAbove = currentUser?.role === "super_admin" || currentUser?.role === "admin";
  const isRestrictedUser = currentUser?.role === "user";

  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];

  const userParentDept = allDepartments.find((d) => d.id === currentUser?.parentDeptId);
  const userDeptAbbr = (userParentDept?.dctAbbreviation ?? "").trim().toUpperCase();
  const filteredOkrIds = userDeptAbbr
    ? okrRows.filter((r) => r.okrId.startsWith(userDeptAbbr + "-OKR-")).map((r) => r.okrId)
    : okrRows.map((r) => r.okrId);

  const { data: userData } = useQuery<{ users: UserOption[] }>({
    queryKey: ["users"],
    queryFn: async () => {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch users");
      return res.json();
    },
  });
  const allUsers: UserOption[] = userData?.users ?? [];

  const { data: task, isLoading, error } = useGetTask(id, {
    query: {
      enabled: !!id,
      queryKey: getGetTaskQueryKey(id)
    }
  });

  const updateTask = useUpdateTask({
    mutation: {
      onSuccess: (data) => {
        queryClient.setQueryData(getGetTaskQueryKey(id), data);
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        toast({ title: "Task updated successfully" });
        setLocation("/tasks");
      },
      onError: () => {
        toast({ title: "Failed to update task", variant: "destructive" });
      }
    }
  });

  const deleteTask = useDeleteTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: WORKLOAD_QUERY_KEY });
        queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
        toast({ title: "Task deleted" });
        setLocation("/tasks");
      }
    }
  });

  if (isLoading) {
    return <div className="animate-pulse max-w-2xl mx-auto space-y-6 mt-4">
      <div className="h-10 w-32 bg-slate-200 dark:bg-slate-700 rounded-lg"></div>
      <div className="h-[500px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"></div>
    </div>;
  }

  if (error || !task) {
    return <div className="text-center py-24 max-w-md mx-auto">
      <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
        <AlertCircle size={28} />
      </div>
      <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">Task not found</h2>
      <p className="text-slate-500 dark:text-slate-400 mb-8 font-medium">The task you're looking for doesn't exist or has been deleted.</p>
      <Button asChild className="bg-brand-600 hover:bg-brand-700 text-white">
        <Link href="/tasks">Return to Master List</Link>
      </Button>
    </div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-7xl mx-auto space-y-5 pb-8"
    >
      <div className="flex items-center justify-between">
        <Button variant="ghost" asChild className="-ml-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 font-medium">
          <Link href={backHref}>
            <ArrowLeft size={18} className="mr-2" />
            {backLabel}
          </Link>
        </Button>
        <Button 
          variant="outline" 
          className="text-red-600 hover:bg-red-50 hover:text-red-700 border-red-200 dark:border-red-900/50 font-semibold"
          onClick={() => setDeleteDialogOpen(true)}
          data-testid="button-delete-task-detail"
        >
          <Trash2 size={16} className="mr-2" />
          Delete
        </Button>
      </div>

      <PageHeader title="TASK DETAILS" />
      <TaskSummary task={task} departmentName={allDepartments.find(d => d.id === task.departmentId)?.name ?? "Unassigned"} userName={id => { const u = allUsers.find(u => u.id === id); return u ? [u.firstName,u.lastName].filter(Boolean).join(" ") || u.email || "Unnamed user" : id ? "User unavailable" : "Unassigned"; }} />
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="p-6 md:p-8 bg-slate-50/50 border-b border-slate-100 dark:border-slate-700/50 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Edit Task</h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mt-1 flex items-center gap-2">
              <Calendar size={14} /> Created on {new Date(task.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            </p>
          </div>
        </div>
        <div className="p-6 md:p-8">
          <TaskForm 
            defaultValues={task}
            onSubmit={(data) => updateTask.mutate({ id: task.id, data })}
            isLoading={updateTask.isPending}
            departments={allDepartments}
            users={allUsers}
            disableDepartment={isRestrictedUser}
            lockedParentId={isRestrictedUser ? (currentUser?.parentDeptId ?? null) : undefined}
            hideTitle
            okrId={taskOkrMap[id] ?? null}
            okrIds={filteredOkrIds}
            onOkrChange={(okrId) => setTaskOkr(id, okrId)}
          />
        </div>
      </div>
      <TaskTimeline task={task} />
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete task?"
        description="This removes the task and its subtasks. An Admin can restore it from Archive > Recently Deleted for 30 days."
        isLoading={deleteTask.isPending}
        onConfirm={() => deleteTask.mutate({ id: task!.id })}
      />
    </motion.div>
  );
}
