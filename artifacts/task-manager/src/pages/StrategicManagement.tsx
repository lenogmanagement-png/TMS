import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import StrategicGoal from "@/pages/StrategicGoal";
import DSO from "@/pages/DSO";
import OKR from "@/pages/OKR";
import ActionPlan from "@/pages/ActionPlan";
import { loadAllStrategicData } from "@/lib/strategic-storage";

type TabId = "strategic-goal" | "dso" | "okr" | "ap";

const STRATEGIC_KEYS = ["sg_rows", "dso_rows", "okr_rows", "ap_rows", "task_okr_map", "master_list_weightage_map"];

export default function StrategicManagement() {
  const [location] = useLocation();
  const activeTab: TabId = location.endsWith("/dso") ? "dso"
    : location.endsWith("/okr") ? "okr"
    : location.endsWith("/action-plan") ? "ap"
    : "strategic-goal";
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
