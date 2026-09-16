import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, CheckSquare, ParkingCircle, Archive, Settings2, Building2, BarChart2, Users2, Network, Loader2, Target, CalendarDays } from "lucide-react";
import { Switch } from "@/components/ui/switch";

type AccessMatrix = Record<string, Record<string, boolean>>;

type SubSection = {
  key: string;
  label: string;
  icon: React.ElementType;
};

type SectionMeta = {
  key: string;
  label: string;
  icon: React.ElementType;
  children?: SubSection[];
};

const SECTION_META: SectionMeta[] = [
  { key: "dashboard",   label: "Dashboard",                            icon: LayoutDashboard },
  { key: "master_list", label: "Master List",                          icon: CheckSquare },
  { key: "parking_lot", label: "Parking Lot",                          icon: ParkingCircle },
  { key: "archive",     label: "Archive",                              icon: Archive },
  { key: "settings",    label: "Settings",                             icon: Settings2 },
  { key: "parameters",  label: "Parameters",                           icon: Building2 },
  {
    key: "management",
    label: "Management",
    icon: BarChart2,
    children: [
      { key: "management",      label: "Goals",           icon: Target },
      { key: "meeting_tracker", label: "Meeting Tracker", icon: CalendarDays },
    ],
  },
  { key: "dct",         label: "DCT (Department Collaborative Tasks)", icon: Users2 },
  { key: "org_chart",   label: "Org Chart",                            icon: Network },
];

async function fetchAccessMatrix(): Promise<AccessMatrix> {
  const res = await fetch("/api/role-access", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch access config");
  return res.json();
}

async function patchAccess(role: string, section: string, enabled: boolean): Promise<void> {
  const res = await fetch("/api/role-access", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ role, section, enabled }),
  });
  if (!res.ok) throw new Error("Failed to update access");
}

export function AccessRightsCard({ role }: { role: string }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);

  const { data: matrix, isLoading } = useQuery<AccessMatrix>({
    queryKey: ["role-access"],
    queryFn: fetchAccessMatrix,
  });

  async function toggle(section: string, newValue: boolean) {
    const key = `${role}:${section}`;
    setSaving(key);
    try {
      await patchAccess(role, section, newValue);
      queryClient.setQueryData<AccessMatrix>(["role-access"], (old) => {
        if (!old) return old;
        return {
          ...old,
          [role]: { ...(old[role] ?? {}), [section]: newValue },
        };
      });
    } finally {
      setSaving(null);
    }
  }

  const access = matrix?.[role] ?? {};

  function SectionRow({ sectionKey, label, Icon, indent = false }: { sectionKey: string; label: string; Icon: React.ElementType; indent?: boolean }) {
    const enabled = access[sectionKey] ?? false;
    const isSaving = saving === `${role}:${sectionKey}`;
    return (
      <div
        className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
          enabled
            ? "border-green-100 bg-green-50"
            : "border-slate-100 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900"
        } ${indent ? "ml-4" : ""}`}
      >
        <div
          className={`flex-shrink-0 w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
            enabled ? "bg-green-100 text-green-600" : "bg-slate-100 dark:bg-slate-800 text-slate-300"
          }`}
        >
          {isSaving ? <Loader2 size={13} className="animate-spin" /> : <Icon size={14} />}
        </div>
        <span
          className={`text-xs font-medium flex-1 transition-colors ${
            enabled ? "text-slate-700 dark:text-slate-300" : "text-slate-400"
          }`}
        >
          {label}
        </span>
        <Switch
          checked={enabled}
          disabled={isSaving || isLoading}
          onCheckedChange={(val) => toggle(sectionKey, val)}
          className="data-[state=checked]:bg-green-500"
        />
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Access Rights</h2>
        {isLoading && <Loader2 size={13} className="animate-spin text-slate-300" />}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {SECTION_META.map(({ key, label, icon: Icon, children }) => {
          if (children) {
            return (
              <div key={key} className="sm:col-span-2 flex flex-col gap-1.5">
                {/* Parent header */}
                <div className="flex items-center gap-2 px-1 pt-1">
                  <Icon size={13} className="text-slate-400" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</span>
                  <div className="flex-1 h-px bg-slate-100 dark:bg-slate-700" />
                </div>
                {/* Children grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-4">
                  {children.map(({ key: childKey, label: childLabel, icon: ChildIcon }) => (
                    <SectionRow
                      key={childKey}
                      sectionKey={childKey}
                      label={childLabel}
                      Icon={ChildIcon}
                    />
                  ))}
                </div>
              </div>
            );
          }
          return (
            <SectionRow key={key} sectionKey={key} label={label} Icon={Icon} />
          );
        })}
      </div>
    </div>
  );
}
