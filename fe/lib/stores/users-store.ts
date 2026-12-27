import { create } from "zustand";
import api from "@/lib/api";
import { parseArchiveError, removeRecord, type RemoveResult } from "@/lib/services/archive.service";
import type { User, UserRole } from "./auth-store";
import { translateErrorMessage } from "./auth-store";
import { cachedLoad, markListsStale } from "./cached-load";
import { logError } from "@/lib/log";

interface UsersState {
  /** Tải trọn theo vai trò, cho ô chọn và ô tìm. Màn Tài khoản tải theo trang, không dùng. */
  people: Partial<Record<UserRole, User[]>>;
  /** Tăng khi có tài khoản được thêm, sửa, lưu trữ hoặc khôi phục: danh sách đang mở tải lại. */
  version: number;
  selectedUser: User | null;
  isLoading: boolean;
  error: string | null;
}

interface UsersActions {
  /** Dùng lại kết quả trong 60 giây. */
  fetchPeople: (role: UserRole) => Promise<void>;
  /** Gọi khi tài khoản vừa đổi mà không qua store này (khôi phục, nhập từ file). */
  markChanged: () => void;
  fetchUserById: (id: string) => Promise<User>;
  /** tempPassword: mật khẩu tạm BE sinh khi không gửi password (chỉ có 1 lần). */
  createUser: (
    data: CreateUserData,
  ) => Promise<User & { tempPassword?: string }>;
  updateUser: (id: string, data: UpdateUserData) => Promise<User>;
  deleteUser: (id: string) => Promise<RemoveResult>;
  importUsers: (
    file: File,
    role: UserRole,
    branchId: string,
  ) => Promise<ImportResponse>;
  downloadTemplate: (role: UserRole) => Promise<void>;
  setSelectedUser: (user: User | null) => void;
  clearError: () => void;
  // Thêm methods mới cho giáo viên và môn học
  fetchSubjects: () => Promise<string[]>;
  fetchTeachersBySubject: (subject: string) => Promise<User[]>;
  fetchTeacherStatsBySubject: () => Promise<
    Array<{ subject: string; count: number }>
  >;
}

// Loại học bổng
export type ScholarshipType = "teacher_child" | "poor_family" | "orphan";

interface CreateUserData {
  name: string;
  email: string;
  phone?: string;
  /** Bỏ trống: BE sinh mật khẩu tạm ngẫu nhiên và trả về 1 lần (SEC-03 3.1). */
  password?: string;
  role: UserRole;
  branchId?: string;
  // Thông tin giáo viên
  subjects?: string[];
  teacherNote?: string;
  qualification?: string;
  experienceYears?: number;
  // Thông tin học bổng (dành cho học sinh)
  hasScholarship?: boolean;
  scholarshipType?: ScholarshipType;
  scholarshipPercent?: number;
}

interface UpdateUserData {
  name?: string;
  email?: string;
  phone?: string;
  password?: string;
  role?: UserRole;
  branchId?: string;
  status?: "active" | "pending" | "locked";
  avatarUrl?: string;
  dateOfBirth?: string;
  // Thông tin giáo viên
  subjects?: string[];
  teacherNote?: string;
  qualification?: string;
  experienceYears?: number;
  // Thông tin học bổng (dành cho học sinh)
  hasScholarship?: boolean;
  scholarshipType?: ScholarshipType;
  scholarshipPercent?: number;
}

interface ImportResult {
  success: boolean;
  row: number;
  email?: string;
  name?: string;
  error?: string;
  tempPassword?: string;
}

export interface ImportResponse {
  total: number;
  successful: number;
  failed: number;
  results: ImportResult[];
}

export const useUsersStore = create<UsersState & UsersActions>((set, get) => ({
  // State
  people: {},
  version: 0,
  selectedUser: null,
  isLoading: false,
  error: null,

  // Actions
  fetchPeople: (role) =>
    cachedLoad(
      `people:${role}`,
      async () => {
        try {
          const { data } = await api.get<User[]>("/users", { params: { role } });
          return data.map((u) => ({ ...u, id: u._id }));
        } catch (error) {
          throw new Error(translateErrorMessage(error, "Lỗi khi tải danh sách người dùng"));
        }
      },
      (list) => set((state) => ({ people: { ...state.people, [role]: list } })),
    ),

  markChanged: () => {
    markListsStale();
    set((state) => ({ version: state.version + 1 }));
  },

  fetchUserById: async (id: string) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get(`/users/${id}`);
      const user = { ...response.data, id: response.data._id };
      set({ selectedUser: user, isLoading: false });
      return user;
    } catch (error: any) {
      const message = translateErrorMessage(
        error,
        "Lỗi khi tải thông tin người dùng",
      );
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  createUser: async (data: CreateUserData) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/users", data);
      // Mật khẩu tạm chỉ trả cho người gọi để hiện 1 lần, không giữ trong store.
      const { tempPassword, ...created } = response.data as User & {
        tempPassword?: string;
      };
      const newUser = { ...created, id: created._id };

      get().markChanged();
      set({ isLoading: false });

      return { ...newUser, tempPassword };
    } catch (error: any) {
      const message = translateErrorMessage(error, "Lỗi khi tạo người dùng");
      set({ isLoading: false, error: message });
      // Throw error với message đã dịch
      const translatedError = new Error(message);
      (translatedError as any).originalError = error;
      throw translatedError;
    }
  },

  updateUser: async (id: string, data: UpdateUserData) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.patch(`/users/${id}`, data);
      const updatedUser = { ...response.data, id: response.data._id };

      get().markChanged();
      set((state) => ({
        selectedUser:
          state.selectedUser?._id === id ? updatedUser : state.selectedUser,
        isLoading: false,
      }));

      return updatedUser;
    } catch (error: any) {
      const message = translateErrorMessage(
        error,
        "Lỗi khi cập nhật người dùng",
      );
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  deleteUser: async (id: string) => {
    set({ isLoading: true, error: null });
    try {
      const result = await removeRecord("users", id);

      get().markChanged();
      set((state) => ({
        selectedUser:
          state.selectedUser?._id === id ? null : state.selectedUser,
        isLoading: false,
      }));
      return result;
    } catch (error: unknown) {
      set({ isLoading: false, error: parseArchiveError(error).message });
      throw error;
    }
  },

  importUsers: async (file: File, role: UserRole, branchId: string) => {
    set({ isLoading: true, error: null });
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("role", role);
      formData.append("branchId", branchId);

      const response = await api.post("/imports/users", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      get().markChanged();
      set({ isLoading: false });
      return response.data as ImportResponse;
    } catch (error: unknown) {
      // Lỗi file import (IMPORT_FILE_*...) đã có câu tiếng Việt rõ ràng từ BE:
      // dùng nguyên câu đó, các lỗi khác vẫn qua translateErrorMessage.
      const data = (
        error as { response?: { data?: { code?: unknown; message?: unknown } } }
      )?.response?.data;
      const message =
        typeof data?.code === "string" &&
        data.code.startsWith("IMPORT_") &&
        typeof data.message === "string"
          ? data.message
          : translateErrorMessage(error, "Lỗi khi import người dùng");
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  downloadTemplate: async (role: UserRole) => {
    try {
      const response = await api.get(`/imports/template?role=${role}`, {
        responseType: "blob",
      });

      const blob = new Blob([response.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `template_${role}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      const message = translateErrorMessage(error, "Lỗi khi tải template");
      set({ error: message });
      throw new Error(message);
    }
  },

  setSelectedUser: (user: User | null) => {
    set({ selectedUser: user });
  },

  clearError: () => {
    set({ error: null });
  },

  // Lấy danh sách môn học có sẵn
  fetchSubjects: async () => {
    try {
      const response = await api.get("/users/subjects/list");
      return response.data;
    } catch (error: any) {
      logError("Error fetching subjects:", error);
      return [];
    }
  },

  // Lấy giáo viên theo môn học
  fetchTeachersBySubject: async (subject: string) => {
    try {
      const response = await api.get(
        `/users/teachers/by-subject/${encodeURIComponent(subject)}`,
      );
      return response.data.map((u: User) => ({ ...u, id: u._id }));
    } catch (error: any) {
      logError("Error fetching teachers by subject:", error);
      return [];
    }
  },

  // Thống kê giáo viên theo môn học
  fetchTeacherStatsBySubject: async () => {
    try {
      const response = await api.get("/users/teachers/stats-by-subject");
      return response.data;
    } catch (error: any) {
      logError("Error fetching teacher stats:", error);
      return [];
    }
  },
}));
