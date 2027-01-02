import { create } from "zustand";
import api, {
  setAuthData,
  clearAuthData,
  endSessionOnServer,
  getAuthData,
  saveAuthUser,
  savePasswordChanged,
  saveTokens,
  setSessionListeners,
} from "@/lib/api";
import { resetSessionStores } from "./session-reset";
import socketService from "@/lib/socket";
import { router } from "expo-router";
import { closeAdminSignIn, isMaintenanceError, MAINTENANCE } from "@/lib/app-config/gate-store";
import { serverText } from "@/lib/errors";
import { forgetPushRegistration, unregisterPushToken } from "@/lib/push/push";
import {
  loginErrorMessage,
  loginRetryAfter,
  postLogin,
  type LoginScope,
} from "@/lib/auth/login-input";

export type UserRole = "student" | "teacher" | "parent" | "admin";

// Helper function to translate error messages to Vietnamese
export function translateErrorMessage(
  error: any,
  defaultMessage: string,
): string {
  const status = error?.response?.status;
  const message = error?.response?.data?.message || error?.message || "";
  const msgLower = (typeof message === "string" ? message : "").toLowerCase();

  // Messages the backend already wrote in Vietnamese are shown as they are
  // (except server crashes, which keep the generic text below).
  if (!(typeof status === "number" && status >= 500)) {
    const fromServer = serverText(error);
    if (fromServer) return fromServer;
  }

  // HTTP status code based errors (old English backend messages)
  if (status === 401) {
    if (msgLower.includes("password") || msgLower.includes("mật khẩu")) {
      return "Mật khẩu không chính xác";
    }
    if (
      msgLower.includes("invalid credentials") ||
      msgLower.includes("unauthorized")
    ) {
      return "Email hoặc mật khẩu không chính xác";
    }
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
    return "Dữ liệu không hợp lệ. Vui lòng kiểm tra lại";
  }

  if (status === 500) {
    return "Lỗi hệ thống. Vui lòng thử lại sau";
  }

  return defaultMessage;
}

export interface User {
  _id: string;
  email: string;
  name?: string;
  phone?: string;
  role: UserRole;
  branchId?: string;
  avatarUrl?: string;
  status?: string;
  childrenIds?: string[];
  childEmail?: string; // Email của con (dành cho phụ huynh)
}

// Helper to get display name from user
export const getUserDisplayName = (user: User | null): string => {
  if (!user) return "Người dùng";
  return user.name || "Người dùng";
};

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  error: string | null;
  isAuthenticated: boolean;
  /**
   * Account still on a default password: the server refuses everything but
   * POST /auth/change-password, so the app shows app/change-password.
   */
  mustChangePassword: boolean;

  // Actions
  /** scope: vai trò/cơ sở đã chọn; BE từ chối (403) nếu không khớp tài khoản. */
  login: (email: string, password: string, scope?: LoginScope) => Promise<User>;
  /** endedOnServer: the server has already ended the session (logout-all). */
  logout: (opts?: { endedOnServer?: boolean }) => Promise<void>;
  /**
   * SEC-03 (3.2): lưu token mới (POST /auth/change-password trả về). Tự đổi mật khẩu
   * thu hồi mọi token cũ, kể cả của máy này.
   */
  applyTokens: (accessToken: string, refreshToken: string) => Promise<void>;
  /** Mark the forced change as done (after POST /auth/change-password). */
  completePasswordChange: () => Promise<void>;
  loadAuthFromStorage: () => Promise<void>;
  updateUser: (user: User) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  // true until loadAuthFromStorage finishes, so app/index.tsx shows a spinner
  // instead of redirecting a signed-in user to the login screen on cold start.
  isLoading: true,
  error: null,
  isAuthenticated: false,
  mustChangePassword: false,

  login: async (email: string, password: string, scope?: LoginScope) => {
    set({ isLoading: true, error: null });
    try {
      const response = await postLogin(
        (body) => api.post("/auth/login", body),
        email,
        password,
        scope,
      );
      const { accessToken, refreshToken, user } = response.data;
      const mustChangePassword = response.data?.mustChangePassword === true;

      const authData = {
        state: {
          user,
          accessToken,
          refreshToken,
          isAuthenticated: true,
          mustChangePassword,
        },
      };
      await setAuthData(authData);

      set({
        user,
        accessToken,
        refreshToken,
        isAuthenticated: true,
        mustChangePassword,
        isLoading: false,
      });
      closeAdminSignIn();

      return user;
    } catch (error: any) {
      // Right password but not an admin: back to the maintenance screen, no message
      if (isMaintenanceError(error)) {
        closeAdminSignIn();
        set({ error: null, isLoading: false, isAuthenticated: false });
        throw Object.assign(new Error(MAINTENANCE), { maintenance: true });
      }
      // 400 (input refused by LoginDto) / 401 → sai email hoặc mật khẩu, bị khoá, chờ duyệt;
      // 403 sai vai trò / sai cơ sở → câu của BE
      const errorMessage =
        loginErrorMessage(error) ??
        translateErrorMessage(error, "Đăng nhập thất bại. Vui lòng thử lại");
      set({
        error: errorMessage,
        isLoading: false,
        isAuthenticated: false,
      });
      // 429: màn đăng nhập khoá nút trong retryAfter giây (SEC-03 3.3).
      throw Object.assign(new Error(errorMessage), {
        retryAfter: loginRetryAfter(error),
      });
    }
  },

  logout: async ({ endedOnServer = false } = {}) => {
    // While the session still exists: stop this phone getting the account's
    // pushes, then end the session on the server.
    const pushToken = await unregisterPushToken();
    if (!endedOnServer) await endSessionOnServer(pushToken);
    await clearAuthData();
    resetSessionStores();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      mustChangePassword: false,
      error: null,
    });
  },

  applyTokens: async (accessToken: string, refreshToken: string) => {
    await saveTokens(accessToken, refreshToken);
    set({ accessToken, refreshToken });
    socketService.updateToken(accessToken);
  },

  completePasswordChange: async () => {
    set({ mustChangePassword: false });
    await savePasswordChanged();
  },

  loadAuthFromStorage: async () => {
    set({ isLoading: true });
    try {
      const authData = await getAuthData();
      if (authData?.state) {
        set({
          user: authData.state.user,
          accessToken: authData.state.accessToken,
          refreshToken: authData.state.refreshToken,
          isAuthenticated: authData.state.isAuthenticated,
          mustChangePassword: authData.state.mustChangePassword === true,
          isLoading: false,
        });
      } else {
        set({ isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },

  updateUser: (user: User) => {
    set({ user });
    void saveAuthUser(user);
  },

  setError: (error: string | null) => set({ error }),
  clearError: () => set({ error: null }),
}));

// Keep the in-memory session in sync with what the API interceptor does.
setSessionListeners({
  onTokensRefreshed: (accessToken, refreshToken) => {
    useAuthStore.setState({ accessToken, refreshToken });
    socketService.updateToken(accessToken);
  },
  onSessionExpired: (message?: string) => {
    if (!useAuthStore.getState().isAuthenticated) return;
    void forgetPushRegistration();
    resetSessionStores();
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      mustChangePassword: false,
      error: message ?? "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại",
    });
    // (tabs)/_layout's <Redirect> only fires while the tabs are focused; on
    // root screens (payroll, grades, leaderboard…) navigate explicitly.
    try {
      router.replace("/(auth)/login");
    } catch (e) {
      console.warn("[auth] redirect to login failed", e);
    }
  },
  onMustChangePassword: () => {
    const { isAuthenticated, mustChangePassword } = useAuthStore.getState();
    // Several requests fail at once: navigate only on the first one.
    if (!isAuthenticated || mustChangePassword) return;
    // Not written to storage: a token refresh may be writing it at the same
    // time, and after a restart the server answers 403 again anyway.
    useAuthStore.setState({ mustChangePassword: true });
    try {
      router.replace("/change-password");
    } catch (e) {
      console.warn("[auth] redirect to change-password failed", e);
    }
  },
});
