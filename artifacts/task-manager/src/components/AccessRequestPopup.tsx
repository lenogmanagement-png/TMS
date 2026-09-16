import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useListDepartments, useGetCurrentAuthUser } from "@workspace/api-client-react";
import { useAuth } from "@workspace/replit-auth-web";
import { Building2, ChevronDown, Clock, CheckCircle2, XCircle, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";

type AccessRequestRecord = {
  id: string;
  userId: string;
  requestedDeptId: string | null;
  requestedSubDeptId: string | null;
  status: string;
  createdAt: string;
};

async function fetchMyRequest(): Promise<{ request: AccessRequestRecord | null }> {
  const res = await fetch("/api/access-requests/mine", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch request");
  return res.json();
}

async function submitRequest(body: { requestedDeptId: string; requestedSubDeptId?: string }) {
  const res = await fetch("/api/access-requests", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Failed to submit request");
  return json;
}

export function AccessRequestPopup() {
  const queryClient = useQueryClient();
  const { data: authData } = useGetCurrentAuthUser();
  const currentUser = authData?.user ?? null;
  const { logout } = useAuth();

  const { data: deptData } = useListDepartments();
  const allDepartments = deptData?.departments ?? [];
  const topLevelDepts = allDepartments.filter((d) => !d.parentId);

  const { data: myRequestData, isLoading: requestLoading } = useQuery({
    queryKey: ["access-request-mine"],
    queryFn: fetchMyRequest,
    enabled: !!currentUser && currentUser.role === "user" && !currentUser.parentDeptId,
  });

  const [selectedDeptId, setSelectedDeptId] = useState("");
  const [selectedSubDeptId, setSelectedSubDeptId] = useState("");
  const [dismissed, setDismissed] = useState(false);

  const mutation = useMutation({
    mutationFn: submitRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["access-request-mine"] });
    },
  });

  const myRequest = myRequestData?.request ?? null;

  const baseCondition =
    !!currentUser &&
    currentUser.role === "user" &&
    !currentUser.parentDeptId &&
    myRequest?.status !== "approved" &&
    !requestLoading;

  const shouldShowModal = baseCondition && !dismissed;
  const shouldShowBlur = baseCondition && dismissed && myRequest?.status === "pending";

  const subDepts = selectedDeptId
    ? allDepartments.filter((d) => d.parentId === selectedDeptId)
    : [];

  const statusState: "pending" | "rejected" | "form" =
    myRequest?.status === "pending"
      ? "pending"
      : myRequest?.status === "rejected"
      ? "rejected"
      : "form";

  if (shouldShowBlur) {
    return (
      <div className="fixed inset-0 z-[8000] backdrop-blur-md bg-white/30 dark:bg-black/40 flex items-end justify-center pb-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="pointer-events-auto flex items-center gap-3 bg-white/90 dark:bg-slate-800/95 border border-amber-200 dark:border-amber-700/60 shadow-lg rounded-2xl px-5 py-3"
        >
          <Clock size={16} className="text-amber-500 shrink-0" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Awaiting department approval — access will be granted once approved
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 ml-1 text-xs px-2"
            onClick={logout}
          >
            <LogOut size={13} className="mr-1" />
            Log Out
          </Button>
        </motion.div>
      </div>
    );
  }

  if (!shouldShowModal) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.2 }}
          className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden"
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-brand-50 to-brand-50 border-b border-slate-100 dark:border-slate-700/50 px-6 py-5 flex items-center gap-3">
            <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white shrink-0">
              <Building2 size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Department Access Request</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                Request access to your department to get started
              </p>
            </div>
          </div>

          <div className="px-6 py-5 space-y-4">
            {/* Pending state */}
            {statusState === "pending" && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 bg-amber-50 rounded-xl border border-amber-100">
                  <Clock size={18} className="text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-amber-800">Request submitted — pending approval</p>
                    <p className="text-xs text-amber-600 mt-0.5">
                      Your department access request is awaiting approval from an administrator. Access will be granted once approved.
                    </p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <Button
                    className="flex-1 bg-brand-600 hover:bg-brand-700 text-white"
                    onClick={() => setDismissed(true)}
                  >
                    Continue
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 gap-2"
                    onClick={logout}
                  >
                    <LogOut size={14} />
                    Log Out
                  </Button>
                </div>
              </div>
            )}

            {/* Rejected state */}
            {statusState === "rejected" && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 bg-red-50 rounded-xl border border-red-100">
                  <XCircle size={18} className="text-red-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-red-800">Request rejected</p>
                    <p className="text-xs text-red-600 mt-0.5">
                      Your previous request was rejected. You can submit a new request below.
                    </p>
                  </div>
                </div>

                {/* Re-submit form */}
                <DeptForm
                  topLevelDepts={topLevelDepts}
                  subDepts={subDepts}
                  selectedDeptId={selectedDeptId}
                  selectedSubDeptId={selectedSubDeptId}
                  onDeptChange={(v) => { setSelectedDeptId(v); setSelectedSubDeptId(""); }}
                  onSubDeptChange={setSelectedSubDeptId}
                  onSubmit={() => mutation.mutate({ requestedDeptId: selectedDeptId, requestedSubDeptId: selectedSubDeptId || undefined })}
                  isPending={mutation.isPending}
                  error={mutation.error?.message}
                />
              </div>
            )}

            {/* Form state */}
            {statusState === "form" && (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Select your department to request access. Sub-department is optional.
                </p>
                <DeptForm
                  topLevelDepts={topLevelDepts}
                  subDepts={subDepts}
                  selectedDeptId={selectedDeptId}
                  selectedSubDeptId={selectedSubDeptId}
                  onDeptChange={(v) => { setSelectedDeptId(v); setSelectedSubDeptId(""); }}
                  onSubDeptChange={setSelectedSubDeptId}
                  onSubmit={() => mutation.mutate({ requestedDeptId: selectedDeptId, requestedSubDeptId: selectedSubDeptId || undefined })}
                  isPending={mutation.isPending}
                  error={mutation.error?.message}
                />
              </div>
            )}

            {mutation.isSuccess && (
              <div className="flex items-center gap-2 text-sm text-brand-700 font-medium">
                <CheckCircle2 size={16} />
                Request submitted successfully
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

type Dept = { id: string; name: string; parentId?: string | null };

function DeptForm({
  topLevelDepts,
  subDepts,
  selectedDeptId,
  selectedSubDeptId,
  onDeptChange,
  onSubDeptChange,
  onSubmit,
  isPending,
  error,
}: {
  topLevelDepts: Dept[];
  subDepts: Dept[];
  selectedDeptId: string;
  selectedSubDeptId: string;
  onDeptChange: (v: string) => void;
  onSubDeptChange: (v: string) => void;
  onSubmit: () => void;
  isPending: boolean;
  error?: string;
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
          Department <span className="text-red-400">*</span>
        </label>
        <div className="relative">
          <select
            value={selectedDeptId}
            onChange={(e) => onDeptChange(e.target.value)}
            className="w-full appearance-none text-sm border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 pr-9 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
          >
            <option value="">Select a department…</option>
            {topLevelDepts.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
          Sub-department <span className="text-slate-400 font-normal normal-case">(optional)</span>
        </label>
        <div className="relative">
          <select
            value={selectedSubDeptId}
            onChange={(e) => onSubDeptChange(e.target.value)}
            disabled={!selectedDeptId || subDepts.length === 0}
            className="w-full appearance-none text-sm border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 pr-9 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <option value="">
              {!selectedDeptId
                ? "Select a department first"
                : subDepts.length === 0
                ? "No sub-departments available"
                : "No specific sub-department"}
            </option>
            {subDepts.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-600 font-medium">{error}</p>
      )}

      <Button
        className="w-full bg-brand-600 hover:bg-brand-700 text-white mt-1"
        onClick={onSubmit}
        disabled={!selectedDeptId || isPending}
      >
        {isPending ? "Submitting…" : "Submit Request"}
      </Button>
    </div>
  );
}
