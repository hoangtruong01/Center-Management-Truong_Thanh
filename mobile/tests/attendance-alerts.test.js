// lib/attendance/alerts.ts: "Cảnh báo vắng" (GET /attendance/alerts, /attendance/class-summary, BE b187929).
// Run from mobile/: npm run test:unit
process.env.TZ = "America/New_York"; // dates must still come out in Vietnam time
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
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : n === "@/lib/theme/colors" ? load("lib/theme/colors.ts") : require(n)), mod, mod.exports);
  return mod.exports;
};

const calls = [];
let reply = { data: {} };
const api = {
  get: async (url, config) => {
    calls.push({ url, params: config && config.params });
    if (reply instanceof Error) throw reply;
    return reply;
  },
};
const E = load("lib/errors.ts");
const D = load("lib/format/date.ts");
const A = load("lib/attendance/alerts.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/errors": E,
  "@/lib/format/date": D,
});

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const raw = (over = {}) => ({
  studentId: "s1",
  studentName: "Nguyễn Văn An",
  studentCode: "HS0123",
  classId: "c1",
  className: "Toán 9A",
  branchId: "b1",
  reasons: ["consecutive", "rate"],
  consecutiveAbsences: 3,
  lastAbsentAt: "2026-12-18T01:00:00.000Z",
  absent: 4,
  total: 16,
  absentRate: 25,
  attendanceRate: 75,
  ...over,
});
const httpError = (status, data = {}) => Object.assign(new Error(`Request failed with status code ${status}`), {
  isAxiosError: true,
  response: { status, data },
});

test("parentPhone: no key (teacher) → undefined; null or '' (admin, none on file) → null", () => {
  const teacherRow = raw();
  assert.equal("parentPhone" in A.normalizeItem(teacherRow), false);
  assert.equal(A.normalizeItem(raw({ parentPhone: null })).parentPhone, null);
  assert.equal(A.normalizeItem(raw({ parentPhone: "  " })).parentPhone, null);
  assert.equal(A.normalizeItem(raw({ parentPhone: "0912345678" })).parentPhone, "0912345678");
});

test("who sees the call button: admin with a number only; teacher never, even if a number leaks", () => {
  const withPhone = A.normalizeItem(raw({ parentPhone: "0912345678" }));
  const noPhone = A.normalizeItem(raw({ parentPhone: null }));
  const teacherRow = A.normalizeItem(raw());
  assert.equal(A.phoneAction("admin", withPhone), "call");
  assert.equal(A.phoneAction("admin", noPhone), "noPhone");
  assert.equal(A.phoneAction("admin", teacherRow), "noPhone");
  assert.equal(A.phoneAction("teacher", teacherRow), "teacher");
  assert.equal(A.phoneAction("teacher", withPhone), "teacher");
  assert.equal(A.phoneOf(teacherRow), null);
});

test("order: consecutive first, then absent rate, then latest absence; ties keep server order", () => {
  const items = [
    raw({ studentId: "rateHigh", reasons: ["rate"], absentRate: 40 }),
    raw({ studentId: "consLow", reasons: ["consecutive"], absentRate: 18.2 }),
    raw({ studentId: "consHigh", reasons: ["consecutive", "rate"], absentRate: 30 }),
    raw({ studentId: "rateOld", reasons: ["rate"], absentRate: 22, lastAbsentAt: "2026-12-01T01:00:00Z" }),
    raw({ studentId: "rateNew", reasons: ["rate"], absentRate: 22, lastAbsentAt: "2026-12-10T01:00:00Z" }),
    raw({ studentId: "tieA", reasons: ["rate"], absentRate: 20, lastAbsentAt: null }),
    raw({ studentId: "tieB", reasons: ["rate"], absentRate: 20, lastAbsentAt: null }),
  ].map(A.normalizeItem);
  assert.deepEqual(
    A.sortAlerts(items).map((i) => i.studentId),
    ["consHigh", "consLow", "rateHigh", "rateNew", "rateOld", "tieA", "tieB"],
  );
});

test("total and byClass come from the server (counted before the limit), not from items", () => {
  const d = A.normalizeAlerts({
    windowDays: 30,
    thresholds: { consecutiveAbsences: 3, absentRatePercent: 20, minAbsences: 2 },
    total: 7,
    byClass: [
      { classId: "c2", className: "Anh 8B", count: 4 },
      { classId: "c1", className: "Toán 9A", count: 3 },
      { classId: "c3", className: "Lý 7", count: 0 },
    ],
    items: [raw()],
  });
  assert.equal(d.total, 7);
  assert.equal(d.items.length, 1);
  assert.equal(A.countForClass(d.byClass, "c2"), 4);
  assert.equal(A.countForClass(d.byClass, "c3"), 0);
  assert.equal(A.countForClass(d.byClass, "zz"), 0);
  assert.equal(d.byClass.length, 2);
  assert.equal(A.ruleText(d), "Vắng 3 buổi liền hoặc vắng ≥20% trong 30 ngày");
});

test("missing or odd payload: no crash, total falls back to the rows", () => {
  const d = A.normalizeAlerts(null);
  assert.equal(d.total, 0);
  assert.deepEqual(d.items, []);
  assert.equal(d.windowDays, 30);
  const e = A.normalizeAlerts({ items: [raw(), null] });
  assert.equal(e.total, 1);
});

test("labels: reason chips, absent rate with a comma, detail line in Vietnam time", () => {
  const i = A.normalizeItem(raw({ absentRate: 18.2 }));
  assert.deepEqual(A.reasonChips(i).map((c) => c.label), ["Vắng 3 buổi liền", "Vắng 18,2%"]);
  assert.equal(A.reasonChips(A.normalizeItem(raw({ reasons: ["rate"], absentRate: 25 })))[0].label, "Vắng 25%");
  // 2026-12-17 20:00 in New York is already 18/12 in Vietnam.
  assert.equal(A.detailLine(A.normalizeItem(raw({ lastAbsentAt: "2026-12-18T01:00:00Z" }))), "Vắng 4/16 buổi · Lần vắng gần nhất 18/12/2026");
  assert.equal(A.detailLine(A.normalizeItem(raw({ lastAbsentAt: null }))), "Vắng 4/16 buổi");
  assert.equal(A.studentLabel(A.normalizeItem(raw({ studentName: "" }))), "Học sinh chưa có tên");
  assert.equal(A.classLabel(""), "Lớp không còn trong danh sách");
});

test("count wording: 'trường hợp' (a student at risk in 2 classes is 2 cases)", () => {
  assert.equal(A.casesText(7), "7 trường hợp");
  assert.equal(A.NO_CASES, "Không có trường hợp cần chú ý");
  assert.equal(A.CASE_NOTE, "Mỗi trường hợp là một học sinh ở một lớp");
});

test("over the limit: 'Đang hiện 200/{total} dòng đầu' (+ 'Chọn từng lớp' on all classes)", () => {
  assert.equal(A.truncationNote(150, 150, false), null);
  assert.equal(A.truncationNote(260, 200, false), "Đang hiện 200/260 dòng đầu. Chọn từng lớp để xem đủ.");
  assert.equal(A.truncationNote(260, 200, true), "Đang hiện 200/260 dòng đầu.");
});

test("rate colours 90/80, null → '—' and grey", () => {
  assert.equal(A.rateBand(90), "good");
  assert.equal(A.rateBand(89), "warn");
  assert.equal(A.rateBand(80), "warn");
  assert.equal(A.rateBand(79), "bad");
  assert.equal(A.rateBand(0), "bad");
  assert.equal(A.rateBand(null), "none");
  assert.equal(A.rateText(87), "87%");
  assert.equal(A.rateText(null), "—");
  const m = A.normalizeSummary({ items: [{ classId: "c1", className: "Toán", sessions: 0, students: 5, rate: null }, { classId: "c2", rate: 92 }, {}] });
  assert.equal(m.size, 2);
  assert.equal(m.get("c1").rate, null);
  assert.equal(m.get("c2").rate, 92);
});

test("phone: shown grouped, dialled as digits", () => {
  assert.equal(A.formatPhone("0912345678"), "0912 345 678");
  assert.equal(A.formatPhone("0912.345.678"), "0912 345 678");
  assert.equal(A.formatPhone("+84 912 345 678"), "+84 912 345 678");
  assert.equal(A.telUrl("0912 345 678"), "tel:0912345678");
  assert.equal(A.telUrl("+84 912-345-678"), "tel:+84912345678");
});

test("errors: 404 without code and without classId = older server (hide)", () => {
  assert.deepEqual(A.alertsFailure(httpError(404, { message: "Cannot GET /attendance/alerts" }), false, "x"), { kind: "unavailable" });
});

test("errors: 404 with classId = class gone or not taught (approved text)", () => {
  const f = A.alertsFailure(httpError(404, { code: "NOT_FOUND", message: "Không tìm thấy dữ liệu" }), true, "x");
  assert.equal(f.kind, "notFound");
  assert.equal(f.message, "Không tìm thấy lớp hoặc bạn không có quyền xem lớp này.");
});

test("errors: 404 NOT_FOUND without classId is an error, not 'older server'", () => {
  const f = A.alertsFailure(httpError(404, { code: "NOT_FOUND", message: "Không tìm thấy dữ liệu" }), false, "x");
  assert.equal(f.kind, "error");
});

test("errors: bad branch (403) shows the server text; offline is flagged", () => {
  const f = A.alertsFailure(httpError(403, { statusCode: 403, message: "Chi nhánh không hợp lệ" }), false, "x");
  assert.equal(f.kind, "error");
  assert.equal(f.message, "Chi nhánh không hợp lệ");
  assert.equal(f.offline, false);
  const net = Object.assign(new Error("Network Error"), { isAxiosError: true, request: {} });
  const g = A.alertsFailure(net, false, "x");
  assert.equal(g.offline, true);
  assert.equal(g.message, E.MSG_OFFLINE);
});

test("API: 'Tất cả' sends no branchId; list asks 200, card asks 1; class-summary without dates", async () => {
  calls.length = 0;
  reply = { data: { total: 0, byClass: [], items: [] } };
  await A.fetchAlerts({ branchId: null });
  await A.fetchAlerts({ branchId: "b1", limit: A.SUMMARY_LIMIT });
  await A.fetchAlerts({ classId: "c1" });
  await A.fetchClassSummary({ branchId: null });
  assert.deepEqual(calls[0], { url: "/attendance/alerts", params: { limit: 200 } });
  assert.deepEqual(calls[1], { url: "/attendance/alerts", params: { branchId: "b1", limit: 1 } });
  assert.deepEqual(calls[2], { url: "/attendance/alerts", params: { classId: "c1", limit: 200 } });
  assert.deepEqual(calls[3], { url: "/attendance/class-summary", params: {} });
});

(async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed++;
      console.log("ok  ", name);
    } catch (e) {
      console.log("FAIL", name, "\n   ", e.message);
      process.exitCode = 1;
    }
  }
  console.log(`${passed} passed`);
})();
