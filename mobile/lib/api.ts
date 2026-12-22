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
};
let sessionListeners: SessionListeners = {};
export const setSessionListeners = (listeners: SessionListeners) => {
  sessionListeners = listeners;
};

// Requests that must never trigger a refresh (avoid loops / wrong-password 401s)
const AUTH_ENDPOINTS = ["/auth/login", "/auth/refresh"];
const isAuthEndpoint = (url?: string) =>
  !!url && AUTH_ENDPOINTS.some((p) => url.includes(p));

/** True when the request never reached the server (offline, DNS, timeout). */
export const isNetworkError = (error: any) =>
  !!error && !error.response && (error.isAxiosError || error.request != null);

// Single-flight refresh: when several requests get 401 at the same time, only
// one refresh call is made and the others wait for its result. Without this,
// the second refresh uses an already-rotated refresh token and logs the user out.
let refreshPromise: Promise<string> | null = null;

const refreshAccessToken = (): Promise<string> => {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const authData = await getAuthData();
      const currentRefresh = authData?.state?.refreshToken;
      if (!currentRefresh) throw new Error("NO_REFRESH_TOKEN");

      const response = await axios.post(
        `${API_BASE_URL}/auth/refresh`,
        { refreshToken: currentRefresh },
        { timeout: 30000 },
      );
      const { accessToken, refreshToken: newRefreshToken } = response.data;

      authData.state.accessToken = accessToken;
      authData.state.refreshToken = newRefreshToken ?? currentRefresh;
      await setAuthData(authData);
      sessionListeners.onTokensRefreshed?.(
        accessToken,
        authData.state.refreshToken,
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
      } catch (refreshError) {
        // Offline while refreshing: keep the session, the user can retry later.
        if (isNetworkError(refreshError)) {
          return Promise.reject(refreshError);
        }
        // Refresh token rejected/missing: end the session everywhere so the
        // tab layout redirects to login instead of showing a half-logged-in app.
        await clearAuthData();
        sessionListeners.onSessionExpired?.();
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
