// ATT-02: how long a lesson can be marked, when the server marks absent, and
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
const lesson = { startTime: "18:00", endTime: "19:30" };
const rules = { remindMinutes: 10, graceMinutes: 120, editDays: 7 };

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

test("marking: 15 minutes before, to the end of the 7th day after, over New Year too", () => {
  const time = (...now) => M.markingTime(day, lesson, new Date(...now));
  assert.equal(time(2026, 11, 24, 18, 30), "early");
  assert.equal(time(2026, 11, 25, 17, 44), "early");
  assert.equal(time(2026, 11, 25, 17, 45), "live");
  assert.equal(time(2026, 11, 25, 19, 45), "live");
  assert.equal(time(2026, 11, 25, 19, 46), "over");
  assert.equal(time(2027, 0, 1, 23, 59), "over");
  assert.equal(time(2027, 0, 2, 0, 0), "locked");
  assert.equal(M.markingTime(day, lesson, new Date(2026, 11, 27), 1), "locked", "the server's number of days");
  assert.equal(M.markingTime(day, { startTime: "", endTime: "" }, new Date(2026, 11, 26)), "early");
});

test("marked absent by the server: only an approved session, only while it waits", () => {
  const session = { ...lesson, sessionId: "s" };
  const time = (l, h, m, r = rules) => M.autoAbsentTime(day, l, new Date(2026, 11, 25, h, m), r);
  assert.equal(time(session, 19, 40), "21:30");
  assert.equal(time({ ...session, sessionStatus: "approved" }, 19, 40), "21:30");
  assert.equal(time(session, 19, 0), null, "still on");
  assert.equal(time(session, 21, 30), null, "already done");
  assert.equal(time(lesson, 19, 40), null, "a weekly slot without a session");
  assert.equal(time({ ...session, sessionStatus: "pending" }, 19, 40), null);
  assert.equal(time(session, 19, 40, null), null, "a server without rules");
  assert.equal(M.autoAbsentTime(day, { ...session, endTime: "22:30" }, new Date(2026, 11, 25, 23), rules), "00:30");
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
