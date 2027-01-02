// ATT-05.MOB: lessons a teacher gives in someone else's class are on the
// timetable ("Dạy thay") and can be opened for attendance.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};
const C = load("lib/schedule/cancelled-slots.ts");
const M = load("lib/schedule/match-slots.ts", { "./cancelled-slots": C });
const S = load("lib/schedule/substitute.ts", {
  "./match-slots": M,
  "@/lib/constants/subjects": load("lib/constants/subjects.ts"),
});

const calls = [];
let answer = async () => ({ data: {} });
const api = { get: (url, opts) => (calls.push({ url, params: opts?.params }), answer(url)) };
const LA = load("lib/leave/attendance.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/format/date": load("lib/format/date.ts"),
  "@/lib/schedule/cancelled-slots": load("lib/schedule/cancelled-slots.ts"),
  "./text": { REASON_TEXT: { sick: "Ốm" } },
});
const R = load("lib/attendance/sheet-rows.ts", {
  "@/lib/api": { __esModule: true, default: api, isNetworkError: (e) => !!e && !e.response },
  "@/lib/leave/attendance": LA,
  "@/lib/attendance/auto": load("lib/attendance/auto.ts"),
  "@/lib/date": load("lib/date.ts"),
  "@/lib/errors": load("lib/errors.ts"),
  "@/lib/schedule/match-slots": M,
  "./marking-time": { readMarking: () => null },
});

const sheetRows = async (id) => (await R.sessionSheet(id)).rows;

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const ME = "t-me", mon = new Date(2026, 11, 28);
const cls = (extra = {}) => ({
  _id: "c1", name: "Toán 9A", subject: "Toán", teacherId: { _id: "t-main", name: "Cô Lan" },
  schedule: [
    { dayOfWeek: 1, startTime: "18:00", endTime: "19:30", room: "P1" },
    { dayOfWeek: 1, startTime: "19:30", endTime: "21:00", room: "P1" },
  ],
  ...extra,
});
let n = 0;
const lesson = (from, to, extra = {}) => {
  const iso = (t) => new Date(2026, 11, 28, ...t.split(":").map(Number)).toISOString();
  return { _id: `s${++n}`, type: "regular", status: "approved", classId: cls(), teacherId: { _id: ME }, startTime: iso(from), endTime: iso(to), ...extra };
};
const rows = (...sessions) => S.substituteRows(mon, sessions, ME);

test("only lessons assigned to me in a class of someone else", () => {
  assert.equal(S.isSubstitute(lesson("18:00", "19:30"), ME), true);
  assert.equal(S.isSubstitute(lesson("18:00", "19:30", { classId: cls({ teacherId: null }) }), ME), true, "class without a teacher");
  assert.equal(S.isSubstitute(lesson("18:00", "19:30", { classId: cls({ teacherId: { _id: ME } }) }), ME), false, "my class");
  assert.equal(S.isSubstitute(lesson("18:00", "19:30", { teacherId: { _id: "t-other" } }), ME), false, "another teacher's lesson");
  assert.equal(S.isSubstitute(lesson("18:00", "19:30", { classId: null }), ME), false, "no class");
  assert.equal(S.isSubstitute(lesson("18:00", "19:30"), undefined), false);
});
test("one row with the class name, subject, real time and room; the class teacher's slot is not shown", () => {
  const s = lesson("19:30", "21:00", { room: "P5" });
  assert.deepEqual(rows(s), [{
    classId: "c1", className: "Toán 9A", subject: "Toán", isSubstitute: true,
    startTime: "19:30", endTime: "21:00", room: "P5", sessionId: s._id,
  }]);
  assert.deepEqual(rows(lesson("18:00", "19:30", { teacherId: { _id: "t-main" } })), []);
  assert.deepEqual(S.substituteRows(new Date(2026, 11, 29), [s], ME), [], "another day");
});
test("off: shown with its reason, never open for attendance; makeup keeps its kind", () => {
  const [off] = rows(lesson("18:00", "19:30", { status: "cancelled", cancelReason: "Nghỉ lễ" }));
  assert.equal(off.isCancelledSlot, true);
  assert.equal(off.cancelReason, "Nghỉ lễ");
  const [makeup] = rows(lesson("08:00", "09:00", { type: "makeup" }));
  assert.equal(makeup.isIrregular, true);
  assert.equal(makeup.sessionType, "makeup");
  assert.equal(makeup.isSubstitute, true);
  const view = read("components/schedule/TeacherScheduleView.tsx");
  assert.ok(view.includes('item.isSubstitute ? "Dạy thay"'));
});
test("screen: a lesson is in one list only, and marks its day on the week strip", () => {
  const src = read("app/(tabs)/schedule.tsx");
  assert.ok(src.includes("weekSessions.filter((s) => !isSubstitute(s, user._id))"));
  assert.ok(src.includes("isExtraSession(s, classes) || isSubstitute(s, user?._id)"));
  assert.ok(!/catch \{\s*if \(seq === weekLoad\.current\) setWeekSessions\(\[\]\)/.test(src), "a failed reload keeps the list");
});
test("students of the lesson: name and code, saved status, automatic absence labelled", async () => {
  calls.length = 0;
  answer = async () => ({ data: { sessionId: "s1", students: [
    { _id: "a", name: "An", studentCode: "HS0001", status: null, source: null },
    { _id: "b", name: "Bình", studentCode: null, status: "late", source: "manual" },
    { _id: "c", name: "Chi", studentCode: "HS0003", status: "absent", source: "auto" },
  ] } });
  assert.deepEqual(await sheetRows("s1"), [
    { studentId: "a", name: "An", email: "", code: "HS0001", status: null, auto: false },
    { studentId: "b", name: "Bình", email: "", code: undefined, status: "late", auto: false },
    { studentId: "c", name: "Chi", email: "", code: "HS0003", status: "absent", auto: true },
  ]);
  assert.deepEqual(calls.map((c) => c.url), ["/attendance/session/s1/students"]);
});
test("substitute teacher: a student with an approved leave request starts as excused, no reason and no request to open", async () => {
  answer = async () => ({ data: { students: [
    { _id: "a", name: "An", status: null, leave: { requestId: null, status: "approved", reason: null } },
    { _id: "b", name: "Bình", status: "present", source: "manual", leave: { requestId: null, status: "approved", reason: null } },
    { _id: "c", name: "Chi", status: null, leave: null },
  ] } });
  const list = await sheetRows("s1");
  assert.deepEqual(list.map((r) => r.status), ["excused", "present", null]);
  assert.equal(LA.leaveLabel(list[0].leave), "Có phép");
  assert.equal(list[0].leave.requestId, null);
});
test("list loaded ahead is used without network; a refusal is not hidden; logout clears it", async () => {
  answer = async () => ({ data: { students: [{ _id: "a", name: "An", status: null }] } });
  await R.keepSheets(["s7"]);
  answer = async () => { throw {}; };
  assert.equal((await sheetRows("s7"))[0].name, "An");
  const refused = { response: { status: 404 } };
  answer = async () => { throw refused; };
  await assert.rejects(sheetRows("s7"), (e) => e === refused);
  assert.match(R.sheetErrorMessage(refused), /không còn được gán cho bạn/);
  answer = async () => { throw {}; };
  await assert.rejects(sheetRows("s8"));
  R.clearKeptSheets();
  await assert.rejects(sheetRows("s7"));
  await R.keepSheets(["s9"]); // never throws
  assert.ok(read("lib/stores/session-reset.ts").includes("clearKeptSheets();"));
});
test("only today's lessons are loaded ahead, not the ones that are off", () => {
  const a = lesson("18:00", "19:30"), off = lesson("19:30", "21:00", { status: "cancelled" });
  const own = lesson("08:00", "09:00", { classId: cls({ teacherId: { _id: ME } }) });
  assert.deepEqual(S.substituteSessionIds(mon, [a, off, own], ME), [a._id]);
  assert.deepEqual(S.substituteSessionIds(new Date(2026, 11, 29), [a], ME), []);
});
test("my own class: students of the class with this lesson's records; no network → blank list", async () => {
  calls.length = 0;
  const students = [{ _id: "a", name: "An", email: "a@x.vn" }, { _id: "b", fullName: "Bình", email: "b@x.vn" }];
  answer = async () => ({ data: [
    { studentId: { _id: "a" }, status: "late", sessionId: "s1" },
    { studentId: "b", status: "absent", source: "auto", sessionId: "s1" },
    { studentId: "a", status: "present", sessionId: "other" },
  ] });
  const row = { classId: "c1", sessionId: "s1" };
  assert.deepEqual(await R.classSheetRows(students, row, mon, [row]), [
    { studentId: "a", name: "An", email: "a@x.vn", status: "late", auto: false },
    { studentId: "b", name: "Bình", email: "b@x.vn", status: "absent", auto: true },
  ]);
  assert.equal(calls[0].url, "/attendance/by-class-date");
  assert.equal(calls[0].params.classId, "c1");
  answer = async () => { throw {}; };
  assert.deepEqual((await R.classSheetRows(students, row, mon, [row])).map((r) => r.status), [null, null]);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
