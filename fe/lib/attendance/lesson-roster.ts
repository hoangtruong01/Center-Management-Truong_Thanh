/** Học sinh của một buổi để điểm danh, kèm trạng thái đã lưu của đúng buổi đó. */
import api from "@/lib/api";
import type { Class } from "@/lib/stores/classes-store";

export type AttendanceMark = "present" | "absent" | "late" | "excused";

export interface RosterStudent {
  studentId: string;
  name: string;
  /** Email với lớp mình; mã học sinh khi dạy thay (server không trả email). */
  detail: string;
  status: AttendanceMark | null;
  /** Hệ thống tự ghi vắng khi buổi kết thúc mà chưa điểm danh. */
  auto: boolean;
}

export interface SessionRoster {
  students: RosterStudent[];
  /** Lúc hệ thống ghi vắng em chưa điểm danh; null khi buổi không tự ghi vắng hoặc BE cũ. */
  autoAbsentAt: string | null;
  /** Người đang xem không sửa được buổi này nữa. */
  locked: boolean;
  /** 0 giờ của ngày đầu tiên giáo viên không sửa được; null khi BE cũ. */
  lockedAt: string | null;
}

interface SessionStudent {
  _id: string;
  name?: string;
  studentCode?: string | null;
  status: AttendanceMark | null;
  source: "manual" | "auto" | null;
}

/** Buổi theo lịch cố định chưa được mở: chưa thể có điểm danh, lấy danh sách của lớp. */
export function classRoster(classData: Class | undefined): RosterStudent[] {
  return (classData?.students ?? []).map((s) => ({
    studentId: s._id,
    name: s.name,
    detail: s.email,
    status: null,
    auto: false,
  }));
}

/** Giáo viên của lớp và giáo viên được gán dạy thay buổi này đều gọi được. */
export async function fetchSessionRoster(
  sessionId: string,
  classData: Class | undefined,
): Promise<SessionRoster> {
  const { data } = await api.get<{ students?: SessionStudent[] } & Partial<Omit<SessionRoster, "students">>>(
    `/attendance/session/${sessionId}/students`,
  );
  const emails = new Map(classData?.students?.map((s) => [s._id, s.email]));
  const students = (data.students ?? []).map((s) => ({
    studentId: s._id,
    name: s.name || "Học sinh",
    detail: emails.get(s._id) || s.studentCode || "",
    status: s.status,
    auto: s.status === "absent" && s.source === "auto",
  }));
  return {
    students,
    autoAbsentAt: data.autoAbsentAt ?? null,
    locked: data.locked ?? false,
    lockedAt: data.lockedAt ?? null,
  };
}
