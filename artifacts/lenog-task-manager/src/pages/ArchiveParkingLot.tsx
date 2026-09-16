import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ParkingCircle, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { HiCalendarDays } from "react-icons/hi2";
import { getListTasksQueryKey, getGetTaskStatsQueryKey } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

type PLRecord = {
  id: string;
  sessionId: string;
  archivedAt: string;
  taskId: string | null;
  title: string;
  description: string | null;
  requestedBy: string | null;
  priority: string | null;
  department: string | null;
  subDepartment: string | null;
  createdAt: string | null;
};

type PLSession = {
  sessionId: string;
  displayDate: string;
  displayTime: string;
  timestamp: Date;
  records: PLRecord[];
};

async function fetchArchive(): Promise<{ records: PLRecord[] }> {
  const res = await fetch("/api/parking-lot-archive?source=parking_lot", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch archive");
  return res.json();
}

const PRIORITY_STYLES: Record<string, string> = {
  high:   "bg-red-100 text-red-600",
  medium: "bg-amber-100 text-amber-700",
  low:    "bg-green-100 text-green-700",
};

function formatDate(ts: string) {
  return new Date(ts).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function formatTime(ts: string) {
  return new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function buildSessions(records: PLRecord[]): PLSession[] {
  const map = new Map<string, PLSession>();
  for (const r of records) {
    if (!map.has(r.sessionId)) {
      map.set(r.sessionId, {
        sessionId: r.sessionId,
        displayDate: formatDate(r.archivedAt),
        displayTime: formatTime(r.archivedAt),
        timestamp: new Date(r.archivedAt),
        records: [],
      });
    }
    map.get(r.sessionId)!.records.push(r);
  }

  // 15-second merge for historical records lacking a shared sessionId
  const byTime = Array.from(map.values()).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const merged: PLSession[] = [];
  for (const session of byTime) {
    const prev = merged[merged.length - 1];
    if (prev && session.timestamp.getTime() - prev.timestamp.getTime() <= 15 * 1000) {
      prev.records.push(...session.records);
    } else {
      merged.push({ ...session });
    }
  }
  return merged.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
}

function PLTable({ rows, queryKey }: { rows: PLRecord[]; queryKey: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => a.title.localeCompare(b.title));

  async function handleRevert(id: string, title: string) {
    setRevertingId(id);
    try {
      const res = await fetch(`/api/parking-lot-archive/${id}/revert`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Revert failed");
      queryClient.invalidateQueries({ queryKey: [queryKey] });
      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetTaskStatsQueryKey() });
      toast({ title: "Reverted to Parking Lot", description: `"${title}" is back in the Parking Lot.` });
    } catch {
      toast({ title: "Revert failed", variant: "destructive" });
    } finally {
      setRevertingId(null);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900">
            {["Title", "Description", "Requested By", "Priority", "Department", "Sub-department", "Action"].map((h) => (
              <th key={h} className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide px-4 py-2 border-b border-slate-200 dark:border-slate-700 first:rounded-tl-lg last:rounded-tr-lg">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 font-medium text-slate-800 dark:text-slate-200 max-w-xs truncate">{r.title}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400 max-w-sm">{r.description || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400">{r.requestedBy || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
                {r.priority ? (
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${PRIORITY_STYLES[r.priority] ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"}`}>
                    {r.priority}
                  </span>
                ) : "—"}
              </td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400">{r.department || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400">{r.subDepartment || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
                <button
                  type="button"
                  disabled={revertingId === r.id}
                  onClick={() => handleRevert(r.id, r.title)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-brand-400 hover:text-brand-700 hover:bg-brand-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <RotateCcw size={11} className={revertingId === r.id ? "animate-spin" : ""} />
                  {revertingId === r.id ? "Reverting…" : "Revert"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionCard({ session, index }: { session: PLSession; index: number }) {
  const [open, setOpen] = useState(index === 0);
  const count = session.records.length;

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-5 py-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-brand-100 rounded-lg text-brand-600 dark:bg-[#2D4A35] dark:text-white">
            <HiCalendarDays size={18} />
          </div>
          <div className="text-left">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {session.displayDate}
              <span className="ml-2 text-xs font-normal text-slate-400">{session.displayTime}</span>
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              {count} item{count !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        {open ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
      </button>

      {open && (
        <div className="border-t border-slate-200 dark:border-slate-700">
          <div className="flex border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
            <div className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-brand-700 border-b-2 border-brand-500 bg-white dark:bg-slate-800">
              <ParkingCircle size={14} />
              Parking Lot
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold">{count}</span>
            </div>
          </div>
          <div className="p-4 bg-white dark:bg-slate-800">
            {count > 0
              ? <PLTable rows={session.records} queryKey="parking-lot-archive" />
              : <p className="text-sm text-slate-400 text-center py-6">No items for this session.</p>
            }
          </div>
        </div>
      )}
    </div>
  );
}

const toDateStr = (d: Date) => d.toISOString().split("T")[0];

export default function ArchiveParkingLot() {
  const { data, isLoading } = useQuery({
    queryKey: ["parking-lot-archive"],
    queryFn: fetchArchive,
  });

  const today = new Date();
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 6);

  const [dateFrom, setDateFrom] = useState(toDateStr(sevenDaysAgo));
  const [dateTo,   setDateTo]   = useState(toDateStr(today));

  const allSessions = buildSessions(data?.records ?? []);

  const sessions = allSessions.filter((s) => {
    const d = s.timestamp.toISOString().split("T")[0];
    if (dateFrom && d < dateFrom) return false;
    if (dateTo   && d > dateTo)   return false;
    return true;
  });

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-violet-100 rounded-xl text-violet-600">
          <ParkingCircle size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Archive — Parking Lot</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Items archived during Parking Lot Meeting Closure</p>
        </div>
        {/* Date filters */}
        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">From</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 cursor-pointer"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">To</span>
            <input
              type="date"
              value={dateTo}
              min={dateFrom}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
          <div className="w-6 h-6 border-2 border-brand-400 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm">Loading records…</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
          <ParkingCircle size={40} className="opacity-30" />
          <p className="text-base font-medium">No records found</p>
          <p className="text-xs">Archived parking lot items will appear here after Meeting Closure</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((session, i) => (
            <SessionCard key={session.sessionId} session={session} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}
