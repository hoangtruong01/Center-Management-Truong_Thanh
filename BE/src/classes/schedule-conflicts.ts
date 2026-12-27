import {
  normalizeTimeKey,
  timeKeyToMinutes,
  vnDateKey,
} from '../utils/vn-time';

/** Một ô lịch của lớp khác trùng giờ với lớp đang thêm học sinh. */
export type ScheduleConflictDetail = {
  classId: string;
  className: string;
  subject?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

export interface ScheduledClass {
  _id: unknown;
  name: string;
  subject?: string;
  schedule?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
}

const DAY_NAMES = [
  'Chủ nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

/**
 * Khoảng ngày của 2 lớp có giao nhau từ hôm nay trở đi không (ngày giờ VN, tính cả 2 đầu).
 * Thiếu ngày bắt đầu hoặc kết thúc = không giới hạn đầu đó.
 */
export function datesOverlap(
  a: ScheduledClass,
  b: ScheduledClass,
  now: Date,
): boolean {
  const starts = [a.startDate, b.startDate, now]
    .filter((d): d is Date | string => !!d)
    .map((d) => vnDateKey(d));
  const from = starts.reduce((x, y) => (x > y ? x : y));
  return [a.endDate, b.endDate].every((d) => !d || vnDateKey(d) >= from);
}

const minutes = (value: string): number => {
  const key = normalizeTimeKey(value);
  return key ? timeKeyToMinutes(key) : NaN;
};

/** Các ô lịch của `other` trùng thứ và giao giờ với `target` (không xét ngày). */
export function slotConflicts(
  target: ScheduledClass,
  other: ScheduledClass,
): ScheduleConflictDetail[] {
  return (other.schedule ?? [])
    .filter((o) =>
      (target.schedule ?? []).some(
        (t) =>
          Number(t.dayOfWeek) === Number(o.dayOfWeek) &&
          minutes(t.startTime) < minutes(o.endTime) &&
          minutes(t.endTime) > minutes(o.startTime),
      ),
    )
    .map((o) => ({
      classId: String(other._id),
      className: other.name,
      subject: other.subject,
      dayOfWeek: o.dayOfWeek,
      startTime: o.startTime,
      endTime: o.endTime,
    }));
}

/** "Toán - Đại số (Thứ 2 18:00-19:30); ..." */
export function conflictList(conflicts: ScheduleConflictDetail[]): string {
  return conflicts
    .map((c) => {
      const day = DAY_NAMES[c.dayOfWeek] || `Thứ ${c.dayOfWeek}`;
      const subject = c.subject ? ` - ${c.subject}` : '';
      return `${c.className}${subject} (${day} ${c.startTime}-${c.endTime})`;
    })
    .join('; ');
}

export const describeConflicts = (conflicts: ScheduleConflictDetail[]) =>
  `Học sinh bị trùng lịch, vui lòng kiểm tra lại: ${conflictList(conflicts)}`;
