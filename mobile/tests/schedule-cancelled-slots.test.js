// Fixed timetable slots (class.schedule) whose lesson has a cancelled Session
// (same classId + local date + start time) show "Nghỉ · <lý do>" for admin,
// teacher, student and parent; students never get the automatic "Vắng" there.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/schedule/cancelled-slots.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const C = mod.exports;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const day = new Date(2026, 11, 25); // Fri 25/12/2026 local
const iso = (h, m) => new Date(2026, 11, 25, h, m).toISOString();

const sessions = [
  { classId: { _id: "c1", name: "Toán 9A" }, startTime: iso(18, 0), status: "cancelled", cancelReason: " Nghỉ lễ " },
  { classId: "c2", startTime: iso(8, 0), status: "cancelled" }, // raw id, no reason
  { classId: "c3", startTime: iso(9, 30), status: "approved" }, // not cancelled
  { classId: "c4", startTime: iso(10, 0), status: "pending" },
  { startTime: iso(11, 0), status: "cancelled" }, // no class → ignored
];

test("normalizes times", () => {
  assert.equal(C.normalizeHHMM("8:0"), "08:00");
  assert.equal(C.normalizeHHMM("18:00:00"), "18:00");
  assert.equal(C.normalizeHHMM("x"), "");
});

test("index holds only cancelled sessions with a class", () => {
  const idx = C.cancelledSlotIndex(sessions);
  assert.equal(idx.size, 2);
  assert.equal(C.cancelledReason(idx, "c1", day, "18:00"), "Nghỉ lễ");
  assert.equal(C.cancelledReason(idx, "c2", day, "8:00"), "");
  assert.equal(C.cancelledReason(idx, "c3", day, "09:30"), undefined);
  assert.equal(C.cancelledReason(idx, "c4", day, "10:00"), undefined);
});

test("match is class + date + start time only", () => {
  const idx = C.cancelledSlotIndex(sessions);
  assert.equal(C.cancelledReason(idx, "c1", new Date(2026, 11, 26), "18:00"), undefined); // other day
  assert.equal(C.cancelledReason(idx, "c1", day, "18:30"), undefined); // other start
  assert.equal(C.cancelledReason(idx, "c9", day, "18:00"), undefined); // other class
});

test("labels and slot fields", () => {
  assert.equal(C.cancelledSlotLabel("Nghỉ lễ"), "Nghỉ · Nghỉ lễ");
  assert.equal(C.cancelledSlotLabel(""), "Nghỉ");
  assert.equal(C.cancelledSlotLabel(undefined), "Nghỉ");
  assert.deepEqual(C.cancelledSlotFields(undefined), {});
  assert.deepEqual(C.cancelledSlotFields("Nghỉ lễ"), {
    sessionStatus: "cancelled", isCancelledSlot: true, cancelReason: "Nghỉ lễ",
  });
  assert.equal(C.cancelledSlotIndex(null).size, 0);
});

test("schedule screen applies it for every role", () => {
  const src = read("app/(tabs)/schedule.tsx");
  // admin no longer hides the slot; teacher day/week, admin, student all mark it
  assert.ok(!/cancelledFixedOccurrenceKeys/.test(src));
  const marks = src.match(/cancelledReason\(\s*cancelledIndex,/g) || [];
  assert.ok(marks.length >= 4, "expected 4 builders to use the index, got " + marks.length);
  // students/parents: /sessions/student skips cancelled → fetched separately
  assert.ok(src.includes('params: { startDate, endDate, status: "cancelled" }'));
  assert.ok(src.includes('attendanceStatus = "cancelled";'));
});

test("views show the label; teacher cannot open attendance on a cancelled slot", () => {
  assert.ok(read("components/schedule/SessionStatusBadge.tsx").includes("cancelledSlotLabel(reason)"));
  assert.ok(read("components/schedule/StudentScheduleView.tsx").includes("cancelledSlotLabel(item.cancelReason)"));
  const t = read("components/schedule/TeacherScheduleView.tsx");
  assert.ok(t.includes("const isOff = !!item.isCancelledSlot;"));
  assert.ok(t.includes("if (!isOff) onOpenAttendance(item);"));
  assert.ok(t.includes('isOff ? "Nghỉ"'));
});

// ---- loading for students / parents (async) ----
const atest = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await atest("cache key is user + week (a parent switching child reuses it)", async () => {
    assert.equal(C.cancelledCacheKey("p1", "2026-12-21T00:00"), "p1|2026-12-21T00:00");
  });

  await atest("first load fetches and caches; next load reuses without calling", async () => {
    const cache = new Map();
    let calls = 0;
    const fetcher = async () => { calls++; return [{ _id: "s1" }]; };
    const a = await C.loadCancelledSessions(cache, "p1|w1", fetcher, []);
    const b = await C.loadCancelledSessions(cache, "p1|w1", fetcher, []);
    assert.equal(calls, 1);
    assert.deepEqual(a, [{ _id: "s1" }]);
    assert.strictEqual(a, b);
  });

  await atest("force (pull to refresh) fetches again and replaces the cache", async () => {
    const cache = new Map([["p1|w1", [{ _id: "old" }]]]);
    const out = await C.loadCancelledSessions(cache, "p1|w1", async () => [{ _id: "new" }], [], true);
    assert.deepEqual(out, [{ _id: "new" }]);
    assert.deepEqual(cache.get("p1|w1"), [{ _id: "new" }]);
  });

  await atest("error keeps this week's cached list (no false Vắng)", async () => {
    const cache = new Map([["p1|w1", [{ _id: "kept" }]]]);
    const out = await C.loadCancelledSessions(cache, "p1|w1", async () => { throw new Error("offline"); }, [{ _id: "prev" }], true);
    assert.deepEqual(out, [{ _id: "kept" }]);
  });

  await atest("error with nothing cached keeps the previous list, never []", async () => {
    const cache = new Map();
    const prev = [{ _id: "prev" }];
    const out = await C.loadCancelledSessions(cache, "p1|w2", async () => { throw new Error("500"); }, prev);
    assert.strictEqual(out, prev);
    assert.equal(cache.has("p1|w2"), false); // failure not cached: next visit retries
  });

  await atest("non-array response is treated as empty", async () => {
    const out = await C.loadCancelledSessions(new Map(), "k", async () => null, [{ _id: "x" }]);
    assert.deepEqual(out, []);
  });

  await atest("screen: parallel load, cache + keep-on-error, refresh forces", async () => {
    const src = read("app/(tabs)/schedule.tsx");
    assert.ok(/Promise\.all\(\[\s*fetchStudentSchedule\(user\._id, startDate, endDate\),\s*getCancelled\(startDate, endDate, force\)/.test(src));
    assert.ok(/Promise\.all\(\[\s*fetchStudentSchedule\(cId, startDate, endDate\),\s*getCancelled\(startDate, endDate, force\)/.test(src));
    assert.ok(src.includes("loadCancelledSessions("));
    assert.ok(src.includes("await loadSchedule(true);"));
    assert.ok(!/fetchCancelled/.test(src));
  });

  console.log(`${passed} passed`);
})();

