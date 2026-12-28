// lib/finance/expense.ts: expenseDate must be YYYY-MM-DD (@IsDateString) or left out.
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
const X = load("lib/finance/expense.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("dd/mm/yyyy → YYYY-MM-DD; YYYY-MM-DD kept", () => {
  assert.deepEqual(X.checkExpenseDate("24/12/2026"), { ok: true, value: "2026-12-24" });
  assert.deepEqual(X.checkExpenseDate("1/2/2026"), { ok: true, value: "2026-02-01" });
  assert.deepEqual(X.checkExpenseDate(" 2026-12-24 "), { ok: true, value: "2026-12-24" });
});

test("empty → ok, no value (left out of the body)", () => {
  assert.deepEqual(X.checkExpenseDate(""), { ok: true });
  assert.deepEqual(X.checkExpenseDate("   "), { ok: true });
  assert.deepEqual(X.checkExpenseDate(undefined), { ok: true });
});

test("not a real day or not a date → error, nothing sent", () => {
  ["31/02/2026", "32/01/2026", "2026-13-01", "24-12", "abc", "12/24/2026"].forEach((t) => {
    assert.deepEqual(X.checkExpenseDate(t), { ok: false, message: X.MSG_EXPENSE_DATE }, t);
  });
});

test("body: expenseDate only when valid; no other keys than CreateExpenseDto", () => {
  const DTO = new Set(["branchId", "amount", "description", "expenseDate"]);
  const withDate = X.expenseBody({ branchId: "b1", amount: 50000, description: "Điện", expenseDate: "24/12/2026" });
  assert.equal(withDate.expenseDate, "2026-12-24");
  Object.keys(withDate).forEach((k) => assert.ok(DTO.has(k), k));
  const noDate = X.expenseBody({ branchId: "b1", amount: 50000, description: "Điện", expenseDate: "" });
  assert.equal("expenseDate" in noDate, false);
  const bad = X.expenseBody({ branchId: "b1", amount: 50000, description: "Điện", expenseDate: "xx" });
  assert.equal("expenseDate" in bad, false);
});

test("picker helpers round-trip", () => {
  assert.equal(X.dateToYmd(X.ymdToDate("2026-03-09")), "2026-03-09");
  assert.equal(X.ymdToVN("2026-03-09"), "09/03/2026");
  assert.equal(X.ymdToVN(""), "");
});

test("screens: no free-text date field left; store builds the body", () => {
  for (const rel of ["app/(tabs)/admin/finance.tsx", "components/home/AdminMoney.tsx"]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(!src.includes('placeholder="YYYY-MM-DD"'), `${rel} still has a typed date`);
    assert.ok(src.includes("<ExpenseDateField"), rel);
    assert.ok(src.includes("checkExpenseDate(expenseDate)"), rel);
  }
  const store = fs.readFileSync(path.join(ROOT, "lib/stores/finance-store.ts"), "utf8");
  assert.ok(store.includes('api.post("/admin/finance/expenses", expenseBody(data))'));
});

console.log(`${passed} passed`);
