/**
 * Các thẻ của một ngày trên lịch admin: ô lịch cố định đã ghép với buổi thật (nếu có),
 * cộng các buổi không thuộc ô nào. Mỗi buổi chỉ một thẻ, theo giờ của buổi thật.
 *
 * Buổi chờ duyệt chỉ ghép vào ô khi đúng giờ ô. Xin dời sang giờ khác thì là thẻ riêng:
 * chưa duyệt nên ô cũ vẫn học.
 */
import { normalizeHHMM, slotStartDate } from "@/lib/schedule/cancelled-slots";
import {
  matchSessionsToSlots,
  toHHMM,
  type MatchableSession,
} from "@/lib/schedule/match-slots";

export interface CalendarSlotEvent {
  classId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface CalendarCard<E, S> {
  event?: E;
  session?: S;
  /** "HH:mm", giờ của buổi thật nếu có. */
  startTime: string;
  endTime: string;
}

export function buildCalendarDay<E extends CalendarSlotEvent, S extends MatchableSession>(
  date: Date,
  events: readonly E[],
  daySessions: readonly S[],
): CalendarCard<E, S>[] {
  const slots = events
    .filter((event) => event.dayOfWeek === date.getDay())
    .map((event) => ({
      event,
      classId: event.classId,
      startTime: event.startTime,
      start: slotStartDate(date, event.startTime),
      end: slotStartDate(date, event.endTime),
    }));

  const { matched, used } = matchSessionsToSlots(
    slots,
    daySessions.filter((s) => s.status !== "pending"),
  );
  const pendingInSlot = matchSessionsToSlots(
    // end = null: chỉ khớp đúng giờ, không khớp giờ chồng nhau.
    slots.filter((slot) => !matched.has(slot)).map((slot) => ({ ...slot, end: null })),
    daySessions.filter((s) => s.status === "pending"),
  );
  const pendingByEvent = new Map(
    [...pendingInSlot.matched].map(([slot, session]) => [slot.event, session]),
  );

  const card = (event: E | undefined, session: S | undefined): CalendarCard<E, S> => ({
    event,
    session,
    startTime: session ? toHHMM(new Date(session.startTime)) : normalizeHHMM(event?.startTime),
    endTime: session ? toHHMM(new Date(session.endTime)) : normalizeHHMM(event?.endTime),
  });

  return [
    ...slots.map((slot) => card(slot.event, matched.get(slot) ?? pendingByEvent.get(slot.event))),
    ...daySessions
      .filter((s) => !used.has(s._id) && !pendingInSlot.used.has(s._id))
      .map((s) => card(undefined, s)),
  ].sort((a, b) => a.startTime.localeCompare(b.startTime));
}
