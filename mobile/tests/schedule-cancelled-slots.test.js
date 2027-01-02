// Fixed timetable slots (class.schedule) whose lesson has a cancelled Session
// (same classId + local date + start time) show "Nghỉ · <lý do>" for admin,
// teacher, student and parent; students never get the automatic "Vắng" there.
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
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const day = new Date(2026, 11, 25); // Fri 25/12/2026 local
const iso = (h, m) => new Date(2026, 11, 25, h, m).toISOString();

const sessions = [
  { classId: { _id: "c1", name: "Toán 9A" }, startTime: iso(18, 0), endTime: iso(19, 30), status: "cancelled", cancelReason: " Nghỉ lễ " },
  { classId: "c2", startTime: iso(8, 0), endTime: iso(9, 0), status: "cancelled" }, // raw id, no reason
  { classId: "c3", startTime: iso(9, 30), endTime: iso(10, 30), status: "approved" }, // not cancelled
  { classId: "c4", startTime: iso(10, 0), endTime: iso(11, 0), status: "pending" },
  { startTime: iso(11, 0), status: "cancelled" }, // no class → ignored
];

test("normalizes times", () => {
  assert.equal(C.normalizeHHMM("8:0"), "08:00");
  assert.equal(C.normalizeHHMM("18:00:00"), "18:00");
  assert.equal(C.normalizeHHMM("x"), "");
});

// One class per id, all meeting on that day at 18:00, 08:00, 09:30, 10:00
const classes = [["c1", "18:00", "19:30"], ["c2", "8:00", "09:00"], ["c3", "09:30", "10:30"], ["c4", "10:00", "11:00"], ["c9", "18:00", "19:30"]]
  .map(([_id, startTime, endTime]) => ({ _id, schedule: [{ dayOfWeek: day.getDay(), startTime, endTime }] }));
const slotOf = (id, date = day) => M.slotFields(M.matchDay(date, classes, sessions).slots.find((x) => x.cls._id === id));

test("only the slot of a cancelled session is off, with its reason", () => {
  assert.equal(slotOf("c1").isCancelledSlot, true);
  assert.equal(slotOf("c1").sessionStatus, "cancelled");
  assert.equal(slotOf("c1").cancelReason, "Nghỉ lễ");
  assert.equal(slotOf("c2").cancelReason, "");
  assert.equal(slotOf("c2").isCancelledSlot, true);
  assert.equal(slotOf("c3").isCancelledSlot, undefined);
  assert.equal(slotOf("c4").isCancelledSlot, undefined);
  assert.equal(slotOf("c9").isCancelledSlot, undefined, "other class");
  assert.equal(slotOf("c1", new Date(2027, 0, 1)).isCancelledSlot, undefined, "a week later");
});

test("labels", () => {
  assert.equal(C.cancelledSlotLabel("Nghỉ lễ"), "Nghỉ · Nghỉ lễ");
  assert.equal(C.cancelledSlotLabel(""), "Nghỉ");
  assert.equal(C.cancelledSlotLabel(undefined), "Nghỉ");
  assert.deepEqual(M.matchDay(day, [], null), { slots: [], extras: [] });
});

test("schedule screen applies it for every role", () => {
  const src = read("app/(tabs)/schedule.tsx");
  // admin no longer hides the slot; teacher day/week, admin, student all mark it
  assert.ok(!/cancelledFixedOccurrenceKeys/.test(src));
  assert.equal((src.match(/ matchDay\(selectedDate,/g) || []).length, 3, "admin, teacher, student and parent");
  assert.equal((src.match(/slotFields\(match\)/g) || []).length, 3);
  // students/parents: /sessions/student skips cancelled → fetched separately
  assert.ok(src.includes('params: { startDate, endDate, status: "cancelled" }'));
  assert.ok(src.includes("[...sessions, ...weekCancelledSessions]"));
});

test("views show the label; teacher cannot open attendance on a cancelled slot", () => {
  assert.ok(read("components/schedule/SessionStatusBadge.tsx").includes("cancelledSlotLabel(reason)"));
  for (const f of ["app/(tabs)/schedule.tsx", "components/schedule/StudentScheduleView.tsx", "components/schedule/TeacherScheduleView.tsx"])
    assert.ok(read(f).includes("<LeaveReason item={item} />"), f);
  const t = read("components/schedule/TeacherScheduleView.tsx");
  assert.ok(t.includes('const isOff = !!item.isCancelledSlot || item.sessionStatus === "cancelled";'));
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

  await atest("saving attendance of a lesson cancelled meanwhile: the sheet closes and the schedule reloads once the reason is read", async () => {
    // The screen's own saveAttendance, run with stand-ins for what it uses
    const src = read("app/(tabs)/schedule.tsx").replace(/\r\n/g, "\n");
    const from = src.indexOf("const saveAttendance = async");
    const body = src.slice(from, src.indexOf("\n  };\n", from) + 5);
    assert.ok(from > 0 && body.length > 500);
    const E = load("lib/errors.ts");
    const save = async (status, code) => {
      const log = [], alerts = [];
      const error = { response: { status, data: { code, message: "Buổi học đã được cho nghỉ." } } };
      const env = {
        attendanceClassId: "c1", selectedScheduleItem: { className: "Toán 9A", startTime: "18:00" },
        attendanceDate: new Date(), attendanceNote: "", toLocalNoonISO: String, skippedMessage: String, showDone: (text) => log.push(text),
        submitOfflineAttendance: async () => { if (status) throw error; return { result: "sent", skippedStudentIds: [], excusedIds: [] }; },
        excusedText: () => "",
        setIsSavingAttendance: (v) => log.push(`saving ${v}`),
        setShowAttendanceModal: (v) => log.push(`sheet ${v}`),
        loadSchedule: async (force) => log.push(`reload ${force}`),
        Alert: { alert: (...args) => alerts.push(args) },
        isLockedRefusal: (e) => E.errorCode(e) === "ATTENDANCE_LOCKED", EXCUSED_BY_LEAVE_ONLY: "ATTENDANCE_EXCUSED_BY_LEAVE_ONLY",
        showLocked: async () => (log.push("locked"), true), askAgain: async () => "Chọn lại cho An",
        attendanceErrorMessage: E.firstServerText, errorCode: E.errorCode, console: { error() {} },
      };
      const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
      await new Function(...Object.keys(env), `${js}; return saveAttendance;`)(...Object.values(env))([{ studentId: "a", status: "present" }]);
      return { log, alerts };
    };

    const off = await save(409, "SESSION_CANCELLED");
    assert.deepEqual(off.log, ["saving true", "saving false"], "still open while the reason is shown");
    const [[title, message, buttons]] = off.alerts;
    assert.deepEqual([title, message], ["Chưa lưu được điểm danh", "Buổi học đã được cho nghỉ."]);
    assert.deepEqual(buttons.map((b) => b.text), ["Tải lại lịch"]);
    buttons[0].onPress();
    assert.deepEqual(off.log.slice(2), ["sheet false", "reload true"]);

    // Closed while saving: the sheet stays, read-only, with no second message
    const locked = await save(403, "ATTENDANCE_LOCKED");
    assert.deepEqual([locked.log, locked.alerts], [["saving true", "locked", "saving false"], []]);
    const excused = await save(400, "ATTENDANCE_EXCUSED_BY_LEAVE_ONLY");
    assert.deepEqual([excused.log, excused.alerts], [["saving true", "saving false"], [["Chưa lưu được điểm danh", "Chọn lại cho An"]]]);

    // Any other refusal keeps the sheet and what was marked
    for (const [status, code] of [[400, undefined], [404, "NOT_FOUND"], [409, "OTHER"]]) {
      const other = await save(status, code);
      assert.deepEqual(other.log, ["saving true", "saving false"]);
      assert.equal(other.alerts[0][2], undefined);
    }
    assert.deepEqual((await save(0)).log, ["saving true", "Đã lưu điểm danh Toán 9A", "sheet false", "saving false"], "saved: closed, no reload");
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

