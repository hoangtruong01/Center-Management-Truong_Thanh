// The open class with a slow or failing network: nothing said twice, nothing
// sent twice, no students of another class, and a way to try again.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

/** The hook without drawing: a tiny React, fake alerts and a fake server */
const setUp = (server) => {
  const cells = [];
  const alerts = [];
  const calls = [];
  let at = 0;
  let reloads = 0;
  const cell = (first) => { const i = at++; if (!(i in cells)) cells[i] = first; return i; };
  const ask = (method) => (url, body) => {
    calls.push([method, url, body]);
    return server(method, url, body);
  };
  const stubs = {
    react: {
      useState: (first) => {
        const i = cell(first);
        return [cells[i], (v) => { cells[i] = typeof v === "function" ? v(cells[i]) : v; }];
      },
      useRef: (first) => cells[cell({ current: first })],
    },
    "react-native": { Alert: { alert: (title, text) => alerts.push(`${title}: ${text}`) } },
    "@/lib/api": { __esModule: true, default: { get: ask("GET"), post: ask("POST"), patch: ask("PATCH") } },
    "@/lib/errors": { friendlyError: (e, fallback) => fallback },
  };
  const load = (rel) => {
    const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const mod = { exports: {} };
    new Function("require", "module", "exports", js)((id) => stubs[id] || load(id.startsWith("./") ? `${path.posix.dirname(rel)}/${id.slice(2)}.ts` : `${id.slice(2)}.ts`), mod, mod.exports);
    return mod.exports;
  };
  const { useClassDetail } = load("lib/classes/use-class-detail.ts");
  const d = () => { at = 0; return useClassDetail(() => { reloads++; }); };
  return { d, alerts, calls, reloads: () => reloads };
};
const later = () => { let done, fail; const promise = new Promise((a, b) => { done = a; fail = b; }); return { promise, done, fail }; };
const A = { _id: "A", name: "Lớp A", maxStudents: 30 };
const B = { _id: "B", name: "Lớp B", maxStudents: 20 };
const an = { _id: "1", name: "An" };
const binh = { _id: "2", name: "Bình" };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("saved: the sheet has the new name, size and description at once", async () => {
  const f = setUp(async () => ({ data: {} }));
  f.d().open(A, true);
  f.d().setEditForm({ name: " Lớp A1 ", maxStudents: "25", description: "mới" });
  await f.d().handleSaveEdit();
  const { name, maxStudents, description, _id } = f.d().selectedClass;
  assert.deepEqual([name, maxStudents, description, _id], ["Lớp A1", 25, "mới", "A"]);
});

test("saved after the sheet moved to another class: that class is untouched", async () => {
  const wait = later();
  const f = setUp(() => wait.promise);
  f.d().open(A, true);
  const saving = f.d().handleSaveEdit();
  f.d().close();
  f.d().open(B, true);
  wait.done({ data: {} });
  await saving;
  assert.equal(f.d().selectedClass.name, "Lớp B");
  assert.equal(f.d().isEditing, true, "the form of B stays open");
});

test("save: two presses send once; after a refusal it can be sent again", async () => {
  let ok = false;
  const f = setUp(async () => { if (!ok) throw new Error("500"); return { data: {} }; });
  f.d().open(A, true);
  const now = f.d();
  await Promise.all([now.handleSaveEdit(), now.handleSaveEdit()]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.d().isEditing, true);
  ok = true;
  await f.d().handleSaveEdit();
  assert.equal(f.calls.length, 2);
  assert.equal(f.d().isEditing, false);
});

test("added, but the list does not reload: only success is said, and the student is shown", async () => {
  const f = setUp(async (method, url) => {
    if (url === "/users") return { data: [an, binh] };
    if (method === "POST") return { data: {} };
    throw new Error("500");
  });
  f.d().open(A);
  await f.d().openAddStudent();
  await f.d().handleAddStudent("2");
  assert.deepEqual(f.alerts, ["Thành công: Đã thêm học sinh vào lớp"]);
  assert.deepEqual(f.d().students, [binh]);
  assert.equal(f.d().view, "students");
  assert.equal(f.reloads(), 1);
  assert.equal(f.d().selectedClass.studentCount, 1, "the number of students follows");
});

test("add: two presses send once; another one can be added after", async () => {
  const f = setUp(async (method) => ({ data: method === "POST" ? {} : { students: [an] } }));
  f.d().open(A);
  const now = f.d();
  await Promise.all([now.handleAddStudent("1"), now.handleAddStudent("1")]);
  const posts = () => f.calls.filter(([m]) => m === "POST").length;
  assert.equal(posts(), 1);
  assert.equal(f.alerts.length, 1);
  await f.d().handleAddStudent("2");
  assert.equal(posts(), 2);
});

test("students of A come after B was opened: B never shows them", async () => {
  const slow = later();
  const f = setUp((m, url) => (url === "/classes/A" ? slow.promise : Promise.resolve({ data: { students: [binh] } })));
  f.d().open(A);
  const loadingA = f.d().openStudents();
  f.d().close();
  f.d().open(B);
  await f.d().openStudents();
  slow.done({ data: { students: [an] } });
  await loadingA;
  assert.deepEqual(f.d().students, [binh]);
  assert.equal(f.d().loadingStudents, false);
});

test("A fails after B was opened: no message, B keeps loading", async () => {
  const slowA = later();
  const slowB = later();
  const f = setUp((m, url) => (url === "/classes/A" ? slowA.promise : slowB.promise));
  f.d().open(A);
  const loadingA = f.d().openStudents();
  f.d().close();
  f.d().open(B);
  const loadingB = f.d().openStudents();
  slowA.fail(new Error("500"));
  await loadingA;
  assert.deepEqual(f.alerts, []);
  assert.equal(f.d().loadingStudents, true);
  slowB.done({ data: { students: [binh] } });
  await loadingB;
  assert.deepEqual(f.d().students, [binh]);
});

test("the students to add do not load: said so, and can be tried again", async () => {
  let ok = false;
  const f = setUp(async () => { if (!ok) throw new Error("500"); return { data: [an] }; });
  f.d().open(A);
  await f.d().openAddStudent();
  assert.equal(f.d().addError, "Không thể tải danh sách học sinh");
  ok = true;
  await f.d().openAddStudent();
  assert.equal(f.d().addError, null);
  assert.deepEqual(f.d().allStudents, [an]);
  const screen = fs.readFileSync(path.join(ROOT, "components/classes/AddStudent.tsx"), "utf8");
  assert.match(screen, /addError \? \(/);
  assert.match(screen, /onRetry=\{openAddStudent\}/);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
