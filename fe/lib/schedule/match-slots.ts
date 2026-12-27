/**
 * Ghép buổi thường với ô lịch cố định của lớp trong MỘT ngày. Dùng chung cho lịch của
 * học sinh, phụ huynh, giáo viên (week-schedule.ts) và lịch admin (calendar-day.ts).
 *
 * Buổi đang mở được chọn trước buổi nghỉ, kể cả khi buổi mở lệch giờ còn buổi nghỉ đúng giờ;
 * cùng loại thì khớp giờ bắt đầu trước, rồi tới ô gốc (fixedStart, buổi xê dịch trong ô),
 * rồi tới ô chung nhiều giờ nhất (buổi cũ chưa ghi ô gốc).
 * Cùng thứ tự với ownSlotOf trong BE/src/sessions/fixed-schedule.ts.
 */
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";

type ClassRef = string | { _id?: string } | null | undefined;

export interface MatchableSession {
  _id: string;
  classId?: ClassRef;
  startTime: string;
  endTime: string;
  type?: string | null;
  status?: string;
  /** Giờ bắt đầu của ô gốc khi buổi xê dịch trong ô; buổi cũ không có. */
  fixedStart?: string | null;
}

export interface MatchableSlot {
  classId: string;
  /** "HH:mm" */
  startTime: string;
  start: Date | null;
  end: Date | null;
}

export const refId = (ref: ClassRef) => (typeof ref === "string" ? ref : ref?._id) ?? "";
export const toHHMM = (d: Date) => normalizeHHMM(`${d.getHours()}:${d.getMinutes()}`);

/** `used` gồm cả buổi nghỉ của ô đã có buổi khác thay: không hiện thêm dòng riêng. */
export function matchSessionsToSlots<Slot extends MatchableSlot, S extends MatchableSession>(
  slots: readonly Slot[],
  daySessions: readonly S[],
): { matched: Map<Slot, S>; used: Set<string> } {
  const matched = new Map<Slot, S>();
  const used = new Set<string>();

  const isOff = (s: S) => s.status === "cancelled";
  const isOn = (s: S) => !isOff(s);
  const isExact = (slot: Slot, s: S) =>
    toHHMM(new Date(s.startTime)) === normalizeHHMM(slot.startTime);
  /** Số mili giây buổi và ô chung nhau, 0 khi không giao giờ. */
  const shared = ({ start, end }: Slot, s: S) =>
    start && end
      ? Math.max(
          0,
          Math.min(end.getTime(), new Date(s.endTime).getTime()) -
            Math.max(start.getTime(), new Date(s.startTime).getTime()),
        )
      : 0;
  const isHome = (slot: Slot, s: S) =>
    !!s.fixedStart &&
    shared(slot, s) > 0 &&
    toHHMM(new Date(s.fixedStart)) === normalizeHHMM(slot.startTime);
  /** Buổi đã ghi ô gốc thì không ghép sang ô khác. */
  const overlaps = (slot: Slot, s: S) =>
    shared(slot, s) > 0 &&
    !slots.some((other) => other !== slot && other.classId === slot.classId && isHome(other, s));
  const ofSlot = (slot: Slot) =>
    daySessions.filter(
      (s) => (s.type ?? "regular") === "regular" && refId(s.classId) === slot.classId,
    );

  const match = (test: (slot: Slot, session: S) => boolean) => {
    const pairs = slots
      .flatMap((slot) =>
        ofSlot(slot)
          .filter((s) => test(slot, s))
          .map((s) => ({ slot, s })),
      )
      .sort((a, b) => shared(b.slot, b.s) - shared(a.slot, a.s));
    for (const { slot, s } of pairs) {
      if (matched.has(slot) || used.has(s._id)) continue;
      matched.set(slot, s);
      used.add(s._id);
    }
  };
  const isOffSlot = (slot: Slot) =>
    ofSlot(slot).some((s) => isOff(s) && (isExact(slot, s) || isHome(slot, s)));

  match((slot, s) => isOn(s) && isExact(slot, s));
  match((slot, s) => isOn(s) && isHome(slot, s));
  // Buổi cũ, hai ô liền nhau, ô đầu nghỉ: buổi xê dịch của ô sau không bị ô đầu lấy mất.
  match((slot, s) => isOn(s) && !isOffSlot(slot) && overlaps(slot, s));
  match((slot, s) => isOn(s) && overlaps(slot, s));
  match((slot, s) => isOff(s) && isExact(slot, s));
  match((slot, s) => isOff(s) && isHome(slot, s));
  match((slot, s) => isOff(s) && overlaps(slot, s));

  for (const slot of matched.keys()) {
    for (const s of ofSlot(slot)) {
      if (isOff(s) && (isExact(slot, s) || overlaps(slot, s))) used.add(s._id);
    }
  }
  return { matched, used };
}
