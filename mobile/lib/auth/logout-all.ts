/**
 * "Đăng xuất khỏi mọi thiết bị" (POST /auth/logout-all → 201 {message}): the
 * BE revokes every token of the account, this phone's included.
 *
 * Order matters:
 *  1. unregister this phone's push token while the token still works — after
 *     logout-all a DELETE /push/tokens would get 401 AUTH_SESSION_REVOKED and
 *     fire the "Phiên đăng nhập đã hết hiệu lực…" flow on top of ours;
 *  2. POST /auth/logout-all;
 *  3. ok → local logout (clears tokens / stores); failed → stay signed in and
 *     register push again right away (only if this phone was registered).
 * Dependencies are passed in so the flow is testable without React Native.
 */
export const LOGOUT_ALL_LABEL = "Đăng xuất khỏi mọi thiết bị";
export const LOGOUT_ALL_BUSY = "Đang đăng xuất...";
export const LOGOUT_ALL_CONFIRM_TITLE = "Đăng xuất khỏi mọi thiết bị?";
export const LOGOUT_ALL_CONFIRM_BODY =
  "Tài khoản sẽ bị đăng xuất trên tất cả điện thoại và máy tính, kể cả máy này. Bạn cần đăng nhập lại.";
export const LOGOUT_ALL_CONFIRM_OK = "Đăng xuất hết";
export const LOGOUT_ALL_SUCCESS_TITLE = "Đã đăng xuất";
export const LOGOUT_ALL_SUCCESS_FALLBACK = "Đã đăng xuất khỏi mọi thiết bị";
export const LOGOUT_ALL_ERROR_TITLE = "Chưa đăng xuất được";
export const LOGOUT_ALL_ERROR_FALLBACK =
  "Không đăng xuất được khỏi mọi thiết bị, vui lòng thử lại";

export interface LogoutAllDeps {
  userId: string;
  isRegisteredFor: (userId: string) => Promise<boolean>;
  unregisterPush: () => Promise<unknown>;
  registerPush: (userId: string) => Promise<unknown>;
  postLogoutAll: () => Promise<{ data?: { message?: unknown } } | undefined>;
  logout: () => Promise<void>;
}

export type LogoutAllResult =
  | { ok: true; message: string }
  | { ok: false; error: unknown };

export async function logoutAllDevices(deps: LogoutAllDeps): Promise<LogoutAllResult> {
  const wasRegistered = await deps.isRegisteredFor(deps.userId).catch(() => false);
  await deps.unregisterPush().catch(() => {});
  let res: Awaited<ReturnType<LogoutAllDeps["postLogoutAll"]>>;
  try {
    res = await deps.postLogoutAll();
  } catch (error) {
    if (wasRegistered) await deps.registerPush(deps.userId).catch(() => {});
    return { ok: false, error };
  }
  await deps.logout();
  const msg = res?.data?.message;
  return {
    ok: true,
    message: typeof msg === "string" && msg.trim() ? msg.trim() : LOGOUT_ALL_SUCCESS_FALLBACK,
  };
}

/**
 * After the user changes their own password the BE (soon) drops every push
 * token of the account, this phone's included: register this phone again if
 * it was registered. Best effort, never throws, never blocks the flow.
 */
export async function reRegisterPushAfterPasswordChange(
  userId: string | undefined,
  deps: Pick<LogoutAllDeps, "isRegisteredFor"> & {
    registerPush: (userId: string, opts: { force: true }) => Promise<unknown>;
  },
): Promise<void> {
  if (!userId) return;
  try {
    if (await deps.isRegisteredFor(userId)) await deps.registerPush(userId, { force: true });
  } catch {
    /* ignore */
  }
}
