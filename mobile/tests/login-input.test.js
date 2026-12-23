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

test("/auth/login 400 or 401 → 'Email hoặc mật khẩu không đúng'; locked account says so", () => {
  assert.equal(L.loginErrorMessage(httpError(400, { message: ["password must be longer than or equal to 6 characters"] })), "Email hoặc mật khẩu không đúng");
  assert.equal(L.loginErrorMessage(httpError(401, { message: "Invalid credentials" })), "Email hoặc mật khẩu không đúng");
  assert.equal(L.loginErrorMessage(httpError(401, { message: "User is not active" })), L.MSG_ACCOUNT_DISABLED);
  assert.equal(L.loginErrorMessage(httpError(500)), null);
  assert.equal(L.loginErrorMessage(new Error("Network Error")), null);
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
  assert.ok(screen.includes("login(loginEmail, loginPassword)"));
  const store = fs.readFileSync(path.join(ROOT, "lib/stores/auth-store.ts"), "utf8");
  assert.ok(store.includes("loginErrorMessage(error) ??"));
});

console.log(`${passed} passed`);
