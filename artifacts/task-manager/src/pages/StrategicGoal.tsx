import { useState, useEffect, useMemo, useRef } from "react";
import { useTheme } from "@/hooks/useTheme";
import { saveStrategicData } from "@/lib/strategic-storage";
import { motion, AnimatePresence } from "framer-motion";
import { useResizableTable } from "@/hooks/useResizableTable";
import { useForm } from "react-hook-form";
import { z } from "zod/v4";
import { Plus, ArrowUp, ArrowDown, ArrowUpDown, Pencil, Trash2, X, Users, MessageCircle, ThumbsUp, Flag, Lightbulb, Gem, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import { useProgressSnapshots } from "@/hooks/useProgressSnapshots";
import { DeltaBadge } from "@/components/DeltaBadge";
import {
  fetchAllApProgressHistory, isMonthFullyAudited, reconstructApRowsAsOf,
  startOfPrevMonth, endOfPrevMonth,
} from "@/lib/ap-progress-history";

type SGRow = {
  id: string;
  sgCode: string;
  description: string;
  targetYear: number;
  progress: number;
  status: "on_track" | "at_risk" | "delayed" | "completed" | "not_started";
};

const SAMPLE_DATA: SGRow[] = [];

const STATUS_CONFIG = {
  on_track:    { label: "On Track",    colors: "bg-green-100 text-green-700",  dot: "bg-green-500" },
  at_risk:     { label: "At Risk",     colors: "bg-amber-100 text-amber-700",  dot: "bg-amber-500" },
  delayed:     { label: "Delayed",     colors: "bg-red-100 text-red-700",      dot: "bg-red-500" },
  completed:   { label: "Completed",   colors: "bg-brand-100 text-brand-700",  dot: "bg-brand-500" },
  not_started: { label: "Not Started", colors: "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",  dot: "bg-slate-400" },
} as const;

type SortField = keyof Pick<SGRow, "sgCode" | "targetYear" | "progress" | "status">;
type SortDir = "asc" | "desc";

const COLUMNS: { label: string; field: SortField | null; align?: "center"; width?: string }[] = [
  { label: "SG Code",                    field: "sgCode",     width: "110px" },
  { label: "SG Description",             field: null },
  { label: "Target Year",                field: "targetYear", align: "center", width: "110px" },
  { label: "Progress (%)",               field: "progress",   align: "center", width: "110px" },
  { label: "Status",                     field: "status",     align: "center", width: "110px" },
  { label: "Action",                     field: null,         align: "center", width: "90px"  },
];

function progressColor(p: number) {
  if (p >= 100) return "bg-brand-500";
  if (p >= 60)  return "bg-green-500";
  if (p >= 30)  return "bg-amber-400";
  return "bg-red-400";
}

const addSchema = z.object({
  description: z.string().min(1, "Description is required"),
  targetYear:  z.coerce.number().min(1951, "Please ensure the year is in 4 digits and more than 1950").max(9999, "Please ensure the year is in 4 digits and more than 1950"),
});
type AddForm = z.infer<typeof addSchema>;

const editSchema = z.object({
  description: z.string().min(1, "Description is required"),
  targetYear:  z.coerce.number().min(1951, "Please ensure the year is in 4 digits and more than 1950").max(9999, "Please ensure the year is in 4 digits and more than 1950"),
  status:      z.enum(["on_track", "at_risk", "delayed", "completed", "not_started"]),
  progress:    z.coerce.number().min(0).max(100),
});
type EditForm = z.infer<typeof editSchema>;

const SG_COL_WIDTHS = [60, 480, 85, 90, 90, 70];

function progressRingColor(p: number): [string, string] {
  if (p >= 80) return ["#4ade80", "#16a34a"];
  if (p >= 50) return ["#fbbf24", "#d97706"];
  return ["#f87171", "#dc2626"];
}

const CORE_VALUES = [
  { name: "Humanity",      sub: "Prioritize People",                    Icon: Users },
  { name: "Prompt",        sub: "Omnipresent Customer Service",          Icon: MessageCircle },
  { name: "Quality",       sub: "Right First-Time Attitude",             Icon: ThumbsUp },
  { name: "Passion",       sub: "We Do What People Refuse To",           Icon: Flag },
  { name: "Adapt",         sub: "Breakthrough And Evolve To Be Greater", Icon: Lightbulb },
  { name: "Conscientious", sub: "Regardless Of The Price",               Icon: Gem },
  { name: "Integrity",     sub: "Be Sincere",                            Icon: Shield },
];

function SGOrbitChart({ items }: { items: { sgCode: string; progress: number; description: string; targetYear: number; delta: number | null }[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { isDark } = useTheme();

  // Orbit occupies a fixed-width column; detail panel slides in to the right
  const OW = 560;   // orbit column width
  const H  = 490;
  const cx = OW / 2;
  const cy = H  / 2;
  const mainR = 80;
  const count = items.length;
  const orbitDist = count <= 4 ? 155 : count <= 7 ? 170 : 185;
  const satSize = isDark ? 92 : 76;
  const satHalf = satSize / 2;
  const panelW = 400;  // detail panel slides in to this width
  const avgProg = count ? Math.round(items.reduce((s, i) => s + i.progress, 0) / count) : 0;

  const expandedIndex = expandedId ? items.findIndex(it => it.sgCode === expandedId) : -1;
  const orbitRotDeg = expandedIndex >= 0 ? 90 - (expandedIndex / count) * 360 : 0;

  const positions = items.map((item, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
    return { ...item, sx: cx + orbitDist * Math.cos(angle), sy: cy + orbitDist * Math.sin(angle) };
  });

  const expandedItem = expandedId ? items.find(it => it.sgCode === expandedId) ?? null : null;

  return (
    <div style={{ display: "flex", alignItems: "stretch", width: "100%" }}>

      {/* ── Left: orbit column ── */}
      <div style={{ position: "relative", width: OW, height: H, flexShrink: 0, background: "transparent", borderRadius: isDark ? 16 : 0 }}>

        {/* Static decorative rings */}
        <svg width={OW} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} overflow="visible">
          {/* Outer orbit ring — dashed circle at satellite radius */}
          <circle cx={cx} cy={cy} r={orbitDist} fill="none" stroke={isDark ? "#6878e8" : "#e2e8f0"} strokeWidth={isDark ? 1.5 : 1} strokeDasharray="6 5" opacity={isDark ? 0.75 : 0.9} />
          <circle cx={cx} cy={cy} r={mainR + 11} fill="none" stroke={isDark ? "#5870e8" : "#e2e8f0"} strokeWidth="1.5" opacity={isDark ? 0.75 : 1} />
          <circle cx={cx} cy={cy} r={mainR + 20} fill="none" stroke={isDark ? "#3a50c8" : "#f1f5f9"} strokeWidth="1" strokeDasharray="5 4" opacity={isDark ? 0.65 : 1} />
        </svg>

        {/* Centre circle */}
        <div style={{
          position: "absolute", left: cx - mainR, top: cy - mainR,
          width: mainR * 2, height: mainR * 2, borderRadius: "50%",
          background: isDark ? "linear-gradient(145deg, #1c2248 0%, #0e1230 100%)" : "white",
          boxShadow: isDark ? "0 0 0 4px rgba(255,68,34,0.88), 0 0 24px rgba(255,68,34,0.55), 0 0 60px rgba(255,68,34,0.22)" : "0 0 0 18px #eef1f5, 0 4px 18px rgba(0,0,0,0.07)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          zIndex: 20,
        }}>
          <div style={{ display: "flex", gap: 4, marginBottom: 7 }}>
            {["#4ade80", "#fbbf24", "#f87171", "#38bdf8"].map((c, i) => (
              <div key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: c }} />
            ))}
          </div>
          <span style={{ fontSize: 22, fontWeight: 700, color: isDark ? "white" : "#0f172a", lineHeight: 1 }}>{avgProg}%</span>
          <span style={{ fontSize: 10, color: isDark ? "#7b8db8" : "#94a3b8", marginTop: 5, textAlign: "center", lineHeight: 1.3 }}>
            SG Progress<br />Overview
          </span>
        </div>

        {/* Rotating orbit layer */}
        <motion.div
          style={{ position: "absolute", inset: 0, transformOrigin: `${cx}px ${cy}px` }}
          animate={{ rotate: orbitRotDeg }}
          transition={{ type: "spring", stiffness: 180, damping: 28 }}
        >
          {/* Connector lines */}
          <svg width={OW} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} overflow="visible">
            {positions.map(({ sx, sy, progress, sgCode }, i) => {
              const dx = sx - cx; const dy = sy - cy;
              const dist = Math.sqrt(dx * dx + dy * dy);
              const nx = dx / dist; const ny = dy / dist;
              const x1 = cx + (mainR + 14) * nx; const y1 = cy + (mainR + 14) * ny;
              const x2 = sx - (satHalf + 3) * nx; const y2 = sy - (satHalf + 3) * ny;
              const [dotColor] = progressRingColor(progress);
              return (
                <g key={sgCode + i}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={isDark ? "rgba(160,175,255,0.55)" : "#cbd5e1"} strokeWidth="1.5" />
                  <circle cx={x2} cy={y2} r="4" fill={isDark ? "rgba(255,255,255,0.88)" : dotColor} />
                  <circle cx={x1} cy={y1} r="2.5" fill={isDark ? "rgba(255,255,255,0.82)" : "#94a3b8"} />
                </g>
              );
            })}
          </svg>

          {/* Satellite circles */}
          {positions.map(({ sx, sy, progress, sgCode, delta }) => {
            const isExp = expandedId === sgCode;
            const [ca, cb] = progressRingColor(progress);
            const sw = 6;
            const r = (satSize - sw) / 2;
            const circ = 2 * Math.PI * r;
            const offset = circ * (1 - Math.min(progress, 100) / 100);
            const gid = `sg-o-${sgCode.replace(/[\s-]/g, "")}`;

            return (
              <motion.div
                key={sgCode}
                onClick={() => setExpandedId(isExp ? null : sgCode)}
                animate={{ opacity: isExp ? 0.25 : 1, scale: isExp ? 0.82 : 1 }}
                transition={{ duration: 0.22 }}
                style={{
                  position: "absolute",
                  left: sx - satHalf, top: sy - satHalf,
                  width: satSize, height: satSize, borderRadius: "50%",
                  background: isDark ? "linear-gradient(145deg, #1c2248 0%, #0e1230 100%)" : "white",
                  boxShadow: isDark ? "0 0 28px rgba(80,120,255,0.5), 0 0 10px rgba(80,120,255,0.25), inset 0 0 16px rgba(255,255,255,0.06)" : "0 2px 10px rgba(0,0,0,0.08)",
                  cursor: "pointer", overflow: "visible",
                }}
              >
                {delta !== null && delta !== 0 && (
                  <div style={{ position: "absolute", top: -8, right: -8, zIndex: 5 }}>
                    <DeltaBadge delta={delta} />
                  </div>
                )}
                <motion.div
                  style={{ width: satSize, height: satSize, position: "relative", borderRadius: "50%", overflow: "hidden" }}
                  animate={{ rotate: -orbitRotDeg }}
                  transition={{ type: "spring", stiffness: 180, damping: 28 }}
                >
                  <svg width={satSize} height={satSize} style={{ position: "absolute", inset: 0 }}>
                    <defs>
                      <linearGradient id={gid} x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor={ca} />
                        <stop offset="100%" stopColor={cb} />
                      </linearGradient>
                    </defs>
                    <circle cx={satHalf} cy={satHalf} r={r} fill="none" stroke={isDark ? "#1a2150" : "#f1f5f9"} strokeWidth={sw} />
                    <circle cx={satHalf} cy={satHalf} r={r} fill="none"
                      stroke={`url(#${gid})`} strokeWidth={sw}
                      strokeDasharray={circ} strokeDashoffset={offset}
                      strokeLinecap="round" transform={`rotate(-90 ${satHalf} ${satHalf})`}
                    />
                  </svg>
                  <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ fontSize: isDark ? 16 : 13, fontWeight: 700, color: isDark ? "white" : "#1e293b", lineHeight: 1 }}>{progress}%</span>
                    <span style={{ fontSize: isDark ? 11 : 9, color: isDark ? "#7b8db8" : "#64748b", marginTop: 3, textAlign: "center", lineHeight: 1.2, maxWidth: satSize - 10, whiteSpace: "normal", wordBreak: "break-word" }}>
                      {sgCode}
                    </span>
                  </div>
                </motion.div>
              </motion.div>
            );
          })}
        </motion.div>
      </div>

      {/* ── Right: default core-values OR detail panel ── */}
      <AnimatePresence mode="wait">
        {expandedItem ? (() => {
          const [ca, cb] = progressRingColor(expandedItem.progress);
          return (
            <motion.div
              key="detail-panel"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 30 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              style={{ flex: 1, minWidth: 0, overflow: "hidden", borderLeft: "1px solid #f1f5f9" }}
            >
              <div style={{ width: "100%", height: H, display: "flex", flexDirection: "column", justifyContent: "center", padding: "32px 36px", position: "relative", boxSizing: "border-box" }}>
                <button
                  onClick={() => setExpandedId(null)}
                  style={{ position: "absolute", top: 16, right: 16, width: 26, height: 26, borderRadius: "50%", background: "#f1f5f9", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  <X size={13} color="#64748b" />
                </button>
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08, duration: 0.22 }}
                  style={{ fontSize: 56, fontWeight: 800, color: ca, lineHeight: 1, marginBottom: 8 }}>
                  {expandedItem.progress}%
                </motion.div>
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.13, duration: 0.2 }}
                  style={{ fontSize: 14, fontWeight: 700, color: "#1e293b", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 16 }}>
                  {expandedItem.sgCode}
                </motion.div>
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.18, duration: 0.2 }}
                  style={{ height: 4, background: "#f1f5f9", borderRadius: 2, marginBottom: 20, overflow: "hidden", width: "100%" }}>
                  <div style={{ height: "100%", width: `${Math.min(expandedItem.progress, 100)}%`, background: `linear-gradient(90deg, ${ca}, ${cb})`, borderRadius: 2 }} />
                </motion.div>
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22, duration: 0.2 }}
                  style={{ fontSize: 13, color: "#475569", lineHeight: 1.65, marginBottom: 16 }}>
                  {expandedItem.description || "No description provided."}
                </motion.div>
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.26, duration: 0.18 }}
                  style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "#94a3b8", letterSpacing: "0.06em", textTransform: "uppercase" }}>vs last month</span>
                  {expandedItem.delta === null ? (
                    <span style={{ fontSize: 11, color: "#cbd5e1" }}>No data yet</span>
                  ) : (
                    <DeltaBadge delta={expandedItem.delta} size="md" />
                  )}
                </motion.div>
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.28, duration: 0.18 }}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "#94a3b8", letterSpacing: "0.06em", textTransform: "uppercase" }}>Target Year</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#0d9488" }}>{expandedItem.targetYear}</span>
                </motion.div>
              </div>
            </motion.div>
          );
        })() : (
          <motion.div
            key="core-values"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{ flex: 1, minWidth: 0, overflow: "hidden", borderLeft: `1px solid ${isDark ? "#1e3a2a" : "#f1f5f9"}`, display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <div style={{ padding: "28px 32px", width: "100%", boxSizing: "border-box" }}>
              {/* Title */}
              <div style={{ fontSize: 15, fontWeight: 700, color: isDark ? "#7ED6A0" : "#0d9488", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 24, textAlign: "center" }}>
                Core Values
              </div>
              {/* Row 1: 4 values */}
              <div style={{ display: "flex", justifyContent: "space-around", marginBottom: 28 }}>
                {CORE_VALUES.slice(0, 4).map(({ name, sub, Icon }) => (
                  <div key={name} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, flex: 1 }}>
                    <div style={{ width: 44, height: 44, borderRadius: "50%", background: isDark ? "#2D4A35" : "#f0fdf9", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Icon size={22} color={isDark ? "#ffffff" : "#0d9488"} strokeWidth={1.5} />
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: isDark ? "#7ED6A0" : "#0d9488", marginBottom: 2 }}>{name}</div>
                      <div style={{ fontSize: 10.5, color: isDark ? "#94a3b8" : "#64748b", lineHeight: 1.4, maxWidth: 90, textAlign: "center" }}>{sub}</div>
                    </div>
                  </div>
                ))}
              </div>
              {/* Row 2: 3 values centered */}
              <div style={{ display: "flex", justifyContent: "center", gap: "0" }}>
                {CORE_VALUES.slice(4).map(({ name, sub, Icon }) => (
                  <div key={name} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, flex: 1, maxWidth: "25%" }}>
                    <div style={{ width: 44, height: 44, borderRadius: "50%", background: isDark ? "#2D4A35" : "#f0fdf9", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Icon size={22} color={isDark ? "#ffffff" : "#0d9488"} strokeWidth={1.5} />
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: isDark ? "#7ED6A0" : "#0d9488", marginBottom: 2 }}>{name}</div>
                      <div style={{ fontSize: 10.5, color: isDark ? "#94a3b8" : "#64748b", lineHeight: 1.4, maxWidth: 90, textAlign: "center" }}>{sub}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}

export default function StrategicGoal() {
  const { widths, startResize } = useResizableTable(SG_COL_WIDTHS);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir]     = useState<SortDir>("asc");
  const isFirstSgSave = useRef(true);
  const [rows, setRows]           = useState<SGRow[]>(() => {
    try {
      const saved = localStorage.getItem("sg_rows");
      return saved ? (JSON.parse(saved) as SGRow[]) : [];
    } catch { return []; }
  });
  const [addOpen, setAddOpen]     = useState(false);
  const [deleteId, setDeleteId]   = useState<string | null>(null);
  const [chartHidden, setChartHidden] = useState(false);
  const [editRow, setEditRow]     = useState<SGRow | null>(null);

  useEffect(() => {
    if (isFirstSgSave.current) { isFirstSgSave.current = false; return; }
    saveStrategicData("sg_rows", rows);
  }, [rows]);

  const [apRevision, setApRevision] = useState(0);
  useEffect(() => {
    const handler = () => setApRevision((r) => r + 1);
    window.addEventListener("lenog:ap_rows_updated", handler);
    return () => window.removeEventListener("lenog:ap_rows_updated", handler);
  }, []);

  const dsoRows = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string; primarySG: string; secondarySG: string; tertiarySG: string; weightage: number }[]; }
    catch { return []; }
  }, []);
  const okrRows = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("okr_rows") ?? "[]") as { okrId: string; linkedDso: string; weightage: number }[]; }
    catch { return []; }
  }, []);
  const apRows = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("ap_rows") ?? "[]") as { id: string; okrId: string; progress: number; weightage: number }[]; }
    catch { return []; }
  }, [apRevision]);

  function computeOKRProgress(okrId: string, apRowsOverride?: typeof apRows): number {
    const linked = (apRowsOverride ?? apRows).filter((ap) => ap.okrId === okrId);
    if (linked.length === 0) return 0;
    const total = linked.reduce((sum, ap) => sum + (ap.progress * ap.weightage) / 100, 0);
    return Math.min(100, Math.round(total));
  }

  function computeDSOProgress(dsoId: string, apRowsOverride?: typeof apRows): number {
    const linked = okrRows.filter((r) => r.linkedDso.startsWith(dsoId));
    if (linked.length === 0) return 0;
    const raw = linked.reduce((sum, r) => sum + (r.weightage / 100) * computeOKRProgress(r.okrId, apRowsOverride), 0);
    return Math.min(Math.round(raw * 10) / 10, 100);
  }
  function computeSGProgress(sgCode: string, apRowsOverride?: typeof apRows): number {
    const linked = dsoRows.filter(
      (d) => d.primarySG === sgCode || d.secondarySG === sgCode || d.tertiarySG === sgCode
    );
    if (linked.length === 0) return 0;
    const totalW = linked.reduce((sum, d) => sum + d.weightage, 0);
    if (totalW === 0) return 0;
    const raw = linked.reduce((sum, d) => sum + d.weightage * computeDSOProgress(d.dsoId, apRowsOverride), 0) / totalW;
    return Math.min(Math.round(raw * 10) / 10, 100);
  }

  const sgItems = useMemo(
    () => rows.map((row) => ({ sgCode: row.sgCode, progress: computeSGProgress(row.sgCode), description: row.description, targetYear: row.targetYear })),
    [rows, dsoRows, okrRows, apRows],
  );

  // ── Audit-trail-based true last-month reconstruction ──────────────────────
  const { data: apHistory = [] } = useQuery({
    queryKey: ["ap-progress-history-all"],
    queryFn: fetchAllApProgressHistory,
    staleTime: 30_000,
  });
  const prevMonthStart = useMemo(() => startOfPrevMonth(new Date()), []);
  const prevMonthEnd   = useMemo(() => endOfPrevMonth(new Date()), []);
  const prevMonthEligible = useMemo(
    () => isMonthFullyAudited(apHistory, prevMonthStart),
    [apHistory, prevMonthStart],
  );
  const sgItemsPrevMonth = useMemo(() => {
    if (!prevMonthEligible) return null;
    const reconstructed = reconstructApRowsAsOf(apRows, apHistory, prevMonthEnd);
    return rows.map((row) => ({
      department: row.sgCode,
      progress: computeSGProgress(row.sgCode, reconstructed),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevMonthEligible, apRows, apHistory, prevMonthEnd, rows, dsoRows, okrRows]);

  const { deltaFor: sgDeltaFor } = useProgressSnapshots(
    "sg",
    sgItems.map(i => ({ department: i.sgCode, progress: i.progress })),
    sgItemsPrevMonth,
  );
  const sgItemsWithDelta = useMemo(
    () => sgItems.map(i => ({ ...i, delta: sgDeltaFor(i.sgCode, i.progress) })),
    [sgItems, sgDeltaFor],
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddForm>({
    resolver: async (values) => {
      const result = addSchema.safeParse(values);
      if (result.success) return { values: result.data, errors: {} };
      return {
        values: {},
        errors: Object.fromEntries(
          result.error.issues.map((i) => [i.path.join("."), { message: i.message, type: i.code }])
        ),
      };
    },
    defaultValues: { description: "", targetYear: new Date().getFullYear() },
  });

  const {
    register:     editRegister,
    handleSubmit: editHandleSubmit,
    setValue:     editSetValue,
    watch:        editWatch,
    reset:        editReset,
    formState: { errors: editErrors },
  } = useForm<EditForm>({
    resolver: async (values) => {
      const result = editSchema.safeParse(values);
      if (result.success) return { values: result.data, errors: {} };
      return {
        values: {},
        errors: Object.fromEntries(
          result.error.issues.map((i) => [i.path.join("."), { message: i.message, type: i.code }])
        ),
      };
    },
    defaultValues: { description: "", targetYear: new Date().getFullYear(), status: "not_started", progress: 0 },
  });

  function openEdit(row: SGRow) {
    editReset({ description: row.description, targetYear: row.targetYear, status: row.status, progress: row.progress });
    setEditRow(row);
  }

  function onEditSubmit(data: EditForm) {
    setRows((prev) =>
      prev.map((r) =>
        r.id === editRow!.id
          ? { ...r, description: data.description, targetYear: data.targetYear, status: data.status, progress: data.progress }
          : r
      )
    );
    setEditRow(null);
  }

  function handleSort(field: SortField | null) {
    if (!field) return;
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function onSubmit(data: AddForm) {
    const nextNum = rows.length + 1;
    const newRow: SGRow = {
      id:          crypto.randomUUID(),
      sgCode:      `SG ${String(nextNum).padStart(2, "0")}-${data.targetYear}`,
      description: data.description,
      targetYear:  data.targetYear,
      progress:    0,
      status:      "not_started",
    };
    setRows((prev) => [...prev, newRow]);
    reset();
    setAddOpen(false);
  }

  const sorted = [...rows].sort((a, b) => {
    if (!sortField) return 0;
    const av = a[sortField];
    const bv = b[sortField];
    if (typeof av === "number" && typeof bv === "number")
      return sortDir === "asc" ? av - bv : bv - av;
    return sortDir === "asc"
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av));
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Strategic Goal Tracker</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Strategic Goal</p>
        </div>
        <Button
          size="sm"
          className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5"
          onClick={() => setAddOpen(true)}
        >
          <Plus size={15} />
          Add Strategic Goal
        </Button>
      </div>

      {/* Add Strategic Goal Dialog */}
      <Dialog open={addOpen} onOpenChange={(open) => { if (!open) reset(); setAddOpen(open); }}>
        <DialogContent className="sm:max-w-[460px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Add Strategic Goal</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-1">
            {/* 1. Strategic Code Description */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Strategic Code Description <span className="text-red-500">*</span>
              </Label>
              <Textarea
                {...register("description")}
                placeholder="Describe the strategic goal…"
                rows={3}
                className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
              />
              {errors.description && (
                <p className="text-xs text-red-500">{errors.description.message}</p>
              )}
            </div>

            {/* 2. Target Year */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Target Year <span className="text-red-500">*</span>
              </Label>
              <Input
                {...register("targetYear")}
                type="number"
                min={2000}
                max={2100}
                placeholder={String(new Date().getFullYear())}
                className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400"
              />
              {errors.targetYear && (
                <p className="text-xs text-red-500">{errors.targetYear.message}</p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => { reset(); setAddOpen(false); }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">
                Add Strategic Goal
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteId} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
        <DialogContent className="sm:max-w-[360px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete Strategic Goal</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {rows.find((r) => r.id === deleteId)?.sgCode ?? "this record"}
              </span>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setDeleteId(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => { setRows((prev) => prev.filter((r) => r.id !== deleteId)); setDeleteId(null); }}
              >
                Delete
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Strategic Goal Dialog */}
      <Dialog open={!!editRow} onOpenChange={(open) => { if (!open) setEditRow(null); }}>
        <DialogContent className="sm:max-w-[480px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Edit — <span className="font-mono text-brand-600">{editRow?.sgCode}</span>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={editHandleSubmit(onEditSubmit)} className="space-y-4 pt-1">
            {/* Description */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Strategic Code Description <span className="text-red-500">*</span>
              </Label>
              <Textarea
                {...editRegister("description")}
                rows={2}
                className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
              />
              {editErrors.description && <p className="text-xs text-red-500">{editErrors.description.message}</p>}
            </div>

            {/* Target Year */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Target Year <span className="text-red-500">*</span>
              </Label>
              <Input
                {...editRegister("targetYear")}
                type="number"
                className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400"
              />
              {editErrors.targetYear && <p className="text-xs text-red-500">{editErrors.targetYear.message}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setEditRow(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">
                Save Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Progress Chart */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm px-5 py-5">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Progress Overview</h2>
              <p className="text-xs text-slate-400 mt-0.5">Per strategic goal</p>
            </div>
            <div className="flex items-center gap-4">
              <button
                onClick={() => setChartHidden(h => !h)}
                className="text-xs font-medium px-3 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
              >
                {chartHidden ? "Unhide" : "Hide"}
              </button>
            </div>
          </div>
          {!chartHidden && (
            <SGOrbitChart items={sgItemsWithDelta} />
          )}
        </div>
      )}

      {/* Table */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
        <table className="text-sm w-full" style={{ tableLayout: "fixed" }}>
          <colgroup>
            {widths.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
              {COLUMNS.map((col, i) => {
                const active = sortField === col.field && col.field !== null;
                const SortIcon = active
                  ? sortDir === "asc" ? ArrowUp : ArrowDown
                  : ArrowUpDown;
                return (
                  <th
                    key={i}
                    style={{ position: "relative" }}
                    className={`px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap overflow-hidden ${
                      col.align === "center" ? "text-center" : "text-left"
                    }`}
                  >
                    {col.field ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.field)}
                        className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                      >
                        {col.label}
                        <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                      </button>
                    ) : (
                      col.label
                    )}
                    {i < COLUMNS.length - 1 && (
                      <div
                        className="absolute top-0 right-0 h-full w-2 cursor-col-resize group/resizer select-none z-10"
                        onMouseDown={startResize(i)}
                      >
                        <span className="absolute inset-y-3 left-1/2 -translate-x-1/2 w-px bg-slate-300/60 group-hover/resizer:bg-brand-400 transition-colors" />
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-16 text-center text-sm text-slate-400">
                  No strategic goals found. Click <strong>Add Strategic Goal</strong> to get started.
                </td>
              </tr>
            ) : (
              sorted.map((row) => {
                const statusCfg = STATUS_CONFIG[row.status];
                return (
                  <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-2 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap overflow-hidden">
                      {row.sgCode}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-xs">
                      <span className="line-clamp-2 leading-snug">{row.description}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-block bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                        {row.targetYear}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {(() => {
                        const p = computeSGProgress(row.sgCode);
                        return (
                          <div className="flex flex-col items-center gap-1 min-w-[80px]">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">{p}%</span>
                            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${progressColor(p)} transition-all duration-500`}
                                style={{ width: `${Math.min(p, 100)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${statusCfg.colors}`}>
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusCfg.dot}`} />
                        {statusCfg.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          title="Edit"
                          onClick={() => openEdit(row)}
                          className="p-1.5 rounded hover:bg-brand-50 text-slate-400 hover:text-brand-600 transition-colors"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          title="Delete"
                          onClick={() => setDeleteId(row.id)}
                          className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {sorted.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-700/50 flex items-center justify-between text-xs text-slate-400">
            <span>{sorted.length} record{sorted.length !== 1 ? "s" : ""}</span>
            <span>
              Avg. progress:{" "}
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                {Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length)}%
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
