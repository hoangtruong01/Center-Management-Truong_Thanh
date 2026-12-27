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
// Writes go one at a time (DAT-08: the refresh token changes at every refresh).
// A change that reads the session first sees the newest tokens, so it can never
// put an older refresh token back over a newer one.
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
  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };

  const writeUser = async (user: unknown) => {
    if (user) await local.setItem(USER_KEY, JSON.stringify(user));
    else await local.removeItem(USER_KEY);
  };

  const writeTokens = (tokens: Record<string, any>, user: unknown) =>
    secure.setItemAsync(
      SECURE_KEY,
      JSON.stringify({ state: { ...tokens, userId: idOf(user) } }),
    );

  const readTokens = async () => parse(await secure.getItemAsync(SECURE_KEY));

  const open = async (stored: AuthData): Promise<AuthData> => {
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

  const get = async (): Promise<AuthData> => {
    const stored = await readTokens();
    // Older version's data is rewritten: not while something else is writing
    if (stored?.state?.user !== undefined) return oneAtATime(async () => open(await readTokens()));
    return open(stored);
  };

  /** Sign-in: the whole session. */
  const set = (data: AuthData) =>
    oneAtATime(async () => {
      const { user, ...tokens } = data?.state ?? {};
      await writeUser(user);
      await writeTokens(tokens, user);
    });

  /**
   * Changes some fields kept with the tokens; the others stay as they are now.
   * False: signed out, or `onlyIfRefreshToken` is not the stored one any more.
   */
  const patch = (fields: Record<string, unknown>, onlyIfRefreshToken?: string) =>
    oneAtATime(async () => {
      const data = await open(await readTokens());
      if (!data) return false;
      const { user, ...tokens } = data.state;
      if (onlyIfRefreshToken !== undefined && tokens.refreshToken !== onlyIfRefreshToken) return false;
      await writeTokens({ ...tokens, ...fields }, user);
      return true;
    });

  /** The profile alone, never the tokens. Ignored if that person is not signed in any more. */
  const setUser = (user: unknown) =>
    oneAtATime(async () => {
      const data = await open(await readTokens());
      if (data && idOf(data.state.user) === idOf(user)) await writeUser(user);
    });

  const clear = () =>
    oneAtATime(async () => {
      await Promise.allSettled([secure.deleteItemAsync(SECURE_KEY), local.removeItem(USER_KEY)]);
    });

  return { get, set, patch, setUser, clear };
}
