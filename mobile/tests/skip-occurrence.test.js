// Admin "Nghỉ buổi này" (POST /sessions/skip-occurrence) and "Khôi phục buổi"
// (PATCH /sessions/:id {status:"approved"}) on a fixed timetable slot.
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
const S = load("lib/schedule/skip-occurrence.ts", { "./cancelled-slots": C });
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const day = new Date(2026, 11, 25); // Fri 25/12/2026 local
const at = (h, m) => new Date(2026, 11, 25, h, m);

test("reason: required, trimmed, max 200", () => {
  assert.equal(S.skipReasonError(""), S.MSG_REASON_REQUIRED);
  assert.equal(S.skipReasonError("   "), S.MSG_REASON_REQUIRED);
  assert.equal(S.skipReasonError(undefined), S.MSG_REASON_REQUIRED);
  assert.equal(S.skipReasonError("Nghỉ lễ"), null);
  assert.equal(S.skipReasonError(" " + "a".repeat(200) + " "), null);
  assert.equal(S.skipReasonError("a".repeat(201)), S.MSG_REASON_TOO_LONG);
  assert.equal(S.SKIP_REASON_MAX, 200);
});

test("body: VN local date, HH:mm, trimmed reason, only DTO fields", () => {
  const body = S.skipOccurrenceBody({ classId: "c1", date: new Date(2026, 0, 5, 23, 30), startTime: "8:0", reason: "  GV ốm " });
  assert.deepStrictEqual(body, { classId: "c1", date: "2026-01-05", startTime: "08:00", reason: "GV ốm" });
  assert.deepStrictEqual(S.RESTORE_BODY, { status: "approved" });
});

const fixed = { startTime: "18:00" };
const cancelled = { startTime: "18:00", isCancelledSlot: true, cancelledSessionId: "s1" };

test("skip: admin, fixed slot, not cancelled, before start", () => {
  assert.equal(S.canSkipSlot(true, fixed, day, at(17, 59)), true);
  assert.equal(S.canSkipSlot(true, fixed, day, at(18, 0)), false, "started");
  assert.equal(S.canSkipSlot(true, fixed, day, at(19, 0)), false, "past");
  assert.equal(S.canSkipSlot(false, fixed, day, at(9, 0)), false, "not admin");
  assert.equal(S.canSkipSlot(true, { ...fixed, isIrregular: true }, day, at(9, 0)), false, "makeup/exam");
  assert.equal(S.canSkipSlot(true, cancelled, day, at(9, 0)), false, "already cancelled");
  assert.equal(S.canSkipSlot(true, null, day, at(9, 0)), false);
  assert.equal(S.canSkipSlot(true, { startTime: "?" }, day, at(9, 0)), false, "bad time");
});

test("restore: cancelled slot with id, before start", () => {
  assert.equal(S.canRestoreSlot(true, cancelled, day, at(9, 0)), true);
  assert.equal(S.canRestoreSlot(true, cancelled, day, at(18, 30)), false, "started");
  assert.equal(S.canRestoreSlot(false, cancelled, day, at(9, 0)), false);
  assert.equal(S.canRestoreSlot(true, { ...cancelled, cancelledSessionId: undefined }, day, at(9, 0)), false);
  assert.equal(S.canRestoreSlot(true, { ...cancelled, isIrregular: true }, day, at(9, 0)), false);
  assert.equal(S.canRestoreSlot(true, fixed, day, at(9, 0)), false);
});

test("cancelled session id index keys by class + local day + start", () => {
  const idx = C.cancelledSessionIdIndex([
    { _id: "s1", classId: { _id: "c1" }, startTime: at(18, 0).toISOString(), status: "cancelled" },
    { _id: "s2", classId: "c2", startTime: at(8, 0).toISOString(), status: "approved" },
    { classId: "c3", startTime: at(9, 0).toISOString(), status: "cancelled" }, // no id
  ]);
  assert.equal(idx.size, 1);
  assert.equal(idx.get(C.slotKey("c1", day, "18:00")), "s1");
});

test("screen: routes, force refresh, BE message, admin builder sets id", () => {
  const src = read("app/(tabs)/schedule.tsx");
  assert.match(src, /api\.post\(\s*"\/sessions\/skip-occurrence"/);
  assert.match(src, /api\.patch\(`\/sessions\/\$\{id\}`, RESTORE_BODY\)/);
  assert.match(src, /friendlyError\(error, "Không cho nghỉ được buổi này"\)/);
  assert.match(src, /friendlyError\(error, "Không khôi phục được buổi học"\)/);
  assert.equal((src.match(/await loadSchedule\(true\);/g) || []).length >= 2, true, "force past week cache");
  assert.match(src, /cancelledSessionId: cancelledIdIndex\.get\(/);
  assert.match(src, /canSkip=\{canSkipSlot\(isAdmin, selectedScheduleItem, selectedDate\)\}/);
  assert.match(src, /canRestore=\{canRestoreSlot\(isAdmin, selectedScheduleItem, selectedDate\)\}/);
});

test("modal: notice text, 200 limit, buttons", () => {
  const src = read("components/schedule/ClassDetailModal.tsx");
  assert.equal(S.SKIP_NOTICE, "Học sinh, phụ huynh và giáo viên sẽ nhận thông báo");
  assert.match(src, /\{SKIP_NOTICE\}/);
  assert.match(src, /maxLength=\{SKIP_REASON_MAX\}/);
  assert.match(src, /Nghỉ buổi này/);
  assert.match(src, /Khôi phục buổi/);
  assert.match(src, /Cho nghỉ/);
});

test("payments-list comment matches BE from/to/limit", () => {
  const src = read("lib/admin/payments-list.ts");
  assert.doesNotMatch(src, /takes no query params/);
  assert.match(src, /from\/to\/limit/);
});

console.log(`${passed} passed`);
