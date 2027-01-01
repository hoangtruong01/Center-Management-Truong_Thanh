import { create } from "zustand";
import api from "@/lib/api";
import type { AttendanceStats } from "@/lib/attendance-rate";
import type { LearningState } from "@/lib/learning/api";
import { logError } from "@/lib/log";
import { EMPTY_CHILD_DATA, loadChildData } from "@/lib/parent/load-child-data";
import { activeFirst, pickChild, rememberChild, rememberedChildId } from "@/lib/parent/select-child";

export interface ChildInfo extends LearningState {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  studentCode?: string;
  dateOfBirth?: string;
  avatarUrl?: string;
  /** Con đã lưu trữ: PH vẫn xem được lịch sử. */
  archivedAt?: string;
}

export interface ChildClassInfo {
  _id: string;
  name: string;
  description?: string;
  subject?: string;
  teacherName: string;
  teacherId?: string;
  schedule: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room?: string;
  }>;
  studentCount: number;
  /** Lớp đã kết thúc vẫn có tên con trong danh sách. */
  status?: string;
}

export interface ChildSession {
  _id: string;
  classId: string;
  className: string;
  date: string;
  startTime: string;
  endTime: string;
  /** regular = buổi thường, makeup = học bù, exam = kiểm tra. */
  type?: "regular" | "makeup" | "exam";
  title?: string;
  room?: string;
  teacherId?: string | { _id: string; name: string };
  cancelReason?: string;
  topic?: string;
  /** Trạng thái buổi ở BE. Store đã bỏ buổi "pending" nên thực tế chỉ còn approved/cancelled. */
  status: "pending" | "approved" | "cancelled";
  attendanceStatus?: "present" | "absent" | "late" | "excused" | null;
}

export interface ChildGrade {
  _id: string;
  title: string;
  className: string;
  classId?: string | null;
  teacherName?: string | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  assessedAt: string | null;
  weight?: number | null;
  type?: string | null;
  feedback?: string | null;
  dueDate?: string | null;
  submittedAt?: string | null;
}

/** Dữ liệu học của một con. */
export interface ChildData {
  classes: ChildClassInfo[];
  /** Mọi buổi đã duyệt hoặc đã huỷ (không gồm pending) của các lớp con đang học. */
  scheduleSessions: ChildSession[];
  recentGrades: ChildGrade[];
  attendanceRecords: Array<{
    _id: string;
    status: "present" | "absent" | "late" | "excused";
    sessionId:
      | {
          _id: string;
          startTime: string;
          classId: { _id: string; name: string } | string;
        }
      | string;
    createdAt: string;
  }>;
  attendanceStats: AttendanceStats;
}

export interface ParentDashboardData extends ChildData {
  /** Con đang xem. */
  child: ChildInfo | null;
  /** Mọi con đã liên kết (admin gán hoặc khớp email), con còn học đứng trước. */
  children: ChildInfo[];
}

interface ParentDashboardState {
  data: ParentDashboardData | null;
  /** Lớp của các con đã xem, để lịch cả nhà ở Tổng quan không phải tải lại. */
  classesByChild: Record<string, ChildClassInfo[]>;
  isLoading: boolean;
  error: string | null;
  parentId: string | null;
  /** Con đang xem vừa bị trung tâm bỏ liên kết; màn phụ huynh báo cho tới khi chọn con khác. */
  unlinkedName: string | null;
  /** Lần tải mới nhất. Kết quả của lần cũ (đổi con nhanh, đăng xuất) bị bỏ. */
  ticket: object | null;
}

interface ParentDashboardActions {
  fetchDashboardData: (parentId: string) => Promise<void>;
  /** Chuyển sang xem con khác và nhớ cho lần sau. */
  selectChild: (child: ChildInfo) => Promise<void>;
}

const LIST_ERROR = "Không tải được thông tin con. Vui lòng tải lại trang.";

export const useParentDashboardStore = create<
  ParentDashboardState & ParentDashboardActions
>((set, get) => {
  const fetchChildren = async (parentId: string) => {
    const res = await api.get<ChildInfo[]>(`/users/parent/${parentId}/children`);
    return activeFirst(res.data);
  };

  /** Tải dữ liệu của con. Con vừa bị bỏ liên kết thì chuyển sang con còn lại. */
  const load = async (parentId: string, list: ChildInfo[], picked: ChildInfo | null, ticket: object) => {
    const isStale = () => get().ticket !== ticket;
    let children = list;
    let child = picked;
    // Bỏ ngay số liệu của con trước, không để lẫn dưới tên con mới.
    set({ data: { ...EMPTY_CHILD_DATA, child, children } });

    let loaded = child ? await loadChildData(child._id) : null;
    if (isStale()) return;

    if (child && loaded?.denied) {
      children = await fetchChildren(parentId);
      if (isStale()) return;
      const lost = child;
      if (!children.some((c) => c._id === lost._id)) {
        child = pickChild(children, null, rememberedChildId(parentId));
        set({ data: { ...EMPTY_CHILD_DATA, child, children }, unlinkedName: lost.name });
        loaded = child ? await loadChildData(child._id) : null;
        if (isStale()) return;
      }
    }

    set({
      data: { ...(loaded?.data ?? EMPTY_CHILD_DATA), child, children },
      classesByChild:
        child && loaded && !loaded.failed
          ? { ...get().classesByChild, [child._id]: loaded.data.classes }
          : get().classesByChild,
      isLoading: false,
      error: child && loaded?.failed ? `Không tải được thông tin của ${child.name}. Vui lòng thử lại.` : null,
    });
  };

  return {
    data: null,
    classesByChild: {},
    isLoading: false,
    error: null,
    parentId: null,
    unlinkedName: null,
    ticket: null,

    fetchDashboardData: async (parentId) => {
      const ticket = {};
      set({ isLoading: true, error: null, parentId, ticket });
      try {
        const children = await fetchChildren(parentId);
        if (get().ticket !== ticket) return;
        const before = get().data?.child;
        const child = pickChild(children, before?._id, rememberedChildId(parentId));
        if (before && !children.some((c) => c._id === before._id)) set({ unlinkedName: before.name });
        await load(parentId, children, child, ticket);
      } catch (e) {
        logError("Không tải được danh sách con:", e);
        if (get().ticket === ticket) set({ data: null, isLoading: false, error: LIST_ERROR });
      }
    },

    selectChild: async (child) => {
      const { parentId, data } = get();
      if (!parentId || !data) return;
      rememberChild(parentId, child._id);
      const ticket = {};
      set({ isLoading: true, error: null, unlinkedName: null, ticket });
      try {
        await load(parentId, data.children, child, ticket);
      } catch (e) {
        logError("Không tải lại được danh sách con:", e);
        if (get().ticket === ticket) set({ data: null, isLoading: false, error: LIST_ERROR });
      }
    },
  };
});
