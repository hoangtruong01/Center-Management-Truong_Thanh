// "Đăng xuất khỏi mọi thiết bị" (POST /auth/logout-all) in Hồ sơ, and push
// re-registration after the user changes their own password.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/auth/logout-all.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const L = mod.exports;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const tests = [];
const atest = (name, fn) => tests.push([name, fn]);

const makeDeps = ({ registered = true, post, logoutThrows = false } = {}) => {
  const calls = [];
  const deps = {
    userId: "u1",
    isRegisteredFor: async (id) => { calls.push(`isRegistered:${id}`); return registered; },
    unregisterPush: async () => { calls.push("unregister"); },
    registerPush: async (id) => { calls.push(`register:${id}`); return "registered"; },
    postLogoutAll: async () => { calls.push("post"); return post ? post() : { data: { message: "Đã đăng xuất khỏi mọi thiết bị" } }; },
    logout: async () => { calls.push("logout"); if (logoutThrows) throw new Error("x"); },
  };
  return { deps, calls };
};

atest("success: unregister push → logout-all → local logout, BE message", async () => {
  const { deps, calls } = makeDeps();
  const r = await L.logoutAllDevices(deps);
  assert.deepStrictEqual(calls, ["isRegistered:u1", "unregister", "post", "logout"]);
  assert.deepStrictEqual(r, { ok: true, message: "Đã đăng xuất khỏi mọi thiết bị" });
});

atest("success without message → fallback text", async () => {
  const { deps } = makeDeps({ post: () => ({ data: {} }) });
  assert.equal((await L.logoutAllDevices(deps)).message, L.LOGOUT_ALL_SUCCESS_FALLBACK);
  const { deps: d2 } = makeDeps({ post: () => undefined });
  assert.equal((await L.logoutAllDevices(d2)).message, L.LOGOUT_ALL_SUCCESS_FALLBACK);
});

atest("error, phone was registered: no logout, push registered again", async () => {
  const err = Object.assign(new Error("Network Error"), { response: { status: 500 } });
  const { deps, calls } = makeDeps({ post: () => { throw err; } });
  const r = await L.logoutAllDevices(deps);
  assert.equal(r.ok, false);
  assert.equal(r.error, err);
  assert.deepStrictEqual(calls, ["isRegistered:u1", "unregister", "post", "register:u1"]);
});

atest("error, phone was not registered: no logout, no register", async () => {
  const { deps, calls } = makeDeps({ registered: false, post: () => { throw new Error("x"); } });
  const r = await L.logoutAllDevices(deps);
  assert.equal(r.ok, false);
  assert.deepStrictEqual(calls, ["isRegistered:u1", "unregister", "post"]);
});

atest("failing push helpers never block logout-all", async () => {
  const { deps, calls } = makeDeps();
  deps.isRegisteredFor = async () => { throw new Error("storage"); };
  deps.unregisterPush = async () => { calls.push("unregister"); throw new Error("net"); };
  const r = await L.logoutAllDevices(deps);
  assert.equal(r.ok, true);
  assert.deepStrictEqual(calls, ["unregister", "post", "logout"]);
});

atest("password change: re-register (forced) only when this phone was registered", async () => {
  const calls = [];
  const deps = (reg) => ({
    isRegisteredFor: async () => reg,
    registerPush: async (id, opts) => { calls.push([id, opts]); },
  });
  await L.reRegisterPushAfterPasswordChange("u1", deps(true));
  assert.deepStrictEqual(calls, [["u1", { force: true }]]);
  await L.reRegisterPushAfterPasswordChange("u1", deps(false));
  await L.reRegisterPushAfterPasswordChange(undefined, deps(true));
  assert.equal(calls.length, 1);
  await L.reRegisterPushAfterPasswordChange("u1", { isRegisteredFor: async () => true, registerPush: async () => { throw new Error("x"); } });
});

atest("texts match the approved draft", async () => {
  assert.equal(L.LOGOUT_ALL_LABEL, "Đăng xuất khỏi mọi thiết bị");
  assert.equal(L.LOGOUT_ALL_CONFIRM_TITLE, "Đăng xuất khỏi mọi thiết bị?");
  assert.equal(L.LOGOUT_ALL_CONFIRM_BODY, "Tài khoản sẽ bị đăng xuất trên tất cả điện thoại và máy tính, kể cả máy này. Bạn cần đăng nhập lại.");
  assert.equal(L.LOGOUT_ALL_CONFIRM_OK, "Đăng xuất hết");
  assert.equal(L.LOGOUT_ALL_BUSY, "Đang đăng xuất...");
  assert.equal(L.LOGOUT_ALL_ERROR_TITLE, "Chưa đăng xuất được");
});

atest("profile: wiring, logout only via helper, re-register after saveTokens", async () => {
  const src = read("app/(tabs)/profile.tsx");
  assert.match(src, /postLogoutAll: \(\) => api\.post\("\/auth\/logout-all"\)/);
  assert.match(src, /onPress: handleLogoutAll/);
  assert.match(src, /friendlyError\(result\.error, LOGOUT_ALL_ERROR_FALLBACK\)/);
  const i = src.indexOf("saveTokensFromResponse(res.data");
  const j = src.indexOf("reRegisterPushAfterPasswordChange(user?._id");
  assert.ok(i > 0 && j > i, "re-register right after saving the new tokens");
  assert.doesNotMatch(src, /await reRegisterPushAfterPasswordChange/, "must not block the flow");
});

atest("push: force skips the already-registered shortcut", async () => {
  const src = read("lib/push/push.ts");
  assert.match(src, /opts: \{ force\?: boolean \} = \{\}/);
  assert.match(src, /if \(saved && !opts\.force\)/);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
