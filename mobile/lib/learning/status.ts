import { DASH, formatDateVN, toDate } from "@/lib/format/date";
import type { Tone } from "@/lib/theme/colors";
import type { LearningStatus, PastClass } from "./types";

export const LEARNING_LOOK: Record<LearningStatus, { text: string; tone: Tone }> = {
  active: { text: "Đang học", tone: "green" },
  paused: { text: "Bảo lưu", tone: "amber" },
  left: { text: "Đã nghỉ", tone: "gray" },
  graduated: { text: "Hoàn thành", tone: "brand" },
};

/** Missing or unknown counts as learning, as on the server. */
export const learningStatusOf = (value: unknown): LearningStatus =>
  value === "paused" || value === "left" || value === "graduated" ? value : "active";

export interface LearningNow {
  status: LearningStatus;
  at?: string;
  expectedReturnAt?: string;
}

/** As a user comes from the server: GET /users, /users/:id, /users/parent/:id/children. */
export interface LearningFields {
  learningStatus?: string | null;
  learningStatusAt?: string | null;
  expectedReturnAt?: string | null;
}

export const learningNow = (user: LearningFields | null | undefined): LearningNow => ({
  status: learningStatusOf(user?.learningStatus),
  at: user?.learningStatusAt ?? undefined,
  expectedReturnAt: user?.expectedReturnAt ?? undefined,
});

/** "Bảo lưu từ 13/01/2027, hẹn quay lại 01/03/2027" */
export function learningLine({ status, at, expectedReturnAt }: LearningNow): string {
  const since = toDate(at) ? ` từ ${formatDateVN(at)}` : "";
  if (status === "paused") return `Bảo lưu${since}${toDate(expectedReturnAt) ? `, hẹn quay lại ${formatDateVN(expectedReturnAt)}` : ""}`;
  if (status === "left") return `Nghỉ học${since}`;
  if (status === "graduated") return `Hoàn thành khoá học${since}`;
  return "Đang học";
}

/** "01/10/2026 đến 13/01/2027" */
export function periodText({ joinedAt, leftAt }: Pick<PastClass, "joinedAt" | "leftAt">): string {
  const [from, to] = [formatDateVN(joinedAt), formatDateVN(leftAt)];
  if (from === DASH) return to === DASH ? "" : `Đến ${to}`;
  return to === DASH ? `Từ ${from}` : `${from} đến ${to}`;
}
