const BASE = import.meta.env.BASE_URL ?? "/";

export type ApProgressChange = { rowId: string; apId: string; oldProgress: number; newProgress: number };

export type ApProgressHistoryEntry = {
  id: number;
  rowId: string;
  apId: string;
  oldProgress: number;
  newProgress: number;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string;
};

/** Fire-and-forget: appends one or more immutable audit rows for AP Progress (%) edits. */
export function logApProgressChanges(entries: ApProgressChange[]): void {
  if (entries.length === 0) return;
  fetch(`${BASE}api/ap-progress-history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries }),
    credentials: "include",
  }).catch(() => {
    // Best-effort: if this fails (offline, etc.) the edit itself still saved via
    // saveStrategicData's own retry queue — only the audit trail entry is lost.
  });
}

export async function fetchApProgressHistory(rowId: string): Promise<ApProgressHistoryEntry[]> {
  try {
    const res = await fetch(`${BASE}api/ap-progress-history/${encodeURIComponent(rowId)}`, { credentials: "include" });
    if (!res.ok) return [];
    return (await res.json()) as ApProgressHistoryEntry[];
  } catch {
    return [];
  }
}

/** Fetches the full audit trail across every AP row. Used to reconstruct historical progress. */
export async function fetchAllApProgressHistory(): Promise<ApProgressHistoryEntry[]> {
  try {
    const res = await fetch(`${BASE}api/ap-progress-history`, { credentials: "include" });
    if (!res.ok) return [];
    return (await res.json()) as ApProgressHistoryEntry[];
  } catch {
    return [];
  }
}

/**
 * The earliest timestamp the audit trail has any record of — i.e. when logging began.
 * Returns null if nothing has ever been logged yet.
 *
 * A calendar month can only be trusted as a *complete* historical reconstruction if the
 * audit trail was already running before that month started. Otherwise some edits inside
 * that month happened "in the dark" (before logging existed) and a row with zero recorded
 * changes could either mean "never changed" or "changed before we were watching" — those
 * are indistinguishable, so the whole month must be treated as unreliable.
 */
export function auditCoverageStart(history: ApProgressHistoryEntry[]): Date | null {
  if (history.length === 0) return null;
  return history.reduce<Date>((min, e) => {
    const d = new Date(e.changedAt);
    return d < min ? d : min;
  }, new Date(history[0]!.changedAt));
}

/** True once the audit trail has been continuously running since before `monthStart`. */
export function isMonthFullyAudited(history: ApProgressHistoryEntry[], monthStart: Date): boolean {
  const start = auditCoverageStart(history);
  return start !== null && start.getTime() <= monthStart.getTime();
}

/**
 * Reconstructs what a single AP row's progress was at a given point in time, from its
 * audit trail entries. Callers must only trust this when `isMonthFullyAudited` holds for
 * the containing month — otherwise "no entries" can't be distinguished from "changed
 * before logging started".
 */
export function reconstructProgressAsOf(
  rowId: string,
  currentProgress: number,
  history: ApProgressHistoryEntry[],
  asOf: Date,
): number {
  const entries = history
    .filter((e) => e.rowId === rowId)
    .sort((a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime());
  if (entries.length === 0) return currentProgress; // never changed since logging began
  const asOfMs = asOf.getTime();
  let value = entries[0]!.oldProgress; // value before the earliest recorded change
  for (const e of entries) {
    if (new Date(e.changedAt).getTime() <= asOfMs) value = e.newProgress;
    else break;
  }
  return value;
}

/** Applies reconstructProgressAsOf across a whole set of AP rows, keyed by row `id`. */
export function reconstructApRowsAsOf<T extends { id: string; progress: number }>(
  rows: T[],
  history: ApProgressHistoryEntry[],
  asOf: Date,
): T[] {
  return rows.map((r) => ({ ...r, progress: reconstructProgressAsOf(r.id, r.progress, history, asOf) }));
}

/** Start of the previous calendar month, e.g. called on Aug 27 returns Jul 1 00:00:00. */
export function startOfPrevMonth(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
}

/** End of the previous calendar month (last instant of its last day). */
export function endOfPrevMonth(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
}
