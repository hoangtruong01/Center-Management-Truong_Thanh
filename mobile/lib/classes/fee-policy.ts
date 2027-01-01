import api from "@/lib/api";
import { formatDateVN, toDate } from "@/lib/format/date";
import { moneyText } from "@/lib/format/numbers";

/** What a student who joins in the middle of a month pays for that month (FIN-05). */
export type FeePolicy = "full" | "by_remaining_sessions" | "none";

export const FEE_POLICIES: { value: FeePolicy; text: string; hint: string }[] = [
  { value: "full", text: "Thu đủ", hint: "Vào lúc nào trong tháng cũng thu đủ." },
  { value: "by_remaining_sessions", text: "Theo số buổi còn lại", hint: "Còn 5 trên 8 buổi thì thu 5/8 số tiền, làm tròn xuống nghìn đồng." },
  { value: "none", text: "Không thu kỳ này", hint: "Tháng đang học miễn phí, tháng sau thu bình thường." },
];

/** Missing: the whole month, as on the server. */
export const feePolicyOf = (value: unknown): FeePolicy => FEE_POLICIES.find((p) => p.value === value)?.value ?? "full";

export interface NewCharge {
  classPaymentRequestId: string;
  title: string;
  dueDate?: string;
  dueDateShifted?: boolean;
  remainingSessions?: number;
  totalSessions?: number;
  discountAmount?: number;
  finalAmount: number;
  /** No fee is made from this one. */
  skipped?: boolean;
}

export interface FeePreview {
  policy: FeePolicy;
  classPolicy: FeePolicy;
  total: number;
  charges: NewCharge[];
}

/** What POST /classes/:id/students says was made; missing with an older server. */
export interface FeeResult {
  createdCount?: number;
  total?: number;
}

/** null: an older server, which adds the student without this step. */
export async function fetchFeePreview(classId: string, studentId: string, policy?: FeePolicy): Promise<FeePreview | null> {
  try {
    const { data } = await api.get<FeePreview>(`/classes/${classId}/students/${studentId}/fee-preview`, { params: policy && { policy } });
    return data;
  } catch (error) {
    if ((error as { response?: { status?: number } })?.response?.status === 404) return null;
    throw error;
  }
}

/** "Hạn 20/01/2027 (hạn của lớp đã qua nên lùi 7 ngày). Thu 5/8 buổi còn lại. Đã trừ học bổng 100.000 ₫" */
export function newChargeText(c: NewCharge, policy: FeePolicy): string {
  if (c.skipped) return "Không tạo khoản thu";
  const due = toDate(c.dueDate) ? `Hạn ${formatDateVN(c.dueDate)}` : "Không có hạn";
  const part = policy === "by_remaining_sessions" && !!c.totalSessions && c.remainingSessions !== undefined && c.remainingSessions < c.totalSessions;
  return [
    c.dueDateShifted ? `${due} (hạn của lớp đã qua nên lùi 7 ngày)` : due,
    part && `Thu ${c.remainingSessions}/${c.totalSessions} buổi còn lại`,
    !!c.discountAmount && `Đã trừ học bổng ${moneyText(c.discountAmount)}`,
  ]
    .filter(Boolean)
    .join(". ");
}

export const addedText = (result?: FeeResult | null): string =>
  result?.createdCount
    ? `Đã thêm học sinh vào lớp và tạo ${result.createdCount} khoản thu, tổng ${moneyText(result.total)}.`
    : "Đã thêm học sinh vào lớp";

/**
 * An older server refuses a field it does not know (400 "property x should not
 * exist"): sent once more without it. `dropped` says so, for the user to know.
 */
export async function sendWithPolicy<B extends object, R>(
  field: "midTermFeePolicy" | "feePolicy",
  body: B,
  send: (body: B) => Promise<R>,
): Promise<{ result: R; dropped: boolean }> {
  try {
    return { result: await send(body), dropped: false };
  } catch (error) {
    const response = (error as { response?: { status?: number; data?: { message?: unknown } } })?.response;
    const messages = [response?.data?.message].flat();
    if (!(field in body) || response?.status !== 400 || !messages.length || !messages.every((m) => m === `property ${field} should not exist`)) throw error;
    const rest = { ...body };
    delete rest[field as keyof B];
    return { result: await send(rest), dropped: true };
  }
}

export const POLICY_NOT_SAVED = "Máy chủ chưa có cách tính học phí giữa kỳ nên mục đó chưa được lưu. Các mục khác đã lưu.";
