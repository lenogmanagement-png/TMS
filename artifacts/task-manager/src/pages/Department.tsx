import { useState } from "react";
import {
  useListDepartments,
  useCreateDepartment,
  useUpdateDepartment,
  useDeleteDepartment,
  getListDepartmentsQueryKey,
} from "@workspace/api-client-react";
import type { Department } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Building2, Plus, Pencil, Trash2, CornerDownRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { useForm, Controller } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

const deptSchema = z
  .object({
    name: z.string().min(1, "Name is required").max(200),
    description: z.string().optional(),
    dctAbbreviation: z.string().optional(),
    dsoId: z.string().optional(),
    isSubDepartment: z.boolean(),
    isAllDepartment: z.boolean(),
    parentId: z.string().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.isSubDepartment && !data.parentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Please select a parent department",
        path: ["parentId"],
      });
    }
  });

type DeptForm = z.infer<typeof deptSchema>;

function DeptFormFields({
  defaultValues,
  onSubmit,
  isLoading,
  submitLabel,
  allDepartments = [],
  editingId,
}: {
  defaultValues?: Partial<DeptForm>;
  onSubmit: (data: DeptForm) => void;
  isLoading: boolean;
  submitLabel: string;
  allDepartments?: Department[];
  editingId?: string;
}) {
  const form = useForm<DeptForm>({
    resolver: zodResolver(deptSchema),
    defaultValues: {
      name: defaultValues?.name ?? "",
      description: defaultValues?.description ?? "",
      dctAbbreviation: defaultValues?.dctAbbreviation ?? "",
      dsoId: defaultValues?.dsoId ?? "",
      isSubDepartment: defaultValues?.isSubDepartment ?? false,
      isAllDepartment: defaultValues?.isAllDepartment ?? false,
      parentId: defaultValues?.parentId ?? null,
    },
  });

  const isSubDepartment = form.watch("isSubDepartment");

  const eligibleParents = allDepartments.filter((d) => !d.parentId && d.id !== editingId);

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-2">
      <div className="space-y-1.5">
        <Label htmlFor="dept-name" className="text-slate-700 dark:text-slate-300 font-medium text-sm">
          Name <span className="text-red-500">*</span>
        </Label>
        <Input
          id="dept-name"
          placeholder="e.g. Engineering"
          className="border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
          data-testid="input-dept-name"
          {...form.register("name")}
        />
        {form.formState.errors.name && (
          <p className="text-xs text-red-500">{form.formState.errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="dept-desc" className="text-slate-700 dark:text-slate-300 font-medium text-sm">
          Description <span className="text-slate-400 font-normal">(optional)</span>
        </Label>
        <Textarea
          id="dept-desc"
          placeholder="Short description of this department..."
          className="resize-none h-20 border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500"
          data-testid="input-dept-description"
          {...form.register("description")}
        />
      </div>

      {!isSubDepartment ? (
        <div className="space-y-1.5">
          <Label htmlFor="dept-dct-abbr" className="text-slate-700 dark:text-slate-300 font-medium text-sm">
            DCT Abbreviation <span className="text-slate-400 font-normal">(optional)</span>
          </Label>
          <Input
            id="dept-dct-abbr"
            placeholder="e.g. FIN, HR, OPS"
            className="border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500 font-mono text-sm uppercase"
            {...form.register("dctAbbreviation")}
          />
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 flex items-center gap-2">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400 shrink-0">
            <circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>
          </svg>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-400">DCT Abbreviation</span> is inherited from the parent department.
          </p>
        </div>
      )}

      <div className={`space-y-1.5 transition-opacity duration-200 ${isSubDepartment ? "opacity-40 pointer-events-none" : ""}`}>
        <Label htmlFor="dept-dso-id" className="text-slate-700 dark:text-slate-300 font-medium text-sm">
          DSO ID <span className="text-slate-400 font-normal">(optional)</span>
          {isSubDepartment && (
            <span className="ml-2 text-xs text-slate-400 font-normal">— not applicable for sub-departments</span>
          )}
        </Label>
        <Input
          id="dept-dso-id"
          placeholder="e.g. DSO-001"
          className="border-slate-200 dark:border-slate-700 focus-visible:ring-brand-500 font-mono text-sm"
          data-testid="input-dept-dso-id"
          disabled={isSubDepartment}
          {...form.register("dsoId")}
        />
      </div>

      {!isSubDepartment && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">All Department</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Users assigned to this department will have access to all departments</p>
          </div>
          <Controller
            control={form.control}
            name="isAllDepartment"
            render={({ field }) => (
              <Switch
                checked={field.value}
                onCheckedChange={field.onChange}
                data-testid="toggle-all-department"
              />
            )}
          />
        </div>
      )}

      {eligibleParents.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Sub-department</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Link this to an existing department</p>
            </div>
            <Controller
              control={form.control}
              name="isSubDepartment"
              render={({ field }) => (
                <Switch
                  checked={field.value}
                  onCheckedChange={(checked) => {
                    field.onChange(checked);
                    if (!checked) form.setValue("parentId", null);
                  }}
                  data-testid="toggle-sub-department"
                />
              )}
            />
          </div>

          <AnimatePresence>
            {isSubDepartment && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <div className="space-y-1.5 pt-1">
                  <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">
                    Parent department <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={form.control}
                    name="parentId"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ""}
                        onValueChange={(val) => field.onChange(val || null)}
                      >
                        <SelectTrigger
                          className="border-slate-200 dark:border-slate-700 focus:ring-brand-500 bg-white dark:bg-slate-800"
                          data-testid="select-parent-dept"
                        >
                          <SelectValue placeholder="Select parent department..." />
                        </SelectTrigger>
                        <SelectContent>
                          {eligibleParents.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {form.formState.errors.parentId && (
                    <p className="text-xs text-red-500">{form.formState.errors.parentId.message}</p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="submit"
          className="bg-brand-600 hover:bg-brand-700 text-white"
          disabled={isLoading}
          data-testid="button-submit-dept"
        >
          {isLoading ? "Saving..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}

type GroupedDept = Department & { children: Department[] };

function buildHierarchy(departments: Department[]): GroupedDept[] {
  const map = new Map<string, GroupedDept>();
  departments.forEach((d) => map.set(d.id, { ...d, children: [] }));

  const roots: GroupedDept[] = [];
  map.forEach((dept) => {
    if (dept.parentId && map.has(dept.parentId)) {
      map.get(dept.parentId)!.children.push(dept);
    } else {
      roots.push(dept);
    }
  });

  roots.sort((a, b) => a.name.localeCompare(b.name));
  roots.forEach((r) => r.children.sort((a, b) => a.name.localeCompare(b.name)));

  return roots;
}

function DeptRow({
  dept,
  isChild,
  onEdit,
  onDelete,
  parentName,
}: {
  dept: Department;
  isChild?: boolean;
  onEdit: (dept: Department) => void;
  onDelete: (dept: Department) => void;
  parentName?: string;
}) {
  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -16 }}
      className={`grid grid-cols-[1fr_2fr_120px_120px_auto] items-center px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-4 ${isChild ? "bg-slate-50/60 dark:bg-slate-800/60" : ""}`}
      data-testid={`dept-row-${dept.id}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isChild && <CornerDownRight size={14} className="text-slate-400 shrink-0" />}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`font-semibold truncate ${isChild ? "text-slate-700 dark:text-slate-300 text-sm" : "text-slate-900 dark:text-slate-100"}`}>
              {dept.name}
            </span>
            {dept.isAllDepartment && (
              <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-brand-50 text-brand-700 border border-brand-200">
                All Dept
              </span>
            )}
          </div>
          {isChild && parentName && (
            <span className="text-[11px] text-slate-400 font-medium">under {parentName}</span>
          )}
        </div>
      </div>
      <span className="text-sm text-slate-500 dark:text-slate-400 truncate">{dept.description ?? "—"}</span>
      <span className="font-mono text-slate-600 dark:text-slate-400 font-semibold">{dept.dctAbbreviation ?? "—"}</span>
      <span className="font-mono text-xs text-slate-400">—</span>
      <div className="flex items-center gap-1 justify-end">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-slate-400 hover:text-brand-600 hover:bg-brand-50"
          onClick={() => onEdit(dept)}
          data-testid={`button-edit-dept-${dept.id}`}
        >
          <Pencil size={15} />
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
              data-testid={`button-delete-dept-${dept.id}`}
            >
              <Trash2 size={15} />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete department?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete <strong>{dept.name}</strong>
                {(dept as GroupedDept).children?.length > 0 &&
                  " and all its sub-departments"}
                . This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => onDelete(dept)}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </motion.li>
  );
}

export default function DepartmentPage() {
  const { data, isLoading } = useListDepartments();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);

  const departments = data?.departments ?? [];
  const hierarchy = buildHierarchy(departments);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListDepartmentsQueryKey() });

  const createDept = useCreateDepartment({
    mutation: {
      onSuccess: () => { refresh(); setIsCreateOpen(false); toast({ title: "Department created" }); },
      onError: () => toast({ title: "Failed to create department", variant: "destructive" }),
    },
  });

  const updateDept = useUpdateDepartment({
    mutation: {
      onSuccess: () => { refresh(); setEditingDept(null); toast({ title: "Department updated" }); },
      onError: () => toast({ title: "Failed to update department", variant: "destructive" }),
    },
  });

  const deleteDept = useDeleteDepartment({
    mutation: {
      onSuccess: () => { refresh(); toast({ title: "Department deleted" }); },
      onError: () => toast({ title: "Failed to delete department", variant: "destructive" }),
    },
  });

  const handleCreate = (data: DeptForm) => {
    createDept.mutate({
      data: {
        name: data.name,
        description: data.description,
        dctAbbreviation: data.isSubDepartment ? undefined : (data.dctAbbreviation || undefined),
        parentId: data.isSubDepartment ? data.parentId : null,
        isAllDepartment: data.isSubDepartment ? false : !!data.isAllDepartment,
      },
    });
  };

  const handleUpdate = (data: DeptForm) => {
    if (!editingDept) return;
    updateDept.mutate({
      id: editingDept.id,
      data: {
        name: data.name,
        description: data.description,
        dctAbbreviation: data.isSubDepartment ? null : (data.dctAbbreviation || null),
        parentId: data.isSubDepartment ? data.parentId : null,
        isAllDepartment: data.isSubDepartment ? false : !!data.isAllDepartment,
      },
    });
  };

  const parentMap = new Map(departments.map((d) => [d.id, d.name]));

  return (
    <div className="space-y-8 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-brand-50 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
            <Building2 size={24} />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Departments</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Manage your organisation's departments and sub-departments
            </p>
          </div>
        </div>

        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button
              className="bg-brand-600 hover:bg-brand-700 text-white shadow-sm"
              data-testid="button-create-dept"
            >
              <Plus size={18} className="mr-2" />
              New Department
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[440px] border-slate-200 dark:border-slate-700">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">New Department</DialogTitle>
            </DialogHeader>
            <DeptFormFields
              onSubmit={handleCreate}
              isLoading={createDept.isPending}
              submitLabel="Create Department"
              allDepartments={departments}
            />
          </DialogContent>
        </Dialog>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-16 bg-slate-200 dark:bg-slate-700 animate-pulse rounded-xl border border-slate-100 dark:border-slate-700/50" />
          ))}
        </div>
      ) : departments.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-center py-28 bg-white dark:bg-slate-800 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700"
        >
          <div className="w-16 h-16 bg-brand-50 rounded-full flex items-center justify-center mx-auto mb-4 text-brand-400">
            <Building2 size={28} />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">No departments yet</h3>
          <p className="text-slate-500 dark:text-slate-400 font-medium text-sm max-w-xs mx-auto">
            Create your first department to start organising your work.
          </p>
          <Button
            className="mt-6 bg-brand-600 hover:bg-brand-700 text-white"
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus size={16} className="mr-2" />
            Create first department
          </Button>
        </motion.div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="grid grid-cols-[1fr_2fr_120px_120px_auto] items-center px-5 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/50 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
            <span>Name</span>
            <span>Description</span>
            <span>DCT Abbreviation</span>
            <span>DSO ID</span>
            <span className="text-right">Actions</span>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-700/50">
            <AnimatePresence>
              {hierarchy.map((parent) => (
                <>
                  <DeptRow
                    key={parent.id}
                    dept={parent}
                    onEdit={setEditingDept}
                    onDelete={(d) => deleteDept.mutate({ id: d.id })}
                  />
                  {parent.children.map((child) => (
                    <DeptRow
                      key={child.id}
                      dept={child}
                      isChild
                      parentName={parent.name}
                      onEdit={setEditingDept}
                      onDelete={(d) => deleteDept.mutate({ id: d.id })}
                    />
                  ))}
                </>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      )}

      {/* Edit dialog */}
      <Dialog open={!!editingDept} onOpenChange={(open) => !open && setEditingDept(null)}>
        <DialogContent className="sm:max-w-[440px] border-slate-200 dark:border-slate-700">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">Edit Department</DialogTitle>
          </DialogHeader>
          {editingDept && (
            <DeptFormFields
              key={editingDept.id}
              defaultValues={{
                name: editingDept.name,
                description: editingDept.description ?? "",
                dctAbbreviation: editingDept.dctAbbreviation ?? "",
                isSubDepartment: !!editingDept.parentId,
                isAllDepartment: !!editingDept.isAllDepartment,
                parentId: editingDept.parentId ?? null,
              }}
              onSubmit={handleUpdate}
              isLoading={updateDept.isPending}
              submitLabel="Save Changes"
              allDepartments={departments}
              editingId={editingDept.id}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
