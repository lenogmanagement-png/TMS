import { useState } from "react";
import { Plus, Pencil, Trash2, Tag, GraduationCap, X } from "lucide-react";
import { HiBriefcase } from "react-icons/hi2";
import { useListDepartments } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

// ── Category helpers ─────────────────────────────────────────────
type Category = { id: string; name: string };
const CAT_KEY = "job_role_categories";
function loadCats(): Category[] {
  try { return JSON.parse(localStorage.getItem(CAT_KEY) ?? "[]"); } catch { return []; }
}
function saveCats(cats: Category[]) { localStorage.setItem(CAT_KEY, JSON.stringify(cats)); }

// ── Job Grade helpers ─────────────────────────────────────────────
type JobGrade = { id: string; category: string; name: string };
const GRADE_KEY = "job_role_grades";
function loadGrades(): JobGrade[] {
  try { return JSON.parse(localStorage.getItem(GRADE_KEY) ?? "[]"); } catch { return []; }
}
function saveGrades(g: JobGrade[]) { localStorage.setItem(GRADE_KEY, JSON.stringify(g)); }

// ── Job Role helpers ─────────────────────────────────────────────
type JobRoleRow = { id: string; category: string; title: string; departmentId: string; subDepartmentId: string; grade: string };
const ROLE_KEY = "job_role_rows";
function loadRows(): JobRoleRow[] {
  try { return JSON.parse(localStorage.getItem(ROLE_KEY) ?? "[]"); } catch { return []; }
}
function saveRows(rows: JobRoleRow[]) { localStorage.setItem(ROLE_KEY, JSON.stringify(rows)); }

const EMPTY = { category: "", title: "", departmentId: "", subDepartmentId: "", grade: "" };

export default function JobRole() {
  const { data: deptData } = useListDepartments();
  const departments = deptData?.departments ?? [];

  // ── categories ────────────────────────────────────────────────
  const [cats, setCats] = useState<Category[]>(loadCats);
  const [catOpen, setCatOpen] = useState(false);
  const [catInput, setCatInput] = useState("");
  const [catEditId, setCatEditId] = useState<string | null>(null);
  const [catEditVal, setCatEditVal] = useState("");

  function commitCats(next: Category[]) { setCats(next); saveCats(next); }
  function addCat() {
    const n = catInput.trim(); if (!n) return;
    commitCats([...cats, { id: crypto.randomUUID(), name: n }]);
    setCatInput("");
  }
  function saveCatEdit() {
    const n = catEditVal.trim(); if (!n || !catEditId) return;
    commitCats(cats.map(c => c.id === catEditId ? { ...c, name: n } : c));
    setCatEditId(null);
  }
  function deleteCat(id: string) { commitCats(cats.filter(c => c.id !== id)); }

  // ── grades ────────────────────────────────────────────────────
  const [grades, setGrades] = useState<JobGrade[]>(loadGrades);
  const [gradeOpen, setGradeOpen] = useState(false);
  const [gradeInput, setGradeInput] = useState("");
  const [gradeCatInput, setGradeCatInput] = useState("");
  const [gradeEditId, setGradeEditId] = useState<string | null>(null);
  const [gradeEditVal, setGradeEditVal] = useState("");
  const [gradeEditCat, setGradeEditCat] = useState("");

  function commitGrades(next: JobGrade[]) { setGrades(next); saveGrades(next); }
  function addGrade() {
    const n = gradeInput.trim(); if (!n) return;
    commitGrades([...grades, { id: crypto.randomUUID(), category: gradeCatInput, name: n }]);
    setGradeInput(""); setGradeCatInput("");
  }
  function saveGradeEdit() {
    const n = gradeEditVal.trim(); if (!n || !gradeEditId) return;
    commitGrades(grades.map(g => g.id === gradeEditId ? { ...g, category: gradeEditCat, name: n } : g));
    setGradeEditId(null);
  }
  function deleteGrade(id: string) { commitGrades(grades.filter(g => g.id !== id)); }

  // ── rows ──────────────────────────────────────────────────────
  const [rows, setRows] = useState<JobRoleRow[]>(loadRows);
  function commitRows(next: JobRoleRow[]) { setRows(next); saveRows(next); }
  function deleteRow(id: string) { commitRows(rows.filter(r => r.id !== id)); }

  // ── Add / Edit dialog ─────────────────────────────────────────
  type Mode = { type: "add" } | { type: "edit"; id: string };
  const [mode, setMode] = useState<Mode | null>(null);
  const [form, setForm] = useState({ ...EMPTY });

  function openAdd() { setForm({ ...EMPTY }); setMode({ type: "add" }); }
  function openEdit(row: JobRoleRow) {
    setForm({ category: row.category, title: row.title, departmentId: row.departmentId, subDepartmentId: row.subDepartmentId ?? "", grade: row.grade });
    setMode({ type: "edit", id: row.id });
  }
  function closeDialog() { setMode(null); }

  function confirmDialog() {
    if (!form.title.trim()) return;
    if (mode?.type === "add") {
      commitRows([...rows, { id: crypto.randomUUID(), ...form, title: form.title.trim(), grade: form.grade.trim() }]);
    } else if (mode?.type === "edit") {
      commitRows(rows.map(r => r.id === mode.id ? { ...r, ...form, title: form.title.trim(), grade: form.grade.trim() } : r));
    }
    closeDialog();
  }

  const parentDepts = departments.filter(d => !d.parentId);
  const subDepts = (parentId: string) => departments.filter(d => d.parentId === parentId);
  const deptName = (id: string) => departments.find(d => d.id === id)?.name ?? "—";
  const selectCls = "h-9 text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 w-full";

  return (
    <div className="px-6 py-6 min-h-full">
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center shrink-0">
            <HiBriefcase size={18} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Job Roles</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{rows.length} role{rows.length !== 1 ? "s" : ""} defined</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="gap-1.5 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900" onClick={() => setCatOpen(true)}>
            <Tag size={13} />
            Category
          </Button>
          <Button size="sm" variant="outline" className="gap-1.5 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900" onClick={() => setGradeOpen(true)}>
            <GraduationCap size={13} />
            Job Grade
          </Button>
          <Button size="sm" className="gap-1.5" onClick={openAdd}>
            <Plus size={14} />
            Add Role
          </Button>
        </div>
      </div>

      {/* ── Category dialog ── */}
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Tag size={15} className="text-brand-600" />
              Category Definitions
            </DialogTitle>
          </DialogHeader>
          <div className="flex gap-2 pt-1">
            <Input autoFocus value={catInput} onChange={e => setCatInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") addCat(); }}
              placeholder="New category name…" className="h-8 text-sm" />
            <Button size="sm" onClick={addCat} disabled={!catInput.trim()} className="shrink-0">
              <Plus size={13} />
            </Button>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden mt-1">
            {cats.length === 0 ? (
              <p className="text-center text-sm text-slate-400 py-6 italic">No categories yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {cats.map(cat => (
                  <li key={cat.id} className="flex items-center gap-2 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    {catEditId === cat.id ? (
                      <>
                        <Input autoFocus value={catEditVal} onChange={e => setCatEditVal(e.target.value)}
                          onKeyDown={e => { if (e.key === "Enter") saveCatEdit(); if (e.key === "Escape") setCatEditId(null); }}
                          className="h-7 text-sm flex-1" />
                        <button onClick={saveCatEdit} className="p-1 rounded text-brand-600 hover:bg-brand-50 transition-colors text-xs font-semibold">Save</button>
                        <button onClick={() => setCatEditId(null)} className="p-1 rounded text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-xs">Cancel</button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 text-sm text-slate-800 dark:text-slate-200">{cat.name}</span>
                        <button onClick={() => { setCatEditId(cat.id); setCatEditVal(cat.name); }}
                          className="p-1 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors" title="Edit">
                          <Pencil size={12} />
                        </button>
                        <button onClick={() => deleteCat(cat.id)}
                          className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors" title="Delete">
                          <Trash2 size={12} />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Job Grade dialog ── */}
      <Dialog open={gradeOpen} onOpenChange={setGradeOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <GraduationCap size={15} className="text-brand-600" />
              Job Grade Definitions
            </DialogTitle>
          </DialogHeader>
          {/* Add form */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Category</label>
              <select value={gradeCatInput} onChange={e => setGradeCatInput(e.target.value)}
                className="h-8 w-full text-sm border border-slate-200 dark:border-slate-700 rounded-md px-2.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400">
                <option value="">— Select —</option>
                {cats.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Job Grade</label>
              <div className="flex gap-2">
                <Input value={gradeInput} onChange={e => setGradeInput(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") addGrade(); }}
                  placeholder="e.g. G5" className="h-8 text-sm flex-1" />
                <Button size="sm" onClick={addGrade} disabled={!gradeInput.trim()} className="shrink-0 h-8">
                  <Plus size={13} />
                </Button>
              </div>
            </div>
          </div>

          {/* List */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden mt-2">
            {/* List header */}
            <div className="grid grid-cols-[1fr_1fr_72px] px-3 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Category</span>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Job Grade</span>
              <span />
            </div>
            {grades.length === 0 ? (
              <p className="text-center text-sm text-slate-400 py-6 italic">No grades yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {grades.map(g => (
                  <li key={g.id} className="grid grid-cols-[1fr_1fr_72px] items-center px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-2">
                    {gradeEditId === g.id ? (
                      <>
                        <select value={gradeEditCat} onChange={e => setGradeEditCat(e.target.value)}
                          className="h-7 w-full text-sm border border-slate-200 dark:border-slate-700 rounded px-2 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-400">
                          <option value="">— None —</option>
                          {cats.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                        </select>
                        <Input autoFocus value={gradeEditVal} onChange={e => setGradeEditVal(e.target.value)}
                          onKeyDown={e => { if (e.key === "Enter") saveGradeEdit(); if (e.key === "Escape") setGradeEditId(null); }}
                          className="h-7 text-sm" />
                        <div className="flex gap-1 justify-end">
                          <button onClick={saveGradeEdit} className="p-1 rounded text-brand-600 hover:bg-brand-50 transition-colors text-xs font-semibold">Save</button>
                          <button onClick={() => setGradeEditId(null)} className="p-1 rounded text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-xs flex items-center justify-center"><X size={14} /></button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-sm text-slate-500 dark:text-slate-400 truncate">{g.category || <span className="italic text-slate-300">—</span>}</span>
                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{g.name}</span>
                        <div className="flex gap-1 justify-end">
                          <button onClick={() => { setGradeEditId(g.id); setGradeEditVal(g.name); setGradeEditCat(g.category ?? ""); }}
                            className="p-1 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors" title="Edit">
                            <Pencil size={12} />
                          </button>
                          <button onClick={() => deleteGrade(g.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors" title="Delete">
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Add / Edit dialog ── */}
      <Dialog open={!!mode} onOpenChange={open => { if (!open) closeDialog(); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader className="pb-2">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <HiBriefcase size={18} className="text-brand-600" />
              {mode?.type === "edit" ? "Edit Job Role" : "Add Job Role"}
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-x-6 gap-y-5 py-2">
            {/* Category */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Category</Label>
              <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} className={selectCls}>
                <option value="">— Select category —</option>
                {cats.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
              {cats.length === 0 && (
                <p className="text-[11px] text-slate-400">
                  No categories defined.{" "}
                  <button type="button" className="text-brand-600 underline" onClick={() => { closeDialog(); setCatOpen(true); }}>
                    Add categories first
                  </button>
                </p>
              )}
            </div>

            {/* Job Title */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Job Title <span className="text-red-400">*</span></Label>
              <Input
                autoFocus
                value={form.title}
                onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                onKeyDown={e => { if (e.key === "Enter") confirmDialog(); }}
                placeholder="e.g. Senior Engineer"
                className="h-10 text-sm"
              />
            </div>

            {/* Department */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Department</Label>
              <select value={form.departmentId} onChange={e => setForm(f => ({ ...f, departmentId: e.target.value, subDepartmentId: "" }))} className={selectCls}>
                <option value="">— None —</option>
                {parentDepts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>

            {/* Sub-Department */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Sub-Department</Label>
              <select value={form.subDepartmentId} onChange={e => setForm(f => ({ ...f, subDepartmentId: e.target.value }))}
                disabled={!form.departmentId || subDepts(form.departmentId).length === 0}
                className={selectCls + " disabled:opacity-40 disabled:cursor-not-allowed"}>
                <option value="">— None —</option>
                {subDepts(form.departmentId).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {form.departmentId && subDepts(form.departmentId).length === 0 && (
                <p className="text-[11px] text-slate-400">No sub-departments for this department.</p>
              )}
            </div>

            {/* Job Grade */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Job Grade</Label>
              <select value={form.grade} onChange={e => setForm(f => ({ ...f, grade: e.target.value }))}
                className={selectCls}
                style={{ height: 40 }}
              >
                <option value="">— Select grade —</option>
                {grades.map(g => <option key={g.id} value={g.name}>{g.name}</option>)}
              </select>
              {grades.length === 0 && (
                <p className="text-[11px] text-slate-400">
                  No grades defined.{" "}
                  <button type="button" className="text-brand-600 underline" onClick={() => { closeDialog(); setGradeOpen(true); }}>
                    Add grades first
                  </button>
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="pt-4">
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            <Button onClick={confirmDialog} disabled={!form.title.trim()}>
              {mode?.type === "edit" ? "Save Changes" : "Add Role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Table ── */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="grid items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 gap-4"
          style={{ gridTemplateColumns: "1.5fr 2fr 2fr 2fr 1.5fr 80px" }}>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Category</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Job Title</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Department</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Sub-Department</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Job Grade</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide text-right">Action</span>
        </div>

        <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
          {rows.length === 0 && (
            <li className="flex flex-col items-center justify-center py-14 gap-3 text-slate-400">
              <HiBriefcase size={36} className="opacity-25" />
              <p className="text-sm">No job roles yet. Click <strong>Add Role</strong> to get started.</p>
            </li>
          )}
          {rows.map(row => (
            <li key={row.id} className="grid items-center px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4"
              style={{ gridTemplateColumns: "1.5fr 2fr 2fr 2fr 1.5fr 80px" }}>
              <p className="text-sm text-slate-700 dark:text-slate-300 truncate">{row.category || <span className="text-slate-300 italic">—</span>}</p>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{row.title}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400 truncate">{row.departmentId ? deptName(row.departmentId) : <span className="text-slate-300 italic">—</span>}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400 truncate">{row.subDepartmentId ? deptName(row.subDepartmentId) : <span className="text-slate-300 italic">—</span>}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400 truncate">{row.grade || <span className="text-slate-300 italic">—</span>}</p>
              <div className="flex justify-end gap-1">
                <button onClick={() => openEdit(row)} className="p-1.5 rounded-md text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors" title="Edit">
                  <Pencil size={13} />
                </button>
                <button onClick={() => deleteRow(row.id)} className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors" title="Delete">
                  <Trash2 size={13} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
