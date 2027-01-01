// The week of 28/12/2026 to 03/01/2027 and the turn of the year: week names,
// week and month ranges, due dates, chat times. Runs again in other time zones.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const loaded = new Map([["lib/api", { default: {} }]]);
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
const W = load("lib/schedule/week-title");
const C = load("lib/schedule/constants");
const A = load("lib/attendance/admin-sessions");
const H = load("lib/attendance/history");
const T = load("lib/home/today");
const K = load("lib/home/vn-clock");
const M = load("lib/schedule/week-marks");
const { messageTime } = load("lib/chat/time");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const day = (y, m, d, h = 0) => new Date(y, m - 1, d, h);
const key = (iso) => A.toDateKey(new Date(iso));

test("title of a week in one month, two months, two years", () => {
  assert.equal(W.weekTitle(day(2027, 1, 4)), "Tháng 1, 2027");
  assert.equal(W.weekTitle(day(2027, 3, 29)), "Tháng 3 - 4, 2027");
  const title = W.weekTitle(day(2026, 12, 28));
  assert.equal(title.replace(/\u00a0/g, " "), "Tháng 12, 2026 - Tháng 1, 2027");
  assert.deepEqual(title.split(" ").length, 3, "may break only around the dash");
});

test("days of the week: years only when there are two", () => {
  assert.equal(W.weekDaysText(day(2027, 1, 4)), "04/01 - 10/01");
  assert.equal(W.weekDaysText(day(2026, 12, 28)), "28/12/2026 - 03/01/2027");
  assert.equal(A.weekLabel(A.weekRange("2027-01-01")), "28/12 – 03/01/2027");
});

test("every day from 28/12 to 03/01 is in the same week", () => {
  for (const d of [day(2026, 12, 28, 9), day(2026, 12, 31, 23), day(2027, 1, 1), day(2027, 1, 3, 23)]) {
    const week = C.getWeekRange(d);
    assert.deepEqual([key(week.startDate), key(week.endDate)], ["2026-12-28", "2027-01-03"]);
  }
  assert.equal(C.weeksApart(day(2026, 12, 30), day(2027, 1, 2)), 0);
  assert.equal(C.weeksApart(day(2026, 12, 30), day(2027, 1, 4)), 1);
  const home = K.vnWeekRange(K.vnClock("2027-01-01T08:00:00+07:00"));
  assert.deepEqual(home, { startDate: "2026-12-27T17:00:00.000Z", endDate: "2027-01-03T16:59:59.999Z" });
});

test("months go over the turn of the year both ways", () => {
  assert.equal(H.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(H.shiftMonth("2027-01", -1), "2026-12");
  assert.equal(H.monthLabel(H.monthKey(new Date("2026-12-31T17:00:00Z"))), "Tháng 1/2027");
  assert.deepEqual(H.monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  const december = M.monthRange(day(2026, 12, 31, 20));
  assert.deepEqual([key(december.startDate), key(december.endDate)], ["2026-12-01", "2026-12-31"]);
  assert.equal(A.shiftDateKey("2026-12-31", 1), "2027-01-01");
});

test("days left are counted over the turn of the year", () => {
  const eve = day(2026, 12, 31, 20);
  const text = (d) => T.feeDueLabel(d, eve).text;
  assert.equal(text(day(2026, 12, 31)), "Còn 3 giờ");
  assert.equal(text(day(2027, 1, 1)), "Còn 1 ngày");
  assert.equal(text(day(2026, 12, 30)), "Quá hạn 1 ngày");
  assert.equal(T.feeDueLabel(day(2026, 12, 29), day(2027, 1, 1, 8)).text, "Quá hạn 3 ngày");
});

test("chat: the day is the one in Vietnam, not 24 hours", () => {
  const now = new Date("2027-01-01T08:00:00+07:00");
  const at = (iso) => messageTime(`${iso}+07:00`, now);
  assert.equal(at("2027-01-01T00:05:00"), "00:05");
  assert.equal(at("2026-12-31T22:00:00"), "Hôm qua");
  assert.equal(at("2026-12-30T23:30:00"), "T4");
  assert.equal(at("2026-12-26T09:00:00"), "T7");
  assert.equal(at("2026-12-25T09:00:00"), "25/12/2026");
  assert.equal(messageTime("2027-01-02T09:00:00+07:00", new Date("2027-02-01T08:00:00+07:00")), "02/01");
  assert.equal(messageTime(null, now), "—");
  assert.equal(at("2027-01-01T08:02:00"), "08:02", "phone clock a little behind");
});

test("schedule screens use these names", () => {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
  for (const f of ["app/(tabs)/schedule.tsx", "components/schedule/StudentScheduleView.tsx"]) assert.match(read(f), /\{weekTitle\(/, f);
  assert.match(read("components/schedule/TeacherScheduleView.tsx"), /\{weekDaysText\(/);
});

if (!process.env.NEW_YEAR_CHILD) {
  for (const TZ of ["Asia/Ho_Chi_Minh", "America/New_York", "Pacific/Auckland"]) {
    test(`same answers on a phone in ${TZ}`, () => {
      const run = spawnSync(process.execPath, [__filename], { env: { ...process.env, TZ, NEW_YEAR_CHILD: "1" }, encoding: "utf8" });
      assert.equal(run.status, 0, run.stdout);
    });
  }
}

console.log(`\n${passed} passed`);
