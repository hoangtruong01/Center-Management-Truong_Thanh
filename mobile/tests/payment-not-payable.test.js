// POST /payments/create → 409 PAYMENT_REQUEST_NOT_PAYABLE (fee cancelled or payment
// replaced meanwhile): server text shown, list refreshed.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};
const MESSAGE = "Khoản thu vừa bị huỷ hoặc vừa có giao dịch khác. Vui lòng tải lại danh sách.";
let failure;
const { usePaymentsStore } = load("lib/stores/payments-store.ts", {
  zustand: require(path.join(ROOT, "node_modules/zustand")),
  "@/lib/api": { __esModule: true, default: { post: async () => { throw failure; } } },
  "@/lib/errors": load("lib/errors.ts"),
  "@/lib/api-compat": load("lib/api-compat.ts"),
  "@/lib/payments/payer": load("lib/payments/payer.ts"),
});
const pay = () => usePaymentsStore.getState().createPayment({ requestIds: ["r1"], method: "PAYOS" });

const pending = [];
const test = (name, fn) => pending.push([name, fn]);

test("createPayment keeps the server's text and code", async () => {
  failure = { isAxiosError: true, response: { status: 409, data: { code: "PAYMENT_REQUEST_NOT_PAYABLE", message: MESSAGE } } };
  await assert.rejects(pay(), (e) => e.message === MESSAGE && e.code === "PAYMENT_REQUEST_NOT_PAYABLE");
});

test("other errors: no code", async () => {
  failure = { isAxiosError: true, response: { status: 500, data: {} } };
  await assert.rejects(pay(), (e) => e.code === null);
});

test("fee no longer there (404): says so, the modal closes and reloads the list", async () => {
  failure = { isAxiosError: true, response: { status: 404, data: { message: "Not Found" } } };
  await assert.rejects(pay(), (e) => e.code === "PAYMENT_REQUEST_GONE" && /không còn/.test(e.message));
  assert.match(read("components/PaymentModal.tsx"), /"PAYMENT_REQUEST_NOT_PAYABLE" \|\| err\?\.code === "PAYMENT_REQUEST_GONE"/);
});

test("scholarship line: from the money taken off, percent only when there is one", () => {
  const { scholarshipLine } = load("lib/payments/scholarship.ts");
  assert.deepEqual(scholarshipLine({ discountAmount: 200000, scholarshipPercent: 10 }), { label: "Học bổng 10%", amount: 200000 });
  assert.deepEqual(scholarshipLine({ discountAmount: 300000, scholarshipPercent: 0 }), { label: "Học bổng", amount: 300000 });
  assert.equal(scholarshipLine({ discountAmount: 0, scholarshipPercent: 10 }), null);
  assert.equal(scholarshipLine({}), null);
  for (const f of ["components/PaymentModal.tsx", "app/(tabs)/payments.tsx"]) assert.ok(!/scholarship(Type|Percent)/.test(read(f)), f);
});

test("waived or cancelled while the sheet is open: not called paid", () => {
  const src = read("components/PaymentModal.tsx");
  assert.match(src, /includes\("không hợp lệ hoặc"\)[\s\S]{0,160}vừa được đóng, huỷ hoặc miễn/);
});

test("CHARGE_NOT_PAYABLE: read before the words, which stay for an older server", async () => {
  for (const message of ["Một số yêu cầu không hợp lệ hoặc đã được thanh toán", "Yêu cầu học phí đang chờ duyệt ngoại lệ hoặc đã bị hủy, chưa thể thanh toán"]) {
    failure = { isAxiosError: true, response: { status: 400, data: { code: "CHARGE_NOT_PAYABLE", message } } };
    await assert.rejects(pay(), (e) => e.code === "CHARGE_NOT_PAYABLE");
  }
  const src = read("components/PaymentModal.tsx");
  const code = src.indexOf('err?.code === "CHARGE_NOT_PAYABLE"');
  const words = src.indexOf('includes("đã được thanh toán")');
  assert.ok(code > -1 && code < words);
  assert.match(src.slice(code, words), /đóng, huỷ, miễn hoặc đang chờ trung tâm duyệt[\s\S]*handleClose\(\);\s*onSuccess\(\);/);
});

test("CHARGE_AMOUNT_CHANGED: the new amount reaches the modal, which reloads and does not pay again", async () => {
  failure = { isAxiosError: true, response: { status: 409, data: { code: "CHARGE_AMOUNT_CHANGED", message: MESSAGE, currentAmount: 550000 } } };
  await assert.rejects(pay(), (e) => e.code === "CHARGE_AMOUNT_CHANGED" && e.currentAmount === 550000);
  const src = read("components/PaymentModal.tsx");
  assert.ok(src.includes("expectedAmount: request.finalAmount"));
  const part = src.slice(src.indexOf('=== "CHARGE_AMOUNT_CHANGED"'), src.indexOf('=== "CHARGE_NOT_PAYABLE"'));
  assert.match(part, /handleClose\(\);\s*onSuccess\(\);/);
  assert.ok(!/createPayment|handlePay/.test(part));
});

test("PaymentModal closes and refreshes the list on that code", () => {
  const src = read("components/PaymentModal.tsx");
  const i = src.indexOf('err?.code === "PAYMENT_REQUEST_NOT_PAYABLE"');
  assert.ok(i > -1);
  assert.match(src.slice(i, i + 600), /message[\s\S]*handleClose\(\);\s*onSuccess\(\);/);
});

(async () => {
  for (const [name, fn] of pending) {
    try { await fn(); console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
})();
