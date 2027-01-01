// The student's fee screen: order of the fees, the words of a row, the two
// numbers, and what the store keeps from GET /payment-requests/my/all.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const near = (id) => (id.startsWith("@/") ? id.slice(2) : id.startsWith("./") ? `${path.posix.dirname(rel)}/${id.slice(2)}` : null);
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? (near(id) ? load(`${near(id)}.ts`, stubs) : require(id)), mod, mod.exports);
  return mod.exports;
};
const F = load("lib/payments/student-fees.ts");
const now = new Date("2027-01-01T03:00:00Z"); // 10:00 in Vietnam
const fee = (o) => ({ status: "pending", className: "Toán 9A", title: "Học phí tháng 12/2026", finalAmount: 600000, discountAmount: 0, scholarshipPercent: 0, ...o });
const flat = (s) => s.replace(/\u00a0/g, " ");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("to pay: nearest due date first, no due date last, paid and cancelled left out", () => {
  const list = [
    fee({ _id: "none" }),
    fee({ _id: "far", dueDate: "2027-01-15" }),
    fee({ _id: "paid", dueDate: "2026-12-01", status: "paid" }),
    fee({ _id: "late", dueDate: "2026-12-25", status: "overdue" }),
    fee({ _id: "off", dueDate: "2026-12-01", status: "cancelled" }),
    fee({ _id: "free", dueDate: "2026-12-01", status: "waived" }),
    fee({ _id: "none2" }),
  ];
  assert.deepEqual(F.openFees(list).map((f) => f._id), ["late", "far", "none", "none2"]);
  assert.equal(list[0]._id, "none", "the list of the store is not reordered");
});

test("row: class and title, due date, scholarship by percent or by amount, never its kind", () => {
  const due = "2026-12-24T17:00:00Z"; // 25/12 in Vietnam
  assert.equal(F.feeTitle(fee()), "Toán 9A · Học phí tháng 12/2026");
  assert.equal(F.feeTitle(fee({ className: undefined, title: "" })), "Học phí");
  assert.equal(F.feeDetail(fee({ dueDate: due })), "Hạn 25/12/2026");
  assert.equal(F.feeDetail(fee()), "Không có hạn");
  assert.equal(flat(F.feeDetail(fee({ dueDate: due, discountAmount: 600000, scholarshipPercent: 50, scholarshipType: "orphan" }))), "Hạn 25/12/2026 · đã trừ học bổng 50%: 600.000 ₫");
  assert.equal(flat(F.feeDetail(fee({ dueDate: due, discountAmount: 300000 }))), "Hạn 25/12/2026 · đã trừ học bổng: 300.000 ₫");
  assert.equal(F.feeDetail(fee({ status: "paid", dueDate: due, paidAt: "2026-12-22T03:00:00Z" })), "Đã đóng ngày 22/12/2026");
});

test("label: late red, near amber, far grey, paid green", () => {
  const chip = (o) => F.feeChip(fee(o), now);
  assert.deepEqual(chip({ dueDate: "2026-12-25" }), { text: "Quá hạn 7 ngày", tone: "red" });
  assert.deepEqual(chip({ dueDate: "2027-01-01" }), { text: "Còn 13 giờ", tone: "red" });
  assert.deepEqual(chip({ dueDate: "2027-01-03" }), { text: "Còn 2 ngày", tone: "amber" });
  assert.deepEqual(chip({ dueDate: "2027-01-15" }), { text: "Còn 14 ngày", tone: "gray" });
  assert.equal(chip({}), null);
  assert.equal(chip({ status: "paid", dueDate: "2026-12-25" }).text, "Đã thanh toán");
  assert.equal(chip({ status: "cancelled", dueDate: "2026-12-25" }).text, "Đã huỷ");
  assert.deepEqual(chip({ status: "waived", dueDate: "2026-12-25" }), { text: "Được miễn", tone: "violet" });
});

test("numbers: only paid money is paid; the scholarship of the fee due next", () => {
  const paid = fee({ status: "paid", finalAmount: 500000, createdAt: "2026-11-01", discountAmount: 1, scholarshipPercent: 30 });
  assert.equal(F.paidTotal([paid, fee(), fee({ status: "cancelled" })]), 500000);
  assert.equal(F.scholarshipNow([paid, fee({ discountAmount: 600000, scholarshipPercent: 50 })]), "50%");
  assert.equal(F.scholarshipNow([paid]), "30%");
  assert.equal(flat(F.scholarshipNow([fee({ discountAmount: 300000 })])), "300.000 ₫");
  assert.equal(F.scholarshipNow([paid, fee()]), "Không có");
  assert.equal(F.scholarshipNow([]), "—");
});

test("waived: in no total, no count, no list to pay, though it keeps its amount", () => {
  const C = load("lib/payments/children-summary.ts");
  const list = [fee({ _id: "a", dueDate: "2020-01-01" }), fee({ _id: "w", status: "waived", dueDate: "2020-01-01", finalAmount: 900000, isOverdue: false })];
  assert.deepEqual(C.pendingSummary(list), { count: 1, amount: 600000, overdue: 1 });
  assert.equal(C.familySummary([{ requests: [list[1]] }]).childrenWithPending, 0);
  assert.deepEqual(F.openFees(list).map((f) => f._id), ["a"]);
  assert.equal(F.paidTotal(list), 0);
});

test("store: one call gives every fee and the open ones; a failure keeps them unknown", async () => {
  let answer = async () => { throw new Error("500"); };
  const urls = [];
  const zustand = { create: (fn) => { let s; const set = (p) => { s = { ...s, ...p }; }; s = fn(set, () => s); return { getState: () => s }; } };
  const store = load("lib/stores/payment-requests-store.ts", {
    zustand,
    "@/lib/api": { __esModule: true, default: { get: (u) => { urls.push(u); return answer(); } } },
    "@/lib/errors": { friendlyError: (_, text) => text },
  }).usePaymentRequestsStore;
  await store.getState().fetchAllMyRequests();
  assert.equal(store.getState().allMyRequests, null);
  assert.ok(store.getState().error);
  answer = async () => ({ data: [fee({ _id: "a", status: "paid" }), fee({ _id: "b" })] });
  await store.getState().fetchAllMyRequests();
  const s = store.getState();
  assert.deepEqual([s.allMyRequests.length, s.myRequests.map((f) => f._id), s.error], [2, ["b"], null]);
  assert.deepEqual(urls, ["/payment-requests/my/all", "/payment-requests/my/all"]);
});

(async () => {
  let passed = 0;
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
