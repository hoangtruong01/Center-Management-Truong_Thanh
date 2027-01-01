// lib/finance/years.ts: the years of the finance screen follow the clock in
// Vietnam. Runs again with the phone in other time zones.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, `${rel}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => (id.startsWith("@/") ? load(id.slice(2)) : require(id)), mod, mod.exports);
  return mod.exports;
};
const Y = load("lib/finance/years");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("2027 can be chosen and comes first", () => {
  assert.deepEqual(Y.financeYears(new Date("2027-01-01T08:00:00+07:00")), [2027, 2026, 2025, 2024, 2023]);
});

test("the year turns at midnight in Vietnam", () => {
  const before = new Date("2026-12-31T23:59:59+07:00");
  const after = new Date("2027-01-01T00:00:00+07:00");
  assert.equal(Y.vnYear(before), 2026);
  assert.deepEqual(Y.financeYears(before), [2026, 2025, 2024, 2023]);
  assert.equal(Y.vnYear(after), 2027);
});

test("a phone with a wrong clock still gets one year", () => {
  assert.deepEqual(Y.financeYears(new Date("2001-05-01T00:00:00Z")), [2023]);
});

test("no year is written in the finance and login screens", () => {
  for (const file of ["app/(tabs)/admin/finance.tsx", "app/(auth)/login.tsx"]) {
    assert.doesNotMatch(read(file), /\b20[23]\d\b/, file);
  }
  assert.match(read("app/(tabs)/admin/finance.tsx"), /useState<number>\(\(\) => vnYear\(\)\)/);
});

if (!process.env.YEARS_CHILD) {
  for (const TZ of ["UTC", "America/Los_Angeles", "Pacific/Auckland"]) {
    test(`same answers on a phone in ${TZ}`, () => {
      const run = spawnSync(process.execPath, [__filename], { env: { ...process.env, TZ, YEARS_CHILD: "1" }, encoding: "utf8" });
      assert.equal(run.status, 0, run.stdout);
    });
  }
}

console.log(`\n${passed} passed`);
