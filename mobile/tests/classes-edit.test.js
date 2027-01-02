// lib/classes/edit.ts + the class screen: PATCH /classes/:id never sends tuitionFee
// (the server has none and rejects unknown keys); no tuition shown on screen.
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

const C = load("lib/classes/edit.ts");
// Fields UpdateClassDto (PartialType(CreateClassDto)) accepts.
const DTO_KEYS = new Set([
  "name", "subject", "grade", "description", "teacherId", "branchId", "maxStudents",
  "schedule", "studentIds", "startDate", "endDate", "status",
]);

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("body: only DTO keys, no tuitionFee", () => {
  const body = C.classEditBody({ name: " Toán 9A ", maxStudents: "25", description: "Ôn thi", tuitionFee: "500000" });
  assert.deepEqual(body, { name: "Toán 9A", maxStudents: 25, description: "Ôn thi" });
  Object.keys(body).forEach((k) => assert.ok(DTO_KEYS.has(k), `${k} is not in UpdateClassDto`));
});

test("body: empty name → null (screen asks for it); bad size → 30", () => {
  assert.equal(C.classEditBody({ name: "  ", maxStudents: "20", description: "" }), null);
  assert.equal(C.classEditBody({ name: "A", maxStudents: "", description: "" }).maxStudents, 30);
  assert.equal(C.classEditBody({ name: "A", maxStudents: "0", description: "" }).maxStudents, 30);
  assert.equal(C.classEditBody({ name: "A", maxStudents: "abc", description: "" }).maxStudents, 30);
});

test("screen: no tuition sent or shown; error goes through friendlyError", () => {
  const dir = path.join(ROOT, "components/classes");
  const src = [
    "app/(tabs)/classes.tsx",
    "lib/classes/use-class-detail.ts",
    "lib/classes/use-create-class.ts",
    ...fs.readdirSync(dir).map((f) => `components/classes/${f}`),
  ].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
  assert.ok(!/tuitionFee/.test(src), "the class screen still mentions tuitionFee");
  assert.ok(!src.replace(/^.*Học phí tháng này.*$/gm, "").includes("Học phí"), "the class screen still shows a tuition label");
  assert.ok(src.includes("api.patch(`/classes/${classId}`, sent)"));
  assert.ok(src.includes("friendlyError(error, MSG_CLASS_UPDATE_FAILED)"));
  const store = fs.readFileSync(path.join(ROOT, "lib/stores/classes-store.ts"), "utf8");
  assert.ok(!/tuitionFee\s*:/.test(store), "Class type still has tuitionFee");
});

(async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed++;
      console.log("ok  ", name);
    } catch (e) {
      console.log("FAIL", name, "\n   ", e.message);
      process.exitCode = 1;
    }
  }
  console.log(`${passed} passed`);
})();
