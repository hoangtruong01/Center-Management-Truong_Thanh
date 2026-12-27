/**
 * Admin removes a makeup / exam session (DAT-03). The server decides whether
 * the session is archived (it has data) or deleted for good, so the app asks
 * GET /sessions/:id/delete-check first and names the real action. A server
 * without delete-check still deletes everything: nothing is sent to it.
 * (Users and classes cannot be removed from the app.)
 */
import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";

export interface DeleteCheck {
  mode: "archive" | "delete";
  warnings?: string[];
  attendanceCount?: number;
  blockedBy?: "FIXED_SCHEDULE" | null;
}

export type RemovePlan =
  /** ask the admin, then call removeSession */
  | { kind: "confirm"; action: "Lưu trữ" | "Xoá vĩnh viễn"; title: string; message: string }
  /** nothing can be removed: only explain */
  | { kind: "blocked"; title: string; message: string };

export const FIXED_SCHEDULE_TEXT =
  'Buổi này thuộc lịch cố định của lớp. Hãy mở buổi đó trên lịch rồi chọn "Nghỉ buổi này" để báo nghỉ; học sinh, phụ huynh và giáo viên sẽ nhận thông báo.';
export const OLD_SERVER_TEXT =
  "Máy chủ chưa được cập nhật nên chưa biết buổi này sẽ được lưu trữ hay xoá vĩnh viễn. Buổi học vẫn được giữ nguyên.";

const FIXED_SCHEDULE: RemovePlan = {
  kind: "blocked",
  title: "Chưa thể xoá buổi học",
  message: FIXED_SCHEDULE_TEXT,
};

export function planFrom(check: DeleteCheck | null | undefined): RemovePlan {
  if (check?.blockedBy === "FIXED_SCHEDULE") return FIXED_SCHEDULE;
  if (check?.mode === "archive") {
    const lines = ["Buổi học bị huỷ và rời khỏi danh sách. Dữ liệu điểm danh được giữ lại."];
    if (check.warnings?.includes("HAS_ATTENDANCE")) {
      const n = Number(check.attendanceCount) || 0;
      lines.push(`${n > 0 ? `${n} lượt` : "Các lượt"} điểm danh của buổi này sẽ không còn được tính.`);
    }
    return { kind: "confirm", action: "Lưu trữ", title: "Lưu trữ buổi học", message: lines.join("\n\n") };
  }
  if (check?.mode === "delete") {
    return {
      kind: "confirm",
      action: "Xoá vĩnh viễn",
      title: "Xoá vĩnh viễn buổi học",
      message: "Chưa có dữ liệu nào gắn với buổi học này. Xoá rồi thì không khôi phục được.",
    };
  }
  return { kind: "blocked", title: "Chưa kiểm tra được", message: OLD_SERVER_TEXT };
}

/** Nest answers "Cannot GET /…" when the route does not exist (server not updated yet). */
const isMissingRoute = (error: any) =>
  error?.response?.status === 404 &&
  /^Cannot GET /.test(String(error?.response?.data?.message ?? ""));

/** Never throws: a failed check blocks the removal and says why. */
export async function planRemoveSession(id: string): Promise<RemovePlan> {
  try {
    const { data } = await api.get<DeleteCheck>(`/sessions/${id}/delete-check`);
    return planFrom(data);
  } catch (error: any) {
    return {
      kind: "blocked",
      title: "Chưa kiểm tra được",
      message: isMissingRoute(error)
        ? OLD_SERVER_TEXT
        : friendlyError(error, "Chưa kiểm tra được buổi học này. Vui lòng thử lại."),
    };
  }
}

/** The answer says what was really done; it can differ from the check. */
export async function removeSession(id: string): Promise<string> {
  const { data } = await api.delete(`/sessions/${id}`);
  return data?.archived ? "Đã lưu trữ buổi học" : "Đã xoá vĩnh viễn buổi học";
}

export function removeErrorText(error: any): string {
  if (errorCode(error) === "SESSION_IN_FIXED_SCHEDULE") return FIXED_SCHEDULE_TEXT;
  return friendlyError(error, "Không thực hiện được, vui lòng thử lại.");
}
