import { useState, useEffect } from "react";
import { saveStrategicData, loadAllStrategicData } from "@/lib/strategic-storage";
import { Plus, Pencil, Trash2, Check } from "lucide-react";
import { HiRectangleGroup } from "react-icons/hi2";
import { useGetCurrentAuthUser } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

type AgendaRef = {
  id: string;
  description: string;
  createdBy: string;
  createdDate: string;
};

type StatusParam = {
  id: string;
  label: string;
  color: string;
  createdBy: string;
  createdDate: string;
};

type ColorOption = {
  key: string;
  label: string;
  swatch: string;
  bg: string;
  text: string;
  border: string;
};

export const STATUS_COLOR_OPTIONS: ColorOption[] = [
  { key: "green",  label: "Green",  swatch: "bg-green-400",  bg: "bg-green-100",  text: "text-green-700",  border: "border-green-200" },
  { key: "cyan",   label: "Cyan",   swatch: "bg-cyan-400",   bg: "bg-cyan-100",   text: "text-cyan-700",   border: "border-cyan-200" },
  { key: "blue",   label: "Blue",   swatch: "bg-blue-400",   bg: "bg-blue-100",   text: "text-blue-700",   border: "border-blue-200" },
  { key: "teal",   label: "Teal",   swatch: "bg-brand-400",   bg: "bg-brand-100",   text: "text-brand-700",   border: "border-brand-200" },
  { key: "purple", label: "Purple", swatch: "bg-purple-400", bg: "bg-purple-100", text: "text-purple-700", border: "border-purple-200" },
  { key: "pink",   label: "Pink",   swatch: "bg-pink-400",   bg: "bg-pink-100",   text: "text-pink-700",   border: "border-pink-200" },
  { key: "yellow", label: "Yellow", swatch: "bg-yellow-400", bg: "bg-yellow-100", text: "text-yellow-700", border: "border-yellow-200" },
  { key: "orange", label: "Orange", swatch: "bg-orange-400", bg: "bg-orange-100", text: "text-orange-700", border: "border-orange-200" },
  { key: "red",    label: "Red",    swatch: "bg-red-400",    bg: "bg-red-100",    text: "text-red-600",    border: "border-red-200 dark:border-red-900/50" },
  { key: "slate",  label: "Gray",   swatch: "bg-slate-400",  bg: "bg-slate-100 dark:bg-slate-800",  text: "text-slate-600 dark:text-slate-400",  border: "border-slate-300" },
];

export function getStatusStyle(colorKey: string): ColorOption {
  return STATUS_COLOR_OPTIONS.find((c) => c.key === colorKey) ?? STATUS_COLOR_OPTIONS[0];
}

const AGENDA_REF_KEY = "params_mgmt_agenda_ref";
const STATUS_KEY = "params_mgmt_status";

function loadRefs(): AgendaRef[] {
  try { return JSON.parse(localStorage.getItem(AGENDA_REF_KEY) ?? "[]"); } catch { return []; }
}
function saveRefs(refs: AgendaRef[]) {
  localStorage.setItem(AGENDA_REF_KEY, JSON.stringify(refs));
  saveStrategicData(AGENDA_REF_KEY, refs);
}

function loadStatuses(): StatusParam[] {
  try { return JSON.parse(localStorage.getItem(STATUS_KEY) ?? "[]"); } catch { return []; }
}
function saveStatuses(items: StatusParam[]) {
  localStorage.setItem(STATUS_KEY, JSON.stringify(items));
  saveStrategicData(STATUS_KEY, items);
  window.dispatchEvent(new CustomEvent("params_status_updated"));
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function ColorPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {STATUS_COLOR_OPTIONS.map((c) => (
          <button
            key={c.key}
            type="button"
            title={c.label}
            onClick={() => onChange(c.key)}
            className={`relative w-7 h-7 rounded-full ${c.swatch} transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-slate-400 ${value === c.key ? "ring-2 ring-offset-2 ring-slate-600 scale-110" : ""}`}
          >
            {value === c.key && (
              <span className="absolute inset-0 flex items-center justify-center">
                <Check size={12} className="text-white drop-shadow" strokeWidth={3} />
              </span>
            )}
          </button>
        ))}
      </div>
      {value && (() => {
        const sc = getStatusStyle(value);
        return (
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">Preview:</span>
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${sc.bg} ${sc.text} ${sc.border}`}>
              Sample label
            </span>
          </div>
        );
      })()}
    </div>
  );
}

export default function ParametersManagement() {
  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user;
  const authorName = [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(" ") || currentUser?.email || "—";

  // ── Agenda Ref state ──
  const [refs, setRefs] = useState<AgendaRef[]>(loadRefs);
  const [addOpen, setAddOpen] = useState(false);
  const [addInput, setAddInput] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Load shared data from server on mount so all users see the same state
  useEffect(() => {
    loadAllStrategicData().then((data) => {
      if (Array.isArray(data[AGENDA_REF_KEY])) {
        const refs = data[AGENDA_REF_KEY] as AgendaRef[];
        setRefs(refs);
        localStorage.setItem(AGENDA_REF_KEY, JSON.stringify(refs));
      }
      if (Array.isArray(data[STATUS_KEY])) {
        const statuses = data[STATUS_KEY] as StatusParam[];
        setStatuses(statuses);
        localStorage.setItem(STATUS_KEY, JSON.stringify(statuses));
        window.dispatchEvent(new CustomEvent("params_status_updated"));
      }
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function commitRefs(next: AgendaRef[]) { setRefs(next); saveRefs(next); }

  function handleAdd() {
    const desc = addInput.trim();
    if (!desc) return;
    commitRefs([...refs, { id: crypto.randomUUID(), description: desc, createdBy: authorName, createdDate: new Date().toISOString() }]);
    setAddInput("");
    setAddOpen(false);
  }
  function openEdit(ref: AgendaRef) { setEditId(ref.id); setEditInput(ref.description); }
  function handleEdit() {
    const desc = editInput.trim();
    if (!desc || !editId) return;
    commitRefs(refs.map(r => r.id === editId ? { ...r, description: desc } : r));
    setEditId(null);
  }
  function handleDelete() {
    if (!deleteId) return;
    commitRefs(refs.filter(r => r.id !== deleteId));
    setDeleteId(null);
  }
  const deleteTarget = refs.find(r => r.id === deleteId);

  // ── Status state ──
  const [statuses, setStatuses] = useState<StatusParam[]>(loadStatuses);
  const [statusAddOpen, setStatusAddOpen] = useState(false);
  const [statusAddInput, setStatusAddInput] = useState("");
  const [statusAddColor, setStatusAddColor] = useState("green");
  const [statusEditId, setStatusEditId] = useState<string | null>(null);
  const [statusEditInput, setStatusEditInput] = useState("");
  const [statusEditColor, setStatusEditColor] = useState("green");
  const [statusDeleteId, setStatusDeleteId] = useState<string | null>(null);

  function commitStatuses(next: StatusParam[]) { setStatuses(next); saveStatuses(next); }

  function handleStatusAdd() {
    const label = statusAddInput.trim();
    if (!label) return;
    commitStatuses([...statuses, { id: crypto.randomUUID(), label, color: statusAddColor, createdBy: authorName, createdDate: new Date().toISOString() }]);
    setStatusAddInput("");
    setStatusAddColor("green");
    setStatusAddOpen(false);
  }
  function openStatusEdit(s: StatusParam) {
    setStatusEditId(s.id);
    setStatusEditInput(s.label);
    setStatusEditColor(s.color ?? "green");
  }
  function handleStatusEdit() {
    const label = statusEditInput.trim();
    if (!label || !statusEditId) return;
    commitStatuses(statuses.map(s => s.id === statusEditId ? { ...s, label, color: statusEditColor } : s));
    setStatusEditId(null);
  }
  function handleStatusDelete() {
    if (!statusDeleteId) return;
    commitStatuses(statuses.filter(s => s.id !== statusDeleteId));
    setStatusDeleteId(null);
  }
  const statusDeleteTarget = statuses.find(s => s.id === statusDeleteId);

  return (
    <div className="space-y-6 pb-8">
      {/* Page header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <HiRectangleGroup size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Management parameters and configuration</p>
        </div>
      </div>

      {/* ── Agenda Ref section ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-200">Agenda Ref</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">{refs.length} item{refs.length !== 1 ? "s" : ""}</p>
          </div>
          <Button className="bg-brand-600 hover:bg-brand-700 text-white shadow-sm" onClick={() => { setAddInput(""); setAddOpen(true); }}>
            <Plus size={16} className="mr-2" />
            Add Agenda Ref
          </Button>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="grid grid-cols-[3fr_1.5fr_1.2fr_auto] items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Description</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Created By</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Created Date</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Action</span>
          </div>
          {refs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
              <HiRectangleGroup size={32} className="opacity-30" />
              <p className="text-sm font-medium">No agenda refs yet</p>
              <p className="text-xs">Click "Add Agenda Ref" to create one</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {refs.map((ref) => (
                <li key={ref.id} className="grid grid-cols-[3fr_1.5fr_1.2fr_auto] items-center px-5 py-3.5 gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                  <span className="text-sm text-slate-800 dark:text-slate-200 font-medium">{ref.description}</span>
                  <span className="text-sm text-slate-600 dark:text-slate-400">{ref.createdBy}</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">{formatDate(ref.createdDate)}</span>
                  <div className="flex items-center gap-1.5 justify-end">
                    <button type="button" onClick={() => openEdit(ref)} className="p-1.5 rounded-md text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors" title="Edit"><Pencil size={14} /></button>
                    <button type="button" onClick={() => setDeleteId(ref.id)} className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="Delete"><Trash2 size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ── Status section ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-200">Status</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">{statuses.length} item{statuses.length !== 1 ? "s" : ""} · used in Master Action Tracker</p>
          </div>
          <Button className="bg-brand-600 hover:bg-brand-700 text-white shadow-sm" onClick={() => { setStatusAddInput(""); setStatusAddColor("green"); setStatusAddOpen(true); }}>
            <Plus size={16} className="mr-2" />
            Add Status
          </Button>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="grid grid-cols-[3fr_1.5fr_1.2fr_auto] items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Label</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Created By</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Created Date</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Action</span>
          </div>
          {statuses.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
              <HiRectangleGroup size={32} className="opacity-30" />
              <p className="text-sm font-medium">No statuses yet</p>
              <p className="text-xs">Click "Add Status" to create one</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {statuses.map((s) => {
                const sc = getStatusStyle(s.color ?? "green");
                return (
                  <li key={s.id} className="grid grid-cols-[3fr_1.5fr_1.2fr_auto] items-center px-5 py-3.5 gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <span className={`inline-flex items-center w-fit px-2.5 py-0.5 rounded-full text-xs font-semibold border ${sc.bg} ${sc.text} ${sc.border}`}>{s.label}</span>
                    <span className="text-sm text-slate-600 dark:text-slate-400">{s.createdBy}</span>
                    <span className="text-sm text-slate-500 dark:text-slate-400">{formatDate(s.createdDate)}</span>
                    <div className="flex items-center gap-1.5 justify-end">
                      <button type="button" onClick={() => openStatusEdit(s)} className="p-1.5 rounded-md text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors" title="Edit"><Pencil size={14} /></button>
                      <button type="button" onClick={() => setStatusDeleteId(s.id)} className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="Delete"><Trash2 size={14} /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* ── Agenda Ref dialogs ── */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add Agenda Ref</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300">Description</Label>
              <Input placeholder="Enter agenda ref description" value={addInput} onChange={(e) => setAddInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") handleAdd(); }} autoFocus className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={handleAdd} disabled={!addInput.trim()}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editId !== null} onOpenChange={(o) => { if (!o) setEditId(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit Agenda Ref</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300">Description</Label>
              <Input placeholder="Enter agenda ref description" value={editInput} onChange={(e) => setEditInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") handleEdit(); }} autoFocus className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditId(null)}>Cancel</Button>
            <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={handleEdit} disabled={!editInput.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteId !== null} onOpenChange={(o) => { if (!o) setDeleteId(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Delete Agenda Ref</DialogTitle></DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-400 py-2">Are you sure you want to delete <span className="font-semibold text-slate-800 dark:text-slate-200">"{deleteTarget?.description}"</span>? This cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Status dialogs ── */}
      <Dialog open={statusAddOpen} onOpenChange={setStatusAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add Status</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300">Label</Label>
              <Input placeholder="e.g. In Progress, Closed, On Hold…" value={statusAddInput} onChange={(e) => setStatusAddInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") handleStatusAdd(); }} autoFocus className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" />
            </div>
            <div className="space-y-2">
              <Label className="text-slate-700 dark:text-slate-300">Color</Label>
              <ColorPicker value={statusAddColor} onChange={setStatusAddColor} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusAddOpen(false)}>Cancel</Button>
            <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={handleStatusAdd} disabled={!statusAddInput.trim()}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={statusEditId !== null} onOpenChange={(o) => { if (!o) setStatusEditId(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit Status</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300">Label</Label>
              <Input placeholder="Status label" value={statusEditInput} onChange={(e) => setStatusEditInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") handleStatusEdit(); }} autoFocus className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" />
            </div>
            <div className="space-y-2">
              <Label className="text-slate-700 dark:text-slate-300">Color</Label>
              <ColorPicker value={statusEditColor} onChange={setStatusEditColor} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusEditId(null)}>Cancel</Button>
            <Button className="bg-brand-600 hover:bg-brand-700 text-white" onClick={handleStatusEdit} disabled={!statusEditInput.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={statusDeleteId !== null} onOpenChange={(o) => { if (!o) setStatusDeleteId(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Delete Status</DialogTitle></DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-400 py-2">Are you sure you want to delete status <span className="font-semibold text-slate-800 dark:text-slate-200">"{statusDeleteTarget?.label}"</span>? This cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleStatusDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
