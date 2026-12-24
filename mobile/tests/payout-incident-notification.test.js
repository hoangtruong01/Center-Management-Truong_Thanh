// (g) payout dates use BE names (paymentDate / confirmationDate).
// (h) "bởi …" only with a resolver name; urgent / class_transfer notifications
//     have their own look.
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
const P = load("lib/finance/payout.ts");
const R = load("lib/incidents/resolved.ts");
const N = load("lib/notifications/type-config.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("payout dates from BE fields", () => {
  assert.equal(P.payoutNotifiedAt({ paymentDate: "2026-12-01", createdAt: "2026-11-30" }), "2026-12-01");
  assert.equal(P.payoutNotifiedAt({ createdAt: "2026-11-30" }), "2026-11-30");
  assert.equal(P.payoutNotifiedAt({}), undefined);
  assert.equal(P.payoutConfirmedAt({ confirmationDate: "2026-12-02" }), "2026-12-02");
  assert.equal(P.payoutConfirmedAt({}), undefined);
});

test("payroll screen no longer reads notifiedAt / confirmedAt", () => {
  const src = read("app/payroll.tsx");
  assert.ok(!/payout\.(notifiedAt|confirmedAt)/.test(src));
  assert.ok(src.includes("payoutNotifiedAt(payout)") && src.includes("payoutConfirmedAt(payout)"));
});

test("resolver name only when populated with a name", () => {
  assert.equal(R.resolverName({ _id: "a", name: "Admin Lan" }), "Admin Lan");
  assert.equal(R.resolverName("65f0c0ffee"), null); // bare id (not populated)
  assert.equal(R.resolverName({ _id: "a" }), null);
  assert.equal(R.resolverName({ _id: "a", name: "  " }), null);
  assert.equal(R.resolverName(null), null);
});

test("incident screens hide 'bởi' without a name", () => {
  for (const f of ["app/(tabs)/incidents.tsx", "app/incidents-report.tsx"]) {
    const src = read(f);
    assert.ok(!/resolvedBy\.name/.test(src), f);
    assert.ok(src.includes("resolverName(incident.resolvedBy) && ("), f);
  }
});

test("urgent and class_transfer have their own look; unknown → Thông tin", () => {
  assert.equal(N.notificationTypeConfig("urgent").label, "Khẩn cấp");
  assert.equal(N.notificationTypeConfig("class_transfer").label, "Chuyển lớp");
  assert.equal(N.notificationTypeConfig("incident").label, "Sự cố");
  assert.equal(N.notificationTypeConfig("incident").bgColor, "#FEF3C7");
  assert.equal(N.notificationTypeConfig("info").label, "Thông tin");
  assert.equal(N.notificationTypeConfig("something_new").label, "Thông tin");
  assert.equal(N.notificationTypeConfig(undefined).label, "Thông tin");
  assert.equal(N.notificationTypeConfig("grade").label, "Đã chấm điểm");
});

console.log(`${passed} passed`);
