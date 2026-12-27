// ACC-05.MOB: lib/auth/forgot-password.ts + "Quên mật khẩu?" wired on the login screen.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};
const errors = load("lib/errors.ts");
const loginInput = load("lib/auth/login-input.ts", { "../errors": errors });
const F = load("lib/auth/forgot-password.ts", { "../errors": errors, "./login-input": loginInput });
const httpError = (status, data = {}) => ({ isAxiosError: true, response: { status, data } });

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("forgotInput: email trimmed + lower-cased; empty / malformed refused", () => {
  assert.deepEqual(F.forgotInput("  An@Example.COM "), { ok: true, body: { email: "an@example.com" } });
  assert.equal(F.forgotInput("  ").ok, false);
  assert.equal(F.forgotInput("0901234567").ok, false);
});

test("one fixed success text, never the server's (no hint whether the email exists)", () => {
  assert.equal(F.FORGOT_DONE, "Nếu thông tin đúng, trung tâm sẽ liên hệ để cấp lại mật khẩu");
  const screen = read("app/(auth)/forgot-password.tsx");
  assert.match(screen, /FORGOT_DONE/);
  const i = screen.indexOf('api.post("/auth/forgot-password"');
  assert.ok(i > -1, "screen does not call /auth/forgot-password");
  assert.ok(!/response\.data\.message|res\.data\.message|\.data\?\.message/.test(screen), "screen shows a server message");
});

test("429 → Vui lòng thử lại sau ít phút; offline / 500 use the usual texts", () => {
  assert.equal(F.requestError(httpError(429), "x"), "Vui lòng thử lại sau ít phút");
  assert.equal(F.requestError(httpError(500), "x"), errors.MSG_SERVER);
  assert.equal(F.requestError({ isAxiosError: true, request: {}, message: "Network Error" }, "x"), errors.MSG_OFFLINE);
});

test("contactInput: required fields, email check, limits of ContactAdminDto", () => {
  const base = { name: " An ", email: "A@B.vn", phone: "", message: " Quên mật khẩu ", type: "support" };
  assert.deepEqual(F.contactInput(base), {
    ok: true, body: { name: "An", email: "a@b.vn", message: "Quên mật khẩu", type: "support" },
  });
  assert.equal(F.contactInput({ ...base, name: "" }).ok, false);
  assert.equal(F.contactInput({ ...base, email: "abc" }).ok, false);
  const long = F.contactInput({ ...base, phone: "0".repeat(30), message: "a".repeat(2000) });
  assert.equal(long.body.phone.length, 20);
  assert.equal(long.body.message.length, 1000);
  assert.deepEqual(F.CONTACT_TYPES.map((t) => t.value).sort(), ["other", "register", "support"]);
});

test("contactInput: phone or email is enough, neither is refused", () => {
  const base = { name: "An", email: "", phone: "", message: "Quên mật khẩu", type: "support" };
  assert.deepEqual(F.contactInput({ ...base, email: "  ", phone: "0901 234 567" }), {
    ok: true, body: { name: "An", phone: "0901 234 567", message: "Quên mật khẩu", type: "support" },
  });
  assert.deepEqual(F.contactInput({ ...base, email: " ", phone: " " }), { ok: false, message: "Vui lòng nhập số điện thoại hoặc email" });
  assert.deepEqual(F.contactInput({ ...base, phone: "0901234567", email: "abc" }).ok, false, "typed email still checked");
  assert.deepEqual(F.contactInput({ ...base, phone: "không có" }), { ok: false, message: F.MSG_PHONE_INVALID });
});

test("hotlines: 0, 1 and 2 numbers, never glued together", () => {
  for (const empty of ["", undefined, " , ", "chưa có"]) assert.deepEqual(F.hotlines(empty), []);
  const a = { label: "0943 459 221", url: "tel:0943459221" };
  const b = { label: "0982 938 316", url: "tel:0982938316" };
  assert.deepEqual(F.hotlines(" 0943 459 221 "), [a]);
  assert.deepEqual(F.hotlines("0943 459 221,0982 938 316"), [a, b]);
  assert.deepEqual(F.hotlines("0943 459 221, 0943459221,"), [a], "same number twice");
});

test("screen: one call button per hotline, from the env variable", () => {
  const screen = read("app/(auth)/forgot-password.tsx");
  assert.match(screen, /hotlines\(process\.env\.EXPO_PUBLIC_CENTER_HOTLINE\)/);
  assert.match(screen, /HOTLINES\.map\(/);
});

test("login: Quên mật khẩu? opens the screen; route registered", () => {
  const login = read("app/(auth)/login.tsx");
  assert.match(login, /onPress=\{\(\) => router\.push\("\/\(auth\)\/forgot-password"( as any)?\)\}[\s\S]{0,200}Quên mật khẩu\?/);
  assert.match(read("app/(auth)/_layout.tsx"), /name="forgot-password"/);
  assert.ok(read("app/(auth)/forgot-password.tsx").split(/\r?\n/).length < 400, "screen over 400 lines");
});
