import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, ChevronDown, ChevronRight, Users } from "lucide-react";
import { HiCalendarDays } from "react-icons/hi2";

type AttendanceRecord = {
  id: string;
  sessionId: string;
  recordedAt: string;
  userId: string | null;
  name: string;
  department: string | null;
  subDepartment: string | null;
  email: string | null;
  status: string;
};

type AttendanceSession = {
  sessionId: string;
  displayDate: string;
  displayTime: string;
  timestamp: Date;
  records: AttendanceRecord[];
};

async function fetchAttendance(): Promise<{ records: AttendanceRecord[] }> {
  const res = await fetch("/api/attendance?source=parking_lot", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch attendance records");
  return res.json();
}

function formatDate(ts: string) {
  return new Date(ts).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function formatTime(ts: string) {
  return new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function buildSessions(records: AttendanceRecord[]): AttendanceSession[] {
  const map = new Map<string, AttendanceSession>();

  for (const r of records) {
    if (!map.has(r.sessionId)) {
      map.set(r.sessionId, {
        sessionId: r.sessionId,
        displayDate: formatDate(r.recordedAt),
        displayTime: formatTime(r.recordedAt),
        timestamp: new Date(r.recordedAt),
        records: [],
      });
    }
    map.get(r.sessionId)!.records.push(r);
  }

  // Merge sessions within 15 seconds — handles pre-fix historical records
  const byTime = Array.from(map.values()).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const merged: AttendanceSession[] = [];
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

const STATUS_STYLES: Record<string, string> = {
  present:  "bg-brand-100 text-brand-700",
  absent:   "bg-red-100 text-red-600",
  on_leave: "bg-amber-100 text-amber-700",
  late:     "bg-orange-100 text-orange-600",
};

function AttendanceTable({ rows }: { rows: AttendanceRecord[] }) {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900">
            {["Name", "Department", "Sub-department", "Email", "Status"].map((h) => (
              <th key={h} className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide px-4 py-2 border-b border-slate-200 dark:border-slate-700 first:rounded-tl-lg last:rounded-tr-lg">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 font-medium text-slate-800 dark:text-slate-200">{r.name}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400">{r.department || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-600 dark:text-slate-400">{r.subDepartment || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50 text-slate-500 dark:text-slate-400">{r.email || "—"}</td>
              <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${STATUS_STYLES[r.status] ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"}`}>
                  {r.status.replace("_", " ")}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionCard({ session, index }: { session: AttendanceSession; index: number }) {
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
              {count} attendee{count !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        {open ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
      </button>

      {open && (
        <div className="border-t border-slate-200 dark:border-slate-700">
          <div className="flex border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
            <div className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-brand-700 border-b-2 border-brand-500 bg-white dark:bg-slate-800">
              <Users size={14} />
              Attendance
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold">{count}</span>
            </div>
          </div>
          <div className="p-4 bg-white dark:bg-slate-800">
            {count > 0
              ? <AttendanceTable rows={session.records} />
              : <p className="text-sm text-slate-400 text-center py-6">No attendance records for this session.</p>
            }
          </div>
        </div>
      )}
    </div>
  );
}

const toDateStr = (d: Date) => d.toISOString().split("T")[0];

export default function ArchiveAttendance() {
  const { data, isLoading } = useQuery({
    queryKey: ["archive-attendance-pl"],
    queryFn: fetchAttendance,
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
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <ClipboardList size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Archive — Attendance</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Closed attendance records from Parking Lot meetings</p>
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
          <ClipboardList size={40} className="opacity-30" />
          <p className="text-base font-medium">No records found</p>
          <p className="text-xs">Closed attendance records from the Parking Lot will appear here after Meeting Closure</p>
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
