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
test("no rating shows —, never a made-up number", () => {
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
console.log(`${passed} passed`);
