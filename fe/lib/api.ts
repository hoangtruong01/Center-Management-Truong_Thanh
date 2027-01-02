import axios, {
  AxiosError,
  AxiosHeaders,
  AxiosRequestConfig,
} from "axios";
import {
  AUTH_STORAGE_KEY,
  compareSaved,
  oneTabAtATime,
  readSavedSession,
  withoutSaving,
  type SavedSession,
} from "@/lib/auth/shared-session";
import { isTokenExpiring, tokenAccount } from "@/lib/auth/token";
import { announceSignInRefused, noteMaintenance, untilReopened } from "@/lib/maintenance";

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
  /** Nhận phiên mà tab khác vừa lưu (cùng tài khoản, hoặc tab này chưa đăng nhập). */
  adoptSession: (saved: SavedSession) => void;
  /** Phiên hết hạn hẳn (refresh thất bại, hoặc phiên bị thu hồi). message: câu báo nếu có. */
  onSessionExpired: (message?: string) => void;
}

let authBridge: AuthBridge | null = null;

export function registerAuthBridge(bridge: AuthBridge) {
  authBridge = bridge;
}

// Store chưa đăng ký (vd. module được dùng trước khi store nạp) thì đọc thẳng bản đã lưu.
export function getAccessToken(): string | null {
  return authBridge
    ? authBridge.getAccessToken()
    : (readSavedSession()?.accessToken ?? null);
}

function getRefreshToken(): string | null {
  return authBridge
    ? authBridge.getRefreshToken()
    : (readSavedSession()?.refreshToken ?? null);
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

function announceAccessToken(accessToken: string) {
  tokenRefreshListeners.forEach((listener) => {
    try {
      listener(accessToken);
    } catch {
      // lỗi của một listener không được làm hỏng lần refresh
    }
  });
}

/**
 * Lấy phiên mới nhất mà các tab dùng chung. "ended": tab khác đã đăng xuất hoặc đăng nhập
 * tài khoản khác, phiên của tab này không dùng tiếp được (nơi gọi quyết định rời trang).
 */
export function syncWithOtherTabs(): "kept" | "adopted" | "ended" {
  if (!authBridge) return "kept";
  const saved = readSavedSession();
  const state = compareSaved(authBridge.getAccessToken(), saved);
  if (state === "newer" && saved?.accessToken) {
    withoutSaving(saved, authBridge.adoptSession);
    announceAccessToken(saved.accessToken);
    return "adopted";
  }
  return state === "ended" ? "ended" : "kept";
}

/**
 * Lấy access token còn dùng được thay cho `rejected` (dùng chung một lần gọi với interceptor).
 * Ném lỗi khi không lấy được; nơi gọi dùng isSessionOver() để biết có phải đăng nhập lại không.
 */
export function refreshSession(rejected: string | null): Promise<string> {
  return refreshAccessToken(rejected);
}

/** Phiên của tab này không còn: hết refresh token, tab khác đăng xuất hoặc đổi tài khoản. */
class SessionEndedError extends Error {
  constructor() {
    super("Phiên đăng nhập đã kết thúc");
    this.name = "SessionEndedError";
  }
}

/**
 * Lỗi refresh có nghĩa là phải đăng nhập lại? Chỉ khi server từ chối token (400, 401, 403).
 * Mất mạng, 5xx, 429 thì phiên vẫn còn, lần gọi sau thử lại.
 */
export function isSessionOver(error: unknown): boolean {
  if (error instanceof SessionEndedError) return true;
  const status = (error as AxiosError)?.response?.status;
  return status === 400 || status === 401 || status === 403;
}

// ---- SEC-03 (3.2): phiên bị thu hồi (đổi mật khẩu, admin reset/khoá, đăng xuất mọi nơi) ----
export const SESSION_REVOKED_CODE = "AUTH_SESSION_REVOKED";
export const SESSION_REVOKED_MESSAGE =
  "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại";
/** Câu báo giữ qua lần chuyển trang về "/" (trang tải lại nên state/toast bị mất). */
const SESSION_NOTICE_KEY = "auth:session-notice";

export function isSessionRevoked(error: unknown): boolean {
  const res = (error as AxiosError<{ code?: string }>)?.response;
  return res?.status === 401 && res.data?.code === SESSION_REVOKED_CODE;
}

/**
 * 401 REVOKED: "retry" khi request gửi bằng token cũ trong khi đã có token mới
 * (vừa đổi mật khẩu, request chạy song song); còn lại "expire" (không refresh,
 * refresh token cũng đã bị thu hồi).
 */
export function revokedAction(
  used: string | null,
  currentAccessToken: string | null,
  alreadyRetried: boolean,
): "retry" | "expire" {
  if (!alreadyRetried && currentAccessToken && used && used !== currentAccessToken) {
    return "retry";
  }
  return "expire";
}

/** Màn đăng nhập đọc 1 lần câu báo của lần hết phiên trước (nếu có). */
export function takeSessionNotice(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const message = sessionStorage.getItem(SESSION_NOTICE_KEY);
    if (message) sessionStorage.removeItem(SESSION_NOTICE_KEY);
    return message;
  } catch {
    return null;
  }
}

/** Phiên hết hạn hẳn: đăng xuất và về trang đăng nhập. message: câu báo cho màn đăng nhập. */
export function expireSession(message?: string) {
  if (authBridge) {
    authBridge.onSessionExpired(message);
  } else if (typeof window !== "undefined") {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  }
  if (typeof window !== "undefined") {
    if (message) {
      try {
        sessionStorage.setItem(SESSION_NOTICE_KEY, message);
      } catch {
        // không lưu được thì chỉ mất câu báo
      }
    }
    window.location.href = "/";
  }
}

/** Chờ bản lưu của tab vừa giữ khoá truyền sang tab này (thường vài mili giây). */
const SYNC_STEP_MS = 25;
const SYNC_STEPS = 12;
const REFRESH_TIMEOUT_MS = 15_000;

function refreshAccessToken(rejected: string | null): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = oneTabAtATime((waited) => refreshOnce(rejected, waited))
      .catch(async (error: unknown) => {
        // Socket cũng làm mới token qua đây, nên ghi nhận bảo trì ngay tại chỗ.
        await noteMaintenance(error);
        throw error;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function refreshOnce(rejected: string | null, waited: boolean): Promise<string> {
  let state = syncWithOtherTabs();
  for (let i = 0; waited && i < SYNC_STEPS; i++) {
    if (state !== "kept" || getAccessToken() !== rejected) break;
    await new Promise((resolve) => setTimeout(resolve, SYNC_STEP_MS));
    state = syncWithOtherTabs();
  }
  if (state === "ended") throw new SessionEndedError();

  // Tab khác hoặc request khác vừa làm mới xong: dùng luôn, không gọi server.
  const current = getAccessToken();
  if (current && current !== rejected && !isTokenExpiring(current)) return current;

  const refreshToken = getRefreshToken();
  if (!refreshToken) throw new SessionEndedError();
  const { data } = await axios.post<{ accessToken: string; refreshToken: string }>(
    `${API_BASE_URL}/auth/refresh`,
    { refreshToken },
    { timeout: REFRESH_TIMEOUT_MS },
  );
  // Đã đăng xuất hoặc đổi tài khoản trong lúc chờ: bỏ token vừa nhận.
  if (getRefreshToken() !== refreshToken) {
    throw new Error("Phiên đăng nhập đã đổi trong lúc làm mới");
  }

  if (authBridge) {
    authBridge.setTokens(data.accessToken, data.refreshToken);
  } else if (typeof window !== "undefined") {
    // Store chưa nạp: ghi thẳng vào bản lưu của zustand persist.
    try {
      const parsed = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null");
      if (parsed?.state) {
        parsed.state.accessToken = data.accessToken;
        parsed.state.refreshToken = data.refreshToken;
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(parsed));
      }
    } catch {
      // bỏ qua: lần sau sẽ refresh lại
    }
  }
  announceAccessToken(data.accessToken);
  return data.accessToken;
}

const NO_REFRESH_PATHS = ["/auth/login", "/auth/refresh", "/auth/register"];

type RetriableConfig = AxiosRequestConfig & {
  _retry?: boolean;
  _revokedRetry?: boolean;
};

/** Token mà request đã gửi đi. */
function sentToken(config: RetriableConfig | undefined): string | null {
  const value = AxiosHeaders.from((config?.headers ?? {}) as AxiosHeaders).get("Authorization");
  return typeof value === "string" ? (/^Bearer\s+(.+)$/i.exec(value)?.[1] ?? null) : null;
}

/** Ghi đè token cũ của request (request interceptor không đè Authorization đã có). */
function withToken(config: RetriableConfig, accessToken: string): AxiosHeaders {
  return AxiosHeaders.from((config.headers ?? {}) as AxiosHeaders).set(
    "Authorization",
    `Bearer ${accessToken}`,
  );
}

/**
 * Đang bảo trì: yêu cầu đọc thì chờ rồi gửi lại, nên màn đang mở tự có dữ liệu khi hết bảo trì.
 * Yêu cầu ghi và tải file thì báo lỗi cho nơi gọi, để người dùng tự bấm lại.
 */
async function afterMaintenance(error: AxiosError, config: RetriableConfig | undefined) {
  const isRead = config?.method?.toLowerCase() === "get" && config.responseType !== "blob";
  if (!config || !isRead) return Promise.reject(error);
  const used = sentToken(config);
  await untilReopened();
  const current = getAccessToken();
  // Trong lúc chờ đã đổi tài khoản hoặc đăng xuất.
  if (used && (!current || tokenAccount(current) !== tokenAccount(used))) return Promise.reject(error);
  config._retry = false;
  if (current) config.headers = withToken(config, current);
  return api(config);
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ code?: string }>) => {
    const originalRequest = error.config as RetriableConfig | undefined;

    if (await noteMaintenance(error)) {
      if (originalRequest?.url?.includes("/auth/login")) announceSignInRefused();
      return afterMaintenance(error, originalRequest);
    }

    if (
      error.response?.status === 403 &&
      error.response?.data?.code === MUST_CHANGE_PASSWORD_CODE &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new CustomEvent(MUST_CHANGE_PASSWORD_EVENT));
      return Promise.reject(error);
    }

    const url = originalRequest?.url || "";
    const used = sentToken(originalRequest);

    // Request của tài khoản trước trả về sau khi đã đăng nhập tài khoản khác: không gửi lại
    // bằng token của người mới, cũng không kết thúc phiên của họ.
    if (error.response?.status === 401 && used && !NO_REFRESH_PATHS.some((p) => url.includes(p))) {
      const current = getAccessToken();
      if (current && tokenAccount(current) !== tokenAccount(used)) {
        return Promise.reject(error);
      }
    }

    // SEC-03 (3.2): phiên bị thu hồi: không refresh, kết thúc phiên kèm câu báo.
    if (
      isSessionRevoked(error) &&
      originalRequest &&
      !NO_REFRESH_PATHS.some((p) => url.includes(p))
    ) {
      // Tab khác vừa đổi mật khẩu thì đã lưu token mới.
      const ended = syncWithOtherTabs() === "ended";
      const current = getAccessToken();
      const action = revokedAction(used, current, !!originalRequest._revokedRetry);
      if (!ended && action === "retry" && current) {
        originalRequest._revokedRetry = true;
        originalRequest.headers = withToken(originalRequest, current);
        return api(originalRequest);
      }
      expireSession(ended ? undefined : SESSION_REVOKED_MESSAGE);
      return Promise.reject(error);
    }

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !NO_REFRESH_PATHS.some((p) => url.includes(p))
    ) {
      originalRequest._retry = true;
      try {
        const accessToken = await refreshAccessToken(used);
        originalRequest.headers = withToken(originalRequest, accessToken);
      } catch (refreshError) {
        // Phiên hết hạn hẳn: đăng xuất và về trang đăng nhập. Mất mạng thì giữ phiên.
        if (isSessionOver(refreshError)) {
          expireSession(
            isSessionRevoked(refreshError) ? SESSION_REVOKED_MESSAGE : undefined,
          );
        }
        if (await noteMaintenance(refreshError)) {
          return afterMaintenance(refreshError as AxiosError, originalRequest);
        }
        return Promise.reject(refreshError);
      }
      return api(originalRequest);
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

/** Máy chủ bản cũ chưa có đường dẫn này (404 của Nest), khác với 404 vì không thấy bản ghi. */
export function isMissingRoute(error: unknown): boolean {
  const response = (error as AxiosError<{ message?: unknown }>)?.response;
  return response?.status === 404 && /^Cannot (GET|POST|PATCH) /.test(String(response.data?.message));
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
