// lib/home/overview.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/home/overview.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)((n) => (n === "@/lib/format/numbers" ? { decimalText: (v, d) => v.toFixed(d).replace(".", ",") } : require(n)), mod, mod.exports);
const O = mod.exports;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("grade bands match grade detail screen", () => {
  assert.equal(O.gradeBand(8), "Giỏi");
  assert.equal(O.gradeBand(7.9), "Khá");
  assert.equal(O.gradeBand(6.5), "Khá");
  assert.equal(O.gradeBand(5), "Trung bình");
  assert.equal(O.gradeBand(4.9), "Yếu");
  assert.equal(O.gradeBand(null), null);
});
test("no grades / no rating shows —, never a made-up number", () => {
  assert.equal(O.formatScore(null), "—");
  assert.equal(O.formatScore(7.25), "7,3");
  assert.equal(O.formatRating(0), "—");
  assert.equal(O.formatRating(undefined), "—");
  assert.equal(O.formatRating(4.333), "4,3");
});
test("distinct students across classes (ids or populated objects)", () => {
  assert.equal(O.countDistinctStudents([
    { studentIds: ["a", "b"] },
    { studentIds: [{ _id: "b" }, "c", null] },
    {},
  ]), 3);
});
test("distinct teachers", () => {
  assert.equal(O.countDistinctTeachers([
    { teacherId: "t1" }, { teacher: { _id: "t1" }, teacherId: { _id: "t1" } }, { teacherId: "t2" }, {},
  ]), 2);
});
test("sessions this month exclude cancelled and other months", () => {
  const now = new Date(2026, 11, 15);
  const s = [
    { startTime: new Date(2026, 11, 1, 8).toISOString(), status: "approved" },
    { startTime: new Date(2026, 11, 20, 8).toISOString(), status: "pending" },
    { startTime: new Date(2026, 11, 3, 8).toISOString(), status: "cancelled" },
    { startTime: new Date(2026, 10, 30, 8).toISOString(), status: "approved" },
    { startTime: "bad" },
  ];
  assert.equal(O.countSessionsThisMonth(s, now), 2);
});
test("taught sessions: ended and not cancelled", () => {
  const now = new Date(2026, 11, 15, 12);
  const s = [
    { endTime: new Date(2026, 11, 15, 10).toISOString(), status: "approved" },
    { endTime: new Date(2026, 11, 15, 10).toISOString(), status: "cancelled" },
    { endTime: new Date(2026, 11, 15, 14).toISOString(), status: "approved" },
  ];
  assert.equal(O.countTaughtSessions(s, now), 1);
});
console.log(`${passed} passed`);
