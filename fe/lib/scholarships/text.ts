import { toLocalDateString } from "@/lib/date";
import { money } from "@/lib/overview/text";
import type {
  HistoryEntry,
  Scholarship,
  ScholarshipMode,
  UnpaidResult,
} from "@/lib/scholarships/api";

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const MSG_REASON = `Hãy ghi lý do, ít nhất ${REASON_MIN} ký tự.`;
export const isReasonShort = (text: string) => text.trim().length < REASON_MIN;

export const isPeriod = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** "2027-01" thành "01/2027". Kỳ trung tâm tự đặt tên ("HK1-2027") giữ nguyên. */
export const periodText = (period: string) =>
  isPeriod(period) ? period.split("-").reverse().join("/") : period;

export function addMonths(period: string, months: number): string {
  const [year, month] = period.split("-").map(Number);
  const index = year * 12 + month - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export const thisPeriod = () => toLocalDateString().slice(0, 7);

export const amountText = (mode: ScholarshipMode, value: number) =>
  mode === "percent" ? `${value}%` : money(value);

export const levelText = ({ mode, value }: Pick<Scholarship, "mode" | "value">) =>
  mode === "percent" ? `${value}%` : `${money(value)} mỗi lớp mỗi kỳ`;

/** Số tiền được giảm trên một mức học phí, làm tròn xuống như server. */
export const discountOf = (mode: ScholarshipMode, value: number, fee: number) =>
  Math.min(fee, mode === "percent" ? Math.floor((fee * value) / 100) : value);

/** Câu báo mức giảm sai, hoặc rỗng. Cùng giới hạn với server. */
export function valueError(mode: ScholarshipMode, value: number): string {
  if (mode === "percent") {
    return Number.isInteger(value) && value >= 1 && value <= 100
      ? ""
      : "Phần trăm giảm phải là số nguyên từ 1 đến 100.";
  }
  return Number.isInteger(value) && value >= 1_000 && value <= 1_000_000_000
    ? ""
    : "Số tiền giảm phải là số nguyên từ 1.000đ đến 1.000.000.000đ.";
}

/** Bị dừng hoặc bị thay thì ghi kỳ cuối thật sự được giảm. */
export function rangeText({ fromPeriod, toPeriod, lastPeriod }: Scholarship) {
  const end = lastPeriod && lastPeriod >= (fromPeriod ?? "") ? lastPeriod : toPeriod;
  const to = end ? `đến ${periodText(end)}` : "đến khi dừng";
  return fromPeriod ? `${periodText(fromPeriod)} ${to}` : `Có từ trước, ${to}`;
}

export function statusOf(s: Scholarship): { label: string; tone: "green" | "amber" | "blue" | "gray" } {
  if (s.status === "stopped") return { label: "Đã dừng", tone: "gray" };
  if (s.status === "expired") return { label: "Hết hạn", tone: "gray" };
  if (s.status === "upcoming") {
    return { label: s.fromPeriod ? `Áp dụng từ kỳ ${periodText(s.fromPeriod)}` : "Sắp áp dụng", tone: "blue" };
  }
  if (s.expiringSoon && s.lastPeriod) {
    return { label: `Hết hạn sau kỳ ${periodText(s.lastPeriod)}`, tone: "amber" };
  }
  return { label: "Đang áp dụng", tone: "green" };
}

const FIRST = "0000-01";
const NEVER = "9999-12";

/** Học bổng mới nhất còn hiệu lực trong khoảng kỳ này; cấp mới thì nó sẽ dừng. `items`: mới nhất trước. */
export const replacedBy = (items: Scholarship[], from: string, to: string | null) =>
  items.find((old) => {
    const start = old.fromPeriod ?? FIRST;
    const end = old.lastPeriod ?? (old.status === "stopped" ? "" : NEVER);
    return end >= start && end >= from && start <= (to ?? NEVER);
  }) ?? null;

const ACTION: Record<HistoryEntry["action"], string> = {
  grant: "Cấp học bổng",
  update: "Sửa",
  extend: "Gia hạn",
  stop: "Dừng",
  replace: "Dừng vì cấp học bổng mới",
  convert: "Chuyển từ hồ sơ tài khoản",
};

const FIELD: Record<HistoryEntry["changes"][number]["field"], string> = {
  type: "loại",
  mode: "cách giảm",
  value: "mức giảm",
  fromPeriod: "từ kỳ",
  toPeriod: "đến kỳ",
};

type ChangeValue = HistoryEntry["changes"][number]["from"];

function changeText(field: keyof typeof FIELD, value: ChangeValue): string {
  if (value === null) return field === "toPeriod" ? "khi dừng" : "chưa ghi";
  if (field === "fromPeriod" || field === "toPeriod") return periodText(String(value));
  if (field === "mode") return value === "percent" ? "phần trăm" : "số tiền";
  // Phần trăm tối đa 100, số tiền tối thiểu 1.000đ nên không lẫn nhau.
  if (field === "value") return amountText(Number(value) <= 100 ? "percent" : "amount", Number(value));
  return String(value);
}

export const historyText = ({ action, changes, reason }: HistoryEntry) =>
  [
    [
      ACTION[action],
      ...changes.map((c) => `${FIELD[c.field]} ${changeText(c.field, c.from)} thành ${changeText(c.field, c.to)}`),
    ].join(", "),
    reason,
  ]
    .filter(Boolean)
    .join(". ");

/** Việc đã xảy ra với các khoản chưa đóng. */
export function unpaidText({ updated, cancelledPayments, keptAdjusted = 0 }: UnpaidResult): string {
  const kept = keptAdjusted > 0 ? ` Giữ nguyên ${keptAdjusted} khoản đã điều chỉnh số tiền.` : "";
  if (updated === 0) return `Không có khoản chưa đóng nào phải tính lại.${kept}`;
  const closed = cancelledPayments > 0 ? ` ${cancelledPayments} giao dịch đang mở đã bị hủy.` : "";
  return `Đã tính lại ${updated} khoản chưa đóng, gia đình nhận thông báo số tiền mới.${closed}${kept}`;
}

export const capWarning = ({ capExceededClasses }: UnpaidResult) =>
  capExceededClasses.length > 0
    ? `Vượt trần học bổng sau khi tính lại: ${capExceededClasses.join(", ")}. Các khoản đã gửi phụ huynh vẫn giữ.`
    : "";
