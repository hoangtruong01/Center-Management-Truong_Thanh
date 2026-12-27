/**
 * Danh sách "Đã lưu trữ" của tài khoản, lớp học và buổi học (DAT-03, chỉ admin).
 * Danh sách thường của BE đã bỏ sẵn bản ghi lưu trữ; ở đây gọi riêng ?archivedOnly=true.
 */
import api from "@/lib/api";
import { ROLE_LABEL } from "@/lib/approvals/requests";
import type { ArchivableKind } from "@/lib/services/archive.service";
import { SessionType, type Session } from "@/lib/stores/schedule-store";
import { plain } from "@/lib/text";

export interface ArchivedItem {
  _id: string;
  name: string;
  /** Dòng phụ dưới tên: vai trò và mã, giáo viên và sĩ số, hoặc ngày giờ học. */
  detail: string;
  archivedAt: string;
  reason?: string | null;
  /** Đã bỏ dấu, để tìm. */
  searchText: string;
  /** Chỉ lớp học: xếp giáo viên cùng cơ sở lên trước khi phải đổi giáo viên. */
  branchId?: string;
}

interface Archived {
  _id: string;
  archivedAt: string;
  archiveReason?: string | null;
}

interface ArchivedUser extends Archived {
  name: string;
  email: string;
  role: string;
  studentCode?: string;
  teacherCode?: string;
  parentCode?: string;
}

interface ArchivedClass extends Archived {
  name: string;
  teacherId?: { name: string } | null;
  branchId?: { _id: string } | string | null;
  studentIds?: unknown[];
}

const SESSION_TYPE_LABEL: Record<SessionType, string> = {
  [SessionType.Regular]: "Buổi thường",
  [SessionType.Makeup]: "Học bù",
  [SessionType.Exam]: "Kiểm tra",
};

const VN = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const WEEKDAYS = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

/** "20/12/2026" theo giờ Việt Nam. */
export const vnDate = (value: string) =>
  new Date(value).toLocaleDateString("vi-VN", {
    timeZone: VN,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

const vnTime = (value: string) =>
  new Date(value).toLocaleTimeString("vi-VN", { timeZone: VN, hour: "2-digit", minute: "2-digit" });

const vnWeekday = (value: string) =>
  WEEKDAYS[new Date(new Date(value).getTime() + VN_OFFSET_MS).getUTCDay()];

function item(
  record: Archived,
  name: string,
  detail: string,
  searchable: Array<string | undefined>,
): ArchivedItem {
  return {
    _id: record._id,
    name,
    detail,
    archivedAt: record.archivedAt,
    reason: record.archiveReason,
    searchText: plain([name, ...searchable].filter(Boolean).join(" ")),
  };
}

function fromUser(user: ArchivedUser): ArchivedItem {
  const code = user.studentCode || user.teacherCode || user.parentCode;
  const detail = `${ROLE_LABEL[user.role] ?? user.role} · ${code || user.email}`;
  return item(user, user.name, detail, [code, user.email]);
}

function fromClass(cls: ArchivedClass): ArchivedItem {
  const students = `${cls.studentIds?.length ?? 0} học sinh`;
  const teacher = cls.teacherId?.name;
  return {
    ...item(cls, cls.name, teacher ? `${teacher} · ${students}` : students, [teacher]),
    branchId: typeof cls.branchId === "string" ? cls.branchId : cls.branchId?._id,
  };
}

function fromSession(session: Session & Archived): ArchivedItem {
  const className = typeof session.classId === "object" ? session.classId?.name : undefined;
  const name = `${className ?? session.title ?? "Buổi học"} · ${SESSION_TYPE_LABEL[session.type]}`;
  const { startTime, endTime } = session;
  const detail = `${vnWeekday(startTime)}, ${vnDate(startTime)} · ${vnTime(startTime)} - ${vnTime(endTime)}`;
  return item(session, name, detail, [session.title, vnDate(startTime)]);
}

/** Lịch là đường duy nhất trả kèm tên lớp, và bắt buộc có khoảng ngày: lấy khoảng phủ hết. */
const ALL_TIME = { startDate: "2000-01-01T00:00:00.000Z", endDate: "2100-01-01T00:00:00.000Z" };

const LOADERS: Record<ArchivableKind, () => Promise<ArchivedItem[]>> = {
  users: async () => (await getArchived<ArchivedUser>("/users")).map(fromUser),
  classes: async () => (await getArchived<ArchivedClass>("/classes")).map(fromClass),
  sessions: async () =>
    (await getArchived<Session & Archived>("/sessions/schedule", ALL_TIME)).map(fromSession),
};

async function getArchived<T>(path: string, params: Record<string, string> = {}): Promise<T[]> {
  return (await api.get<T[]>(path, { params: { ...params, archivedOnly: "true" } })).data;
}

/** Mới lưu trữ xếp trước. */
export async function fetchArchived(kind: ArchivableKind): Promise<ArchivedItem[]> {
  const items = await LOADERS[kind]();
  return items.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}
