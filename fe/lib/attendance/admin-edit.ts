/** Admin xem và sửa điểm danh của từng em, kèm lý do và lịch sử sửa (ATT-02). */
import api from "@/lib/api";
import { fetchSessionRoster, type AttendanceMark, type RosterStudent } from "@/lib/attendance/lesson-roster";
import { addDays } from "@/lib/schedule/week";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { refId } from "@/lib/schedule/match-slots";
import { buildWeekSchedule, type Lesson, type ScheduleSession } from "@/lib/schedule/week-schedule";
import type { Class } from "@/lib/stores/classes-store";

interface DayRecord {
  sessionId?: string | { _id?: string } | null;
  studentId?: string | { _id?: string } | null;
  /** Chỉ admin nhận, BE cũ không có. */
  editCount?: number;
}

const fetchDayRecords = async (classId: string, day: string) => {
  const { data } = await api.get<DayRecord[]>("/attendance/by-class-date", {
    params: { classId, date: day },
  });
  return Array.isArray(data) ? data : [];
};

/** Các buổi của lớp trong ngày: buổi thật và ô lịch cố định chưa có buổi. */
export async function fetchDayLessons(classData: Class, date: Date): Promise<Lesson[]> {
  const day = localDateKey(date);
  const [{ data }, records] = await Promise.all([
    api.get<ScheduleSession[]>("/sessions/schedule", {
      params: {
        classId: classData._id,
        startDate: date.toISOString(),
        endDate: new Date(addDays(date, 1).getTime() - 1).toISOString(),
      },
    }),
    fetchDayRecords(classData._id, day),
  ]);
  const marked = new Set(records.map((r) => refId(r.sessionId)));
  const sessions = (Array.isArray(data) ? data : [])
    .filter((s) => refId(s.classId) === classData._id)
    // Lịch bỏ qua buổi chờ duyệt; đã có điểm danh thì buổi đã diễn ra, phải xem được.
    .map((s) => (s.status === "pending" && marked.has(s._id) ? { ...s, status: "approved" } : s));
  const week = buildWeekSchedule({
    weekStart: date,
    classes: [classData],
    sessions,
    records: undefined,
  });
  return week.find((d) => localDateKey(d.date) === day)?.lessons ?? [];
}

export interface AdminSheet {
  rows: RosterStudent[];
  /** Số lần sửa theo học sinh. */
  edits: ReadonlyMap<string, number>;
  /** BE đã có lý do và lịch sử sửa. BE cũ trả 400 khi nhận trường lạ nên không được gửi lý do. */
  hasReasons: boolean;
}

export async function fetchAdminSheet(classData: Class, lesson: Lesson, date: Date): Promise<AdminSheet> {
  const { sessionId } = lesson;
  if (!sessionId) {
    const rows = (classData.students ?? []).map((s) => ({
      studentId: s._id,
      name: s.name,
      detail: (s as { studentCode?: string }).studentCode ?? "",
      status: null,
      auto: false,
    }));
    return { rows, edits: new Map(), hasReasons: false };
  }
  const [roster, records] = await Promise.all([
    fetchSessionRoster(sessionId, undefined),
    fetchDayRecords(classData._id, localDateKey(date)),
  ]);
  return {
    rows: roster.students,
    edits: new Map(
      records
        .filter((r) => refId(r.sessionId) === sessionId)
        .map((r) => [refId(r.studentId), r.editCount ?? 0]),
    ),
    hasReasons: roster.lockedAt !== null,
  };
}

/** Sửa một em. Trả trạng thái BE đã ghi: em có đơn đã duyệt mà chọn vắng thì BE ghi có phép. */
export async function saveMark(
  lesson: Lesson,
  date: Date,
  mark: { studentId: string; status: AttendanceMark; reason?: string },
): Promise<AttendanceMark> {
  const params = { notify: "1" };
  if (lesson.sessionId) {
    const { data } = await api.post<{ status: AttendanceMark }>(
      "/attendance",
      { sessionId: lesson.sessionId, ...mark },
      { params },
    );
    return data.status;
  }
  const { studentId, status, reason } = mark;
  const { data } = await api.post<{ attendanceRecords?: { status: AttendanceMark }[] }>(
    "/attendance/timetable",
    {
      classId: lesson.classId,
      date: date.toISOString(),
      startTime: lesson.startTime,
      records: [{ studentId, status }],
      reason,
    },
    { params },
  );
  return data.attendanceRecords?.[0]?.status ?? status;
}

/** GET /attendance/history, cũ trước. */
export interface AttendanceChange {
  from: AttendanceMark;
  to: AttendanceMark;
  at: string;
  by: { _id: string; name?: string } | null;
  reason: string | null;
  /** leave: hệ thống đổi theo đơn xin nghỉ. */
  source: "manual" | "leave";
}

export const editorName = ({ by, source }: AttendanceChange) =>
  source === "leave" ? "Hệ thống, theo đơn xin nghỉ" : (by?.name ?? "Tài khoản đã xóa");
