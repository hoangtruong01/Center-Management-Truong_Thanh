import {
  addActiveTime,
  subtractActiveTime,
} from '../maintenance/maintenance-periods';

/** ATT-06: giờ điểm danh của giáo viên. Đổi bằng biến môi trường, giá trị sai thì dùng mặc định. */
export interface AttendanceRules {
  /** Lượt 1 dài bao nhiêu phút, tính từ lúc vào học. */
  firstWindowMinutes: number;
  /** Lượt 2 mở trước giờ tan bao nhiêu phút. */
  reopenBeforeEndMinutes: number;
  /** Lượt 2 đóng sau giờ tan bao nhiêu phút. Em chưa được điểm danh tới lúc đó thì tính là vắng. */
  closeAfterEndMinutes: number;
  /** Vào học bao nhiêu phút mà chưa điểm danh đủ thì nhắc giáo viên. */
  remindMinutes: number;
  /** Cho web và app bản cũ: bằng closeAfterEndMinutes. */
  graceMinutes: number;
  /** Cho web và app bản cũ: không còn sửa được sau ngày học. */
  editDays: number;
}

const MINUTE = 60_000;

const wholeNumber = (raw: string | undefined, fallback: number): number =>
  raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw) : fallback;

export const attendanceRules = (): AttendanceRules => {
  const closeAfterEndMinutes = wholeNumber(
    process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES,
    30,
  );
  return {
    firstWindowMinutes: wholeNumber(
      process.env.ATTENDANCE_FIRST_WINDOW_MINUTES,
      60,
    ),
    reopenBeforeEndMinutes: wholeNumber(
      process.env.ATTENDANCE_REOPEN_BEFORE_END_MINUTES,
      15,
    ),
    closeAfterEndMinutes,
    remindMinutes: wholeNumber(process.env.ATTENDANCE_REMIND_MINUTES, 45),
    graceMinutes: closeAfterEndMinutes,
    editDays: 0,
  };
};

export interface LessonTime {
  startTime: Date | string;
  endTime: Date | string;
}

/** Một lượt điểm danh. Đúng lúc closesAt là đã đóng. */
export interface MarkingWindow {
  opensAt: Date;
  closesAt: Date;
}

/** paused: hết lượt 1, chưa tới lượt 2. */
export type MarkingState = 'not_open' | 'open' | 'paused' | 'locked';

export interface Marking {
  state: MarkingState;
  windows: MarkingWindow[];
  /** Lúc mở lượt kế tiếp. null khi đang mở hoặc đã khoá. */
  nextOpenAt: Date | null;
}

type Span = [opensAt: number, closesAt: number];

/** Hai lượt chạm hoặc chồng nhau thì là một. */
const joined = (spans: Span[]): Span[] =>
  spans.length === 2 && spans[1][0] <= spans[0][1]
    ? [[spans[0][0], Math.max(spans[0][1], spans[1][1])]]
    : spans;

/**
 * Các lượt giáo viên điểm danh được: một hoặc hai lượt, cũ trước. Bảo trì trùng lượt nào thì lượt đó
 * kéo dài thêm đúng thời gian bị mất (PLT-20).
 */
export function markingWindows({
  startTime,
  endTime,
}: LessonTime): MarkingWindow[] {
  const rules = attendanceRules();
  const start = new Date(startTime).getTime();
  const end = Math.max(start, new Date(endTime).getTime());
  const planned = joined([
    [start, start + rules.firstWindowMinutes * MINUTE],
    [
      Math.max(start, end - rules.reopenBeforeEndMinutes * MINUTE),
      end + rules.closeAfterEndMinutes * MINUTE,
    ],
  ]);
  return joined(
    planned.map(([from, to]) => [from, addActiveTime(from, to - from)]),
  ).map(([from, to]) => ({
    opensAt: new Date(from),
    closesAt: new Date(to),
  }));
}

/** Từ lúc này giáo viên không sửa được nữa, và em chưa được điểm danh tính là vắng. */
export const autoAbsentAt = (lesson: LessonTime): Date =>
  markingWindows(lesson).at(-1)!.closesAt;

/** Tình trạng điểm danh của buổi lúc `now`, đối với giáo viên. Admin luôn ghi được. */
export function markingOf(lesson: LessonTime, now: Date = new Date()): Marking {
  const windows = markingWindows(lesson);
  const isOpen = windows.some((w) => w.opensAt <= now && now < w.closesAt);
  const next = isOpen ? undefined : windows.find((w) => w.opensAt > now);
  return {
    state: isOpen
      ? 'open'
      : !next
        ? 'locked'
        : next === windows[0]
          ? 'not_open'
          : 'paused',
    windows,
    nextOpenAt: next?.opensAt ?? null,
  };
}

/**
 * Lúc nhắc giáo viên: sau khi vào học một lúc, và khi mở lượt 2. Hai lượt liền nhau thì chỉ nhắc lần
 * đầu. Trả lượt đang cần nhắc lúc `now`, hoặc null.
 */
export function reminderDue(
  lesson: LessonTime,
  now: Date,
): (MarkingWindow & { round: 1 | 2; reopensAt: Date | null }) | null {
  const [first, second] = markingWindows(lesson);
  if (second && second.opensAt <= now) {
    return now < second.closesAt
      ? { ...second, round: 2, reopensAt: null }
      : null;
  }
  const remindAt = addActiveTime(
    first.opensAt.getTime(),
    attendanceRules().remindMinutes * MINUTE,
  );
  return remindAt <= now.getTime() && now < first.closesAt
    ? { ...first, round: 1, reopensAt: second?.opensAt ?? null }
    : null;
}

/** Mốc mà từ đó tới `now` đã qua `minutes` phút, không đếm lúc bảo trì. */
export const activeMinutesBefore = (now: Date, minutes: number): Date =>
  new Date(subtractActiveTime(now.getTime(), minutes * MINUTE));
