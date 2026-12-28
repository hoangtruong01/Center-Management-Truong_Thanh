import { colors } from "@/lib/theme/colors";

/**
 * Branch label on an evaluation period card (admin).
 *
 * branchId may come populated ({ _id, name }), as a bare id string (not
 * populated), or empty (the period covers every branch).
 */
export const ALL_BRANCHES = "Tất cả cơ sở";
export const UNKNOWN_BRANCH = "Cơ sở không còn trong danh sách";

export const NO_CLASS_RATING = "Chưa có đánh giá";
export const NO_CLASS_TEACHER = "Chưa phân công giáo viên";

/**
 * Average shown on a class card of /feedback/statistics/by-class, or null.
 * The server sends averageRating 0 when nobody has rated yet: that is "no
 * rating", not a score of 0.
 */
export function classRating(item: { totalEvaluated?: number; averageRating?: number | null }): number | null {
  if (!item || !(Number(item.totalEvaluated) > 0)) return null;
  return typeof item.averageRating === "number" && Number.isFinite(item.averageRating) ? item.averageRating : null;
}

/**
 * Status of an evaluation period, as the server stores it
 * (evaluation-period.schema.ts: draft | active | closed, default active).
 */
export type PeriodStatus = "draft" | "active" | "closed";

export const PERIOD_STATUS: Record<PeriodStatus, { label: string; color: string; bg: string }> = {
  draft: { label: "Nháp", color: colors.amber, bg: colors.amberSoft },
  active: { label: "Đang mở", color: colors.green, bg: colors.greenSoft },
  closed: { label: "Đã đóng", color: colors.muted, bg: colors.page },
};

const UNKNOWN_STATUS = { label: "Không rõ trạng thái", color: colors.muted, bg: colors.page };

/** Missing status = active (the server default); anything else unknown is shown as such. */
export function periodStatusConfig(status: unknown): { label: string; color: string; bg: string } {
  if (status === undefined || status === null || status === "") return PERIOD_STATUS.active;
  return PERIOD_STATUS[status as PeriodStatus] ?? UNKNOWN_STATUS;
}

/**
 * Body for POST /feedback/periods (create) and PATCH /feedback/periods/:id (edit).
 * Edit with an emptied description sends "" so the server clears it
 * (UpdateEvaluationPeriodDto accepts ""; leaving the key out kept the old text).
 * Create leaves an empty description out. No branch = every branch (as before).
 */
export function periodBody(
  form: { name: string; description: string; startDate: Date; endDate: Date; branchId?: string },
  isEdit: boolean,
): Record<string, unknown> {
  const description = (form.description ?? "").trim();
  const body: Record<string, unknown> = {
    name: (form.name ?? "").trim(),
    startDate: form.startDate.toISOString(),
    endDate: form.endDate.toISOString(),
  };
  if (description) body.description = description;
  else if (isEdit) body.description = "";
  if (form.branchId) body.branchId = form.branchId;
  return body;
}

type BranchRef = { _id?: string; name?: string } | string | null | undefined;

export function periodBranchLabel(
  branchId: BranchRef,
  branches: { _id: string; name: string }[] = [],
): string {
  if (!branchId) return ALL_BRANCHES;
  const id = typeof branchId === "object" ? String(branchId._id ?? "") : String(branchId);
  const name = typeof branchId === "object" ? branchId.name?.trim() : "";
  if (name) return name;
  if (!id) return ALL_BRANCHES;
  return branches.find((b) => String(b._id) === id)?.name?.trim() || UNKNOWN_BRANCH;
}
