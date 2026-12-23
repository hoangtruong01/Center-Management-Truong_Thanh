// lib/format/date.ts: dates in Vietnam time, "—" when missing.
// Run from mobile/: npm run test:unit
// The phone's zone must not matter: run in a zone far from Vietnam.
process.env.TZ = "America/New_York";
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const src = fs.readFileSync(path.join(ROOT, "lib/format/date.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const F = mod.exports;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("session from the server (ISO, UTC) shown in Vietnam time", () => {
  // 10:30Z = 17:30 in Vietnam, Thursday 24/12/2026
  assert.equal(F.formatWeekdayDateVN("2026-12-24T10:30:00.000Z"), "Thứ Năm, 24/12/2026");
  assert.equal(F.formatTimeRangeVN("2026-12-24T10:30:00.000Z", "2026-12-24T12:00:00.000Z"), "17:30 – 19:00");
});

test("day boundary: 18:00Z is already the next day in Vietnam", () => {
  assert.equal(F.formatDateVN("2026-12-24T18:00:00Z"), "25/12/2026");
  assert.equal(F.formatDateTimeVN("2026-12-24T18:00:00Z"), "25/12/2026 01:00");
});

test("missing, empty, null or invalid → '—' (never 'Invalid Date' or 1970)", () => {
  for (const v of [undefined, null, "", "abc", { $date: null }]) {
    assert.equal(F.formatDateVN(v), "—");
    assert.equal(F.formatWeekdayDateVN(v), "—");
    assert.equal(F.formatTimeVN(v), "—");
    assert.equal(F.formatDateTimeVN(v), "—");
  }
  assert.equal(F.formatTimeRangeVN(undefined, null), "—");
  assert.equal(F.formatTimeRangeVN("2026-12-24T10:30:00Z", undefined), "17:30 – —");
});

test("accepts Date, timestamp and { $date }", () => {
  const d = new Date("2026-01-05T01:02:00Z");
  assert.equal(F.formatDateTimeVN(d), "05/01/2026 08:02");
  assert.equal(F.formatDateTimeVN(d.getTime()), "05/01/2026 08:02");
  assert.equal(F.formatDateTimeVN({ $date: "2026-01-05T01:02:00Z" }), "05/01/2026 08:02");
});

console.log(`${passed} passed`);
