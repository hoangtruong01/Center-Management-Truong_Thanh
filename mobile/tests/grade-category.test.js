// lib/grades/category.ts: grade groups use the BE enum (test_15p | test_30p |
// giua_ky | cuoi_ky | khac) and manual grades keep their own category.
// Also: classes screen hides the student email row when BE does not send it.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const transpile = (rel) =>
  ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
const run = (js, req) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(req, mod, mod.exports);
  return mod.exports;
};
const service = run(transpile("lib/services/grading.service.ts"), () => ({ default: {} }));
const C = run(transpile("lib/grades/category.ts"), (name) => {
  if (name === "../services/grading.service") return service;
  throw new Error("unexpected require " + name);
});
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("BE codes get Vietnamese labels", () => {
  assert.equal(C.gradeCategoryLabel("test_15p"), "Kiểm tra 15 phút");
  assert.equal(C.gradeCategoryLabel("test_30p"), "Kiểm tra 30 phút");
  assert.equal(C.gradeCategoryLabel("giua_ky"), "Giữa kỳ");
  assert.equal(C.gradeCategoryLabel("cuoi_ky"), "Cuối kỳ");
  assert.equal(C.gradeCategoryLabel("khac"), "Khác");
  assert.equal(C.gradeCategoryLabel("mid_term"), "Khác");
});

test("sheet category first, then the record's own (manual grade)", () => {
  assert.equal(C.gradeCategoryOf({ gradingSheetId: { category: "giua_ky" }, category: "khac" }), "giua_ky");
  assert.equal(C.gradeCategoryOf({ gradingSheetId: null, category: "cuoi_ky" }), "cuoi_ky");
  assert.equal(C.gradeCategoryOf({ category: "test_30p" }), "test_30p");
});

test("unknown or missing codes join the single 'khac' group", () => {
  assert.equal(C.gradeCategoryOf({}), "khac");
  assert.equal(C.gradeCategoryOf({ category: "mid_term" }), "khac");
  assert.equal(C.gradeCategoryOf({ category: "toString" }), "khac");
});

test("grade screen uses the helper, no local label table", () => {
  const src = read("app/grades/[id].tsx");
  assert.ok(!/CATEGORY_LABELS/.test(src));
  assert.ok(src.includes("gradeCategoryOf(g)") && src.includes("gradeCategoryLabel(cat)"));
});

test("classes: student email row only when BE sent an email", () => {
  const src = read("components/classes/student-parts.tsx");
  assert.ok(/\{!!item\.email && \(\s*<Text/.test(src));
});

console.log(`${passed} passed`);
