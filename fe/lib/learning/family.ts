/**
 * Trạng thái học và lớp đã học, phần của phụ huynh và học sinh (ACC-06).
 * Máy chủ bản cũ chưa có các đường dẫn này: 404, khi đó web ẩn phần này.
 */
import api from "@/lib/api";
import { formatDate } from "@/lib/date";
import type { LearningState, PastClass, PastClassDetail } from "@/lib/learning/api";

const pastClassesPath = (studentId: string) => `/users/${studentId}/past-classes`;

const time = (value: string) => new Date(value).getTime();

const isMissing = (error: unknown) =>
  (error as { response?: { status?: number } })?.response?.status === 404;

/** Lớp rời gần nhất đứng đầu; null khi máy chủ chưa có tính năng này. */
export async function fetchPastClasses(studentId: string): Promise<PastClass[] | null> {
  try {
    const { data } = await api.get<PastClass[]>(pastClassesPath(studentId));
    return [...data].sort((a, b) => time(b.leftAt) - time(a.leftAt));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function fetchPastClass(studentId: string, enrollmentId: string): Promise<PastClassDetail> {
  const { data } = await api.get<PastClassDetail>(`${pastClassesPath(studentId)}/${enrollmentId}`);
  return { ...data, grades: [...data.grades].sort((a, b) => time(b.date) - time(a.date)) };
}

/** Còn đi học: không cần nhãn hay lời nhắn nào. */
export const isLearning = ({ learningStatus }: LearningState) =>
  !learningStatus || learningStatus === "active";

const SINCE = { paused: "Bảo lưu", left: "Nghỉ học", graduated: "Hoàn thành khoá học" };

/** "Bảo lưu từ 13/01/2027, hẹn quay lại 01/03/2027". Trống khi em còn đi học. */
export function learningText({ learningStatus, learningStatusAt, expectedReturnAt }: LearningState): string {
  if (!learningStatus || learningStatus === "active") return "";
  const text = SINCE[learningStatus] + (learningStatusAt ? ` từ ${formatDate(learningStatusAt)}` : "");
  return learningStatus === "paused" && expectedReturnAt
    ? `${text}, hẹn quay lại ${formatDate(expectedReturnAt)}`
    : text;
}

/** "Học từ 01/10/2026 đến 13/01/2027" */
export const studiedText = ({ joinedAt, leftAt }: Pick<PastClass, "joinedAt" | "leftAt">) =>
  `Học ${joinedAt ? `từ ${formatDate(joinedAt)} ` : ""}đến ${formatDate(leftAt)}`;
