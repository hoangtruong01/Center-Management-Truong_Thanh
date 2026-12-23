// lib/feedback/periods.ts: branch label on the admin evaluation period card.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const src = fs.readFileSync(path.join(ROOT, "lib/feedback/periods.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const P = mod.exports;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const BRANCHES = [{ _id: "b1", name: "Cơ sở Thủ Đức" }, { _id: "b2", name: "Cơ sở Gò Vấp" }];

test("populated branch shows its name", () => {
  assert.equal(P.periodBranchLabel({ _id: "b1", name: "Cơ sở Thủ Đức" }, BRANCHES), "Cơ sở Thủ Đức");
});

test("bare id string is looked up in the loaded branches (was: 'Tất cả cơ sở')", () => {
  assert.equal(P.periodBranchLabel("b2", BRANCHES), "Cơ sở Gò Vấp");
});

test("no branch (missing, empty, null) means every branch", () => {
  assert.equal(P.periodBranchLabel(undefined, BRANCHES), P.ALL_BRANCHES);
  assert.equal(P.periodBranchLabel("", BRANCHES), P.ALL_BRANCHES);
  assert.equal(P.periodBranchLabel(null, BRANCHES), P.ALL_BRANCHES);
});

test("unknown id (deleted branch, or list not loaded yet) is not shown as every branch", () => {
  assert.equal(P.periodBranchLabel("zz", BRANCHES), P.UNKNOWN_BRANCH);
  assert.equal(P.periodBranchLabel("b1", []), P.UNKNOWN_BRANCH);
  assert.equal(P.periodBranchLabel({ _id: "b1" }, BRANCHES), "Cơ sở Thủ Đức");
});

test("class card: no rating yet (server sends 0) → null, shown as 'Chưa có đánh giá'", () => {
  assert.equal(P.classRating({ totalEvaluated: 0, averageRating: 0 }), null);
  assert.equal(P.classRating({ averageRating: 4.2 }), null); // count missing
  assert.equal(P.classRating({ totalEvaluated: 3, averageRating: null }), null);
  assert.equal(P.classRating({ totalEvaluated: 3, averageRating: 4.3 }), 4.3);
  assert.equal(P.NO_CLASS_RATING, "Chưa có đánh giá");
});

console.log(`${passed} passed`);
