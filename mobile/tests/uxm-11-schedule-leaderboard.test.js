// UXM-11: dots for makeup/exam days, ended lessons, month count, students without tests.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const run = (rel, req) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(req, mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const slots = run("lib/schedule/cancelled-slots.ts", require);
const match = run("lib/schedule/match-slots.ts", () => slots);
const W = run("lib/schedule/week-marks.ts", (n) => (n === "./match-slots" ? match : slots));
const L = run("lib/stores/leaderboard-store.ts", (n) =>
  n === "zustand" ? { create: () => (f) => f } : n === "@/lib/errors" ? { friendlyError: () => "" } : { api: {} },
);

const test = (name, fn) => {
  try { fn(); console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const D = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const s = (type, d, status) => ({ type, status, startTime: D(d, 9).toISOString() });

test("approved makeup and exam days get a dot", () => {
  assert.equal(W.hasExtraSessionOn([s("makeup", 27, "approved")], D(27)), true);
  assert.equal(W.hasExtraSessionOn([s("exam", 27, "approved")], D(27)), true);
});
test("pending, cancelled, regular or other-day sessions add no dot", () => {
  for (const x of [s("makeup", 27, "pending"), s("makeup", 27, "cancelled"), s("regular", 27, "approved"), s("makeup", 26, "approved")])
    assert.equal(W.hasExtraSessionOn([x], D(27)), false);
  assert.equal(W.hasExtraSessionOn(undefined, D(27)), false);

  // Regular lesson moved outside the timetable (class meets on Mondays 18:00–19:30)
  const cls = [{ _id: "c1", schedule: [{ dayOfWeek: 1, startTime: "18:00", endTime: "19:30" }] }];
  const lesson = (day, h, m = 0, extra = {}) => ({
    type: "regular", status: "approved", classId: { _id: "c1" },
    startTime: new Date(2026, 11, day, h, m).toISOString(),
    endTime: new Date(2026, 11, day, h, m + 90).toISOString(), ...extra,
  });
  assert.equal(W.isExtraSession(lesson(28, 18), cls), false, "in its weekly slot");
  assert.equal(W.isExtraSession(lesson(28, 18, 30), cls), false, "still overlaps the slot");
  assert.equal(W.isExtraSession(lesson(28, 20), cls), true, "same day, other time");
  assert.equal(W.isExtraSession(lesson(29, 18), cls), true, "other day");
  assert.equal(W.isExtraSession(lesson(29, 18, 0, { status: "cancelled" }), cls), false);
  assert.equal(W.isExtraSession(lesson(29, 18), []), false, "class unknown");
  assert.equal(W.hasExtraSessionOn([lesson(29, 18)], D(29), cls), true);
  assert.equal(W.hasExtraSessionOn([lesson(29, 18, 0, { status: "pending" })], D(29), cls), false);
  assert.equal(W.subjectLine({ subject: "Toán", isIrregular: true, sessionType: "regular" }), "Toán · Đổi giờ");
});
test("a lesson is over only after its end time", () => {
  assert.equal(W.isSlotOver(D(21), "19:30", D(26, 8)), true);
  assert.equal(W.isSlotOver(D(26), "19:30", D(26, 19, 29)), false);
  assert.equal(W.isSlotOver(D(26), "19:30", D(26, 19, 30)), true);
  assert.equal(W.isSlotOver(D(28), "19:30", D(26, 20)), false);
  assert.equal(W.isSlotOver(D(1), "", D(26)), false);
});
test("subject line names makeup and exam sessions only", () => {
  assert.equal(W.subjectLine({ subject: "Toán" }), "Toán");
  assert.equal(W.subjectLine({ subject: "Toán", isIrregular: true, sessionType: "makeup" }), "Toán · Học bù");
  assert.equal(W.subjectLine({ subject: "", isIrregular: true, sessionType: "exam" }), "Kiểm tra");
});
test("month range covers the first and the last day", () => {
  const r = W.monthRange(D(26));
  assert.equal(+new Date(r.startDate), +D(1));
  assert.ok(new Date(r.endDate) > D(31, 23, 59) && new Date(r.endDate) < new Date(2027, 0, 1));
});
test("teacher home counts the whole month, not /sessions/my-sessions", () => {
  assert.ok(!/fetchMySessions|my-sessions/.test(read("components/home/TeacherHome.tsx")));
});
test("students without tests leave the score board; attendance is untouched", () => {
  const full = L.withoutUnscored({
    score: [{ rank: 1, averageScore: 8, totalGrades: 2 }, { rank: 2, averageScore: 0, totalGrades: 1 }, { rank: 3, averageScore: 0, totalGrades: 0 }],
    attendance: [{ rank: 1 }],
  });
  assert.deepEqual(full.score.map((r) => r.rank), [1, 2]);
  assert.equal(full.attendance.length, 1);
  assert.equal(full.ownUnscored, false);
});
test("public rows: own row without score is hidden and flagged", () => {
  const b = L.withoutUnscored({ score: [{ rank: 1, averageScore: 8 }, { rank: 2, averageScore: 0, isMe: true }] });
  assert.equal(b.score.length, 1);
  assert.equal(b.ownUnscored, true);
});
test("LRN-10 server: rows are kept as sent, rank total is per board", () => {
  const b = L.withoutUnscored({ score: [{ rank: 1, averageScore: 0, isMe: true }], summary: { scoreStudents: 1 } });
  assert.equal(b.score.length, 1);
  assert.ok(!b.ownUnscored);
  assert.equal(L.rankTotal({ totalStudents: 9, scoreStudents: 4, attendanceStudents: 7 }, "attendance"), 7);
  assert.equal(L.rankTotal({ totalStudents: 9 }, "score"), 9);
  assert.equal(L.rankTotal(null, "score"), undefined);
});
test("teacher-grading: no hook after the role check", () => {
  const src = read("app/grades/teacher-grading.tsx");
  const screen = src.slice(src.indexOf("export default function TeacherGradingScreen"));
  const after = screen.slice(screen.indexOf("if (!isTeacher) {\n") >= 0 ? screen.indexOf("if (!isTeacher) {\n") : screen.indexOf("if (!isTeacher) {\r\n"));
  assert.ok(after.length < screen.length);
  assert.ok(!/\buse(State|Effect|Callback|Memo|Ref)\(/.test(after));
});
