import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Single source of truth for the backend URL (REST, socket, file downloads).
 *
 * - Release builds: EXPO_PUBLIC_API_URL, set per EAS environment
 *   (development / preview / production). app.config.js refuses to build a
 *   production app without an https URL, so there is no hidden fallback here.
 * - Development: EXPO_PUBLIC_API_URL from mobile/.env if it points to a real
 *   host; otherwise the machine running Metro (works on a phone on the same
 *   Wi-Fi even when the IP changes), then emulator/simulator defaults.
 */
const DEV_API_PORT = 3000;

const isLoopback = (url: string) =>
  url.includes("localhost") ||
  url.includes("127.0.0.1") ||
  url.includes("10.0.2.2");

const resolveApiBaseUrl = (): string => {
  const envUrl = (
    process.env.EXPO_PUBLIC_API_URL ||
    (Constants.expoConfig?.extra?.apiUrl as string | undefined) ||
    ""
  ).replace(/\/+$/, "");

  if (!__DEV__) {
    if (!envUrl) {
      console.error(
        "[config] EXPO_PUBLIC_API_URL is not set for this build; API calls will fail.",
      );
    }
    return envUrl;
  }

  if (envUrl && !isLoopback(envUrl)) return envUrl;

  const metroHost = Constants.expoConfig?.hostUri?.split(":")?.[0];
  if (metroHost && metroHost !== "localhost") {
    return `http://${metroHost}:${DEV_API_PORT}`;
  }

  if (Platform.OS === "android") return `http://10.0.2.2:${DEV_API_PORT}`;
  return `http://localhost:${DEV_API_PORT}`;
};

export const API_BASE_URL = resolveApiBaseUrl();
