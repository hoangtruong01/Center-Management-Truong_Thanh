/**
 * TEMPORARY BRIDGE — delete this file once SEC-01 (payments `platform`), FIN-04
 * part 2 (payments `expectedAmount`) and BE-08a (attendance `startTime`) are live
 * on the PRODUCTION API.
 *
 * TODO(remove after SEC-01 + BE-08a are on production): at the 2 call sites
 * (lib/stores/payments-store.ts, lib/offline/attendance-queue.ts) replace
 * `postWithCompat(endpoint, body, post)` with `api.post(endpoint, body)`, then
 * delete this file.
 *
 * Why it exists: the backend ValidationPipe uses `forbidNonWhitelisted`, so an
 * API that has not been deployed yet answers
 *   400 { message: ["property platform should not exist"] }
 * when the new app sends the new field.
 *
 * Scope is deliberately narrow:
 *  - only the endpoints and fields listed in COMPAT_FIELDS;
 *  - retried once, and only when EVERY message of the 400 is
 *    "property <allowed field> should not exist".
 * Any other 400 (invalid data, or a business rule such as "Khoản phí này đã
 * được thanh toán") is rethrown untouched — never swallowed.
 */

const COMPAT_FIELDS = {
  "/payments/create": ["platform", "expectedAmount"],
  "/attendance/timetable": ["startTime"],
} as const;

export type CompatEndpoint = keyof typeof COMPAT_FIELDS;

const UNKNOWN_FIELD = /^property (\w+) should not exist$/;

/**
 * Fields to drop before retrying, or null when the error must be rethrown
 * as is (not a 400, other validation errors, or a field outside the list).
 */
export function compatFieldsToDrop(
  endpoint: CompatEndpoint,
  error: unknown,
): string[] | null {
  const response = (error as any)?.response;
  if (response?.status !== 400) return null;

  const raw = response.data?.message;
  const messages: string[] = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === "string"
      ? [raw]
      : [];
  if (messages.length === 0) return null;

  const allowed: readonly string[] = COMPAT_FIELDS[endpoint];
  const fields = messages.map((m) => UNKNOWN_FIELD.exec(m.trim())?.[1]);
  if (fields.some((f) => !f || !allowed.includes(f))) return null;
  return Array.from(new Set(fields as string[]));
}

/**
 * POST `body`; if (and only if) the server rejects nothing but the optional
 * new field(s) of this endpoint, POST once more without them.
 */
export async function postWithCompat<R>(
  endpoint: CompatEndpoint,
  body: Record<string, unknown>,
  post: (endpoint: CompatEndpoint, body: Record<string, unknown>) => Promise<R>,
): Promise<R> {
  try {
    return await post(endpoint, body);
  } catch (error) {
    const drop = compatFieldsToDrop(endpoint, error);
    if (!drop) throw error;

    const retryBody = { ...body };
    drop.forEach((field) => delete retryBody[field]);
    console.warn(
      `[api-compat] ${endpoint}: API chưa nhận ${drop.join(", ")}, gửi lại không kèm (gỡ cầu nối này khi SEC-01 + BE-08a lên production).`,
    );
    return post(endpoint, retryBody);
  }
}
