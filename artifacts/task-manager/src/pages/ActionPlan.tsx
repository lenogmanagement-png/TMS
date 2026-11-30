import { useState, useEffect, useRef, useCallback, Fragment } from "react";
import * as XLSX from "xlsx";
import { saveStrategicData } from "@/lib/strategic-storage";
import { logApProgressChanges, fetchApProgressHistory, type ApProgressHistoryEntry } from "@/lib/ap-progress-history";
import { useResizableTable } from "@/hooks/useResizableTable";
import { useForm, type FieldValues, type FieldErrors, type Resolver } from "react-hook-form";
import { z } from "zod/v4";
import {
  Plus, ArrowUp, ArrowDown, ArrowUpDown, Pencil, Trash2, X,
  Upload, Download, FileUp, ChevronDown, ChevronUp, BookOpen,
  Filter, Search, SlidersHorizontal, MessageSquarePlus, History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from "@/components/ui/alert-dialog";

// ── Types ────────────────────────────────────────────────────────────────────

type APRemark = { text: string; createdAt: string };

const PRIORITIES = ["High", "Medium", "Low"] as const;
type Priority = (typeof PRIORITIES)[number];

const STATUSES = ["Completed", "Ongoing", "On Hold", "Yet to Start"] as const;
type APStatus = (typeof STATUSES)[number];

type APRow = {
  id: string;
  apId: string;
  okrId: string;
  description: string;
  assignee: string;     // user ID
  dueDate: string;      // YYYY-MM-DD
  priority: Priority;
  weightage: number;
  status: APStatus;
  progress: number;
  remarks: APRemark[];
};

type SortField = keyof Pick<APRow, "apId" | "okrId" | "description" | "assignee" | "dueDate" | "priority" | "weightage" | "status" | "progress">;
type SortDir = "asc" | "desc";
type ApiUser = { id: string; name?: string | null; email?: string | null };

// ── Table columns ─────────────────────────────────────────────────────────────

const COLUMNS: { label: string; field: SortField | null; align?: "center" }[] = [
  { label: "AP ID",                    field: "apId" },
  { label: "OKR ID",                   field: "okrId" },
  { label: "Action Plan Description",  field: "description" },
  { label: "Due Date",                 field: "dueDate" },
  { label: "Priority",                 field: "priority",  align: "center" },
  { label: "Assignee",                 field: "assignee",  align: "center" },
  { label: "Weightage",                field: "weightage", align: "center" },
  { label: "Status",                   field: "status",    align: "center" },
  { label: "Progress (%)",             field: "progress",  align: "center" },
  { label: "Remark",                   field: null },
  { label: "Actions",                  field: null,        align: "center" },
];

const AP_COL_WIDTHS = [90, 90, 260, 50, 90, 50, 50, 130, 130, 250, 100];

// ── Helpers ───────────────────────────────────────────────────────────────────

type DeadlineStatus = "completed" | "overdue" | "due-soon" | "none";

const DEADLINE_STYLES: Record<DeadlineStatus, string> = {
  completed: "bg-green-100 hover:bg-green-200 dark:bg-green-900/40 dark:hover:bg-green-900/60",
  overdue: "bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/60",
  "due-soon": "bg-yellow-100 hover:bg-yellow-200 dark:bg-yellow-900/40 dark:hover:bg-yellow-900/60",
  none: "",
};

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function deadlineStatus(row: Pick<APRow, "dueDate" | "progress" | "status">, today: Date): DeadlineStatus {
  if (row.status === "On Hold") return "none";
  if (row.status === "Completed" || row.progress >= 100) return "completed";

  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(row.dueDate);
  if (!parts) return "none";
  const due = new Date(`${row.dueDate}T00:00:00`);
  if (due.getFullYear() !== Number(parts[1]) || due.getMonth() + 1 !== Number(parts[2]) || due.getDate() !== Number(parts[3])) return "none";
  if (due < today) return "overdue";

  // Clamp to the last day of next month, e.g. 31 January → 28 February.
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, Math.min(today.getDate(), lastDay));
  return due < nextMonth ? "due-soon" : "none";
}

function progressColor(p: number) {
  if (p >= 75) return "bg-green-500";
  if (p >= 50) return "bg-brand-500";
  if (p >= 25) return "bg-amber-400";
  return "bg-red-400";
}

/** Badge styling per priority (light + dark). */
const PRIORITY_BADGE: Record<Priority, string> = {
  High:   "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-900/50",
  Medium: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-900/50",
  Low:    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-900/50",
};

const PRIORITY_DOT: Record<Priority, string> = {
  High:   "bg-red-500",
  Medium: "bg-amber-400",
  Low:    "bg-emerald-500",
};

/** Sort weight — High sorts above Medium above Low (never alphabetically). */
const PRIORITY_RANK: Record<Priority, number> = { Low: 1, Medium: 2, High: 3 };

/** Coerces any stored / imported value to a valid Priority; defaults to Medium
 *  so rows saved before this column existed still render. */
function normalizePriority(v: unknown): Priority {
  const s = String(v ?? "").trim().toLowerCase();
  return PRIORITIES.find((p) => p.toLowerCase() === s) ?? "Medium";
}

/** Infer status for plans created before the Status column existed. */
function normalizeStatus(value: unknown, progress: number): APStatus {
  const s = String(value ?? "").trim().toLowerCase();
  return STATUSES.find((status) => status.toLowerCase() === s)
    ?? (progress >= 100 ? "Completed" : "Ongoing");
}

const STATUS_BADGE: Record<APStatus, string> = {
  Completed: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  Ongoing: "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  "On Hold": "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
  "Yet to Start": "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
};

function nextAPNumForAbbr(allRows: APRow[], abbr: string, batchHighest = 0): number {
  const prefix = `${abbr}-AP-`;
  const nums = allRows
    .filter((r) => r.apId.startsWith(prefix))
    .map((r) => parseInt(r.apId.slice(prefix.length), 10))
    .filter((n) => !isNaN(n));
  return Math.max(nums.length > 0 ? Math.max(...nums) : 0, batchHighest) + 1;
}

function makeResolver<T extends FieldValues>(schema: z.ZodType<T>): Resolver<T> {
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
    return { values: {}, errors: errors as FieldErrors<T> };
  };
}

// ── Zod schemas ───────────────────────────────────────────────────────────────

const rowSchema = z.object({
  okrId:       z.string().min(1, "OKR ID is required"),
  description: z.string().min(1, "Description is required"),
  assignee:    z.string().min(1, "Assignee is required"),
  dueDate:     z.string(),
  priority:    z.enum(PRIORITIES),
  status:      z.enum(STATUSES),
  weightage:   z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
  progress:    z.coerce.number().min(0, "Min 0").max(100, "Max 100"),
}).superRefine((row, ctx) => {
  if (row.status !== "On Hold" && !row.dueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Due date is required" });
  }
});
type RowForm = z.infer<typeof rowSchema>;

// ── LocalStorage ──────────────────────────────────────────────────────────────

function loadRows(): APRow[] {
  try {
    const s = localStorage.getItem("ap_rows");
    if (!s) return [];
    const parsed = JSON.parse(s) as Array<APRow & { remarks?: unknown }>;
    return parsed.map((r) => ({
      ...r,
      priority: normalizePriority((r as { priority?: unknown }).priority),
      status: normalizeStatus(r.status, r.progress),
      remarks: Array.isArray(r.remarks) ? (r.remarks as APRemark[]) : [],
    }));
  } catch { return []; }
}

function saveRows(rows: APRow[]) {
  saveStrategicData("ap_rows", rows);
}

// ── Assignee Combobox ─────────────────────────────────────────────────────────

const AP_AVATAR_PALETTE = [
  "bg-brand-100 text-brand-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-emerald-100 text-emerald-700",
  "bg-sky-100 text-sky-700",
];

function apInitials(name: string | null | undefined): string {
  if (!name) return "?";
  return name.split(" ").map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

type FilterOption = { value: string; label: string; dotClass?: string };

function ActionPlanFilter({ label, allLabel, options, selected, onChange, width }: {
  label: string;
  allLabel: string;
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  width: string;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const visibleOptions = options.filter((option) => option.label.toLowerCase().includes(search));
  const filterLabel = `Filter by ${label}`;
  const summary = selected.length > 1
    ? `${selected.length} selected`
    : options.find((option) => option.value === selected[0])?.label ?? selected[0] ?? allLabel;

  return (
    <Popover onOpenChange={(open) => { if (!open) setQuery(""); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={filterLabel}
          aria-description={summary}
          className={`flex h-7 ${width} items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 dark:border-slate-700 dark:bg-slate-800`}
        >
          <span className="truncate">{summary}</span>
          <ChevronDown size={14} className="shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={filterLabel} className="w-64 max-w-[calc(100vw-2rem)] p-2">
        <Input
          type="search"
          aria-label={`Search ${label}`}
          placeholder="Search options…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-8 text-xs"
        />
        <div className="mt-1 max-h-52 overflow-y-auto">
          {visibleOptions.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent focus-within:bg-accent">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-brand-600"
                checked={selected.includes(option.value)}
                onChange={(event) => onChange(event.target.checked
                  ? [...selected, option.value]
                  : selected.filter((value) => value !== option.value))}
              />
              {option.dotClass && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${option.dotClass}`} />}
              <span className="min-w-0 break-words">{option.label}</span>
            </label>
          ))}
          {visibleOptions.length === 0 && <p role="status" className="px-2 py-2 text-xs text-muted-foreground">No matching options.</p>}
        </div>
        {selected.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 text-xs" onClick={() => onChange([])}>
            Clear selection
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ApAssigneeCombobox({ value, users, deptLabel, onChange, compact }: {
  value: string;
  users: ApiUser[];
  deptLabel?: string | null;
  onChange: (id: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = users.find((u) => u.id === value) ?? null;
  const displayName = selected ? (selected.name ?? selected.email ?? selected.id) : null;
  const colorIdx = value ? value.charCodeAt(0) % AP_AVATAR_PALETTE.length : 0;
  const color = AP_AVATAR_PALETTE[colorIdx];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            title={displayName ?? "Unassigned — click to assign"}
            className="inline-flex items-center gap-1 text-xs hover:opacity-80 transition-opacity cursor-pointer focus:outline-none"
          >
            {displayName ? (
              <span className={`w-6 h-6 rounded-full ${color} text-[10px] font-bold flex items-center justify-center shrink-0 ring-2 ring-white shadow-sm`}>
                {apInitials(displayName)}
              </span>
            ) : (
              <span className="w-6 h-6 rounded-full border-2 border-dashed border-slate-300 flex items-center justify-center text-slate-300">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              </span>
            )}
          </button>
        ) : (
        <button
          type="button"
          className="h-9 w-full flex items-center gap-2 px-3 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 focus:outline-none focus:ring-1 focus:ring-brand-400 transition-colors"
        >
          {displayName ? (
            <>
              <span className={`w-5 h-5 rounded-full ${color} text-[10px] font-bold flex items-center justify-center shrink-0`}>
                {apInitials(displayName)}
              </span>
              <span className="flex-1 text-left text-slate-800 dark:text-slate-200 truncate">{displayName}</span>
            </>
          ) : (
            <span className="flex-1 text-left text-slate-400">— Select —</span>
          )}
          <ChevronDown size={14} className="shrink-0 text-slate-400" />
        </button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search name…" className="h-8 text-xs" autoFocus />
          {deptLabel && (
            <div className="px-3 pt-2 pb-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wide border-b border-slate-100 dark:border-slate-700/50">
              {deptLabel}
            </div>
          )}
          <CommandList className="max-h-[200px]">
            <CommandEmpty className="text-xs py-3 text-center text-slate-400">No match</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__unassigned__"
                onSelect={() => { onChange(""); setOpen(false); }}
                className="text-xs text-slate-400 cursor-pointer"
              >
                — Unassigned
              </CommandItem>
              {users.map((u) => {
                const name = u.name ?? u.email ?? u.id;
                const ci = u.id.charCodeAt(0) % AP_AVATAR_PALETTE.length;
                const c = AP_AVATAR_PALETTE[ci];
                return (
                  <CommandItem
                    key={u.id}
                    value={name}
                    onSelect={() => { onChange(u.id); setOpen(false); }}
                    className="text-xs cursor-pointer gap-2"
                  >
                    <span className={`w-5 h-5 rounded-full ${c} text-[10px] font-bold flex items-center justify-center shrink-0`}>
                      {apInitials(name)}
                    </span>
                    {name}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ── Priority cell (inline editable badge) ─────────────────────────────────────

function ApPriorityCell({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Click to change priority"
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-80 focus:outline-none ${PRIORITY_BADGE[value]}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${PRIORITY_DOT[value]}`} />
          {value}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-32 p-1" align="center">
        {PRIORITIES.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => { onChange(p); setOpen(false); }}
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-700 ${
              p === value ? "font-semibold text-slate-900 dark:text-slate-100" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${PRIORITY_DOT[p]}`} />
            {p}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function ActionPlan() {
  const [today, setToday] = useState(startOfToday);
  useEffect(() => {
    const refreshDay = () => {
      const next = startOfToday();
      setToday((current) => current.getTime() === next.getTime() ? current : next);
    };
    const timer = window.setInterval(refreshDay, 60_000);
    window.addEventListener("focus", refreshDay);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshDay); };
  }, []);

  const { widths: colWidths, startResize: startColResize } = useResizableTable(AP_COL_WIDTHS);

  const [rows, setRows]                 = useState<APRow[]>(loadRows);
  const isFirstApSave = useRef(true);
  const prevRowsRef = useRef<APRow[]>(rows);
  const [sortField, setSortField]       = useState<SortField | null>(null);
  const [sortDir, setSortDir]           = useState<SortDir>("asc");
  const [searchQuery, setSearchQuery]   = useState("");
  const [filterApId, setFilterApId]     = useState<string[]>([]);
  const [filterOkrId, setFilterOkrId]   = useState<string[]>([]);
  const [filterAssignee, setFilterAssignee] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<string[]>([]);
  const [filterPriority, setFilterPriority] = useState<string[]>([]);
  const [filterDept, setFilterDept]     = useState<string[]>([]);
  const [pageSize, setPageSize]         = useState(25);
  const [currentPage, setCurrentPage]   = useState(1);

  const [addOpen, setAddOpen]           = useState(false);
  const [editRow, setEditRow]           = useState<APRow | null>(null);
  const [deleteId, setDeleteId]         = useState<string | null>(null);

  const [batchMode, setBatchMode]               = useState(false);
  const [selectedIds, setSelectedIds]           = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen]   = useState(false);
  const [progressDraft, setProgressDraft]       = useState<Record<string, string>>({});
  const [progressPending, setProgressPending]   = useState<{ rowId: string; oldVal: number; newVal: number } | null>(null);
  const [historyRow, setHistoryRow]             = useState<APRow | null>(null);
  const [historyEntries, setHistoryEntries]     = useState<ApProgressHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading]     = useState(false);

  const [users, setUsers]           = useState<ApiUser[]>([]);
  const [okrIds, setOkrIds]         = useState<string[]>([]);
  const [okrRowsFull, setOkrRowsFull] = useState<{ okrId: string; linkedDso: string }[]>([]);
  const [dsoRows, setDsoRows]       = useState<{ dsoId: string; department: string }[]>([]);
  const [departments, setDepartments] = useState<{ id: string; name: string; dctAbbreviation: string | null; parentId: string | null }[]>([]);
  const [userPermissions, setUserPermissions] = useState<Record<string, { parentDeptId: string | null; role: string | null }>>({});
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);

  // ── Bulk upload state ───────────────────────────────────────────────────────
  const [bulkUploadOpen, setBulkUploadOpen]   = useState(false);
  const [bulkFile, setBulkFile]               = useState<File | null>(null);
  const [bulkUploading, setBulkUploading]     = useState(false);
  const [bulkProgress, setBulkProgress]       = useState(0);
  type BulkRowResult  = { rowNum: number; okrId: string; description: string; status: "complete" | "failed"; error?: string };
  type ParsedAPRow    = APRow & { _parsed: true };
  const [bulkResult, setBulkResult]           = useState<{ rows: BulkRowResult[]; totalSuccess: number; totalFailed: number } | null>(null);
  const [bulkPendingRows, setBulkPendingRows] = useState<ParsedAPRow[]>([]);
  const [bulkConfirmed, setBulkConfirmed]     = useState(false);
  const [bulkRefOpen, setBulkRefOpen]         = useState(false);
  const fileInputRef        = useRef<HTMLInputElement>(null);
  const enterPressedRef     = useRef(false);

  // ── Expand state ─────────────────────────────────────────────────────────
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  function toggleExpand(id: string) {
    setExpandedIds((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  }

  // ── Remark state ─────────────────────────────────────────────────────────
  const [remarkRowId, setRemarkRowId] = useState<string | null>(null);
  const [remarkText, setRemarkText]   = useState("");

  // ── Weightage Adjustment state ────────────────────────────────────────────
  const [wtAdjOpen, setWtAdjOpen]     = useState(false);
  const [wtAdjOkrId, setWtAdjOkrId]   = useState<string>("__none__");
  const [wtAdjEdits, setWtAdjEdits]   = useState<Record<string, string>>({});
  const [wtAdjErrors, setWtAdjErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isFirstApSave.current) {
      isFirstApSave.current = false;
      prevRowsRef.current = rows;
      return;
    }
    saveRows(rows);
    window.dispatchEvent(new CustomEvent("lenog:ap_rows_updated"));

    // Audit trail: log every Progress (%) change, regardless of which UI path
    // caused it (inline edit, edit dialog, bulk import, etc.) by diffing
    // against the previous committed rows snapshot.
    const prevById = new Map(prevRowsRef.current.map((r) => [r.id, r]));
    const changes = rows
      .filter((r) => {
        const prev = prevById.get(r.id);
        return prev !== undefined && prev.progress !== r.progress;
      })
      .map((r) => ({ rowId: r.id, apId: r.apId, oldProgress: prevById.get(r.id)!.progress, newProgress: r.progress }));
    if (changes.length > 0) logApProgressChanges(changes);

    prevRowsRef.current = rows;
  }, [rows]);

  useEffect(() => {
    if (!historyRow) { setHistoryEntries([]); return; }
    let cancelled = false;
    setHistoryLoading(true);
    fetchApProgressHistory(historyRow.id).then((entries) => {
      if (!cancelled) { setHistoryEntries(entries); setHistoryLoading(false); }
    });
    return () => { cancelled = true; };
  }, [historyRow]);

  const loadSelects = useCallback(() => {
    fetch("/api/users", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => setUsers(Array.isArray(data) ? data : (data.users ?? [])))
      .catch(() => {});
    fetch("/api/users/permissions", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        const raw = data.permissions ?? {};
        const mapped: Record<string, { parentDeptId: string | null; role: string | null }> = {};
        for (const uid of Object.keys(raw)) mapped[uid] = { parentDeptId: raw[uid].parentDeptId ?? null, role: raw[uid].role ?? null };
        setUserPermissions(mapped);
      })
      .catch(() => {});
    fetch("/api/auth/user", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => { if (data?.user?.role) setCurrentUserRole(data.user.role); })
      .catch(() => {});
    fetch("/api/departments", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => setDepartments(
        (data.departments ?? []).map((d: { id: string; name: string; dctAbbreviation?: string | null; parentId?: string | null }) => ({
          id: d.id, name: d.name, dctAbbreviation: d.dctAbbreviation ?? null, parentId: d.parentId ?? null,
        }))
      ))
      .catch(() => {});
    try {
      const saved = localStorage.getItem("okr_rows");
      const parsed = saved ? (JSON.parse(saved) as { okrId: string; linkedDso: string }[]) : [];
      setOkrIds([...new Set(parsed.map((r) => r.okrId).filter(Boolean))].sort());
      setOkrRowsFull(parsed.filter((r) => r.okrId));
    } catch { setOkrIds([]); setOkrRowsFull([]); }
    try {
      const saved = localStorage.getItem("dso_rows");
      const parsed = saved ? (JSON.parse(saved) as { dsoId: string; department: string }[]) : [];
      setDsoRows(parsed);
    } catch { setDsoRows([]); }
  }, []);

  // Load on mount for inline table assignee combobox
  useEffect(() => { loadSelects(); }, [loadSelects]);

  useEffect(() => {
    if (addOpen || editRow || bulkUploadOpen || bulkRefOpen || wtAdjOpen) loadSelects();
  }, [addOpen, editRow, bulkUploadOpen, bulkRefOpen, wtAdjOpen, loadSelects]);

  // Returns the dept abbreviation for an OKR: extracted directly from the OKR ID prefix (e.g. "FIN-OKR-001" → "FIN")
  function getApAbbr(okrId: string): string {
    const abbr = okrId.split("-OKR-")[0]?.trim().toUpperCase();
    return abbr && abbr !== okrId.toUpperCase() ? abbr : "AP";
  }

  // ── Sorting / filtering ─────────────────────────────────────────────────────

  function handleSort(field: SortField | null) {
    if (!field) return;
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir("asc"); }
  }

  const sorted = [...rows].sort((a, b) => {
    if (!sortField) return 0;
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortField === "priority") {
      return dir * (PRIORITY_RANK[normalizePriority(a.priority)] - PRIORITY_RANK[normalizePriority(b.priority)]);
    }
    if (sortField === "assignee") {
      const an = userName(a.assignee).toLowerCase();
      const bn = userName(b.assignee).toLowerCase();
      return dir * an.localeCompare(bn);
    }
    // Sort held plans by the blank cells displayed in the table.
    const av = (sortField === "dueDate" || sortField === "progress") && a.status === "On Hold" ? "" : a[sortField];
    const bv = (sortField === "dueDate" || sortField === "progress") && b.status === "On Hold" ? "" : b[sortField];
    if (typeof av === "number" && typeof bv === "number") return dir * (av - bv);
    return dir * String(av).localeCompare(String(bv));
  });

  const q = searchQuery.toLowerCase();
  const filtered = sorted.filter((r) => {
    if (filterApId.length > 0 && !filterApId.includes(r.apId)) return false;
    if (filterOkrId.length > 0 && !filterOkrId.includes(r.okrId)) return false;
    if (filterAssignee.length > 0 && !filterAssignee.includes(r.assignee)) return false;
    if (filterStatus.length > 0 && !filterStatus.includes(r.status)) return false;
    if (filterPriority.length > 0 && !filterPriority.includes(normalizePriority(r.priority))) return false;
    if (filterDept.length > 0) {
      const abbr = getApAbbr(r.okrId);
      const dept = departments.find((d) => d.dctAbbreviation?.toUpperCase() === abbr.toUpperCase() && !d.parentId);
      if (!dept || !filterDept.includes(dept.name)) return false;
    }
    if (q) {
      const u = users.find((u) => u.id === r.assignee);
      const hay = [r.apId, r.okrId, r.description, u?.name ?? "", u?.email ?? r.assignee, r.status, r.status === "On Hold" ? "" : r.dueDate].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const uniqueApIds     = [...new Set(rows.map((r) => r.apId).filter(Boolean))].sort();
  const uniqueOkrIds    = [...new Set(rows.map((r) => r.okrId).filter(Boolean))].sort();
  const uniqueAssignees = [...new Set(rows.map((r) => r.assignee).filter(Boolean))];

  // Unique full department names present in current rows (sorted alphabetically)
  const uniqueDeptNames = [...new Set(
    rows
      .map((r) => {
        const abbr = getApAbbr(r.okrId);
        const dept = departments.find((d) => d.dctAbbreviation?.toUpperCase() === abbr.toUpperCase() && !d.parentId);
        return dept?.name ?? null;
      })
      .filter((n): n is string => n !== null)
  )].sort();

  const hasActiveFilter = filterApId.length > 0 || filterOkrId.length > 0 || filterAssignee.length > 0 || filterStatus.length > 0 || filterPriority.length > 0 || filterDept.length > 0;

  function clearFilters() {
    setFilterApId([]);
    setFilterOkrId([]);
    setFilterAssignee([]);
    setFilterStatus([]);
    setFilterPriority([]);
    setFilterDept([]);
    setCurrentPage(1);
  }

  // Reset to page 1 whenever filters / search / sort change
  useEffect(() => { setCurrentPage(1); }, [searchQuery, filterApId, filterOkrId, filterAssignee, filterStatus, filterPriority, filterDept, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(currentPage, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  function userName(id: string) {
    const u = users.find((u) => u.id === id);
    return u?.name ?? u?.email ?? id;
  }

  function usersForOkr(okrId: string): { list: ApiUser[]; deptLabel: string | null } {
    const isSuperAdmin = currentUserRole === "super_admin";
    const superAdminUsers = isSuperAdmin
      ? users.filter((u) => userPermissions[u.id]?.role === "super_admin")
      : [];

    if (!okrId) {
      const base = users;
      if (isSuperAdmin) return { list: base, deptLabel: null };
      return { list: base, deptLabel: null };
    }
    const okrRow = okrRowsFull.find((r) => r.okrId === okrId);
    if (!okrRow?.linkedDso) {
      return { list: isSuperAdmin ? users : users, deptLabel: null };
    }
    const dsoId = okrRow.linkedDso.split(" — ")[0].trim();
    const dsoRow = dsoRows.find((d) => d.dsoId === dsoId);
    if (!dsoRow?.department) {
      return { list: isSuperAdmin ? users : users, deptLabel: null };
    }
    const dept = departments.find((d) => d.name.toLowerCase() === dsoRow.department.toLowerCase() && !d.parentId);
    if (!dept) {
      return { list: isSuperAdmin ? users : users, deptLabel: null };
    }
    const deptUsers = users.filter((u) => userPermissions[u.id]?.parentDeptId === dept.id);
    const baseList = deptUsers.length > 0 ? deptUsers : users;
    if (isSuperAdmin) {
      // Merge dept users + super_admin users (deduplicated)
      const seen = new Set(baseList.map((u) => u.id));
      const extra = superAdminUsers.filter((u) => !seen.has(u.id));
      return { list: [...baseList, ...extra], deptLabel: dept.name };
    }
    return { list: baseList, deptLabel: dept.name };
  }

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

  function downloadAPTemplate() {
    const headers = ["okrId", "description", "assignee", "dueDate", "priority", "weightage", "status", "progress"];
    const note    = ["# okrId must match an existing OKR ID; assignee optional (email); dueDate optional (YYYY-MM-DD); priority optional (High/Medium/Low, defaults Medium); weightage 0–100; status optional (Completed/Ongoing/On Hold/Yet to Start); On Hold leaves due date and progress blank", "", "", "", "", "", "", ""];
    const sample  = ["OPS-OKR-001", "Conduct monthly review meeting", "manager@example.com", "2026-09-30", "Medium", "30", "Ongoing", "0"];
    const csv = [headers, note, sample].map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "action_plan_bulk_upload_template.csv"; a.click();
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
    const headers = parseCSVLine(headerLine).map((h) => h.toLowerCase().trim());
    const col = (cells: string[], name: string) => (cells[headers.indexOf(name)] ?? "").trim();

    // Snapshot allowed OKR IDs
    const allowedOkrIds = new Set(
      (() => {
        try { return (JSON.parse(localStorage.getItem("okr_rows") ?? "[]") as { okrId: string }[]).map((r) => r.okrId); }
        catch { return []; }
      })()
    );

    // Snapshot users (email → id map)
    const emailToId: Record<string, string> = {};
    const nameToId: Record<string, string> = {};
    for (const u of users) {
      if (u.email) emailToId[u.email.toLowerCase()] = u.id;
      if (u.name)  nameToId[u.name.toLowerCase()]   = u.id;
    }

    type ParsedRow = { rowNum: number; okrId: string; description: string; assigneeId: string; dueDate: string; priority: Priority; weightage: number; status: APStatus; progress: number };
    const validRows: ParsedRow[] = [];
    const rowResults: BulkRowResult[] = [];
    const total = dataLines.length;

    for (let i = 0; i < total; i++) {
      const raw = dataLines[i];
      if (!raw.trim()) continue;
      const cells = parseCSVLine(raw);
      if (cells[0]?.startsWith("#")) continue;
      if (cells.every((c) => !c.trim())) continue;

      const rowNum       = i + 2;
      const okrId        = col(cells, "okrid");
      const description  = col(cells, "description");
      const assigneeRaw  = col(cells, "assignee");
      const dueDate      = col(cells, "duedate");
      const priorityRaw  = col(cells, "priority");
      const weightageRaw = col(cells, "weightage");
      const statusRaw    = col(cells, "status");
      const progressRaw  = col(cells, "progress");
      const weightage    = parseFloat(weightageRaw);
      const progress     = progressRaw ? parseFloat(progressRaw) : 0;

      const status = normalizeStatus(statusRaw, progress);
      const rowErrors: string[] = [];
      if (statusRaw && !STATUSES.some((s) => s.toLowerCase() === statusRaw.toLowerCase()))
        rowErrors.push(`status "${statusRaw}" is invalid — must be Completed, Ongoing, On Hold or Yet to Start`);

      if (!okrId)                          rowErrors.push("okrId is required");
      else if (!allowedOkrIds.has(okrId))  rowErrors.push(`OKR ID "${okrId}" does not match any existing OKR`);

      if (!description) rowErrors.push("description is required");

      const assigneeId = assigneeRaw
        ? (emailToId[assigneeRaw.toLowerCase()] ?? nameToId[assigneeRaw.toLowerCase()] ?? "")
        : "";
      if (assigneeRaw && !assigneeId) rowErrors.push(`Assignee "${assigneeRaw}" does not match any user in the system`);

      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))  rowErrors.push(`dueDate "${dueDate}" must be in YYYY-MM-DD format`);

      const priority = normalizePriority(priorityRaw);
      if (priorityRaw && !PRIORITIES.some((p) => p.toLowerCase() === priorityRaw.toLowerCase()))
        rowErrors.push(`priority "${priorityRaw}" is invalid — must be High, Medium or Low`);

      if (!weightageRaw)                                    rowErrors.push("weightage is required");
      else if (isNaN(weightage) || weightage < 0 || weightage > 100)
        rowErrors.push(`weightage "${weightageRaw}" is invalid — must be 0–100`);

      if (progressRaw && (isNaN(progress) || progress < 0 || progress > 100))
        rowErrors.push(`progress "${progressRaw}" is invalid — must be 0–100`);

      if (rowErrors.length > 0) {
        rowResults.push({ rowNum, okrId, description, status: "failed", error: rowErrors.join("; ") });
      } else {
        validRows.push({ rowNum, okrId, description, assigneeId, dueDate, priority, weightage, status, progress });
        rowResults.push({ rowNum, okrId, description, status: "complete" });
      }

      setBulkProgress(Math.round(((i + 1) / total) * 100));
      await new Promise((res) => setTimeout(res, 40));
    }

    // Build pending rows with sequential AP IDs (per dept abbreviation)
    const batchHighestByAbbr: Record<string, number> = {};
    const newAPRows: ParsedAPRow[] = validRows.map((r) => {
      const abbr    = getApAbbr(r.okrId);
      const highest = batchHighestByAbbr[abbr] ?? 0;
      const nextNum = nextAPNumForAbbr(rows, abbr, highest);
      batchHighestByAbbr[abbr] = nextNum;
      return {
        id:          crypto.randomUUID(),
        apId:        `${abbr}-AP-${String(nextNum).padStart(3, "0")}`,
        okrId:       r.okrId,
        description: r.description,
        assignee:    r.assigneeId,
        dueDate:     r.dueDate,
        priority:    r.priority,
        weightage:   r.weightage,
        status:      r.status,
        progress:    r.progress,
        remarks:     [],
        _parsed:     true as const,
      };
    });
    setBulkPendingRows(newAPRows);

    setBulkResult({
      rows:         rowResults,
      totalSuccess: validRows.length,
      totalFailed:  rowResults.filter((r) => r.status === "failed").length,
    });
    setBulkUploading(false);
  }

  function confirmBulkImport() {
    if (bulkPendingRows.length === 0) return;
    setRows((prev) => {
      const next = [...prev, ...bulkPendingRows];
      saveStrategicData("ap_rows", next);
      window.dispatchEvent(new CustomEvent("lenog:ap_rows_updated"));
      return next;
    });
    setBulkConfirmed(true);
  }

  // ── Remark ────────────────────────────────────────────────────────────────────

  function submitRemark() {
    if (!remarkRowId || !remarkText.trim()) return;
    const entry: APRemark = { text: remarkText.trim(), createdAt: new Date().toISOString() };
    setRows((prev) => prev.map((r) => r.id === remarkRowId ? { ...r, remarks: [...r.remarks, entry] } : r));
    setRemarkText("");
  }

  // ── Add form ─────────────────────────────────────────────────────────────────

  const {
    register: addReg, handleSubmit: addSubmit, reset: addReset,
    setValue: addSet, watch: addWatch,
    formState: { errors: addErr },
  } = useForm<RowForm>({ resolver: makeResolver(rowSchema), defaultValues: { priority: "Medium", weightage: 0, status: "Ongoing", progress: 0 } });

  function openAdd() {
    addReset({ okrId: "", description: "", assignee: "", dueDate: "", priority: "Medium", weightage: 0, status: "Ongoing", progress: 0 });
    loadSelects();
    setAddOpen(true);
  }

  function onAddSubmit(data: RowForm) {
    const abbr    = getApAbbr(data.okrId);
    const nextNum = nextAPNumForAbbr(rows, abbr);
    setRows((prev) => [
      ...prev,
      {
        id:          crypto.randomUUID(),
        apId:        `${abbr}-AP-${String(nextNum).padStart(3, "0")}`,
        okrId:       data.okrId,
        description: data.description,
        assignee:    data.assignee,
        dueDate:     data.dueDate,
        priority:    data.priority,
        weightage:   data.weightage,
        status:      data.status,
        progress:    data.progress,
        remarks:     [],
      },
    ]);
    setAddOpen(false);
  }

  // ── Edit form ─────────────────────────────────────────────────────────────────

  const {
    register: editReg, handleSubmit: editSubmit, reset: editReset,
    setValue: editSet, watch: editWatch,
    formState: { errors: editErr },
  } = useForm<RowForm>({ resolver: makeResolver(rowSchema) });

  function openEdit(row: APRow) {
    editReset({ okrId: row.okrId, description: row.description, assignee: row.assignee, dueDate: row.dueDate, priority: normalizePriority(row.priority), weightage: row.weightage, status: row.status, progress: row.progress });
    loadSelects();
    setEditRow(row);
  }

  function onEditSubmit(data: RowForm) {
    if (!editRow) return;
    setRows((prev) => prev.map((r) => r.id === editRow.id ? { ...r, ...data } : r));
    setEditRow(null);
  }

  // ── Export ───────────────────────────────────────────────────────────────────

  function exportToExcel() {
    const data = filtered.map((r) => ({
      "AP ID":                    r.apId,
      "OKR ID":                   r.okrId,
      "Action Plan Description":  r.description,
      "Assignee":                 userName(r.assignee),
      "Due Date":                 r.status === "On Hold" ? "" : r.dueDate,
      "Priority":                 normalizePriority(r.priority),
      "Weightage (%)":            r.weightage,
      "Status":                   r.status,
      "Progress (%)":             r.status === "On Hold" ? "" : r.progress,
      "Remarks":                  (r.remarks ?? []).map((rk) => rk.text).join(" | "),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Action Plan");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `action-plan-${today}.xlsx`);
  }

  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">

      {/* ── Header & toolbar ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Action Plan</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Manage and track action plans linked to OKRs</p>
        </div>
        <div className="flex items-center gap-2">

          {/* ── Export ── */}
          <Button
            variant="outline"
            size="sm"
            className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm"
            onClick={exportToExcel}
            disabled={filtered.length === 0}
          >
            <Download size={15} />
            Export
          </Button>

          {/* ── Bulk Upload ── */}
          <Dialog
            open={bulkUploadOpen}
            onOpenChange={(o) => {
              setBulkUploadOpen(o);
              if (!o) {
                setBulkFile(null); setBulkResult(null); setBulkPendingRows([]);
                setBulkConfirmed(false); setBulkProgress(0);
              }
            }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm">
                <Upload size={15} />
                Bulk Upload
              </Button>
            </DialogTrigger>
            <DialogContent
              className={`border-slate-200 dark:border-slate-700 transition-all duration-200 ${bulkRefOpen ? "sm:max-w-[900px]" : "sm:max-w-[700px]"}`}
              aria-describedby={undefined}
            >
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Bulk Upload Action Plans</DialogTitle>
              </DialogHeader>
              <div className="space-y-5 py-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Upload a CSV file to create multiple action plan entries at once. Download the template to see the required format.
                </p>

                {/* Template & Reference buttons */}
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" className="gap-2 text-brand-600 border-brand-200 hover:bg-brand-50" onClick={downloadAPTemplate}>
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

                {/* Column reference */}
                {bulkRefOpen && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Column Reference</p>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-700/50 max-h-[340px] overflow-y-auto">
                      {(() => {
                        const currentOkrIds = (() => {
                          try { return (JSON.parse(localStorage.getItem("okr_rows") ?? "[]") as { okrId: string }[]).map((r) => r.okrId); }
                          catch { return [] as string[]; }
                        })();
                        const userEmails = users.map((u) => u.email ?? u.id).filter(Boolean);

                        const refRows: { col: string; required: boolean; desc: string; allowed: string[] | "freetext" | "date" | "number" }[] = [
                          { col: "okrId",       required: true,  desc: "Must exactly match an existing OKR ID from the system.", allowed: currentOkrIds },
                          { col: "description", required: true,  desc: "The action plan description.", allowed: "freetext" },
                          { col: "assignee",    required: false, desc: "The email of the user responsible for this action plan. Leave blank to leave unassigned.", allowed: userEmails as string[] },
                          { col: "dueDate",     required: false, desc: "Target completion date in YYYY-MM-DD format (YYYY-MM-DD). Leave blank if no due date.", allowed: "date" },
                          { col: "priority",    required: false, desc: "Action plan priority. Defaults to Medium if omitted.", allowed: [...PRIORITIES] },
                          { col: "weightage",   required: true,  desc: "Percentage weighting. Must be a number between 0 and 100.", allowed: "number" },
                          { col: "status",      required: false, desc: "Completed, Ongoing, On Hold or Yet to Start. If omitted, inferred from progress. On Hold leaves due date and progress blank.", allowed: [...STATUSES] },
                          { col: "progress",    required: false, desc: "Current completion percentage. Defaults to 0 if omitted.", allowed: "number" },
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
                              ) : allowed === "date" ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[11px] font-medium italic">YYYY-MM-DD</span>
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
                    : <>
                        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">Click or drag &amp; drop your CSV file here</p>
                        <p className="text-xs text-slate-400">Accepts .csv files only</p>
                      </>}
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
                      <span>Validating action plan entries…</span>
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

                {/* Results preview table */}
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
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">AP ID</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">OKR ID</th>
                            <th className="px-3 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">Description</th>
                            <th className="px-3 py-2 text-center font-semibold text-slate-500 dark:text-slate-400 w-20">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bulkResult.rows.map((r, idx) => {
                            const completesBefore = bulkResult.rows.slice(0, idx).filter((x) => x.status === "complete").length;
                            const apId = r.status === "complete" ? (bulkPendingRows[completesBefore]?.apId ?? "—") : null;
                            return (
                              <tr key={`${r.rowNum}-${r.okrId}-${idx}`} className={r.status === "failed" ? "bg-red-50" : "bg-white dark:bg-slate-800"}>
                                <td className="px-3 py-2 text-slate-400 font-mono">{r.rowNum}</td>
                                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                                  {apId
                                    ? <span className="text-brand-700 font-semibold">{apId}</span>
                                    : <span className="italic text-slate-300">—</span>}
                                </td>
                                <td className="px-3 py-2 text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap">
                                  {r.okrId || <span className="italic text-slate-300">—</span>}
                                </td>
                                <td className="px-3 py-2 text-slate-500 dark:text-slate-400 max-w-[200px]">
                                  <span className="line-clamp-1">{r.description || <span className="italic text-slate-300">—</span>}</span>
                                  {r.error && <span className="block text-red-500 mt-0.5">{r.error}</span>}
                                </td>
                                <td className="px-3 py-2 text-center">
                                  {r.status === "complete"
                                    ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-700 font-semibold text-[10px]">&#10003; Complete</span>
                                    : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 dark:border-red-900/50 text-red-600 font-semibold text-[10px]">&#10007; Failed</span>}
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
                          setBulkFile(null); setBulkResult(null); setBulkPendingRows([]); setBulkProgress(0);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                      >
                        <X size={14} /> Clear
                      </Button>
                    )}

                    {bulkResult ? (
                      <>
                        <Button
                          variant="outline"
                          className="gap-2 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          onClick={() => {
                            setBulkFile(null); setBulkResult(null); setBulkPendingRows([]); setBulkProgress(0);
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

          {/* ── Weightage Adjustment ── */}
          <Button
            size="sm"
            variant="outline"
            className="border-slate-300 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2 shadow-sm"
            onClick={() => { setWtAdjOkrId("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(true); }}
          >
            <SlidersHorizontal size={14} />
            Weightage Adjustment
          </Button>

          {/* ── Batch select ── */}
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
            <Button size="sm" variant="destructive" className="gap-1.5" onClick={() => setBatchDeleteOpen(true)}>
              <Trash2 size={14} />
              Delete ({selectedIds.size})
            </Button>
          )}

          {/* ── Add ── */}
          <Button size="sm" className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5" onClick={openAdd}>
            <Plus size={15} />
            Add Action Plan
          </Button>
        </div>
      </div>

      {/* ── Add dialog ── */}
      <Dialog open={addOpen} onOpenChange={(o) => { if (!o) setAddOpen(false); }}>
        <DialogContent className="sm:max-w-[560px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-2 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Add Action Plan</DialogTitle>
          </DialogHeader>
          <form onSubmit={addSubmit(onAddSubmit)} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">OKR ID <span className="text-red-500">*</span></Label>
              {okrIds.length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">No OKR records found. Please add OKR entries first.</p>
              ) : (
                <Select value={addWatch("okrId") || "__none__"} onValueChange={(v) => addSet("okrId", v === "__none__" ? "" : v, { shouldValidate: true })}>
                  <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue placeholder="Select an OKR…" /></SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto">
                    <SelectItem value="__none__">— Select —</SelectItem>
                    {okrIds.map((id) => <SelectItem key={id} value={id}>{id}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              {addErr.okrId && <p className="text-xs text-red-500">{addErr.okrId.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Action Plan Description <span className="text-red-500">*</span></Label>
              <Textarea {...addReg("description")} placeholder="Describe the action plan…" rows={3} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {addErr.description && <p className="text-xs text-red-500">{addErr.description.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Assignee <span className="text-red-500">*</span></Label>
                <ApAssigneeCombobox
                  value={addWatch("assignee") || ""}
                  users={usersForOkr(addWatch("okrId") || "").list}
                  deptLabel={usersForOkr(addWatch("okrId") || "").deptLabel}
                  onChange={(id) => addSet("assignee", id, { shouldValidate: true })}
                />
                {addErr.assignee && <p className="text-xs text-red-500">{addErr.assignee.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Due Date {addWatch("status") !== "On Hold" && <span className="text-red-500">*</span>}</Label>
                {addWatch("status") === "On Hold" ? (
                  <Input aria-label="Due Date" type="date" value="" disabled className="h-9 text-sm border-slate-200 dark:border-slate-700" />
                ) : (
                  <Input {...addReg("dueDate")} aria-label="Due Date" type="date" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                )}
                {addWatch("status") !== "On Hold" && addErr.dueDate && <p className="text-xs text-red-500">{addErr.dueDate.message}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Status</Label>
              <Select value={addWatch("status")} onValueChange={(v) => addSet("status", v as APStatus, { shouldValidate: true })}>
                <SelectTrigger aria-label="Status" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Weightage (%) <span className="text-red-500">*</span></Label>
                <Input {...addReg("weightage")} type="number" min={0} max={100} placeholder="0–100" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                {addErr.weightage && <p className="text-xs text-red-500">{addErr.weightage.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Progress (%)</Label>
                {addWatch("status") === "On Hold" ? (
                  <Input aria-label="Progress (%)" type="number" value="" disabled className="h-9 text-sm border-slate-200 dark:border-slate-700" />
                ) : (
                  <Input {...addReg("progress")} aria-label="Progress (%)" type="number" min={0} max={100} placeholder="0–100" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                )}
                {addWatch("status") !== "On Hold" && addErr.progress && <p className="text-xs text-red-500">{addErr.progress.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Priority <span className="text-red-500">*</span></Label>
                <Select value={addWatch("priority") || "Medium"} onValueChange={(v) => addSet("priority", v as Priority, { shouldValidate: true })}>
                  <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <span className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${PRIORITY_DOT[p]}`} />
                          {p}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {addErr.priority && <p className="text-xs text-red-500">{addErr.priority.message}</p>}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">Add Action Plan</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Edit dialog ── */}
      <Dialog open={!!editRow} onOpenChange={(o) => { if (!o) setEditRow(null); }}>
        <DialogContent className="sm:max-w-[560px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-2 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Edit Action Plan — <span className="font-mono text-brand-600">{editRow?.apId}</span>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={editSubmit(onEditSubmit)} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">OKR ID <span className="text-red-500">*</span></Label>
              <Select value={editWatch("okrId") || "__none__"} onValueChange={(v) => editSet("okrId", v === "__none__" ? "" : v, { shouldValidate: true })}>
                <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue placeholder="Select an OKR…" /></SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto">
                  <SelectItem value="__none__">— Select —</SelectItem>
                  {okrIds.map((id) => <SelectItem key={id} value={id}>{id}</SelectItem>)}
                </SelectContent>
              </Select>
              {editErr.okrId && <p className="text-xs text-red-500">{editErr.okrId.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Action Plan Description <span className="text-red-500">*</span></Label>
              <Textarea {...editReg("description")} rows={3} className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none" />
              {editErr.description && <p className="text-xs text-red-500">{editErr.description.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Assignee <span className="text-red-500">*</span></Label>
                <ApAssigneeCombobox
                  value={editWatch("assignee") || ""}
                  users={usersForOkr(editWatch("okrId") || "").list}
                  deptLabel={usersForOkr(editWatch("okrId") || "").deptLabel}
                  onChange={(id) => editSet("assignee", id, { shouldValidate: true })}
                />
                {editErr.assignee && <p className="text-xs text-red-500">{editErr.assignee.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Due Date {editWatch("status") !== "On Hold" && <span className="text-red-500">*</span>}</Label>
                {editWatch("status") === "On Hold" ? (
                  <Input aria-label="Due Date" type="date" value="" disabled className="h-9 text-sm border-slate-200 dark:border-slate-700" />
                ) : (
                  <Input {...editReg("dueDate")} aria-label="Due Date" type="date" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                )}
                {editWatch("status") !== "On Hold" && editErr.dueDate && <p className="text-xs text-red-500">{editErr.dueDate.message}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Status</Label>
              <Select value={editWatch("status")} onValueChange={(v) => editSet("status", v as APStatus, { shouldValidate: true })}>
                <SelectTrigger aria-label="Status" className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Weightage (%) <span className="text-red-500">*</span></Label>
                <Input {...editReg("weightage")} type="number" min={0} max={100} className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                {editErr.weightage && <p className="text-xs text-red-500">{editErr.weightage.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Progress (%)</Label>
                {editWatch("status") === "On Hold" ? (
                  <Input aria-label="Progress (%)" type="number" value="" disabled className="h-9 text-sm border-slate-200 dark:border-slate-700" />
                ) : (
                  <Input {...editReg("progress")} aria-label="Progress (%)" type="number" min={0} max={100} className="h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400" />
                )}
                {editWatch("status") !== "On Hold" && editErr.progress && <p className="text-xs text-red-500">{editErr.progress.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Priority <span className="text-red-500">*</span></Label>
                <Select value={editWatch("priority") || "Medium"} onValueChange={(v) => editSet("priority", v as Priority, { shouldValidate: true })}>
                  <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <span className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${PRIORITY_DOT[p]}`} />
                          {p}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {editErr.priority && <p className="text-xs text-red-500">{editErr.priority.message}</p>}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setEditRow(null)}>Cancel</Button>
              <Button type="submit" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white">Save Changes</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete single ── */}
      <Dialog open={!!deleteId} onOpenChange={(o) => { if (!o) setDeleteId(null); }}>
        <DialogContent className="sm:max-w-[400px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete Action Plan</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <p className="text-sm text-slate-600 dark:text-slate-400">You are about to permanently delete this action plan. This action cannot be undone.</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setDeleteId(null)}>Cancel</Button>
              <Button type="button" size="sm" className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => { setRows((prev) => prev.filter((r) => r.id !== deleteId)); setDeleteId(null); }}>
                Delete
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Progress decrease confirmation ── */}
      <AlertDialog open={!!progressPending} onOpenChange={(o) => { if (!o) setProgressPending(null); }}>
        <AlertDialogContent className="sm:max-w-[400px] border-slate-200 dark:border-slate-700">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Confirm Progress Update</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-slate-600 dark:text-slate-400">
              You are about to change the progress from{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">{progressPending?.oldVal}%</span> to{" "}
              <span className={`font-semibold ${(progressPending?.newVal ?? 0) < (progressPending?.oldVal ?? 0) ? "text-red-600" : "text-brand-600"}`}>
                {progressPending?.newVal}%
              </span>.
              Are you sure you want to update it?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => setProgressPending(null)}
              className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-sm">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (progressPending) {
                  setRows((prev) => prev.map((r) =>
                    r.id === progressPending.rowId && r.status !== "On Hold" ? { ...r, progress: progressPending.newVal } : r
                  ));
                  setProgressPending(null);
                }
              }}
              className={`text-white text-sm ${(progressPending?.newVal ?? 0) < (progressPending?.oldVal ?? 0) ? "bg-red-600 hover:bg-red-700" : "bg-brand-600 hover:bg-brand-700"}`}>
              Yes, update it
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Progress history ── */}
      <Dialog open={!!historyRow} onOpenChange={(o) => { if (!o) setHistoryRow(null); }}>
        <DialogContent className="sm:max-w-[420px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <History size={15} className="text-brand-600" />
              Progress History — {historyRow?.apId}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[360px] overflow-y-auto -mx-1 px-1">
            {historyLoading ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">Loading…</p>
            ) : historyEntries.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">No progress changes recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {historyEntries.map((e) => (
                  <li key={e.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 text-sm">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{e.oldProgress}%</span>
                      <span className="text-slate-400">→</span>
                      <span className={`font-semibold ${e.newProgress < e.oldProgress ? "text-red-600" : "text-brand-600"}`}>{e.newProgress}%</span>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500 dark:text-slate-400">{new Date(e.changedAt).toLocaleString()}</div>
                      {e.changedByName && <div className="text-[11px] text-slate-400 dark:text-slate-500">{e.changedByName}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Batch delete ── */}
      <Dialog open={batchDeleteOpen} onOpenChange={(o) => { if (!o) setBatchDeleteOpen(false); }}>
        <DialogContent className="sm:max-w-[420px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">Delete Selected</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              You are about to permanently delete{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedIds.size} action plan{selectedIds.size !== 1 ? "s" : ""}</span>.
              This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/50">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => setBatchDeleteOpen(false)}>Cancel</Button>
              <Button type="button" size="sm" className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
                onClick={() => {
                  setRows((prev) => prev.filter((r) => !selectedIds.has(r.id)));
                  setSelectedIds(new Set()); setBatchDeleteOpen(false); setBatchMode(false);
                }}>
                <Trash2 size={13} />
                Delete {selectedIds.size} Entr{selectedIds.size !== 1 ? "ies" : "y"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Remark Dialog ── */}
      <Dialog open={remarkRowId !== null} onOpenChange={(open) => { if (!open) { setRemarkRowId(null); setRemarkText(""); } }}>
        <DialogContent className="sm:max-w-[480px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-base font-semibold text-slate-800 dark:text-slate-200">
              Remarks — <span className="font-mono text-brand-600 text-sm">{rows.find((r) => r.id === remarkRowId)?.apId}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            {(rows.find((r) => r.id === remarkRowId)?.remarks ?? []).length > 0 ? (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {[...(rows.find((r) => r.id === remarkRowId)?.remarks ?? [])].reverse().map((rk, i) => (
                  <div key={i} className="rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700/50 px-3 py-2">
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-snug">{rk.text}</p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {new Date(rk.createdAt).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}{" "}
                      {new Date(rk.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-400 italic">No remarks yet.</p>
            )}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-700/50 pt-3">
              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">New remark</p>
              <Textarea
                value={remarkText}
                onChange={(e) => setRemarkText(e.target.value)}
                placeholder="Enter your remark…"
                rows={3}
                className="text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 resize-none"
                onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitRemark(); }}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400" onClick={() => { setRemarkRowId(null); setRemarkText(""); }}>Cancel</Button>
              <Button type="button" size="sm" className="bg-brand-600 hover:bg-brand-700 text-white" disabled={!remarkText.trim()} onClick={submitRemark}>Add Remark</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Weightage Adjustment Dialog ── */}
      <Dialog
        open={wtAdjOpen}
        onOpenChange={(open) => {
          if (!open) { setWtAdjOkrId("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); }
          setWtAdjOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-[860px] border-slate-200 dark:border-slate-700" aria-describedby={undefined}>
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-700/50">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Weightage Adjustment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            {/* OKR ID selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Linked OKR ID <span className="text-red-500">*</span>
              </Label>
              <Select
                value={wtAdjOkrId}
                onValueChange={(v) => { setWtAdjOkrId(v); setWtAdjEdits({}); setWtAdjErrors({}); }}
              >
                <SelectTrigger className="h-9 text-sm border-slate-200 dark:border-slate-700 focus:ring-brand-400">
                  <SelectValue placeholder="Select an OKR ID…" />
                </SelectTrigger>
                <SelectContent className="max-h-60 overflow-y-auto">
                  <SelectItem value="__none__" disabled>Select an OKR ID…</SelectItem>
                  {[...new Set(rows.map((r) => r.okrId).filter(Boolean))].sort().map((id) => (
                    <SelectItem key={id} value={id}>{id}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* AP rows for this OKR */}
            {(() => {
              if (wtAdjOkrId === "__none__") return (
                <p className="text-sm text-slate-400 text-center py-6">Select a Linked OKR ID to view and adjust its action plan weightages.</p>
              );
              const okrRows = rows.filter((r) => r.okrId === wtAdjOkrId);
              if (okrRows.length === 0) return (
                <p className="text-sm text-slate-400 text-center py-6">No action plan entries found for this OKR ID.</p>
              );
              const totalEdited = okrRows.reduce((sum, r) => {
                const v = Number(wtAdjEdits[r.id] ?? r.weightage);
                return sum + (isNaN(v) ? r.weightage : v);
              }, 0);
              const overLimit = totalEdited > 100;
              return (
                <div className="space-y-3">
                  {/* Budget summary bar */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Total weightage for this OKR</span>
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
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 w-24">AP ID</th>
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Description</th>
                          <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 w-36">Assignee</th>
                          <th className="text-center px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 w-28">Weightage (%)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {okrRows.map((r) => {
                          const rawVal = wtAdjEdits[r.id] ?? String(r.weightage);
                          const hasErr = !!wtAdjErrors[r.id];
                          return (
                            <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="px-3 py-2.5 font-mono text-xs font-semibold text-brand-700 whitespace-nowrap">{r.apId}</td>
                              <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300 text-xs">
                                <span className="line-clamp-2">{r.description || "—"}</span>
                              </td>
                              <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 text-xs whitespace-nowrap">{userName(r.assignee) || "—"}</td>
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
                onClick={() => { setWtAdjOkrId("__none__"); setWtAdjEdits({}); setWtAdjErrors({}); setWtAdjOpen(false); }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-brand-600 hover:bg-brand-700 text-white"
                disabled={
                  wtAdjOkrId === "__none__" ||
                  Object.keys(wtAdjErrors).length > 0 ||
                  (() => {
                    const okrRows = rows.filter((r) => r.okrId === wtAdjOkrId);
                    const total = okrRows.reduce((s, r) => s + Number(wtAdjEdits[r.id] ?? r.weightage), 0);
                    return total > 100;
                  })()
                }
                onClick={() => {
                  if (Object.keys(wtAdjErrors).length > 0) return;
                  setRows((prev) =>
                    prev.map((r) => {
                      if (r.okrId !== wtAdjOkrId || wtAdjEdits[r.id] === undefined) return r;
                      return { ...r, weightage: Number(wtAdjEdits[r.id]) };
                    })
                  );
                  setWtAdjOpen(false);
                  setWtAdjOkrId("__none__");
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

      {/* ── Search bar ── */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by AP ID, OKR ID, description, assignee, or due date…"
          className="pl-8 pr-8 h-9 text-sm border-slate-200 dark:border-slate-700 focus-visible:ring-brand-400 bg-white dark:bg-slate-800"
        />
        {searchQuery && (
          <button type="button" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" onClick={() => setSearchQuery("")}>
            <X size={13} />
          </button>
        )}
      </div>

      {/* ── Filter bar ── */}
      <div className={`flex items-center gap-2 flex-wrap rounded-lg border px-3 py-2 transition-colors ${hasActiveFilter ? "bg-brand-50/40 border-brand-200" : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"}`}>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          <Filter size={12} />
          Filter
        </span>

        <ActionPlanFilter
          label="AP ID"
          allLabel="All AP IDs"
          width="w-36"
          options={uniqueApIds.map((id) => ({ value: id, label: id }))}
          selected={filterApId}
          onChange={setFilterApId}
        />

        <ActionPlanFilter
          label="OKR ID"
          allLabel="All OKR IDs"
          width="w-36"
          options={uniqueOkrIds.map((id) => ({ value: id, label: id }))}
          selected={filterOkrId}
          onChange={setFilterOkrId}
        />

        <ActionPlanFilter
          label="assignee"
          allLabel="All Assignees"
          width="w-40"
          options={uniqueAssignees.map((id) => ({ value: id, label: userName(id) }))}
          selected={filterAssignee}
          onChange={setFilterAssignee}
        />

        <ActionPlanFilter
          label="status"
          allLabel="All Statuses"
          width="w-36"
          options={STATUSES.map((status) => ({ value: status, label: status }))}
          selected={filterStatus}
          onChange={setFilterStatus}
        />

        <ActionPlanFilter
          label="priority"
          allLabel="All Priorities"
          width="w-32"
          options={PRIORITIES.map((priority) => ({ value: priority, label: priority, dotClass: PRIORITY_DOT[priority] }))}
          selected={filterPriority}
          onChange={setFilterPriority}
        />

        <ActionPlanFilter
          label="department"
          allLabel="All Departments"
          width="w-44"
          options={uniqueDeptNames.map((name) => ({ value: name, label: name }))}
          selected={filterDept}
          onChange={setFilterDept}
        />

        {hasActiveFilter && (
          <button type="button" onClick={clearFilters} className="flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800 font-medium transition-colors ml-1">
            <X size={11} /> Clear filters
          </button>
        )}

        <div className="ml-auto text-xs text-slate-400">
          {hasActiveFilter ? `${filtered.length} of ${rows.length} shown` : `${rows.length} record${rows.length !== 1 ? "s" : ""}`}
          {filtered.length > 0 && (
            <span className="ml-2 text-slate-300">·</span>
          )}
          {filtered.length > 0 && (
            <span className="ml-2">
              {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400" aria-label="Action plan colour key">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />Overdue, below 100%</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-yellow-400" aria-hidden="true" />Due in less than 1 month</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-green-500" aria-hidden="true" />Complete, 100%</span>
      </div>

      {/* ── Table ── */}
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
                    ? <>No action plans yet. Click <strong>Add Action Plan</strong> to get started.</>
                    : "No records match the selected filters."}
                </td>
              </tr>
            ) : paginated.map((row) => {
              const isExpanded = expandedIds.has(row.id);
              const status = deadlineStatus(row, today);
              const rowStyle = DEADLINE_STYLES[status] || `hover:bg-slate-50/60 dark:hover:bg-slate-800/50 ${selectedIds.has(row.id) ? "bg-brand-50/30" : ""} ${isExpanded ? "bg-brand-50/20 dark:bg-brand-900/10" : ""}`;
              const onHold = row.status === "On Hold";
              return (
              <Fragment key={row.id}>
              <tr className={`transition-colors ${rowStyle}`} style={{ verticalAlign: "top" }} data-testid="action-plan-row" data-ap-row-id={row.id} data-deadline-status={status}>
                {batchMode && (
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                      checked={selectedIds.has(row.id)}
                      onChange={(e) => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          e.target.checked ? next.add(row.id) : next.delete(row.id);
                          return next;
                        });
                      }}
                    />
                  </td>
                )}
                {/* AP ID */}
                <td className="px-4 py-3 font-mono text-sm font-semibold text-brand-700 dark:text-brand-300 whitespace-nowrap overflow-hidden text-ellipsis">{row.apId || "—"}</td>
                {/* OKR ID */}
                <td className="px-4 py-3 font-mono text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap overflow-hidden text-ellipsis">{row.okrId || "—"}</td>
                {/* Description */}
                <td className="px-4 py-3 text-slate-700 dark:text-slate-300 overflow-hidden">
                  <div className={`text-sm leading-snug ${isExpanded ? "whitespace-pre-wrap" : "line-clamp-2"}`}>{row.description || "—"}</div>
                </td>
                {/* Due Date */}
                <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {onHold ? null : row.dueDate
                    ? new Date(row.dueDate + "T00:00:00").toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })
                    : "—"}
                </td>
                {/* Priority */}
                <td className="px-4 py-3 text-center whitespace-nowrap overflow-hidden">
                  <ApPriorityCell
                    value={normalizePriority(row.priority)}
                    onChange={(p) => setRows((prev) => prev.map((r) => r.id === row.id ? { ...r, priority: p } : r))}
                  />
                </td>
                {/* Assignee */}
                <td className="px-4 py-3 whitespace-nowrap overflow-hidden text-center">
                  <div className="flex justify-center">
                    <ApAssigneeCombobox
                      compact
                      value={row.assignee || ""}
                      users={usersForOkr(row.okrId).list}
                      deptLabel={usersForOkr(row.okrId).deptLabel}
                      onChange={(id) => setRows((prev) => prev.map((r) => r.id === row.id ? { ...r, assignee: id } : r))}
                    />
                  </div>
                </td>
                {/* Weightage */}
                <td className="px-4 py-3 text-center text-sm font-semibold text-slate-700 dark:text-slate-300">{row.weightage}%</td>
                {/* Status */}
                <td className="px-4 py-3 text-center">
                  <Select value={row.status} onValueChange={(value) => {
                    setProgressDraft((prev) => { const next = { ...prev }; delete next[row.id]; return next; });
                    setRows((prev) => prev.map((r) => r.id === row.id ? { ...r, status: value as APStatus } : r));
                  }}>
                    <SelectTrigger aria-label={`Status for ${row.apId}`} className={`h-7 text-xs font-semibold border-0 ${STATUS_BADGE[row.status]}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STATUSES.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </td>
                {/* Progress */}
                <td className="px-4 py-3">
                  {!onHold && <div className="flex flex-col items-center gap-1">
                    <div className="flex items-center gap-0.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={progressDraft[row.id] ?? String(row.progress)}
                        onFocus={() => setProgressDraft((p) => ({ ...p, [row.id]: String(row.progress) }))}
                        onChange={(e) => setProgressDraft((p) => ({ ...p, [row.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const raw = progressDraft[row.id] ?? "";
                            const v = Math.min(100, Math.max(0, Number(raw) || 0));
                            setProgressDraft((p) => { const n = { ...p }; delete n[row.id]; return n; });
                            enterPressedRef.current = true;
                            e.currentTarget.blur();
                            if (v !== row.progress) {
                              const pending = { rowId: row.id, oldVal: row.progress, newVal: v };
                              setTimeout(() => {
                                enterPressedRef.current = false;
                                setProgressPending(pending);
                              }, 80);
                            } else {
                              setTimeout(() => { enterPressedRef.current = false; }, 80);
                            }
                          }
                        }}
                        onBlur={() => {
                          if (enterPressedRef.current) return;
                          const raw = progressDraft[row.id] ?? "";
                          const v = Math.min(100, Math.max(0, Number(raw) || 0));
                          setProgressDraft((p) => { const n = { ...p }; delete n[row.id]; return n; });
                          if (v !== row.progress) {
                            setProgressPending({ rowId: row.id, oldVal: row.progress, newVal: v });
                          }
                        }}
                        className="w-12 text-sm font-semibold text-slate-700 dark:text-slate-300 text-center border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-brand-400 bg-white dark:bg-slate-800 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <span className="text-sm text-slate-400">%</span>
                      <button
                        type="button"
                        title="View progress history"
                        onClick={() => setHistoryRow(row)}
                        className="text-slate-300 hover:text-brand-600 dark:text-slate-600 dark:hover:text-brand-400 transition-colors"
                      >
                        <History size={13} />
                      </button>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${progressColor(row.progress)}`}
                        style={{ width: `${Math.min(row.progress, 100)}%` }}
                      />
                    </div>
                  </div>}
                </td>
                {/* Remark */}
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => { setRemarkRowId(row.id); setRemarkText(""); }}
                    className="w-full text-left group"
                    title={row.remarks.length > 0 ? row.remarks[row.remarks.length - 1].text : "Add remark"}
                  >
                    {row.remarks.length > 0 ? (
                      <ol className="space-y-0.5 list-none">
                        {(isExpanded ? row.remarks : row.remarks.slice(-1)).map((rk, i, arr) => {
                          const globalIdx = isExpanded ? i : row.remarks.length - arr.length + i;
                          return (
                            <li key={globalIdx} className="flex gap-1 text-xs text-slate-600 dark:text-slate-400 group-hover:text-brand-600 transition-colors leading-snug">
                              <span className="font-semibold text-slate-400 dark:text-slate-500 shrink-0">{globalIdx + 1}.</span>
                              <span className={isExpanded ? "" : "line-clamp-2"}>{rk.text}</span>
                            </li>
                          );
                        })}
                        {!isExpanded && row.remarks.length > 1 && (
                          <li className="text-[10px] text-slate-400 dark:text-slate-500 italic pl-4">+{row.remarks.length - 1} more</li>
                        )}
                      </ol>
                    ) : (
                      <span className="text-xs text-slate-300 dark:text-slate-600 italic group-hover:text-brand-400 transition-colors">—</span>
                    )}
                  </button>
                </td>
                {/* Actions */}
                <td className="px-4 py-3 text-center">
                  <div className="flex items-center justify-center gap-1">
                    <button type="button" onClick={() => openEdit(row)} className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400 hover:text-brand-600 transition-colors" title="Edit">
                      <Pencil size={13} />
                    </button>
                    <button type="button" onClick={() => { setRemarkRowId(row.id); setRemarkText(""); }} className="relative p-1.5 rounded hover:bg-brand-50 text-slate-400 hover:text-brand-600 transition-colors" title="Remark">
                      <MessageSquarePlus size={13} />
                      {row.remarks.length > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-[13px] h-[13px] flex items-center justify-center rounded-full bg-brand-600 text-white text-[8px] font-bold leading-none px-0.5">
                          {row.remarks.length}
                        </span>
                      )}
                    </button>
                    <button type="button" onClick={() => setDeleteId(row.id)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors" title="Delete">
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExpand(row.id)}
                      className={`p-1.5 rounded transition-colors ${isExpanded ? "bg-brand-50 text-brand-600" : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-600"}`}
                      title={isExpanded ? "Collapse" : "Expand full details"}
                    >
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                  </div>
                </td>
              </tr>
              </Fragment>
              );
            })}
          </tbody>
        </table>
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

            {/* Page number pills */}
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
