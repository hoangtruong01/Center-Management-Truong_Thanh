// lib/branches/status.ts: a branch's two flags (status on the web, isActive in
// the app) are read together and written together.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/branches/status.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const B = mod.exports;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("open unless either flag says closed (schema defaults: active / true)", () => {
  assert.equal(B.isBranchOpen({}), true);
  assert.equal(B.isBranchOpen({ status: "active", isActive: true }), true);
  assert.equal(B.isBranchOpen({ status: "inactive", isActive: true }), false); // closed on the web
  assert.equal(B.isBranchOpen({ status: "active", isActive: false }), false); // closed by the old app
  assert.equal(B.isBranchOpen(null), false);
});

test("toggle writes both flags (UpdateBranchDto has status and isActive)", () => {
  assert.deepEqual(B.toggleBranchBody({ status: "active", isActive: true }), { status: "inactive", isActive: false });
  assert.deepEqual(B.toggleBranchBody({ status: "inactive", isActive: false }), { status: "active", isActive: true });
  // drifted data: shown closed → reopening fixes both
  assert.deepEqual(B.toggleBranchBody({ status: "inactive", isActive: true }), { status: "active", isActive: true });
});

test("branches screen: no isActive-only read or write left", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/admin/branches.tsx"), "utf8");
  assert.ok(!/isActive !== false/.test(src), "still reads isActive alone");
  assert.ok(!/\{\s*isActive:\s*!/.test(src), "still writes isActive alone");
  assert.ok(src.includes("toggleBranchBody(branch)"));
});

test("new data: open branches only; editing keeps the old one", () => {
  const list = [{ _id: "a" }, { _id: "b", status: "inactive" }, { _id: "c", isActive: false }];
  const ids = (keep) => B.branchChoices(list, keep).map((b) => b._id);
  assert.deepEqual(ids(), ["a"]);
  assert.deepEqual(ids(""), ["a"]);
  assert.deepEqual(ids("b"), ["a", "b"]);
});

test("create forms use it; filters and login still list every branch", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  assert.ok(read("components/classes/CreateClassModal.tsx").includes("branchChoices(branches).map"));
  assert.ok(read("components/evaluations/PeriodModal.tsx").includes("branchChoices(branches, periodBranch).map"));
  assert.ok(read("app/(tabs)/admin/finance.tsx").includes("{canAddExpense && ("));
  assert.ok(read("components/home/AdminMoney.tsx").includes("canAdd && <RowButton"));
  for (const f of ["app/(auth)/login.tsx", "app/(tabs)/admin/finance.tsx", "components/leaderboard/BranchPicker.tsx", "components/schedule/BranchPickerModal.tsx"]) {
    assert.ok(/\{branches\.map\(/.test(read(f)), f);
  }
});

console.log(`${passed} passed`);
