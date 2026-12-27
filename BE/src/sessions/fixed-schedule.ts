import {
  normalizeTimeKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../utils/vn-time';

export interface TimeRange {
  startTime: Date;
  endTime: Date;
}

export interface FixedScheduleClass {
  schedule?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
}

export const rangesOverlap = (a: TimeRange, b: TimeRange): boolean =>
  a.startTime < b.endTime && a.endTime > b.startTime;

/** Ngày (giờ VN) có nằm trong khoảng ngày học của lớp không, tính cả 2 đầu. */
export function classRunsOn(cls: FixedScheduleClass, dateKey: string): boolean {
  return (
    (!cls.startDate || vnDateKey(cls.startDate) <= dateKey) &&
    (!cls.endDate || vnDateKey(cls.endDate) >= dateKey)
  );
}

/** Buổi thường. `fixedStart`: giờ bắt đầu của ô gốc, khi buổi đã dời mà vẫn còn trong ô. */
export interface SlottedSession extends TimeRange {
  fixedStart?: Date | null;
}

const startsAt = (slot: TimeRange, time?: Date | null): boolean =>
  !!time && slot.startTime.getTime() === time.getTime();

/** Ô giao giờ nhiều nhất với `range`; không ô nào giao thì null. */
export function closestSlot(
  slots: TimeRange[],
  range: TimeRange,
): TimeRange | null {
  const shared = (slot: TimeRange) =>
    Math.min(+slot.endTime, +range.endTime) -
    Math.max(+slot.startTime, +range.startTime);
  return slots.reduce<TimeRange | null>(
    (best, slot) => (shared(slot) > (best ? shared(best) : 0) ? slot : best),
    null,
  );
}

/**
 * Ô lịch cố định mà buổi thuộc về: ô cùng giờ bắt đầu, rồi ô gốc, rồi ô giao giờ nhiều nhất
 * (buổi cũ chưa ghi ô gốc).
 */
export function ownSlotOf(
  cls: FixedScheduleClass,
  session: SlottedSession,
): TimeRange | null {
  const slots = fixedSlotsOf(cls, session);
  return (
    slots.find((slot) => startsAt(slot, session.startTime)) ??
    slots.find((slot) => startsAt(slot, session.fixedStart)) ??
    closestSlot(slots, session)
  );
}

const covers = (range: TimeRange, slot: TimeRange): boolean =>
  range.startTime <= slot.startTime && range.endTime >= slot.endTime;

/** Các ô buổi đang giữ: ô của nó và ô nó trùm hết. Lấn vài phút sang ca kế bên thì không giữ ca đó. */
export function heldSlotsOf(
  cls: FixedScheduleClass,
  session: SlottedSession,
): TimeRange[] {
  const own = ownSlotOf(cls, session);
  return fixedSlotsOf(cls, session).filter(
    (slot) => startsAt(slot, own?.startTime) || covers(session, slot),
  );
}

export const holdsSlot = (
  cls: FixedScheduleClass,
  session: SlottedSession,
  slot: TimeRange,
): boolean => heldSlotsOf(cls, session).some((s) => rangesOverlap(s, slot));

/** Buổi còn giữ `slot` không, khi không có sẵn lịch của lớp. */
export const staysInSlot = (
  session: SlottedSession,
  slot: TimeRange,
): boolean =>
  rangesOverlap(slot, session) &&
  (!session.fixedStart ||
    startsAt(slot, session.fixedStart) ||
    covers(session, slot));

/** Các ô lịch cố định của lớp giao giờ với buổi, trong ngày buổi bắt đầu (giờ VN). */
export function fixedSlotsOf(
  cls: FixedScheduleClass,
  session: TimeRange,
): TimeRange[] {
  const dateKey = vnDateKey(session.startTime);
  if (!classRunsOn(cls, dateKey)) return [];
  return (cls.schedule ?? []).flatMap((s) => {
    const start = normalizeTimeKey(s.startTime);
    const end = normalizeTimeKey(s.endTime);
    if (Number(s.dayOfWeek) !== vnDayOfWeek(dateKey) || !start || !end)
      return [];
    const slot = {
      startTime: vnDateTime(dateKey, start),
      endTime: vnDateTime(dateKey, end),
    };
    return rangesOverlap(slot, session) ? [slot] : [];
  });
}
