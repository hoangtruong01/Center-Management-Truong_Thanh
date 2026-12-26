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
