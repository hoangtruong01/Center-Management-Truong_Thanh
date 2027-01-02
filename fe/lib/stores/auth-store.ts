import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import api, { expireSession, registerAuthBridge, syncWithOtherTabs } from "@/lib/api";
import { endServerSession } from "@/lib/auth/end-session";
import { AUTH_STORAGE_KEY, sharedSessionStorage } from "@/lib/auth/shared-session";
import socketService from "@/lib/socket";
import type { LearningStatus } from "@/lib/learning/api";
import { logError } from "@/lib/log";
import { loginRefusedMessage } from "@/lib/auth/login-refused";
import { clearDrafts } from "@/components/student/assignments/submission-draft";

export type UserRole = "student" | "teacher" | "parent" | "admin";

interface ApiErrorShape {
  response?: {
    status?: number;
    data?: {
      message?: string | string[];
      code?: string;
    };
  };
  message?: string;
}

// ---- Vai trò / cơ sở gửi kèm đăng nhập (SEC-03 3.4) ----
// BE mới kiểm vai trò và cơ sở SAU khi mật khẩu đúng, trả 403 kèm code.
// BE cũ (forbidNonWhitelisted) trả 400 "property role should not exist"
// → gọi lại MỘT lần chỉ với email + mật khẩu. Trang đăng nhập vẫn tự so
// vai trò/cơ sở sau đó, nên đăng nhập kiểu cũ vẫn an toàn.
export type LoginScope = { role?: string | null; branchId?: string | null };

const LOGIN_SCOPE_MESSAGES: Record<string, string> = {
  AUTH_ROLE_MISMATCH: "Tài khoản không đăng nhập được ở mục này",
  AUTH_BRANCH_MISMATCH: "Tài khoản không đăng nhập được ở cơ sở này",
};

/** 400 của BE cũ vì không biết trường role / branchId. */
export function isLegacyScopeRejection(error: unknown): boolean {
  const res = (error as ApiErrorShape)?.response;
  if (res?.status !== 400) return false;
  const raw = res.data?.message;
  const text = Array.isArray(raw) ? raw.join(" ") : String(raw ?? "");
  return /property (role|branchId) should not exist/i.test(text);
}

/**
 * SEC-03 (3.3): 429 khi đăng nhập. Có code AUTH_TOO_MANY_ATTEMPTS (sai 5 lần, khoá
 * theo email): câu của BE (kèm số phút). Không code (giới hạn theo IP): câu chờ chung.
 */
export function loginRateLimitMessage(error: unknown): string | null {
  const res = (error as ApiErrorShape)?.response;
  if (res?.status !== 429) return null;
  if (res.data?.code === "AUTH_TOO_MANY_ATTEMPTS") {
    const raw = res.data?.message;
    return typeof raw === "string" && raw
      ? raw
      : "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút";
  }
  return "Bạn thử đăng nhập quá nhanh. Vui lòng đợi một chút rồi thử lại.";
}

/** 403 sai vai trò / sai cơ sở: câu của BE; còn lại null. */
export function loginScopeErrorMessage(error: unknown): string | null {
  const res = (error as ApiErrorShape)?.response;
  if (res?.status !== 403) return null;
  const code = res.data?.code;
  return (code && LOGIN_SCOPE_MESSAGES[code]) || null;
}

// Helper function to translate error messages to Vietnamese
export function translateErrorMessage(
  error: unknown,
  defaultMessage: string,
): string {
  const typedError = error as ApiErrorShape;
  const status = typedError?.response?.status;
  const rawMessage =
    typedError?.response?.data?.message || typedError?.message || "";
  const message = Array.isArray(rawMessage)
    ? rawMessage.join(", ")
    : rawMessage;
  const msgLower = (typeof message === "string" ? message : "").toLowerCase();

  // HTTP status code based errors
  if (status === 401) {
    return "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại";
  }

  if (status === 403) {
    return "Bạn không có quyền thực hiện thao tác này";
  }

  if (status === 404) {
    if (
      msgLower.includes("user") ||
      msgLower.includes("account") ||
      msgLower.includes("tài khoản")
    ) {
      return "Tài khoản không tồn tại";
    }
    return "Không tìm thấy dữ liệu";
  }

  if (status === 409) {
    if (msgLower.includes("email")) {
      return "Email này đã được sử dụng. Vui lòng dùng email khác";
    }
    if (
      msgLower.includes("phone") ||
      msgLower.includes("điện thoại") ||
      msgLower.includes("sđt")
    ) {
      return "Số điện thoại này đã được sử dụng. Vui lòng dùng số khác";
    }
    if (
      msgLower.includes("already exists") ||
      msgLower.includes("duplicate") ||
      msgLower.includes("tồn tại")
    ) {
      return "Thông tin này đã tồn tại trong hệ thống";
    }
    return "Dữ liệu bị trùng lặp. Vui lòng kiểm tra lại";
  }

  if (status === 400) {
    if (msgLower.includes("email") && msgLower.includes("invalid")) {
      return "Email không hợp lệ";
    }
    if (msgLower.includes("phone") && msgLower.includes("invalid")) {
      return "Số điện thoại không hợp lệ";
    }
    if (msgLower.includes("password")) {
      if (
        msgLower.includes("weak") ||
        msgLower.includes("short") ||
        msgLower.includes("8")
      ) {
        return "Mật khẩu phải có ít nhất 8 ký tự";
      }
      return "Mật khẩu không hợp lệ";
    }
    if (msgLower.includes("required") || msgLower.includes("bắt buộc")) {
      return "Vui lòng điền đầy đủ thông tin bắt buộc";
    }
    return "Dữ liệu không hợp lệ. Vui lòng kiểm tra lại";
  }

  if (status === 500) {
    return "Lỗi hệ thống. Vui lòng thử lại sau";
  }

  // Message content based translation
  if (
    msgLower.includes("user already exists") ||
    msgLower.includes("already exists")
  ) {
    return "Tài khoản đã tồn tại";
  }
  if (
    msgLower.includes("user not found") ||
    msgLower.includes("account not found")
  ) {
    return "Tài khoản không tồn tại";
  }
  if (msgLower.includes("email already") || msgLower.includes("email exists")) {
    return "Email này đã được sử dụng";
  }
  if (msgLower.includes("phone already") || msgLower.includes("phone exists")) {
    return "Số điện thoại này đã được sử dụng";
  }
  if (msgLower.includes("network") || msgLower.includes("connection")) {
    return "Lỗi kết nối mạng. Vui lòng kiểm tra internet";
  }
  if (msgLower.includes("timeout")) {
    return "Yêu cầu quá thời gian. Vui lòng thử lại";
  }

  // Return the original message if it's already in Vietnamese or return default
  if (message && typeof message === "string" && message.length > 0) {
    // Check if message contains Vietnamese characters
    if (/[à-ỹÀ-Ỹ]/.test(message)) {
      return Array.isArray(message) ? message.join(", ") : message;
    }
  }

  return defaultMessage;
}

export interface User {
  _id: string;
  id?: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  branchId?: string;
  avatarUrl?: string;
  dateOfBirth?: string;
  status: "active" | "pending" | "locked";
  mustChangePassword?: boolean;
  createdAt?: string;
  updatedAt?: string;
  // Thông tin dành cho giáo viên
  subjects?: string[]; // Danh sách môn dạy
  teacherNote?: string; // Ghi chú về giáo viên
  qualification?: string; // Trình độ học vấn
  experienceYears?: number; // Số năm kinh nghiệm

  // Thông tin chung/bổ sung
  studentCode?: string;
  teacherCode?: string;
  parentCode?: string;
  gender?: string;
  parentName?: string;
  parentPhone?: string;
  childEmail?: string;
  hasScholarship?: boolean;
  scholarshipType?: "teacher_child" | "poor_family" | "orphan";
  scholarshipPercent?: number;
  // Trạng thái học (chỉ học sinh, máy chủ bản mới)
  learningStatus?: LearningStatus;
  learningStatusAt?: string | null;
  expectedReturnAt?: string | null;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  error: string | null;
  isAuthenticated: boolean;
  mustChangePassword: boolean;
}

interface AuthActions {
  /** scope: vai trò/cơ sở đã chọn; BE từ chối (403) nếu không khớp tài khoản. */
  login: (email: string, password: string, scope?: LoginScope) => Promise<User>;
  /** keepDrafts: hết phiên thì giữ bài nháp để HS đăng nhập lại làm tiếp. */
  logout: (options?: { keepDrafts?: boolean }) => void;
  /** Người dùng tự bấm đăng xuất: báo server kết thúc phiên rồi đăng xuất máy này. */
  signOut: () => void;
  clearError: () => void;
  setUser: (user: User) => void;
  /**
   * currentPassword: bắt buộc khi người dùng tự đổi; bỏ trống ở lần đổi bắt buộc.
   * tokensRotated = false: BE cũ không trả token mới (khi đó nên đăng xuất).
   */
  changePassword: (
    newPassword: string,
    currentPassword?: string,
  ) => Promise<{ tokensRotated: boolean }>;
  /** POST /auth/logout-all rồi đăng xuất máy này. Lỗi thì ném Error, KHÔNG đăng xuất. */
  logoutAll: () => Promise<void>;
  clearMustChangePassword: () => void;
  /** API báo tài khoản phải đổi mật khẩu (403 MUST_CHANGE_PASSWORD). */
  requireChangePassword: () => void;
}

interface LoginResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  mustChangePassword?: boolean;
}

export const useAuthStore = create<AuthState & AuthActions>()(
  persist(
    (set, get) => ({
      // State
      user: null,
      accessToken: null,
      refreshToken: null,
      isLoading: false,
      error: null,
      isAuthenticated: false,
      mustChangePassword: false,

      // Actions
      login: async (email: string, password: string, scope?: LoginScope) => {
        set({ isLoading: true, error: null });
        try {
          const body: Record<string, string> = { email, password };
          if (scope?.role) body.role = scope.role;
          if (scope?.branchId) body.branchId = scope.branchId;
          let response;
          try {
            response = await api.post<LoginResponse>("/auth/login", body);
          } catch (error: unknown) {
            const hadScope = "role" in body || "branchId" in body;
            if (!hadScope || !isLegacyScopeRejection(error)) throw error;
            // BE chưa cập nhật: gọi lại đúng 1 lần kiểu cũ.
            response = await api.post<LoginResponse>("/auth/login", {
              email,
              password,
            });
          }

          const { user, accessToken, refreshToken, mustChangePassword } =
            response.data;
          const userWithId = { ...user, id: user._id };

          set({
            user: userWithId,
            accessToken,
            refreshToken,
            isAuthenticated: true,
            isLoading: false,
            error: null,
            mustChangePassword: mustChangePassword || false,
          });

          return userWithId;
        } catch (error: unknown) {
          const message =
            loginRefusedMessage(error) ??
            loginScopeErrorMessage(error) ??
            loginRateLimitMessage(error) ??
            translateErrorMessage(error, "Đăng nhập thất bại");
          // Giữ phiên đang có: màn bảo trì cho đăng nhập quản trị khi máy còn phiên của người khác.
          set({ isLoading: false, error: message });
          throw new Error(message);
        }
      },

      logout: (options) => {
        if (!options?.keepDrafts) clearDrafts();
        // Ngắt socket chat và xoá dữ liệu của mọi store khác (import động để tránh vòng import).
        socketService.disconnect();
        void import("./reset-all")
          .then((m) => m.resetAllStores())
          .catch((error) => logError("Không đặt lại được dữ liệu:", error));
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
          error: null,
          mustChangePassword: false,
        });
      },

      signOut: () => {
        endServerSession(get().refreshToken);
        get().logout();
      },

      clearError: () => {
        set({ error: null });
      },

      setUser: (user: User) => {
        set({ user });
      },

      // Không bật isLoading chung: trang chủ sẽ thay cả màn bằng vòng xoay tải và
      // làm mất hộp đổi mật khẩu. Hộp tự có trạng thái "Đang xử lý".
      changePassword: async (newPassword: string, currentPassword?: string) => {
        set({ error: null });
        try {
          const res = await api.post<{
            accessToken?: string;
            refreshToken?: string;
          }>(
            "/auth/change-password",
            currentPassword ? { currentPassword, newPassword } : { newPassword },
          );
          // SEC-03 (3.2): server mới trả token mới (tự đổi mật khẩu thu hồi token cũ).
          // Server cũ không trả: giữ token hiện tại.
          const { accessToken, refreshToken } = res.data ?? {};
          const user = get().user;
          // Ghi một lần: tab khác nhận token mới cùng lúc với việc đã đổi mật khẩu.
          set({
            mustChangePassword: false,
            user: user ? { ...user, mustChangePassword: false } : null,
            ...(accessToken && refreshToken ? { accessToken, refreshToken } : {}),
          });
          if (accessToken) socketService.updateToken(accessToken);
          return { tokensRotated: Boolean(accessToken && refreshToken) };
        } catch (error: unknown) {
          const typedError = error as ApiErrorShape;
          const message =
            typedError.response?.status === 429
              ? "Bạn thử quá nhiều lần. Vui lòng đợi một chút rồi thử lại."
              : typedError.response?.data?.message || "Đổi mật khẩu thất bại";
          const normalizedMessage = Array.isArray(message)
            ? message.join(", ")
            : message;
          set({ error: normalizedMessage });
          throw new Error(normalizedMessage);
        }
      },

      logoutAll: async () => {
        try {
          await api.post("/auth/logout-all");
        } catch (error: unknown) {
          const typedError = error as ApiErrorShape;
          const raw =
            typedError.response?.status === 429
              ? "Bạn thử quá nhiều lần. Vui lòng đợi một chút rồi thử lại."
              : typedError.response?.data?.message ||
                "Không đăng xuất được các thiết bị. Vui lòng thử lại.";
          throw new Error(Array.isArray(raw) ? raw.join(", ") : raw);
        }
        get().logout();
      },

      clearMustChangePassword: () => {
        set({ mustChangePassword: false });
      },

      requireChangePassword: () => {
        const { isAuthenticated, mustChangePassword } = get();
        if (!isAuthenticated || mustChangePassword) return;
        set({ mustChangePassword: true });
      },
    }),
    {
      name: AUTH_STORAGE_KEY,
      storage: createJSONStorage(sharedSessionStorage),
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
);

// Interceptor của lib/api đọc/ghi token qua store, để token refresh không bị ghi đè bởi token cũ.
registerAuthBridge({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () => useAuthStore.getState().refreshToken,
  setTokens: (accessToken, refreshToken) =>
    useAuthStore.setState({ accessToken, refreshToken }),
  adoptSession: ({ user, accessToken, refreshToken }) =>
    useAuthStore.setState((state) => ({
      user,
      accessToken,
      refreshToken,
      isAuthenticated: true,
      error: null,
      // Tab khác vừa đổi mật khẩu xong thì đóng hộp đổi mật khẩu ở tab này.
      mustChangePassword: state.mustChangePassword && user?.mustChangePassword !== false,
    })),
  onSessionExpired: () =>
    useAuthStore.getState().logout({ keepDrafts: true }),
});

// Tab khác làm mới token, đăng xuất hoặc đổi tài khoản. Tab ngủ lâu, hoặc trang lấy lại bằng nút
// Back, có thể lỡ sự kiện storage nên đọc lại bản đã lưu khi được mở lên.
if (typeof window !== "undefined") {
  const follow = () => {
    const blocked = useAuthStore.getState().mustChangePassword;
    if (syncWithOtherTabs() === "ended") {
      expireSession();
    } else if (blocked && !useAuthStore.getState().mustChangePassword) {
      // Tab khác vừa đổi mật khẩu bắt buộc: nạp lại dữ liệu đã bị chặn ở tab này.
      window.location.reload();
    }
  };
  window.addEventListener("storage", (event) => {
    if (event.key === AUTH_STORAGE_KEY) follow();
  });
  window.addEventListener("pageshow", follow);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) follow();
  });
}

// API functions for forgot password and contact admin (không cần authentication)
export async function forgotPassword(
  email: string,
): Promise<{ success: boolean; message: string }> {
  try {
    const response = await api.post("/auth/forgot-password", { email });
    return response.data;
  } catch (error: unknown) {
    const message = translateErrorMessage(
      error,
      "Có lỗi xảy ra. Vui lòng thử lại.",
    );
    throw new Error(message);
  }
}

export async function contactAdmin(data: {
  name: string;
  /** Cần ít nhất email hoặc số điện thoại. */
  email?: string;
  phone?: string;
  message: string;
  type: "register" | "support" | "other";
}): Promise<{ success: boolean; message: string }> {
  try {
    const response = await api.post("/auth/contact-admin", data);
    return response.data;
  } catch (error: unknown) {
    const message = translateErrorMessage(
      error,
      "Có lỗi xảy ra. Vui lòng thử lại.",
    );
    throw new Error(message);
  }
}
