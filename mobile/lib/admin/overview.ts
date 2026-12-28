import api from "@/lib/api";

/**
 * GET /admin/stats/overview (BE admin-stats, admin only, optional branchId).
 * Replaces counting full /users lists on the admin home. Any number the API
 * does not return stays undefined and is shown as "—" (no client-side guess).
 */
export interface AdminOverview {
  studentsTotal?: number;
  /** e.g. "+12% so với tháng trước" (new students vs last month) */
  studentsTrend?: string;
  teachersTotal?: number;
  teachersActive?: number;
  classesTotal?: number;
  classesActive?: number;
  revenueThisMonth?: number;
}

const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

export function parseAdminOverview(data: any): AdminOverview {
  const o = data?.overview ?? {};
  return {
    studentsTotal: num(o.students?.total),
    studentsTrend: text(o.students?.trend),
    teachersTotal: num(o.teachers?.total),
    teachersActive: num(o.teachers?.active),
    classesTotal: num(o.classes?.total),
    classesActive: num(o.classes?.active),
    revenueThisMonth: num(o.revenue?.thisMonth),
  };
}

export async function fetchAdminOverview(branchId?: string): Promise<AdminOverview> {
  const res = await api.get("/admin/stats/overview", {
    params: branchId ? { branchId } : undefined,
  });
  return parseAdminOverview(res.data);
}

export const countText = (n: number | undefined) =>
  typeof n === "number" ? n.toString() : "—";
