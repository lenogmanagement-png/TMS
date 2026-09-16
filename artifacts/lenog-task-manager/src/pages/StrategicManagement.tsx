import { useState, useEffect } from "react";
import StrategicGoal from "@/pages/StrategicGoal";
import DSO from "@/pages/DSO";
import OKR from "@/pages/OKR";
import ActionPlan from "@/pages/ActionPlan";
import { loadAllStrategicData } from "@/lib/strategic-storage";

type TabId = "strategic-goal" | "dso" | "okr" | "ap";

const TABS: { id: TabId; label: string }[] = [
  { id: "strategic-goal", label: "SG" },
  { id: "dso", label: "DSO" },
  { id: "okr", label: "OKR" },
  { id: "ap", label: "AP" },
];

const STRATEGIC_KEYS = ["sg_rows", "dso_rows", "okr_rows", "ap_rows", "task_okr_map", "master_list_weightage_map"];

export default function StrategicManagement() {
  const [activeTab, setActiveTab] = useState<TabId>("strategic-goal");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    loadAllStrategicData()
      .then((data) => {
        for (const key of STRATEGIC_KEYS) {
          if (key in data && data[key] != null) {
            localStorage.setItem(key, JSON.stringify(data[key]));
          }
        }
      })
      .catch(() => {})
      .finally(() => setHydrated(true));
  }, []);

  if (!hydrated) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400 text-sm">
        Loading…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 h-[34px]">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={[
              "inline-flex items-center justify-center w-[60px] h-full px-2 text-[11px] rounded-md border-none cursor-pointer outline-none transition-[background-color,color,box-shadow] duration-150",
              activeTab === id
                ? "bg-white dark:bg-slate-700 text-brand-700 dark:text-brand-400 font-medium shadow-sm"
                : "bg-transparent text-slate-500 dark:text-slate-400 font-normal",
            ].join(" ")}
          >
            {label}
          </button>
        ))}
      </div>

      <div style={{ display: activeTab === "strategic-goal" ? "block" : "none" }}>
        <StrategicGoal />
      </div>
      <div style={{ display: activeTab === "dso" ? "block" : "none" }}>
        <DSO />
      </div>
      <div style={{ display: activeTab === "okr" ? "block" : "none" }}>
        <OKR />
      </div>
      <div style={{ display: activeTab === "ap" ? "block" : "none" }}>
        <ActionPlan />
      </div>
    </div>
  );
}
