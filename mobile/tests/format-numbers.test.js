// lib/format/numbers.ts and lib/attendance/auto.ts: missing data shows "—", automatic absences are labelled.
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
const D = load("lib/format/date.ts");
const N = load("lib/format/numbers.ts", { "./date": D });
const A = load("lib/attendance/auto.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("class size: '12/30' with a limit, '12' without (was '12/')", () => {
  assert.equal(N.classSizeText(12, 30), "12/30");
  assert.equal(N.classSizeText(12, undefined), "12");
  assert.equal(N.classSizeText(12, 0), "12");
  assert.equal(N.classSizeText(undefined, 30), "0/30");
  assert.equal(N.hasClassLimit(null), false);
});

test("fill bar: never NaN, capped at 100", () => {
  assert.equal(N.classFillPercent(12, undefined), 0);
  assert.equal(N.classFillPercent(15, 30), 50);
  assert.equal(N.classFillPercent(40, 30), 100);
});

test("money: missing → '—' (was '0 ₫'); real 0 stays 0", () => {
  assert.equal(N.moneyText(undefined), "—");
  assert.equal(N.moneyText(null), "—");
  assert.equal(N.moneyText(NaN), "—");
  assert.match(N.moneyText(1500000), /1\.500\.000/);
  assert.match(N.moneyText(0), /^0/);
  assert.equal(N.plainNumber(undefined), null);
  assert.equal(N.plainNumber(1500000), "1.500.000");
});

test("compactMoney: one decimal, comma, whole amounts without it, same on every screen", () => {
  const cases = { 13500000: "13,5 tr", 15000000: "15 tr", 1230000000: "1,2 tỷ", 999960000: "1 tỷ", 500000: "500K", 999600: "1 tr", 900: "900", 0: "0", "-2500000": "-2,5 tr" };
  for (const [n, text] of Object.entries(cases)) assert.equal(N.compactMoney(Number(n)), text);
  assert.equal(N.compactMoney(undefined), "—");
  for (const f of ["app/(tabs)/admin/payments", "app/(tabs)/admin/finance", "components/home/AdminMoney", "components/home/AdminHome"]) {
    const src = fs.readFileSync(path.join(ROOT, `${f}.tsx`), "utf8");
    assert.ok(src.includes("compactMoney("), f);
    assert.ok(!/toFixed\(\d\)\} (Tr|Tỷ)/i.test(src), f);
  }
});

test("fixedOrDash: '8,5' or '—' (was '0')", () => {
  assert.equal(N.fixedOrDash(8.46, 1), "8,5");
  assert.equal(N.decimalText(8.25), "8,25");
  assert.equal(N.decimalText(9), "9");
  assert.equal(N.fixedOrDash(undefined, 1), "—");
});

test("automatic absence: virtual or source auto; label only while still absent", () => {
  assert.equal(A.isAutoRecord({ _id: "auto-s1-u1", virtual: true, status: "absent" }), true);
  assert.equal(A.isAutoRecord({ source: "auto", status: "absent" }), true);
  assert.equal(A.isAutoRecord({ source: "teacher", status: "absent" }), false);
  assert.equal(A.isAutoRecord(null), false);
  assert.equal(A.autoAbsentLabel({ auto: true, status: "absent" }), "Tự động ghi vắng");
  assert.equal(A.autoAbsentLabel({ auto: true, status: "present" }), null);
  assert.equal(A.autoAbsentLabel({ auto: false, status: "absent" }), null);
});

console.log(`${passed} passed`);
