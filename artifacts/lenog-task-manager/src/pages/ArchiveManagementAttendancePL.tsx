import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HiCalendarDays } from "react-icons/hi2";
import { ChevronDown, ChevronRight, Users, ParkingCircle, RotateCcw } from "lucide-react";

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

type PLArchiveRecord = {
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

type MeetingSession = {
  sessionId: string;     // shared UUID from closure — unique per closure
  displayDate: string;   // human-readable date
  displayTime: string;   // human-readable time
  timestamp: Date;       // for sorting
  attendance: AttendanceRecord[];
  parking: PLArchiveRecord[];
};

type ArchiveSource = "meeting_tracker" | "parking_lot";

async function fetchAttendance(source: ArchiveSource): Promise<{ records: AttendanceRecord[] }> {
  const res = await fetch(`/api/attendance?source=${source}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch attendance");
  return res.json();
}

async function fetchPLArchive(source: ArchiveSource): Promise<{ records: PLArchiveRecord[] }> {
  const res = await fetch(`/api/parking-lot-archive?source=${source}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch archive");
  return res.json();
}

function formatDate(ts: string) {
  return new Date(ts).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function formatTime(ts: string) {
  return new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function buildSessions(
  attendanceRecords: AttendanceRecord[],
  plRecords: PLArchiveRecord[]
): MeetingSession[] {
  const map = new Map<string, MeetingSession>();

  // Group attendance by sessionId — each sessionId = one closure
  for (const r of attendanceRecords) {
    if (!map.has(r.sessionId)) {
      map.set(r.sessionId, {
        sessionId: r.sessionId,
        displayDate: formatDate(r.recordedAt),
        displayTime: formatTime(r.recordedAt),
        timestamp: new Date(r.recordedAt),
        attendance: [],
        parking: [],
      });
    }
    map.get(r.sessionId)!.attendance.push(r);
  }

  // Group parking lot by sessionId — shared sessionId ties them to the same closure
  for (const r of plRecords) {
    if (!map.has(r.sessionId)) {
      map.set(r.sessionId, {
        sessionId: r.sessionId,
        displayDate: formatDate(r.archivedAt),
        displayTime: formatTime(r.archivedAt),
        timestamp: new Date(r.archivedAt),
        attendance: [],
        parking: [],
      });
    }
    map.get(r.sessionId)!.parking.push(r);
  }

  // Pair historical attendance-only and parking-only records saved separately.
  // Completed sessions with shared IDs remain separate, even when closed close together.
  const byTime = Array.from(map.values()).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const merged: MeetingSession[] = [];
  for (const session of byTime) {
    const prev = merged[merged.length - 1];
    const complementary = prev && (
      (prev.attendance.length === 0 && session.parking.length === 0) ||
      (prev.parking.length === 0 && session.attendance.length === 0)
    );
    if (prev && complementary && session.timestamp.getTime() - prev.timestamp.getTime() <= 15 * 1000) {
      prev.attendance.push(...session.attendance);
      prev.parking.push(...session.parking);
    } else {
      merged.push({ ...session });
    }
  }

  return merged.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
}

const STATUS_STYLES: Record<string, string> = {
  present:    "bg-brand-100 text-brand-700",
  absent:     "bg-red-100 text-red-600",
  on_leave:   "bg-amber-100 text-amber-700",
  late:       "bg-orange-100 text-orange-600",
};
const PRIORITY_STYLES: Record<string, string> = {
  high:   "bg-red-100 text-red-600",
  medium: "bg-amber-100 text-amber-700",
  low:    "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",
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

function PLTable({ rows, allowRevert }: { rows: PLArchiveRecord[]; allowRevert: boolean }) {
  const queryClient = useQueryClient();
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => a.title.localeCompare(b.title));

  async function handleRevert(id: string) {
    setRevertingId(id);
    try {
      const res = await fetch(`/api/parking-lot-archive/${id}/revert`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Revert failed");
      queryClient.invalidateQueries({ queryKey: ["archive-pl"] });
    } finally {
      setRevertingId(null);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900">
            {["Title", "Description", "Requested By", "Priority", "Department", "Sub-department", ...(allowRevert ? ["Action"] : [])].map((h) => (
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
              {allowRevert && <td className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
                <button
                  type="button"
                  disabled={revertingId === r.id}
                  onClick={() => handleRevert(r.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-brand-400 hover:text-brand-700 hover:bg-brand-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <RotateCcw size={11} className={revertingId === r.id ? "animate-spin" : ""} />
                  {revertingId === r.id ? "Reverting…" : "Revert"}
                </button>
              </td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionCard({ session, index, allowRevert }: { session: MeetingSession; index: number; allowRevert: boolean }) {
  const [open, setOpen] = useState(index === 0);
  const [section, setSection] = useState<"attendance" | "parking">(session.attendance.length > 0 ? "attendance" : "parking");

  const attCount = session.attendance.length;
  const plCount  = session.parking.length;

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
      {/* Header */}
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
              {attCount} attendee{attCount !== 1 ? "s" : ""}
              {plCount > 0 ? ` · ${plCount} parking lot item${plCount !== 1 ? "s" : ""}` : ""}
            </p>
          </div>
        </div>
        {open ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
      </button>

      {/* Body */}
      {open && (
        <div className="border-t border-slate-200 dark:border-slate-700">
          {/* Sub-tabs */}
          <div className="flex border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSection("attendance")}
              className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium transition-colors border-b-2 ${section === "attendance" ? "border-brand-500 text-brand-700 bg-white dark:bg-slate-800" : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
            >
              <Users size={14} />
              Attendance
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold">{attCount}</span>
            </button>
            {plCount > 0 && (
              <button
                type="button"
                onClick={() => setSection("parking")}
                className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium transition-colors border-b-2 ${section === "parking" ? "border-brand-500 text-brand-700 bg-white dark:bg-slate-800" : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
              >
                <ParkingCircle size={14} />
                Parking Lot
                <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold">{plCount}</span>
              </button>
            )}
          </div>

          <div className="p-4 bg-white dark:bg-slate-800">
            {section === "attendance" && (
              attCount > 0
                ? <AttendanceTable rows={session.attendance} />
                : <p className="text-sm text-slate-400 text-center py-6">No attendance records for this session.</p>
            )}
            {section === "parking" && (
              plCount > 0
                ? <PLTable rows={session.parking} allowRevert={allowRevert} />
                : <p className="text-sm text-slate-400 text-center py-6">No parking lot items for this session.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function MeetingArchiveContent({
  source,
  title,
  description,
  allowRevert = true,
}: {
  source: ArchiveSource;
  title: string;
  description: string;
  allowRevert?: boolean;
}) {
  const attendanceQuery = useQuery({
    queryKey: ["archive-attendance", source],
    queryFn: () => fetchAttendance(source),
  });
  const parkingQuery = useQuery({
    queryKey: ["archive-pl", source],
    queryFn: () => fetchPLArchive(source),
  });

  const isLoading = attendanceQuery.isLoading || parkingQuery.isLoading;
  const error = attendanceQuery.error ?? parkingQuery.error;
  const sessions = buildSessions(attendanceQuery.data?.records ?? [], parkingQuery.data?.records ?? []);

  return (
    <div className="space-y-6 pb-8">
      {/* Page header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <HiCalendarDays size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">{title}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">{description}</p>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
          <div className="w-6 h-6 border-2 border-brand-400 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm">Loading records…</p>
        </div>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <p>Could not load meeting records. Please try again.</p>
          <button type="button" className="mt-2 font-semibold underline underline-offset-4" onClick={() => { void attendanceQuery.refetch(); void parkingQuery.refetch(); }}>Try again</button>
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
          <HiCalendarDays size={40} className="opacity-30" />
          <p className="text-base font-medium">No records yet</p>
          <p className="text-xs">Archived meeting attendance and parking lot items will appear here after Meeting Closure</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((session, i) => (
            <SessionCard key={session.sessionId} session={session} index={i} allowRevert={allowRevert} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ArchiveManagementAttendancePL() {
  return (
    <MeetingArchiveContent
      source="meeting_tracker"
      title="Archive — Attendance & PL"
      description="Archived attendance and parking lot records from meetings"
    />
  );
}
