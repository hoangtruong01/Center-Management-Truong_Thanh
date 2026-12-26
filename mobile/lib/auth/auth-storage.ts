// UXM-08.MOB: where the session is kept on the phone.
//
// - SecureStore "auth-storage": tokens only ({ state: { accessToken,
//   refreshToken, isAuthenticated, mustChangePassword, userId } }). Android warns
//   when a SecureStore value is over 2 KB; the user object made it bigger.
// - AsyncStorage "auth-user": the user object (no secret in it).
//
// The two writes are not atomic: userId says whose tokens these are, so tokens
// of one account are never used with the profile of another.
//
// Callers keep reading/writing one { state: { user, ...tokens } } object.
// Data saved by older versions (user inside "auth-storage") is moved on the
// first read, without logging the person out.
//
// Pure module: the two storages are passed in, so it can be tested in Node.

export const SECURE_KEY = "auth-storage";
export const USER_KEY = "auth-user";

export interface SecureLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}
export interface LocalLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type AuthData = { state: Record<string, any> } | null;

const parse = (raw: string | null): any => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const idOf = (user: any): string | null => {
  const id = user?._id ?? user?.id;
  return id == null ? null : String(id);
};

export function createAuthStorage(secure: SecureLike, local: LocalLike) {
  const writeUser = async (user: unknown) => {
    if (user) await local.setItem(USER_KEY, JSON.stringify(user));
    else await local.removeItem(USER_KEY);
  };

  const writeTokens = (tokens: Record<string, any>, user: unknown) =>
    secure.setItemAsync(
      SECURE_KEY,
      JSON.stringify({ state: { ...tokens, userId: idOf(user) } }),
    );

  const get = async (): Promise<AuthData> => {
    const stored = parse(await secure.getItemAsync(SECURE_KEY));
    if (!stored?.state) return null;
    const { user: oldUser, userId, ...tokens } = stored.state;

    if (oldUser !== undefined) {
      // Saved by an older version: move the user out. Only drop it from
      // SecureStore once AsyncStorage has it, so a failed write loses nothing.
      try {
        await writeUser(oldUser);
        await writeTokens(tokens, oldUser);
      } catch {
        // Try again on the next read.
      }
      return { state: { ...tokens, user: oldUser ?? null } };
    }

    const saved = parse(await local.getItem(USER_KEY));
    const user = userId != null && idOf(saved) !== userId ? null : saved;
    // Tokens without their user (AsyncStorage wiped, or a write that stopped
    // halfway while changing account): no session, so no request is sent with
    // these tokens and the login screen shows.
    if (!user) return null;
    return { state: { ...tokens, user } };
  };

  const set = async (data: AuthData) => {
    const { user, ...tokens } = data?.state ?? {};
    await writeUser(user);
    await writeTokens(tokens, user);
  };

  const clear = async () => {
    await Promise.allSettled([secure.deleteItemAsync(SECURE_KEY), local.removeItem(USER_KEY)]);
  };

  return { get, set, clear };
}
