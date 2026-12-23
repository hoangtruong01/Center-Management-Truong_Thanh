// lib/accounts/status.ts: lock / unlock / approve with `status` (the server has no isActive).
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

const calls = [];
const api = {
  patch: async (url, body) => {
    calls.push({ url, body });
    return { data: {} };
  },
};
const E = load("lib/errors.ts");
const S = load("lib/accounts/status.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/errors": E,
});

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const httpError = (status, data = {}) => Object.assign(new Error(`Request failed with status code ${status}`), {
  isAxiosError: true,
  response: { status, data },
});

test("status: missing or unknown = active (schema default); isActive is ignored", () => {
  assert.equal(S.statusOf({}), "active");
  assert.equal(S.statusOf(null), "active");
  assert.equal(S.statusOf({ status: "locked" }), "locked");
  assert.equal(S.statusOf({ status: "pending" }), "pending");
  assert.equal(S.statusOf({ isActive: false }), "active");
});

test("labels and buttons as approved", () => {
  assert.equal(S.STATUS_UI.active.label, "Đang hoạt động");
  assert.equal(S.STATUS_UI.active.action, "Khoá tài khoản");
  assert.equal(S.STATUS_UI.locked.label, "Đã khoá");
  assert.equal(S.STATUS_UI.locked.action, "Mở khoá");
  assert.equal(S.STATUS_UI.pending.label, "Chờ duyệt");
  assert.equal(S.STATUS_UI.pending.action, "Duyệt tài khoản");
});

test("transitions: active → locked (asks first); locked → active; pending → active (no question)", () => {
  assert.equal(S.STATUS_UI.active.next, "locked");
  assert.equal(S.STATUS_UI.locked.next, "active");
  assert.equal(S.STATUS_UI.pending.next, "active");
  assert.equal(S.needsConfirm("active"), true);
  assert.equal(S.needsConfirm("locked"), false);
  assert.equal(S.needsConfirm("pending"), false);
  assert.equal(S.lockConfirmText("Trần Bình"), "Khoá tài khoản Trần Bình? Người này sẽ không đăng nhập được.");
});

test("no status button on your own account", () => {
  assert.equal(S.canChangeStatus("me", "me"), false);
  assert.equal(S.canChangeStatus("u2", "me"), true);
  assert.equal(S.canChangeStatus("u2", undefined), false);
});

test("filter and counts by status", () => {
  const list = [{ status: "active" }, {}, { status: "locked" }, { status: "pending" }, { status: "pending" }];
  assert.equal(S.filterByStatus(list, "all").length, 5);
  assert.equal(S.filterByStatus(list, "active").length, 2);
  assert.equal(S.filterByStatus(list, "pending").length, 2);
  assert.deepEqual(S.countByStatus(list), { all: 5, active: 2, locked: 1, pending: 2 });
});

test("errors: server text shown (e.g. refusing to lock yourself); 404 → account gone", () => {
  assert.equal(S.statusErrorMessage(httpError(400, { message: "Không thể khoá chính mình" })), "Không thể khoá chính mình");
  assert.equal(S.statusErrorMessage(httpError(404, { code: "NOT_FOUND" })), "Tài khoản không còn tồn tại.");
  assert.equal(
    S.statusErrorMessage(httpError(400, { message: ["property isActive should not exist"] })),
    "Chưa đổi được trạng thái tài khoản. Vui lòng thử lại.",
  );
});

test("API: PATCH /users/:id { status } only — never isActive", async () => {
  calls.length = 0;
  await S.updateStatus("u2", "locked");
  await S.updateStatus("u3", "active");
  assert.deepEqual(calls, [
    { url: "/users/u2", body: { status: "locked" } },
    { url: "/users/u3", body: { status: "active" } },
  ]);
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
