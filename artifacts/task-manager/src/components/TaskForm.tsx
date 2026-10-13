import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import type { Department } from "@workspace/api-client-react";

export type UserOption = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profileImageUrl?: string | null;
  parentDeptId?: string | null;
  subDeptId?: string | null;
  isAllDeptUser?: boolean;
};

const taskSchema = z.object({
  title: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  status: z.enum(["todo", "in_progress", "done", "parking_lot"]),
  priority: z.enum(["low", "medium", "high"]),
  dueDate: z.string().optional().nullable(),
  estimatedHours: z.number()
    .min(0.01, "Enter at least 0.01 hours")
    .max(999999.99, "Enter no more than 999999.99 hours")
    .multipleOf(0.01, "Use at most two decimal places")
    .nullable().optional(),
  departmentId: z.string().nullable().optional(),
  picUserId: z.string().nullable().optional(),
});

const taskSchemaWithTitle = taskSchema.extend({
  title: z.string().min(1, "Title is required"),
});

const taskSchemaRequiredDesc = taskSchema.extend({
  description: z.string().min(1, "Description is required"),
});

const taskSchemaWithTitleAndDesc = taskSchemaWithTitle.extend({
  description: z.string().min(1, "Description is required"),
});

export type TaskFormValues = z.infer<typeof taskSchema>;

interface TaskFormProps {
  defaultValues?: Partial<TaskFormValues>;
  onSubmit: (data: TaskFormValues) => void;
  isLoading?: boolean;
  /** Pass the FULL department list (all levels) to enable Department + Sub-Department pickers */
  departments?: Department[];
  /** Users to populate the PIC dropdown; filtered by dept externally or handled inside based on selection */
  users?: UserOption[];
  hideDueDate?: boolean;
  hideTitle?: boolean;
  /** When true, hides the Department and Sub-Department selects (value still submitted from defaultValues) */
  hideDepartment?: boolean;
  /** When true, hides the Assignee / PIC field */
  hidePic?: boolean;
  /** When true, hides the Priority field */
  hidePriority?: boolean;
  /** When set, the parent department is locked to this ID and cannot be changed */
  lockedParentId?: string | null;
  /** When true, the Department select is rendered disabled regardless of lockedParentId */
  disableDepartment?: boolean;
  /** When true, hides the "No department" option in the Department select */
  hideNoDepartment?: boolean;
  /** Current OKR ID assigned to this task */
  okrId?: string | null;
  /** Available OKR IDs to choose from (filtered by user's dept) */
  okrIds?: string[];
  /** Called when the user selects a different OKR ID */
  onOkrChange?: (id: string) => void;
  /** Current weightage value (0–100) for the task under its linked OKR */
  weightage?: string;
  /** Called when the user changes the weightage input */
  onWeightageChange?: (val: string) => void;
  /** Sum of weightages already allocated to other tasks under the selected OKR (0–100) */
  okrUsedWeightage?: number;
  /** When true, Description field is required */
  requireDescription?: boolean;
  /** When true, Department field is required */
  requireDepartment?: boolean;
}

export function TaskForm({ defaultValues, onSubmit, isLoading, departments, users, hideDueDate, hideTitle, hideDepartment, hidePic, hidePriority, lockedParentId, disableDepartment, hideNoDepartment, okrId, okrIds, onOkrChange, weightage, onWeightageChange, okrUsedWeightage, requireDescription, requireDepartment }: TaskFormProps) {
  const showDepartment = Array.isArray(departments);

  const topLevel = showDepartment ? departments!.filter((d) => !d.parentId) : [];

  const [selectedParentId, setSelectedParentId] = useState<string | null>(() => {
    if (lockedParentId) return lockedParentId;
    if (!defaultValues?.departmentId || !showDepartment) return null;
    const dept = departments!.find((d) => d.id === defaultValues.departmentId);
    return dept?.parentId ? dept.parentId : (dept?.id ?? null);
  });

  const [selectedSubId, setSelectedSubId] = useState<string | null>(() => {
    if (!defaultValues?.departmentId || !showDepartment) return null;
    const dept = departments!.find((d) => d.id === defaultValues.departmentId);
    return dept?.parentId ? dept.id : null;
  });

  const subDepartments = showDepartment && selectedParentId
    ? departments!.filter((d) => d.parentId === selectedParentId)
    : [];

  const effectiveDeptId = selectedSubId ?? selectedParentId ?? null;

  const deptMap = new Map(showDepartment ? departments!.map((d) => [d.id, d]) : []);

  const picUsers: UserOption[] = (users ?? []).filter((u) => {
    if (!effectiveDeptId) return true;
    if (u.isAllDeptUser) return true;
    const dept = deptMap.get(effectiveDeptId);
    const effectiveParentId = dept?.parentId ?? effectiveDeptId;
    return (
      !u.parentDeptId ||
      u.parentDeptId === effectiveParentId ||
      u.parentDeptId === effectiveDeptId ||
      u.subDeptId === effectiveDeptId
    );
  });

  const resolverSchema = hideTitle
    ? (requireDescription ? taskSchemaRequiredDesc : taskSchema)
    : (requireDescription ? taskSchemaWithTitleAndDesc : taskSchemaWithTitle);

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(resolverSchema),
    defaultValues: {
      title: defaultValues?.title || "",
      description: defaultValues?.description || "",
      status: defaultValues?.status || "todo",
      priority: defaultValues?.priority || "medium",
      dueDate: defaultValues?.dueDate ? new Date(defaultValues.dueDate).toISOString().split("T")[0] : "",
      estimatedHours: defaultValues?.estimatedHours ?? null,
      departmentId: defaultValues?.departmentId ?? null,
      picUserId: defaultValues?.picUserId ?? null,
    },
  });

  const [deptError, setDeptError] = useState<string>("");

  const handleSubmit = (data: TaskFormValues) => {
    const dept = selectedSubId ?? selectedParentId ?? null;
    if (requireDepartment && !dept) {
      setDeptError("Department is required");
      return;
    }
    setDeptError("");
    onSubmit({
      ...data,
      dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : (defaultValues?.dueDate ? null : undefined),
      departmentId: dept,
    } as TaskFormValues);
  };

  const handleParentChange = (val: string) => {
    const newParent = val === "__none__" ? null : val;
    setSelectedParentId(newParent);
    setSelectedSubId(null);
    form.setValue("picUserId", null);
    if (requireDepartment && newParent) setDeptError("");
    onOkrChange?.("");
    onWeightageChange?.("");
  };

  const handleSubChange = (val: string) => {
    setSelectedSubId(val === "__none__" ? null : val);
    form.setValue("picUserId", null);
  };

  const showPic = showDepartment && Array.isArray(users);

  const isWeightageOverLimit =
    !!okrId &&
    okrUsedWeightage !== undefined &&
    (okrUsedWeightage + (Number(weightage) || 0)) > 100;

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5">
        {!hideTitle && (
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Title</FormLabel>
                <FormControl>
                  <Input
                    placeholder="What needs to be done?"
                    className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                    data-testid="input-title"
                    {...field}
                    value={field.value ?? ""}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-slate-700 dark:text-slate-300">
                Description{requireDescription && <span className="text-red-500 ml-0.5">*</span>}
              </FormLabel>
              <FormControl>
                <Textarea
                  placeholder="Add details..."
                  className="resize-none h-24 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  data-testid="input-description"
                  {...field}
                  value={field.value || ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Department + Sub-Department row */}
        {showDepartment && !hideDepartment && (
          <div className="grid grid-cols-2 gap-4">
            {/* Department */}
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300 text-sm font-medium">
                Department{requireDepartment && <span className="text-red-500 ml-0.5">*</span>}
              </Label>
              <Select
                value={selectedParentId ?? "__none__"}
                onValueChange={handleParentChange}
                disabled={!!lockedParentId || !!disableDepartment}
              >
                <SelectTrigger className={`border-slate-200 dark:border-slate-700 ${deptError ? "border-red-400 ring-1 ring-red-300" : ""} ${(lockedParentId || disableDepartment) ? "bg-slate-100 dark:bg-slate-800 opacity-70 cursor-not-allowed" : "bg-slate-50 dark:bg-slate-900"}`} data-testid="select-department">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  {!lockedParentId && !disableDepartment && !hideNoDepartment && (
                    <SelectItem value="__none__">
                      <span className="text-slate-400">No department</span>
                    </SelectItem>
                  )}
                  {topLevel.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {deptError && <p className="text-xs text-red-500">{deptError}</p>}
            </div>

            {/* Sub-Department */}
            <div className="space-y-1.5">
              <Label
                className={`text-sm font-medium transition-colors ${
                  subDepartments.length > 0 ? "text-slate-700 dark:text-slate-300" : "text-slate-300"
                }`}
              >
                Sub-Department
              </Label>
              <Select
                value={selectedSubId ?? "__none__"}
                onValueChange={handleSubChange}
                disabled={subDepartments.length === 0}
              >
                <SelectTrigger
                  className={`border-slate-200 dark:border-slate-700 transition-colors ${
                    subDepartments.length === 0
                      ? "bg-slate-50 dark:bg-slate-900 opacity-50 cursor-not-allowed"
                      : "bg-slate-50 dark:bg-slate-900"
                  }`}
                  data-testid="select-sub-department"
                >
                  <SelectValue
                    placeholder={
                      !selectedParentId
                        ? "Select dept first"
                        : subDepartments.length === 0
                          ? "No sub-departments"
                          : "Optional"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    <span className="text-slate-400">None</span>
                  </SelectItem>
                  {subDepartments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {!showDepartment && !hidePriority && (
          <FormField
            control={form.control}
            name="priority"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Priority</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" data-testid="select-priority">
                      <SelectValue placeholder="Select priority" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {/* OKR ID + Weightage row — shown when okrIds prop is provided */}
        {Array.isArray(okrIds) && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-slate-700 dark:text-slate-300 text-sm font-medium">OKR ID</Label>
              <Select
                value={okrId ?? "__none__"}
                onValueChange={(val) => {
                  onOkrChange?.(val === "__none__" ? "" : val);
                  if (val === "__none__") onWeightageChange?.("");
                }}
              >
                <SelectTrigger className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700">
                  <SelectValue placeholder="Link to an OKR" />
                </SelectTrigger>
                <SelectContent className="max-h-72 overflow-y-auto">
                  <SelectItem value="__none__">
                    <span className="text-slate-400">None</span>
                  </SelectItem>
                  {(() => {
                    const parentAbbr = selectedParentId
                      ? (deptMap.get(selectedParentId)?.dctAbbreviation ?? "").trim().toUpperCase()
                      : "";
                    const filtered = parentAbbr
                      ? okrIds.filter((id) => id.toUpperCase().startsWith(parentAbbr + "-OKR-"))
                      : okrIds;
                    if (filtered.length === 0) {
                      return (
                        <div className="px-2 py-1.5 text-xs text-slate-400 italic">
                          {parentAbbr ? `No OKRs for ${parentAbbr}` : "No OKRs available"}
                        </div>
                      );
                    }
                    const grouped: Record<string, string[]> = {};
                    for (const id of filtered) {
                      const dept = id.split("-OKR-")[0] ?? id;
                      if (!grouped[dept]) grouped[dept] = [];
                      grouped[dept].push(id);
                    }
                    return Object.keys(grouped).sort().map((dept) => (
                      <SelectGroup key={dept}>
                        <SelectLabel className="text-[10px] font-bold tracking-wider text-slate-400 uppercase px-2 py-1">{dept}</SelectLabel>
                        {grouped[dept].map((id) => (
                          <SelectItem key={id} value={id} className="font-mono pl-4">{id}</SelectItem>
                        ))}
                      </SelectGroup>
                    ));
                  })()}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className={`text-sm font-medium transition-colors ${okrId ? "text-slate-700 dark:text-slate-300" : "text-slate-300"}`}>
                Weightage (%)
              </Label>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!okrId}
                  value={weightage ?? ""}
                  onChange={(e) => onWeightageChange?.(e.target.value)}
                  placeholder="0"
                  className={`w-full rounded-md border px-3 py-2 pr-8 text-sm outline-none transition-colors
                    focus:ring-1 focus:ring-brand-400 border-slate-200 dark:border-slate-700
                    ${okrId ? "bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100" : "bg-slate-50 dark:bg-slate-900 opacity-50 cursor-not-allowed text-slate-400"}`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
              </div>
            </div>
          </div>
        )}

        {/* Weightage meter bar — shown when OKR is selected and okrUsedWeightage is provided */}
        {okrId && okrUsedWeightage !== undefined && (() => {
          const used = Math.min(okrUsedWeightage, 100);
          const input = Math.min(Math.max(Number(weightage) || 0, 0), 100);
          const total = used + input;
          const overLimit = total > 100;
          const balance = Math.max(100 - total, 0);
          const usedPct = Math.min(used, 100);
          const inputPct = Math.min(input, 100 - usedPct);
          return (
            <div className="space-y-1.5 -mt-2">
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-brand-500 transition-all duration-200 rounded-l-full"
                  style={{ width: `${usedPct}%` }}
                />
                <div
                  className={`h-full transition-all duration-200 ${overLimit ? "bg-red-400" : "bg-amber-400"}`}
                  style={{ width: `${inputPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <span className="inline-block w-2 h-2 rounded-sm bg-brand-500" />
                  Utilized <span className="font-semibold text-slate-700 dark:text-slate-300">{used}%</span>
                </span>
                <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <span className={`inline-block w-2 h-2 rounded-sm ${overLimit ? "bg-red-400" : "bg-amber-400"}`} />
                  Input <span className={`font-semibold ${overLimit ? "text-red-500" : "text-slate-700 dark:text-slate-300"}`}>{input}%</span>
                </span>
                <span className={`font-semibold ${overLimit ? "text-red-500" : "text-slate-500 dark:text-slate-400"}`}>
                  {overLimit ? `Over by ${total - 100}%` : `Balance ${balance}%`}
                </span>
              </div>
            </div>
          );
        })()}

        {/* PIC field — shown when departments + users are provided */}
        {showPic && !hidePic && (
          <FormField
            control={form.control}
            name="picUserId"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Assignee</FormLabel>
                <Select
                  value={field.value ?? "__none__"}
                  onValueChange={(val) => field.onChange(val === "__none__" ? null : val)}
                  disabled={!effectiveDeptId || picUsers.length === 0}
                >
                  <FormControl>
                    <SelectTrigger
                      className={`border-slate-200 dark:border-slate-700 ${(!effectiveDeptId || picUsers.length === 0) ? "bg-slate-50 dark:bg-slate-900 opacity-50 cursor-not-allowed" : "bg-slate-50 dark:bg-slate-900"}`}
                      data-testid="select-pic"
                    >
                      <SelectValue
                        placeholder={
                          !effectiveDeptId
                            ? "Select department first"
                            : picUsers.length === 0
                              ? "No users in department"
                              : "Select PIC"
                        }
                      />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="max-h-[272px] overflow-y-auto">
                    <SelectItem value="__none__">
                      <span className="text-slate-400">None</span>
                    </SelectItem>
                    {picUsers.map((u) => {
                      const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id;
                      return (
                        <SelectItem key={u.id} value={u.id}>
                          {name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {/* Priority — separate row when department pickers are shown */}
        {showDepartment && !hidePriority && (
          <FormField
            control={form.control}
            name="priority"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Priority</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700" data-testid="select-priority">
                      <SelectValue placeholder="Select priority" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {!hideDueDate && (
          <FormField
            control={form.control}
            name="dueDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Due Date (Optional)</FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                    data-testid="input-due-date"
                    {...field}
                    value={field.value || ""}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {!hideDueDate && (
          <FormField
            control={form.control}
            name="estimatedHours"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-slate-700 dark:text-slate-300">Total estimated hours (Optional)</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min="0.01"
                    max="999999.99"
                    step="0.01"
                    className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                    data-testid="input-estimated-hours"
                    {...field}
                    value={field.value ?? ""}
                    onChange={(event) => field.onChange(event.target.value === "" ? null : event.target.valueAsNumber)}
                  />
                </FormControl>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Total time to complete this task. The workload dashboard spreads these hours across registration through the due date, including both dates. Add a due date to include this task in daily hours.
                </p>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <div className="pt-2 space-y-2">
          {isWeightageOverLimit && (
            <p className="text-xs text-red-500 text-center">
              Total weightage exceeds 100%. Please reduce the Weightage (%) value before saving.
            </p>
          )}
          <Button
            type="submit"
            className="w-full bg-brand-600 hover:bg-brand-700 text-white"
            disabled={isLoading || isWeightageOverLimit}
            data-testid="button-submit-task"
          >
            {isLoading ? "Saving..." : "Save Task"}
          </Button>
        </div>
      </form>
    </Form>
  );
}
