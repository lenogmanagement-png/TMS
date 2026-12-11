/** The learner's own finished lessons. The one thing the tutorial saves. */
export interface LessonProgress {
  lessonId: string;
  completedAt: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

/**
 * Never trusts the answer's shape: a server without the progress route yet
 * (frontend published first) or a proxy page must not break the app, it only
 * means no lesson counts as finished.
 */
export async function fetchTutorialProgress(): Promise<LessonProgress[]> {
  const rows = await request<unknown>("/api/tutorial/progress");
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (r): r is LessonProgress => !!r && typeof r === "object" && typeof (r as LessonProgress).lessonId === "string",
  );
}

export function markLessonComplete(lessonId: string): Promise<LessonProgress> {
  return request<LessonProgress>("/api/tutorial/progress", {
    method: "POST",
    body: JSON.stringify({ lessonId }),
  });
}
