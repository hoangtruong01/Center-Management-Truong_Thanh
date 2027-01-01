import api from "@/lib/api";
import type { LearningFields } from "./status";
import type { LearningEvent, PastClass, PastClassResult } from "./types";

const isMissing = (error: unknown) => (error as { response?: { status?: number } })?.response?.status === 404;

/** null: the server is an older one without this. Other failures are thrown. */
async function getOrNull<T>(url: string): Promise<T | null> {
  try {
    return (await api.get<T>(url)).data;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** A student's own status: what is kept from signing in can be old. */
export const fetchLearning = (userId: string) => getOrNull<LearningFields>(`/users/${userId}`);

/** Newest first, as the server gives it. */
export async function fetchHistory(userId: string): Promise<LearningEvent[] | null> {
  const data = await getOrNull<{ items?: LearningEvent[] }>(`/users/${userId}/learning-history`);
  return data && (Array.isArray(data.items) ? data.items : []);
}

/** Last class left first. */
export async function fetchPastClasses(userId: string): Promise<PastClass[] | null> {
  const data = await getOrNull<PastClass[]>(`/users/${userId}/past-classes`);
  const time = (c: PastClass) => new Date(c.leftAt ?? 0).getTime() || 0;
  return data && (Array.isArray(data) ? [...data].sort((a, b) => time(b) - time(a)) : []);
}

export const fetchPastClass = (userId: string, enrollmentId: string) =>
  getOrNull<PastClassResult>(`/users/${userId}/past-classes/${enrollmentId}`);
