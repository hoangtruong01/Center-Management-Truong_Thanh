import type { StateStorage } from "zustand/middleware";
import type { User } from "@/lib/stores/auth-store";
import { tokenAccount, tokenIssuedAt } from "@/lib/auth/token";

/**
 * Phiên đăng nhập lưu trong localStorage là của cả trình duyệt, còn mỗi tab giữ một bản trong
 * bộ nhớ. File này để các tab không dùng token cũ của nhau và không trộn hai tài khoản.
 */
export const AUTH_STORAGE_KEY = "auth-storage";

export interface SavedSession {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
}

function parse(raw: string | null): SavedSession | null {
  if (!raw) return null;
  try {
    const state = (JSON.parse(raw) as { state?: Partial<SavedSession> } | null)?.state;
    if (!state) return null;
    return {
      user: state.user ?? null,
      accessToken: state.accessToken ?? null,
      refreshToken: state.refreshToken ?? null,
    };
  } catch {
    return null;
  }
}

/** Phiên đang lưu; null khi chưa có hoặc trình duyệt chặn lưu trữ. */
export function readSavedSession(): SavedSession | null {
  if (typeof window === "undefined") return null;
  try {
    return parse(localStorage.getItem(AUTH_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** So phiên đang lưu với token của tab này. */
export function compareSaved(
  current: string | null,
  saved: SavedSession | null,
): "same" | "newer" | "ended" {
  if (!saved || saved.accessToken === current) return "same";
  if (!saved.accessToken) return "ended";
  if (current && tokenAccount(current) !== tokenAccount(saved.accessToken)) return "ended";
  return tokenIssuedAt(saved.accessToken) >= tokenIssuedAt(current) ? "newer" : "same";
}

/** Tài khoản của lần đọc hoặc ghi gần nhất ở tab này. */
let boundAccount: string | null = null;

const accountOf = (session: SavedSession) => tokenAccount(session.accessToken);

let copying = false;

/** Chép phiên đã lưu vào bộ nhớ của tab mà không ghi ngược lại, để hai tab không đổi qua lại. */
export function withoutSaving(saved: SavedSession, apply: (saved: SavedSession) => void) {
  copying = true;
  try {
    apply(saved);
  } finally {
    copying = false;
  }
  boundAccount = accountOf(saved);
}

/**
 * Nơi lưu của auth-store. Mỗi lần store đổi, zustand ghi lại cả phiên từ bộ nhớ của tab, nên
 * tab chưa kịp nhận thay đổi có thể ghi đè phiên mới của tab khác. Trường hợp đó thì không ghi.
 */
const storage: StateStorage = {
  getItem: (name) => {
    const raw = localStorage.getItem(name);
    const saved = parse(raw);
    boundAccount = saved ? accountOf(saved) : null;
    return raw;
  },
  setItem: (name, value) => {
    if (copying) return;
    const saved = parse(localStorage.getItem(name));
    const next = parse(value);
    if (!next) return;
    const account = accountOf(next);
    if (saved && accountOf(saved) !== boundAccount) {
      // Tab khác đã đăng xuất hoặc đổi tài khoản. Chỉ lần đăng nhập mới ở tab này được ghi.
      if (account === null || account === boundAccount) return;
    } else if (
      saved &&
      account === boundAccount &&
      tokenIssuedAt(saved.accessToken) > tokenIssuedAt(next.accessToken)
    ) {
      // Cùng tài khoản nhưng tab khác vừa làm mới token: giữ token mới.
      const { accessToken, refreshToken } = saved;
      const parsed = JSON.parse(value) as { state: SavedSession };
      parsed.state = { ...parsed.state, accessToken, refreshToken };
      localStorage.setItem(name, JSON.stringify(parsed));
      return;
    }
    localStorage.setItem(name, value);
    boundAccount = account;
  },
  removeItem: (name) => {
    localStorage.removeItem(name);
    boundAccount = null;
  },
};

/** Ném lỗi khi không có localStorage (chạy ở server): zustand khi đó chỉ giữ trong bộ nhớ. */
export function sharedSessionStorage(): StateStorage {
  void window.localStorage;
  return storage;
}

const REFRESH_LOCK = "auth-refresh";

/**
 * Chạy `run` ở một tab tại một thời điểm. `waited`: vừa phải chờ tab khác làm xong.
 * Trình duyệt không có navigator.locks thì chạy luôn.
 */
export async function oneTabAtATime<T>(run: (waited: boolean) => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return run(false);
  const done = await locks.request(REFRESH_LOCK, { ifAvailable: true }, async (lock) =>
    lock ? { value: await run(false) } : null,
  );
  return done ? done.value : locks.request(REFRESH_LOCK, () => run(true));
}
