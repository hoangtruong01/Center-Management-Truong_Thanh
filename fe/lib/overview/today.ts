/**
 * Quy tắc của dải "Hôm nay" và câu chào ở Tổng quan (docs/backlog/08-giao-dien-2027.md, B0).
 * Hàm thuần: giờ hiện tại đưa từ ngoài vào, tính bằng số phút từ 0 giờ theo giờ Việt Nam.
 * Cùng quy tắc và câu chữ với mobile/lib/home/today.ts.
 */
import type { SubjectLook } from "@/lib/constants/subjects";
import { lessonTag, type DatedLesson } from "@/lib/overview/lessons";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { addDays, formatDayMonth } from "@/lib/schedule/week";
import type { Lesson } from "@/lib/schedule/week-schedule";

const FIRST_HOUR = 6;
const LAST_HOUR = 23;
const MIN_HOURS = 5;
/** Khối ngắn hơn một giờ vẫn vẽ rộng bằng một giờ, để luôn thấy giờ học. */
const MIN_BLOCK = 60;
export const MAX_ROWS = 4;

/** 1050 → "17:30" */
export const hhmm = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

export const minutesOf = (clock: Date) => clock.getHours() * 60 + clock.getMinutes();

// ---------- Buổi học ----------

export interface DayLesson {
  key: string;
  name: string;
  /** Để chọn màu và icon. */
  subject: string;
  /** Có khi khối không phải một môn, vd. một ca của cơ sở. */
  look?: Pick<SubjectLook, "icon" | "flat" | "color">;
  from: number;
  to: number;
  room: string;
  /** "Nghỉ", "Học bù", "Kiểm tra"; không có với buổi bình thường. */
  tag?: string;
  /** Người khác dạy thay: hiện trên dải nhưng không phải buổi của người đang xem. */
  isOthers?: boolean;
  /** Buổi nghỉ: hiện trên dải nhưng không tính vào số buổi. */
  off: boolean;
}

export type Phase = "off" | "past" | "now" | "next";

const SUBSTITUTE_TAG = { me: "Dạy thay", other: "Người khác dạy" };

const parseHHMM = (text: string) => {
  const [hour, minute] = text.split(":").map(Number);
  return hour * 60 + minute;
};

export function toDayLessons(
  lessons: readonly Lesson[],
  subjectOf: (classId: string) => string | undefined = () => undefined,
  /** Chỉ giáo viên cần: ai dạy thay buổi này. */
  substituteOf: (lesson: Lesson) => "me" | "other" | null = () => null,
): DayLesson[] {
  return lessons.flatMap((lesson) => {
    const from = parseHHMM(lesson.startTime);
    const to = parseHHMM(lesson.endTime);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
    const substitute = substituteOf(lesson);
    const off = lesson.attendance === "cancelled";
    const own = lessonTag(lesson)?.text;
    return {
      key: lesson.key,
      name: lesson.className,
      subject: subjectOf(lesson.classId) || lesson.className,
      from,
      // Kết thúc sau nửa đêm
      to: to > from ? to : 24 * 60,
      room: lesson.room,
      // Người khác dạy thì nói trước, dù là buổi bù hay kiểm tra
      tag: substitute && !off && (substitute === "other" || !own) ? SUBSTITUTE_TAG[substitute] : own,
      isOthers: substitute === "other",
      off,
    };
  });
}

export function phaseOf({ from, to, off }: Pick<DayLesson, "from" | "to" | "off">, now: number): Phase {
  if (off) return "off";
  if (now >= to) return "past";
  return now >= from ? "now" : "next";
}

const takesPlace = (lesson: DayLesson) => !lesson.off && !lesson.isOthers;

/** Các buổi chưa kết thúc, không tính buổi nghỉ. */
export const remaining = <L extends DayLesson>(lessons: readonly L[], now: number): L[] =>
  lessons.filter((lesson) => takesPlace(lesson) && lesson.to > now);

/** "203" → "phòng 203"; tên phòng đã nói rõ thì giữ nguyên. */
export function roomName(room: string): string {
  if (/^\d/.test(room)) return `phòng ${room}`;
  return /^phòng/i.test(room) ? `p${room.slice(1)}` : room;
}

const PHASE_TEXT: Record<Phase, string> = {
  off: "nghỉ",
  past: "đã xong",
  now: "đang diễn ra",
  next: "sắp tới",
};

/** "Toán 9A, 17:30 đến 19:00, phòng 203, sắp tới" */
export function lessonLabel(lesson: DayLesson, now: number): string {
  return [
    lesson.name,
    `${hhmm(lesson.from)} đến ${hhmm(lesson.to)}`,
    roomName(lesson.room),
    !lesson.off && lesson.tag?.toLowerCase(),
    PHASE_TEXT[phaseOf(lesson, now)],
  ]
    .filter(Boolean)
    .join(", ");
}

// ---------- Khung giờ và xếp hàng ----------

type Span = { from: number; to: number };

/** Giờ tròn bao quanh các buổi, ít nhất 5 giờ, nằm trong 6:00 đến 23:00. Đơn vị: giờ. */
export function frameOf(lessons: readonly Span[]): Span {
  let from = Math.max(FIRST_HOUR, Math.floor(Math.min(...lessons.map((l) => l.from)) / 60));
  let to = Math.min(LAST_HOUR, Math.ceil(Math.max(...lessons.map((l) => l.to)) / 60));
  from = Math.min(from, LAST_HOUR - 1);
  to = Math.max(to, from + 1);
  for (let before = true; to - from < MIN_HOURS; before = !before) {
    if ((before && from > FIRST_HOUR) || to === LAST_HOUR) from -= 1;
    else to += 1;
  }
  return { from, to };
}

/** Vị trí của một giờ trong khung, từ 0 tới 1. */
export const placeIn = (frame: Span, minutes: number) =>
  Math.min(1, Math.max(0, (minutes / 60 - frame.from) / (frame.to - frame.from)));

/** Chỗ của khối buổi học trong khung, từ 0 tới 1. */
export function blockIn(frame: Span, lesson: Span): { left: number; width: number } {
  const least = MIN_BLOCK / 60 / (frame.to - frame.from);
  const left = Math.min(placeIn(frame, lesson.from), 1 - least);
  return { left, width: Math.max(least, placeIn(frame, lesson.to) - left) };
}

/** Mặt trời ở đầu cung khi chưa tới giờ, cuối cung khi đã qua; ngoài khung thì không ghi giờ. */
export const sunIn = (frame: Span, now: number) => ({
  at: placeIn(frame, now),
  text: now >= frame.from * 60 && now <= frame.to * 60 ? hhmm(now) : null,
});

/** Buổi trùng giờ thì sang hàng sau, không đè nhau. */
export function packRows<L extends Span>(lessons: readonly L[]): L[][] {
  const end = ({ from, to }: Span) => Math.max(to, from + MIN_BLOCK);
  const rows: L[][] = [];
  for (const lesson of [...lessons].sort((a, b) => a.from - b.from)) {
    const free = rows.find((row) => end(row[row.length - 1]) <= lesson.from);
    if (free) free.push(lesson);
    else rows.push([lesson]);
  }
  return rows;
}

export interface StripGroup {
  /** Tên con hoặc cơ sở; không có khi chỉ một nhóm. */
  name?: string;
  lessons: DayLesson[];
  /** Việc làm thêm khi bấm vào buổi của nhóm này, vd. chọn đúng con trước khi mở Lịch. */
  onOpen?: () => void;
}

export interface StripRow extends StripGroup {
  /** false với hàng thứ hai trở đi của cùng nhóm: không ghi lại tên. */
  isFirst: boolean;
}

/** Tối đa 4 hàng; mỗi nhóm có hàng đầu của mình trước khi nhóm nào có hàng thứ hai. */
export function stripRows(groups: readonly StripGroup[], max = MAX_ROWS): { rows: StripRow[]; more: boolean } {
  const all = groups.flatMap(({ name, lessons, onOpen }, order) => {
    const rows = packRows(lessons);
    return (rows.length ? rows : [[]]).map((row, turn) => ({ order, turn, name, onOpen, lessons: row }));
  });
  const kept = [...all].sort((a, b) => a.turn - b.turn || a.order - b.order).slice(0, max);
  return {
    rows: kept
      .sort((a, b) => a.order - b.order || a.turn - b.turn)
      .map(({ name, lessons, onOpen, turn }) => ({ name, lessons, onOpen, isFirst: turn === 0 })),
    more: all.length > max,
  };
}

// ---------- Câu chữ ----------

type Verb = "học" | "dạy";

export const startText = (from: number, now: number) =>
  from - now < 60 ? `bắt đầu sau ${from - now} phút` : `lúc ${hhmm(from)}`;

/** Dòng dưới tiêu đề dải: buổi kế tiếp. */
export function nextLine(lessons: readonly DayLesson[], now: number, verb: Verb = "học"): string {
  const left = remaining(lessons, now).sort((a, b) => a.from - b.from);
  const next = left.find((lesson) => lesson.from > now);
  if (next) {
    return [`${next.name} ${startText(next.from, now)}`, roomName(next.room)].filter(Boolean).join(", ");
  }
  if (left.length) return `${left[0].name} ${verb} đến ${hhmm(left[0].to)}`;
  if (lessons.some(takesPlace)) return "Đã hết buổi hôm nay";
  return lessons.some((lesson) => lesson.isOthers)
    ? "Bạn không dạy buổi nào hôm nay"
    : "Các buổi hôm nay đều nghỉ";
}

/** "Nguyễn Gia Bảo" → "Bảo" */
export const givenName = (fullName: string | null | undefined) =>
  (fullName ?? "").trim().split(/\s+/).pop() ?? "";

/** `lessons` là null khi chưa tải xong hoặc tải lỗi: chỉ chào tên, không hiện số 0 rồi nhảy số. */
export function lessonGreeting(
  verb: Verb,
  fullName: string | undefined,
  lessons: readonly DayLesson[] | null,
  now: number,
): string {
  const name = givenName(fullName);
  if (!lessons) return `Chào ${name || "bạn"}`;

  const real = lessons.filter(takesPlace);
  const running = real.find((lesson) => phaseOf(lesson, now) === "now");
  if (running) return `Bạn đang ${verb} ${running.name}, còn ${running.to - now} phút`;

  const line = (text: string) => (name ? `Chào ${name}, ${text}` : text[0].toUpperCase() + text.slice(1));
  const left = remaining(real, now).length;
  if (left) return line(`hôm nay bạn ${left < real.length ? "còn" : "có"} ${left} buổi ${verb}`);
  return line(real.length ? `bạn đã ${verb} xong hôm nay` : `hôm nay bạn không có buổi ${verb}`);
}

/** Tên gọi của các con; trùng tên thì thêm tên đệm: "Gia Bảo", "Quốc Bảo". */
export function childNames(fullNames: readonly string[]): string[] {
  const short = fullNames.map(givenName);
  return short.map((name, i) =>
    short.filter((other) => other === name).length > 1
      ? fullNames[i].trim().split(/\s+/).slice(-2).join(" ")
      : name,
  );
}

/** `children` là null khi chưa tải xong hoặc tải lỗi. */
export function parentGreeting(
  parentName: string | undefined,
  children: ReadonlyArray<{ short: string; today: readonly DayLesson[] }> | null,
): string {
  if (!children?.length) return `Chào ${givenName(parentName) || "bạn"}`;
  const counts = children.map(({ today }) => today.filter(takesPlace).length);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (children.length === 1) {
    return `Hôm nay ${children[0].short} ${total ? `có ${total}` : "không có"} buổi học`;
  }
  if (!total) return "Hôm nay các con không có buổi học";
  if (children.length > 3) return `Hôm nay các con có ${total} buổi học`;
  const each = children.map(({ short }, i) => `${short} ${counts[i] ? `có ${counts[i]}` : "không có"} buổi`);
  return `Hôm nay ${each.join(", ")}`;
}

// ---------- Ngày khác ----------

const WEEKDAYS = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];

/** "hôm nay", "ngày mai", "thứ Ba 29/12" */
export function dayName(day: Date, now: Date): string {
  const key = localDateKey(day);
  if (key === localDateKey(now)) return "hôm nay";
  if (key === localDateKey(addDays(now, 1))) return "ngày mai";
  return `${WEEKDAYS[day.getDay()]} ${formatDayMonth(day)}`;
}

/** Hôm nay không có buổi: câu báo kèm buổi gần nhất trong 7 ngày, và ngày để mở lịch. */
export function nearestLesson(
  upcoming: readonly DatedLesson[],
  now: Date,
  verb: Verb = "học",
): { day: Date; text: string } {
  const none = `Hôm nay không có buổi ${verb}.`;
  const first = upcoming.find(({ lesson }) => lesson.attendance !== "cancelled");
  if (!first) return { day: now, text: `${none} 7 ngày tới chưa có buổi ${verb}.` };
  const { date, lesson } = first;
  return {
    day: date,
    text: `${none} Buổi gần nhất: ${lesson.className}, ${dayName(date, now)} lúc ${hhmm(parseHHMM(lesson.startTime))}.`,
  };
}
