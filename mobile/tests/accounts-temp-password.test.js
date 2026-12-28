// lib/accounts/temp-password.ts: admin-made temporary passwords (BE b1a8ace, SEC-03 3.1).
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : n === "@/lib/theme/colors" ? load("lib/theme/colors.ts") : require(n)), mod, mod.exports);
  return mod.exports;
};

const calls = [];
let reply = { data: {} };
const api = {
  post: async (url, body) => {
    calls.push({ url, body, args: body === undefined ? 1 : 2 });
    if (reply instanceof Error) throw reply;
    return reply;
  },
};
const E = load("lib/errors.ts");
const S = load("lib/accounts/status.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/errors": E,
});
const T = load("lib/accounts/temp-password.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/errors": E,
  "./status": S,
});

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const form = { fullName: "  Nguyễn Văn An ", email: " An@Example.com ", phone: "", role: "student" };
const httpError = (status, data = {}) => Object.assign(new Error(`Request failed with status code ${status}`), {
  isAxiosError: true,
  response: { status, data },
});

test("create body has no password key at all (not even ''), phone only when given", () => {
  const body = T.createPayload(form);
  assert.deepEqual(body, { name: "Nguyễn Văn An", email: "an@example.com", role: "student" });
  assert.equal("password" in body, false);
  assert.equal(T.createPayload({ ...form, phone: " 0912345678 " }).phone, "0912345678");
});

test("temp password is shown exactly as sent: no trim, no dashes or spaces added", () => {
  assert.equal(T.tempPasswordOf({ tempPassword: "K7mPx9Qa2Lr4" }), "K7mPx9Qa2Lr4");
  assert.equal(T.tempPasswordOf({ tempPassword: "a-b c" }), "a-b c");
  assert.equal(T.tempPasswordOf({ tempPassword: "" }), null);
  assert.equal(T.tempPasswordOf({}), null);
  assert.equal(T.tempPasswordOf({ tempPassword: 123 }), null);
  assert.equal(T.tempPasswordOf(null), null);
});

test("created account: server name/email, else the form; older server → no password", () => {
  const c = T.readCreated({ _id: "u1", name: "Nguyễn Văn An", email: "an@example.com", tempPassword: "Xy12AbCd" }, form);
  assert.deepEqual(c, { name: "Nguyễn Văn An", email: "an@example.com", tempPassword: "Xy12AbCd" });
  const old = T.readCreated({ _id: "u1" }, form);
  assert.deepEqual(old, { name: "Nguyễn Văn An", email: "an@example.com", tempPassword: null });
});

test("no reset button on your own account; other admins allowed", () => {
  assert.equal(T.canReset("me", "me"), false);
  assert.equal(T.canReset("other", "me"), true);
  assert.equal(T.canReset("other", undefined), false);
  assert.equal(T.canReset(undefined, "me"), false);
});

test("note under 'Cấp lại': status locked or pending only (isActive is not a server field)", () => {
  assert.equal(T.isDisabledAccount({ status: "locked" }), true);
  assert.equal(T.isDisabledAccount({ status: "pending" }), true);
  assert.equal(T.isDisabledAccount({ status: "active" }), false);
  assert.equal(T.isDisabledAccount({}), false);
  assert.equal(T.isDisabledAccount({ isActive: false }), false);
  assert.equal(T.MSG_DISABLED_NOTE, "Tài khoản đang bị khoá hoặc chờ duyệt, cấp lại chưa đăng nhập được.");
});

test("texts as approved", () => {
  assert.equal(T.resetConfirmText("Nguyễn Văn An"), "Cấp mật khẩu tạm mới cho Nguyễn Văn An? Mật khẩu hiện tại sẽ hết dùng được.");
  assert.equal(T.MSG_ONCE, "Mật khẩu chỉ hiện một lần. Hãy giao cho người dùng; họ sẽ phải đổi ở lần đăng nhập đầu.");
  assert.doesNotMatch(T.MSG_ONCE + T.resetConfirmText("x"), /đăng xuất/); // sessions are not revoked yet (3.2)
});

test("reset errors: 404 → account gone; offline → generic; other → server text", () => {
  assert.equal(T.resetErrorMessage(httpError(404, { code: "NOT_FOUND", message: "Không tìm thấy dữ liệu" })), T.MSG_USER_GONE);
  const net = Object.assign(new Error("Network Error"), { isAxiosError: true, request: {} });
  assert.equal(T.resetErrorMessage(net), E.MSG_OFFLINE);
  assert.equal(T.resetErrorMessage(httpError(400, { message: "Mật khẩu không hợp lệ" })), "Mật khẩu không hợp lệ");
  assert.equal(T.resetErrorMessage(httpError(403, { message: "Forbidden resource" })), E.MSG_FORBIDDEN);
});

test("API: POST /users without password; POST /users/:id/reset-password with no body", async () => {
  calls.length = 0;
  reply = { data: { name: "Nguyễn Văn An", email: "an@example.com", tempPassword: "Pw9xYz12" } };
  const created = await T.createAccount(form);
  assert.equal(created.tempPassword, "Pw9xYz12");
  assert.equal(calls[0].url, "/users");
  assert.equal("password" in calls[0].body, false);
  reply = { data: { userId: "u2", tempPassword: "Qq7Rr8Ss", mustChangePassword: true } };
  assert.equal(await T.resetPassword("u2"), "Qq7Rr8Ss");
  assert.equal(calls[1].url, "/users/u2/reset-password");
  assert.equal(calls[1].body, undefined);
});

test("another admin just gave one: asked first, then sent with force", async () => {
  const message = "Admin Lan vừa cấp mật khẩu tạm cho tài khoản này lúc 10:05. Nếu cấp lại, mật khẩu đó sẽ hết dùng được.";
  const error = httpError(409, { code: "PASSWORD_JUST_RESET", message });
  assert.equal(T.isJustReset(error), true);
  assert.equal(T.isJustReset(httpError(409, { code: "RECORD_ARCHIVED" })), false);
  assert.equal(T.resetErrorMessage(error), message);
  calls.length = 0;
  reply = { data: { tempPassword: "Qq7Rr8Ss" } };
  await T.resetPassword("u2", true);
  assert.deepEqual(calls[0].body, { force: true });
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/admin/accounts.tsx"), "utf8");
  assert.match(src, /isJustReset\(error\)[\s\S]{0,260}onPress: \(\) => giveTempPassword\(user, true\)/);
});

(async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed++;
      console.log("ok  ", name);
    } catch (e) {
      console.log("FAIL", name, "\n   ", e.message);
      process.exitCode = 1;
    }
  }
  console.log(`${passed} passed`);
})();
