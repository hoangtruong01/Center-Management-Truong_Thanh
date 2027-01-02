import axios from "axios";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL } from "./config";
import { createAuthStorage } from "./auth/auth-storage";
import { copyRoute } from "./offline/saved-copies";
import { savedCopies, setCopyState } from "./offline/saved-copy-status";
import { reportNetworkFailure, reportNetworkSuccess } from "./network-status";
import { isMaintenanceError, reportMaintenance, whenOpen } from "./app-config/gate-store";
import {
  isSessionRevoked,
  MSG_SESSION_REVOKED,
  revokedAction,
} from "./auth/session-tokens";

export { API_BASE_URL };

// Create axios instance with default config
export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

// Session on the phone: tokens in SecureStore, user in AsyncStorage (UXM-08).
const authStorage = createAuthStorage(SecureStore, AsyncStorage);

export const getAuthData = async (): Promise<any> => {
  try {
    return await authStorage.get();
  } catch (e) {
    console.error("Error getting auth data:", e);
  }
  return null;
};

export const setAuthData = async (data: any) => {
  try {
    await authStorage.set(data);
  } catch (e) {
    console.error("Error setting auth data:", e);
  }
};

/**
 * Changes some fields of the stored session without touching the others.
 * False when there is no session, or when `onlyIfRefreshToken` is no longer the
 * stored one. A failed write is not a lost session: true.
 */
const patchAuthData = async (
  fields: { accessToken?: string; refreshToken?: string; mustChangePassword?: boolean },
  onlyIfRefreshToken?: string,
): Promise<boolean> => {
  try {
    return await authStorage.patch(fields, onlyIfRefreshToken);
  } catch (e) {
    console.error("Error saving auth data:", e);
    return true;
  }
};

export const saveTokens = (accessToken: string, refreshToken: string) =>
  patchAuthData({ accessToken, refreshToken });

export const savePasswordChanged = () => patchAuthData({ mustChangePassword: false });

/** Profile only: a token refresh may be saving new tokens at the same time. */
export const saveAuthUser = async (user: unknown) => {
  try {
    await authStorage.setUser(user);
  } catch (e) {
    console.error("Error saving profile:", e);
  }
};

export const clearAuthData = async () => {
  await authStorage.clear();
};

// --- Session-scoped requests ---------------------------------------------------
// Every request belongs to the session it was started in. On logout / session
// end, abortSessionRequests() cancels what is still in flight and drops the
// answers that arrive late, so a slow response of the previous account can
// never be written into the (reset) stores of the next one.
let sessionGeneration = 0;
let sessionController = new AbortController();

/** Called by resetSessionStores (logout, session expired). */
export const abortSessionRequests = () => {
  sessionGeneration++;
  sessionController.abort();
  sessionController = new AbortController();
};

const isStaleRequest = (config: any) =>
  !!config &&
  typeof config._session === "number" &&
  config._session !== sessionGeneration;

// The caller belongs to a session that is over: leave its promise pending so
// no then / catch / finally of the old screen or store runs (it would write
// data or an error message into the next account's state).
const dropForEndedSession = () => new Promise<never>(() => {});

// Request interceptor - add auth token to requests
api.interceptors.request.use(
  async (config) => {
    // Tag synchronously, before any await. A retried request (after a token
    // refresh) keeps its original session and signal.
    const tagged = config as any;
    const fresh = typeof tagged._session !== "number";
    const ownSignal = !config.signal;
    if (fresh) {
      tagged._session = sessionGeneration;
      if (ownSignal) config.signal = sessionController.signal;
    }
    const authData = await getAuthData();
    const account = authData?.state?.user;
    if (account?.role === "student" || account?.role === "parent") {
      // Whose saved copy this answer is / may be replaced by when offline
      tagged._copyOwner = String(account._id ?? account.id ?? "");
    }
    if (authData?.state?.accessToken) {
      config.headers.Authorization = `Bearer ${authData.state.accessToken}`;
    } else if (fresh) {
      // No account (login screen: branches, login itself…): device-level
      // request, not tied to a session, never cancelled by a logout.
      delete tagged._session;
      if (ownSignal) delete config.signal;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// --- Maintenance (PLT-20) ------------------------------------------------------
// Refused with 503 MAINTENANCE: the app is covered by the maintenance screen, so
// the caller waits instead of showing an error under it. Once it is over,
// reading is asked again and the screen fills itself; anything else is handed
// back as failed, never sent again on its own.
const waitingReads = new Map<string, Promise<unknown>>();

const afterMaintenance = (error: any, request: any): Promise<unknown> => {
  const wait = async () => {
    await whenOpen();
    if (isStaleRequest(request)) return dropForEndedSession();
    if (request.method !== "get") throw error;
    delete request._retry;
    return api(request);
  };
  if (request.method !== "get") return wait();
  // Screens that keep asking must not all ask at once when it is over
  const key = JSON.stringify([request._session, request.url, request.params]);
  const same = waitingReads.get(key);
  if (same) return same;
  const first = wait().finally(() => waitingReads.delete(key));
  waitingReads.set(key, first);
  return first;
};

// --- Session listeners -------------------------------------------------------
// auth-store registers these so the interceptor can keep the in-memory session
// in sync without importing the store (which would create an import cycle).
type SessionListeners = {
  onTokensRefreshed?: (accessToken: string, refreshToken: string) => void;
  /** message: câu báo cho màn đăng nhập (vd. phiên bị thu hồi). */
  onSessionExpired?: (message?: string) => void;
  /** Server refused the request until the default password is changed. */
  onMustChangePassword?: () => void;
};
let sessionListeners: SessionListeners = {};
export const setSessionListeners = (listeners: SessionListeners) => {
  sessionListeners = listeners;
};

// Requests that must never trigger a refresh (avoid loops / wrong-password 401s)
// "/auth/logout-all" is not one of them: it needs a valid access token.
const AUTH_ENDPOINTS = ["/auth/login", "/auth/refresh", "/auth/logout"];
const isAuthEndpoint = (url?: string) =>
  !!url && AUTH_ENDPOINTS.some((p) => url.split("?")[0].endsWith(p));

/**
 * 403 sent for accounts still on a default password (imported / created by
 * an admin): every route except POST /auth/change-password is refused. The
 * session is valid, so this must not log the user out, and data queued on
 * the phone must be kept for after the change.
 */
export const MUST_CHANGE_PASSWORD = "MUST_CHANGE_PASSWORD";
export const isMustChangePassword = (error: any) =>
  error?.response?.status === 403 &&
  error?.response?.data?.code === MUST_CHANGE_PASSWORD;

/** True when the request never reached the server (offline, DNS, timeout). */
export const isNetworkError = (error: any) =>
  !!error && !error.response && (error.isAxiosError || error.request != null);

// Single-flight refresh: when several requests get 401 at the same time, only
// one refresh call is made and the others wait for its result. Without this,
// the second refresh uses an already-rotated refresh token and logs the user out.
let refreshPromise: Promise<string> | null = null;

const NO_REFRESH_TOKEN = "NO_REFRESH_TOKEN";
const SESSION_CHANGED = "SESSION_CHANGED";

/**
 * Only a real rejection of the refresh token ends the session. 5xx, 429,
 * timeouts and offline are temporary: keep the session, the next request
 * will try again.
 */
const isRefreshRejected = (error: any) => {
  if (error?.message === NO_REFRESH_TOKEN) return true;
  const status = error?.response?.status;
  return status === 400 || status === 401 || status === 403;
};

const refreshAccessToken = (): Promise<string> => {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const authData = await getAuthData();
      const currentRefresh = authData?.state?.refreshToken;
      if (!currentRefresh) throw new Error(NO_REFRESH_TOKEN);

      let response;
      try {
        response = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken: currentRefresh },
          { timeout: 30000 },
        );
      } catch (error) {
        // Refused because the user logged out meanwhile (the server ended that
        // session): it says nothing about the session now on the phone.
        if ((await getAuthData())?.state?.refreshToken !== currentRefresh) {
          throw new Error(SESSION_CHANGED);
        }
        throw error;
      }
      const { accessToken } = response.data;
      const refreshToken = response.data.refreshToken ?? currentRefresh;

      // The user may have logged out (or another account logged in) while the
      // refresh was in flight: never write the old session back.
      if (!(await patchAuthData({ accessToken, refreshToken }, currentRefresh))) {
        throw new Error(SESSION_CHANGED);
      }
      sessionListeners.onTokensRefreshed?.(accessToken, refreshToken);
      return accessToken as string;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
};

/** How long signing out may wait for the server; the request itself goes on. */
const LOGOUT_WAIT_MS = 3000;

/**
 * Signing out: tells the server to end this phone's session (DAT-08), before
 * the tokens are deleted here. Best effort, never throws: offline, an error or
 * an older server without the route (404) must not keep anyone signed in.
 * Sent outside `api`, so clearing the session does not cancel it.
 */
export const endSessionOnServer = async (pushToken?: string): Promise<void> => {
  const session = sessionGeneration;
  const storedRefresh = async (): Promise<string | undefined> =>
    (await getAuthData())?.state?.refreshToken;

  const send = async () => {
    let refreshToken = await storedRefresh();
    if (refreshPromise) {
      // About to be replaced: send the new one. If this takes so long that the
      // phone is signed out by then, the old one still ends the same session.
      await refreshPromise.catch(() => {});
      const newer = await storedRefresh();
      if (newer && session === sessionGeneration) refreshToken = newer;
    }
    if (!refreshToken) return;
    await axios.post(
      `${API_BASE_URL}/auth/logout`,
      { refreshToken, ...(pushToken ? { pushToken } : {}) },
      { timeout: 8000 },
    );
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    send().catch(() => {}),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, LOGOUT_WAIT_MS); }),
  ]);
  clearTimeout(timer);
};

/** Access token of the current session (null when logged out). */
export const getAccessToken = async (): Promise<string | null> =>
  (await getAuthData())?.state?.accessToken ?? null;

/**
 * For requests made outside axios (file downloads with a Bearer header):
 * after a 401, get a new access token through the same single-flight refresh.
 * Returns null when the session could not be refreshed.
 */
export const refreshAccessTokenForDownload = async (): Promise<string | null> => {
  try {
    return await refreshAccessToken();
  } catch (error: any) {
    if (isMaintenanceError(error)) reportMaintenance(error.response.data);
    if (isRefreshRejected(error) && error?.message !== SESSION_CHANGED) {
      await clearAuthData();
      sessionListeners.onSessionExpired?.(
        isSessionRevoked(error) ? MSG_SESSION_REVOKED : undefined,
      );
    }
    return null;
  }
};

// Response interceptor - handle errors and token refresh
api.interceptors.response.use(
  (response) => {
    reportNetworkSuccess();
    if (isStaleRequest(response.config)) return dropForEndedSession();
    const owner = (response.config as any)._copyOwner;
    if (owner) {
      void savedCopies.save(owner, response.config, response.data);
      setCopyState(copyRoute(response.config)?.kind, null);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    if (error?.response) reportNetworkSuccess();
    else if (isNetworkError(error) && !axios.isCancel(error)) {
      reportNetworkFailure(); // probe, then show the offline banner if needed
    }

    // Cancelled by abortSessionRequests, or answered after the session ended.
    if (isStaleRequest(originalRequest)) return dropForEndedSession();

    // Server unreachable: the last copy saved on the phone, if this is one of
    // the few saved answers. A refusal deletes the copy instead.
    const copyOwner = originalRequest?._copyOwner;
    const copy = copyOwner ? copyRoute(originalRequest) : null;
    if (copy) {
      const status = error?.response?.status;
      if (isNetworkError(error) && !axios.isCancel(error)) {
        const saved = await savedCopies.read(copyOwner, originalRequest);
        if (isStaleRequest(originalRequest)) return dropForEndedSession();
        setCopyState(copy.kind, saved ? saved.at : "missing");
        if (saved) {
          return { data: saved.data, status: 200, statusText: "saved copy", headers: {}, config: originalRequest };
        }
      } else if (!isMustChangePassword(error) && (status === 403 || status === 404)) {
        void savedCopies.remove(copyOwner, originalRequest);
      }
    }

    if (isMaintenanceError(error)) {
      const admin = (await getAuthData())?.state?.user?.role === "admin";
      if (isStaleRequest(originalRequest)) return dropForEndedSession();
      reportMaintenance(error.response.data);
      // The login screen says so itself; an admin is not behind the cover
      if (!originalRequest || admin || isAuthEndpoint(originalRequest.url)) return Promise.reject(error);
      return afterMaintenance(error, originalRequest);
    }

    if (isMustChangePassword(error)) {
      sessionListeners.onMustChangePassword?.();
      return Promise.reject(error);
    }

    // SEC-03 (3.2): phiên đã bị thu hồi (đổi mật khẩu, reset, khoá, đăng xuất mọi
    // thiết bị). Không refresh: refresh token cũng đã bị thu hồi.
    if (
      isSessionRevoked(error) &&
      originalRequest &&
      !isAuthEndpoint(originalRequest.url)
    ) {
      const current = (await getAuthData())?.state?.accessToken ?? null;
      const action = revokedAction(
        originalRequest.headers?.Authorization,
        current,
        !!originalRequest._revokedRetry,
      );
      if (action === "retry") {
        // Request chạy song song lúc vừa đổi mật khẩu: gửi lại bằng token mới
        // (request interceptor gắn token hiện tại).
        originalRequest._revokedRetry = true;
        return api(originalRequest);
      }
      await clearAuthData();
      sessionListeners.onSessionExpired?.(MSG_SESSION_REVOKED);
      return isStaleRequest(originalRequest)
        ? dropForEndedSession()
        : Promise.reject(error);
    }

    // If 401 and not already retrying, try to refresh token
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthEndpoint(originalRequest.url)
    ) {
      originalRequest._retry = true;

      try {
        const accessToken = await refreshAccessToken();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return api(originalRequest);
      } catch (refreshError: any) {
        // Session already changed (logout / other account): leave it alone,
        // and don't hand the old caller an error to write into new state.
        if (refreshError?.message === SESSION_CHANGED) {
          return isStaleRequest(originalRequest)
            ? dropForEndedSession()
            : Promise.reject(error);
        }
        if (isMaintenanceError(refreshError)) {
          if (isStaleRequest(originalRequest)) return dropForEndedSession();
          reportMaintenance(refreshError.response.data);
          return afterMaintenance(refreshError, originalRequest);
        }
        // Offline, 5xx, 429…: temporary, keep the session.
        if (!isRefreshRejected(refreshError)) {
          return Promise.reject(refreshError);
        }
        // Refresh token rejected/missing: end the session everywhere.
        await clearAuthData();
        sessionListeners.onSessionExpired?.(
          isSessionRevoked(refreshError) ? MSG_SESSION_REVOKED : undefined,
        );
        // onSessionExpired reset the stores (and the session): the screens
        // that made these requests are going away.
        return isStaleRequest(originalRequest)
          ? dropForEndedSession()
          : Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
