import api from "@/lib/api";
import { translateErrorMessage } from "@/lib/stores/auth-store";

/** Loại bản ghi có thể lưu trữ hoặc xoá hẳn (trùng với đường dẫn API). */
export type ArchivableKind = "users" | "classes" | "sessions";

export interface ClassBrief {
  _id: string;
  name: string;
}

export interface DeleteCheck {
  /** archive: đã có dữ liệu phát sinh nên chỉ lưu trữ; delete: xoá hẳn được. */
  mode: "archive" | "delete";
  warnings: string[];
  activeClasses: ClassBrief[];
  /** Chỉ có với buổi học. */
  attendanceCount?: number;
  /** Buổi thường thuộc lịch cố định: không xoá hay lưu trữ được, chỉ báo nghỉ. */
  blockedBy?: "FIXED_SCHEDULE" | null;
}

/** BE quyết định lúc thực hiện, nên kết quả có thể khác lần kiểm tra trước đó. */
export type RemoveResult = { archived: true; warnings?: string[] } | { deleted: true };

export async function getDeleteCheck(kind: ArchivableKind, id: string): Promise<DeleteCheck> {
  const { data } = await api.get<DeleteCheck>(`/${kind}/${id}/delete-check`);
  return data;
}

export async function removeRecord(kind: ArchivableKind, id: string): Promise<RemoveResult> {
  const { data } = await api.delete<RemoveResult>(`/${kind}/${id}`);
  return data;
}

/** Về trạng thái trước khi lưu trữ. */
export async function restoreRecord(kind: ArchivableKind, id: string): Promise<void> {
  await api.post(`/${kind}/${id}/restore`);
}

export interface TeacherBrief {
  _id: string;
  name: string;
  subjects?: string[];
  branchId?: string;
}

/** Giáo viên nhận lớp được: chưa lưu trữ (BE đã bỏ sẵn) và không bị khoá. */
export async function fetchUsableTeachers(): Promise<TeacherBrief[]> {
  const { data } = await api.get<Array<TeacherBrief & { status?: string }>>("/users", {
    params: { role: "teacher" },
  });
  return data.filter((t) => t.status !== "locked");
}

/** Lớp đã lưu trữ chỉ nhận đúng một trường này, gửi thêm trường khác là bị từ chối. */
export async function changeClassTeacher(classId: string, teacherId: string): Promise<void> {
  await api.patch(`/classes/${classId}`, { teacherId });
}

interface ArchiveErrorBody {
  code?: string;
  message?: string | string[];
  classes?: ClassBrief[];
}

/** Câu báo lỗi, kèm các lớp giáo viên đang dạy nếu BE từ chối vì lý do đó. */
export function parseArchiveError(error: unknown): {
  message: string;
  classes: ClassBrief[];
  inFixedSchedule: boolean;
} {
  const body = (error as { response?: { data?: ArchiveErrorBody } })?.response?.data;
  // Lỗi có mã thì message của BE đã là câu tiếng Việt cho người dùng.
  const message =
    body?.code && typeof body.message === "string"
      ? body.message
      : translateErrorMessage(error, "Không thực hiện được, vui lòng thử lại");
  return {
    message,
    classes: body?.classes ?? [],
    inFixedSchedule: body?.code === "SESSION_IN_FIXED_SCHEDULE",
  };
}
