/**
 * Pure rules of the home screen: the "Hôm nay" strip, the greeting, how soon a
 * thing is due, the attendance of the week. The hour comes from outside, in
 * minutes since midnight in Vietnam.
 */
import type { Tone } from "@/lib/theme/colors";
import type { DayLesson } from "./day-lessons";

const FIRST_HOUR = 6;
const LAST_HOUR = 23;
const MIN_HOURS = 5;
export const MAX_ROWS = 4;

const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (minutes: number) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;
export const minutesOf = (clock: Date) => clock.getHours() * 60 + clock.getMinutes();

// ---------- Lessons ----------

export type Phase = "off" | "past" | "now" | "next";

export function phaseOf({ from, to, off }: Pick<DayLesson, "from" | "to" | "off">, now: number): Phase {
  if (off) return "off";
  if (now >= to) return "past";
  return now >= from ? "now" : "next";
}

const takesPlace = (l: DayLesson) => !l.off && !l.unsure;
/** Lessons that have not ended. */
export const remaining = <L extends DayLesson>(lessons: L[], now: number): L[] =>
  lessons.filter((l) => takesPlace(l) && l.to > now);

const PHASE_TEXT: Record<Phase, string> = {
  off: "nghỉ",
  past: "đã xong",
  now: "đang diễn ra",
  next: "sắp tới",
};

/** "203" → "phòng 203"; a name that already says what it is stays as it is. */
export function roomText(room?: string): string {
  if (!room) return "";
  if (/^\d/.test(room)) return `phòng ${room}`;
  return /^phòng/i.test(room) ? `p${room.slice(1)}` : room;
}

/** "Toán 9A, 17:30 đến 19:00, phòng 203, sắp tới" */
export function lessonLabel(l: DayLesson, now: number): string {
  const tag = l.tag && !l.off ? l.tag.toLowerCase() : "";
  return [l.name, `${hhmm(l.from)} đến ${hhmm(l.to)}`, roomText(l.room), tag, PHASE_TEXT[phaseOf(l, now)]]
    .filter(Boolean)
    .join(", ");
}

// ---------- The strip ----------

export interface StripItem {
  key: string;
  name: string;
  subject?: string;
  from: number;
  to: number;
  off: boolean;
  tag?: string;
  label: string;
}

/**
 * The name for a block too narrow for all of it: "Toán - Lớp 9A" gives "Lớp 9A",
 * the subject being the colour of the block. Pressing it shows the full name.
 */
export function blockName({ name, subject }: Pick<StripItem, "name" | "subject">, room: number): string {
  const full = name.trim();
  // About 7 points a letter at this size
  if (!subject || full.length * 7 <= room) return full;
  if (!full.toLowerCase().startsWith(subject.trim().toLowerCase())) return full;
  const rest = /^\s*[-–—:·|,]\s*(\S.*)$/.exec(full.slice(subject.trim().length));
  return rest ? rest[1] : full;
}

export interface StripGroup {
  /** A child or a branch; none when there is only one. */
  name?: string;
  items: StripItem[];
}

export const stripItem = (l: DayLesson, now: number): StripItem => ({
  key: l.key,
  name: l.name,
  subject: l.subject,
  from: l.from,
  to: l.to,
  off: l.off,
  tag: l.tag,
  label: lessonLabel(l, now),
});

/** Full hours around the lessons, at least five, never outside 6:00 to 23:00. */
export function frameOf(items: { from: number; to: number }[]): { from: number; to: number } {
  let from = Math.max(FIRST_HOUR, Math.floor(Math.min(...items.map((l) => l.from)) / 60));
  let to = Math.min(LAST_HOUR, Math.ceil(Math.max(...items.map((l) => l.to)) / 60));
  from = Math.min(from, LAST_HOUR - 1);
  to = Math.max(to, from + 1);
  for (let before = true; to - from < MIN_HOURS; before = !before) {
    if ((before && from > FIRST_HOUR) || to === LAST_HOUR) from -= 1;
    else to += 1;
  }
  return { from, to };
}

export type Frame = ReturnType<typeof frameOf>;

/** Place of an hour in the frame, 0 to 1. */
export const placeIn = (frame: Frame, minutes: number) =>
  Math.min(1, Math.max(0, (minutes / 60 - frame.from) / (frame.to - frame.from)));

/** The hour is written only while it is inside the frame. */
export const sunIn = (frame: Frame, now: number) => ({
  at: placeIn(frame, now),
  text: now >= frame.from * 60 && now <= frame.to * 60 ? hhmm(now) : null,
});

/** Lessons at the same time go to a second row. */
export function packRows<T extends { from: number; to: number }>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (const item of [...items].sort((a, b) => a.from - b.from)) {
    const free = rows.find((row) => row[row.length - 1].to <= item.from);
    if (free) free.push(item);
    else rows.push([item]);
  }
  return rows;
}

/** At most four rows; every child or branch gets its first row before anyone gets a second one. */
export function stripRows(groups: StripGroup[], max = MAX_ROWS): { rows: StripGroup[]; more: boolean } {
  const all = groups.flatMap((g, order) => {
    const rows = packRows(g.items);
    return (rows.length ? rows : [[]]).map((items, turn) => ({ order, turn, items, name: turn ? undefined : g.name }));
  });
  const kept = [...all].sort((a, b) => a.turn - b.turn || a.order - b.order).slice(0, max);
  return {
    rows: kept.sort((a, b) => a.order - b.order || a.turn - b.turn).map(({ name, items }) => ({ name, items })),
    more: all.length > max,
  };
}

/** Admin: how many classes start together. */
export function shifts(lessons: DayLesson[], now: number): StripItem[] {
  const byStart = new Map<number, DayLesson[]>();
  for (const l of lessons.filter(takesPlace)) byStart.set(l.from, [...(byStart.get(l.from) ?? []), l]);
  return [...byStart].map(([from, list]) => {
    const to = Math.max(...list.map((l) => l.to));
    const name = `${list.length} lớp`;
    return {
      key: String(from),
      name,
      from,
      to,
      off: false,
      label: `Ca ${hhmm(from)}, ${name}, ${PHASE_TEXT[phaseOf({ from, to, off: false }, now)]}`,
    };
  });
}

const startText = (from: number, now: number) =>
  from - now < 60 ? `bắt đầu sau ${from - now} phút` : `lúc ${hhmm(from)}`;

/** Line under the title: the lesson that comes next. */
export function nextLine(lessons: (DayLesson & { who?: string })[], now: number, verb: "học" | "dạy" = "học"): string {
  const left = remaining(lessons, now).sort((a, b) => a.from - b.from);
  const next = left.find((l) => l.from > now);
  if (next) {
    const line = [`${next.name} ${startText(next.from, now)}`, roomText(next.room)].filter(Boolean).join(", ");
    return next.who ? `${next.who}: ${line}` : line;
  }
  if (left.length) return `${left[0].who ? `${left[0].who}: ` : ""}${left[0].name} ${verb} đến ${hhmm(left[0].to)}`;
  return lessons.some(takesPlace) ? "Đã hết buổi hôm nay" : "Các buổi hôm nay đều nghỉ";
}

export function nextShiftLine(lessons: DayLesson[], now: number): string {
  const left = remaining(lessons, now);
  const later = left.filter((l) => l.from > now);
  if (later.length) {
    const from = Math.min(...later.map((l) => l.from));
    return `${later.filter((l) => l.from === from).length} lớp ${startText(from, now)}`;
  }
  return left.length ? `${left.length} lớp đang học` : "Đã hết lớp hôm nay";
}

// ---------- Greeting ----------

/** "Nguyễn Gia Bảo" → "Bảo". */
export const givenName = (fullName?: string | null) => (fullName ?? "").trim().split(/\s+/).pop() ?? "";

/** Given names; two words for children who share one ("Gia Bảo", "Quốc Bảo"). */
export function childNames(fullNames: string[]): string[] {
  const short = fullNames.map(givenName);
  return short.map((name, i) =>
    short.filter((x) => x === name).length > 1 ? fullNames[i].trim().split(/\s+/).slice(-2).join(" ") : name,
  );
}

const hello = (name: string) => (name ? `Chào ${name}` : "Chào bạn");

/** `lessons` null: still loading, or could not be loaded. */
export function lessonGreeting(
  role: "student" | "teacher",
  fullName: string | undefined,
  lessons: DayLesson[] | null,
  now: number,
): string {
  const name = givenName(fullName);
  if (!lessons) return hello(name);
  const verb = role === "teacher" ? "dạy" : "học";
  const real = lessons.filter(takesPlace);
  const running = real.find((l) => phaseOf(l, now) === "now");
  if (running) return `Bạn đang ${verb} ${running.name}, còn ${running.to - now} phút`;
  const left = remaining(real, now).length;
  const start = name ? `${hello(name)}, ` : "";
  const line = (text: string) => (start ? start + text : text[0].toUpperCase() + text.slice(1));
  if (left) return line(`hôm nay bạn ${left < real.length ? "còn" : "có"} ${left} buổi ${verb}`);
  return line(real.length ? `bạn đã ${verb} xong hôm nay` : `hôm nay bạn không có buổi ${verb}`);
}

export function parentGreeting(
  fullName: string | undefined,
  children: { name: string; lessons: DayLesson[] }[] | null,
): string {
  if (!children?.length) return hello(givenName(fullName));
  const names = childNames(children.map((c) => c.name));
  const counts = children.map((c) => c.lessons.filter(takesPlace).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (children.length === 1) return `Hôm nay ${names[0]} ${total ? `có ${total}` : "không có"} buổi học`;
  if (!total) return "Hôm nay các con không có buổi học";
  if (children.length > 3) return `Hôm nay các con có ${total} buổi học`;
  return `Hôm nay ${names.map((n, i) => `${n} ${counts[i] ? `có ${counts[i]}` : "không có"} buổi`).join(", ")}`;
}

/** `waiting` null: not known yet. */
export const adminGreeting = (fullName: string | undefined, waiting: number | null): string =>
  waiting === null
    ? // An account named after its job ("Quản trị viên") has no given name
      hello(/^(quản trị|admin)/i.test(fullName ?? "") ? "" : givenName(fullName))
    : waiting
      ? `Còn ${waiting} việc cần xử lý`
      : "Không có việc nào đang chờ";

// ---------- Other days ----------

const WEEKDAYS = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];
const dayText = (day: Date) => `${WEEKDAYS[day.getDay()]} ${pad(day.getDate())}/${pad(day.getMonth() + 1)}`;

export interface NextDay {
  day: Date;
  text: string;
}

/** No lesson today: the nearest one in the coming days (`days[0]` is tomorrow). */
export function nearestLesson(days: { day: Date; lessons: DayLesson[] }[]): NextDay | null {
  for (const [i, { day, lessons }] of days.entries()) {
    const first = lessons.find(takesPlace);
    if (!first) continue;
    return { day, text: `Buổi gần nhất: ${first.name}, ${i === 0 ? "ngày mai" : dayText(day)} lúc ${hhmm(first.from)}` };
  }
  return null;
}

// ---------- Due dates ----------

export interface DueLabel {
  text: string;
  tone: Tone;
}

const HOUR = 60 * 60 * 1000;
const daysApart = (from: Date, to: Date) =>
  Math.round(
    (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
      Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
      (24 * HOUR),
  );

/** Both on the Vietnam clock. */
export function dueLabel(due: Date, now: Date): DueLabel {
  const left = due.getTime() - now.getTime();
  if (left < 0) {
    const days = daysApart(due, now);
    return { text: days ? `Quá hạn ${days} ngày` : "Quá hạn", tone: "red" };
  }
  if (left < HOUR) return { text: `Còn ${Math.max(1, Math.floor(left / 60000))} phút`, tone: "red" };
  if (left < 24 * HOUR) return { text: `Còn ${Math.floor(left / HOUR)} giờ`, tone: "red" };
  const days = daysApart(now, due);
  return { text: `Còn ${days} ngày`, tone: days <= 3 ? "amber" : "gray" };
}

/** A fee is due until the end of its day. */
export const feeDueLabel = (day: Date, now: Date): DueLabel =>
  dueLabel(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999), now);

// ---------- Attendance of the week ----------

export type DayMark = "present" | "late" | "absent" | "excused" | "today" | "none";
type RecordStatus = "present" | "late" | "absent" | "excused";
const WORST: RecordStatus[] = ["absent", "late", "excused", "present"];
const DAY_NAMES = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export const MARK_TEXT: Record<DayMark, string> = {
  present: "có mặt",
  late: "đi muộn",
  absent: "vắng",
  excused: "nghỉ có phép",
  today: "hôm nay, chưa điểm danh",
  none: "không có điểm danh",
};

/** `rows`: records of this week, dates on the Vietnam clock. Several lessons a day: an absence shows first. */
export function weekMarks(
  rows: { date: Date; status: RecordStatus }[],
  now: Date,
  leftToday: number,
): { days: { name: string; mark: DayMark }[]; text: string } {
  const today = (now.getDay() + 6) % 7;
  const days = DAY_NAMES.map((name, i) => {
    const seen = rows.filter((r) => (r.date.getDay() + 6) % 7 === i).map((r) => r.status);
    const mark: DayMark = WORST.find((s) => seen.includes(s)) ?? (i === today && leftToday ? "today" : "none");
    return { name, mark };
  });
  const count = (s: RecordStatus) => rows.filter((r) => r.status === s).length;
  const came = count("present") + count("late");
  const parts = [
    count("late") ? `đi muộn ${count("late")}` : "",
    count("absent") ? `vắng ${count("absent")}` : "",
    count("excused") ? `nghỉ có phép ${count("excused")}` : "",
  ].filter(Boolean);
  const first = !rows.length
    ? "Tuần này chưa có buổi nào được điểm danh."
    : `Có mặt ${came === rows.length ? "cả " : ""}${came}${came === rows.length ? "" : ` trên ${rows.length}`} buổi${parts.length ? `, ${parts.join(", ")}` : ""}.`;
  return { days, text: leftToday ? `${first} Còn ${leftToday} buổi hôm nay.` : first };
}
