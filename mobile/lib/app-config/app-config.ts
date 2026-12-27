// PLT-05.MOB: GET /app/config (PLT-04.BE, public) decides whether the app may be used.
//
// - Version below minAppVersion → "update" screen (link to the store).
// - maintenance.enabled → "maintenance" screen.
// - Anything unreadable (offline, timeout, 404 of an older server, odd answer)
//   → no block: a config problem must never lock people out.
//
// Pure module (no React Native import) so it can be unit-tested in Node.

export type Gate =
  | { kind: "open" }
  | { kind: "update"; storeUrl: string | null }
  | { kind: "maintenance"; message: string };

export const OPEN: Gate = { kind: "open" };
export const MSG_MAINTENANCE =
  "Hệ thống đang bảo trì. Vui lòng quay lại sau ít phút.";

const parseVersion = (v: unknown): number[] | null => {
  const m = typeof v === "string" ? /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim()) : null;
  return m ? m.slice(1).map(Number) : null;
};

/** True only when both versions are x.y.z and `current` is the lower one. */
export function isOlder(current: unknown, minimum: unknown): boolean {
  const a = parseVersion(current);
  const b = parseVersion(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

export function gateFor(config: any, platform: string, version: unknown): Gate {
  if (platform === "ios" || platform === "android") {
    if (isOlder(version, config?.minAppVersion?.[platform])) {
      const url = config?.storeUrl?.[platform];
      const safe = typeof url === "string" && url.startsWith("https://");
      return { kind: "update", storeUrl: safe ? url : null };
    }
  }
  if (config?.maintenance?.enabled === true) {
    const text = config.maintenance.message;
    return {
      kind: "maintenance",
      message: typeof text === "string" && text.trim() ? text.trim() : MSG_MAINTENANCE,
    };
  }
  return OPEN;
}

/** Reads the config; null when it could not be read. */
export async function loadGate(
  fetchConfig: () => Promise<unknown>,
  platform: string,
  version: unknown,
): Promise<Gate | null> {
  try {
    const config = await fetchConfig();
    if (!config || typeof config !== "object") return null;
    return gateFor(config, platform, version);
  } catch {
    return null;
  }
}
