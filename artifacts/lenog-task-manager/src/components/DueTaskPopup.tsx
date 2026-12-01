import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { AlarmClock, CalendarClock, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  useGetCurrentAuthUser,
  useListTasks,
  getListTasksQueryKey,
  type Task,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { isComplete } from "@/components/lenog/LenogUI";

/* Ticket #73: once a day, after sign-in, remind each person of the open tasks
   they are the person in charge (PIC) of that are overdue or due within
   NEAR_DUE_DAYS. Task creators are not treated as assignees; a subtask with no
   PIC inherits its parent's PIC (same rule as the Workload Tracker). Completed
   and parking lot tasks are excluded. Nothing is stored on the server: the
   "shown today" marker lives in this browser's localStorage. */
export const NEAR_DUE_DAYS = 3;
const MAX_ROWS = 8;

const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const seenKey = (userId: string) => `tms.dueTaskPopup.lastShown.${userId}`;

/** Whole calendar days from today to the due date in local time (negative = overdue). */
export function daysUntilDue(dueDate: string, now = new Date()) {
  const due = new Date(dueDate);
  const a = Date.UTC(due.getFullYear(), due.getMonth(), due.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / 86_400_000);
}

export type DueItem = { task: Task; days: number };

export function dueTasksFor(userId: string, tasks: Task[], now = new Date()) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const overdue: DueItem[] = [];
  const soon: DueItem[] = [];
  for (const task of tasks) {
    if (!task.dueDate || isComplete(task) || task.status === "parking_lot") continue;
    const parent = task.parentTaskId ? byId.get(task.parentTaskId) : undefined;
    const pic = task.picUserId ?? parent?.picUserId ?? null;
    if (pic !== userId) continue;
    const days = daysUntilDue(task.dueDate, now);
    if (days < 0) overdue.push({ task, days });
    else if (days <= NEAR_DUE_DAYS) soon.push({ task, days });
  }
  overdue.sort((a, b) => a.days - b.days);
  soon.sort((a, b) => a.days - b.days);
  return { overdue, soon };
}

function readSeen(userId: string) {
  try { return localStorage.getItem(seenKey(userId)); } catch { return null; }
}
function markSeen(userId: string) {
  try { localStorage.setItem(seenKey(userId), localDay(new Date())); } catch { /* private mode: show again next load */ }
}

function Row({ item, overdue, onOpen }: { item: DueItem; overdue: boolean; onOpen: () => void }) {
  const label = overdue
    ? `${-item.days} day${item.days === -1 ? "" : "s"} overdue`
    : item.days === 0 ? "Due today" : `Due in ${item.days} day${item.days === 1 ? "" : "s"}`;
  return (
    <li>
      <Link
        href={`/tasks/${item.task.id}`}
        onClick={onOpen}
        className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/50"
      >
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{item.task.title}</span>
        <span className={`text-xs font-semibold whitespace-nowrap ${overdue ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
          {label}
        </span>
      </Link>
    </li>
  );
}

export function DueTaskPopup() {
  const { data: authData } = useGetCurrentAuthUser();
  const user = authData?.user ?? null;
  // Staff still waiting for department access see AccessRequestPopup instead.
  const eligible = !!user && !(user.role === "user" && !user.parentDeptId);
  const { data } = useListTasks({ query: { queryKey: getListTasksQueryKey(), enabled: eligible } });
  const [open, setOpen] = useState(false);

  const due = useMemo(
    () => (user && data?.tasks ? dueTasksFor(user.id, data.tasks) : { overdue: [], soon: [] }),
    [user, data],
  );
  const total = due.overdue.length + due.soon.length;

  useEffect(() => {
    if (!eligible || !user || !data?.tasks || total === 0) return;
    if (readSeen(user.id) === localDay(new Date())) return;
    setOpen(true);
  }, [eligible, user, data, total]);

  if (!open || !user) return null;
  const close = () => { markSeen(user.id); setOpen(false); };
  const rows = [...due.overdue.map((i) => ({ i, o: true })), ...due.soon.map((i) => ({ i, o: false }))];
  const shown = rows.slice(0, MAX_ROWS);

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[8900] flex items-center justify-center bg-black/40 backdrop-blur-sm px-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="due-task-popup-title"
        data-testid="due-task-popup"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.2 }}
          className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden"
        >
          <div className="bg-gradient-to-r from-brand-50 to-brand-50 border-b border-slate-100 dark:border-slate-700/50 px-6 py-5 flex items-center gap-3">
            <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white shrink-0">
              <AlarmClock size={20} />
            </div>
            <div className="flex-1">
              <h2 id="due-task-popup-title" className="text-base font-bold text-slate-900 dark:text-slate-100">Tasks needing your attention</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                {due.overdue.length} overdue · {due.soon.length} due within {NEAR_DUE_DAYS} days
              </p>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
              <X size={18} />
            </button>
          </div>

          <div className="px-4 py-4 max-h-[50vh] overflow-auto">
            {due.overdue.length > 0 && (
              <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">Overdue</p>
            )}
            <ul>
              {shown.filter((r) => r.o).map((r) => <Row key={r.i.task.id} item={r.i} overdue onOpen={close} />)}
            </ul>
            {due.soon.length > 0 && shown.some((r) => !r.o) && (
              <p className="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <CalendarClock size={12} /> Due soon
              </p>
            )}
            <ul>
              {shown.filter((r) => !r.o).map((r) => <Row key={r.i.task.id} item={r.i} overdue={false} onOpen={close} />)}
            </ul>
            {rows.length > MAX_ROWS && (
              <p className="px-3 pt-2 text-xs text-slate-500 dark:text-slate-400">and {rows.length - MAX_ROWS} more</p>
            )}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-700/50 px-6 py-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={close}>Remind me tomorrow</Button>
            <Button size="sm" asChild>
              <Link href="/tasks" onClick={close}>View my tasks</Link>
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
