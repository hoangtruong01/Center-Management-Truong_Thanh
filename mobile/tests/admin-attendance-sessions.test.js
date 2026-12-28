// Admin attendance, "Theo buổi học": week of sessions from /sessions/schedule
// (populated), status from the BE enum (pending | approved | cancelled), and
// the app no longer invents absences (the server adds them itself).
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/attendance/admin-sessions.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
}).outputText;
const mod = { exports: {} };
const palette = { exports: {} };
new Function("module", "exports", ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/theme/colors.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(palette, palette.exports);
new Function("require", "module", "exports", js)((id) => (id === "@/lib/theme/colors" ? palette.exports : require(id)), mod, mod.exports);
const A = mod.exports;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const now = new Date(2026, 11, 24, 10, 0); // Thu 24/12/2026 10:00 local
const at = (h, m = 0) => new Date(2026, 11, 24, h, m).toISOString();

test("approved: ended → Đã học, running → Đang học, later → Sắp học", () => {
  assert.equal(A.sessionStatusOf({ status: "approved", startTime: at(7), endTime: at(9) }, now).label, "Đã học");
  assert.equal(A.sessionStatusOf({ status: "approved", startTime: at(9), endTime: at(11) }, now).label, "Đang học");
  assert.equal(A.sessionStatusOf({ status: "approved", startTime: at(14), endTime: at(16) }, now).label, "Sắp học");
});

test("pending (or missing) → Chờ duyệt, even when past; cancelled → Đã huỷ", () => {
  assert.equal(A.sessionStatusOf({ status: "pending", startTime: at(7), endTime: at(9) }, now).label, "Chờ duyệt");
  assert.equal(A.sessionStatusOf({ startTime: at(7), endTime: at(9) }, now).label, "Chờ duyệt");
  assert.equal(A.sessionStatusOf({ status: "cancelled", startTime: at(7), endTime: at(9) }, now).label, "Đã huỷ");
  // old app value is not a BE status → not shown as done
  assert.equal(A.sessionStatusOf({ status: "completed", startTime: at(7), endTime: at(9) }, now).label, "Chờ duyệt");
});

test("class and teacher names from the populated schedule session", () => {
  const s = {
    classId: { _id: "c1", name: "Toán 9A", teacherId: { _id: "t1", name: "Cô Lan" } },
    teacherId: { _id: "t2", name: "Thầy Nam" },
  };
  assert.equal(A.sessionClassId(s), "c1");
  assert.equal(A.sessionClassName(s), "Toán 9A");
  assert.equal(A.sessionTeacherName(s), "Thầy Nam");
  assert.equal(A.sessionTeacherName({ classId: s.classId }), "Cô Lan"); // class teacher fallback
  assert.equal(A.sessionTeacherName({ teacherId: { _id: "x", fullName: "Full" } }), "Full");
  // unpopulated ids (old GET /sessions)
  assert.equal(A.sessionClassId({ classId: "c9" }), "c9");
  assert.equal(A.sessionClassName({ classId: "c9" }), "Không có lớp");
  assert.equal(A.sessionTeacherName({ teacherId: "t9" }), null);
});

test("week is Monday → Sunday of the selected day, local time", () => {
  const w = A.weekRange("2026-12-24"); // Thursday
  assert.equal(A.toDateKey(w.start), "2026-12-21");
  assert.equal(A.toDateKey(w.end), "2026-12-27");
  assert.equal(w.start.getHours(), 0);
  assert.equal(w.end.getHours(), 23);
  assert.equal(A.weekLabel(w), "21/12 – 27/12/2026");
  assert.equal(A.toDateKey(A.weekRange("2026-12-27").start), "2026-12-21"); // Sunday
  assert.equal(A.toDateKey(A.weekRange("2026-12-21").start), "2026-12-21"); // Monday
});

test("shift by a week crosses months/years", () => {
  assert.equal(A.shiftDateKey("2026-12-28", 7), "2027-01-04");
  assert.equal(A.shiftDateKey("2026-03-02", -7), "2026-02-23");
});

test("schedule params are ISO strings covering the range", () => {
  const p = A.scheduleParams(A.dayRange("2026-12-24"));
  assert.equal(new Date(p.startDate).getTime(), new Date(2026, 11, 24).getTime());
  assert.equal(new Date(p.endDate).getTime(), new Date(2026, 11, 24, 23, 59, 59, 999).getTime());
});

test("screen: schedule by week, no GET /sessions, no app-made absences", () => {
  const src = read("app/(tabs)/admin/attendance.tsx");
  assert.ok(src.includes('api.get("/sessions/schedule"'));
  assert.ok(!/useSessionsStore/.test(src), "still uses the shared sessions store");
  assert.ok(!/auto-absent-/.test(src) && !/Tự động ghi vắng/.test(src));
  assert.ok(!/status === "completed"/.test(src));
  assert.ok(src.includes("sessionStatusOf(session)"));
  assert.ok(/c\.teacher\?\.fullName \?\? c\.teacher\?\.name/.test(src));
});

console.log(`${passed} passed`);
