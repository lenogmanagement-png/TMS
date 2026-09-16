import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

type SnapshotMap = Record<string, Record<string, number>>; // monthKey -> deptKey -> progress

export type ProgressSnapshotSection = "sg" | "dso" | "okr";

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function prevMonthKey(date: Date): string {
  return monthKey(new Date(date.getFullYear(), date.getMonth() - 1, 1));
}

async function fetchSnapshots(section: ProgressSnapshotSection): Promise<SnapshotMap> {
  const res = await fetch(`/api/progress-snapshots/${section}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch progress snapshots");
  return res.json();
}

async function saveSnapshots(
  section: ProgressSnapshotSection,
  monthKeyStr: string,
  items: { deptKey: string; progress: number }[],
): Promise<void> {
  await fetch(`/api/progress-snapshots/${section}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ monthKey: monthKeyStr, items }),
  });
}

/**
 * Tracks month-over-month progress per department for a given section (DSO/OKR).
 * Continuously freezes the current month's live progress values, so that once the
 * calendar rolls over, last month's final values are available for comparison.
 *
 * e.g. Finance was 10% last month, is 12% this month → delta = +2 (2% increase).
 */
export function useProgressSnapshots(
  section: ProgressSnapshotSection,
  items: { department: string; progress: number }[],
  /**
   * Optional true, audit-trail-reconstructed values for last month (as opposed to
   * `items`, which is always the current live/ongoing month). When provided, these
   * overwrite last month's snapshot with the exact end-of-month value instead of
   * leaving whatever was captured live the last time someone viewed the page.
   * Pass null/undefined when reconstruction isn't trustworthy yet (e.g. the audit
   * trail didn't cover the full month) — the existing live-captured value is left as-is.
   */
  reconstructedPrevMonthItems?: { department: string; progress: number }[] | null,
) {
  const queryClient = useQueryClient();

  const { data: snapshots } = useQuery<SnapshotMap>({
    queryKey: ["progress-snapshots", section],
    queryFn: () => fetchSnapshots(section),
    staleTime: 30_000,
  });

  const now = new Date();
  const curKey = monthKey(now);
  const lastKey = prevMonthKey(now);

  const lastSavedRef = useRef<string>("");
  useEffect(() => {
    if (items.length === 0) return;
    const payload = items.map((i) => ({ deptKey: i.department, progress: i.progress }));
    const serialized = `${curKey}:${JSON.stringify(payload)}`;
    if (serialized === lastSavedRef.current) return;
    lastSavedRef.current = serialized;
    saveSnapshots(section, curKey, payload).then(() => {
      queryClient.setQueryData<SnapshotMap>(["progress-snapshots", section], (old) => ({
        ...(old ?? {}),
        [curKey]: { ...(old?.[curKey] ?? {}), ...Object.fromEntries(payload.map((p) => [p.deptKey, p.progress])) },
      }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(items), section, curKey]);

  const lastReconstructedRef = useRef<string>("");
  useEffect(() => {
    if (!reconstructedPrevMonthItems || reconstructedPrevMonthItems.length === 0) return;
    const payload = reconstructedPrevMonthItems.map((i) => ({ deptKey: i.department, progress: i.progress }));
    const serialized = `${lastKey}:${JSON.stringify(payload)}`;
    if (serialized === lastReconstructedRef.current) return;
    lastReconstructedRef.current = serialized;
    saveSnapshots(section, lastKey, payload).then(() => {
      queryClient.setQueryData<SnapshotMap>(["progress-snapshots", section], (old) => ({
        ...(old ?? {}),
        [lastKey]: { ...(old?.[lastKey] ?? {}), ...Object.fromEntries(payload.map((p) => [p.deptKey, p.progress])) },
      }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(reconstructedPrevMonthItems), section, lastKey]);

  /** Returns the % change vs. last month, or null if no prior-month data exists yet. */
  function deltaFor(department: string, currentProgress: number): number | null {
    const lastMonthValue = snapshots?.[lastKey]?.[department];
    if (lastMonthValue === undefined) return null;
    return Math.round((currentProgress - lastMonthValue) * 10) / 10;
  }

  return { deltaFor };
}
