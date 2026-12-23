import axios from "axios";
import * as SecureStore from "expo-secure-store";
import { API_BASE_URL } from "./config";

export { API_BASE_URL };

// Create axios instance with default config
export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

// Helper functions for SecureStore
export const getAuthData = async () => {
  try {
    const authData = await SecureStore.getItemAsync("auth-storage");
    if (authData) {
      return JSON.parse(authData);
    }
  } catch (e) {
    console.error("Error getting auth data:", e);
  }
  return null;
};

export const setAuthData = async (data: any) => {
  try {
    await SecureStore.setItemAsync("auth-storage", JSON.stringify(data));
  } catch (e) {
    console.error("Error setting auth data:", e);
  }
};

export const clearAuthData = async () => {
  try {
    await SecureStore.deleteItemAsync("auth-storage");
  } catch (e) {
    console.error("Error clearing auth data:", e);
  }
};

// Request interceptor - add auth token to requests
api.interceptors.request.use(
  async (config) => {
    const authData = await getAuthData();
    if (authData?.state?.accessToken) {
      config.headers.Authorization = `Bearer ${authData.state.accessToken}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// --- Session listeners -------------------------------------------------------
// auth-store registers these so the interceptor can keep the in-memory session
// in sync without importing the store (which would create an import cycle).
type SessionListeners = {
  onTokensRefreshed?: (accessToken: string, refreshToken: string) => void;
  onSessionExpired?: () => void;
  /** Server refused the request until the default password is changed. */
  onMustChangePassword?: () => void;
};
let sessionListeners: SessionListeners = {};
export const setSessionListeners = (listeners: SessionListeners) => {
  sessionListeners = listeners;
};

// Requests that must never trigger a refresh (avoid loops / wrong-password 401s)
const AUTH_ENDPOINTS = ["/auth/login", "/auth/refresh"];
const isAuthEndpoint = (url?: string) =>
  !!url && AUTH_ENDPOINTS.some((p) => url.includes(p));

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

      const response = await axios.post(
        `${API_BASE_URL}/auth/refresh`,
        { refreshToken: currentRefresh },
        { timeout: 30000 },
      );
      const { accessToken, refreshToken: newRefreshToken } = response.data;

      // The user may have logged out (or another account logged in) while the
      // refresh was in flight: never write the old session back.
      const latest = await getAuthData();
      if (latest?.state?.refreshToken !== currentRefresh) {
        throw new Error(SESSION_CHANGED);
      }
      latest.state.accessToken = accessToken;
      latest.state.refreshToken = newRefreshToken ?? currentRefresh;
      await setAuthData(latest);
      sessionListeners.onTokensRefreshed?.(
        accessToken,
        latest.state.refreshToken,
      );
      return accessToken as string;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
};

// Response interceptor - handle errors and token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (isMustChangePassword(error)) {
      sessionListeners.onMustChangePassword?.();
      return Promise.reject(error);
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
        // Session already changed (logout / other account): leave it alone.
        if (refreshError?.message === SESSION_CHANGED) {
          return Promise.reject(error);
        }
        // Offline, 5xx, 429…: temporary, keep the session.
        if (!isRefreshRejected(refreshError)) {
          return Promise.reject(refreshError);
        }
        // Refresh token rejected/missing: end the session everywhere.
        await clearAuthData();
        sessionListeners.onSessionExpired?.();
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
