import axios, {
  AxiosError,
  AxiosHeaders,
  AxiosRequestConfig,
} from "axios";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";

/**
 * Phát ra khi API trả 403 { code: "MUST_CHANGE_PASSWORD" }: tài khoản đang dùng mật khẩu
 * được cấp, mọi API (trừ đổi mật khẩu) bị chặn. MustChangePasswordGate lắng nghe để mở
 * hộp đổi mật khẩu. Dùng sự kiện thay vì import store để tránh vòng import api <-> store.
 */
export const MUST_CHANGE_PASSWORD_EVENT = "auth:must-change-password";
export const MUST_CHANGE_PASSWORD_CODE = "MUST_CHANGE_PASSWORD";

/**
 * Cầu nối tới auth-store (store đăng ký lúc khởi tạo). api.ts không import store để tránh
 * vòng import, nhưng mọi lần đọc / ghi token đều đi qua store: trước đây interceptor chỉ
 * ghi localStorage, rồi store (đang giữ token cũ trong bộ nhớ) ghi đè lại token cũ.
 */
export interface AuthBridge {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  setTokens: (accessToken: string, refreshToken: string) => void;
  /** Phiên hết hạn hẳn (refresh thất bại). */
  onSessionExpired: () => void;
}

let authBridge: AuthBridge | null = null;

export function registerAuthBridge(bridge: AuthBridge) {
  authBridge = bridge;
}

/** Dự phòng khi store chưa đăng ký (vd. module được dùng trước khi store nạp). */
function readPersistedTokens(): {
  accessToken: string | null;
  refreshToken: string | null;
} {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  try {
    const parsed = JSON.parse(localStorage.getItem("auth-storage") || "null");
    return {
      accessToken: parsed?.state?.accessToken ?? null,
      refreshToken: parsed?.state?.refreshToken ?? null,
    };
  } catch {
    return { accessToken: null, refreshToken: null };
  }
}

export function getAccessToken(): string | null {
  return authBridge
    ? authBridge.getAccessToken()
    : readPersistedTokens().accessToken;
}

// Create axios instance with default config
export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 10000,
});

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Chỉ một lần gọi /auth/refresh tại một thời điểm. Nhiều request cùng gặp 401 sẽ chờ chung
 * promise này (hàng đợi), tránh gửi nhiều refresh song song làm vô hiệu refresh token
 * của nhau.
 */
let refreshInFlight: Promise<string> | null = null;

/** Nghe mỗi lần có access token mới (vd. socket chat cập nhật token cho lần kết nối sau). */
const tokenRefreshListeners = new Set<(accessToken: string) => void>();

export function onAccessTokenRefreshed(
  listener: (accessToken: string) => void,
): () => void {
  tokenRefreshListeners.add(listener);
  return () => {
    tokenRefreshListeners.delete(listener);
  };
}

/**
 * Lấy access token mới bằng refresh token (dùng chung một lần gọi với interceptor).
 * Ném lỗi khi refresh thất bại; nơi gọi tự quyết định có gọi expireSession() hay không.
 */
export function refreshSession(): Promise<string> {
  return refreshAccessToken();
}

/** Phiên hết hạn hẳn: đăng xuất và về trang đăng nhập. */
export function expireSession() {
  if (authBridge) {
    authBridge.onSessionExpired();
  } else if (typeof window !== "undefined") {
    localStorage.removeItem("auth-storage");
  }
  if (typeof window !== "undefined") {
    window.location.href = "/";
  }
}

function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = authBridge
        ? authBridge.getRefreshToken()
        : readPersistedTokens().refreshToken;
      if (!refreshToken) throw new Error("Không có refresh token");

      const { data } = await axios.post<{
        accessToken: string;
        refreshToken: string;
      }>(`${API_BASE_URL}/auth/refresh`, { refreshToken });

      if (authBridge) {
        authBridge.setTokens(data.accessToken, data.refreshToken);
      } else if (typeof window !== "undefined") {
        // Store chưa nạp: ghi thẳng vào bản lưu của zustand persist.
        try {
          const parsed = JSON.parse(
            localStorage.getItem("auth-storage") || "null",
          );
          if (parsed?.state) {
            parsed.state.accessToken = data.accessToken;
            parsed.state.refreshToken = data.refreshToken;
            localStorage.setItem("auth-storage", JSON.stringify(parsed));
          }
        } catch {
          // bỏ qua: lần sau sẽ refresh lại
        }
      }
      tokenRefreshListeners.forEach((listener) => {
        try {
          listener(data.accessToken);
        } catch {
          // lỗi của một listener không được làm hỏng lần refresh
        }
      });
      return data.accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

const NO_REFRESH_PATHS = ["/auth/login", "/auth/refresh", "/auth/register"];

type RetriableConfig = AxiosRequestConfig & { _retry?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ code?: string }>) => {
    const originalRequest = error.config as RetriableConfig | undefined;

    if (
      error.response?.status === 403 &&
      error.response?.data?.code === MUST_CHANGE_PASSWORD_CODE &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new CustomEvent(MUST_CHANGE_PASSWORD_EVENT));
      return Promise.reject(error);
    }

    const url = originalRequest?.url || "";
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !NO_REFRESH_PATHS.some((p) => url.includes(p))
    ) {
      originalRequest._retry = true;
      try {
        const accessToken = await refreshAccessToken();
        // Ghi đè header cũ (request interceptor không đè Authorization đã có).
        originalRequest.headers = AxiosHeaders.from(
          originalRequest.headers as AxiosHeaders,
        ).set("Authorization", `Bearer ${accessToken}`);
        return api(originalRequest);
      } catch (refreshError) {
        // Refresh thất bại: phiên hết hạn hẳn, đăng xuất và về trang đăng nhập.
        expireSession();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

/**
 * Lỗi của apiRequest: message là câu của server (tiếng Việt), kèm `code` (mã lỗi cố định
 * của BE, nếu có) và `status` HTTP để màn hình xử lý theo mã thay vì theo câu chữ.
 */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** Mã lỗi BE (vd. "ASSIGNMENT_DUE_IN_PAST") của lỗi bất kỳ, nếu có. */
export function apiErrorCode(error: unknown): string | undefined {
  if (error instanceof ApiRequestError) return error.code;
  const data = (error as AxiosError<{ code?: unknown }>)?.response?.data;
  return typeof data?.code === "string" ? data.code : undefined;
}

/**
 * Cho các service cũ viết theo kiểu fetch(RequestInit): đi qua `api` dùng chung để có
 * token, refresh và xử lý 403 MUST_CHANGE_PASSWORD. Trả body, lỗi ném ApiRequestError
 * (message của server, kèm code và status).
 */
export async function apiRequest<T = unknown>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  let data: unknown;
  if (typeof options.body === "string") {
    try {
      data = JSON.parse(options.body);
    } catch {
      data = options.body;
    }
  } else if (options.body != null) {
    data = options.body;
  }
  try {
    const response = await api.request<T>({
      url: endpoint,
      method: (options.method as AxiosRequestConfig["method"]) || "GET",
      data,
    });
    return response.data;
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string | string[]; code?: unknown }>;
    const raw = err.response?.data?.message;
    const message = Array.isArray(raw) ? raw.join(", ") : raw;
    const status = err.response?.status;
    const code = typeof err.response?.data?.code === "string" ? err.response.data.code : undefined;
    if (message) throw new ApiRequestError(message, status, code);
    if (err.response) {
      throw new ApiRequestError(`Request failed with status ${status}`, status, code);
    }
    throw new ApiRequestError("Không kết nối được máy chủ. Vui lòng thử lại.");
  }
}

export default api;
