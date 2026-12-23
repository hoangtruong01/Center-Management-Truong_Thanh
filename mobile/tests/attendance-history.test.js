// Unit tests for the "Chuyên cần" screen logic (lib/attendance/history.ts),
// students and parents (child switch included).
// Run from mobile/: npm run test:unit  (no extra dependency: uses the project's typescript)
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (file, stubs) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
  return mod.exports;
};

const apiCalls = [];
const H = load("lib/attendance/history.ts", {
  "@/lib/api": {
    __esModule: true,
    default: { get: async (url, opts) => { apiCalls.push([url, opts]); return { data: [] }; } },
  },
  "./streak": { fetchAttendanceStreak: async () => null },
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const rec = (id, status, startIso, extra = {}) => ({
  _id: id,
  status,
  note: extra.note,
  sessionId: {
    startTime: startIso,
    endTime: extra.end,
    status: extra.sessionStatus ?? "approved",
    classId: extra.cls ?? { _id: "c1", name: "Toán 9A" },
  },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATS = { present: 42, absent: 3, late: 4, excused: 1, total: 50, rate: 92 };

(async () => {
  await test("stats: server rate and excused kept as is", () => {
    assert.deepEqual(H.parseStats(STATS), STATS);
    assert.equal(H.parseStats({ present: 1, absent: 0, late: 0, total: 1, rate: 100 }).excused, undefined);
    assert.equal(H.parseStats({ present: "1" }), null);
    assert.equal(H.attendedText(STATS), "46/50 buổi");
  });

  await test("'Có phép' box only with a real server number", () => {
    assert.equal(H.excusedCount(STATS), 1);
    assert.equal(H.excusedCount({ present: 1, absent: 0, late: 0, total: 1, rate: 100 }), null);
    assert.equal(H.excusedCount(null), null);
  });

  await test("records: cancelled sessions dropped, newest first, auto-absent flagged", () => {
    const rows = H.normalizeRecords([
      rec("a", "present", "2026-12-14T11:00:00Z"),
      rec("b", "absent", "2026-12-16T11:00:00Z", { note: H.AUTO_ABSENT_NOTE }),
      rec("c", "present", "2026-12-18T11:00:00Z", { sessionStatus: "cancelled" }),
      { _id: "d", status: "weird", sessionId: {} },
    ]);
    assert.deepEqual(rows.map((r) => r.id), ["b", "a"]);
    assert.equal(rows[0].autoAbsent, true);
    assert.equal(rows[0].className, "Toán 9A");
  });

  await test("month, range and labels in Vietnam time", () => {
    // 2026-11-30 18:30 UTC = 2026-12-01 01:30 in Vietnam
    const d = new Date("2026-11-30T18:30:00Z");
    assert.equal(H.monthKey(d), "2026-12");
    assert.equal(H.dayLabel(d), "T3 01/12");
    assert.equal(H.timeLabel(d), "01:30");
    assert.equal(H.shiftMonth("2026-01", -1), "2025-12");
    assert.equal(H.shiftMonth("2026-12", 1), "2027-01");
    assert.equal(H.monthLabel("2026-12"), "Tháng 12/2026");
    assert.deepEqual(H.monthRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(H.monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
    assert.deepEqual(H.monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  });

  await test("class chip filter, month summary, chips kept across months", () => {
    const dec = H.normalizeRecords([
      rec("a", "present", "2026-12-14T11:00:00Z"),
      rec("b", "absent", "2026-12-16T11:00:00Z", { cls: { _id: "c2", name: "Anh 9B" } }),
    ]);
    assert.deepEqual(H.filterRows(dec, { month: "2026-12", classId: "c2" }).map((r) => r.id), ["b"]);
    assert.equal(H.monthSummary(H.filterRows(dec, { month: "2026-12" })), "2 buổi · 1 vắng");
    const nov = H.normalizeRecords([rec("x", "late", "2026-11-10T11:00:00Z", { cls: { _id: "c3", name: "Lý 9C" } })]);
    const known = H.mergeClasses(H.mergeClasses([], dec), nov);
    assert.deepEqual(known.map((c) => c.name), ["Anh 9B", "Lý 9C", "Toán 9A"]);
  });

  await test("target: student = self, parent = selected child / no child / loading, others forbidden", () => {
    assert.deepEqual(H.attendanceTarget({ role: "student", userId: "s1", childrenLoaded: true }), { kind: "self", key: "self:s1" });
    assert.deepEqual(
      H.attendanceTarget({ role: "parent", userId: "p1", selectedChildId: "c1", childrenLoaded: true }),
      { kind: "child", studentId: "c1", key: "child:c1" },
    );
    assert.deepEqual(H.attendanceTarget({ role: "parent", userId: "p1", selectedChildId: null, childrenLoaded: true }), { kind: "no-child" });
    assert.equal(H.attendanceTarget({ role: "parent", userId: "p1", selectedChildId: null, childrenLoaded: false }), null);
    assert.deepEqual(H.attendanceTarget({ role: "teacher", userId: "t1", childrenLoaded: true }), { kind: "forbidden" });
  });

  const calls = [];
  const fetchers = (delays = {}, fail = {}) => ({
    stats: async (id, classId) => {
      calls.push(["stats", id, classId]);
      await sleep(delays[id] ?? 0);
      if (fail.stats) throw fail.stats;
      return { ...STATS, total: classId ? 10 : 50 };
    },
    records: async (id, range) => {
      calls.push(["records", id, range]);
      await sleep(delays[id] ?? 0);
      if (fail.records) throw fail.records;
      return [rec(`r-${id ?? "self"}`, "present", "2026-12-14T11:00:00Z")];
    },
    streak: async (id) => {
      calls.push(["streak", id]);
      return { currentStreak: 1, bestStreak: 1, totalPresent: 1, totalSessions: 1 };
    },
  });
  const SELF = { kind: "self", key: "self:s1" };
  const child = (id) => ({ kind: "child", studentId: id, key: `child:${id}` });

  await test("student: no studentId; month loaded by from/to; class chip goes to statistics", async () => {
    calls.length = 0;
    const s = await H.loadSummary(SELF, null, fetchers());
    const m = await H.loadMonth(SELF, "2026-12", fetchers());
    assert.deepEqual(calls[0], ["stats", undefined, undefined]);
    assert.deepEqual(calls[2], ["records", undefined, { from: "2026-12-01", to: "2026-12-31" }]);
    assert.equal(s.stats.total, 50);
    assert.equal(m.rows[0].id, "r-self");
    calls.length = 0;
    const byClass = await H.loadSummary(SELF, "c2", fetchers());
    assert.deepEqual(calls[0], ["stats", undefined, "c2"]);
    assert.equal(byClass.stats.total, 10);
  });

  await test("parent: every call carries the child's studentId", async () => {
    calls.length = 0;
    await H.loadSummary(child("c2"), null, fetchers());
    await H.loadMonth(child("c2"), "2026-11", fetchers());
    assert.deepEqual(calls.map((c) => c[1]), ["c2", "c2", "c2"]);
    assert.deepEqual(calls[2][2], { from: "2026-11-01", to: "2026-11-30" });
  });

  await test("parent switching child fast: late answer for the old child is dropped", async () => {
    const run = H.createLatestOnly();
    const f = fetchers({ c1: 40, c2: 5 });
    const first = run(() => H.loadMonth(child("c1"), "2026-12", f));
    const second = run(() => H.loadMonth(child("c2"), "2026-12", f));
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.stale, true, "old child result must be stale");
    assert.equal(b.stale, false);
    assert.equal(b.value.rows[0].id, "r-c2");
  });

  await test("404 → forbidden; network error → failed with message; 400 codes → Vietnamese text", async () => {
    const nf = { response: { status: 404 } };
    const s = await H.loadSummary(child("x"), null, fetchers({}, { stats: nf }));
    assert.equal(s.forbidden, true);
    const m = await H.loadMonth(SELF, "2026-12", fetchers({}, { records: new Error("net") }));
    assert.equal(m.failed, true);
    assert.equal(m.forbidden, false);
    assert.equal(m.message, "Không tải được điểm danh tháng này.");
    const big = await H.loadMonth(SELF, "2026-12", fetchers({}, {
      records: { response: { status: 400, data: { code: "ATTENDANCE_RANGE_TOO_LARGE" } } },
    }));
    assert.equal(big.message, "Chỉ xem được tối đa 1 năm mỗi lần.");
    assert.equal(H.monthErrorMessage({ response: { data: { code: "ATTENDANCE_INVALID_DATE" } } }), "Khoảng thời gian không hợp lệ.");
  });

  await test("default fetchers send only the params that are set", async () => {
    apiCalls.length = 0;
    await H.defaultFetchers.stats(undefined, undefined);
    await H.defaultFetchers.stats("c1", "k1");
    await H.defaultFetchers.records(undefined, { from: "2026-12-01", to: "2026-12-31" });
    assert.deepEqual(apiCalls[0], ["/attendance/statistics", { params: undefined }]);
    assert.deepEqual(apiCalls[1], ["/attendance/statistics", { params: { studentId: "c1", classId: "k1" } }]);
    assert.deepEqual(apiCalls[2], ["/attendance", { params: { from: "2026-12-01", to: "2026-12-31" } }]);
  });

  console.log(`${passed} passed`);
  if (process.exitCode) console.log("Some tests FAILED");
})();
