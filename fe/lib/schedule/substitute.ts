import type { Lesson } from "@/lib/schedule/week-schedule";

/**
 * Buổi do người khác dạy thay giáo viên của lớp. So theo id: hai giáo viên có thể trùng tên,
 * và danh sách lớp của mình tải lỗi không có nghĩa là mình đang dạy thay.
 * - "me": giáo viên đang xem dạy thay lớp người khác.
 * - "other": người khác dạy thay.
 */
export function substituteOf(lesson: Lesson, viewerId: string): "me" | "other" | null {
  if (!lesson.classId || !lesson.teacherId || lesson.teacherId === lesson.classTeacherId) {
    return null;
  }
  return lesson.teacherId === viewerId ? "me" : "other";
}

/** Buổi nghỉ không mở điểm danh: lưu sẽ tạo lại buổi cho ô này. Buổi không gắn lớp không có học sinh. */
export const canOpenAttendance = (lesson: Lesson) =>
  !!lesson.classId && lesson.attendance !== "cancelled";
