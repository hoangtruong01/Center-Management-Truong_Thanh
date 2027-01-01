// (e) class-health paidRate is a ratio 0..1 → shown as a whole percent.
// (f) GET /payments/admin/all ignores query params → tabs filter on the app.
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
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const H = load("lib/finance/class-health.ts");
assert.equal(H.paidOfText({ paidCount: 3, totalStudents: 6, waivedCount: 1 }), "3/5 HS");
assert.equal(H.paidOfText({ paidCount: 3, totalStudents: 6 }), "3/6 HS");
const P = load("lib/admin/payments-list.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("paidRate ratio → percent text", () => {
  assert.equal(H.paidRateText(0.5), "50%");
  assert.equal(H.paidRateText(1), "100%");
  assert.equal(H.paidRateText(2 / 3), "67%");
  assert.equal(H.paidRateText(0), "0%");
  assert.equal(H.paidRateText(undefined), "0%");
  assert.equal(H.paidRateText(NaN), "0%");
});

const list = [
  { _id: "1", status: "success", amount: 100 },
  { _id: "2", status: "pending_cash", amount: 50 },
  { _id: "3", status: "pending", amount: 30 },
  { _id: "4", status: "init", amount: 10 },
  { _id: "5", status: "cancelled", amount: 20 },
  { _id: "6", status: "failed", amount: 5 },
  { _id: "7", status: "completed", amount: 40 },
];
const ids = (xs) => xs.map((x) => x._id).join(",");

test("payment method: a name, not the server's code", () => {
  assert.equal(P.methodLabel("CASH"), "Tiền mặt");
  assert.equal(P.methodLabel("PAYOS"), "PayOS");
  assert.equal(P.methodLabel(undefined), null);
});

test("each tab shows only its statuses", () => {
  assert.equal(ids(P.filterPaymentsByTab(list, "all")), "1,2,3,4,5,6,7");
  assert.equal(ids(P.filterPaymentsByTab(list, "pending_cash")), "2");
  assert.equal(ids(P.filterPaymentsByTab(list, "success")), "1,7");
  assert.equal(ids(P.filterPaymentsByTab(list, "pending")), "3,4");
  assert.equal(ids(P.filterPaymentsByTab(list, "cancelled")), "5");
});

test("summary covers the whole list", () => {
  assert.deepEqual(P.summarizePayments(list), {
    totalRevenue: 140, totalPending: 3, totalCompleted: 2, totalCount: 7,
  });
});

test("screens wired: no status param sent, percent via helper", () => {
  const pay = read("app/(tabs)/admin/payments.tsx");
  assert.ok(!/params\.status/.test(pay));
  assert.ok(pay.includes("filterPaymentsByTab(show(allPayments), selectedStatus)"));
  const fin = read("app/(tabs)/admin/finance.tsx");
  assert.ok(!/\{item\.paidRate\}%/.test(fin));
  assert.ok(fin.includes("paidRateText(item.paidRate)"));
});

console.log(`${passed} passed`);
