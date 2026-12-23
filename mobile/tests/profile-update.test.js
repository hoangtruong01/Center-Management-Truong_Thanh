// lib/profile/update.ts: PATCH /users/me/profile (UpdateMyProfileDto: name, phone, avatarUrl).
// Emptied phone is sent as "" (server clears it); server messages shown as they are.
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
const P = load("lib/profile/update.ts", { "@/lib/errors": E });
const httpError = (status, data = {}) => ({ isAxiosError: true, response: { status, data } });

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("emptied phone is sent as \"\" (server clears it); only name + phone", () => {
  assert.deepEqual(P.profileBody({ fullName: " Lê Hoa ", phone: "   " }), { name: "Lê Hoa", phone: "" });
  assert.deepEqual(P.profileBody({ fullName: "Lê Hoa", phone: " 0912 345 678 " }), { name: "Lê Hoa", phone: "0912 345 678" });
  const DTO = new Set(["name", "phone", "avatarUrl"]);
  Object.keys(P.profileBody({ fullName: "A", phone: "" })).forEach((k) => assert.ok(DTO.has(k), k));
  assert.equal(P.savedPhone(""), undefined);
  assert.equal(P.savedPhone(" 0912 "), "0912");
});

test("same checks as UpdateMyProfileDto before sending", () => {
  assert.equal(P.profileFormError({ fullName: "   ", phone: "" }), "Họ tên không được để trống");
  assert.equal(P.profileFormError({ fullName: "x".repeat(101), phone: "" }), P.MSG_NAME_LONG);
  assert.equal(P.profileFormError({ fullName: "A", phone: "" }), null);
  assert.equal(P.profileFormError({ fullName: "A", phone: "+84 912.345-678" }), null);
  assert.equal(P.profileFormError({ fullName: "A", phone: "09abc" }), P.MSG_PHONE_FORMAT);
  assert.equal(P.profileFormError({ fullName: "A", phone: "1".repeat(21) }), P.MSG_PHONE_LONG);
});

test("server messages: array joined, 409 phone taken, English → fallback", () => {
  const arr = httpError(400, { message: ["Họ tên không được để trống", "Số điện thoại tối đa 20 ký tự"] });
  assert.equal(P.profileErrorMessage(arr), "Họ tên không được để trống\nSố điện thoại tối đa 20 ký tự");
  assert.equal(P.profileErrorMessage(httpError(409, { message: "Số điện thoại này đã được sử dụng" })), "Số điện thoại này đã được sử dụng");
  assert.equal(P.profileErrorMessage(httpError(409, { message: "Conflict" })), "Số điện thoại này đã được sử dụng");
  assert.equal(P.profileErrorMessage(httpError(400, { message: ["property email should not exist"] })), P.MSG_PROFILE_FAILED);
  assert.equal(P.avatarErrorMessage(httpError(400, { message: ["Ảnh đại diện phải là đường dẫn https"] })), "Ảnh đại diện phải là đường dẫn https");
});

test("profile screen uses these helpers; no `|| undefined` on phone", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/profile.tsx"), "utf8");
  assert.ok(!/phone:\s*profileForm\.phone\.trim\(\)\s*\|\|\s*undefined/.test(src));
  assert.ok(src.includes('api.patch("/users/me/profile", body)'));
  assert.ok(src.includes("profileErrorMessage(error)"));
  assert.ok(src.includes("avatarErrorMessage(error)"));
});

console.log(`${passed} passed`);
