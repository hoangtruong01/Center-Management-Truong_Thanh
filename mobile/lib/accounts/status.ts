import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";

/**
 * Account status (BE UserStatus): the server has no `isActive`, only
 * `status` (UpdateUserDto + forbidNonWhitelisted, so `isActive` got a 400).
 *
 * - active: signs in normally (also when `status` is missing: schema default).
 * - locked: locked by an admin; JwtStrategy and /auth/refresh refuse it, so
 *   the user is signed out once the 15-minute access token expires.
 * - pending: signed up alone, waiting for an admin; cannot sign in either.
 */
export type AccountStatus = "active" | "locked" | "pending";
export type StatusFilter = AccountStatus | "all";

export const statusOf = (u: { status?: unknown } | null | undefined): AccountStatus =>
  u?.status === "locked" || u?.status === "pending" ? u.status : "active";

export interface StatusUi {
  label: string;
  short: string;
  color: string;
  dot: string;
  background: string;
  action: string;
  next: AccountStatus;
  actionColor: string;
  actionBackground: string;
  done: string;
}

export const STATUS_UI: Record<AccountStatus, StatusUi> = {
  active: {
    label: "Đang hoạt động",
    short: "Hoạt động",
    color: "#059669",
    dot: "#10B981",
    background: "#D1FAE5",
    action: "Khoá tài khoản",
    next: "locked",
    actionColor: "#DC2626",
    actionBackground: "#FEE2E2",
    done: "Đã khoá tài khoản",
  },
  locked: {
    label: "Đã khoá",
    short: "Đã khoá",
    color: "#DC2626",
    dot: "#EF4444",
    background: "#FEE2E2",
    action: "Mở khoá",
    next: "active",
    actionColor: "#059669",
    actionBackground: "#D1FAE5",
    done: "Đã mở khoá tài khoản",
  },
  pending: {
    label: "Chờ duyệt",
    short: "Chờ duyệt",
    color: "#B45309",
    dot: "#F59E0B",
    background: "#FEF3C7",
    action: "Duyệt tài khoản",
    next: "active",
    actionColor: "#059669",
    actionBackground: "#D1FAE5",
    done: "Đã duyệt tài khoản",
  },
};

export const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Mọi trạng thái" },
  { key: "active", label: "Đang hoạt động" },
  { key: "locked", label: "Đã khoá" },
  { key: "pending", label: "Chờ duyệt" },
];

export function filterByStatus<T extends { status?: unknown }>(list: T[], filter: StatusFilter): T[] {
  return filter === "all" ? list : list.filter((u) => statusOf(u) === filter);
}

export function countByStatus(list: { status?: unknown }[]): Record<StatusFilter, number> {
  const c: Record<StatusFilter, number> = { all: list.length, active: 0, locked: 0, pending: 0 };
  list.forEach((u) => c[statusOf(u)]++);
  return c;
}

/** Nobody changes the status of the account they are signed in with. */
export const canChangeStatus = (targetId: string | undefined, currentUserId: string | undefined) =>
  !!targetId && !!currentUserId && String(targetId) !== String(currentUserId);

/** Only locking asks first. */
export const needsConfirm = (from: AccountStatus) => STATUS_UI[from].next === "locked";

export const lockConfirmText = (name: string) =>
  `Khoá tài khoản ${name}? Người này sẽ không đăng nhập được.`;

export function statusErrorMessage(error: any): string {
  if (error?.response?.status === 404) return "Tài khoản không còn tồn tại.";
  return friendlyError(error, "Chưa đổi được trạng thái tài khoản. Vui lòng thử lại.");
}

export async function updateStatus(userId: string, status: AccountStatus): Promise<void> {
  await api.patch(`/users/${userId}`, { status });
}
