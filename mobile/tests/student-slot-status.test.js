// Student / parent timetable slot status: BE record > "Nghỉ" > "Đang học"
// (approved session, while it runs) > nothing. Never an app-made "Vắng".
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
const slots = run(transpile("lib/schedule/cancelled-slots.ts"), require);
const S = run(transpile("lib/schedule/student-slot-status.ts"), (n) => {
  if (n === "./cancelled-slots") return slots;
  throw new Error("unexpected " + n);
});
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const D = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d, h, m = 0) => D(d, h, m).toISOString();
const rec = (classId, d, h, status, extra = {}) => ({
  status, sessionId: { classId: { _id: classId, name: "L" }, startTime: iso(d, h), ...extra },
});
const ctxOf = ({ records = [], cancelled = [], sessions = [], now }) => ({
  attendance: S.attendanceIndex(records),
  sessions: [...cancelled, ...sessions],
  now,
});
const slot = (classId, d, start, end) => ({ classId, date: D(d), startTime: start, endTime: end });
// The screen gives the session paired with the slot (match-slots.ts)
const statusOf = (row, ctx) => S.studentSlotStatus(
  { ...row, session: ctx.sessions.find((x) => (x.classId._id ?? x.classId) === row.classId && x.startTime === iso(row.date.getDate(), ...row.startTime.split(":").map(Number))) },
  ctx.attendance, ctx.now);

test("BE record wins, even over a cancelled session at the same slot", () => {
  const ctx = ctxOf({
    records: [rec("c1", 21, 18, "present", { _id: "s1" })],
    cancelled: [{ _id: "s1", classId: "c1", startTime: iso(21, 18), status: "cancelled" }],
    now: D(24, 12),
  });
  assert.equal(statusOf(slot("c1", 21, "18:00", "19:30"), ctx), "present");
});

test("BE automatic absence (virtual) is shown as recorded", () => {
  const ctx = ctxOf({ records: [{ ...rec("c1", 22, 18, "absent"), virtual: true }], now: D(24, 12) });
  assert.equal(statusOf(slot("c1", 22, "18:00", "19:30"), ctx), "absent");
});

test("cancelled session without record → Nghỉ", () => {
  const ctx = ctxOf({ cancelled: [{ classId: "c1", startTime: iso(23, 18), status: "cancelled" }], now: D(24, 12) });
  assert.equal(statusOf(slot("c1", 23, "18:00", "19:30"), ctx), "cancelled");
});

test("past slot with no record → no status, never Vắng (pending / no real session)", () => {
  const ctx = ctxOf({ sessions: [{ classId: "c1", startTime: iso(22, 18), status: "pending" }], now: D(24, 12) });
  assert.equal(statusOf(slot("c1", 22, "18:00", "19:30"), ctx), "no_status");
  assert.equal(statusOf(slot("c2", 22, "08:00", "09:00"), ctx), "no_status");
});

test("day before the student joined: approved past session, no record → no status", () => {
  // BE only returns absences from enrolment on, so there is no record here
  const ctx = ctxOf({ sessions: [{ classId: "c1", startTime: iso(15, 18), status: "approved" }], now: D(24, 12) });
  assert.equal(statusOf(slot("c1", 15, "18:00", "19:30"), ctx), "no_status");
});

test("Đang học only with an approved session at that slot, while it runs", () => {
  const sessions = [{ classId: { _id: "c1" }, startTime: iso(24, 18), status: "approved" }];
  const during = ctxOf({ sessions, now: D(24, 18, 30) });
  assert.equal(statusOf(slot("c1", 24, "18:00", "19:30"), during), "in_progress");
  const pending = ctxOf({ sessions: [{ ...sessions[0], status: "pending" }], now: D(24, 18, 30) });
  assert.equal(statusOf(slot("c1", 24, "18:00", "19:30"), pending), undefined);
  const none = ctxOf({ now: D(24, 18, 30) });
  assert.equal(statusOf(slot("c1", 24, "18:00", "19:30"), none), undefined);
});

test("upcoming slot → undefined (view shows 'Sắp tới')", () => {
  const ctx = ctxOf({ now: D(24, 12) });
  assert.equal(statusOf(slot("c1", 25, "18:00", "19:30"), ctx), undefined);
  assert.equal(statusOf(slot("c1", 24, "18:00", "19:30"), ctx), undefined);
});

test("two slots of one class on the same day keep their own status", () => {
  const ctx = ctxOf({
    records: [rec("c1", 21, 8, "present"), rec("c1", 21, 14, "late")],
    now: D(24, 12),
  });
  assert.equal(statusOf(slot("c1", 21, "08:00", "09:30"), ctx), "present");
  assert.equal(statusOf(slot("c1", 21, "14:00", "15:30"), ctx), "late");
  assert.equal(statusOf(slot("c1", 21, "17:00", "18:00"), ctx), "no_status");
});

test("records of cancelled sessions and unknown statuses are ignored", () => {
  const idx = S.attendanceIndex([
    rec("c1", 21, 8, "present", { status: "cancelled" }),
    rec("c1", 21, 9, "weird"),
    { status: "present", sessionId: "raw-id" },
    null,
  ]);
  assert.equal(idx.bySlot.size, 0);
  assert.deepEqual([...idx.bySession], [["raw-id", "present"]], "a raw id still names its session");
});

test("screen and view: helper used, no app-made absent, empty label hidden", () => {
  const src = read("app/(tabs)/schedule.tsx");
  assert.ok(src.includes("studentSlotStatus("));
  assert.ok(!/attendanceStatus = "absent"/.test(src));
  const view = read("components/schedule/StudentScheduleView.tsx");
  assert.ok(view.includes('case "no_status":'));
  assert.ok(view.includes("{!!attendanceConfig.label && ("));
});

console.log(`${passed} passed`);
