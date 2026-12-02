import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getListTasksQueryKey, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

type DeletedTask = {
  id: string;
  taskId: string;
  title: string;
  deletedByName: string | null;
  deletedAt: string;
  subtaskCount: number;
};

async function fetchDeletedTasks(): Promise<{ deletedTasks: DeletedTask[] }> {
  const res = await fetch("/api/deleted-tasks", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load deleted tasks");
  return res.json();
}

const RETENTION_DAYS = 30;

function daysLeft(deletedAt: string) {
  const ms = new Date(deletedAt).getTime() + RETENTION_DAYS * 86_400_000 - Date.now();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

function formatDateTime(value: string) {
  const d = new Date(value);
  return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

export default function RecentlyDeleted() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: authData } = useGetCurrentAuthUser();
  const role = authData?.user?.role;
  const isAdmin = role === "admin" || role === "super_admin";

  const { data, isLoading, isError } = useQuery({
    queryKey: ["deleted-tasks"],
    queryFn: fetchDeletedTasks,
    enabled: isAdmin,
  });

  const restore = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/deleted-tasks/${id}/restore`, { method: "POST", credentials: "include" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Restore failed");
    },
    onSuccess: (_data, id) => {
      const entry = data?.deletedTasks.find((d) => d.id === id);
      toast({ title: "Task restored", description: entry ? `"${entry.title}" is back in the Master List.` : undefined });
      queryClient.invalidateQueries({ queryKey: ["deleted-tasks"] });
      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    },
    onError: (err: Error) => {
      toast({ title: "Restore failed", description: err.message, variant: "destructive" });
      queryClient.invalidateQueries({ queryKey: ["deleted-tasks"] });
    },
  });

  const rows = data?.deletedTasks ?? [];

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-red-100 rounded-xl text-red-600 dark:bg-[#2D4A35] dark:text-white">
          <Trash2 size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Recently Deleted</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Deleted tasks are kept for {RETENTION_DAYS} days with their subtasks and remarks.
          </p>
        </div>
      </div>

      {!isAdmin ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Only Admins and Super Admins can see deleted tasks.
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
          <table className="w-full text-sm" data-testid="recently-deleted-table">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <th className="px-5 py-3">Task</th>
                <th className="px-5 py-3">Subtasks</th>
                <th className="px-5 py-3">Deleted by</th>
                <th className="px-5 py-3">Deleted on</th>
                <th className="px-5 py-3">Days left</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {isLoading && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">Loading…</td></tr>
              )}
              {isError && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-red-500">Could not load deleted tasks.</td></tr>
              )}
              {!isLoading && !isError && rows.length === 0 && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">No tasks deleted in the last {RETENTION_DAYS} days.</td></tr>
              )}
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50" data-testid="recently-deleted-row">
                  <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-200">{row.title || "Untitled task"}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{row.subtaskCount}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{row.deletedByName ?? "Unknown"}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{formatDateTime(row.deletedAt)}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{daysLeft(row.deletedAt)}</td>
                  <td className="px-5 py-3 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={restore.isPending}
                      onClick={() => restore.mutate(row.id)}
                      data-testid="restore-deleted-task"
                    >
                      <RotateCcw size={14} />
                      Restore
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
