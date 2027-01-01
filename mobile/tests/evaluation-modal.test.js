// Rating a teacher: the words of the sheet can be read in the dark look, and a
// teacher waiting in two open periods is two different rows.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const need = (id) => (id === "react-native" ? { StyleSheet: { create: (s) => s } } : load(`${id.slice(2)}.ts`));
  new Function("require", "module", "exports", js)(need, mod, mod.exports);
  return mod.exports;
};
const { styles } = load("components/evaluations/rate-modal-styles.ts");
const sheet = read("components/evaluations/RateTeacherModal.tsx");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("dark sheet: words stand out from the background (4.5 or more)", () => {
  const card = styles.modalContentDark.backgroundColor;
  for (const name of ["textDark", "textMuted"]) assert.ok(contrast(styles[name].color, card) >= 4.5, name);
  assert.ok(contrast(styles.inputDark.color, styles.inputDark.backgroundColor) >= 4.5, "inputDark");
});

test("dark sheet: every word on the background has its dark colour", () => {
  for (const name of ["modalTitle", "evaluatingTeacher", "bold", "criteriaInputLabel", "commentLabel", "charCount"]) {
    assert.match(sheet, new RegExp(`styles\\.${name},\\s*isDark && styles\\.text(Dark|Muted)`), name);
  }
  assert.ok(sheet.includes("placeholderTextColor={isDark ? dark.muted : colors.muted}"));
});

test("two open periods: the row key has the period, the class and the teacher", () => {
  assert.ok(read("components/evaluations/RateTeachers.tsx").includes("key={`${item.periodId}-${item.classId}-${item.teacher._id}`}"));
});

console.log(`${passed} passed`);
