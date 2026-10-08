import { useState, useEffect, useRef, useMemo } from "react";
import { useTheme } from "@/hooks/useTheme";
import { saveStrategicData } from "@/lib/strategic-storage";
import { motion, AnimatePresence } from "framer-motion";
import { useResizableTable } from "@/hooks/useResizableTable";
import { useForm } from "react-hook-form";
import { z } from "zod/v4";
import { Plus, ArrowUp, ArrowDown, ArrowUpDown, Pencil, Trash2, Upload, Download, FileUp, X, ChevronDown, ChevronUp, BookOpen, Filter, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useListDepartments, useUpdateDepartment, getListDepartmentsQueryKey } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useProgressSnapshots } from "@/hooks/useProgressSnapshots";
import { DeltaBadge } from "@/components/DeltaBadge";
import {
  fetchAllApProgressHistory, isMonthFullyAudited, reconstructApRowsAsOf,
  startOfPrevMonth, endOfPrevMonth,
} from "@/lib/ap-progress-history";

type DSORow = {
  id: string;
  dsoId: string;
  department: string;
  objective: string;
  primarySG: string;
  secondarySG: string;
  tertiarySG: string;
  weightage: number;
  progress: number;
};

const SAMPLE_DATA: DSORow[] = [];

type SortField = keyof Pick<DSORow, "dsoId" | "department" | "weightage" | "progress">;
type SortDir = "asc" | "desc";

const COLUMNS: { label: string; field: SortField | null; align?: "center" | "right" }[] = [
  { label: "DSO ID",                               field: "dsoId" },
  { label: "Department",                           field: "department" },
  { label: "DSO Description",                      field: null },
  { label: "Primary SG",                           field: null },
  { label: "Secondary SG",                         field: null },
  { label: "Tertiary SG",                          field: null },
  { label: "Weightage",                            field: "weightage", align: "center" },
  { label: "Progress (%)",                         field: "progress",  align: "center" },
  { label: "Action",                               field: null,        align: "center" },
];

function progressColor(p: number) {
  if (p >= 75) return "bg-green-500";
  if (p >= 50) return "bg-brand-500";
  if (p >= 25) return "bg-amber-400";
  return "bg-red-400";
}

const addSchema = z.object({
  department: z.string().min(1, "Department is required"),
  objective:  z.string().min(1, "DSO is required"),
  primarySG:   z.string().min(1, "Primary SG is required"),
  secondarySG: z.string().optional(),
  tertiarySG:  z.string().optional(),
  weightage:   z.coerce.number().min(1).max(5),
});
type AddForm = z.infer<typeof addSchema>;

const editSchema = z.object({
  objective:   z.string().min(1, "DSO is required"),
  primarySG:   z.string().min(1, "Primary SG is required"),
  secondarySG: z.string().optional(),
  tertiarySG:  z.string().optional(),
  weightage:   z.coerce.number().min(1).max(5),
});
type EditForm = z.infer<typeof editSchema>;

const DSO_COL_WIDTHS = [60, 140, 500, 75, 75, 75, 65, 80, 55];

// ── DSO Orbit Chart ────────────────────────────────────────────────────────

function dsoProgressRingColor(p: number): [string, string] {
  if (p >= 80) return ["#4ade80", "#16a34a"];
  if (p >= 50) return ["#fbbf24", "#d97706"];
  return ["#f87171", "#dc2626"];
}

// ── DSO Strategy Wheel ────────────────────────────────────────────────────────
function dsoWheelPolarXY(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}
function dsoWheelArcPath(cx: number, cy: number, r1: number, r2: number, s: number, e: number) {
  const end = e <= s ? e + 360 : e;
  const lg  = end - s > 180 ? 1 : 0;
  const p1  = dsoWheelPolarXY(cx, cy, r2, s);
  const p2  = dsoWheelPolarXY(cx, cy, r2, end);
  const p3  = dsoWheelPolarXY(cx, cy, r1, end);
  const p4  = dsoWheelPolarXY(cx, cy, r1, s);
  return `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} A${r2},${r2} 0 ${lg} 1 ${p2.x.toFixed(1)},${p2.y.toFixed(1)} L${p3.x.toFixed(1)},${p3.y.toFixed(1)} A${r1},${r1} 0 ${lg} 0 ${p4.x.toFixed(1)},${p4.y.toFixed(1)} Z`;
}
function dsoWheelMid(s: number, e: number) {
  return ((s + (e <= s ? e + 360 : e)) / 2) % 360;
}
function dsoWheelRot(mid: number) {
  return mid > 180 ? mid - 90 + 180 : mid - 90;
}
// 7 paired segments — inner dept aligns exactly with outer objective
const DSO_WHEEL_PAIRS = [
  { start:   0, end:  52, color: "#0d9488", inner: { label: "Sales &\nMarketing"  }, outer: { label: "Create\nOpportunities" } },
  { start:  52, end: 103, color: "#2dd4bf", inner: { label: "Tendering"           }, outer: { label: "Winning"               } },
  { start: 103, end: 154, color: "#0f766e", inner: { label: "Project"             }, outer: { label: "Delivery\nResults"     } },
  { start: 154, end: 206, color: "#f59e0b", inner: { label: "Operations"          }, outer: { label: "Ensure\nEfficiency"    } },
  { start: 206, end: 257, color: "#3b82f6", inner: { label: "Technical"           }, outer: { label: "Maintain\nIntegrity"   } },
  { start: 257, end: 309, color: "#22c55e", inner: { label: "Finance"             }, outer: { label: "Stability"             } },
  { start: 309, end: 360, color: "#16a34a", inner: { label: "Human\nResources"    }, outer: { label: "Develop\nPeople"       } },
];
function DSOWheelChart() {
  const cx = 185, cy = 185;
  const iR1 = 52, iR2 = 115;
  const oR1 = 117, oR2 = 180;
  function renderLabel(pos: { x: number; y: number }, rot: number, label: string, fontSize: number, dy0: number, dyN: number) {
    const lines = label.split("\n");
    return (
      <text x={pos.x} y={pos.y} fill="white" fontSize={fontSize} fontWeight="700"
        textAnchor="middle" dominantBaseline="middle"
        transform={`rotate(${rot},${pos.x},${pos.y})`}>
        {lines.map((ln, li) => (
          <tspan key={li} x={pos.x} dy={li === 0 ? (lines.length > 1 ? dy0 : "0") : dyN}>{ln}</tspan>
        ))}
      </text>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "8px 0" }}>
      <svg viewBox="0 0 370 370" width={520} height={520}>
        {DSO_WHEEL_PAIRS.map(({ start, end, color, inner, outer }, i) => {
          const mid  = dsoWheelMid(start, end);
          const rot  = dsoWheelRot(mid);
          const span = end - start;
          const iPos = dsoWheelPolarXY(cx, cy, (iR1 + iR2) / 2, mid);
          const oPos = dsoWheelPolarXY(cx, cy, (oR1 + oR2) / 2, mid);
          return (
            <g key={i}>
              <path d={dsoWheelArcPath(cx, cy, iR1, iR2, start, end)} fill={color} stroke="white" strokeWidth="2" />
              <path d={dsoWheelArcPath(cx, cy, oR1, oR2, start, end)} fill={color} stroke="white" strokeWidth="2" />
              {span > 28 && renderLabel(iPos, rot, inner.label, 7.5, "-4.5", "9")}
              {span > 22 && renderLabel(oPos, rot, outer.label, 6.5, "-4",   "8")}
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={iR1 - 2} fill="white" />
        <text x={cx} y={cy - 7}  fill="#0d9488" fontSize="9"   fontWeight="700" textAnchor="middle">STRATEGY</text>
        <text x={cx} y={cy + 5}  fill="#94a3b8" fontSize="7.5" textAnchor="middle">Department</text>
        <text x={cx} y={cy + 15} fill="#94a3b8" fontSize="7.5" textAnchor="middle">Overview</text>
      </svg>
    </div>
  );
}

function DSOOrbitChart({ items }: { items: { department: string; progress: number; objective: string; delta: number | null; dsoRows: { dsoId: string; objective: string; progress: number }[] }[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { isDark } = useTheme();

  const OW = 560;
  const H  = 490;
  const cx = OW / 2;
  const cy = H  / 2;
  const mainR = 80;
  const count = items.length;
  const orbitDist = count <= 4 ? 155 : count <= 7 ? 170 : 185;
  const satSize = isDark ? 92 : 76;
  const satHalf = satSize / 2;
  const avgProg = count ? Math.round(items.reduce((s, i) => s + i.progress, 0) / count) : 0;

  const expandedIndex = expandedId ? items.findIndex(it => it.department === expandedId) : -1;
  const orbitRotDeg = expandedIndex >= 0 ? 90 - (expandedIndex / count) * 360 : 0;

  const positions = items.map((item, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
    return { ...item, sx: cx + orbitDist * Math.cos(angle), sy: cy + orbitDist * Math.sin(angle) };
  });

  const expandedItem = expandedId ? items.find(it => it.department === expandedId) ?? null : null;

  return (
    <div style={{ display: "flex", alignItems: "stretch", width: "100%" }}>

      {/* Left: orbit */}
      <div style={{ position: "relative", width: OW, height: H, flexShrink: 0, background: "transparent", borderRadius: isDark ? 16 : 0 }}>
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
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 20,
        }}>
          <div style={{ display: "flex", gap: 4, marginBottom: 7 }}>
            {["#4ade80", "#fbbf24", "#f87171", "#38bdf8"].map((c, i) => (
              <div key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: c }} />
            ))}
          </div>
          <span style={{ fontSize: 22, fontWeight: 700, color: isDark ? "white" : "#0f172a", lineHeight: 1 }}>{avgProg}%</span>
          <span style={{ fontSize: 10, color: isDark ? "#7b8db8" : "#94a3b8", marginTop: 5, textAlign: "center", lineHeight: 1.3 }}>
            DSO Progress<br />Overview
          </span>
        </div>

        {/* Rotating orbit layer */}
        <motion.div
          style={{ position: "absolute", inset: 0, transformOrigin: `${cx}px ${cy}px` }}
          animate={{ rotate: orbitRotDeg }}
          transition={{ type: "spring", stiffness: 180, damping: 28 }}
        >
          <svg width={OW} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} overflow="visible">
            {positions.map(({ sx, sy, progress, department }, i) => {
              const dx = sx - cx; const dy = sy - cy;
              const dist = Math.sqrt(dx * dx + dy * dy);
              const nx = dx / dist; const ny = dy / dist;
              const x1 = cx + (mainR + 14) * nx; const y1 = cy + (mainR + 14) * ny;
              const x2 = sx - (satHalf + 3) * nx; const y2 = sy - (satHalf + 3) * ny;
              const [dotColor] = dsoProgressRingColor(progress);
              return (
                <g key={department + i}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={isDark ? "rgba(160,175,255,0.55)" : "#cbd5e1"} strokeWidth="1.5" />
                  <circle cx={x2} cy={y2} r="4" fill={isDark ? "rgba(255,255,255,0.88)" : dotColor} />
                  <circle cx={x1} cy={y1} r="2.5" fill={isDark ? "rgba(255,255,255,0.82)" : "#94a3b8"} />
                </g>
              );
            })}
          </svg>

          {positions.map(({ sx, sy, progress, department, delta }) => {
            const isExp = expandedId === department;
            const [ca, cb] = dsoProgressRingColor(progress);
            const sw = 6;
            const r = (satSize - sw) / 2;
            const circ = 2 * Math.PI * r;
            const offset = circ * (1 - Math.min(progress, 100) / 100);
            const gid = `dso-o-${department.replace(/[\s-]/g, "")}`;
            return (
              <motion.div
                key={department}
                onClick={() => setExpandedId(isExp ? null : department)}
                animate={{ opacity: isExp ? 0.25 : 1, scale: isExp ? 0.82 : 1 }}
                transition={{ duration: 0.22 }}
                style={{
                  position: "absolute", left: sx - satHalf, top: sy - satHalf,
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
                    <span style={{ fontSize: isDark ? 11 : 9, color: isDark ? "#7b8db8" : "#64748b", marginTop: 3, textAlign: "center", lineHeight: 1.2, maxWidth: satSize - 8, whiteSpace: "normal", wordBreak: "break-word", padding: "0 4px" }}>
                      {department}
                    </span>
                  </div>
                </motion.div>
              </motion.div>
            );
          })}
        </motion.div>
      </div>

      {/* Right: core values OR detail panel */}
      <AnimatePresence mode="wait">
        {expandedItem ? (() => {
          const [ca, cb] = dsoProgressRingColor(expandedItem.progress);
          return (
            <motion.div
              key="dso-detail-panel"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 30 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              style={{ flex: 1, minWidth: 0, overflow: "hidden", borderLeft: `1px solid ${isDark ? "#1e3a2a" : "#f1f5f9"}` }}
            >
              <div style={{ width: "100%", height: H, display: "flex", flexDirection: "column", padding: "20px 24px 16px", position: "relative", boxSizing: "border-box" }}>
                <button
                  onClick={() => setExpandedId(null)}
                  style={{ position: "absolute", top: 14, right: 14, width: 26, height: 26, borderRadius: "50%", background: "#f1f5f9", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  <X size={13} color="#64748b" />
                </button>
                {/* Header */}
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 2 }}>Department</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "#0f172a" }}>{expandedItem.department}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                    <div style={{ flex: 1, height: 5, background: "#f1f5f9", borderRadius: 3, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${Math.min(expandedItem.progress, 100)}%`, background: `linear-gradient(90deg, ${ca}, ${cb})`, borderRadius: 3 }} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700, color: ca, minWidth: 36, textAlign: "right" }}>{expandedItem.progress}%</span>
                  </div>
                  <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", letterSpacing: "0.06em", textTransform: "uppercase" }}>vs last month</span>
                    {expandedItem.delta === null ? (
                      <span style={{ fontSize: 11, color: "#cbd5e1" }}>No data yet</span>
                    ) : (
                      <DeltaBadge delta={expandedItem.delta} size="md" />
                    )}
                  </div>
                </div>
                {/* Per-DSO table */}
                <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 6 }}>DSO Breakdown</div>
                <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7 }}>
                  {expandedItem.dsoRows.map((dr, idx) => {
                    const [dc] = dsoProgressRingColor(dr.progress);
                    return (
                      <motion.div key={dr.dsoId}
                        initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 + idx * 0.04, duration: 0.18 }}
                        style={{ background: "#f8fafc", borderRadius: 8, padding: "8px 10px", border: "1px solid #f1f5f9" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: "#0d9488", fontFamily: "monospace" }}>{dr.dsoId}</span>
                          <span style={{ fontSize: 12, fontWeight: 700, color: dc }}>{dr.progress}%</span>
                        </div>
                        <div style={{ fontSize: 11, color: "#475569", lineHeight: 1.45, marginBottom: 5 }}>{dr.objective || "—"}</div>
                        <div style={{ height: 3, background: "#e2e8f0", borderRadius: 2, overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${Math.min(dr.progress, 100)}%`, background: dc, borderRadius: 2 }} />
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          );
        })() : (
          <motion.div
            key="dso-core-values"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{ flex: 1, minWidth: 0, overflow: "hidden", borderLeft: `1px solid ${isDark ? "#1e3a2a" : "#f1f5f9"}`, display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <DSOWheelChart />
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}

export default function DSO() {
  const { widths: colWidths, startResize: startColResize } = useResizableTable(DSO_COL_WIDTHS);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir]     = useState<SortDir>("asc");
  const isFirstDsoSave = useRef(true);
  const [rows, setRows]           = useState<DSORow[]>(() => {
    try {
      const saved = localStorage.getItem("dso_rows");
      return saved ? (JSON.parse(saved) as DSORow[]) : SAMPLE_DATA;
    } catch { return SAMPLE_DATA; }
  });
  const [addOpen, setAddOpen]           = useState(false);
  const [progressHidden, setProgressHidden] = useState(false);

  const queryClient = useQueryClient();
  const { data: deptData } = useListDepartments();
  const [apRevision, setApRevision] = useState(0);
  useEffect(() => {
    const handler = () => setApRevision((r) => r + 1);
    window.addEventListener("lenog:ap_rows_updated", handler);
    return () => window.removeEventListener("lenog:ap_rows_updated", handler);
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
  const dsoByDept = useMemo(() => {
    const map: Record<string, { progresses: number[]; objective: string; dsoRows: { dsoId: string; objective: string; progress: number }[] }> = {};
    rows.forEach(r => {
      const p = computeDSOProgress(r.dsoId);
      if (!map[r.department]) map[r.department] = { progresses: [], objective: r.objective, dsoRows: [] };
      map[r.department].progresses.push(p);
      map[r.department].dsoRows.push({ dsoId: r.dsoId, objective: r.objective, progress: p });
    });
    return Object.entries(map).map(([department, data]) => ({
      department,
      progress: Math.round(data.progresses.reduce((a, b) => a + b, 0) / data.progresses.length),
      objective: data.objective,
      dsoRows: data.dsoRows,
    }));
  }, [rows, okrRows, apRows]);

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
  const dsoByDeptPrevMonth = useMemo(() => {
    if (!prevMonthEligible) return null;
    const reconstructed = reconstructApRowsAsOf(apRows, apHistory, prevMonthEnd);
    const map: Record<string, number[]> = {};
    rows.forEach(r => {
      const p = computeDSOProgress(r.dsoId, reconstructed);
      if (!map[r.department]) map[r.department] = [];
      map[r.department].push(p);
    });
    return Object.entries(map).map(([department, progresses]) => ({
      department,
      progress: Math.round(progresses.reduce((a, b) => a + b, 0) / progresses.length),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevMonthEligible, apRows, apHistory, prevMonthEnd, rows, okrRows]);

  const { deltaFor: dsoDeltaFor } = useProgressSnapshots(
    "dso",
    dsoByDept.map(d => ({ department: d.department, progress: d.progress })),
    dsoByDeptPrevMonth,
  );
  const dsoByDeptWithDelta = useMemo(
    () => dsoByDept.map(d => ({ ...d, delta: dsoDeltaFor(d.department, d.progress) })),
    [dsoByDept, dsoDeltaFor],
  );

  const topDepts = (deptData?.departments ?? []).filter((d) => !d.parentId);
  const updateDept = useUpdateDepartment();

  const [deleteId, setDeleteId]         = useState<string | null>(null);
  const [editRow, setEditRow]           = useState<DSORow | null>(null);
  const [batchMode, setBatchMode]       = useState(false);
  const [selectedIds, setSelectedIds]   = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchExpandedIds, setBatchExpandedIds] = useState<Set<string>>(new Set());

  const [bulkUploadOpen, setBulkUploadOpen] = useState(false);
  const [bulkFile, setBulkFile]             = useState<File | null>(null);
  const [bulkUploading, setBulkUploading]   = useState(false);
  const [bulkProgress, setBulkProgress]     = useState(0);
  type BulkRowResult = { rowNum: number; department: string; objective: string; status: "complete" | "failed"; error?: string };
  type ParsedDSORow  = { id: string; dsoId: string; department: string; objective: string; primarySG: string; secondarySG: string; tertiarySG: string; weightage: number; progress: number };
  const [bulkResult, setBulkResult]         = useState<{ rows: BulkRowResult[]; totalSuccess: number; totalFailed: number } | null>(null);
  const [bulkPendingRows, setBulkPendingRows] = useState<ParsedDSORow[]>([]);
  const [bulkConfirmed, setBulkConfirmed]   = useState(false);
  const [bulkRefOpen, setBulkRefOpen]       = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fixAbbrOpen, setFixAbbrOpen]     = useState(false);
  const [fixAbbrValue, setFixAbbrValue]   = useState("");
  const [fixAbbrError, setFixAbbrError]   = useState("");
  const [fixAbbrSaving, setFixAbbrSaving] = useState(false);

  function openFixAbbr() {
    setFixAbbrValue("");
    setFixAbbrError("");
    setFixAbbrOpen(true);
  }

  async function saveFixAbbr() {
    const trimmed = fixAbbrValue.trim().toUpperCase();
    if (!trimmed) { setFixAbbrError("DCT abbreviation is required."); return; }
    const dept = topDepts.find((d) => d.name === watch("department"));
    if (!dept) { setFixAbbrError("Department not found."); return; }
    setFixAbbrSaving(true);
    try {
      await updateDept.mutateAsync({ id: dept.id, data: { dctAbbreviation: trimmed } });
      await queryClient.invalidateQueries({ queryKey: getListDepartmentsQueryKey() });
      clearErrors("department");
      setFixAbbrOpen(false);
    } catch {
      setFixAbbrError("Failed to save. Please try again.");
    } finally {
      setFixAbbrSaving(false);
    }
  }

  useEffect(() => {
    if (isFirstDsoSave.current) { isFirstDsoSave.current = false; return; }
    saveStrategicData("dso_rows", rows);
  }, [rows]);

  const [sgOptions, setSgOptions] = useState<{ sgCode: string; description: string }[]>([]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sg_rows");
      setSgOptions(saved ? JSON.parse(saved) : []);
    } catch { setSgOptions([]); }
  }, [addOpen, editRow, bulkRefOpen]);

  // ── Search + Filter state ────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery]             = useState("");
  const [filterDept, setFilterDept]               = useState("__all__");
  const [filterPrimarySG, setFilterPrimarySG]     = useState("__all__");
  const [filterSecondarySG, setFilterSecondarySG] = useState("__all__");
  const [filterTertiarySG, setFilterTertiarySG]   = useState("__all__");
  const [filterWeightage, setFilterWeightage]     = useState("__all__");

  function clearFilters() {
    setSearchQuery("");
    setFilterDept("__all__");
    setFilterPrimarySG("__all__");
    setFilterSecondarySG("__all__");
    setFilterTertiarySG("__all__");
    setFilterWeightage("__all__");
  }

  const hasActiveFilter =
    searchQuery.trim() !== "" ||
    filterDept !== "__all__" ||
    filterPrimarySG !== "__all__" ||
    filterSecondarySG !== "__all__" ||
    filterTertiarySG !== "__all__" ||
    filterWeightage !== "__all__";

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
    defaultValues: { objective: "", primarySG: "", secondarySG: "", tertiarySG: "", weightage: 0 },
  });

  function openEdit(row: DSORow) {
    editReset({
      objective:   row.objective,
      primarySG:   row.primarySG,
      secondarySG: row.secondarySG,
      tertiarySG:  row.tertiarySG,
      weightage:   row.weightage,
    });
    setEditRow(row);
  }

  function onEditSubmit(data: EditForm) {
    setRows((prev) =>
      prev.map((r) =>
        r.id === editRow!.id
          ? { ...r, objective: data.objective, primarySG: data.primarySG, secondarySG: data.secondarySG ?? "", tertiarySG: data.tertiarySG ?? "", weightage: data.weightage }
          : r
      )
    );
    setEditRow(null);
  }

  function downloadDSOTemplate() {
    const headers = ["department", "objective", "primarySG", "secondarySG", "tertiarySG", "weightage"];
    const sample  = ["Operations", "Improve operational efficiency", "SG-001", "SG-002", "", "3"];
    const note    = ["# weightage must be 1–5; secondarySG and tertiarySG are optional", "", "", "", "", ""];
    const csv = [headers, note, sample].map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dso_bulk_upload_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
        else { inQuotes = !inQuotes; }
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  }

  async function processBulkUpload() {
    if (!bulkFile) return;
    setBulkUploading(true);
    setBulkProgress(0);
    setBulkResult(null);

    const text = await bulkFile.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const [headerLine, ...dataLines] = lines;
    const headers = parseCSVLine(headerLine).map((h) => h.toLowerCase());
    const col = (cells: string[], name: string) => (cells[headers.indexOf(name)] ?? "").trim();

    type ParsedRow = { rowNum: number; department: string; objective: string; primarySG: string; secondarySG: string; tertiarySG: string; weightage: number };

    // Snapshot allowed values from the system at upload time
    const allowedDepts  = new Set(topDepts.map((d) => d.name));
    const allowedSG     = new Set(
      (() => { try { return (JSON.parse(localStorage.getItem("sg_rows") ?? "[]") as { sgCode: string }[]).map((s) => s.sgCode); } catch { return []; } })()
    );
    const allowedWeightage = new Set(["1", "2", "3", "4", "5"]);

    const validRows: ParsedRow[] = [];
    const rowResults: BulkRowResult[] = [];

    for (let i = 0; i < dataLines.length; i++) {
      const raw = dataLines[i];
      if (!raw.trim()) continue;
      const cells = parseCSVLine(raw);
      if (cells[0]?.startsWith("#")) continue;
      if (cells.every((c) => !c.trim())) continue;

      const rowNum       = i + 2;
      const department   = col(cells, "department");
      const objective    = col(cells, "objective");
      const primarySG    = col(cells, "primarysg");
      const secondarySG  = col(cells, "secondarysg");
      const tertiarySG   = col(cells, "tertiarysg");
      const weightageRaw = col(cells, "weightage");
      const weightage    = parseInt(weightageRaw, 10);

      const rowErrors: string[] = [];

      // Required + must match system dropdown
      if (!department)                      rowErrors.push("Department is required");
      else if (!allowedDepts.has(department)) rowErrors.push(`Department "${department}" does not match any department in the system`);

      if (!objective) rowErrors.push("Objective is required");

      if (!primarySG)                        rowErrors.push("Primary SG is required");
      else if (!allowedSG.has(primarySG))    rowErrors.push(`Primary SG "${primarySG}" does not match any SG code in the system`);

      if (secondarySG && !allowedSG.has(secondarySG))
        rowErrors.push(`Secondary SG "${secondarySG}" does not match any SG code in the system`);

      if (tertiarySG && !allowedSG.has(tertiarySG))
        rowErrors.push(`Tertiary SG "${tertiarySG}" does not match any SG code in the system`);

      if (!weightageRaw)                            rowErrors.push("Weightage is required");
      else if (!allowedWeightage.has(weightageRaw)) rowErrors.push(`Weightage "${weightageRaw}" is invalid — must be 1, 2, 3, 4, or 5`);

      if (rowErrors.length > 0) {
        rowResults.push({ rowNum, department, objective, status: "failed", error: rowErrors.join("; ") });
      } else {
        validRows.push({ rowNum, department, objective, primarySG, secondarySG, tertiarySG, weightage });
        rowResults.push({ rowNum, department, objective, status: "complete" });
      }
    }

    const total = rowResults.length;

    // Simulate progress row by row
    for (let i = 0; i < total; i++) {
      setBulkProgress(Math.round(((i + 1) / total) * 100));
      await new Promise((res) => setTimeout(res, 40));
    }

    // Build pending rows (not yet committed to state)
    const batchMax: Record<string, number> = {};
    const newDSORows: ParsedDSORow[] = validRows.map((r) => {
      const dept = topDepts.find((d) => d.name === r.department);
      const abbr = (dept?.dctAbbreviation ?? "").trim().toUpperCase();
      const nextNum = abbr ? nextDSONum(abbr, rows, batchMax) : (batchMax["__no_abbr__"] ?? 0) + 1;
      if (abbr) batchMax[abbr] = nextNum;
      else batchMax["__no_abbr__"] = nextNum;
      return {
        id:          crypto.randomUUID(),
        dsoId:       abbr ? `${abbr}-DSO-${String(nextNum).padStart(3, "0")}` : `DSO-${String(nextNum).padStart(3, "0")}`,
        department:  r.department,
        objective:   r.objective,
        primarySG:   r.primarySG,
        secondarySG: r.secondarySG,
        tertiarySG:  r.tertiarySG,
        weightage:   r.weightage,
        progress:    0,
      };
    });
    setBulkPendingRows(newDSORows);

    const totalFailed = rowResults.filter((r) => r.status === "failed").length;
    setBulkResult({ rows: rowResults, totalSuccess: validRows.length, totalFailed });
    setBulkUploading(false);
  }

  function confirmBulkImport() {
    if (bulkPendingRows.length === 0) return;
    setRows((prev) => [...prev, ...bulkPendingRows]);
    setBulkConfirmed(true);
  }

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    setError,
    clearErrors,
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
    defaultValues: { department: "", objective: "", primarySG: "", secondarySG: "", tertiarySG: "", weightage: 0 },
  });

  function handleSort(field: SortField | null) {
    if (!field) return;
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function nextDSONum(abbr: string, allRows: DSORow[], batchMax?: Record<string, number>): number {
    const prefix = `${abbr}-DSO-`;
    const nums = allRows
      .filter((r) => r.dsoId.startsWith(prefix))
      .map((r) => parseInt(r.dsoId.replace(prefix, ""), 10))
      .filter((n) => !isNaN(n));
    const batchHighest = batchMax?.[abbr] ?? 0;
    const existingHighest = nums.length > 0 ? Math.max(...nums) : 0;
    return Math.max(existingHighest, batchHighest) + 1;
  }

  function onSubmit(data: AddForm) {
    const dept = topDepts.find((d) => d.name === data.department);
    const abbr = (dept?.dctAbbreviation ?? "").trim().toUpperCase();
    if (!abbr) {
      setError("department", {
        type: "manual",
        message: "This department does not have DCT abbreviation creation. Please update the department's DCT abbreviation before adding a DSO.",
      });
      return;
    }
    const nextNum = nextDSONum(abbr, rows);
    const prefix = `${abbr}-`;
    const newRow: DSORow = {
      id:          crypto.randomUUID(),
      dsoId:       `${prefix}DSO-${String(nextNum).padStart(3, "0")}`,
      department:  data.department,
      objective:   data.objective,
      primarySG:   data.primarySG,
      secondarySG: data.secondarySG ?? "",
      tertiarySG:  data.tertiarySG ?? "",
      weightage:   data.weightage,
      progress:    0,
    };
    setRows((prev) => [...prev, newRow]);
    reset();
    setAddOpen(false);
  }

  const sorted = [...rows].sort((a, b) => {
    if (!sortField) return 0;
    const av = a[sortField];
    const bv = b[sortField];
    if (typeof av === "number" && typeof bv === "number") {
      return sortDir === "asc" ? av - bv : bv - av;
    }
    return sortDir === "asc"
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av));
  });

  const filtered = sorted.filter((r) => {
    if (filterDept !== "__all__" && r.department !== filterDept) return false;
    if (filterPrimarySG !== "__all__" && r.primarySG !== filterPrimarySG) return false;
    if (filterSecondarySG !== "__all__" && r.secondarySG !== filterSecondarySG) return false;
    if (filterTertiarySG !== "__all__" && r.tertiarySG !== filterTertiarySG) return false;
    if (filterWeightage !== "__all__" && String(r.weightage) !== filterWeightage) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const match =
        r.dsoId.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.objective.toLowerCase().includes(q) ||
        r.primarySG.toLowerCase().includes(q) ||
        r.secondarySG.toLowerCase().includes(q) ||
        r.tertiarySG.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const deptValue = watch("department");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Department Strategic Objective</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Department Strategic Objectives</p>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={bulkUploadOpen} onOpenChange={(o) => { setBulkUploadOpen(o); if (!o) { setBulkFile(null); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); setBulkProgress(0); } }}>
            <DialogTrigger asChild>
              <Button variant="outline" className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm" size="sm">
                <Upload size={15} />
                Bulk Upload
              </Button>
            </DialogTrigger>
            <DialogContent className={`border-slate-200 dark:border-slate-700 transition-all duration-200 ${bulkRefOpen ? "sm:max-w-[900px]" : "sm:max-w-[700px]"}`}>
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Bulk Upload DSO</DialogTitle>
              </DialogHeader>
              <div className="space-y-5 py-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Upload a CSV file to create multiple DSO entries at once. Download the template to see the required format.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 text-brand-600 border-brand-200 hover:bg-brand-50"
                    onClick={downloadDSOTemplate}
                  >
                    <Download size={14} />
                    Download Template
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={`gap-2 border-slate-200 dark:border-slate-700 transition-colors ${bulkRefOpen ? "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200" : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                    onClick={() => setBulkRefOpen((v) => !v)}
                  >
                    <BookOpen size={14} />
                    Reference
                    {bulkRefOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </Button>
                </div>

                {bulkRefOpen && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Column Reference</p>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-700/50 max-h-[340px] overflow-y-auto">
                      {(() => {
                        const sgCodes = sgOptions.map((s) => s.sgCode);
                        const deptNames = topDepts.map((d) => d.name);
                        const rows: { col: string; required: boolean; desc: string; allowed: string[] | "freetext" | "number" }[] = [
                          { col: "department",  required: true,  desc: "Must exactly match one of the department names below.", allowed: deptNames },
                          { col: "objective",   required: true,  desc: "The strategic objective statement for this DSO entry.", allowed: "freetext" },
                          { col: "primarySG",   required: true,  desc: "Must exactly match one of the Strategic Goal codes below.", allowed: sgCodes },
                          { col: "secondarySG", required: false, desc: "Optional. Must match a valid SG code, or leave blank.", allowed: sgCodes },
                          { col: "tertiarySG",  required: false, desc: "Optional. Must match a valid SG code, or leave blank.", allowed: sgCodes },
                          { col: "weightage",   required: true,  desc: "Whole number indicating importance. Must be between 1 (lowest) and 5 (highest).", allowed: ["1", "2", "3", "4", "5"] },
                        ];
                        return rows.map(({ col, required, desc, allowed }) => (
                          <div key={col} className="px-4 py-3 space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">{col}</span>
                              {required
                                ? <span className="text-[10px] font-semibold text-red-500 uppercase tracking-wide">Required</span>
                                : <span className="text-[10px] text-slate-400 uppercase tracking-wide">Optional</span>}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{desc}</p>
                            <div className="flex flex-wrap gap-1.5">
                              {allowed === "freetext" ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[11px] font-medium italic">Free Text</span>
                              ) : allowed.length === 0 ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-600 text-[11px] font-medium">No entries yet — add some first</span>
                              ) : (
                                allowed.map((val, i) => (
                                  <span key={`${val}-${i}`} className="inline-flex items-center px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-mono shadow-sm">{val}</span>
                                ))
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}
                <div
                  className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer hover:border-brand-300 hover:bg-brand-50/40 transition-colors"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files[0];
                    if (f) { setBulkFile(f); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); }
                  }}
                >
                  <FileUp size={32} className="text-slate-400" />
                  {bulkFile
                    ? <p className="text-sm font-medium text-brand-700">{bulkFile.name}</p>
                    : <><p className="text-sm text-slate-500 dark:text-slate-400 font-medium">Click or drag &amp; drop your CSV file here</p>
                        <p className="text-xs text-slate-400">Accepts .csv files only</p></>}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { setBulkFile(f); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); }
                    }}
                  />
                </div>
                {bulkUploading && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Validating DSO entries…</span>
                      <span className="font-semibold text-brand-600">{bulkProgress}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand-500 rounded-full transition-all duration-200 ease-out"
                        style={{ width: `${bulkProgress}%` }}
                      />
                    </div>
                  </div>
                )}
                {bulkResult && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {/* Summary bar */}
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                        {bulkConfirmed ? "Import Complete" : "Validation Preview"}
                      </p>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="flex items-center gap-1 font-semibold text-green-600">
                          <span className="inline-block w-2 h-2 rounded-full bg-green-500" />
                          {bulkResult.totalSuccess} Complete
                        </span>
                        {bulkResult.totalFailed > 0 && (
                          <span className="flex items-center gap-1 font-semibold text-red-500">
                            <span className="inline-block w-2 h-2 rounded-full bg-red-400" />
                            {bulkResult.totalFailed} Failed
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Per-row table */}
                    <div className="max-h-[220px] overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 w-10">Row</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">DSO ID</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Department</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Objective</th>
                            <th className="px-3 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-20">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bulkResult.rows.map((r, idx) => {
                            const completesBefore = bulkResult.rows.slice(0, idx).filter((x) => x.status === "complete").length;
                            const dsoId = r.status === "complete" ? (bulkPendingRows[completesBefore]?.dsoId ?? "—") : null;
                            return (
                            <tr key={`${r.rowNum}-${r.department}-${r.objective}`} className={r.status === "failed" ? "bg-red-50" : "bg-white dark:bg-slate-800"}>
                              <td className="px-3 py-2 text-slate-400 font-mono">{r.rowNum}</td>
                              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                                {dsoId
                                  ? <span className="text-brand-700 font-semibold">{dsoId}</span>
                                  : <span className="italic text-slate-300">—</span>}
                              </td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap">{r.department || <span className="italic text-slate-300">—</span>}</td>
                              <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                                <span className="break-words whitespace-normal">{r.objective || <span className="italic text-slate-300">—</span>}</span>
                                {r.error && <span className="block text-red-500 mt-0.5">{r.error}</span>}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {r.status === "complete"
                                  ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-700 font-semibold text-[10px]">&#10003; Complete</span>
                                  : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 dark:border-red-900/50 text-red-600 font-semibold text-[10px]">&#10007; Failed</span>
                                }
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
              <DialogFooter>
                {bulkConfirmed ? (
                  /* ── Post-confirm: just close ── */
                  <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={() => setBulkUploadOpen(false)}>
                    Done
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" onClick={() => setBulkUploadOpen(false)} disabled={bulkUploading}>Cancel</Button>

                    {(bulkFile || bulkResult) && (
                      <Button
                        variant="ghost"
                        className="text-slate-500 dark:text-slate-400 hover:text-red-600 gap-1.5"
                        disabled={bulkUploading}
                        onClick={() => {
                          setBulkFile(null);
                          setBulkResult(null);
                          setBulkPendingRows([]);
                          setBulkProgress(0);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                      >
                        <X size={14} /> Clear
                      </Button>
                    )}

                    {bulkResult ? (
                      /* ── Preview shown: Re-upload or Confirm ── */
                      <>
                        <Button
                          variant="outline"
                          className="gap-2 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          onClick={() => {
                            setBulkFile(null);
                            setBulkResult(null);
                            setBulkPendingRows([]);
                            setBulkProgress(0);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                        >
                          <Upload size={14} /> Re-upload
                        </Button>
                        <Button
                          className="bg-brand-600 hover:bg-brand-700 text-white gap-2"
                          disabled={bulkPendingRows.length === 0}
                          onClick={confirmBulkImport}
                        >
                          Confirm Import ({bulkPendingRows.length} row{bulkPendingRows.length !== 1 ? "s" : ""})
                        </Button>
                      </>
                    ) : (
                      /* ── No preview yet: Validate button ── */
                      <Button
                        className="bg-brand-600 hover:bg-brand-700 text-white gap-2"
                        onClick={processBulkUpload}
                        disabled={!bulkFile || bulkUploading}
                      >
                        {bulkUploading ? "Validating…" : <><Upload size={14} /> Validate</>}
                      </Button>
                    )}
                  </>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button
            size="sm"
            variant="outline"
            className={`gap-1.5 border-slate-200 dark:border-slate-700 transition-colors ${batchMode ? "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200" : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
            onClick={() => { setBatchMode((v) => !v); setSelectedIds(new Set()); }}
          >
            {batchMode ? <X size={14} /> : <Trash2 size={14} />}
            {batchMode ? "Cancel" : "Batch Select"}
          </Button>
          {batchMode && selectedIds.size > 0 && (
            <Button
              size="sm"
              variant="destructive"
              className="gap-1.5"
              onClick={() => setBatchDeleteOpen(true)}
            >
              <Trash2 size={14} />
              Delete ({selectedIds.size})
            </Button>
          )}
          <Button
            size="sm"
            className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5"
            onClick={() => setAddOpen(true)}
          >
            <Plus size={15} />
            Add DSO
          </Button>
        </div>
      </div>

      {/* Add DSO Dialog */}
      <Dialog open={addOpen} onOpenChange={(open) => { if (!open) { reset(); } setAddOpen(open); }}>
        <DialogContent className="sm:max-w-[700px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Add DSO</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-1">
            {/* 1. Department */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Department <span className="text-red-500">*</span>
              </Label>
              {topDepts.length > 0 ? (
                <Select value={deptValue} onValueChange={(v) => setValue("department", v, { shouldValidate: true })}>
                  <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400">
                    <SelectValue placeholder="Select department…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto">
                    {topDepts.map((d) => (
                      <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  {...register("department")}
                  placeholder="Enter department name"
                  className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400"
                />
              )}
              {errors.department && (
                <div className="space-y-1.5">
                  <p className="text-xs text-red-500">{errors.department.message}</p>
                  {errors.department.type === "manual" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-red-300 text-red-600 hover:bg-red-50"
                      onClick={openFixAbbr}
                    >
                      Update DCT Abbreviation
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* 2. Department Strategic Objective */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Department Strategic Objective (DSO) <span className="text-red-500">*</span>
              </Label>
              <Textarea
                {...register("objective")}
                placeholder="Describe the strategic objective…"
                rows={2}
                className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
              />
              {errors.objective && (
                <p className="text-xs text-red-500">{errors.objective.message}</p>
              )}
            </div>

            {/* 3. Primary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Primary SG <span className="text-red-500">*</span>
              </Label>
              <Select
                value={watch("primarySG") || "__none__"}
                onValueChange={(v) => setValue("primarySG", v === "__none__" ? "" : v, { shouldValidate: true })}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— Select —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">
                      {sg.sgCode} — {sg.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.primarySG && (
                <p className="text-xs text-red-500">{errors.primarySG.message}</p>
              )}
            </div>

            {/* 4. Secondary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Secondary SG</Label>
              <Select
                value={watch("secondarySG") || "__none__"}
                onValueChange={(v) => setValue("secondarySG", v === "__none__" ? "" : v)}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— None —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">
                      {sg.sgCode} — {sg.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 5. Tertiary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tertiary SG</Label>
              <Select
                value={watch("tertiarySG") || "__none__"}
                onValueChange={(v) => setValue("tertiarySG", v === "__none__" ? "" : v)}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— None —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">
                      {sg.sgCode} — {sg.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 6. Weightage */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Weightage <span className="text-red-500">*</span>
              </Label>
              <Select
                value={watch("weightage") ? String(watch("weightage")) : ""}
                onValueChange={(v) => setValue("weightage", Number(v), { shouldValidate: true })}
              >
                <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400">
                  <SelectValue placeholder="Select weightage…" />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.weightage && (
                <p className="text-xs text-red-500">{errors.weightage.message}</p>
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
                Add DSO
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteId} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
        <DialogContent className="sm:max-w-[360px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete DSO</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {rows.find((r) => r.id === deleteId)?.dsoId ?? "this DSO"}
              </span>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => setDeleteId(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => {
                  const target = rows.find((r) => r.id === deleteId);
                  if (target) {
                    try {
                      // Reset linkedDso on OKR rows that reference this DSO
                      const okrData = JSON.parse(localStorage.getItem("okr_rows") ?? "[]") as { okrId: string; linkedDso: string }[];
                      const affectedOkrIds: string[] = [];
                      const updatedOkrs = okrData.map((o) => {
                        if (o.linkedDso.startsWith(target.dsoId)) { affectedOkrIds.push(o.okrId); return { ...o, linkedDso: "" }; }
                        return o;
                      });
                      saveStrategicData("okr_rows", updatedOkrs);
                      // Unlink tasks associated with those OKRs
                      const taskMap: Record<string, string> = JSON.parse(localStorage.getItem("task_okr_map") ?? "{}");
                      const wtMap: Record<string, number>   = JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}");
                      Object.entries(taskMap).forEach(([taskId, okrId]) => {
                        if (affectedOkrIds.includes(okrId)) { delete taskMap[taskId]; delete wtMap[taskId]; }
                      });
                      saveStrategicData("task_okr_map", taskMap);
                      saveStrategicData("master_list_weightage_map", wtMap);
                    } catch { /* ignore */ }
                  }
                  setRows((prev) => prev.filter((r) => r.id !== deleteId));
                  setDeleteId(null);
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Batch Delete Confirmation Dialog */}
      <Dialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) { setBatchDeleteOpen(false); setBatchExpandedIds(new Set()); }
        }}
      >
        {(() => {
          const selectedRows = rows.filter((r) => selectedIds.has(r.id));
          const rowsWithOKRs = selectedRows.map((r) => ({
            row: r,
            linked: okrRows.filter((o) => o.linkedDso.startsWith(r.dsoId)),
          }));
          const totalLinked = rowsWithOKRs.reduce((s, x) => s + x.linked.length, 0);

          const toggleExpand = (id: string) =>
            setBatchExpandedIds((prev) => {
              const next = new Set(prev);
              next.has(id) ? next.delete(id) : next.add(id);
              return next;
            });

          return (
            <DialogContent className="sm:max-w-[860px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
              <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete Selected DSO</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-1">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  You are about to permanently delete{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedIds.size} DSO entr{selectedIds.size !== 1 ? "ies" : "y"}</span>.
                  This action cannot be undone.
                </p>

                {totalLinked > 0 && (
                  <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {totalLinked} linked OKR{totalLinked !== 1 ? "s" : ""} will be affected. Expand each DSO to review them.
                  </p>
                )}

                {/* ── Per-DSO accordion list ── */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-700/50 max-h-[380px] overflow-y-auto">
                  {rowsWithOKRs.map(({ row, linked }) => {
                    const isExpanded = batchExpandedIds.has(row.id);
                    return (
                      <div key={row.id}>
                        {/* Header row — always visible */}
                        <button
                          type="button"
                          className="w-full flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
                          onClick={() => { if (linked.length > 0) toggleExpand(row.id); }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-xs font-semibold text-brand-700 shrink-0">{row.dsoId}</span>
                            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[420px]">{row.objective}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 ml-2">
                            {linked.length > 0 ? (
                              <>
                                <span className="text-[11px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                  {linked.length} OKR{linked.length !== 1 ? "s" : ""}
                                </span>
                                {isExpanded
                                  ? <ChevronUp size={14} className="text-slate-400" />
                                  : <ChevronDown size={14} className="text-slate-400" />}
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No linked OKRs</span>
                            )}
                          </div>
                        </button>

                        {/* Expandable OKR table */}
                        {isExpanded && linked.length > 0 && (
                          <div className="border-t border-slate-100 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-slate-100 dark:border-slate-700/50">
                                  <th className="px-4 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap w-32">OKR ID</th>
                                  <th className="px-4 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Linked DSO</th>
                                  <th className="px-4 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-24">Weightage</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                                {linked.map((o) => (
                                  <tr key={o.okrId} className="bg-white dark:bg-slate-800">
                                    <td className="px-4 py-2 font-mono font-semibold text-brand-700 whitespace-nowrap">{o.okrId}</td>
                                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400 max-w-[340px]">
                                      <span className="line-clamp-1">{o.linkedDso}</span>
                                    </td>
                                    <td className="px-4 py-2 text-center text-slate-500 dark:text-slate-400">{o.weightage}%</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                    onClick={() => { setBatchDeleteOpen(false); setBatchExpandedIds(new Set()); }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
                    onClick={() => {
                      // Reset linkedDso on OKR rows and unlink tasks for all deleted DSOs
                      try {
                        const okrData = JSON.parse(localStorage.getItem("okr_rows") ?? "[]") as { okrId: string; linkedDso: string }[];
                        const affectedOkrIds: string[] = [];
                        const updatedOkrs = okrData.map((o) => {
                          if (rowsWithOKRs.some(({ row }) => o.linkedDso.startsWith(row.dsoId))) {
                            affectedOkrIds.push(o.okrId);
                            return { ...o, linkedDso: "" };
                          }
                          return o;
                        });
                        saveStrategicData("okr_rows", updatedOkrs);
                        const taskMap: Record<string, string> = JSON.parse(localStorage.getItem("task_okr_map") ?? "{}");
                        const wtMap: Record<string, number>   = JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}");
                        Object.entries(taskMap).forEach(([taskId, okrId]) => {
                          if (affectedOkrIds.includes(okrId)) { delete taskMap[taskId]; delete wtMap[taskId]; }
                        });
                        saveStrategicData("task_okr_map", taskMap);
                        saveStrategicData("master_list_weightage_map", wtMap);
                      } catch { /* ignore */ }
                      setRows((prev) => prev.filter((r) => !selectedIds.has(r.id)));
                      setSelectedIds(new Set());
                      setBatchDeleteOpen(false);
                      setBatchExpandedIds(new Set());
                      setBatchMode(false);
                    }}
                  >
                    <Trash2 size={13} />
                    Delete {selectedIds.size} Entr{selectedIds.size !== 1 ? "ies" : "y"}
                  </Button>
                </div>
              </div>
            </DialogContent>
          );
        })()}
      </Dialog>

      {/* Edit DSO Dialog */}
      <Dialog open={!!editRow} onOpenChange={(open) => { if (!open) setEditRow(null); }}>
        <DialogContent className="sm:max-w-[520px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Edit DSO — <span className="font-mono text-brand-600">{editRow?.dsoId}</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={editHandleSubmit(onEditSubmit)} className="space-y-4 pt-1">
            {/* Department (read-only) */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Department</Label>
              <div className="h-9 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400 select-none">
                {editRow?.department}
              </div>
            </div>

            {/* Objective */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Department Strategic Objective (DSO) <span className="text-red-500">*</span>
              </Label>
              <Textarea
                {...editRegister("objective")}
                rows={2}
                className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
              />
              {editErrors.objective && <p className="text-xs text-red-500">{editErrors.objective.message}</p>}
            </div>

            {/* Primary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Primary SG <span className="text-red-500">*</span>
              </Label>
              <Select
                value={editWatch("primarySG") || "__none__"}
                onValueChange={(v) => editSetValue("primarySG", v === "__none__" ? "" : v, { shouldValidate: true })}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— Select —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">{sg.sgCode} — {sg.description}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {editErrors.primarySG && <p className="text-xs text-red-500">{editErrors.primarySG.message}</p>}
            </div>

            {/* Secondary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Secondary SG</Label>
              <Select
                value={editWatch("secondarySG") || "__none__"}
                onValueChange={(v) => editSetValue("secondarySG", v === "__none__" ? "" : v)}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— None —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">{sg.sgCode} — {sg.description}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Tertiary SG */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tertiary SG</Label>
              <Select
                value={editWatch("tertiarySG") || "__none__"}
                onValueChange={(v) => editSetValue("tertiarySG", v === "__none__" ? "" : v)}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select strategic goal…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                  <SelectItem value="__none__">— None —</SelectItem>
                  {sgOptions.map((sg) => (
                    <SelectItem key={sg.sgCode} value={sg.sgCode} className="whitespace-normal break-words">{sg.sgCode} — {sg.description}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Weightage */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Weightage <span className="text-red-500">*</span>
              </Label>
              <Select
                value={editWatch("weightage") ? String(editWatch("weightage")) : ""}
                onValueChange={(v) => editSetValue("weightage", Number(v), { shouldValidate: true })}
              >
                <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {editErrors.weightage && <p className="text-xs text-red-500">{editErrors.weightage.message}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => setEditRow(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">
                Save Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Fix DCT Abbreviation Dialog */}
      <Dialog open={fixAbbrOpen} onOpenChange={(open) => { if (!open) setFixAbbrOpen(false); }}>
        <DialogContent className="sm:max-w-[380px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Update DCT Abbreviation</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div className="space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Setting abbreviation for: <span className="font-semibold text-slate-700 dark:text-slate-300">{watch("department")}</span>
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                DCT Abbreviation <span className="text-red-500">*</span>
              </Label>
              <Input
                value={fixAbbrValue}
                onChange={(e) => { setFixAbbrValue(e.target.value.toUpperCase()); setFixAbbrError(""); }}
                placeholder="e.g. HR, FIN, OPS"
                className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400"
                maxLength={10}
              />
              {fixAbbrError && <p className="text-xs text-red-500">{fixAbbrError}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => setFixAbbrOpen(false)}
                disabled={fixAbbrSaving}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-brand-600 hover:bg-brand-700 text-white"
                onClick={saveFixAbbr}
                disabled={fixAbbrSaving}
              >
                {fixAbbrSaving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Progress Overview */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm px-5 py-5">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Progress Overview</h2>
              <p className="text-xs text-slate-400 mt-0.5">Per department</p>
            </div>
            <div className="flex items-center gap-4">
              <button
                onClick={() => setProgressHidden(h => !h)}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-brand-600 border border-slate-200 dark:border-slate-700 hover:border-brand-300 rounded-md px-2.5 py-1 transition-colors bg-white dark:bg-slate-800"
              >
                {progressHidden ? "Unhide" : "Hide"}
              </button>
            </div>
          </div>
          {!progressHidden && <DSOOrbitChart items={dsoByDeptWithDelta} />}
        </div>
      )}

      {/* ── Search bar ──────────────────────────────────────────────────────── */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by DSO ID, department, objective, or SG…"
          className="pl-8 pr-8 h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 bg-white dark:bg-slate-800"
        />
        {searchQuery && (
          <button
            type="button"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            onClick={() => setSearchQuery("")}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {/* ── Filter bar ──────────────────────────────────────────────────────── */}
      <div className={`flex items-center gap-2 flex-wrap rounded-lg border px-3 py-2 transition-colors ${hasActiveFilter ? "bg-brand-50/40 border-brand-200" : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"}`}>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          <Filter size={12} />
          Filter
        </span>
        <div className="flex items-center gap-2 flex-wrap flex-1">
          {/* Department */}
          <Select value={filterDept} onValueChange={setFilterDept}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 w-40 bg-white dark:bg-slate-800">
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Departments</SelectItem>
              {topDepts.map((d) => (
                <SelectItem key={d.name} value={d.name}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Primary SG */}
          <Select value={filterPrimarySG} onValueChange={setFilterPrimarySG}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 w-36 bg-white dark:bg-slate-800">
              <SelectValue placeholder="Primary SG" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Primary SG</SelectItem>
              {sgOptions.map((sg) => (
                <SelectItem key={sg.sgCode} value={sg.sgCode}>{sg.sgCode}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Secondary SG */}
          <Select value={filterSecondarySG} onValueChange={setFilterSecondarySG}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 w-36 bg-white dark:bg-slate-800">
              <SelectValue placeholder="Secondary SG" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Secondary SG</SelectItem>
              {sgOptions.map((sg) => (
                <SelectItem key={sg.sgCode} value={sg.sgCode}>{sg.sgCode}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Tertiary SG */}
          <Select value={filterTertiarySG} onValueChange={setFilterTertiarySG}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 w-36 bg-white dark:bg-slate-800">
              <SelectValue placeholder="Tertiary SG" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Tertiary SG</SelectItem>
              {sgOptions.map((sg) => (
                <SelectItem key={sg.sgCode} value={sg.sgCode}>{sg.sgCode}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Weightage */}
          <Select value={filterWeightage} onValueChange={setFilterWeightage}>
            <SelectTrigger className="h-8 text-xs border-slate-200 dark:border-slate-700 w-28 bg-white dark:bg-slate-800">
              <SelectValue placeholder="Weightage" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Weightage</SelectItem>
              {["1","2","3","4","5"].map((w) => (
                <SelectItem key={w} value={w}>{w}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasActiveFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-red-50 gap-1 px-2"
              onClick={clearFilters}
            >
              <X size={12} />
              Clear filters
            </Button>
          )}
        </div>
        {hasActiveFilter && (
          <span className="text-[11px] text-brand-600 font-medium shrink-0">
            {filtered.length} of {rows.length} shown
          </span>
        )}
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
        <table className="text-sm w-full" style={{ tableLayout: "fixed" }}>
          <colgroup>
            {batchMode && <col style={{ width: 40 }} />}
            {colWidths.map((w, i) => (
              <col key={i} style={[3, 4, 5].includes(i) ? { width: 75 } : i === 1 ? { width: 100 } : { width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
              {batchMode && (
                <th className="px-4 py-3" style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                    checked={filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(filtered.map((r) => r.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </th>
              )}
              {COLUMNS.map((col, i) => {
                const active = sortField === col.field && col.field !== null;
                const SortIcon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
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
                        onMouseDown={startColResize(i)}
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
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-16 text-center text-sm text-slate-400">
                  {rows.length === 0 ? <>No DSO records found. Click <strong>Add DSO</strong> to get started.</> : "No records match the active filters."}
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr
                  key={row.id}
                  className={`transition-colors ${selectedIds.has(row.id) ? "bg-brand-50/60" : "hover:bg-slate-50/60 dark:hover:bg-slate-800/50"}`}
                  onClick={batchMode ? () => setSelectedIds((prev) => {
                    const next = new Set(prev);
                    next.has(row.id) ? next.delete(row.id) : next.add(row.id);
                    return next;
                  }) : undefined}
                >
                  {batchMode && (
                    <td className="px-4 py-3 w-8" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                        checked={selectedIds.has(row.id)}
                        onChange={() => setSelectedIds((prev) => {
                          const next = new Set(prev);
                          next.has(row.id) ? next.delete(row.id) : next.add(row.id);
                          return next;
                        })}
                      />
                    </td>
                  )}
                  <td className="px-2 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap overflow-hidden">{row.dsoId}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap font-medium">{row.department}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-xs">
                    <span className="line-clamp-2 leading-snug">{row.objective}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    <span className="line-clamp-2 leading-snug text-xs">{row.primarySG}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    <span className="line-clamp-2 leading-snug text-xs">{row.secondarySG || "—"}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    <span className="line-clamp-2 leading-snug text-xs">{row.tertiarySG || "—"}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="inline-block bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                      {row.weightage}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {(() => {
                      const p = computeDSOProgress(row.dsoId);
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
              ))
            )}
          </tbody>
        </table>

        {filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-700/50 flex items-center justify-between text-xs text-slate-400">
            <span>{filtered.length} record{filtered.length !== 1 ? "s" : ""}{hasActiveFilter && ` (filtered from ${rows.length})`}</span>
            <span>
              Total weightage:{" "}
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                {filtered.reduce((sum, r) => sum + r.weightage, 0)}
              </span>
            </span>
          </div>
        )}
      </div>


    </div>
  );
}
