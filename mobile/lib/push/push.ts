import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api from "@/lib/api";

/**
 * Push notifications on the phone (approved draft "Push · Lời mời bật thông báo"
 * and "Push · Cài đặt trong Hồ sơ").
 *
 * API contract (BE/src/push):
 * - POST   /push/tokens { token, platform, deviceId } → register / move the token
 *   to this account; deviceId lets the server drop this phone's old token
 * - DELETE /push/tokens { token }            → logout, account change, user turned it off
 * - push data: { notificationId, type, studentId?, route? }
 *   route today: "/(tabs)/payments", "/(tabs)/schedule"; soon "/assignments/<id>"
 *
 * If the server answers 404 (module not deployed there), calls are ignored.
 */
export const PUSH_ENABLED = true;

/** Same rule as the backend (BE/src/push/dto/push-token.dto.ts); others get 400. */
export const EXPO_PUSH_TOKEN_REGEX = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

const DEVICE_ID_KEY = "push:deviceId";

export type PushPermission = "granted" | "undetermined" | "blocked" | "unavailable";

const REGISTERED_KEY = "push:registered"; // { token, userId }
const prefKey = (userId: string) => `push:pref:${userId}`; // "on" | "off"
const snoozeKey = (userId: string) => `push:prompt:${userId}`; // { until, count }

export const PROMPT_SNOOZE_DAYS = 7;
/** "Để sau" hides the card for 7 days, then it shows once more. */
export const PROMPT_MAX_SNOOZES = 2;

export const isNotFound = (error: any) => error?.response?.status === 404;

/** EAS project id: app config (eas init) or EXPO_PUBLIC_EAS_PROJECT_ID via app.config.js. */
export const getProjectId = (): string | undefined =>
  (Constants.expoConfig?.extra as any)?.eas?.projectId ||
  (Constants as any).easConfig?.projectId ||
  undefined;

/** Push works only on a real phone with an EAS project id. */
export const isPushAvailable = () => PUSH_ENABLED && Device.isDevice && !!getProjectId();

export async function getPushPermission(): Promise<PushPermission> {
  if (!isPushAvailable()) return "unavailable";
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
      return "granted";
    }
    return p.canAskAgain ? "undetermined" : "blocked";
  } catch {
    return "unavailable";
  }
}

/** Shows the system dialog (iOS asks only once). */
export async function requestPushPermission(): Promise<PushPermission> {
  if (!isPushAvailable()) return "unavailable";
  try {
    const p = await Notifications.requestPermissionsAsync();
    if (p.granted) return "granted";
    return p.canAskAgain ? "undetermined" : "blocked";
  } catch {
    return "unavailable";
  }
}

async function getExpoToken(): Promise<string | null> {
  const projectId = getProjectId();
  if (!projectId || !Device.isDevice) return null;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Thông báo",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return typeof data === "string" && EXPO_PUSH_TOKEN_REGEX.test(data) ? data : null;
}

/**
 * Random id for this install, kept across logins (not tied to the account).
 * Not a secret: only lets the server replace this phone's previous token.
 */
export async function getDeviceId(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (saved) return saved;
  } catch {
    // make a new one
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  const id = `${Platform.OS}-${Date.now().toString(36)}-${rand()}${rand()}`;
  await AsyncStorage.setItem(DEVICE_ID_KEY, id).catch(() => {});
  return id;
}

// ---------- User choice ----------

export async function getPushPreference(userId: string): Promise<"on" | "off" | null> {
  const v = await AsyncStorage.getItem(prefKey(userId)).catch(() => null);
  return v === "on" || v === "off" ? v : null;
}

export const setPushPreference = (userId: string, value: "on" | "off") =>
  AsyncStorage.setItem(prefKey(userId), value).catch(() => {});

export async function isPromptSnoozed(userId: string, now = Date.now()): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(snoozeKey(userId));
    if (!raw) return false;
    const { until, count } = JSON.parse(raw);
    if (count >= PROMPT_MAX_SNOOZES) return true;
    return typeof until === "number" && now < until;
  } catch {
    return false;
  }
}

export async function snoozePrompt(userId: string, now = Date.now()) {
  let count = 0;
  try {
    const raw = await AsyncStorage.getItem(snoozeKey(userId));
    if (raw) count = Number(JSON.parse(raw).count) || 0;
  } catch {
    // start over
  }
  await AsyncStorage.setItem(
    snoozeKey(userId),
    JSON.stringify({ until: now + PROMPT_SNOOZE_DAYS * 86400000, count: count + 1 }),
  ).catch(() => {});
}

// ---------- Server registration ----------

export type RegisterResult = "registered" | "unavailable" | "not-supported" | "failed";

/**
 * Sends this phone's token for `userId` (only when it changed or the account
 * changed; `force` sends it anyway, e.g. after the BE dropped the account's
 * tokens on a password change). Needs the permission already granted.
 */
export async function registerPushToken(
  userId: string,
  opts: { force?: boolean } = {},
): Promise<RegisterResult> {
  if (!isPushAvailable()) return "unavailable";
  try {
    const token = await getExpoToken();
    if (!token) return "unavailable";
    const saved = await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null);
    if (saved && !opts.force) {
      const prev = JSON.parse(saved);
      if (prev?.token === token && prev?.userId === userId) return "registered";
    }
    await api.post("/push/tokens", {
      token,
      platform: Platform.OS === "ios" ? "ios" : "android",
      deviceId: await getDeviceId(),
    });
    await AsyncStorage.setItem(REGISTERED_KEY, JSON.stringify({ token, userId }));
    return "registered";
  } catch (error) {
    if (isNotFound(error)) return "not-supported"; // backend module not deployed yet
    console.warn("[push] register failed", (error as any)?.message);
    return "failed";
  }
}

/**
 * Removes this phone from the account on the server. Called before the
 * session is cleared (logout) so the old account's notifications stop.
 * Best effort: never throws. Returns the token this phone was registered with.
 */
export async function unregisterPushToken(): Promise<string | undefined> {
  if (!PUSH_ENABLED) return undefined;
  let token: string | undefined;
  try {
    const saved = await AsyncStorage.getItem(REGISTERED_KEY);
    token = saved ? JSON.parse(saved)?.token : undefined;
  } catch {
    token = undefined;
  }
  if (!token) return undefined;
  try {
    await api.delete("/push/tokens", { data: { token }, timeout: 8000 });
  } catch (error) {
    if (!isNotFound(error)) console.warn("[push] unregister failed", (error as any)?.message);
  }
  await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
  return token;
}

/**
 * The server ended the session (password reset, account locked…) and dropped
 * the account's push tokens with it. Forget that this phone was registered, or
 * the next sign-in of the same person would not send the token again.
 */
export const forgetPushRegistration = (): Promise<void> =>
  AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});

export async function isRegisteredFor(userId: string): Promise<boolean> {
  try {
    const saved = await AsyncStorage.getItem(REGISTERED_KEY);
    return !!saved && JSON.parse(saved)?.userId === userId;
  } catch {
    return false;
  }
}

// ---------- Tap → screen ----------

export interface PushData {
  notificationId?: string;
  type?: string;
  studentId?: string;
  route?: string;
}

/**
 * Screen to open for a tapped notification. Only in-app paths are accepted
 * ("/assignments/<id>"…); anything else, or no route, opens Notifications.
 */
export function routeForPush(data: PushData | undefined | null): string {
  const route = typeof data?.route === "string" ? data.route.trim() : "";
  const safe =
    route.startsWith("/") &&
    !route.startsWith("//") &&
    !route.includes("://") &&
    /^\/[A-Za-z0-9\-_/().?=&%]*$/.test(route);
  return safe ? route : "/notifications";
}
