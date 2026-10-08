import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useTheme } from "@/hooks/useTheme";
import { saveStrategicData } from "@/lib/strategic-storage";
import { motion, AnimatePresence } from "framer-motion";
import { useListTasks } from "@workspace/api-client-react";
import { useResizableTable } from "@/hooks/useResizableTable";
import { useForm } from "react-hook-form";
import { z } from "zod/v4";
import { Plus, ArrowUp, ArrowDown, ArrowUpDown, Pencil, Trash2, X, Upload, Download, FileUp, ChevronDown, ChevronUp, BookOpen, SlidersHorizontal, Filter, Search, MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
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

type OKRRemark = { text: string; createdAt: string };

type OKRRow = {
  id: string;
  okrId: string;
  linkedDso: string;
  objective: string;
  keyResult: string;
  weightage: number;
  progress: number;
  remarks: OKRRemark[];
};

type SortField = keyof Pick<OKRRow, "okrId" | "weightage" | "progress">;
type SortDir = "asc" | "desc";

const COLUMNS: { label: string; field: SortField | null; align?: "center" }[] = [
  { label: "OKR ID",          field: "okrId" },
  { label: "Linked DSO",      field: null },
  { label: "Objective (O)",   field: null },
  { label: "Key Result (KR)", field: null },
  { label: "Weightage (%)",   field: "weightage", align: "center" },
  { label: "Progress (%)",    field: "progress",  align: "center" },
  { label: "Actions",         field: null,        align: "center" },
  { label: "Remarks",         field: null },
];

function progressColor(p: number) {
  if (p >= 75) return "bg-green-500";
  if (p >= 50) return "bg-brand-500";
  if (p >= 25) return "bg-amber-400";
  return "bg-red-400";
}

function deptAbbrFromLinkedDso(linkedDso: string): string {
  // linkedDso is stored as "{DEPT}-DSO-{num} — {objective}"
  // Extract everything before "-DSO-"
  const match = linkedDso.match(/^([^-]+(?:-[^D][^S]?[^O]?)*?)-DSO-/);
  if (match) return match[1];
  // Fallback: take the first dash-separated token
  return linkedDso.split("-")[0] ?? "OKR";
}

function nextOKRNumForDept(allRows: OKRRow[], deptAbbr: string, batchHighest = 0): number {
  const prefix = `${deptAbbr}-OKR-`;
  const nums = allRows
    .filter((r) => r.okrId.startsWith(prefix))
    .map((r) => parseInt(r.okrId.slice(prefix.length), 10))
    .filter((n) => !isNaN(n));
  return Math.max(nums.length > 0 ? Math.max(...nums) : 0, batchHighest) + 1;
}

const addSchema = z.object({
  linkedDso: z.string().min(1, "Linked DSO is required"),
  objective: z.string().min(1, "Objective is required"),
  keyResult: z.string().min(1, "Key Result is required"),
  weightage: z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
  progress:  z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
  remarks:   z.string().optional(),
});
type AddForm = z.infer<typeof addSchema>;
const editSchema = z.object({
  linkedDso: z.string().min(1, "Linked DSO is required"),
  objective: z.string().min(1, "Objective is required"),
  keyResult: z.string().min(1, "Key Result is required"),
  weightage: z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
  progress:  z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
});
type EditForm = z.infer<typeof editSchema>;

function makeResolver(schema: z.ZodType) {
  return async (values: unknown) => {
    const result = schema.safeParse(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors: Record<string, { type: string; message: string }> = {};
    if (result.error instanceof z.ZodError) {
      for (const issue of result.error.issues) {
        const key = issue.path.join(".");
        if (key && !errors[key]) errors[key] = { type: "validation", message: issue.message };
      }
    }
    return { values: {}, errors };
  };
}

const OKR_COL_WIDTHS = [70, 100, 140, 440, 110, 110, 110, 110];

function okrProgressRingColor(p: number): [string, string] {
  if (p >= 80) return ["#22c55e", "#4ade80"];
  if (p >= 50) return ["#f59e0b", "#fbbf24"];
  return ["#ef4444", "#f87171"];
}

function OKROrbitChart({ items }: {
  items: { department: string; progress: number; delta: number | null; okrRows: { okrId: string; objective: string; progress: number }[] }[]
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setContainerW(el.offsetWidth);
    const ro = new ResizeObserver(() => setContainerW(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  const centeredX = containerW > 0 ? Math.max(0, (containerW - OW) / 2) : 0;

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: H }}>
      {/* Orbit — x=centeredX when idle, x=0 when a dept is selected */}
      <motion.div
        animate={{ x: expandedItem ? 0 : centeredX }}
        transition={{ type: "spring", stiffness: 200, damping: 30 }}
        style={{ position: "absolute", left: 0, top: 0, width: OW, height: H, background: "transparent", borderRadius: 0 }}
      >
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
            OKR Progress<br />Overview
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
              const [dotColor] = okrProgressRingColor(progress);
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
            const [ca, cb] = okrProgressRingColor(progress);
            const sw = 6;
            const r = (satSize - sw) / 2;
            const circ = 2 * Math.PI * r;
            const offset = circ * (1 - Math.min(progress, 100) / 100);
            const gid = `okr-o-${department.replace(/[\s-]/g, "")}`;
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
      </motion.div>

      {/* Right: detail panel or placeholder */}
      <AnimatePresence mode="wait">
        {expandedItem && (() => {
          const [ca, cb] = okrProgressRingColor(expandedItem.progress);
          return (
            <motion.div
              key="okr-detail-panel"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 30 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              style={{ position: "absolute", left: OW + 8, right: 0, top: 0, height: H, overflow: "hidden", borderLeft: "1px solid #f1f5f9" }}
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
                {/* Per-OKR list */}
                <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 6 }}>
                  Objectives
                </div>
                <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7 }}>
                  {(() => {
                    const consolidated: { objective: string; progress: number }[] = [];
                    const seen = new Map<string, number[]>();
                    expandedItem.okrRows.forEach(kr => {
                      const key = kr.objective || "—";
                      if (!seen.has(key)) seen.set(key, []);
                      seen.get(key)!.push(kr.progress);
                    });
                    seen.forEach((progresses, objective) => {
                      consolidated.push({
                        objective,
                        progress: Math.round(progresses.reduce((a, b) => a + b, 0) / progresses.length),
                      });
                    });
                    return consolidated.map((item, idx) => {
                      const [dc] = okrProgressRingColor(item.progress);
                      return (
                        <motion.div key={item.objective}
                          initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 + idx * 0.04, duration: 0.18 }}
                          style={{ background: "#f8fafc", borderRadius: 8, padding: "8px 10px", border: "1px solid #f1f5f9" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: dc }}>{item.progress}%</span>
                          </div>
                          <div style={{ fontSize: 11, color: "#475569", lineHeight: 1.45, marginBottom: 5 }}>{item.objective}</div>
                          <div style={{ height: 3, background: "#e2e8f0", borderRadius: 2, overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${Math.min(item.progress, 100)}%`, background: dc, borderRadius: 2 }} />
                          </div>
                        </motion.div>
                      );
                    });
                  })()}
                </div>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
}

export default function OKR() {
  const { widths: colWidths, startResize: startColResize } = useResizableTable(OKR_COL_WIDTHS);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir]     = useState<SortDir>("asc");
  const isFirstOkrSave = useRef(true);
  const [rows, setRows]           = useState<OKRRow[]>(() => {
    try {
      const saved = localStorage.getItem("okr_rows");
      if (!saved) return [];
      const parsed = JSON.parse(saved) as Array<OKRRow & { remarks: unknown }>;
      return parsed.map((r) => ({
        ...r,
        remarks: typeof r.remarks === "string"
          ? (r.remarks ? [{ text: r.remarks, createdAt: new Date().toISOString() }] : [])
          : (Array.isArray(r.remarks) ? (r.remarks as OKRRemark[]) : []),
      }));
    } catch { return []; }
  });

  const [addOpen, setAddOpen]     = useState(false);
  const [editRow, setEditRow]     = useState<OKRRow | null>(null);
  const [deleteId, setDeleteId]   = useState<string | null>(null);
  const [remarkRowId, setRemarkRowId] = useState<string | null>(null);
  const [remarkText, setRemarkText]   = useState("");

  const [batchMode, setBatchMode]             = useState(false);
  const [selectedIds, setSelectedIds]         = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchExpandedIds, setBatchExpandedIds] = useState<Set<string>>(new Set());
  const [apRevision, setApRevision]           = useState(0);

  useEffect(() => {
    const handler = () => setApRevision((r) => r + 1);
    window.addEventListener("lenog:ap_rows_updated", handler);
    return () => window.removeEventListener("lenog:ap_rows_updated", handler);
  }, []);

  // ── Weightage Adjustment state ───────────────────────────────────────────────
  const [wtAdjOpen, setWtAdjOpen]           = useState(false);
  const [wtAdjDso, setWtAdjDso]             = useState<string>("__none__");
  const [wtAdjEdits, setWtAdjEdits]         = useState<Record<string, string>>({});
  const [wtAdjErrors, setWtAdjErrors]       = useState<Record<string, string>>({});

  // ── Bulk upload state ───────────────────────────────────────────────────────
  const [bulkUploadOpen, setBulkUploadOpen] = useState(false);
  const [bulkFile, setBulkFile]             = useState<File | null>(null);
  const [bulkUploading, setBulkUploading]   = useState(false);
  const [bulkProgress, setBulkProgress]     = useState(0);
  type BulkRowResult  = { rowNum: number; linkedDso: string; objective: string; status: "complete" | "failed"; error?: string };
  type ParsedOKRRow   = { id: string; okrId: string; linkedDso: string; objective: string; keyResult: string; weightage: number; progress: number; remarks: string };
  const [bulkResult, setBulkResult]           = useState<{ rows: BulkRowResult[]; totalSuccess: number; totalFailed: number } | null>(null);
  const [bulkPendingRows, setBulkPendingRows] = useState<ParsedOKRRow[]>([]);
  const [bulkConfirmed, setBulkConfirmed]     = useState(false);
  const [bulkRefOpen, setBulkRefOpen]         = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dsoOptions, setDsoOptions] = useState<string[]>([]);
  const [dsoOptionsByDept, setDsoOptionsByDept] = useState<Record<string, string[]>>({});
  const [addDept, setAddDept] = useState("");

  // ── Task-derived progress ────────────────────────────────────────────────────
  const { data: tasksData } = useListTasks();
  const allTasks = tasksData?.tasks ?? [];

  const [progressHidden, setProgressHidden] = useState(false);

  const taskOkrMap = useMemo<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("task_okr_map") ?? "{}"); } catch { return {}; }
  }, []);
  const mlWeightageMap = useMemo<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}"); } catch { return {}; }
  }, [allTasks]);

  // AP-derived progress: Σ(ap.progress × ap.weightage / 100) per OKR
  const apRows = useMemo<{ id: string; okrId: string; progress: number; weightage: number }[]>(() => {
    try {
      const saved = localStorage.getItem("ap_rows");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  }, [rows, apRevision]);

  function computeOKRProgress(okrId: string, apRowsOverride?: typeof apRows): number {
    const linked = (apRowsOverride ?? apRows).filter((ap) => ap.okrId === okrId);
    if (linked.length === 0) return 0;
    const total = linked.reduce((sum, ap) => sum + (ap.progress * ap.weightage) / 100, 0);
    return Math.min(100, Math.round(total));
  }

  useEffect(() => {
    if (isFirstOkrSave.current) { isFirstOkrSave.current = false; return; }
    saveStrategicData("okr_rows", rows);
  }, [rows]);

  // On mount: clear linkedDso for any OKR whose DSO no longer exists in dso_rows
  useEffect(() => {
    try {
      const validDsoIds = new Set(
        (JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string }[]).map((d) => d.dsoId)
      );
      setRows((prev) => {
        const anyChanged = prev.some(
          (r) => r.linkedDso && !validDsoIds.has(r.linkedDso.split(" — ")[0])
        );
        if (!anyChanged) return prev;
        return prev.map((r) =>
          r.linkedDso && !validDsoIds.has(r.linkedDso.split(" — ")[0])
            ? { ...r, linkedDso: "" }
            : r
        );
      });
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (addOpen || editRow || bulkRefOpen || bulkUploadOpen || wtAdjOpen) {
      try {
        const saved = localStorage.getItem("dso_rows");
        const parsed = saved ? (JSON.parse(saved) as { dsoId: string; objective: string; department: string }[]) : [];
        setDsoOptions(parsed.map((d) => `${d.dsoId} — ${d.objective}`));
        const byDept: Record<string, string[]> = {};
        for (const d of parsed) {
          const opt = `${d.dsoId} — ${d.objective}`;
          if (!byDept[d.department]) byDept[d.department] = [];
          byDept[d.department].push(opt);
        }
        setDsoOptionsByDept(byDept);
      } catch { setDsoOptions([]); setDsoOptionsByDept({}); }
    }
  }, [addOpen, editRow, bulkRefOpen, bulkUploadOpen, wtAdjOpen]);

  function handleSort(field: SortField | null) {
    if (!field) return;
    if (sortField === field) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortDir("asc"); }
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

  // ── Search + Filter state ────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery]         = useState("");
  const [filterOkrId, setFilterOkrId]         = useState("__all__");
  const [filterLinkedDso, setFilterLinkedDso] = useState("__all__");
  const [filterDept, setFilterDept]           = useState("__all__");
  const [pageSize, setPageSize]               = useState(25);
  const [currentPage, setCurrentPage]         = useState(1);

  function clearFilters() {
    setSearchQuery("");
    setFilterOkrId("__all__");
    setFilterLinkedDso("__all__");
    setFilterDept("__all__");
    setCurrentPage(1);
  }

  // Reset to page 1 whenever filters / search / sort change
  useEffect(() => { setCurrentPage(1); }, [searchQuery, filterOkrId, filterLinkedDso, filterDept]);

  const hasActiveFilter =
    searchQuery.trim() !== "" ||
    filterOkrId !== "__all__" ||
    filterLinkedDso !== "__all__" ||
    filterDept !== "__all__";

  const uniqueOkrIds    = Array.from(new Set(rows.map((r) => r.okrId).filter(Boolean))).sort();
  const uniqueLinkedDso = Array.from(new Set(rows.map((r) => r.linkedDso).filter(Boolean))).sort();
  const uniqueDepts     = Array.from(new Set(rows.map((r) => deptAbbrFromLinkedDso(r.linkedDso)).filter(Boolean))).sort();

  const deptAbbrToName = useMemo<Record<string, string>>(() => {
    try {
      const dsoRows = JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string; department: string }[];
      const map: Record<string, string> = {};
      for (const d of dsoRows) {
        const abbr = d.dsoId.split("-DSO-")[0];
        if (abbr && d.department) map[abbr] = d.department;
      }
      return map;
    } catch { return {}; }
  }, []);

  const okrByDept = useMemo(() => {
    const map: Record<string, { progresses: number[]; okrRows: { okrId: string; objective: string; progress: number }[] }> = {};
    rows.forEach(r => {
      const abbr = deptAbbrFromLinkedDso(r.linkedDso);
      if (!abbr) return;
      const p = computeOKRProgress(r.okrId);
      if (!map[abbr]) map[abbr] = { progresses: [], okrRows: [] };
      map[abbr].progresses.push(p);
      map[abbr].okrRows.push({ okrId: r.okrId, objective: r.objective, progress: p });
    });
    return Object.entries(map).map(([abbr, data]) => ({
      department: deptAbbrToName[abbr] ?? abbr,
      progress: Math.round(data.progresses.reduce((a, b) => a + b, 0) / data.progresses.length),
      okrRows: data.okrRows,
    }));
  }, [rows, apRows, allTasks, taskOkrMap, mlWeightageMap, deptAbbrToName]);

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
  const okrByDeptPrevMonth = useMemo(() => {
    if (!prevMonthEligible) return null;
    const reconstructed = reconstructApRowsAsOf(apRows, apHistory, prevMonthEnd);
    const map: Record<string, number[]> = {};
    rows.forEach(r => {
      const abbr = deptAbbrFromLinkedDso(r.linkedDso);
      if (!abbr) return;
      const p = computeOKRProgress(r.okrId, reconstructed);
      if (!map[abbr]) map[abbr] = [];
      map[abbr].push(p);
    });
    return Object.entries(map).map(([abbr, progresses]) => ({
      department: deptAbbrToName[abbr] ?? abbr,
      progress: Math.round(progresses.reduce((a, b) => a + b, 0) / progresses.length),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevMonthEligible, apRows, apHistory, prevMonthEnd, rows, deptAbbrToName]);

  const { deltaFor: okrDeltaFor } = useProgressSnapshots(
    "okr",
    okrByDept.map(d => ({ department: d.department, progress: d.progress })),
    okrByDeptPrevMonth,
  );
  const okrByDeptWithDelta = useMemo(
    () => okrByDept.map(d => ({ ...d, delta: okrDeltaFor(d.department, d.progress) })),
    [okrByDept, okrDeltaFor],
  );

  const filtered = sorted.filter((r) => {
    if (filterOkrId !== "__all__" && r.okrId !== filterOkrId) return false;
    if (filterLinkedDso !== "__all__" && r.linkedDso !== filterLinkedDso) return false;
    if (filterDept !== "__all__" && deptAbbrFromLinkedDso(r.linkedDso) !== filterDept) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const match =
        r.okrId.toLowerCase().includes(q) ||
        r.linkedDso.toLowerCase().includes(q) ||
        r.objective.toLowerCase().includes(q) ||
        r.keyResult.toLowerCase().includes(q) ||
        r.remarks.some((rk) => rk.text.toLowerCase().includes(q));
      if (!match) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(currentPage, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  // ── CSV helpers ─────────────────────────────────────────────────────────────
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

  function downloadOKRTemplate() {
    const headers = ["linkedDso", "objective", "keyResult", "weightage"];
    const sample  = ["OPS-DSO-001", "Achieve 20% revenue growth", "Increase quarterly sales by 20%", "80"];
    const note    = ["# linkedDso must match an existing DSO ID; weightage must be 0–100", "", "", ""];
    const csv = [headers, note, sample].map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "okr_bulk_upload_template.csv";
    a.click();
    URL.revokeObjectURL(url);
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

    type ParsedRow = { rowNum: number; linkedDso: string; objective: string; keyResult: string; weightage: number; progress: number; remarks: string };

    // Snapshot allowed DSO IDs from localStorage at upload time
    const allowedDsoIds = new Set(
      (() => {
        try {
          return (JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string; objective: string }[])
            .map((d) => d.dsoId);
        } catch { return []; }
      })()
    );
    // Map dsoId → full display string for storage
    const dsoIdToDisplay = (() => {
      try {
        return Object.fromEntries(
          (JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string; objective: string }[])
            .map((d) => [d.dsoId, `${d.dsoId} — ${d.objective}`])
        );
      } catch { return {} as Record<string, string>; }
    })();

    const validRows: ParsedRow[] = [];
    const rowResults: BulkRowResult[] = [];
    const total = dataLines.length;

    for (let i = 0; i < total; i++) {
      const raw = dataLines[i];
      if (!raw.trim()) continue;
      const cells = parseCSVLine(raw);
      if (cells[0]?.startsWith("#")) continue;
      if (cells.every((c) => !c.trim())) continue;

      const rowNum      = i + 2;
      const linkedDso   = col(cells, "linkeddso");
      const objective   = col(cells, "objective");
      const keyResult   = col(cells, "keyresult");
      const weightageRaw = col(cells, "weightage");
      const progressRaw  = col(cells, "progress");
      const remarks      = col(cells, "remarks");
      const weightage    = parseFloat(weightageRaw);
      const progress     = progressRaw ? parseFloat(progressRaw) : 0;

      const rowErrors: string[] = [];

      if (!linkedDso)                          rowErrors.push("linkedDso is required");
      else if (!allowedDsoIds.has(linkedDso))  rowErrors.push(`DSO ID "${linkedDso}" does not match any existing DSO in the system`);

      if (!objective) rowErrors.push("Objective is required");
      if (!keyResult) rowErrors.push("Key Result is required");

      if (!weightageRaw)                         rowErrors.push("Weightage is required");
      else if (isNaN(weightage) || weightage < 0 || weightage > 100)
        rowErrors.push(`Weightage "${weightageRaw}" is invalid — must be a number between 0 and 100`);

      if (progressRaw && (isNaN(progress) || progress < 0 || progress > 100))
        rowErrors.push(`Progress "${progressRaw}" is invalid — must be a number between 0 and 100`);

      if (rowErrors.length > 0) {
        rowResults.push({ rowNum, linkedDso, objective, status: "failed", error: rowErrors.join("; ") });
      } else {
        validRows.push({ rowNum, linkedDso: dsoIdToDisplay[linkedDso] ?? linkedDso, objective, keyResult, weightage, progress, remarks });
        rowResults.push({ rowNum, linkedDso, objective, status: "complete" });
      }

      setBulkProgress(Math.round(((i + 1) / total) * 100));
      await new Promise((res) => setTimeout(res, 40));
    }

    // Build pending rows (not yet committed to state)
    const batchHighestByDept: Record<string, number> = {};
    const newOKRRows: ParsedOKRRow[] = validRows.map((r) => {
      const deptAbbr = deptAbbrFromLinkedDso(r.linkedDso);
      const batchHighest = batchHighestByDept[deptAbbr] ?? 0;
      const nextNum = nextOKRNumForDept(rows, deptAbbr, batchHighest);
      batchHighestByDept[deptAbbr] = nextNum;
      return {
        id:        crypto.randomUUID(),
        okrId:     `${deptAbbr}-OKR-${String(nextNum).padStart(3, "0")}`,
        linkedDso: r.linkedDso,
        objective: r.objective,
        keyResult: r.keyResult,
        weightage: r.weightage,
        progress:  r.progress,
        remarks:   r.remarks?.trim() ? [{ text: r.remarks.trim(), createdAt: new Date().toISOString() }] : [],
      };
    });
    setBulkPendingRows(newOKRRows);

    setBulkResult({
      rows: rowResults,
      totalSuccess: validRows.length,
      totalFailed: rowResults.filter((r) => r.status === "failed").length,
    });
    setBulkUploading(false);
  }

  function confirmBulkImport() {
    if (bulkPendingRows.length === 0) return;
    setRows((prev) => [...prev, ...bulkPendingRows]);
    setBulkConfirmed(true);
  }

  // ── Add form ────────────────────────────────────────────────────────────────
  const [addDraft, setAddDraft] = useState<AddForm | null>(() => {
    try {
      const saved = localStorage.getItem("okr_add_draft");
      return saved ? (JSON.parse(saved) as AddForm) : null;
    } catch { return null; }
  });
  const [addFromDraft, setAddFromDraft] = useState(false);

  const {
    register:     addRegister,
    handleSubmit: addHandleSubmit,
    setValue:     addSetValue,
    watch:        addWatch,
    reset:        addReset,
    setError:     addSetError,
    getValues:    addGetValues,
    formState: { errors: addErrors },
  } = useForm<AddForm>({
    resolver: makeResolver(addSchema),
    defaultValues: { linkedDso: "", objective: "", keyResult: "", weightage: 0, progress: 0, remarks: "" },
  });

  const clearAddDraft = useCallback(() => {
    setAddDraft(null);
    setAddFromDraft(false);
    localStorage.removeItem("okr_add_draft");
  }, []);

  function openAddDialog() {
    if (addDraft) {
      addReset(addDraft);
      setAddFromDraft(true);
      // restore dept from draft's linkedDso prefix
      const dsoId = addDraft.linkedDso?.split(" — ")[0] ?? "";
      const deptFromDraft = dsoId.replace(/-DSO-\d+$/, "");
      setAddDept(deptFromDraft || "");
    } else {
      addReset();
      setAddFromDraft(false);
      setAddDept("");
    }
    setAddOpen(true);
  }

  function saveAsDraft() {
    const values = addGetValues();
    setAddDraft(values);
    localStorage.setItem("okr_add_draft", JSON.stringify(values));
    setAddOpen(false);
  }

  function onAddSubmit(data: AddForm) {
    const utilized = rows.filter((r) => r.linkedDso === data.linkedDso).reduce((s, r) => s + r.weightage, 0);
    const remaining = 100 - utilized;
    if (utilized + data.weightage > 100) {
      addSetError("weightage", {
        type: "manual",
        message: `Exceeds the 100% limit for this DSO. Currently ${utilized}% is utilized — only ${remaining}% remaining.`,
      });
      return;
    }
    const deptAbbr = deptAbbrFromLinkedDso(data.linkedDso);
    const nextNum = nextOKRNumForDept(rows, deptAbbr);
    const newRow: OKRRow = {
      id:        crypto.randomUUID(),
      okrId:     `${deptAbbr}-OKR-${String(nextNum).padStart(3, "0")}`,
      linkedDso: data.linkedDso,
      objective: data.objective,
      keyResult: data.keyResult,
      weightage: data.weightage,
      progress:  data.progress,
      remarks:   data.remarks?.trim() ? [{ text: data.remarks.trim(), createdAt: new Date().toISOString() }] : [],
    };
    setRows((prev) => [...prev, newRow]);
    clearAddDraft();
    setAddOpen(false);
    addReset();
  }

  // ── Edit form ───────────────────────────────────────────────────────────────
  const {
    register:     editRegister,
    handleSubmit: editHandleSubmit,
    setValue:     editSetValue,
    watch:        editWatch,
    reset:        editReset,
    formState: { errors: editErrors },
  } = useForm<EditForm>({
    resolver: makeResolver(editSchema),
    defaultValues: { linkedDso: "", objective: "", keyResult: "", weightage: 0, progress: 0 },
  });

  function openEdit(row: OKRRow) {
    editReset({
      linkedDso: row.linkedDso,
      objective: row.objective,
      keyResult: row.keyResult,
      weightage: row.weightage,
      progress:  row.progress,
    });
    setEditRow(row);
  }

  function onEditSubmit(data: EditForm) {
    setRows((prev) =>
      prev.map((r) =>
        r.id === editRow!.id
          ? { ...r, linkedDso: data.linkedDso, objective: data.objective, keyResult: data.keyResult, weightage: data.weightage, progress: data.progress }
          : r
      )
    );
    setEditRow(null);
  }

  function submitRemark() {
    if (!remarkRowId || !remarkText.trim()) return;
    const entry: OKRRemark = { text: remarkText.trim(), createdAt: new Date().toISOString() };
    setRows((prev) => prev.map((r) => r.id === remarkRowId ? { ...r, remarks: [...r.remarks, entry] } : r));
    setRemarkRowId(null);
    setRemarkText("");
  }

  return (
    <div className="space-y-6">
      {/* ── Page header & toolbar ───────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Objective Key Result</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Objective Key Results</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Bulk Upload */}
          <Dialog
            open={bulkUploadOpen}
            onOpenChange={(o) => { setBulkUploadOpen(o); if (!o) { setBulkFile(null); setBulkResult(null); setBulkPendingRows([]); setBulkConfirmed(false); setBulkProgress(0); } }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm" size="sm">
                <Upload size={15} />
                Bulk Upload
              </Button>
            </DialogTrigger>
            <DialogContent
              className={`border-slate-200 dark:border-slate-700 transition-all duration-200 ${bulkRefOpen ? "sm:max-w-[900px]" : "sm:max-w-[700px]"}`}
              aria-describedby={undefined}
            >
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Bulk Upload OKR</DialogTitle>
              </DialogHeader>
              <div className="space-y-5 py-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Upload a CSV file to create multiple OKR entries at once. Download the template to see the required format.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 text-brand-600 border-brand-200 hover:bg-brand-50"
                    onClick={downloadOKRTemplate}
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
                        const dsoIds = (() => {
                          try {
                            return (JSON.parse(localStorage.getItem("dso_rows") ?? "[]") as { dsoId: string }[]).map((d) => d.dsoId);
                          } catch { return []; }
                        })();
                        const refRows: { col: string; required: boolean; desc: string; allowed: string[] | "freetext" | "number" }[] = [
                          { col: "linkedDso",  required: true,  desc: "Must exactly match an existing DSO ID from the system.", allowed: dsoIds },
                          { col: "objective",  required: true,  desc: "The objective statement (O) for this OKR entry.", allowed: "freetext" },
                          { col: "keyResult",  required: true,  desc: "The key result statement (KR) for this OKR entry.", allowed: "freetext" },
                          { col: "weightage",  required: true,  desc: "Percentage weighting for this OKR. Must be a number between 0 and 100.", allowed: "number" },
                        ];
                        return refRows.map(({ col, required, desc, allowed }) => (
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
                              ) : allowed === "number" ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[11px] font-medium italic">Number (0–100)</span>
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

                {/* Drop zone */}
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

                {/* Progress bar */}
                {bulkUploading && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Validating OKR entries…</span>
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

                {/* Results table */}
                {bulkResult && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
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
                    <div className="max-h-[220px] overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 w-10">Row</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">OKR ID</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Linked DSO</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Objective</th>
                            <th className="px-3 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-20">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bulkResult.rows.map((r, idx) => {
                            const completesBefore = bulkResult.rows.slice(0, idx).filter((x) => x.status === "complete").length;
                            const okrId = r.status === "complete" ? (bulkPendingRows[completesBefore]?.okrId ?? "—") : null;
                            return (
                            <tr key={`${r.rowNum}-${r.linkedDso}-${r.objective}`} className={r.status === "failed" ? "bg-red-50" : "bg-white dark:bg-slate-800"}>
                              <td className="px-3 py-2 text-slate-400 font-mono">{r.rowNum}</td>
                              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                                {okrId
                                  ? <span className="text-brand-700 font-semibold">{okrId}</span>
                                  : <span className="italic text-slate-300">—</span>}
                              </td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap">{r.linkedDso || <span className="italic text-slate-300">—</span>}</td>
                              <td className="px-3 py-2 text-slate-500 dark:text-slate-400 max-w-[200px]">
                                <span className="line-clamp-1">{r.objective || <span className="italic text-slate-300">—</span>}</span>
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

          {/* Weightage Adjustment */}
          <Button
            size="sm"
            variant="outline"
            className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm"
            onClick={() => { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(true); }}
          >
            <SlidersHorizontal size={14} />
            Weightage Adjustment
          </Button>

          {/* Batch select */}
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
            onClick={openAddDialog}
          >
            <Plus size={15} />
            Add OKR
            {addDraft && (
              <span className="ml-1 inline-flex items-center justify-center w-2 h-2 rounded-full bg-amber-400" title="Draft saved" />
            )}
          </Button>
        </div>
      </div>

      {/* ── Add OKR Dialog ──────────────────────────────────────────────────── */}
      <Dialog open={addOpen} onOpenChange={(open) => { if (!open) setAddOpen(false); }}>
        <DialogContent className="sm:max-w-[700px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-2 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Add OKR</DialogTitle>
            {addFromDraft && (
              <div className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mt-1 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  Draft restored — your previously saved input has been pre-filled.
                </span>
                <button
                  type="button"
                  className="text-[11px] font-semibold text-amber-700 underline underline-offset-2 hover:text-red-600 shrink-0"
                  onClick={() => { clearAddDraft(); addReset(); }}
                >
                  Clear
                </button>
              </div>
            )}
          </DialogHeader>
          <form onSubmit={addHandleSubmit(onAddSubmit)} className="space-y-4 pt-1">
            {/* Department */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Department <span className="text-red-500">*</span>
              </Label>
              {Object.keys(dsoOptionsByDept).length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  No DSO entries found. Please add DSO records first.
                </p>
              ) : (
                <Select
                  value={addDept || "__none__"}
                  onValueChange={(v) => {
                    const dept = v === "__none__" ? "" : v;
                    setAddDept(dept);
                    addSetValue("linkedDso", "", { shouldValidate: false });
                  }}
                >
                  <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400">
                    <SelectValue placeholder="Select a department…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto">
                    <SelectItem value="__none__">— Select —</SelectItem>
                    {Object.keys(dsoOptionsByDept).sort().map((dept) => (
                      <SelectItem key={dept} value={dept}>{dept}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Linked DSO */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Linked DSO <span className="text-red-500">*</span>
              </Label>
              {!addDept ? (
                <p className="text-xs text-slate-400 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-3 py-2">
                  Select a Department first.
                </p>
              ) : (dsoOptionsByDept[addDept] ?? []).length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  No DSO entries for this department.
                </p>
              ) : (
                <Select
                  value={addWatch("linkedDso") || "__none__"}
                  onValueChange={(v) => addSetValue("linkedDso", v === "__none__" ? "" : v, { shouldValidate: true })}
                >
                  <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                    <SelectValue placeholder="Select a DSO…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                    <SelectItem value="__none__">— Select —</SelectItem>
                    {(dsoOptionsByDept[addDept] ?? []).map((opt) => (
                      <SelectItem key={opt} value={opt} className="text-sm whitespace-normal break-words">{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {addErrors.linkedDso && <p className="text-xs text-red-500">{addErrors.linkedDso.message}</p>}
              {(() => {
                const sel = addWatch("linkedDso");
                if (!sel || sel === "__none__") return null;
                const utilized = rows.filter((r) => r.linkedDso === sel).reduce((s, r) => s + r.weightage, 0);
                const inputRaw = Number(addWatch("weightage"));
                const inputVal = isNaN(inputRaw) || inputRaw < 0 ? 0 : inputRaw;
                const projected = utilized + inputVal;
                const remaining = Math.max(0, 100 - projected);
                const over = projected > 100;
                const hasInput = inputVal > 0;
                return (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Weightage budget for this DSO</span>
                      <span className={`font-semibold ${over ? "text-red-600" : remaining === 0 ? "text-amber-600" : "text-slate-700 dark:text-slate-300"}`}>
                        {hasInput ? `${projected}%` : `${utilized}%`} / 100% limit
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
                      {/* Already utilized portion */}
                      <div
                        className="h-full rounded-l-full transition-all duration-300 bg-slate-400"
                        style={{ width: `${Math.min(utilized, 100)}%` }}
                      />
                      {/* New input preview portion */}
                      {hasInput && utilized < 100 && (
                        <div
                          className={`h-full transition-all duration-300 ${over ? "bg-red-500" : projected >= 80 ? "bg-amber-400" : "bg-brand-500"}`}
                          style={{ width: `${Math.min(inputVal, 100 - utilized)}%` }}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-400">
                      <span className="flex items-center gap-1">
                        <span className="inline-block w-2 h-2 rounded-sm bg-slate-400" />
                        {utilized}% existing
                      </span>
                      {hasInput && (
                        <span className={`flex items-center gap-1 ${over ? "text-red-500 font-semibold" : projected >= 80 ? "text-amber-600" : "text-brand-600"}`}>
                          <span className={`inline-block w-2 h-2 rounded-sm ${over ? "bg-red-500" : projected >= 80 ? "bg-amber-400" : "bg-brand-500"}`} />
                          +{inputVal}% this OKR
                        </span>
                      )}
                      <span className="ml-auto">
                        {over ? <span className="text-red-500 font-semibold">Over by {projected - 100}%</span> : `${remaining}% remaining`}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Objective (O) <span className="text-red-500">*</span>
              </Label>
              <Textarea {...addRegister("objective")} placeholder="State the objective…" rows={2} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {addErrors.objective && <p className="text-xs text-red-500">{addErrors.objective.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Key Result (KR) <span className="text-red-500">*</span>
              </Label>
              <Textarea {...addRegister("keyResult")} placeholder="State the key result…" rows={2} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {addErrors.keyResult && <p className="text-xs text-red-500">{addErrors.keyResult.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Weightage (%) <span className="text-red-500">*</span>
              </Label>
              <Input {...addRegister("weightage")} type="number" min={0} max={100} className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" placeholder="0–100" />
              {addErrors.weightage && <p className="text-xs text-red-500">{addErrors.weightage.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Remarks</Label>
              <Textarea {...addRegister("remarks")} placeholder="Optional remarks…" rows={2} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <div>
                {addErrors.weightage?.type === "manual" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 border-amber-300 text-amber-700 hover:bg-amber-50"
                    onClick={saveAsDraft}
                  >
                    Save as Draft
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                  onClick={() => { clearAddDraft(); addReset(); setAddOpen(false); }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">Add OKR</Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Weightage Adjustment Dialog ──────────────────────────────────────── */}
      <Dialog open={wtAdjOpen} onOpenChange={(open) => { if (!open) { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); } setWtAdjOpen(open); }}>
        <DialogContent className="sm:max-w-[900px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Weightage Adjustment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            {/* DSO selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Linked DSO <span className="text-red-500">*</span>
              </Label>
              <Select
                value={wtAdjDso}
                onValueChange={(v) => { setWtAdjDso(v); setWtAdjEdits({}); setWtAdjErrors({}); }}
              >
                <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                  <SelectValue placeholder="Select a DSO…" />
                </SelectTrigger>
                <SelectContent className="max-w-[850px]">
                  <SelectItem value="__none__" disabled>Select a DSO…</SelectItem>
                  {dsoOptions.map((opt) => (
                    <SelectItem
                      key={opt}
                      value={opt}
                      className="items-start whitespace-normal break-words py-2.5 leading-snug"
                    >
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* OKR rows for this DSO */}
            {(() => {
              if (wtAdjDso === "__none__") return (
                <p className="text-sm text-slate-400 text-center py-6">Select a Linked DSO to view and adjust its OKR weightages.</p>
              );
              const dsoRows = rows.filter((r) => r.linkedDso === wtAdjDso);
              if (dsoRows.length === 0) return (
                <p className="text-sm text-slate-400 text-center py-6">No OKR entries found for this DSO.</p>
              );
              const totalEdited = dsoRows.reduce((sum, r) => {
                const v = Number(wtAdjEdits[r.id] ?? r.weightage);
                return sum + (isNaN(v) ? r.weightage : v);
              }, 0);
              const overLimit = totalEdited > 100;
              return (
                <div className="space-y-3">
                  {/* Budget summary bar */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Total weightage for this DSO</span>
                      <span className={`font-semibold ${overLimit ? "text-red-600" : totalEdited === 100 ? "text-green-600" : totalEdited >= 80 ? "text-amber-600" : "text-slate-700 dark:text-slate-300"}`}>
                        {totalEdited}% / 100%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${overLimit ? "bg-red-500" : totalEdited >= 80 ? "bg-amber-400" : "bg-brand-500"}`}
                        style={{ width: `${Math.min(totalEdited, 100)}%` }}
                      />
                    </div>
                    {overLimit && (
                      <p className="text-[11px] text-red-500 font-semibold">Over limit by {totalEdited - 100}% — adjust values before saving.</p>
                    )}
                  </div>

                  {/* Editable table */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 w-24">OKR ID</th>
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Objective (O)</th>
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Key Result (KR)</th>
                          <th className="text-center px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 w-28">Weightage (%)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {dsoRows.map((r) => {
                          const rawVal = wtAdjEdits[r.id] ?? String(r.weightage);
                          const numVal = Number(rawVal);
                          const hasErr = !!wtAdjErrors[r.id];
                          return (
                            <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="px-3 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{r.okrId}</td>
                              <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300 text-xs">{r.objective}</td>
                              <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 text-xs">{r.keyResult}</td>
                              <td className="px-3 py-2.5">
                                <div className="flex flex-col items-center gap-0.5">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={rawVal}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setWtAdjEdits((prev) => ({ ...prev, [r.id]: v }));
                                      const n = Number(v);
                                      if (v === "" || isNaN(n) || n < 0 || n > 100) {
                                        setWtAdjErrors((prev) => ({ ...prev, [r.id]: "0–100" }));
                                      } else {
                                        setWtAdjErrors((prev) => { const next = { ...prev }; delete next[r.id]; return next; });
                                      }
                                    }}
                                    className={`h-8 w-20 text-center px-0 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 ${hasErr ? "border-red-400" : ""}`}
                                    style={{ textAlign: "center" }}
                                  />
                                  {hasErr && <span className="text-[10px] text-red-500">{wtAdjErrors[r.id]}</span>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Footer total */}
                  <div className="flex justify-end pr-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">Total: <span className={`font-bold ${overLimit ? "text-red-600" : "text-slate-800 dark:text-slate-200"}`}>{totalEdited}%</span></span>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                onClick={() => { setWtAdjDso("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(false); }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-brand-600 hover:bg-brand-700 text-white"
                disabled={
                  wtAdjDso === "__none__" ||
                  Object.keys(wtAdjErrors).length > 0 ||
                  (() => {
                    const dsoRows = rows.filter((r) => r.linkedDso === wtAdjDso);
                    const total = dsoRows.reduce((s, r) => s + Number(wtAdjEdits[r.id] ?? r.weightage), 0);
                    return total > 100;
                  })()
                }
                onClick={() => {
                  if (Object.keys(wtAdjErrors).length > 0) return;
                  setRows((prev) =>
                    prev.map((r) => {
                      if (r.linkedDso !== wtAdjDso || wtAdjEdits[r.id] === undefined) return r;
                      return { ...r, weightage: Number(wtAdjEdits[r.id]) };
                    })
                  );
                  setWtAdjOpen(false);
                  setWtAdjDso("__none__");
                  setWtAdjEdits({});
                  setWtAdjErrors({});
                }}
              >
                Save Changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ───────────────────────────────────────── */}
      <Dialog open={!!deleteId} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
        {(() => {
          const targetRow   = rows.find((r) => r.id === deleteId);
          const linkedTasks = targetRow
            ? allTasks.filter((t) => taskOkrMap[t.id] === targetRow.okrId)
            : [];
          const statusLabel = (s?: string | null) => {
            const map: Record<string, string> = {
              yet_to_start: "Yet to Start", completed: "Completed",
              in_progress: "In Progress", pending: "Pending", delayed: "Delayed",
            };
            return s ? (map[s] ?? s) : "—";
          };
          const priorityColour = (p?: string | null) => {
            if (p === "high")   return "text-red-600 bg-red-50 border-red-200 dark:border-red-900/50";
            if (p === "medium") return "text-amber-600 bg-amber-50 border-amber-200";
            return "text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700";
          };
          return (
            <DialogContent
              className={`border-slate-200 dark:border-slate-700 ${linkedTasks.length > 0 ? "sm:max-w-[640px]" : "sm:max-w-[420px]"}`}
              aria-describedby={undefined}
            >
              <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete OKR</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-1">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  You are about to permanently delete{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{targetRow?.okrId ?? "this OKR"}</span>.
                  This action cannot be undone.
                </p>

                {linkedTasks.length > 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-amber-200 flex items-center justify-between">
                      <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">
                        Linked Tasks
                      </p>
                      <span className="text-xs font-semibold text-amber-600 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                        {linkedTasks.length} task{linkedTasks.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <p className="px-4 py-2 text-xs text-amber-600">
                      These tasks are currently linked to this OKR. They will be unlinked but not deleted.
                    </p>
                    <div className="max-h-[220px] overflow-y-auto border-t border-amber-100">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-amber-50 border-b border-amber-100">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold text-amber-700">Description</th>
                            <th className="px-3 py-2 text-center font-semibold text-amber-700 w-20">Priority</th>
                            <th className="px-3 py-2 text-left font-semibold text-amber-700 whitespace-nowrap w-32">Current Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-50">
                          {linkedTasks.map((t) => (
                            <tr key={t.id} className="bg-white dark:bg-slate-800">
                              <td className="px-3 py-2 text-slate-700 dark:text-slate-300 max-w-[260px]">
                                <span className="line-clamp-2">{t.title || t.description || "—"}</span>
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-semibold capitalize ${priorityColour(t.priority)}`}>
                                  {t.priority ?? "—"}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {statusLabel(t.currentStatus)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No tasks are currently linked to this OKR.</p>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                  <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setDeleteId(null)}>Cancel</Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-red-600 hover:bg-red-700 text-white"
                    onClick={() => {
                      if (targetRow) {
                        // Remove all task→OKR links for the deleted OKR
                        try {
                          const map: Record<string, string> = JSON.parse(localStorage.getItem("task_okr_map") ?? "{}");
                          const unlinkedTaskIds = Object.entries(map)
                            .filter(([, v]) => v === targetRow.okrId)
                            .map(([k]) => k);
                          unlinkedTaskIds.forEach((taskId) => { delete map[taskId]; });
                          saveStrategicData("task_okr_map", map);

                          // Also clear per-task weightages for those tasks in Summarize
                          const wt: Record<string, number> = JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}");
                          unlinkedTaskIds.forEach((taskId) => { delete wt[taskId]; });
                          saveStrategicData("master_list_weightage_map", wt);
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
          );
        })()}
      </Dialog>

      {/* ── Batch Delete Confirmation Dialog ─────────────────────────────────── */}
      <Dialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) { setBatchDeleteOpen(false); setBatchExpandedIds(new Set()); }
        }}
      >
        {(() => {
          const selectedRows = rows.filter((r) => selectedIds.has(r.id));
          const rowsWithTasks = selectedRows.map((r) => ({
            row: r,
            linked: allTasks.filter((t) => taskOkrMap[t.id] === r.okrId),
          }));
          const totalLinked = rowsWithTasks.reduce((s, x) => s + x.linked.length, 0);

          const statusLabel = (s?: string | null) => {
            const map: Record<string, string> = {
              yet_to_start: "Yet to Start", completed: "Completed",
              in_progress: "In Progress", pending: "Pending", delayed: "Delayed",
            };
            return s ? (map[s] ?? s) : "—";
          };
          const priorityColour = (p?: string | null) => {
            if (p === "high")   return "text-red-600 bg-red-50 border-red-200 dark:border-red-900/50";
            if (p === "medium") return "text-amber-600 bg-amber-50 border-amber-200";
            return "text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700";
          };

          const toggleExpand = (id: string) =>
            setBatchExpandedIds((prev) => {
              const next = new Set(prev);
              next.has(id) ? next.delete(id) : next.add(id);
              return next;
            });

          return (
            <DialogContent className="sm:max-w-[860px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
              <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete Selected OKRs</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-1">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  You are about to permanently delete{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedIds.size} OKR entr{selectedIds.size !== 1 ? "ies" : "y"}</span>.
                  This action cannot be undone.
                </p>

                {totalLinked > 0 && (
                  <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {totalLinked} linked task{totalLinked !== 1 ? "s" : ""} will be unlinked but not deleted.
                  </p>
                )}

                {/* ── Per-OKR accordion list ── */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-700/50 max-h-[360px] overflow-y-auto">
                  {rowsWithTasks.map(({ row, linked }) => {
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
                            <span className="font-mono text-xs font-semibold text-brand-700 shrink-0">{row.okrId}</span>
                            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[280px]">{row.objective}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 ml-2">
                            {linked.length > 0 ? (
                              <>
                                <span className="text-[11px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                  {linked.length} task{linked.length !== 1 ? "s" : ""}
                                </span>
                                {isExpanded
                                  ? <ChevronUp size={14} className="text-slate-400" />
                                  : <ChevronDown size={14} className="text-slate-400" />}
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No linked tasks</span>
                            )}
                          </div>
                        </button>

                        {/* Expandable task table */}
                        {isExpanded && linked.length > 0 && (
                          <div className="border-t border-slate-100 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-slate-100 dark:border-slate-700/50">
                                  <th className="px-4 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Description</th>
                                  <th className="px-4 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-20">Priority</th>
                                  <th className="px-4 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap w-32">Current Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                                {linked.map((t) => (
                                  <tr key={t.id} className="bg-white dark:bg-slate-800">
                                    <td className="px-4 py-2 text-slate-700 dark:text-slate-300 max-w-[260px]">
                                      <span className="line-clamp-2">{t.title || t.description || "—"}</span>
                                    </td>
                                    <td className="px-4 py-2 text-center">
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-semibold capitalize ${priorityColour(t.priority)}`}>
                                        {t.priority ?? "—"}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                      {statusLabel(t.currentStatus)}
                                    </td>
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
                  <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => { setBatchDeleteOpen(false); setBatchExpandedIds(new Set()); }}>Cancel</Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
                    onClick={() => {
                      // Unlink tasks and clear weightages for all deleted OKRs
                      try {
                        const map: Record<string, string> = JSON.parse(localStorage.getItem("task_okr_map") ?? "{}");
                        const wt: Record<string, number>  = JSON.parse(localStorage.getItem("master_list_weightage_map") ?? "{}");
                        rowsWithTasks.forEach(({ row, linked }) => {
                          linked.forEach((t) => { delete map[t.id]; delete wt[t.id]; });
                          void row; // suppress unused warning
                        });
                        saveStrategicData("task_okr_map", map);
                        saveStrategicData("master_list_weightage_map", wt);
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

      {/* ── Edit OKR Dialog ──────────────────────────────────────────────────── */}
      <Dialog open={!!editRow} onOpenChange={(open) => { if (!open) setEditRow(null); }}>
        <DialogContent className="sm:max-w-[520px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Edit OKR — <span className="font-mono text-brand-600">{editRow?.okrId}</span>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={editHandleSubmit(onEditSubmit)} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Linked DSO <span className="text-red-500">*</span>
              </Label>
              {dsoOptions.length === 0 ? (
                <div className="h-9 px-3 flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400 select-none">{editRow?.linkedDso}</div>
              ) : (
                <Select
                  value={editWatch("linkedDso") || "__none__"}
                  onValueChange={(v) => editSetValue("linkedDso", v === "__none__" ? "" : v, { shouldValidate: true })}
                >
                  <SelectTrigger className="h-auto min-h-9 py-2 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400 whitespace-normal [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:break-words [&>span]:text-left">
                    <SelectValue placeholder="Select a DSO…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto max-w-[640px]">
                    <SelectItem value="__none__">— Select —</SelectItem>
                    {dsoOptions.map((opt) => (
                      <SelectItem key={opt} value={opt} className="text-sm whitespace-normal break-words">{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {editErrors.linkedDso && <p className="text-xs text-red-500">{editErrors.linkedDso.message}</p>}
              {(() => {
                const sel = editWatch("linkedDso");
                if (!sel || sel === "__none__") return null;
                const utilized = rows.filter((r) => r.linkedDso === sel && r.id !== editRow?.id).reduce((s, r) => s + r.weightage, 0);
                const remaining = Math.max(0, 100 - utilized);
                const over = utilized > 100;
                return (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Weightage budget for this DSO</span>
                      <span className={`font-semibold ${over ? "text-red-600" : remaining === 0 ? "text-amber-600" : "text-slate-700 dark:text-slate-300"}`}>
                        {utilized}% utilized / 100% limit
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${over ? "bg-red-500" : utilized >= 80 ? "bg-amber-400" : "bg-brand-500"}`}
                        style={{ width: `${Math.min(utilized, 100)}%` }}
                      />
                    </div>
                    <p className={`text-[11px] ${over ? "text-red-500 font-semibold" : "text-slate-400"}`}>
                      {over ? `Over limit by ${utilized - 100}%` : `${remaining}% remaining`}
                    </p>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Objective (O) <span className="text-red-500">*</span>
              </Label>
              <Textarea {...editRegister("objective")} rows={2} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {editErrors.objective && <p className="text-xs text-red-500">{editErrors.objective.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Key Result (KR) <span className="text-red-500">*</span>
              </Label>
              <Textarea {...editRegister("keyResult")} rows={2} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {editErrors.keyResult && <p className="text-xs text-red-500">{editErrors.keyResult.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Weightage (%) <span className="text-red-500">*</span>
                </Label>
                <Input {...editRegister("weightage")} type="number" min={0} max={100} className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                {editErrors.weightage && <p className="text-xs text-red-500">{editErrors.weightage.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Progress (%)</Label>
                <Input {...editRegister("progress")} type="number" min={0} max={100} className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                {editErrors.progress && <p className="text-xs text-red-500">{editErrors.progress.message}</p>}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setEditRow(null)}>Cancel</Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">Save Changes</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Add Remark dialog ───────────────────────────────────────────────── */}
      {(() => {
        const remarkRow = rows.find((r) => r.id === remarkRowId);
        const history = remarkRow?.remarks ?? [];
        return (
          <Dialog open={remarkRowId !== null} onOpenChange={(open) => { if (!open) { setRemarkRowId(null); setRemarkText(""); } }}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-semibold text-slate-800 dark:text-slate-200">Remarks</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                {history.length > 0 && (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">History</p>
                    {history.map((rk, i) => (
                      <div key={i} className="rounded-md border border-slate-100 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900 px-3 py-2 space-y-0.5">
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">{rk.text}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(rk.createdAt).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">New remark</p>
                  <Textarea
                    value={remarkText}
                    onChange={(e) => setRemarkText(e.target.value)}
                    placeholder="Enter your remark…"
                    rows={3}
                    className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitRemark(); }}
                  />
                  <p className="text-[10px] text-slate-400">Ctrl+Enter to submit</p>
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => { setRemarkRowId(null); setRemarkText(""); }}>Cancel</Button>
                  <Button type="button" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white" disabled={!remarkText.trim()} onClick={submitRemark}>Add Remark</Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* ── Progress Overview ───────────────────────────────────────────────── */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm px-5 py-5">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Progress Overview</h2>
              <p className="text-xs text-slate-400 mt-0.5">Per department</p>
            </div>
            <button
              onClick={() => setProgressHidden(h => !h)}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-brand-600 border border-slate-200 dark:border-slate-700 hover:border-brand-300 rounded-md px-2.5 py-1 transition-colors bg-white dark:bg-slate-800"
            >
              {progressHidden ? "Unhide" : "Hide"}
            </button>
          </div>
          {!progressHidden && <OKROrbitChart items={okrByDeptWithDelta} />}
        </div>
      )}

      {/* ── Table ───────────────────────────────────────────────────────────── */}
      {/* ── Search bar ──────────────────────────────────────────────────────── */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by OKR ID, linked DSO, objective, key result, or remarks…"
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

        {/* Department */}
        <Select value={filterDept} onValueChange={setFilterDept}>
          <SelectTrigger className="h-7 text-xs w-36 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-brand-400">
            <SelectValue placeholder="Department" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Departments</SelectItem>
            {uniqueDepts.map((d) => (
              <SelectItem key={d} value={d}>{deptAbbrToName[d] ?? d}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* OKR ID */}
        <Select value={filterOkrId} onValueChange={setFilterOkrId}>
          <SelectTrigger className="h-7 text-xs w-36 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-brand-400">
            <SelectValue placeholder="OKR ID" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All OKR IDs</SelectItem>
            {uniqueOkrIds.map((id) => (
              <SelectItem key={id} value={id}>{id}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Linked DSO */}
        <Select value={filterLinkedDso} onValueChange={setFilterLinkedDso}>
          <SelectTrigger className="h-7 text-xs w-56 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-brand-400">
            <SelectValue placeholder="Linked DSO" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Linked DSOs</SelectItem>
            {uniqueLinkedDso.map((dso) => (
              <SelectItem key={dso} value={dso}>{dso}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={clearFilters}
            className="flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800 font-medium transition-colors ml-1"
          >
            <X size={11} /> Clear filters
          </button>
        )}

        <div className="ml-auto text-xs text-slate-400">
          {hasActiveFilter
            ? `${filtered.length} of ${rows.length} shown`
            : `${rows.length} record${rows.length !== 1 ? "s" : ""}`}
          {filtered.length > 0 && <span className="ml-2 text-slate-300">·</span>}
          {filtered.length > 0 && (
            <span className="ml-2">
              {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}
            </span>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
        <table className="text-sm w-full" style={{ tableLayout: "fixed" }}>
          <colgroup>
            {batchMode && <col style={{ width: 40 }} />}
            {colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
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
                    className={`px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap overflow-hidden ${col.align === "center" ? "text-center" : "text-left"}`}
                  >
                    {col.field ? (
                      <button type="button" onClick={() => handleSort(col.field)} className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
                        {col.label}
                        <SortIcon size={10} className={active ? "text-brand-500 shrink-0" : "text-slate-300 shrink-0"} />
                      </button>
                    ) : col.label}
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
                <td colSpan={COLUMNS.length + (batchMode ? 1 : 0)} className="px-4 py-16 text-center text-sm text-slate-400">
                  {rows.length === 0
                    ? <>No OKR records found. Click <strong>Add OKR</strong> to get started.</>
                    : "No records match the selected filters."}
                </td>
              </tr>
            ) : (
              paginated.map((row) => (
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
                  <td className="px-2 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap overflow-hidden">{row.okrId}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-[200px]">
                    <span className="leading-snug text-xs">{row.linkedDso.split(" — ")[0]}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-xs">
                    <span className="line-clamp-2 leading-snug">{row.objective}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-xs">
                    <span className="line-clamp-2 leading-snug">{row.keyResult}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="inline-block bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                      {row.weightage}%
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {(() => {
                      const p = computeOKRProgress(row.okrId);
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
                      {(() => {
                        const isDsoMissing = !row.linkedDso;
                        return (
                          <button
                            title={isDsoMissing ? "Edit — no DSO linked" : "Edit"}
                            onClick={() => openEdit(row)}
                            className={`p-1.5 rounded transition-colors ${isDsoMissing ? "text-red-500 hover:bg-red-50 hover:text-red-700" : "hover:bg-brand-50 text-slate-400 hover:text-brand-600"}`}
                          >
                            <Pencil size={14} />
                          </button>
                        );
                      })()}
                      <button title="Add Remark" onClick={() => { setRemarkRowId(row.id); setRemarkText(""); }} className="p-1.5 rounded hover:bg-brand-50 text-slate-400 hover:text-brand-600 transition-colors">
                        <MessageSquarePlus size={14} />
                      </button>
                      <button title="Delete" onClick={() => setDeleteId(row.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs max-w-[180px]">
                    {row.remarks.length > 0 ? (
                      <div className="space-y-0.5">
                        <div className="flex items-start gap-1.5">
                          <span className="line-clamp-2 leading-snug text-slate-700 dark:text-slate-300 flex-1">{row.remarks[row.remarks.length - 1].text}</span>
                          {row.remarks.length > 1 && (
                            <span className="shrink-0 text-[9px] font-semibold bg-brand-100 text-brand-700 rounded-full px-1.5 py-0.5 leading-none mt-0.5">{row.remarks.length}</span>
                          )}
                        </div>
                        <span className="text-slate-400 text-[10px]">
                          {new Date(row.remarks[row.remarks.length - 1].createdAt).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}
                        </span>
                      </div>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-700/50 flex items-center justify-between text-xs text-slate-400">
            <span>
              {filtered.length} record{filtered.length !== 1 ? "s" : ""}
              {hasActiveFilter && ` (filtered from ${rows.length})`}
            </span>
            <span>
              Total weightage:{" "}
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                {filtered.reduce((sum, r) => sum + r.weightage, 0)}%
              </span>
            </span>
          </div>
        )}
      </div>

      {/* ── Pagination ── */}
      {filtered.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-1">
          {/* Page size selector */}
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Rows per page:</span>
            {[10, 25, 50, 100].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => { setPageSize(n); setCurrentPage(1); }}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                  pageSize === n
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          {/* Page navigation */}
          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setCurrentPage(1)}
              disabled={safePage === 1}
              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium"
            >
              «
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium"
            >
              ‹
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
              .reduce<(number | "…")[]>((acc, p, idx, arr) => {
                if (idx > 0 && (p as number) - (arr[idx - 1] as number) > 1) acc.push("…");
                acc.push(p);
                return acc;
              }, [])
              .map((p, idx) =>
                p === "…" ? (
                  <span key={`ellipsis-${idx}`} className="px-1 text-slate-400">…</span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCurrentPage(p as number)}
                    className={`min-w-[28px] px-2 py-1 rounded text-xs font-medium transition-colors ${
                      safePage === p
                        ? "bg-brand-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                    }`}
                  >
                    {p}
                  </button>
                )
              )}

            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium"
            >
              ›
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(totalPages)}
              disabled={safePage === totalPages}
              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium"
            >
              »
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
