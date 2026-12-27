/**
 * UXM-04: last copy of a few read-only answers (timetable, fees, grades), kept
 * on the phone so a student / parent can still read them without network.
 *
 * - Only the GET routes listed below, only for student and parent accounts.
 * - Keys contain the account id: another account never reads them. Logging out
 *   (or an ended session) deletes them all.
 * - Used only when the server cannot be reached. A refusal (403, 404) deletes
 *   the copy instead of showing it.
 *
 * Pure module: storage and clock are passed in, so it can be tested in Node.
 */
export const COPY_PREFIX = "saved-copy:";
const MAX_CHARS = 400_000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type CopyKind = "schedule" | "fees" | "grades";

/** kind: the answer a screen's "Cập nhật lúc…" line is about; null: supporting data. */
const ROUTES: { re: RegExp; kind: CopyKind | null }[] = [
  { re: /^\/sessions\/student\/[^/]+$/, kind: "schedule" },
  { re: /^\/sessions\/schedule$/, kind: null },
  { re: /^\/classes$/, kind: null },
  { re: /^\/attendance$/, kind: null },
  { re: /^\/users\/parent\/[^/]+\/children$/, kind: null },
  { re: /^\/payment-requests\/(my|my\/all|my-children)$/, kind: "fees" },
  { re: /^\/grades\/student\/[^/]+$/, kind: "grades" },
  { re: /^\/grades\/student\/[^/]+\/summary$/, kind: null },
];

export interface CopyStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

export interface CopyRequest {
  method?: string;
  url?: string;
  params?: Record<string, unknown>;
}

/** Same key whether the query is in the url or in params, in any order. */
export function copyRoute(req: CopyRequest): { path: string; kind: CopyKind | null } | null {
  if ((req.method ?? "get").toLowerCase() !== "get" || !req.url) return null;
  const [pathname, query = ""] = req.url.split("?");
  const route = ROUTES.find((r) => r.re.test(pathname));
  if (!route) return null;
  const pairs = query ? query.split("&").map(decodeURIComponent) : [];
  for (const [k, v] of Object.entries(req.params ?? {})) {
    if (v !== undefined && v !== null) pairs.push(`${k}=${v}`);
  }
  return { path: `${pathname}?${pairs.sort().join("&")}`, kind: route.kind };
}

export function createSavedCopies(storage: CopyStorage, now: () => number = Date.now) {
  // One write at a time: a save started before a logout is finished before the
  // delete runs, so nothing of the old account is left behind.
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T | null> => {
    const next = queue.then(job).catch(() => null);
    queue = next;
    return next;
  };
  let epoch = 0;
  let pruned = false;

  const keysOf = async () =>
    (await storage.getAllKeys()).filter((k) => k.startsWith(COPY_PREFIX));

  const prune = async () => {
    pruned = true;
    for (const key of await keysOf()) {
      const raw = await storage.getItem(key);
      let at = 0;
      try {
        at = JSON.parse(raw ?? "{}").at ?? 0;
      } catch {}
      if (now() - at > MAX_AGE_MS) await storage.removeItem(key);
    }
  };

  const keyFor = (owner: string, path: string) => `${COPY_PREFIX}${owner}:${path}`;

  return {
    save(owner: string | undefined, req: CopyRequest, data: unknown) {
      const route = owner ? copyRoute(req) : null;
      if (!owner || !route) return Promise.resolve(null);
      const started = epoch;
      return run(async () => {
        if (started !== epoch) return;
        const raw = JSON.stringify({ at: now(), data });
        const key = keyFor(owner, route.path);
        if (raw.length > MAX_CHARS) await storage.removeItem(key);
        else await storage.setItem(key, raw);
        if (!pruned) await prune();
      });
    },

    async read(
      owner: string | undefined,
      req: CopyRequest,
    ): Promise<{ at: number; data: unknown } | null> {
      const route = owner ? copyRoute(req) : null;
      if (!owner || !route) return null;
      try {
        const saved = JSON.parse((await storage.getItem(keyFor(owner, route.path))) ?? "null");
        return typeof saved?.at === "number" ? saved : null;
      } catch {
        return null;
      }
    },

    remove(owner: string | undefined, req: CopyRequest) {
      const route = owner ? copyRoute(req) : null;
      if (!owner || !route) return Promise.resolve(null);
      return run(() => storage.removeItem(keyFor(owner, route.path)));
    },

    /** Logout / session ended: every copy of every account. */
    clear() {
      epoch++;
      return run(async () => {
        for (const key of await keysOf()) await storage.removeItem(key);
      });
    },
  };
}
