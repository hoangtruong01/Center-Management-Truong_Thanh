// lib/auth/login-input.ts: email trimmed + lower-case and checked in the app;
// password NEVER trimmed (anywhere); 400/401 from /auth/login → one message.
// Run from mobile/: npm run test:unit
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
const L = load("lib/auth/login-input.ts");
const httpError = (status, data = {}) => ({ isAxiosError: true, response: { status, data } });

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("email: trimmed and lower-cased", () => {
  assert.deepEqual(L.loginInput("  An.Nguyen@Example.COM ", "secret1"), {
    ok: true, email: "an.nguyen@example.com", password: "secret1",
  });
});

test("password sent exactly as typed — spaces kept", () => {
  assert.equal(L.loginInput("a@b.com", " pass 12 ").password, " pass 12 ");
  assert.equal(L.loginInput("a@b.com", "abcdef ").password, "abcdef ");
});

test("missing or malformed email is caught before sending", () => {
  assert.deepEqual(L.loginInput("  ", "x"), { ok: false, message: L.MSG_EMAIL_REQUIRED });
  ["abc", "a@b", "a b@c.com", "@x.com"].forEach((e) =>
    assert.deepEqual(L.loginInput(e, "secret1"), { ok: false, message: L.MSG_EMAIL_INVALID }, e));
  assert.deepEqual(L.loginInput("a@b.com", ""), { ok: false, message: L.MSG_PASSWORD_REQUIRED });
});

test("older server, no code: 400 or 401 → 'Email hoặc mật khẩu không chính xác.'; account not active says so", () => {
  assert.equal(L.loginErrorMessage(httpError(400, { message: ["password must be longer than or equal to 6 characters"] })), "Email hoặc mật khẩu không chính xác.");
  assert.equal(L.loginErrorMessage(httpError(401, { message: "Invalid credentials" })), "Email hoặc mật khẩu không chính xác.");
  assert.equal(L.loginErrorMessage(httpError(401, { message: "User is not active" })), L.MSG_ACCOUNT_DISABLED);
  assert.equal(L.loginErrorMessage(httpError(500)), null);
  assert.equal(L.loginErrorMessage(new Error("Network Error")), null);
});

test("401 with a code: the code decides, not the English text", () => {
  const e401 = (code, message) => httpError(401, { statusCode: 401, code, message, error: "Unauthorized" });
  assert.equal(L.loginErrorMessage(e401("AUTH_INVALID_CREDENTIALS", "Invalid credentials")), "Email hoặc mật khẩu không chính xác.");
  assert.equal(L.loginErrorMessage(e401("AUTH_ACCOUNT_LOCKED", "User is not active")), "Tài khoản đã bị khoá. Vui lòng liên hệ trung tâm.");
  assert.equal(L.loginErrorMessage(e401("AUTH_ACCOUNT_PENDING", "User is not active")), "Tài khoản đang chờ trung tâm duyệt.");
  // The server may translate its texts later: the code is enough.
  assert.equal(L.loginErrorMessage(e401("AUTH_ACCOUNT_LOCKED", "câu khác")), L.MSG_ACCOUNT_LOCKED);
  // Unknown code: read the text as before.
  assert.equal(L.loginErrorMessage(e401("SOMETHING_NEW", "User is not active")), L.MSG_ACCOUNT_DISABLED);
  assert.equal(L.loginErrorMessage(e401("SOMETHING_NEW", "Invalid credentials")), L.MSG_BAD_CREDENTIALS);
});

test("no password is trimmed anywhere in app/, lib/, components/", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f.name)) {
        const src = fs.readFileSync(p, "utf8");
        if (/[pP]assword\w*\.trim\(\)/.test(src)) offenders.push(path.relative(ROOT, p));
      }
    }
  };
  ["app", "lib", "components"].forEach((d) => walk(path.join(ROOT, d)));
  assert.deepEqual(offenders, []);
});

test("login screen and store use these helpers", () => {
  const screen = fs.readFileSync(path.join(ROOT, "app/(auth)/login.tsx"), "utf8");
  assert.ok(screen.includes("loginInput(email, password)"));
  assert.ok(screen.includes("login(loginEmail, loginPassword, {"));
  assert.ok(!screen.includes("validate-login"), "validate-login đã bỏ");
  const store = fs.readFileSync(path.join(ROOT, "lib/stores/auth-store.ts"), "utf8");
  assert.ok(store.includes("loginErrorMessage(error) ??"));
  assert.ok(store.includes("postLogin("));
});

// ---- 3.3: đăng nhập sai nhiều lần (429) ----

const http429 = (data = {}, headers = {}) => ({ isAxiosError: true, response: { status: 429, data, headers } });

test("429 khoá theo email → câu của BE; 429 theo IP (không code) → câu chờ chung", () => {
  const msg = "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút";
  assert.equal(L.loginErrorMessage(http429({ code: "AUTH_TOO_MANY_ATTEMPTS", message: msg, retryAfter: 900 })), msg);
  assert.equal(L.loginErrorMessage(http429({ code: "AUTH_TOO_MANY_ATTEMPTS" })), L.MSG_TOO_MANY_ATTEMPTS);
  assert.equal(L.loginErrorMessage(http429({ message: "ThrottlerException: Too Many Requests" })), L.MSG_LOGIN_RATE_LIMIT);
});

test("loginRetryAfter: body.retryAfter, rồi header Retry-After; không phải 429 → null", () => {
  assert.equal(L.loginRetryAfter(http429({ retryAfter: 899.2 })), 900);
  assert.equal(L.loginRetryAfter(http429({}, { "retry-after": "60" })), 60);
  assert.equal(L.loginRetryAfter(http429({ retryAfter: 0 }, { "retry-after": "30" })), 30);
  assert.equal(L.loginRetryAfter(http429({})), null);
  assert.equal(L.loginRetryAfter(http429({ retryAfter: "abc" })), null);
  assert.equal(L.loginRetryAfter(httpError(401, { retryAfter: 900 })), null);
  assert.equal(L.loginRetryAfter(new Error("Network Error")), null);
});

test("formatRetryWait: m:ss, làm tròn lên, không âm", () => {
  assert.equal(L.formatRetryWait(900), "Thử lại sau 15:00");
  assert.equal(L.formatRetryWait(845.2), "Thử lại sau 14:06");
  assert.equal(L.formatRetryWait(5), "Thử lại sau 0:05");
  assert.equal(L.formatRetryWait(-3), "Thử lại sau 0:00");
});

test("store gắn retryAfter vào lỗi; màn đăng nhập khoá nút và đếm ngược", () => {
  const store = fs.readFileSync(path.join(ROOT, "lib/stores/auth-store.ts"), "utf8");
  assert.ok(store.includes("retryAfter: loginRetryAfter(error)"));
  const screen = fs.readFileSync(path.join(ROOT, "app/(auth)/login.tsx"), "utf8");
  assert.ok(screen.includes("disabled={isLoading || isWaiting}"));
  assert.ok(screen.includes("formatRetryWait(waitSeconds)"));
  assert.ok(screen.includes("setRetryUntil(t + err.retryAfter * 1000)"));
});

// ---- 3.4: vai trò / cơ sở gửi kèm đăng nhập, thử lại kiểu cũ khi BE cũ từ chối ----

test("buildLoginBody: chỉ gửi role/branchId khi có", () => {
  assert.deepEqual(L.buildLoginBody("a@b.com", "secret1"), { email: "a@b.com", password: "secret1" });
  assert.deepEqual(L.buildLoginBody("a@b.com", "secret1", { role: "admin", branchId: undefined }), {
    email: "a@b.com", password: "secret1", role: "admin",
  });
  assert.deepEqual(L.buildLoginBody("a@b.com", "secret1", { role: "student", branchId: "b1" }), {
    email: "a@b.com", password: "secret1", role: "student", branchId: "b1",
  });
});

test("403 sai vai trò / sai cơ sở → câu của BE; 403 khác → null", () => {
  assert.equal(L.loginErrorMessage(httpError(403, { code: "AUTH_ROLE_MISMATCH", message: "x" })), L.MSG_ROLE_MISMATCH);
  assert.equal(L.loginErrorMessage(httpError(403, { code: "AUTH_BRANCH_MISMATCH" })), L.MSG_BRANCH_MISMATCH);
  assert.equal(L.loginErrorMessage(httpError(403, { message: "Forbidden" })), null);
});

test("isLegacyScopeRejection: chỉ 400 'property role/branchId should not exist'", () => {
  assert.equal(L.isLegacyScopeRejection(httpError(400, { message: ["property role should not exist"] })), true);
  assert.equal(L.isLegacyScopeRejection(httpError(400, { message: ["property branchId should not exist", "property role should not exist"] })), true);
  assert.equal(L.isLegacyScopeRejection(httpError(400, { message: ["password must be longer than or equal to 6 characters"] })), false);
  assert.equal(L.isLegacyScopeRejection(httpError(400, { message: ["role must be one of the following values: admin"] })), false);
  assert.equal(L.isLegacyScopeRejection(httpError(401, { message: "property role should not exist" })), false);
});

const fakePost = (answers) => {
  const calls = [];
  const post = async (body) => {
    calls.push(body);
    const a = answers.shift();
    if (a instanceof Error || (a && a.isAxiosError)) throw a;
    return a;
  };
  return { post, calls };
};
const legacy400 = () => httpError(400, { message: ["property role should not exist", "property branchId should not exist"] });

const asyncTests = [];
const atest = (name, fn) => asyncTests.push([name, fn]);

atest("postLogin: BE mới → 1 lần gọi, có role/branchId", async () => {
  const { post, calls } = fakePost([{ data: { ok: 1 } }]);
  const res = await L.postLogin(post, "a@b.com", "secret1", { role: "teacher", branchId: "b1" });
  assert.deepEqual(res, { data: { ok: 1 } });
  assert.deepEqual(calls, [{ email: "a@b.com", password: "secret1", role: "teacher", branchId: "b1" }]);
});

atest("postLogin: BE cũ trả 400 vì role/branchId → gọi lại ĐÚNG 1 lần chỉ email + password", async () => {
  const { post, calls } = fakePost([legacy400(), { data: { ok: 2 } }]);
  const res = await L.postLogin(post, "a@b.com", "secret1", { role: "teacher", branchId: "b1" });
  assert.deepEqual(res, { data: { ok: 2 } });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { email: "a@b.com", password: "secret1" });
});

atest("postLogin: lần gọi lại cũng lỗi → ném lỗi đó, không gọi lần 3", async () => {
  const err401 = httpError(401, { message: "Invalid credentials" });
  const { post, calls } = fakePost([legacy400(), err401, { data: "never" }]);
  await assert.rejects(L.postLogin(post, "a@b.com", "bad", { role: "student" }), (e) => e === err401);
  assert.equal(calls.length, 2);
});

atest("postLogin: 403 / 401 / 400 khác → không thử lại", async () => {
  for (const err of [
    httpError(403, { code: "AUTH_ROLE_MISMATCH" }),
    httpError(401, { message: "Invalid credentials" }),
    httpError(400, { message: ["password must be longer than or equal to 6 characters"] }),
  ]) {
    const { post, calls } = fakePost([err, { data: "never" }]);
    await assert.rejects(L.postLogin(post, "a@b.com", "secret1", { role: "student", branchId: "b1" }), (e) => e === err);
    assert.equal(calls.length, 1);
  }
});

atest("postLogin: không có role/branchId thì 400 không kích hoạt thử lại", async () => {
  const err = legacy400();
  const { post, calls } = fakePost([err, { data: "never" }]);
  await assert.rejects(L.postLogin(post, "a@b.com", "secret1"), (e) => e === err);
  assert.equal(calls.length, 1);
});

(async () => {
  for (const [name, fn] of asyncTests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
