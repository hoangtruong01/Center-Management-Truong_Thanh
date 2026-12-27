// lib/accounts/taken-contact.ts: POST /users refused because the email or the
// phone is already used (409 USER_EXISTS + fields) → message under that field.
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
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};
const E = load("lib/errors.ts");
const T = load("lib/accounts/taken-contact.ts", { "@/lib/errors": E });
const httpError = (status, data = {}) => ({ isAxiosError: true, message: `Request failed with status code ${status}`, response: { status, data } });
const taken = (fields) => httpError(409, { statusCode: 409, code: "USER_EXISTS", message: "User already exists", fields });

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("one message per taken field", () => {
  assert.deepEqual(T.takenContactErrors(taken(["email"])), { email: T.MSG_EMAIL_TAKEN });
  assert.deepEqual(T.takenContactErrors(taken(["phone"])), { phone: T.MSG_PHONE_TAKEN });
  assert.deepEqual(T.takenContactErrors(taken(["email", "phone"])), { email: T.MSG_EMAIL_TAKEN, phone: T.MSG_PHONE_TAKEN });
});

test("no field named: null, and one sentence for both", () => {
  for (const e of [taken(undefined), taken([]), taken(["other"]), taken("email"), httpError(409, { message: "User already exists" })]) {
    assert.equal(T.takenContactErrors(e), null);
    assert.equal(T.createErrorMessage(e), T.MSG_CONTACT_TAKEN);
  }
});

test("other failures keep their usual message", () => {
  assert.equal(T.createErrorMessage(httpError(500)), E.MSG_SERVER);
  assert.equal(T.createErrorMessage(httpError(400, { message: "Cơ sở đã đóng" })), "Cơ sở đã đóng");
  assert.equal(T.createErrorMessage(httpError(400, { message: ["phone must be a string"] })), T.MSG_CREATE_FAILED);
  assert.equal(T.createErrorMessage(httpError(409, { code: "OTHER", message: "Conflict" })), T.MSG_CREATE_FAILED);
  assert.equal(T.createErrorMessage({ isAxiosError: true, message: "Network Error" }), E.MSG_OFFLINE);
  for (const e of [httpError(400, { code: "VALIDATION", fields: ["email"] }), new Error("x"), null, undefined]) {
    assert.equal(T.takenContactErrors(e), null);
  }
});

test("the create form shows each message under its own field and clears it when typing", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/admin/accounts.tsx"), "utf8").replace(/\r\n/g, "\n");
  const at = (s) => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("value={newUserForm.email}") < at("{takenErrors.email}</Text>"));
  assert.ok(at("{takenErrors.email}</Text>") < at("value={newUserForm.phone}"));
  assert.ok(at("value={newUserForm.phone}") < at("{takenErrors.phone}</Text>"));
  assert.ok(src.includes("setTakenErrors((prev) => ({ ...prev, email: undefined }))"));
  assert.ok(src.includes("setTakenErrors((prev) => ({ ...prev, phone: undefined }))"));
});

console.log(`${passed} passed`);
