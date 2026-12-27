/**
 * One day of the timetable: the weekly slots of each class (class.schedule)
 * paired with the real sessions of that day. A paired slot shows the time and
 * room of the real session (18:00 moved to 18:30 shows 18:30), never a second
 * row. Same rules as fe/lib/schedule/match-slots.ts and the server (ownSlotOf):
 * - only regular lessons (type "regular" or empty) pair with a slot, same class
 *   and day: exact start time, then the slot it comes from (`fixedStart`, a
 *   lesson moved inside its slot), then the slot it shares most time with.
 *   A lesson that comes from one slot is never put in another one;
 * - a slot with both a cancelled and an active session takes the active one,
 *   also when the active one is the lesson moved inside the slot;
 * - a pending session pairs only at the slot's exact time. A move waiting for
 *   approval is its own row: until then the class still meets at the old time;
 * - sessions left over (makeup, exam, lesson moved out of the timetable) are
 *   their own rows.
 */
import { localDateKey, normalizeHHMM } from "./cancelled-slots";

export interface WeeklySlot {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string;
}

interface ClassLike {
  _id: string;
  schedule?: WeeklySlot[];
}

export interface MatchedSlot<C> {
  cls: C;
  slot: WeeklySlot;
  /** The real session of this slot; undefined: none, or not shown to this viewer. */
  session?: any;
  /** The lesson moved elsewhere and that session is still on: restoring would make the class meet twice. */
  movedAway: boolean;
}

export interface DayPlan<C> {
  slots: MatchedSlot<C>[];
  /** Sessions with their own row, cancelled makeup / exam included. */
  extras: any[];
}

const refId = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? "") : v ? String(v) : "";
const statusOf = (s: any) => String(s?.status ?? "").toLowerCase();
export const isRegular = (s: any) => !s?.type || s.type === "regular";

const minutes = (hhmm: string) => {
  const [h, m] = normalizeHHMM(hhmm).split(":").map(Number);
  return h * 60 + m;
};

/** Minutes since midnight of the start day. NaN when unreadable. */
function range(s: any): [number, number] {
  const start = new Date(s?.startTime);
  const end = new Date(s?.endTime);
  const from = start.getHours() * 60 + start.getMinutes();
  return [from, from + (end.getTime() - start.getTime()) / 60000];
}

export const toHHMM = (value: string | Date): string => {
  const d = new Date(value);
  return normalizeHHMM(`${d.getHours()}:${d.getMinutes()}`);
};

/** Sessions starting on that day, each one once (it can be in two lists, one of them saved earlier). */
export function dayOf(date: Date, sessions: any[] | null | undefined): any[] {
  const dayKey = localDateKey(date);
  const seen = new Set<string>();
  return (sessions ?? []).filter((s) => {
    const start = new Date(s?.startTime);
    if (Number.isNaN(start.getTime()) || localDateKey(start) !== dayKey) return false;
    const id = refId(s._id);
    if (id && seen.has(id)) return false;
    if (id) seen.add(id);
    return true;
  });
}

export function matchDay<C extends ClassLike>(
  date: Date,
  classes: C[],
  sessions: any[] | null | undefined,
  /** Students and parents: a session waiting for approval may not take place. */
  { hidePending = false }: { hidePending?: boolean } = {},
): DayPlan<C> {
  const day = dayOf(date, sessions).filter((s) => !(hidePending && statusOf(s) === "pending"));

  const slots: MatchedSlot<C>[] = classes.flatMap((cls) =>
    (cls.schedule ?? [])
      .filter((slot) => slot.dayOfWeek === date.getDay())
      .map((slot) => ({ cls, slot, movedAway: false })),
  );

  const exact = (m: MatchedSlot<C>, s: any) => toHHMM(s.startTime) === normalizeHHMM(m.slot.startTime);
  /** Minutes in common, 0 when the lesson is outside the slot. */
  const shared = (m: MatchedSlot<C>, s: any) => {
    const [from, to] = range(s);
    return Math.max(0, Math.min(minutes(m.slot.endTime), to) - Math.max(minutes(m.slot.startTime), from)) || 0;
  };
  const home = (m: MatchedSlot<C>, s: any) =>
    !!s.fixedStart && toHHMM(s.fixedStart) === normalizeHHMM(m.slot.startTime) && shared(m, s) > 0;
  const overlaps = (m: MatchedSlot<C>, s: any) =>
    shared(m, s) > 0 && !slots.some((x) => x !== m && x.cls === m.cls && home(x, s));
  const off = (s: any) => statusOf(s) === "cancelled";
  const pending = (s: any) => statusOf(s) === "pending";
  const on = (s: any) => !off(s) && !pending(s);
  const ofSlot = (m: MatchedSlot<C>, s: any) => isRegular(s) && refId(s.classId) === m.cls._id;
  const isOffSlot = (m: MatchedSlot<C>) =>
    day.some((s) => ofSlot(m, s) && off(s) && (exact(m, s) || home(m, s)));

  const used = new Set<any>();
  const pair = (test: (m: MatchedSlot<C>, s: any) => boolean) => {
    const pairs = slots
      .flatMap((m) => day.filter((s) => ofSlot(m, s) && test(m, s)).map((s) => ({ m, s })))
      .sort((a, b) => shared(b.m, b.s) - shared(a.m, a.s));
    for (const { m, s } of pairs) {
      if (m.session || used.has(s)) continue;
      m.session = s;
      used.add(s);
    }
  };
  pair((m, s) => on(s) && exact(m, s));
  pair((m, s) => on(s) && home(m, s));
  // Older lesson without `fixedStart`: a slot that is not off takes it before its cancelled neighbour does
  pair((m, s) => on(s) && !isOffSlot(m) && overlaps(m, s));
  pair((m, s) => on(s) && overlaps(m, s));
  pair((m, s) => off(s) && exact(m, s));
  pair((m, s) => off(s) && home(m, s));
  pair((m, s) => off(s) && overlaps(m, s));
  pair((m, s) => pending(s) && exact(m, s));

  for (const m of slots)
    m.movedAway = day.some((s) => ofSlot(m, s) && off(s) && !!s.movedToSessionId && (exact(m, s) || overlaps(m, s)));

  const known = new Set(classes.map((c) => c._id));
  const extras = day.filter(
    (s) => !used.has(s) && (!isRegular(s) || (!off(s) && known.has(refId(s.classId)))),
  );
  return { slots, extras };
}

/** What a session with its own row shows. */
export const extraFields = (session: any) => ({
  startTime: toHHMM(session.startTime),
  endTime: toHHMM(session.endTime),
  room: session.room as string | undefined,
  sessionId: refId(session._id),
  sessionTitle: session.title as string | undefined,
  sessionType: session.type as string | undefined,
  isIrregular: true,
  sessionStatus: session.status as string | undefined,
});

/** What a paired slot shows: time and room of the real session, "Nghỉ" or "Chờ duyệt". */
export function slotFields({ slot, session, movedAway }: MatchedSlot<unknown>) {
  const status = statusOf(session);
  const cancelled = status === "cancelled";
  return {
    startTime: session ? toHHMM(session.startTime) : slot.startTime,
    endTime: session ? toHHMM(session.endTime) : slot.endTime,
    room: String(session?.room ?? "").trim() || slot.room,
    sessionId: session ? refId(session._id) || undefined : undefined,
    ...(status === "pending" ? { sessionStatus: "pending" } : {}),
    ...(cancelled
      ? {
          sessionStatus: "cancelled",
          isCancelledSlot: true,
          cancelReason: String(session.cancelReason ?? "").trim(),
          cancelledSessionId: movedAway ? undefined : refId(session._id) || undefined,
        }
      : {}),
  };
}

/**
 * Attendance of one row among the records of the class that day. Row without a
 * session: drop the records of the lessons that have their own row (a makeup in
 * the morning), keep a pending one's: the server writes the old slot into it.
 */
export function recordsOfRow(
  records: any[],
  row: { sessionId?: string },
  dayRows: { sessionId?: string; sessionStatus?: string }[],
): any[] {
  if (row.sessionId) return records.filter((r) => refId(r?.sessionId) === row.sessionId);
  const others = new Set(
    dayRows.filter((x) => x.sessionId && x.sessionStatus !== "pending").map((x) => x.sessionId),
  );
  return records.filter((r) => !others.has(refId(r?.sessionId)));
}
