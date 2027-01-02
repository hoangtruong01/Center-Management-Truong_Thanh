import { useSyncExternalStore } from "react";

/** Chế độ bảo trì của máy chủ, một trạng thái dùng chung cho cả trang. */
export interface Maintenance {
  enabled: boolean;
  /** Lời nhắn của trung tâm; "" khi không có. */
  message: string;
  /** Giờ dự kiến xong (ISO), chỉ để hiển thị. */
  expectedEndAt: string | null;
}

/** Mã của lỗi 503 khi máy chủ đang bảo trì. 503 không có mã này là máy chủ lỗi, không phải bảo trì. */
const MAINTENANCE_CODE = "MAINTENANCE";

const OFF: Maintenance = { enabled: false, message: "", expectedEndAt: null };

let current = OFF;
const listeners = new Set<() => void>();
let wakeWaiting: (() => void)[] = [];

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Trạng thái đang biết; chưa biết thì coi như không bảo trì. */
export const useMaintenance = (): Maintenance =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => OFF,
  );

export function setMaintenance({ enabled, message, expectedEndAt }: Maintenance) {
  const isSame =
    enabled === current.enabled &&
    message === current.message &&
    expectedEndAt === current.expectedEndAt;
  if (isSame) return;
  current = { enabled, message, expectedEndAt };
  listeners.forEach((listener) => listener());
  if (!enabled) resumeWaiting();
}

/** Chờ hết bảo trì, hoặc chờ admin đăng nhập xong. */
export const untilReopened = () =>
  new Promise<void>((resolve) => {
    wakeWaiting.push(resolve);
  });

/** Cho các yêu cầu đang chờ chạy tiếp. */
export function resumeWaiting() {
  const waiting = wakeWaiting;
  wakeWaiting = [];
  waiting.forEach((wake) => wake());
}

/** Phần `maintenance` của GET /app/config, sự kiện socket và lỗi 503; null khi không đúng dạng. */
export function readMaintenance(data: unknown): Maintenance | null {
  const { enabled, message, expectedEndAt } = (data ?? {}) as Record<string, unknown>;
  if (typeof enabled !== "boolean") return null;
  const isTime = typeof expectedEndAt === "string" && !Number.isNaN(Date.parse(expectedEndAt));
  return {
    enabled,
    message: typeof message === "string" ? message : "",
    expectedEndAt: isTime ? expectedEndAt : null,
  };
}

const signInListeners = new Set<() => void>();

/** Đúng mật khẩu nhưng không phải admin: máy chủ không cho đăng nhập trong lúc bảo trì. */
export function onSignInRefused(listener: () => void) {
  signInListeners.add(listener);
  return () => {
    signInListeners.delete(listener);
  };
}

export const announceSignInRefused = () => signInListeners.forEach((listener) => listener());

interface FailedResponse {
  response?: { status?: number; data?: unknown };
}

/** Lỗi vì đang bảo trì thì ghi nhận trạng thái và trả true. */
export async function noteMaintenance(error: unknown): Promise<boolean> {
  const response = (error as FailedResponse)?.response;
  if (response?.status !== 503) return false;
  let data = response.data;
  // Yêu cầu tải file nhận cả lỗi dưới dạng Blob.
  if (data instanceof Blob) data = await data.text().then(JSON.parse).catch(() => null);
  if ((data as { code?: unknown } | null)?.code !== MAINTENANCE_CODE) return false;
  const next = readMaintenance({ ...(data as object), enabled: true });
  if (next) setMaintenance(next);
  return true;
}
