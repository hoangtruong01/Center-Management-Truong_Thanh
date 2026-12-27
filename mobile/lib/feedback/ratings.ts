import { errorCode, friendlyError } from "@/lib/errors";
import { decimalText } from "@/lib/format/numbers";

/**
 * GET /feedback/my-ratings since BE ec2b7d8: the teacher only sees totals per
 * class + period. Below `minFeedbacksForComments` (3) ratings, averages,
 * goodRatings and comments are hidden (null / statsHidden / commentsHidden)
 * so a single student cannot be recognised. No per-rating score or date.
 */

export interface Criteria {
  teachingQuality: number;
  communication: number;
  punctuality: number;
  materialPreparation: number;
  studentInteraction: number;
}

export interface RatingGroup {
  key: string;
  className?: string;
  periodName?: string;
  totalFeedbacks: number;
  averageRating: number | null;
  averageCriteria: Criteria | null;
  comments: string[];
  commentsHidden: boolean;
  statsHidden: boolean;
}

export interface TeacherRatings {
  /** Same values as averageRating/averageCriteria, kept for the home screen. */
  stats: { averageRating: number | null; averageCriteria: Criteria | null };
  averageRating: number | null;
  averageCriteria: Criteria | null;
  statsHidden: boolean;
  totalFeedbacks: number;
  goodRatings: number | null;
  minFeedbacks: number;
  groups: RatingGroup[];
  /** Comments the teacher can read (groups over the threshold). */
  commentCount: number;
}

export const DEFAULT_MIN_FEEDBACKS = 3;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const CRITERIA_KEYS: (keyof Criteria)[] = [
  "teachingQuality",
  "communication",
  "punctuality",
  "materialPreparation",
  "studentInteraction",
];

function parseCriteria(raw: any): Criteria | null {
  if (!raw || typeof raw !== "object") return null;
  const out = {} as Criteria;
  for (const k of CRITERIA_KEYS) out[k] = num(raw[k]) ?? 0;
  return CRITERIA_KEYS.some((k) => out[k] > 0) ? out : null;
}

export function parseMyRatings(data: any): TeacherRatings {
  const min = num(data?.minFeedbacksForComments) ?? DEFAULT_MIN_FEEDBACKS;
  const groups: RatingGroup[] = (Array.isArray(data?.classes) ? data.classes : []).map((c: any, i: number) => {
    const statsHidden = c?.statsHidden === true || num(c?.averageRating) === null;
    const commentsHidden = c?.commentsHidden === true;
    return {
      key: `${c?.className ?? "-"}|${c?.periodName ?? "-"}|${i}`,
      className: c?.className || undefined,
      periodName: c?.periodName || undefined,
      totalFeedbacks: num(c?.totalFeedbacks) ?? 0,
      averageRating: statsHidden ? null : num(c?.averageRating),
      averageCriteria: statsHidden ? null : parseCriteria(c?.averageCriteria),
      comments: commentsHidden
        ? []
        : (Array.isArray(c?.comments) ? c.comments : []).filter((x: unknown) => typeof x === "string" && x.trim()),
      commentsHidden,
      statsHidden,
    };
  });
  const stats = data?.stats ?? {};
  const statsHidden = data?.statsHidden === true || num(stats.averageRating) === null;
  const averageRating = statsHidden ? null : num(stats.averageRating);
  const averageCriteria = statsHidden ? null : parseCriteria(stats.averageCriteria);
  return {
    stats: { averageRating, averageCriteria },
    averageRating,
    averageCriteria,
    statsHidden,
    totalFeedbacks: num(data?.totalFeedbacks) ?? 0,
    goodRatings: statsHidden ? null : num(data?.goodRatings),
    minFeedbacks: min,
    groups,
    commentCount: groups.reduce((n, g) => n + g.comments.length, 0),
  };
}

/** "4,3", or "—" when hidden / unknown. */
export const ratingText = (v: number | null | undefined, digits = 1) =>
  typeof v === "number" && Number.isFinite(v) ? decimalText(v, digits) : "—";

export const countText = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v) ? String(v) : "—";

export const hiddenText = (min: number) => `Cần ít nhất ${min} đánh giá để xem nhận xét/số liệu`;

export const groupTitle = (g: RatingGroup) =>
  [g.className || "Lớp học", g.periodName].filter(Boolean).join(" · ");

/** Highest criteria average, or null when hidden. */
export const highestCriteria = (c: Criteria | null): number | null => {
  if (!c) return null;
  const values = CRITERIA_KEYS.map((k) => c[k]).filter((v) => v > 0);
  return values.length ? Math.max(...values) : null;
};

// ---------- Student sends a rating ----------

const FEEDBACK_MESSAGES: Record<string, string> = {
  FEEDBACK_PERIOD_REQUIRED: "Vui lòng chọn đợt đánh giá.",
  FEEDBACK_PERIOD_NOT_OPEN: "Đợt đánh giá chưa mở hoặc đã kết thúc.",
  FEEDBACK_CLASS_REQUIRED: "Vui lòng chọn lớp để đánh giá.",
  FEEDBACK_CLASS_NOT_IN_PERIOD: "Lớp này không thuộc đợt đánh giá đang mở.",
  FEEDBACK_ALREADY_SUBMITTED: "Bạn đã đánh giá giáo viên này trong đợt này rồi.",
};

export interface FeedbackError {
  message: string;
  /** The list of teachers to rate is out of date: reload it. */
  reload: boolean;
}

export function feedbackErrorMessage(error: any): FeedbackError {
  const code = errorCode(error);
  if (code && FEEDBACK_MESSAGES[code]) {
    return {
      message: FEEDBACK_MESSAGES[code],
      reload: code !== "FEEDBACK_PERIOD_REQUIRED" && code !== "FEEDBACK_CLASS_REQUIRED",
    };
  }
  if (error?.response?.status === 404) {
    return { message: "Không tìm thấy giáo viên hoặc lớp này, hoặc bạn không còn học lớp này.", reload: true };
  }
  return { message: friendlyError(error, "Không thể gửi đánh giá"), reload: false };
}
