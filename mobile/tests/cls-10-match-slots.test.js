// CLS-10.MOB part 2: the timetable shows the time and room of the real session
// (18:00 moved to 18:30 shows 18:30, one row), for staff, students and parents.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};
const C = load("lib/schedule/cancelled-slots.ts");
const M = load("lib/schedule/match-slots.ts", { "./cancelled-slots": C });
const S = load("lib/schedule/student-slot-status.ts", { "./cancelled-slots": C });
const W = load("lib/schedule/week-marks.ts", { "./cancelled-slots": C, "./match-slots": M });
const O = load("lib/schedule/skip-occurrence.ts", { "./cancelled-slots": C });

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const mon = new Date(2026, 11, 28);
const cls = { _id: "c1", schedule: [{ dayOfWeek: 1, startTime: "18:00", endTime: "19:30", room: "P1" }] };
let n = 0;
const lesson = (from, to, extra = {}) => {
  const iso = (t) => new Date(2026, 11, 28, ...t.split(":").map(Number)).toISOString();
  return { _id: `s${++n}`, type: "regular", status: "approved", classId: { _id: "c1" }, startTime: iso(from), endTime: iso(to), ...extra };
};
const plan = (sessions, opts, classes = [cls]) => {
  const day = M.matchDay(mon, classes, sessions, opts);
  return { rows: day.slots.map(M.slotFields), extras: day.extras.map((s) => s._id), slots: day.slots };
};

test("moved from 18:00 to 18:30: real time and room, one row", () => {
  const s = lesson("18:30", "20:00", { room: "P2" });
  for (const x of [s, { ...s, type: undefined }]) {
    const { rows, extras } = plan([x]);
    assert.deepEqual(rows, [{ startTime: "18:30", endTime: "20:00", room: "P2", sessionId: s._id }]);
    assert.deepEqual(extras, []);
  }
});
test("no session, or a session without a room: the class timetable", () => {
  assert.deepEqual(plan([]).rows, [{ startTime: "18:00", endTime: "19:30", room: "P1", sessionId: undefined }]);
  assert.equal(plan([lesson("18:00", "19:30")]).rows[0].room, "P1");
});
test("exact start wins over an overlap, in any order", () => {
  const a = lesson("18:00", "19:00"), b = lesson("19:00", "20:00");
  for (const list of [[a, b], [b, a]]) {
    const p = plan(list);
    assert.equal(p.rows[0].sessionId, a._id);
    assert.deepEqual(p.extras, [b._id], "the other lesson is not lost");
  }
});
test("cancelled makeup or exam at the slot's hour: the slot is not off", () => {
  for (const type of ["makeup", "exam"]) {
    const p = plan([lesson("18:00", "19:30", { type, status: "cancelled" })]);
    assert.equal(p.rows[0].isCancelledSlot, undefined);
    assert.equal(p.rows[0].startTime, "18:00");
    assert.equal(p.extras.length, 1);
  }
});
test("cancelled and active session in one slot: the active one, same or moved time", () => {
  const off = lesson("18:00", "19:30", { status: "cancelled", cancelReason: "GV ốm" });
  for (const on of [lesson("18:00", "19:30"), lesson("18:30", "20:00")])
    for (const list of [[off, on], [on, off]]) {
      const p = plan(list);
      assert.equal(p.rows[0].sessionId, on._id);
      assert.equal(p.rows[0].isCancelledSlot, undefined);
      assert.deepEqual(p.extras, []);
    }
});
test("cancelled after being moved to 18:30: off, can be restored", () => {
  const s = lesson("18:30", "20:00", { status: "cancelled", cancelReason: "GV ốm" });
  const [row] = plan([s]).rows;
  assert.equal(row.isCancelledSlot, true);
  assert.equal(row.cancelReason, "GV ốm");
  assert.equal(O.canRestoreSlot(true, row, mon, new Date(2026, 11, 28, 9)), true);
});
test("moved to another day or hour: old slot off without restore, new row", () => {
  const off = lesson("18:00", "19:30", { status: "cancelled", movedToSessionId: "x" });
  const moved = lesson("20:00", "21:30");
  const p = plan([off, moved]);
  assert.equal(p.rows[0].isCancelledSlot, true);
  assert.equal(p.rows[0].cancelledSessionId, undefined);
  assert.deepEqual(p.extras, [moved._id]);
});
test("waiting for approval: staff see the old slot and the asked time, families the fixed time", () => {
  const s = lesson("18:30", "20:00", { status: "pending", room: "P9" });
  const staff = plan([s]);
  assert.deepEqual(staff.rows, [{ startTime: "18:00", endTime: "19:30", room: "P1", sessionId: undefined }]);
  assert.deepEqual(staff.extras, [s._id]);
  const same = plan([lesson("18:00", "19:30", { status: "pending" })]);
  assert.equal(same.rows[0].sessionStatus, "pending", "exact time: one row");
  assert.deepEqual(same.extras, []);
  const offToo = plan([lesson("18:00", "19:30", { status: "cancelled" }), s]);
  assert.equal(offToo.rows[0].isCancelledSlot, true, "not approved: the slot is still off");
  assert.deepEqual(offToo.extras, [s._id]);
  const family = plan([s], { hidePending: true });
  assert.deepEqual(family.rows, [{ startTime: "18:00", endTime: "19:30", room: "P1", sessionId: undefined }]);
  assert.deepEqual(plan([lesson("20:00", "21:00", { status: "pending" })], { hidePending: true }).extras, []);
});
test("two slots a day: each takes its own lesson; the off slot does not take its neighbour's", () => {
  const two = { _id: "c1", schedule: [{ dayOfWeek: 1, startTime: "17:00", endTime: "18:00" }, { dayOfWeek: 1, startTime: "18:00", endTime: "19:00" }] };
  const off = lesson("17:00", "18:00", { status: "cancelled" });
  const moved = lesson("17:45", "18:45");
  const { rows } = plan([off, moved], {}, [two]);
  assert.equal(rows[0].isCancelledSlot, true);
  assert.equal(rows[1].startTime, "17:45");
});
// Two lessons back to back: 17:00–18:30 and 18:30–20:00
const pairOf = { _id: "c1", schedule: [{ dayOfWeek: 1, startTime: "17:00", endTime: "18:30" }, { dayOfWeek: 1, startTime: "18:30", endTime: "20:00" }] };
const at = (t) => new Date(2026, 11, 28, ...t.split(":").map(Number)).toISOString();
const ids = (list, opts) => {
  const p = plan(list, opts, [pairOf]);
  return [...p.rows.map((r) => `${r.startTime}${r.isCancelledSlot ? " off" : ""}`), ...p.extras];
};
test("back to back: the second lesson moved earlier stays in its slot, without or with the first one", () => {
  // 17:30–19:00 shares 60 minutes with the first slot, 30 with its own
  const second = lesson("17:30", "19:00", { fixedStart: at("18:30") });
  assert.deepEqual(ids([second]), ["17:00", "17:30"], "first lesson not created yet");
  const first = lesson("17:00", "18:30");
  for (const list of [[first, second], [second, first]]) assert.deepEqual(ids(list), ["17:00", "17:30"]);
  const firstMoved = lesson("17:15", "18:45", { fixedStart: at("17:00") });
  assert.deepEqual(ids([second, firstMoved]), ["17:15", "17:30"]);
});
test("back to back: the first is off, the second moved: each in its own slot", () => {
  const off = lesson("17:00", "18:30", { status: "cancelled", cancelReason: "GV ốm" });
  const second = lesson("17:30", "19:00", { fixedStart: at("18:30") });
  for (const list of [[off, second], [second, off]]) assert.deepEqual(ids(list), ["17:00 off", "17:30"]);
  // Off after it was moved inside its slot: only its own slot is off
  const movedOff = lesson("17:30", "19:00", { fixedStart: at("18:30"), status: "cancelled", cancelReason: "GV ốm" });
  assert.deepEqual(ids([movedOff]), ["17:00", "17:30 off"]);
});
test("a lesson of one slot never fills another: its slot taken → its own row", () => {
  const second = lesson("17:30", "19:00", { fixedStart: at("18:30") });
  const taken = lesson("18:30", "20:00");
  assert.deepEqual(ids([second, taken]), ["17:00", "18:30", second._id]);
  // The slot it came from is no longer in the timetable: like an older lesson
  const p = plan([lesson("18:15", "19:45", { fixedStart: at("16:00") })]);
  assert.equal(p.rows[0].startTime, "18:15");
});
test("older lesson without fixedStart: the slot it shares most time with, off slot last", () => {
  for (const extra of [{}, { fixedStart: null }]) {
    assert.deepEqual(ids([lesson("18:15", "19:45", extra)]), ["17:00", "18:15"]);
    assert.deepEqual(ids([lesson("17:15", "18:45", extra)]), ["17:15", "18:30"]);
    const off = lesson("17:00", "18:30", { status: "cancelled" });
    assert.deepEqual(ids([off, lesson("17:15", "18:45", extra)]), ["17:00 off", "17:15"]);
  }
});
test("other class, other day, same session twice, bad dates", () => {
  const s = lesson("18:30", "20:00");
  assert.equal(plan([{ ...s, classId: "c2" }]).rows[0].startTime, "18:00");
  assert.deepEqual(plan([{ ...s, classId: "c2" }]).extras, [], "class not in the list");
  assert.deepEqual(plan([s, { ...s }]).extras, []);
  assert.equal(plan([{ ...s, startTime: "x" }, null]).rows[0].startTime, "18:00");
  const tue = M.matchDay(new Date(2026, 11, 29), [cls], [s]);
  assert.deepEqual(tue, { slots: [], extras: [] });
});
test("attendance follows the paired session, not another one of that day", () => {
  const s = lesson("18:30", "20:00"), other = lesson("08:00", "09:00", { type: "makeup" });
  const records = [
    { status: "late", sessionId: { _id: s._id, classId: "c1", startTime: s.startTime } },
    { status: "absent", sessionId: { _id: other._id, classId: "c1", startTime: other.startTime } },
  ];
  const { slots, rows } = plan([s, other]);
  const row = { classId: "c1", date: mon, ...rows[0], session: slots[0].session };
  assert.equal(S.studentSlotStatus(row, S.attendanceIndex(records), mon), "late");
  const now = new Date(2026, 11, 28, 19, 45);
  assert.equal(S.studentSlotStatus(row, S.attendanceIndex([]), now), "in_progress", "19:45 is within 18:30–20:00");
  // A makeup at the slot's hour does not lend its record to the cancelled lesson
  const off = lesson("18:00", "19:30", { status: "cancelled" }), mk = lesson("18:00", "19:30", { type: "makeup" });
  const idx = S.attendanceIndex([{ status: "present", sessionId: { ...mk, status: undefined } }]);
  assert.equal(S.studentSlotStatus({ classId: "c1", date: mon, startTime: "18:00", endTime: "19:30", session: off }, idx, mon), "cancelled");
  // Teacher sheet
  const raw = [{ sessionId: s._id }, { sessionId: { _id: other._id } }];
  const both = [{ sessionId: s._id }, { sessionId: other._id, sessionStatus: "approved" }];
  assert.deepEqual(M.recordsOfRow(raw, both[0], both), [raw[0]]);
  // Slot whose lesson waits for a new time: not the morning makeup's records
  const waiting = [{}, { sessionId: s._id, sessionStatus: "pending" }, both[1]];
  assert.deepEqual(M.recordsOfRow(raw, waiting[0], waiting), [raw[0]]);
});
test("week dots: empty type is a regular lesson", () => {
  assert.equal(W.isExtraSession(lesson("18:30", "20:00", { type: undefined }), [cls]), false);
  assert.equal(W.isExtraSession(lesson("20:00", "21:00", { type: undefined }), [cls]), true);
  assert.equal(W.extraKind(undefined), "Đổi giờ");
  assert.equal(W.extraKind("makeup"), "Học bù");
});
test("screen: attendance is sent with the time on the row, sheet filtered by session", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/schedule.tsx"), "utf8");
  assert.ok(src.includes("startTime: selectedScheduleItem.startTime,"));
  assert.ok(src.includes("item, dateForAttendance, teacherTimetable)"));
  assert.ok(fs.readFileSync(path.join(ROOT, "lib/attendance/sheet-rows.ts"), "utf8").includes("recordsOfRow(data || [], row, dayRows)"));
  assert.ok(src.includes("hidePending: true,"));
});

console.log(`${passed} passed`);
