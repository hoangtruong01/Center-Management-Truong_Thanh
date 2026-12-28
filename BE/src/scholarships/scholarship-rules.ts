import { Types } from 'mongoose';
import { vnMonthKey } from '../utils/vn-time';

/**
 * FIN-13: quy tắc thời hạn và mức giảm của học bổng, tách khỏi database để mọi nơi tính như nhau.
 * Kỳ là "YYYY-MM" nên so sánh chuỗi cũng là so sánh thời gian.
 */
export const PERIOD_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;

export type ScholarshipMode = 'percent' | 'amount';
export const SCHOLARSHIP_MODES: ScholarshipMode[] = ['percent', 'amount'];

export type ScholarshipStatus = 'active' | 'upcoming' | 'expired' | 'stopped';

/** Phần của một học bổng cần để biết còn hiệu lực hay không. */
export interface ScholarshipTerm {
  /** null: có từ trước, không rõ kỳ bắt đầu (dữ liệu cũ). */
  fromPeriod: string | null;
  /** null: không thời hạn. */
  toPeriod: string | null;
  /** Bị dừng hoặc bị thay từ kỳ này trở đi. */
  stoppedFrom?: string | null;
}

export function addMonths(period: string, months: number): string {
  const [year, month] = period.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Kỳ cuối được giảm; null là chưa có kỳ cuối. */
export function lastPeriodOf(term: ScholarshipTerm): string | null {
  const beforeStop = term.stoppedFrom ? addMonths(term.stoppedFrom, -1) : null;
  if (!term.toPeriod || !beforeStop) return term.toPeriod ?? beforeStop;
  return term.toPeriod < beforeStop ? term.toPeriod : beforeStop;
}

/** Dừng trước khi kịp bắt đầu: không kỳ nào được giảm. */
export function neverApplied(term: ScholarshipTerm): boolean {
  const last = lastPeriodOf(term);
  return !!term.fromPeriod && !!last && last < term.fromPeriod;
}

export function appliesTo(term: ScholarshipTerm, period: string): boolean {
  const last = lastPeriodOf(term);
  return (
    (!term.fromPeriod || term.fromPeriod <= period) && (!last || period <= last)
  );
}

export function overlaps(a: ScholarshipTerm, b: ScholarshipTerm): boolean {
  if (neverApplied(a) || neverApplied(b)) return false;
  const [lastA, lastB] = [lastPeriodOf(a), lastPeriodOf(b)];
  return (
    (!lastA || !b.fromPeriod || b.fromPeriod <= lastA) &&
    (!lastB || !a.fromPeriod || a.fromPeriod <= lastB)
  );
}

export function statusOf(
  term: ScholarshipTerm,
  period: string = vnMonthKey(new Date()),
): ScholarshipStatus {
  if (neverApplied(term)) return 'stopped';
  if (term.stoppedFrom && period >= term.stoppedFrom) return 'stopped';
  if (term.fromPeriod && term.fromPeriod > period) return 'upcoming';
  const last = lastPeriodOf(term);
  return last && last < period ? 'expired' : 'active';
}

/** Đang áp dụng và kỳ cuối là kỳ này hoặc kỳ sau. */
export function isExpiringSoon(
  term: ScholarshipTerm,
  period: string = vnMonthKey(new Date()),
): boolean {
  const last = lastPeriodOf(term);
  return (
    statusOf(term, period) === 'active' &&
    !!last &&
    last <= addMonths(period, 1)
  );
}

/** Số tiền được giảm trên học phí một lớp trong một kỳ, không vượt học phí. */
export function discountOn(
  { mode, value }: { mode: ScholarshipMode; value: number },
  baseAmount: number,
): number {
  return mode === 'percent'
    ? Math.floor((baseAmount * value) / 100)
    : Math.min(value, baseAmount);
}

/** Học bổng kiểu cũ nằm trên hồ sơ người dùng. */
export interface LegacyScholarshipFields {
  _id: Types.ObjectId;
  hasScholarship?: boolean;
  scholarshipType?: string;
  scholarshipPercent?: number;
  createdAt?: Date;
}

/** Hồ sơ có học bổng kiểu cũ thật sự giảm tiền (có bật và phần trăm lớn hơn 0). */
export const LEGACY_SCHOLARSHIP_FILTER = {
  hasScholarship: true,
  scholarshipPercent: { $gt: 0 },
} as const;

export function hasLegacyScholarship(
  user: LegacyScholarshipFields,
): user is LegacyScholarshipFields & { scholarshipPercent: number } {
  return !!user.hasScholarship && (user.scholarshipPercent ?? 0) > 0;
}
