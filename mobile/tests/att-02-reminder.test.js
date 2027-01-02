// ATT-06: when a lesson can be marked, when the server marks absent, and
// which lesson a reminder opens.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? (id.startsWith("@/") ? load(`${id.slice(2)}.ts`, stubs) : require(id)), mod, mod.exports);
  return mod.exports;
};
const M = load("lib/attendance/marking-time.ts");
const L = load("lib/attendance/use-lesson-link.ts", { react: {}, "expo-router": {} });
const day = new Date(2026, 11, 25);
const vn = (hhmm, date = "2026-12-25") => new Date(`${date}T${hhmm}:00+07:00`);
const evening = { startTime: "18:00", endTime: "20:00" };
const states = (marking, times) => times.map((t) => M.stateOf(marking, vn(t)));

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok  ", name);
  } catch (e) {
    console.log("FAIL", name, "\n   ", e.message);
    process.exitCode = 1;
  }
};

test("18:00 to 20:00: first hour, closed, then from 19:45 to 20:30; closed exactly at closing time", () => {
  const m = M.lessonMarking(day, evening);
  assert.deepEqual(states(m, ["17:59", "18:00", "18:59", "19:00", "19:44", "19:45", "20:29", "20:30"]),
    ["not_open", "open", "open", "paused", "paused", "open", "open", "locked"]);
  assert.equal(M.stateOf(m, vn("18:30", "2026-12-26")), "locked");
  assert.deepEqual(["17:00", "18:10", "19:10", "19:50", "20:30"].map((t) => M.markingText(m, vn(t))),
    ["Điểm danh mở lúc 18:00", "Đóng lúc 19:00", "Mở lại lúc 19:45 để sửa", "Đóng lúc 20:30", "Đã khoá lúc 20:30"]);
  assert.equal(M.markingText(m, vn("08:00", "2026-12-27")), "Đã khoá lúc 20:30 ngày 25/12/2026");
});

test("short lesson: one window without a break; three hours: two", () => {
  for (const endTime of ["18:10", "18:45", "19:15"]) {
    const m = M.lessonMarking(day, { startTime: "18:00", endTime });
    assert.equal(m.windows.length, 1, endTime);
    assert.equal(M.stateOf(m, vn("18:00")), "open");
  }
  assert.equal(M.lessonMarking(day, { startTime: "18:00", endTime: "19:16" }).windows.length, 2);
  const long = M.lessonMarking(day, { startTime: "18:00", endTime: "21:00" });
  assert.deepEqual(states(long, ["18:59", "19:00", "20:44", "20:45", "21:29", "21:30"]), ["open", "paused", "paused", "open", "open", "locked"]);
  assert.equal(M.stateOf(M.lessonMarking(day, { startTime: "", endTime: "" }), vn("18:30")), "not_open");
  const other = { firstWindowMinutes: 30, reopenBeforeEndMinutes: 5, closeAfterEndMinutes: 10 };
  assert.deepEqual(states(M.lessonMarking(day, evening, other), ["18:30", "19:55", "20:10"]), ["paused", "open", "locked"], "the server's minutes");
});

test("the server's word first: longer after maintenance, right with a wrong phone clock", () => {
  const iso = (t) => vn(t).toISOString();
  const data = { marking: { state: "open", windows: [{ opensAt: iso("18:00"), closesAt: iso("19:20") }, { opensAt: iso("19:45"), closesAt: iso("20:30") }] } };
  const m = M.readMarking(data, vn("19:05"));
  assert.deepEqual(states(m, ["19:05", "19:19", "19:20", "19:45", "20:30"]), ["open", "open", "paused", "open", "locked"]);
  assert.equal(M.markingText(m, vn("19:05")), "Đóng lúc 19:20");
  const slow = M.readMarking(data, vn("17:50"));
  assert.deepEqual(states(slow, ["17:50", "17:59", "18:00"]), ["open", "open", "open"]);
  assert.equal(M.readMarking({ students: [] }), null);
  assert.equal(M.readMarking({ locked: false }), null);
  const old = M.readMarking({ locked: true });
  assert.equal(M.stateOf(old, vn("18:30")), "locked");
  assert.equal(M.markingText(old, vn("18:30")), "Đã khoá điểm danh");
});

test("marked absent by the server: only an approved session, after its end, while it is open", () => {
  const session = { ...evening, sessionId: "s" };
  const time = (l, t) => M.autoAbsentTime(day, l, vn(t), M.lessonMarking(day, l));
  assert.equal(time(session, "20:05"), "20:30");
  assert.equal(time({ ...session, sessionStatus: "approved" }, "20:05"), "20:30");
  assert.equal(time(session, "19:50"), null, "still on");
  assert.equal(time(session, "20:30"), null, "already done");
  assert.equal(time(evening, "20:05"), null, "a weekly slot without a session");
  assert.equal(time({ ...session, sessionStatus: "pending" }, "20:05"), null);
});

test("lesson of the reminder: same class and start time, the one that is on first", () => {
  const rows = [
    { classId: "a", startTime: "08:00" },
    { classId: "b", startTime: "18:00" },
    { classId: "a", startTime: "18:00", isCancelledSlot: true },
    { classId: "a", startTime: "18:00", sessionId: "new" },
  ];
  assert.equal(L.findLesson(rows, { classId: "a", date: "", startTime: "18:00" }).sessionId, "new");
  assert.equal(L.findLesson(rows, { classId: "a", date: "", startTime: "8:00" }), rows[0]);
  assert.equal(L.findLesson(rows.slice(0, 3), { classId: "a", date: "", startTime: "18:00" }), rows[2]);
  assert.equal(L.findLesson(rows, { classId: "c", date: "", startTime: "18:00" }), null);
});

console.log(`${passed} passed`);
