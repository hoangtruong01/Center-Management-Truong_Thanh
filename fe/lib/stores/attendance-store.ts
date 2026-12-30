import { create } from "zustand";
import api from "@/lib/api";
import { normalizeAttendanceStats, type AttendanceStats } from "@/lib/attendance-rate";

/**
 * Nhờ BE gửi cảnh báo vắng/muộn khi lưu điểm danh. Dùng query, không dùng header riêng
 * (CORS chỉ cho Content-Type, Authorization). BE cũ bỏ qua tham số này.
 */
const NOTIFY_PARAMS = { notify: "1" } as const;

export interface AttendanceRecord {
  _id: string;
  id?: string;
  studentId: string;
  classId: string;
  sessionId:
    | string
    | {
        _id: string;
        startTime: string;
        endTime: string;
        classId: string | { _id: string; name: string };
        status: string;
      };
  status: "present" | "absent" | "late" | "excused";
  checkInTime?: string;
  notes?: string;
  note?: string;
  isMakeup?: boolean;
  markedBy: string;
  createdAt: string;
  // Populated
  student?: {
    _id: string;
    name: string;
  };
  class?: {
    _id: string;
    name: string;
  };
}

interface AttendanceState {
  records: AttendanceRecord[];
  isLoading: boolean;
  error: string | null;
  /** Khớp GET /attendance/statistics; rate null = chưa có buổi nào. */
  statistics: AttendanceStats | null;
}

interface AttendanceActions {
  fetchAttendance: (params?: FetchAttendanceParams) => Promise<void>;
  markAttendance: (data: MarkAttendanceData) => Promise<void>;
  /** Trả về trạng thái server đã ghi: có thể khác trạng thái vừa gửi (em có đơn đã duyệt). */
  markTimetableAttendance: (
    data: MarkTimetableAttendanceData,
  ) => Promise<{ attendanceRecords?: TimetableAttendanceRecord[] }>;
  fetchStatistics: (params: FetchStatisticsParams) => Promise<void>;
  clearError: () => void;
}

interface FetchAttendanceParams {
  studentId?: string;
  classId?: string;
  sessionId?: string;
  /** BE đọc from/to (ISO), không phải startDate/endDate. */
  from?: string;
  to?: string;
}

interface MarkAttendanceData {
  studentId: string;
  classId: string;
  sessionId: string;
  status: "present" | "absent" | "late" | "excused";
  notes?: string;
}

interface TimetableAttendanceRecord {
  studentId: string;
  status: "present" | "absent" | "late" | "excused";
}

interface MarkTimetableAttendanceData {
  classId: string;
  date: string;
  /** "HH:mm" */
  startTime: string;
  records: TimetableAttendanceRecord[];
  note?: string;
}

interface FetchStatisticsParams {
  studentId?: string;
  classId?: string;
}

export const useAttendanceStore = create<AttendanceState & AttendanceActions>(
  (set) => ({
    // State
    records: [],
    isLoading: false,
    error: null,
    statistics: null,

    // Actions
    fetchAttendance: async (params?: FetchAttendanceParams) => {
      set({ isLoading: true, error: null });
      try {
        const response = await api.get("/attendance", { params });
        const records = Array.isArray(response.data)
          ? response.data
          : response.data.attendance || [];

        set({
          records: records.map((r: AttendanceRecord) => ({ ...r, id: r._id })),
          isLoading: false,
        });
      } catch (error: any) {
        const message =
          error.response?.data?.message || "Lỗi khi tải dữ liệu điểm danh";
        set({ isLoading: false, error: message });
        throw new Error(message);
      }
    },

    markAttendance: async (data: MarkAttendanceData) => {
      set({ isLoading: true, error: null });
      try {
        // BE chỉ nhận sessionId, studentId, status, note (trường lạ bị 400).
        // ?notify=1: BE gửi cảnh báo vắng/muộn cho HS và PH (web không tự gửi nữa).
        const response = await api.post(
          "/attendance",
          {
            sessionId: data.sessionId,
            studentId: data.studentId,
            status: data.status,
            ...(data.notes ? { note: data.notes } : {}),
          },
          { params: NOTIFY_PARAMS },
        );
        const newRecord = { ...response.data, id: response.data._id };

        set((state) => ({
          records: [...state.records, newRecord],
          isLoading: false,
        }));
      } catch (error: any) {
        const message = error.response?.data?.message || "Lỗi khi điểm danh";
        set({ isLoading: false, error: message });
        throw new Error(message);
      }
    },

    markTimetableAttendance: async (data: MarkTimetableAttendanceData) => {
      set({ isLoading: true, error: null });
      try {
        const response = await api.post("/attendance/timetable", data, {
          params: NOTIFY_PARAMS,
        });
        const newRecords =
          response.data.attendanceRecords?.map((r: any) => ({
            ...r,
            id: r._id,
          })) || [];

        set((state) => ({
          records: [...state.records, ...newRecords],
          isLoading: false,
        }));

        return response.data;
      } catch (error: any) {
        const message = error.response?.data?.message || "Lỗi khi điểm danh";
        set({ isLoading: false, error: message });
        throw new Error(message, { cause: error });
      }
    },

    fetchStatistics: async (params: FetchStatisticsParams) => {
      set({ isLoading: true, error: null });
      try {
        const response = await api.get("/attendance/statistics", { params });
        set({
          statistics: normalizeAttendanceStats(response.data),
          isLoading: false,
        });
      } catch (error: any) {
        const message =
          error.response?.data?.message || "Lỗi khi tải thống kê điểm danh";
        set({ isLoading: false, error: message });
        throw new Error(message);
      }
    },

    clearError: () => {
      set({ error: null });
    },
  })
);
