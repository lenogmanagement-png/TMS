import { useState } from "react";
import { Link2 } from "lucide-react";
import { useAuth } from "@workspace/replit-auth-web";
import { Button } from "@/components/ui/button";

type TestResult =
  | { ok: true; issuer: string; system: { id: string; name: string }; time: string }
  | { ok: false; stage: string; httpStatus?: number; error: string; message: string };

// Super Admin check of the Lenog ⇄ TMS data connection (TMS → Lenog direction).
// The server fetches the Lenog token; only the outcome comes back here.
export function LenogIntegrationCard() {
  const { user } = useAuth();
  const [result, setResult] = useState<TestResult | null>(null);
  const [running, setRunning] = useState(false);

  if (user?.role !== "super_admin") return null;

  async function runTest() {
    setRunning(true);
    try {
      const res = await fetch("/api/lenog-integration/test", { method: "POST", credentials: "include" });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      setResult(await res.json());
    } catch (err) {
      setResult({ ok: false, stage: "request", error: "request_failed", message: err instanceof Error ? err.message : "Request failed" });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-sky-100 rounded-lg text-sky-600"><Link2 size={18} /></div>
          <div>
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Lenog data connection</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Checks that TMS can authenticate to Lenog. No data is exchanged.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={runTest} disabled={running}>
          {running ? "Testing…" : "Test TMS → Lenog"}
        </Button>
      </div>
      {result && (
        result.ok ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">
            Connected to {result.system.name || "Lenog"} ({result.issuer}) at {result.time}.
          </p>
        ) : (
          <p className="text-sm text-red-700 dark:text-red-400">
            {result.message} <span className="text-xs text-slate-500">[{result.error}{result.httpStatus ? `, HTTP ${result.httpStatus}` : ""}]</span>
          </p>
        )
      )}
    </div>
  );
}
