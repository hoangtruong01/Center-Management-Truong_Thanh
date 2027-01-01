/**
 * Học bổng (FIN-13), chỉ admin. Hợp đồng: docs/backlog/tasks-be.md, mục "Hợp đồng API FIN-13".
 *   GET  /scholarships, /scholarships/summary, /scholarships/settings, /scholarships/:id
 *   GET  /scholarships/student/:studentId
 *   POST /scholarships, /scholarships/:id/stop · PATCH /scholarships/:id
 *   POST /scholarships/types · PATCH /scholarships/types/:id, /scholarships/settings
 */
import type { AxiosError } from "axios";
import api, { apiErrorCode } from "@/lib/api";

export type ScholarshipMode = "percent" | "amount";
export type ScholarshipStatus = "active" | "upcoming" | "expired" | "stopped";

interface Named {
  _id: string;
  name: string;
}

export interface Scholarship {
  _id: string;
  student: Named & { studentCode?: string; archived: boolean };
  classes: string[];
  /** null: dữ liệu cũ không ghi loại. */
  type: Named | null;
  mode: ScholarshipMode;
  value: number;
  /** "YYYY-MM". null: có từ trước khi quản lý theo kỳ. */
  fromPeriod: string | null;
  /** null: không thời hạn. */
  toPeriod: string | null;
  /** Kỳ cuối thật sự được giảm, tính cả khi bị dừng hoặc bị thay. */
  lastPeriod: string | null;
  status: ScholarshipStatus;
  expiringSoon: boolean;
  reason: string;
  createdAt: string;
  stopReason: string | null;
  /** Đã dừng có chọn tính lại khoản chưa đóng, nhưng máy chủ chưa tính xong. */
  unpaidPending?: boolean;
}

export interface HistoryEntry {
  action: "grant" | "update" | "extend" | "stop" | "replace" | "convert";
  at: string;
  /** null: hệ thống. */
  by: Named | null;
  reason?: string;
  changes: {
    field: "type" | "mode" | "value" | "fromPeriod" | "toPeriod";
    from: string | number | null;
    to: string | number | null;
  }[];
}

export type ScholarshipDetail = Scholarship & { history: HistoryEntry[] };

export interface ScholarshipSummary {
  period: string;
  activeCount: number;
  expiringCount: number;
  discountTotal: number;
}

export interface ScholarshipType extends Named {
  defaultMode: ScholarshipMode;
  defaultValue: number;
  active: boolean;
  studentCount: number;
}

export type CapPolicy = "request_exception" | "block";

export interface ScholarshipSettings {
  scholarshipCapPercent: number;
  capExceedPolicy: CapPolicy;
  types: ScholarshipType[];
}

/** Kết quả tính lại các khoản chưa đóng. */
export interface UnpaidResult {
  updated: number;
  cancelledPayments: number;
  discountTotal: number;
  capExceededClasses: string[];
  /** FIN-04: số khoản giữ nguyên vì admin đã sửa số tiền. BE cũ chưa trả. */
  keptAdjusted?: number;
}

export interface WriteResult {
  scholarship: Scholarship;
  unpaid: UnpaidResult | null;
}

export interface GrantInput {
  studentId: string;
  typeId: string;
  mode: ScholarshipMode;
  value: number;
  fromPeriod: string;
  toPeriod: string | null;
  reason: string;
  /** Học bổng cũ mà admin đã xem và đồng ý thay. */
  replaceId?: string;
  applyToUnpaid: boolean;
}

export const grantScholarship = async (input: GrantInput) =>
  (await api.post<WriteResult>("/scholarships", input)).data;

export const extendScholarship = async (id: string, toPeriod: string | null, reason: string) =>
  (await api.patch<WriteResult>(`/scholarships/${id}`, { toPeriod, reason })).data;

/** `current`: học bổng còn hiệu lực sau khi dừng. */
export const stopScholarship = async (id: string, reason: string) =>
  (await api.post<WriteResult & { current: Scholarship | null }>(`/scholarships/${id}/stop`, { reason }))
    .data;

/** Tính tiếp các khoản chưa đóng của lần dừng dở dang: gửi lại lệnh dừng, không ghi thêm lịch sử. */
export const resumeStop = async (id: string, reason: string) =>
  (await api.post<WriteResult>(`/scholarships/${id}/stop`, { reason, applyToUnpaid: true })).data;

export type TypeInput = Pick<ScholarshipType, "name" | "defaultMode" | "defaultValue">;

export const saveType = (id: string | null, input: TypeInput) =>
  id ? api.patch(`/scholarships/types/${id}`, input) : api.post("/scholarships/types", input);

export const setTypeActive = (id: string, active: boolean) =>
  api.patch(`/scholarships/types/${id}`, { active });

export const saveCapRule = (
  rule: Pick<ScholarshipSettings, "scholarshipCapPercent" | "capExceedPolicy">,
) => api.patch("/scholarships/settings", rule);

/** Học sinh đang có học bổng mà chưa đồng ý thay: server gửi kèm học bổng đó. */
export function existingScholarship(error: unknown): Scholarship | null {
  if (apiErrorCode(error) !== "SCHOLARSHIP_EXISTS") return null;
  return (error as AxiosError<{ current?: Scholarship }>).response?.data?.current ?? null;
}

/** Học bổng vừa bị người khác đổi: phải đọc lại rồi mới làm tiếp. */
export const isChangedElsewhere = (error: unknown) =>
  ["SCHOLARSHIP_CHANGED", "SCHOLARSHIP_STOPPED"].includes(apiErrorCode(error) ?? "");
