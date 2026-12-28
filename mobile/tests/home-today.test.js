// UXM-13: the "Hôm nay" strip, the greeting, due dates and the week of the home
// screen. Runs again with the phone in another time zone.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const loaded = new Map();
const load = (rel) => {
  if (loaded.has(rel)) return loaded.get(rel);
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, `${rel}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  loaded.set(rel, mod.exports);
  const at = (id) => (id.startsWith("@/") ? id.slice(2) : id.startsWith(".") ? path.posix.join(path.posix.dirname(rel), id) : null);
  new Function("require", "module", "exports", js)((id) => (at(id) ? load(at(id)) : require(id)), mod, mod.exports);
  return mod.exports;
};
// No server here
const answers = {};
const asked = [];
loaded.set("lib/api", { default: { get: async (url, { params } = {}) => { asked.push({ url, params }); return { data: answers[url] }; } } });
loaded.set("lib/approvals/requests", { countsText: (c) => `${c.contact} liên hệ` });
const A = load("lib/home/admin");
const V = load("lib/home/vn-clock");
const D = load("lib/home/day-lessons");
const T = load("lib/home/today");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const at = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const L = (name, from, to, extra = {}) => ({ key: name, classId: name, name, subject: "Toán", from: at(from), to: at(to), off: false, unsure: false, ...extra });
const toan = L("Toán 9A", "17:30", "19:00", { room: "203" });
const anh = L("Tiếng Anh 9B", "19:15", "20:45", { room: "105" });

test("frame: full hours around the lessons, five at least, inside 6 to 23", () => {
  assert.deepEqual(T.frameOf([toan, anh]), { from: 16, to: 21 });
  assert.deepEqual(T.frameOf([L("a", "15:30", "17:00"), anh]), { from: 15, to: 21 });
  assert.deepEqual(T.frameOf([L("a", "6:00", "7:00")]), { from: 6, to: 11 });
  assert.deepEqual(T.frameOf([L("a", "21:30", "23:30")]), { from: 18, to: 23 });
  assert.deepEqual(T.frameOf([L("a", "4:00", "5:00")]), { from: 6, to: 11 });
  for (const l of [L("a", "8:00", "9:30"), L("b", "13:15", "14:45"), L("c", "22:00", "24:00")]) {
    const f = T.frameOf([l]);
    assert.ok(f.to - f.from >= 5 && f.from >= 6 && f.to <= 23, JSON.stringify(f));
  }
});

test("block too narrow for its name: without the subject, never empty", () => {
  const name = (n, subject = "Toán", room = 80) => T.blockName({ name: n, subject }, room);
  assert.equal(name("Toán - Lớp Demo 1"), "Lớp Demo 1");
  assert.equal(name("Hóa học – 9A nâng cao", "Hóa học"), "9A nâng cao");
  assert.equal(name("Toán - Lớp Demo 1", "Toán", 140), "Toán - Lớp Demo 1", "all of it when there is room");
  for (const kept of ["Toán nâng cao 9A1", "Toán học kỳ hai - 9A", "Lớp luyện thi Toán - 9A", "Toán -          "]) assert.equal(name(kept), kept.trim());
  assert.equal(T.blockName({ name: "Toán - Lớp Demo 1" }, 80), "Toán - Lớp Demo 1", "subject unknown");
});

test("sun: at the start before the frame, at the end after it, both without an hour", () => {
  const f = { from: 16, to: 21 };
  assert.deepEqual(T.sunIn(f, at("9:00")), { at: 0, text: null });
  assert.deepEqual(T.sunIn(f, at("18:30")), { at: 0.5, text: "18:30" });
  assert.deepEqual(T.sunIn(f, at("22:00")), { at: 1, text: null });
});

test("phases: to the minute; a lesson that is off stays off", () => {
  const phase = (t, l = toan) => T.phaseOf(l, at(t));
  assert.equal(phase("17:29"), "next");
  assert.equal(phase("17:30"), "now");
  assert.equal(phase("18:59"), "now");
  assert.equal(phase("19:00"), "past");
  assert.equal(phase("20:00", { ...toan, off: true }), "off");
});

test("same time: a second row; back to back: one row", () => {
  assert.deepEqual(T.packRows([anh, toan]).map((r) => r.map((l) => l.name)), [["Toán 9A", "Tiếng Anh 9B"]]);
  assert.equal(T.packRows([L("a", "17:00", "18:00"), L("b", "18:00", "19:00")]).length, 1);
  assert.equal(T.packRows([toan, L("b", "18:00", "19:30"), anh]).length, 2);
});

test("four rows at most, each child or branch first gets one", () => {
  const busy = { name: "Cơ sở 1", items: [toan, L("b", "17:30", "19:00"), L("c", "17:30", "19:00")] };
  const r = T.stripRows([busy, { name: "Cơ sở 2", items: [toan] }, { name: "Cơ sở 3", items: [] }]);
  assert.deepEqual(r.rows.map((x) => [x.name, x.items.length]), [["Cơ sở 1", 1], [undefined, 1], ["Cơ sở 2", 1], ["Cơ sở 3", 0]]);
  assert.equal(r.more, true);
  assert.equal(T.stripRows([{ items: [toan, anh] }]).more, false);
});

test("next lesson: minutes under an hour, else the hour; no room, no words about it", () => {
  const line = (t, ls = [toan, anh]) => T.nextLine(ls, at(t));
  assert.equal(line("16:40"), "Toán 9A bắt đầu sau 50 phút, phòng 203");
  assert.equal(line("16:30"), "Toán 9A lúc 17:30, phòng 203");
  assert.equal(line("18:00"), "Tiếng Anh 9B lúc 19:15, phòng 105");
  assert.equal(line("19:30"), "Tiếng Anh 9B học đến 20:45");
  assert.equal(line("21:00"), "Đã hết buổi hôm nay");
  assert.equal(line("10:00", [{ ...toan, room: undefined, who: "Minh" }]), "Minh: Toán 9A lúc 17:30");
  assert.equal(line("10:00", [{ ...toan, off: true }]), "Các buổi hôm nay đều nghỉ");
  assert.equal(line("10:00", [{ ...toan, off: true }, anh]), "Tiếng Anh 9B lúc 19:15, phòng 105");
  assert.deepEqual(["203", "Phòng họp", "P.305", undefined].map(T.roomText), ["phòng 203", "phòng họp", "P.305", ""]);
});

test("admin: classes counted by the hour they start", () => {
  const all = [toan, L("b", "17:30", "19:30"), anh, { ...toan, key: "x", off: true }];
  assert.deepEqual(T.shifts(all, at("18:00")).map((s) => [s.name, T.hhmm(s.from), T.hhmm(s.to)]), [["2 lớp", "17:30", "19:30"], ["1 lớp", "19:15", "20:45"]]);
  assert.equal(T.nextShiftLine(all, at("17:00")), "2 lớp bắt đầu sau 30 phút");
  assert.equal(T.nextShiftLine(all, at("20:00")), "1 lớp đang học");
  assert.equal(T.nextShiftLine(all, at("22:00")), "Đã hết lớp hôm nay");
});

test("greeting of a student and of a teacher", () => {
  const hi = (ls, t, role = "student", name = "Nguyễn Gia Minh") => T.lessonGreeting(role, name, ls, at(t));
  assert.equal(hi(null, "9:00"), "Chào Minh");
  assert.equal(hi([toan, anh], "9:00"), "Chào Minh, hôm nay bạn có 2 buổi học");
  assert.equal(hi([toan, anh], "18:06"), "Bạn đang học Toán 9A, còn 54 phút");
  assert.equal(hi([toan, anh], "19:05"), "Chào Minh, hôm nay bạn còn 1 buổi học");
  assert.equal(hi([toan, anh], "21:00"), "Chào Minh, bạn đã học xong hôm nay");
  assert.equal(hi([], "9:00"), "Chào Minh, hôm nay bạn không có buổi học");
  assert.equal(hi([{ ...toan, off: true }], "9:00"), "Chào Minh, hôm nay bạn không có buổi học");
  assert.equal(hi([toan, { ...anh, unsure: true }], "9:00", "teacher"), "Chào Minh, hôm nay bạn có 1 buổi dạy");
  assert.equal(hi([toan], "18:00", "teacher"), "Bạn đang dạy Toán 9A, còn 60 phút");
  assert.equal(hi([toan], "9:00", "student", ""), "Hôm nay bạn có 1 buổi học");
  assert.equal(hi(null, "9:00", "student", " "), "Chào bạn");
});

test("greeting of a parent: one child, several, more than three", () => {
  const kid = (name, n) => ({ name, lessons: Array.from({ length: n }, () => toan) });
  const hi = (...kids) => T.parentGreeting("Trần Thu Hà", kids);
  assert.equal(T.parentGreeting("Trần Thu Hà", null), "Chào Hà");
  assert.equal(hi(kid("Trần Gia Minh", 2)), "Hôm nay Minh có 2 buổi học");
  assert.equal(hi(kid("Trần Gia Minh", 0)), "Hôm nay Minh không có buổi học");
  assert.equal(hi(kid("Trần Gia Minh", 2), kid("Trần Bảo An", 1)), "Hôm nay Minh có 2 buổi, An có 1 buổi");
  assert.equal(hi(kid("Trần Gia Bảo", 2), kid("Trần Quốc Bảo", 0)), "Hôm nay Gia Bảo có 2 buổi, Quốc Bảo không có buổi");
  assert.equal(hi(kid("A", 0), kid("B", 0)), "Hôm nay các con không có buổi học");
  assert.equal(hi(kid("A", 1), kid("B", 2), kid("C", 0), kid("D", 1)), "Hôm nay các con có 4 buổi học");
});

test("greeting of an admin", () => {
  assert.equal(T.adminGreeting("Quản trị viên", null), "Chào bạn");
  assert.equal(T.adminGreeting("Lê Thị Mai", null), "Chào Mai");
  assert.equal(T.adminGreeting("Quản trị", 3), "Còn 3 việc cần xử lý");
  assert.equal(T.adminGreeting("Quản trị", 0), "Không có việc nào đang chờ");
});

test("no lesson today: the nearest one; days off are skipped", () => {
  const day = (n) => new Date(2026, 11, 28 + n);
  const days = [{ day: day(1), lessons: [{ ...toan, off: true }] }, { day: day(2), lessons: [anh] }];
  assert.equal(T.nearestLesson(days).text, "Buổi gần nhất: Tiếng Anh 9B, thứ Tư 30/12 lúc 19:15");
  assert.equal(T.nearestLesson([{ day: day(1), lessons: [toan] }]).text, "Buổi gần nhất: Toán 9A, ngày mai lúc 17:30");
  assert.equal(T.nearestLesson([{ day: day(1), lessons: [] }]), null);
});

test("due: red when overdue or under a day, amber to three days, then gray", () => {
  const now = new Date(2026, 11, 28, 16, 40);
  const due = (...a) => T.dueLabel(new Date(2026, 11, ...a), now);
  assert.deepEqual(due(26, 21), { text: "Quá hạn 2 ngày", tone: "red" });
  assert.deepEqual(due(28, 9), { text: "Quá hạn", tone: "red" });
  assert.deepEqual(due(28, 17), { text: "Còn 20 phút", tone: "red" });
  assert.deepEqual(due(28, 21), { text: "Còn 4 giờ", tone: "red" });
  assert.deepEqual(due(29, 21), { text: "Còn 1 ngày", tone: "amber" });
  assert.deepEqual(due(31, 21), { text: "Còn 3 ngày", tone: "amber" });
  assert.deepEqual(due(32, 21), { text: "Còn 4 ngày", tone: "gray" });
  assert.deepEqual(T.feeDueLabel(new Date(2026, 11, 28), now), { text: "Còn 7 giờ", tone: "red" });
  assert.deepEqual(T.feeDueLabel(new Date(2026, 11, 27), now), { text: "Quá hạn 1 ngày", tone: "red" });
});

test("week: an absence shows before a presence on the same day; numbers are lessons", () => {
  const now = new Date(2026, 11, 31, 10);
  const r = (d, status) => ({ date: new Date(2026, 11, d, 18), status });
  const w = T.weekMarks([r(28, "present"), r(28, "absent"), r(29, "late"), r(30, "excused")], now, 2);
  assert.deepEqual(w.days.map((d) => d.mark), ["absent", "late", "excused", "today", "none", "none", "none"]);
  assert.equal(w.text, "Có mặt 2 trên 4 buổi, đi muộn 1, vắng 1, nghỉ có phép 1. Còn 2 buổi hôm nay.");
  assert.equal(T.weekMarks([r(28, "present")], now, 0).text, "Có mặt cả 1 buổi.");
  assert.equal(T.weekMarks([], now, 0).text, "Tuần này chưa có buổi nào được điểm danh.");
});

// ---- lessons of the day, whatever the phone's time zone ----
const vn = (d, t) => new Date(`2026-12-${d}T${t}:00+07:00`).toISOString();
const cls = { _id: "c1", name: "Toán 9A", subject: "Toán", teacherId: { _id: "t1" }, schedule: [{ dayOfWeek: 1, startTime: "18:00", endTime: "19:30", room: "P1" }, { dayOfWeek: 2, startTime: "00:15", endTime: "01:00" }] };
let n = 0;
const session = (d, from, to, extra = {}) => ({ _id: `s${++n}`, type: "regular", status: "approved", classId: { _id: "c1", name: "Toán 9A", subject: "Toán", teacherId: { _id: "t1" } }, teacherId: { _id: "t1" }, startTime: vn(d, from), endTime: vn(d, to), ...extra });
const on = (d, sessions, who = {}) => D.lessonsOn(V.vnClock(vn(d, "12:00")), { classes: [cls], sessions: D.onVnClock(sessions), ...who });
const short = (ls) => ls.map((l) => `${l.name} ${T.hhmm(l.from)}-${T.hhmm(l.to)}${l.tag ? ` ${l.tag}` : ""}`);

test("day: weekly slot, moved inside it, off, makeup, waiting for approval", () => {
  assert.deepEqual(short(on(28, [])), ["Toán 9A 18:00-19:30"]);
  assert.deepEqual(short(on(28, [session(28, "18:30", "20:00")])), ["Toán 9A 18:30-20:00"]);
  assert.deepEqual(short(on(28, [session(28, "18:00", "19:30", { status: "cancelled" })])), ["Toán 9A 18:00-19:30 Nghỉ"]);
  assert.deepEqual(short(on(28, [session(28, "08:00", "09:00", { type: "makeup" })])), ["Toán 9A 8:00-9:00 Học bù", "Toán 9A 18:00-19:30"]);
  const wait = [session(28, "08:00", "09:00", { type: "exam", status: "pending" })];
  assert.deepEqual(short(on(28, wait)), ["Toán 9A 8:00-9:00 Chờ duyệt", "Toán 9A 18:00-19:30"]);
  assert.equal(on(28, wait)[0].unsure, true);
  assert.equal(on(28, wait, { learner: true }).length, 1);
});

test("parent: a makeup or an exam stays with the child of that class", () => {
  const F = load("lib/home/cards");
  const monday = new Date(2026, 11, 28, 12, 0);
  const extra = (id, classId, type, hour) => ({ _id: id, classId: { _id: classId, name: classId }, type, status: "approved", startTime: new Date(2026, 11, 28, hour, 0), endTime: new Date(2026, 11, 28, hour + 1, 0) });
  const [bao, chau] = [{ _id: "c1", name: "Nguyễn Gia Bảo" }, { _id: "c2", name: "Trần Minh Châu" }];
  const cls = (id) => ({ _id: id, name: id, subject: "Toán" });
  const classesOf = new Map([["c1", [cls("A")]], ["c2", [cls("B")]]]);
  const sessions = [extra("1", "A", "makeup", 18), extra("2", "B", "exam", 15), extra("3", "A", "makeup", 20)];
  const seen = (kids, list = sessions) => F.familyDays(monday, kids, classesOf, list);
  assert.deepEqual(seen([bao, chau]).map((c) => [c.short, c.today.map((l) => `${l.name} ${l.tag}`), c.weekLeft]), [
    ["Bảo", ["A Học bù", "A Học bù"], 2],
    ["Châu", ["B Kiểm tra"], 1],
  ]);
  const greeting = (kids, list) => T.parentGreeting("Nguyễn Thị Phương", seen(kids, list).map((c) => ({ name: c.name, lessons: c.today })));
  assert.equal(greeting([bao, chau]), "Hôm nay Bảo có 2 buổi, Châu có 1 buổi");
  assert.equal(greeting([bao, chau], sessions.slice(0, 1)), "Hôm nay Bảo có 1 buổi, Châu không có buổi");
  // Two children in one class both have it; an only child keeps a class no longer listed
  assert.deepEqual(F.familyDays(monday, [bao, chau], new Map([["c1", [cls("A")]], ["c2", [cls("A")]]]), sessions.slice(0, 1)).map((c) => c.today.length), [1, 1]);
  assert.equal(seen([bao], [extra("9", "gone", "makeup", 18)])[0].today.length, 1);
});

test("teacher: only their classes, with the lessons given for someone else", () => {
  assert.deepEqual(on(28, [], { teacherId: "t2" }), []);
  const sub = session(28, "18:00", "19:30", { teacherId: { _id: "t2" }, classId: { ...cls } });
  assert.deepEqual(short(on(28, [sub], { teacherId: "t2" })), ["Toán 9A 18:00-19:30 Dạy thay"]);
});

test("past midnight in Vietnam it is the next day", () => {
  const before = V.vnClock("2026-12-28T16:59:00Z");
  const after = V.vnClock("2026-12-28T17:01:00Z");
  assert.deepEqual([before.getDate(), T.minutesOf(before)], [28, at("23:59")]);
  assert.deepEqual([after.getDate(), T.minutesOf(after)], [29, 1]);
  assert.deepEqual(short(on(29, [])), ["Toán 9A 0:15-1:00"]);
});

test("week asked from the server: Monday to Sunday in Vietnam", () => {
  assert.deepEqual(V.vnWeekRange(V.vnClock("2026-12-27T17:30:00Z")), { startDate: "2026-12-27T17:00:00.000Z", endDate: "2027-01-03T16:59:59.999Z" });
  assert.equal(V.fromVnClock(V.vnClock("2026-12-28T10:20:30.000Z")).toISOString(), "2026-12-28T10:20:30.000Z");
});

test("admin: classes that start together, one group per branch", () => {
  const slot = (from, to) => ({ dayOfWeek: 1, startTime: from, endTime: to });
  const cls = (id, branchId, ...schedule) => ({ _id: id, name: id, subject: "Toán", branchId, schedule });
  const monday = new Date(2026, 11, 28, 18, 0);
  const cs1 = { _id: "b1", name: "Cơ sở 1" };
  const cs2 = { _id: "b2", name: "Cơ sở 2" };
  const classes = [cls("a", cs1, slot("17:30", "19:00")), cls("b", "b1", slot("17:30", "19:30")), cls("c", cs2, slot("19:15", "20:45"))];
  const days = A.branchDays(monday, classes, [], [cs1, cs2]);
  assert.deepEqual(days.map((d) => [d.name, T.shifts(d.lessons, at("18:00")).map((s) => `${s.name} ${T.hhmm(s.from)}-${T.hhmm(s.to)}`)]), [
    ["Cơ sở 1", ["2 lớp 17:30-19:30"]],
    ["Cơ sở 2", ["1 lớp 19:15-20:45"]],
  ]);
  // One branch: no name above the row; a class without a branch is not lost
  assert.deepEqual(A.branchDays(monday, classes.slice(0, 2), [], [cs1, cs2]).map((d) => d.name), [undefined]);
  assert.deepEqual(A.branchDays(monday, [classes[0], cls("x", undefined, slot("8:00", "9:00"))], [], [cs1]).map((d) => d.name), ["Cơ sở 1", "Chưa gắn cơ sở"]);
  // More branches than rows: those with a class today
  const many = [1, 2, 3, 4, 5].map((n) => ({ _id: `m${n}`, name: `Cơ sở ${n}` }));
  const own = many.map((b, i) => cls(b._id + "c", b._id, i === 4 ? slot("9:00", "10:00") : { ...slot("9:00", "10:00"), dayOfWeek: 2 }));
  assert.deepEqual(A.branchDays(monday, own, [], many).map((d) => d.name), ["Cơ sở 5"]);
});

test("admin: a makeup is counted once, in the branch of its class", () => {
  const monday = new Date(2026, 11, 28, 18, 0);
  const [cs1, cs2] = [{ _id: "b1", name: "Cơ sở 1" }, { _id: "b2", name: "Cơ sở 2" }];
  const classes = [{ _id: "a", name: "A", subject: "Toán", branchId: "b1" }, { _id: "b", name: "B", subject: "Toán", branchId: "b2" }];
  const extra = (id, classId, type = "makeup") => ({ _id: id, classId, type, status: "approved", startTime: new Date(2026, 11, 28, 18, 0), endTime: new Date(2026, 11, 28, 19, 30) });
  const at2 = (sessions, list = [cs1, cs2]) => A.branchDays(monday, classes, sessions, list).map((d) => [d.name, d.lessons.map((l) => l.classId)]);
  assert.deepEqual(at2([extra("1", "a"), extra("2", { _id: "a", name: "A" }, "exam")]), [["Cơ sở 1", ["a", "a"]], ["Cơ sở 2", []]]);
  // Class of no known branch, or not in the list at all: still there, once
  assert.deepEqual(at2([extra("1", "b")], [cs1]), [["Cơ sở 1", []], ["Chưa gắn cơ sở", ["b"]]]);
  assert.deepEqual(at2([extra("1", "gone")]), [["Cơ sở 1", []], ["Cơ sở 2", []], ["Chưa gắn cơ sở", ["gone"]]]);
});

test("admin: nearly full from 80%, three at most, only open classes with a limit", () => {
  const cls = (name, count, maxStudents, isActive = true) => ({ _id: name, name, subject: "Toán", studentIds: Array(count).fill("s"), maxStudents, isActive });
  const full = A.nearlyFull([cls("a", 22, 24), cls("b", 19, 22), cls("c", 15, 19), cls("d", 8, 10), cls("e", 30, 30), cls("f", 10, 0), cls("g", 10, undefined), cls("h", 9, 9, false)]);
  assert.deepEqual(full.map((f) => [f.cls.name, f.percent]), [["e", 100], ["a", 92], ["b", 86]]);
  assert.equal(A.nearlyFull([cls("c", 159, 200)]).length, 0, "79,5% is not 80%");
});

test("admin: months with money only", () => {
  assert.deepEqual(A.moneyByMonth({ revenueByMonth: [{ month: 3, amount: 5 }, { month: 4, amount: 0 }], expenseByMonth: [{ month: 12, amount: 2 }] }), [
    { month: 3, revenue: 5, expense: 0 },
    { month: 12, revenue: 0, expense: 2 },
  ]);
  assert.deepEqual(A.moneyByMonth(undefined), []);
});

console.log(`\n${passed} passed (${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
if (!process.env.HOME_TZ) {
  for (const TZ of ["Asia/Ho_Chi_Minh", "America/New_York"]) {
    const r = require("child_process").spawnSync(process.execPath, [__filename], { env: { ...process.env, TZ, HOME_TZ: TZ }, encoding: "utf8" });
    console.log(r.stdout.split("\n").filter((l) => !l.startsWith("ok") && l.trim()).join("\n"));
    if (r.status) process.exitCode = 1;
  }
}
