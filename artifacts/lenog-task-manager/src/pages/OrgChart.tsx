import { useMemo, useState, useRef, useEffect } from "react";
import { useListDepartments } from "@workspace/api-client-react";
import type { Department } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Network, X, User, UserPlus, Pencil, Check } from "lucide-react";

type DeptNode = Department & { children: Department[] };

type UserRecord = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
};

async function fetchUsers(): Promise<{ users: UserRecord[] }> {
  const res = await fetch("/api/users", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

const RING_COLORS = [
  "#22c55e", "#ef4444", "#3b82f6", "#eab308",
  "#a855f7", "#ec4899", "#f97316", "#06b6d4",
  "#84cc16", "#6366f1", "#14b8a6", "#f43f5e",
];

const CENTER_SLOT_KEY = "__center__";

function buildTree(departments: Department[]): DeptNode[] {
  const map = new Map<string, DeptNode>();
  const roots: DeptNode[] = [];
  for (const d of departments) map.set(d.id, { ...d, children: [] });
  for (const node of map.values()) {
    if (node.parentId) map.get(node.parentId)?.children.push(node);
    else roots.push(node);
  }
  roots.sort((a, b) => a.name.localeCompare(b.name));
  for (const node of map.values()) node.children.sort((a, b) => a.name.localeCompare(b.name));
  return roots;
}

function initials(u: UserRecord) {
  const f = u.firstName?.[0] ?? "";
  const l = u.lastName?.[0] ?? "";
  return (f + l).toUpperCase() || u.email?.[0]?.toUpperCase() || "?";
}
function fullName(u: UserRecord) {
  return [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
}

type SlotPopupProps = {
  users: UserRecord[];
  label: string;
  color: string;
  excludeIds: Set<string>;
  onConfirm: (userId: string) => void;
  onClose: () => void;
};

function SlotPopup({ users, label, color, excludeIds, onConfirm, onClose }: SlotPopupProps) {
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const q = query.toLowerCase();
  const filtered = users
    .filter((u) => !excludeIds.has(u.id))
    .filter((u) => fullName(u).toLowerCase().includes(q));
  const items: { id: string; label: string }[] = [
    ...(query ? [] : [{ id: "", label: "— Vacant —" }]),
    ...filtered.map((u) => ({ id: u.id, label: fullName(u) })),
  ];

  const defaultIdx = query ? 0 : (items.length > 1 ? 1 : 0);
  const [highlightIdx, setHighlightIdx] = useState(defaultIdx);

  useEffect(() => {
    setHighlightIdx(query ? 0 : (items.length > 1 ? 1 : 0));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const el = listRef.current?.children[highlightIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx]);

  function confirm(idx: number) {
    const item = items[idx];
    if (item !== undefined) onConfirm(item.id);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      confirm(highlightIdx);
    } else if (e.key === "Escape") {
      onClose();
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
            style={{ background: color + "20" }}>
            <User size={12} style={{ color }} />
          </div>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate max-w-[120px]">{label}</span>
        </div>
        <button onClick={onClose}
          className="text-slate-400 hover:text-slate-600 p-0.5 rounded transition-colors">
          <X size={13} />
        </button>
      </div>
      <div className="px-3 pt-2.5 pb-1.5">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search name…"
          className="w-full h-8 text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
        />
      </div>
      <div ref={listRef} className="max-h-44 overflow-y-auto pb-1.5">
        {items.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-3">No matches</p>
        ) : (
          items.map((item, idx) => (
            <button
              key={item.id || "__vacant__"}
              onMouseDown={(e) => { e.preventDefault(); confirm(idx); }}
              onMouseEnter={() => setHighlightIdx(idx)}
              className={[
                "w-full text-left px-3 py-1.5 text-sm transition-colors",
                idx === highlightIdx
                  ? "bg-brand-50 text-brand-800 font-semibold"
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50",
                item.id === "" ? "italic text-slate-400" : "",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export default function OrgChart() {
  const { data, isLoading } = useListDepartments();
  const departments = data?.departments ?? [];
  const tree = useMemo(() => buildTree(departments), [departments]);

  const { data: userData } = useQuery({ queryKey: ["users"], queryFn: fetchUsers });
  const users = userData?.users ?? [];

  // assignments: slotKey → userId  (slotKey = dept.id or CENTER_SLOT_KEY)
  const [assignments, setAssignments] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("org_chart_assignments") ?? "{}"); } catch { return {}; }
  });
  // userPositions: userId → job title string
  const [userPositions] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("user_positions") ?? "{}"); } catch { return {}; }
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedPos, setSelectedPos] = useState<{ x: number; y: number; r: number } | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  function assign(slotKey: string, userId: string) {
    setAssignments((prev) => {
      const next = userId ? { ...prev, [slotKey]: userId } : (() => { const n = { ...prev }; delete n[slotKey]; return n; })();
      localStorage.setItem("org_chart_assignments", JSON.stringify(next));
      return next;
    });
  }

  const selectedNode = selectedKey && selectedKey !== CENTER_SLOT_KEY
    ? tree.find((n) => n.id === selectedKey) ?? null : null;
  const panelLabel = selectedKey === CENTER_SLOT_KEY ? "Top Management" : (selectedNode?.name ?? null);
  const panelColor = selectedKey === CENTER_SLOT_KEY ? "#0d9488"
    : selectedNode ? RING_COLORS[tree.findIndex(n => n.id === selectedNode.id) % RING_COLORS.length] : "#3b82f6";

  // ── layout constants ─────────────────────────────────────────────
  const OW    = 540;
  const H     = 490;
  const cx    = OW / 2;
  const cy    = H  / 2;
  const mainR = 80;
  const count = tree.length;
  const orbitR = count <= 4 ? 168 : count <= 7 ? 188 : 206;
  const satR   = 52;

  const positions = tree.map((node, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
    return {
      node,
      sx: cx + orbitR * Math.cos(angle),
      sy: cy + orbitR * Math.sin(angle),
      color: "#5eead4",
    };
  });

  // Rotate orbit so focused satellite lands at 6 o'clock (south)
  const expandedIndex = focusedKey ? positions.findIndex(p => p.node.id === focusedKey) : -1;
  const orbitRotDeg   = expandedIndex >= 0 ? 180 - (expandedIndex / count) * 360 : 0;

  // ── slot circle helper ───────────────────────────────────────────
  function SlotContent({ slotKey, r, color }: { slotKey: string; r: number; color: string }) {
    const userId = assignments[slotKey];
    const user = userId ? users.find(u => u.id === userId) : null;
    const jobTitle = userId ? (userPositions[userId] ?? "") : "";
    const nameFontSize = Math.min(r * 0.22, 15);
    const roleFontSize = nameFontSize;
    const pad = r * 0.18;
    if (user) {
      return (
        <div style={{
          width: r * 2, height: r * 2, borderRadius: "50%",
          background: color + "14",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: `0 ${pad}px`,
          gap: 2,
        }}>
          {jobTitle && (
            <span style={{
              fontSize: roleFontSize, fontWeight: 700, color: "#000000",
              lineHeight: 1.2, textAlign: "center", wordBreak: "break-word",
            }}>
              {jobTitle}
            </span>
          )}
          <span style={{
            fontSize: nameFontSize, fontWeight: 400, color: "#4b5563",
            lineHeight: 1.2, textAlign: "center", wordBreak: "break-word",
          }}>
            {fullName(user)}
          </span>
        </div>
      );
    }
    return (
      <div style={{
        width: r * 2, height: r * 2, borderRadius: "50%",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        gap: 4,
      }}>
        <UserPlus size={r * 0.3} color="#cbd5e1" strokeWidth={1.5} />
        <span style={{ fontSize: r * 0.14, color: "#cbd5e1", fontWeight: 600, letterSpacing: "0.02em" }}>VACANT</span>
      </div>
    );
  }

  return (
    <div className="px-6 py-6 min-h-full flex flex-col" style={{ fontFamily: "Arial, sans-serif" }}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center shrink-0">
            <Network size={18} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Organisational Chart</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tree.length} department{tree.length !== 1 ? "s" : ""}
              {" · "}
              {Object.keys(assignments).length} role{Object.keys(assignments).length !== 1 ? "s" : ""} assigned
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { setEditMode((v) => !v); if (editMode) setSelectedKey(null); setFocusedKey(null); }}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors border ${
            editMode
              ? "bg-brand-600 text-white border-brand-600 hover:bg-brand-700"
              : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50"
          }`}
        >
          {editMode ? <><Check size={14} /> Done</> : <><Pencil size={14} /> Edit</>}
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-brand-400 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : tree.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 gap-3 text-slate-400">
          <Network size={40} className="opacity-30" />
          <p className="text-sm">No departments configured yet.</p>
        </div>
      ) : (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>

          <motion.div
            animate={{ y: focusedKey ? -130 : 0 }}
            transition={{ type: "spring", stiffness: 180, damping: 28 }}
          >
          <div style={{ position: "relative", width: OW, height: H, flexShrink: 0 }}>

            {/* Static SVG: orbit ring + center ring only */}
            <svg width={OW} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} overflow="visible">
              <circle cx={cx} cy={cy} r={orbitR} fill="none" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="4 5" />
              <circle cx={cx} cy={cy} r={mainR + 14} fill="none" stroke="#e2e8f0" strokeWidth="1.2" />
            </svg>

            {/* Centre circle — Top Management slot */}
            <motion.div
              style={{
                position: "absolute", left: cx - mainR, top: cy - mainR,
                width: mainR * 2, height: mainR * 2, borderRadius: "50%",
                cursor: "pointer", zIndex: 20,
              }}
              animate={{ scale: focusedKey ? 0.82 : 1, opacity: focusedKey ? 0.55 : 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 28 }}
              whileHover={{ scale: focusedKey ? 0.82 : 1.04 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                if (focusedKey) { setFocusedKey(null); return; }
                if (!editMode) return;
                if (selectedKey === CENTER_SLOT_KEY) { setSelectedKey(null); setSelectedPos(null); }
                else { setSelectedKey(CENTER_SLOT_KEY); setSelectedPos({ x: cx, y: cy, r: mainR }); }
              }}
            >
              {/* outer dashed ring */}
              {(() => {
                const isCenterActive = selectedKey === CENTER_SLOT_KEY || !!assignments[CENTER_SLOT_KEY];
                return (
                  <>
                    <svg width={mainR*2} height={mainR*2} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
                      <circle cx={mainR} cy={mainR} r={mainR - 2}
                        fill="none"
                        stroke={isCenterActive ? "#0d9488" : "#d1d5db"}
                        strokeWidth="1" strokeDasharray="4 4"
                        style={{ transition: "stroke 0.3s" }} />
                    </svg>
                    {/* inner circle with thick ring */}
                    <div style={{
                      position: "absolute", inset: 10, borderRadius: "50%",
                      background: "white",
                      boxShadow: isCenterActive
                        ? "0 0 0 8px #0d9488, 0 0 0 16px #99f6e4, 0 8px 32px rgba(0,0,0,0.12)"
                        : "0 0 0 8px #e2e8f0, 0 0 0 16px #f1f5f9, 0 8px 32px rgba(0,0,0,0.08)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      transition: "box-shadow 0.3s",
                    }}>
                      <SlotContent slotKey={CENTER_SLOT_KEY} r={mainR - 16} color="#0d9488" />
                    </div>
                  </>
                );
              })()}
            </motion.div>

            {/* ── Rotating orbit wrapper — entire ring sweeps together (SG pattern) ── */}
            <motion.div
              style={{ position: "absolute", inset: 0, transformOrigin: `${cx}px ${cy}px` }}
              animate={{ rotate: orbitRotDeg }}
              transition={{ type: "spring", stiffness: 180, damping: 28 }}
            >
              {/* Spokes SVG */}
              <svg width={OW} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} overflow="visible">
                {positions.map(({ sx, sy, node, color }) => {
                  const isSel = selectedKey === node.id;
                  const isFilled = !!assignments[node.id];
                  const isFocusedSpoke = focusedKey === node.id;
                  const isOtherSpoke = focusedKey !== null && !isFocusedSpoke;
                  const shrink = 0.42;
                  const dx = sx - cx; const dy = sy - cy;
                  const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                  const nx = dx / dist; const ny = dy / dist;
                  const x1 = cx + (mainR + 14) * nx; const y1 = cy + (mainR + 14) * ny;
                  const x2n = sx - (satR + 3) * nx;            const y2n = sy - (satR + 3) * ny;
                  const x2s = sx - (satR * shrink + 3) * nx;   const y2s = sy - (satR * shrink + 3) * ny;
                  const x2 = isOtherSpoke ? x2s : x2n;
                  const y2 = isOtherSpoke ? y2s : y2n;
                  const lineColor = (isSel || isFilled) ? color : "#cbd5e1";
                  const lineWidth = (isSel || isFilled) ? 2 : 1.5;
                  const spokeT = { type: "spring" as const, stiffness: 180, damping: 28, delay: focusedKey ? 0.35 : 0 };
                  return (
                    <g key={node.id}>
                      <motion.line
                        x1={x1} y1={y1}
                        animate={{ x2, y2 }}
                        initial={false}
                        transition={spokeT}
                        stroke={lineColor} strokeWidth={lineWidth} style={{ transition: "stroke 0.3s" }} />
                      <circle cx={x1} cy={y1} r={2.5} fill={color} style={{ transition: "fill 0.3s" }} />
                      <motion.circle
                        animate={{ cx: x2, cy: y2 }}
                        initial={false}
                        transition={spokeT}
                        r={4} fill={color} style={{ transition: "fill 0.3s" }} />
                    </g>
                  );
                })}
              </svg>

              {/* Satellite circles */}
              {positions.map(({ node, sx, sy, color }) => {
                const isSel = selectedKey === node.id;
                const isFocused = focusedKey === node.id;
                const isOtherFocused = focusedKey !== null && !isFocused;
                return (
                  <motion.div
                    key={node.id}
                    style={{
                      position: "absolute",
                      left: sx - satR, top: sy - satR,
                      width: satR * 2, height: satR * 2,
                      borderRadius: "50%",
                      cursor: "pointer",
                      zIndex: isFocused ? 20 : 15,
                    }}
                    animate={{
                      scale: isOtherFocused ? 0.42 : 1,
                      opacity: isOtherFocused ? 0.45 : 1,
                    }}
                    transition={{ type: "spring", stiffness: 180, damping: 28, delay: focusedKey ? 0.35 : 0 }}
                    whileHover={!focusedKey ? { scale: 1.06 } : {}}
                    onClick={() => {
                      if (editMode) {
                        if (selectedKey === node.id) { setSelectedKey(null); setSelectedPos(null); }
                        else { setSelectedKey(node.id); setSelectedPos({ x: sx, y: sy, r: satR }); }
                      } else {
                        setFocusedKey(k => k === node.id ? null : node.id);
                      }
                    }}
                  >
                    {/* Counter-rotate so content stays upright while orbit rotates */}
                    <motion.div
                      style={{ width: satR * 2, height: satR * 2, position: "relative" }}
                      animate={{ rotate: -orbitRotDeg }}
                      transition={{ type: "spring", stiffness: 180, damping: 28 }}
                    >
                      <svg width={satR * 2} height={satR * 2} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
                        <circle cx={satR} cy={satR} r={satR - 2}
                          fill="none" stroke={isSel ? color : "#d1d5db"}
                          strokeWidth="1" strokeDasharray="3 3"
                          style={{ transition: "stroke 0.3s" }} />
                      </svg>
                      <div style={{
                        position: "absolute", inset: 8, borderRadius: "50%",
                        background: "white",
                        boxShadow: `0 0 0 5px ${color}, 0 4px 16px rgba(0,0,0,0.1)`,
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}>
                        <SlotContent slotKey={node.id} r={satR - 14} color={color} />
                      </div>
                    </motion.div>
                  </motion.div>
                );
              })}

              {/* Labels — counter-rotate to stay upright */}
              {positions.map(({ node, sx, sy, color }) => {
                const dx = sx - cx; const dy = sy - cy;
                const len = Math.sqrt(dx * dx + dy * dy);
                const lx = sx + (dx / len) * (satR + 18);
                const ly = sy + (dy / len) * (satR + 18);
                const isSel = selectedKey === node.id;
                return (
                  <div key={node.id + "-lbl"} style={{
                    position: "absolute", left: lx, top: ly,
                    transform: "translate(-50%, -50%)",
                    textAlign: "center", pointerEvents: "none", zIndex: 10, maxWidth: 82,
                  }}>
                    <motion.span
                      animate={{ rotate: -orbitRotDeg }}
                      transition={{ type: "spring", stiffness: 180, damping: 28 }}
                      style={{
                        display: "block",
                        fontSize: 10, fontWeight: isSel ? 800 : 600,
                        color: isSel ? color : "#475569",
                        lineHeight: 1.3,
                      }}
                    >
                      {node.name}
                    </motion.span>
                  </div>
                );
              })}
            </motion.div>
            {/* ── End rotating orbit wrapper ── */}

            {/* Edit-mode floating assignment popup */}
            <AnimatePresence>
              {editMode && selectedKey && selectedPos && panelLabel && (
                <motion.div
                  key={selectedKey}
                  initial={{ opacity: 0, scale: 0.92, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: 6 }}
                  transition={{ type: "spring", stiffness: 320, damping: 26 }}
                  style={{
                    position: "absolute",
                    left: selectedPos.x,
                    top: selectedPos.y - selectedPos.r - 12,
                    transform: "translate(-50%, -100%)",
                    width: 224,
                    zIndex: 200,
                  }}
                >
                  <SlotPopup
                    users={users}
                    label={panelLabel}
                    color={panelColor}
                    excludeIds={new Set(
                      Object.entries(assignments)
                        .filter(([k]) => k !== selectedKey)
                        .map(([, v]) => v)
                        .filter(Boolean)
                    )}
                    onConfirm={(userId) => { assign(selectedKey, userId); setSelectedKey(null); setSelectedPos(null); }}
                    onClose={() => { setSelectedKey(null); setSelectedPos(null); }}
                  />
                  <div style={{
                    position: "absolute", bottom: -6, left: "50%", transform: "translateX(-50%)",
                    width: 12, height: 6, overflow: "hidden",
                  }}>
                    <div style={{
                      width: 10, height: 10, background: "white",
                      border: "1px solid #e2e8f0", borderRadius: 2,
                      transform: "rotate(45deg) translate(1px, -5px)",
                    }} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
