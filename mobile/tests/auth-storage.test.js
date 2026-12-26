// UXM-08.MOB: lib/auth/auth-storage.ts — tokens in SecureStore, user in AsyncStorage,
// old data (user inside SecureStore) moved on first read without logging out.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(require, mod, mod.exports);
  return mod.exports;
};
const S = load("lib/auth/auth-storage.ts");

const fakes = (opts = {}) => {
  const secure = {}, local = {};
  return {
    secure, local,
    store: S.createAuthStorage(
      {
        getItemAsync: async (k) => secure[k] ?? null,
        setItemAsync: async (k, v) => { if (opts.secureFails) throw new Error("keystore"); secure[k] = v; },
        deleteItemAsync: async (k) => { delete secure[k]; },
      },
      {
        getItem: async (k) => local[k] ?? null,
        setItem: async (k, v) => { if (opts.localFails) throw new Error("disk full"); local[k] = v; },
        removeItem: async (k) => { delete local[k]; },
      },
    ),
  };
};
const user = { _id: "u1", name: "Nguyễn Văn A", role: "parent", avatarUrl: "x".repeat(3000) };
const tokens = { accessToken: "a1", refreshToken: "r1", isAuthenticated: true, mustChangePassword: false };

let passed = 0;
const pending = [];
const test = (name, fn) => pending.push([name, fn]);

test("set: SecureStore keeps tokens only, user goes to AsyncStorage", async () => {
  const f = fakes();
  await f.store.set({ state: { ...tokens, user } });
  const secure = JSON.parse(f.secure[S.SECURE_KEY]);
  assert.deepEqual(secure, { state: { ...tokens, userId: "u1" } });
  assert.ok(f.secure[S.SECURE_KEY].length < 2048, "SecureStore value over 2 KB");
  assert.deepEqual(JSON.parse(f.local[S.USER_KEY]), user);
  assert.deepEqual(await f.store.get(), { state: { ...tokens, user } });
});

test("migration: old blob (user inside SecureStore) → same session, user moved", async () => {
  const f = fakes();
  f.secure[S.SECURE_KEY] = JSON.stringify({ state: { ...tokens, user } });
  const first = await f.store.get();
  assert.equal(first.state.isAuthenticated, true, "logged out after update");
  assert.equal(first.state.accessToken, "a1");
  assert.deepEqual(first.state.user, user);
  assert.deepEqual(JSON.parse(f.secure[S.SECURE_KEY]), { state: { ...tokens, userId: "u1" } });
  assert.deepEqual(JSON.parse(f.local[S.USER_KEY]), user);
  assert.deepEqual(await f.store.get(), first, "second read differs");
});

test("migration: AsyncStorage write fails → nothing lost, still logged in, retried later", async () => {
  const f = fakes({ localFails: true });
  const old = JSON.stringify({ state: { ...tokens, user } });
  f.secure[S.SECURE_KEY] = old;
  const res = await f.store.get();
  assert.equal(res.state.isAuthenticated, true);
  assert.deepEqual(res.state.user, user);
  assert.equal(f.secure[S.SECURE_KEY], old, "user dropped from SecureStore before AsyncStorage had it");
});

test("tokens but no user (AsyncStorage wiped) → asks for a new login instead of hanging", async () => {
  const f = fakes();
  f.secure[S.SECURE_KEY] = JSON.stringify({ state: tokens });
  assert.equal(await f.store.get(), null);
});

test("changing account: token write fails → never the old tokens with the new user", async () => {
  const opts = {};
  const f = fakes(opts);
  await f.store.set({ state: { ...tokens, user } });
  opts.secureFails = true;
  await assert.rejects(f.store.set({ state: { ...tokens, accessToken: "a2", user: { _id: "u2", role: "admin" } } }));
  assert.equal(await f.store.get(), null);
});

test("nothing saved → null; clear removes both keys", async () => {
  const f = fakes();
  assert.equal(await f.store.get(), null);
  await f.store.set({ state: { ...tokens, user } });
  await f.store.clear();
  assert.deepEqual([f.secure, f.local], [{}, {}]);
});

test("lib/api.ts uses the split storage, no direct auth-storage access left", () => {
  const api = read("lib/api.ts");
  assert.match(api, /createAuthStorage\(SecureStore, AsyncStorage\)/);
  assert.ok(!/SecureStore\.(get|set|delete)ItemAsync\("auth-storage"/.test(api));
});

(async () => {
  for (const [name, fn] of pending) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
})();
