// The class screen in parts: names of the days and people, students read from
// both shapes of GET /classes/:id, and the search of a student.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(require, mod, mod.exports);
  return mod.exports;
};
const L = load("lib/classes/labels.ts");
const S = load("lib/classes/students.ts");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("timetable: day 0 is Sunday", () => {
  const at = (dayOfWeek) => ({ dayOfWeek, startTime: "08:00", endTime: "10:00" });
  assert.equal(L.scheduleText([at(1), at(0)]), "T2 08:00-10:00, CN 08:00-10:00");
  assert.equal(L.DAYS_OF_WEEK_FULL[6], "Thứ 7");
});

test("create form: the grade box is spelled right", () => {
  const form = fs.readFileSync(path.join(ROOT, "components/classes/CreateClassModal.tsx"), "utf8");
  assert.match(form, /label="Khối lớp \*"/);
});

test("teacher and branch: a name, or what is missing", () => {
  assert.equal(L.teacherName({ teacher: { fullName: "Lan", name: "L" } }), "Lan");
  assert.equal(L.teacherName({ teacher: { name: "L" } }), "L");
  assert.equal(L.teacherName({}), "Chưa phân công");
  assert.equal(L.branchName({ branch: { name: "Cơ sở 1" } }), "Cơ sở 1");
  assert.equal(L.branchName({}), "Chưa xác định");
});

test("students: filled-in ids, else `students`, else null", () => {
  const an = { _id: "1", name: "An" };
  assert.deepEqual(S.studentsOf({ studentIds: [an], students: [] }), [an]);
  assert.deepEqual(S.studentsOf({ studentIds: ["1"], students: [an] }), [an]);
  assert.deepEqual(S.studentsOf({ studentIds: [], students: [] }), []);
  assert.equal(S.studentsOf({ studentIds: ["1"] }), null, "bare ids are not shown as students");
});

test("search by name or email; blank matches all; no email is fine", () => {
  const an = { _id: "1", fullName: "Nguyễn An", email: "an@example.com" };
  for (const q of ["", "  ", "nguyễn", "AN@EX"]) assert.ok(S.matchStudent(an, q), q);
  assert.ok(!S.matchStudent(an, "bình"));
  assert.ok(!S.matchStudent({ _id: "2" }, "an"));
});

/** The create form without drawing it: a tiny React and a fake store */
const createForm = (createClass) => {
  const cells = [];
  const alerts = [];
  let at = 0;
  const effects = [];
  const react = {
    useState: (first) => {
      const i = at++;
      if (!(i in cells)) cells[i] = first;
      return [cells[i], (v) => { cells[i] = typeof v === "function" ? v(cells[i]) : v; }];
    },
    useRef: (first) => { const i = at++; if (!(i in cells)) cells[i] = { current: first }; return cells[i]; },
    useEffect: (fn, deps) => {
      const i = at++;
      if (JSON.stringify(cells[i]) !== JSON.stringify(deps)) { cells[i] = deps; effects.push(fn); }
    },
  };
  const stubs = {
    react,
    "react-native": { Alert: { alert: (title, text) => alerts.push([title, text]) } },
    "@/lib/errors": { friendlyError: (e) => e.message },
    "@/lib/stores": { useClassesStore: () => ({ createClass }) },
  };
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/classes/use-create-class.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id], mod, mod.exports);
  let reloads = 0;
  const hook = () => {
    at = 0;
    mod.exports.useCreateClass(() => { reloads++; });
    effects.splice(0).forEach((fn) => fn());
    at = 0;
    return mod.exports.useCreateClass(() => { reloads++; });
  };
  const fill = () => {
    hook().open();
    for (const [k, v] of Object.entries({ subject: "Toán", grade: "9", branchId: "b", teacherId: "t" })) hook().setField(k, v);
  };
  return { hook, fill, alerts, reloads: () => reloads };
};

test("create: default size 30, no timetable, name from subject and grade", async () => {
  const sent = [];
  const f = createForm(async (b) => { sent.push(b); });
  f.fill();
  f.hook().setField("maxStudents", "");
  await f.hook().handleCreateClass();
  assert.deepEqual(sent, [{ name: "Toán - Lớp 9", subject: "Toán", grade: "9", branchId: "b", teacherId: "t", description: "", maxStudents: 30, schedule: [] }]);
  assert.equal(f.hook().isVisible, false);
  assert.equal(f.reloads(), 1);
});

test("create: two presses make one class", async () => {
  let n = 0;
  const f = createForm(async () => { n++; });
  f.fill();
  const now = f.hook();
  await Promise.all([now.handleCreateClass(), now.handleCreateClass()]);
  assert.equal(n, 1);
});

test("create: refused by the server: the form stays filled and can be sent again", async () => {
  let n = 0;
  const f = createForm(async () => { if (++n === 1) throw new Error("trùng giờ"); });
  f.fill();
  f.hook().addSchedule();
  f.hook().updateSchedule(0, { daysOfWeek: [1, 4] });
  await f.hook().handleCreateClass();
  assert.deepEqual(f.alerts.at(-1), ["Lỗi", "trùng giờ"]);
  assert.equal(f.hook().isVisible, true);
  assert.equal(f.hook().createForm.name, "Toán - Lớp 9");
  assert.deepEqual(f.hook().schedules[0].daysOfWeek, [1, 4]);
  await f.hook().handleCreateClass();
  assert.equal(n, 2);
  assert.equal(f.hook().isVisible, false);
});

(async () => {
let passed = 0;
for (const [name, fn] of tests) {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
}
console.log(`${passed} passed`);
})();
