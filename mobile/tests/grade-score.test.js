// lib/assignments/score.ts: score typed when grading (GradeAssignmentDto:
// number, ≤ 2 decimals, ≥ 0; service: ≤ maxScore). Comma or dot accepted.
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
const S = load("lib/assignments/score.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("comma and dot both accepted", () => {
  assert.equal(S.parseScore("8,5"), 8.5);
  assert.equal(S.parseScore("8.25"), 8.25);
  assert.equal(S.parseScore(" 10 "), 10);
  assert.equal(S.scoreError("8,25", 10), null);
});

test("more than 2 decimals → blocked in the app (was a 400)", () => {
  assert.equal(S.scoreError("8,333", 10), S.MSG_SCORE_DECIMALS);
  assert.equal(S.scoreError("7.125", 10), S.MSG_SCORE_DECIMALS);
});

test("range 0 … maxScore (the server's limit is the assignment's maxScore, not a fixed 10)", () => {
  assert.equal(S.scoreError("0", 10), null);
  assert.equal(S.scoreError("10", 10), null);
  assert.equal(S.scoreError("10,5", 10), "Điểm không được lớn hơn 10.");
  assert.equal(S.scoreError("15", 20), null);
  assert.equal(S.scoreError("9,6", 9.5), "Điểm không được lớn hơn 9,5.");
});

test("not a number / negative → error; empty is not an error yet", () => {
  ["abc", "-1", "8,", ",5", "8,5,1"].forEach((t) => assert.equal(S.scoreError(t, 10), S.MSG_SCORE_NOT_NUMBER, t));
  assert.equal(S.scoreError("", 10), null);
  assert.equal(S.scoreError("  ", 10), null);
});

test("grading screen uses these rules", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/assignments/grade/[submissionId].tsx"), "utf8");
  assert.ok(src.includes('from "@/lib/assignments/score"'));
  assert.ok(src.includes("scoreErrorFor(scoreText, max)"));
  assert.ok(!/const parseScore = /.test(src), "local parseScore still there");
});

console.log(`${passed} passed`);
