import {
  formatVnDate,
  normalizeTimeKey,
  vnDateKey,
  vnDayOfWeek,
  vnTimeKey,
} from '../utils/vn-time';
import type { StudentParentRecipient } from './student-parent-recipients';

/** NTF-21: nội dung và người nhận của thông báo đổi lịch. */
export const SESSION_MOVED_TITLE = 'Đổi lịch học';
export const FIXED_SCHEDULE_CHANGED_TITLE = 'Đổi lịch học cố định';

interface TimeRange {
  startTime: Date;
  endTime: Date;
}

export interface FixedSlot {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string | null;
}

const DAY_NAMES = [
  'chủ nhật',
  'thứ hai',
  'thứ ba',
  'thứ tư',
  'thứ năm',
  'thứ sáu',
  'thứ bảy',
];

/** "thứ năm 14/01 lúc 18:00" */
const when = (time: Date) =>
  `${DAY_NAMES[vnDayOfWeek(vnDateKey(time))]} ${formatVnDate(time).slice(0, 5)} lúc ${vnTimeKey(time)}`;

const sentences = (...parts: Array<string | undefined>) =>
  parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .map((p) => `${p}.`)
    .join(' ');

export function sessionMovedBody(
  className: string | undefined,
  from: TimeRange,
  to: TimeRange,
  room?: string,
): string {
  const sameStart = from.startTime.getTime() === to.startTime.getTime();
  return sentences(
    className,
    sameStart
      ? `Buổi ${when(from.startTime)} đổi giờ tan từ ${vnTimeKey(from.endTime)} thành ${vnTimeKey(to.endTime)}`
      : `Buổi ${when(from.startTime)} chuyển sang ${when(to.startTime)}`,
    room?.trim() ? `Phòng ${room.trim()}` : undefined,
  );
}

/** Thứ hai trước, chủ nhật sau cùng. */
const dayOrder = (slot: FixedSlot) => (slot.dayOfWeek + 6) % 7;
const time = (value: string) => normalizeTimeKey(value) ?? value;

const tidy = (slots: FixedSlot[] | undefined | null) =>
  (slots ?? [])
    .map((s) => ({
      dayOfWeek: Number(s.dayOfWeek),
      startTime: time(s.startTime),
      endTime: time(s.endTime),
      room: s.room?.trim() ?? '',
    }))
    .sort(
      (a, b) =>
        dayOrder(a) - dayOrder(b) || a.startTime.localeCompare(b.startTime),
    );

/** Lịch có khác thật không: thứ tự các ô, cách viết giờ, khoảng trắng không tính là khác. */
export const isSameSchedule = (
  a: FixedSlot[] | undefined | null,
  b: FixedSlot[] | undefined | null,
): boolean => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));

/** "thứ hai, thứ tư lúc 18:00; thứ bảy lúc 08:00" */
function describe(
  slots: ReturnType<typeof tidy>,
  { ends = false, rooms = false },
): string {
  const groups = new Map<string, string[]>();
  for (const s of slots) {
    const at =
      (ends ? `từ ${s.startTime} đến ${s.endTime}` : `lúc ${s.startTime}`) +
      (rooms && s.room ? ` phòng ${s.room}` : '');
    groups.set(at, [...(groups.get(at) ?? []), DAY_NAMES[s.dayOfWeek]]);
  }
  return [...groups].map(([at, days]) => `${days.join(', ')} ${at}`).join('; ');
}

/** Lịch cố định có hiệu lực ngay khi lưu, nên `savedAt` cũng là ngày áp dụng. */
export function fixedScheduleBody(
  className: string | undefined,
  before: FixedSlot[] | undefined | null,
  after: FixedSlot[] | undefined | null,
  savedAt: Date,
): string {
  const old = tidy(before);
  const next = tidy(after);
  const ends =
    describe(old, {}) === describe(next, {}) &&
    describe(old, { ends: true }) !== describe(next, { ends: true });
  const roomsOf = (slots: typeof next) => [
    ...new Set(slots.map((s) => s.room)),
  ];
  const roomChanged =
    next.length > 0 &&
    (JSON.stringify(roomsOf(old)) !== JSON.stringify(roomsOf(next)) ||
      roomsOf(next).length > 1);
  // Cả lịch mới học một phòng thì ghi phòng một lần ở cuối.
  const oneRoom = roomsOf(next).length === 1 ? next[0].room : '';
  const was = old.length
    ? ` (trước là ${describe(old, { ends, rooms: roomChanged })})`
    : '';
  return sentences(
    className,
    next.length
      ? `Từ ${formatVnDate(savedAt)} học ${describe(next, { ends, rooms: !oneRoom })}${was}`
      : `Từ ${formatVnDate(savedAt)} lớp không còn lịch học cố định${was}`,
    oneRoom ? `Phòng ${oneRoom}` : undefined,
    next.length ? undefined : 'Trung tâm sẽ báo lịch mới',
  );
}

/** Một người nhận. Phụ huynh có hai con trong lớp nhận riêng cho từng con. */
export interface ScheduleNoticeTarget {
  userId: string;
  studentId?: string;
  /** Phần cuối của khoá chống trùng. */
  key: string;
}

export const scheduleNoticeTargets = (
  recipients: StudentParentRecipient[],
  teacherId: string | null | undefined,
): ScheduleNoticeTarget[] => [
  ...recipients.map((r) => ({ ...r, key: r.studentId })),
  ...(teacherId ? [{ userId: teacherId, key: teacherId }] : []),
];

/** Số NGƯỜI sẽ nhận, không phải số thông báo. */
export interface NotifyPreview {
  total: number;
  students: number;
  parents: number;
  teachers: number;
}

export function countTargets(targets: ScheduleNoticeTarget[]): NotifyPreview {
  const users = (pick: (t: ScheduleNoticeTarget) => boolean) =>
    new Set(targets.filter(pick).map((t) => t.userId)).size;
  return {
    total: users(() => true),
    students: users((t) => t.userId === t.studentId),
    parents: users((t) => !!t.studentId && t.userId !== t.studentId),
    teachers: users((t) => !t.studentId),
  };
}
