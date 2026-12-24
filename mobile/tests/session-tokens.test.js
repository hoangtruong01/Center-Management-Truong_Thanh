// lib/auth/session-tokens.ts (SEC-03 3.2): thu hồi phiên bằng tokenVersion.
// 401 AUTH_SESSION_REVOKED → không refresh, kết thúc phiên kèm câu báo; đổi mật khẩu
// → lưu token mới server trả về. Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(require, mod, mod.exports);
  return mod.exports;
};
const S = load("lib/auth/session-tokens.ts");
const httpError = (status, data = {}) => ({ isAxiosError: true, response: { status, data } });
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const results = [];
const test = (name, fn) => results.push([name, fn]);

test("isSessionRevoked: chỉ 401 có code AUTH_SESSION_REVOKED", () => {
  assert.equal(S.isSessionRevoked(httpError(401, { code: "AUTH_SESSION_REVOKED" })), true);
  assert.equal(S.isSessionRevoked(httpError(401, { message: "Unauthorized" })), false);
  assert.equal(S.isSessionRevoked(httpError(403, { code: "AUTH_SESSION_REVOKED" })), false);
  assert.equal(S.isSessionRevoked(new Error("Network Error")), false);
  assert.equal(S.MSG_SESSION_REVOKED, "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại");
});

test("pickTokens: cần đủ accessToken + refreshToken dạng chuỗi", () => {
  assert.deepEqual(S.pickTokens({ message: "ok", accessToken: "a", refreshToken: "r" }), {
    accessToken: "a", refreshToken: "r",
  });
  assert.equal(S.pickTokens({ message: "Đổi mật khẩu thành công" }), null); // server cũ
  assert.equal(S.pickTokens({ accessToken: "a" }), null);
  assert.equal(S.pickTokens({ accessToken: "", refreshToken: "r" }), null);
  assert.equal(S.pickTokens(null), null);
});

test("saveTokensFromResponse: có token → lưu đúng 1 lần; server cũ → không đụng phiên", async () => {
  const calls = [];
  const apply = async (a, r) => { calls.push([a, r]); };
  assert.equal(await S.saveTokensFromResponse({ accessToken: "a2", refreshToken: "r2" }, apply), true);
  assert.deepEqual(calls, [["a2", "r2"]]);
  assert.equal(await S.saveTokensFromResponse({ message: "Đổi mật khẩu thành công" }, apply), false);
  assert.equal(calls.length, 1);
});

test("revokedAction: request dùng token cũ, máy đã có token mới → retry 1 lần", () => {
  assert.equal(S.revokedAction("Bearer old", "new", false), "retry");
  assert.equal(S.revokedAction("bearer old", "new", false), "retry");
  // Đã retry rồi mà vẫn bị thu hồi → kết thúc phiên (không lặp).
  assert.equal(S.revokedAction("Bearer old", "new", true), "expire");
});

test("revokedAction: token đang dùng chính là token bị thu hồi / không có token → expire", () => {
  assert.equal(S.revokedAction("Bearer same", "same", false), "expire");
  assert.equal(S.revokedAction("Bearer old", null, false), "expire");
  assert.equal(S.revokedAction(undefined, "new", false), "expire");
  assert.equal(S.revokedAction("Basic xyz", "new", false), "expire");
});

test("api.ts: 401 REVOKED không refresh, kết thúc phiên kèm câu báo; refresh bị thu hồi cũng báo câu đó", () => {
  const src = read("lib/api.ts");
  const revokedBlock = src.indexOf("isSessionRevoked(error) &&");
  const refreshBlock = src.indexOf("// If 401 and not already retrying, try to refresh token");
  assert.ok(revokedBlock > 0 && refreshBlock > revokedBlock, "khối REVOKED phải đứng trước khối refresh");
  assert.ok(src.includes("sessionListeners.onSessionExpired?.(MSG_SESSION_REVOKED)"));
  assert.ok(src.includes("isSessionRevoked(refreshError) ? MSG_SESSION_REVOKED : undefined"));
  assert.ok(src.includes("isSessionRevoked(error) ? MSG_SESSION_REVOKED : undefined"));
});

test("auth-store: onSessionExpired hiện câu được truyền vào; có applyTokens", () => {
  const src = read("lib/stores/auth-store.ts");
  assert.ok(src.includes("onSessionExpired: (message?: string) =>"));
  assert.ok(src.includes('error: message ?? "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại"'));
  assert.ok(/applyTokens: async \(accessToken: string, refreshToken: string\)/.test(src));
  assert.ok(src.includes("socketService.updateToken(accessToken)"));
});

test("cả 2 màn đổi mật khẩu đều lưu token mới server trả về", () => {
  for (const rel of ["app/change-password.tsx", "app/(tabs)/profile.tsx"]) {
    const src = read(rel);
    assert.ok(
      src.includes("saveTokensFromResponse(res.data, useAuthStore.getState().applyTokens)"),
      rel,
    );
  }
});

(async () => {
  for (const [name, fn] of results) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
