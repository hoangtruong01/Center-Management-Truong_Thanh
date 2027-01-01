// ATT-02: a lesson too old to change is shown read-only; choices the server
// did not take are never lost silently; "Có phép" only with an approved request.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
let answer = async () => ({ data: {} });
const api = { __esModule: true, default: { get: (url) => answer(url) }, isNetworkError: (e) => !e?.response };
const load = (rel) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => {
    if (id === "@/lib/api") return api;
    if (id.startsWith("@/")) return load(`${id.slice(2)}.ts`);
    return id.startsWith("./") ? load(`${path.dirname(rel)}/${id.slice(2)}.ts`) : require(id);
  }, mod, mod.exports);
  return mod.exports;
};
const K = load("lib/attendance/sheet-lock.ts");
const R = load("lib/attendance/sheet-rows.ts");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const row = (studentId, status, extra = {}) => ({ studentId, name: studentId.toUpperCase(), email: "", status, ...extra });
const approved = { requestId: null, status: "approved", reason: null };
const day = new Date(2026, 11, 25);

test("the lock comes from the server; an older server or no network says nothing", async () => {
  const lockedAt = "2027-01-01T17:00:00.000Z";
  answer = async () => ({ data: { students: [], locked: true, lockedAt } });
  assert.deepEqual(await K.sessionLock("s"), { locked: true, lockedAt: new Date(lockedAt) });
  assert.deepEqual((await R.sessionSheet("s")).lock, { locked: true, lockedAt: new Date(lockedAt) });
  answer = async () => ({ data: { students: [] } });
  assert.equal(await K.sessionLock("s"), null);
  await R.sessionSheet("s");
  answer = async () => { throw {}; };
  assert.equal(await K.sessionLock("s"), null);
  assert.deepEqual(await R.sessionSheet("s"), { rows: [], lock: null }, "list kept on the phone: no lock known");
});

test("last day to change: the day before lockedAt in Vietnam, else counted by the app", () => {
  assert.equal(K.lastEditDay(day, { locked: false, lockedAt: new Date("2027-01-01T17:00:00.000Z") }), "01/01/2027");
  assert.equal(K.lastEditDay(day, null), "01/01/2027");
  assert.equal(K.lastEditDay(day, { locked: false, lockedAt: null }, 10), "04/01/2027");
});

test("locked: what is saved, with the choice that was not saved beside it", () => {
  const saved = [row("a", "present"), row("b", null), row("c", "late"), row("d", "excused", { leave: approved })];
  const out = K.withUnsaved(saved, [row("a", "absent"), row("b", "late"), row("c", "late"), row("d", "absent")]);
  assert.deepEqual(out.map((r) => [r.status, r.unsaved]), [["present", "absent"], [null, "late"], ["late", undefined], ["excused", undefined]]);
});

test("choices on fresh rows: excused only with an approved request or a saved excused", () => {
  const fresh = [row("a", "absent", { auto: true }), row("b", null, { leave: approved }), row("c", "excused"), row("d", null), row("e", "present")];
  const choices = [row("a", "excused"), row("b", "excused"), row("c", "excused"), row("d", "late")];
  const next = K.withChoices(fresh, choices);
  assert.deepEqual(next.map((r) => r.status), [null, "excused", "excused", "late", "present"]);
  assert.match(K.excusedRefusedText(choices, next), /^A không có đơn xin nghỉ đã duyệt/);
  assert.equal(K.excusedRefusedText(choices.slice(1), next), null);
  assert.equal(K.withChoices(fresh, choices, false)[0].status, "excused", "requests not loaded: nothing is dropped");
});

test("read-only list is never shown blank because its records could not be read", async () => {
  answer = async () => { throw {}; };
  const students = [{ _id: "a", name: "A", email: "" }];
  const lesson = { classId: "c", sessionId: "s" };
  await assert.rejects(R.classSheetRows(students, lesson, day, [lesson], true));
  assert.equal((await R.classSheetRows(students, lesson, day, [lesson])).length, 1);
});

test("screens: a locked sheet has no way to save, and the sheet never offers excused", () => {
  const sheet = read("components/schedule/AttendanceModal.tsx").replace(/\r\n/g, "\n");
  assert.ok(sheet.includes("onPress={locked ? onClose : onSave}"));
  assert.ok(sheet.includes("{locked ? <SavedMark"));
  const choices = sheet.slice(sheet.indexOf("const CHOICES"), sheet.indexOf("] as const"));
  assert.ok(!choices.includes("excused"));
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
