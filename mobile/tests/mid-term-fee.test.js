// FIN-05.MOB, ACC-06.MOB (admin): fees on joining and leaving — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ts = require("typescript");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

let answer;
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  if (id === "@/lib/api") return "fake-api";
  if (id.startsWith("@/")) return resolve.call(this, path.join(ROOT, `${id.slice(2)}.ts`), ...rest);
  return resolve.call(this, id, ...rest);
};
const api = { get: async (...a) => answer(...a), patch: async (...a) => answer(...a) };
require.cache["fake-api"] = { id: "fake-api", filename: "fake-api", loaded: true, exports: { __esModule: true, default: api } };
Module._extensions[".ts"] = (m, file) =>
  m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
const F = require("../lib/classes/fee-policy.ts");
const C = require("../lib/learning/change.ts");
const flat = (s) => s.replace(/\u00a0/g, " ");
const refuse = (status, data) => Object.assign(new Error("x"), { response: { status, data } });

test("policy: missing means full; an older server (404) has no preview", async () => {
  assert.equal(F.feePolicyOf(undefined), "full");
  assert.equal(F.feePolicyOf("none"), "none");
  answer = () => { throw refuse(404); };
  assert.equal(await F.fetchFeePreview("c", "s"), null);
  answer = () => { throw refuse(500); };
  await assert.rejects(F.fetchFeePreview("c", "s"));
  let asked;
  answer = (url, opts) => { asked = [url, opts.params]; return { data: {} }; };
  await F.fetchFeePreview("c", "s", "none");
  assert.deepEqual(asked, ["/classes/c/students/s/fee-preview", { policy: "none" }]);
});

test("new fee: due date, moved due date, lessons left, scholarship", () => {
  const c = { title: "T1", dueDate: "2027-01-20", remainingSessions: 5, totalSessions: 8, finalAmount: 937000 };
  assert.equal(F.newChargeText(c, "by_remaining_sessions"), "Hạn 20/01/2027. Thu 5/8 buổi còn lại");
  assert.equal(F.newChargeText(c, "full"), "Hạn 20/01/2027");
  assert.match(F.newChargeText({ ...c, dueDateShifted: true }, "full"), /đã qua nên lùi 7 ngày/);
  assert.match(flat(F.newChargeText({ ...c, discountAmount: 100000 }, "full")), /Đã trừ học bổng 100\.000 ₫/);
  assert.equal(F.newChargeText({ ...c, skipped: true }, "none"), "Không tạo khoản thu");
  assert.equal(flat(F.addedText({ createdCount: 2, total: 2437000 })), "Đã thêm học sinh vào lớp và tạo 2 khoản thu, tổng 2.437.000 ₫.");
  assert.equal(F.addedText(undefined), "Đã thêm học sinh vào lớp");
});

test("a field the server does not know is left out once; any other refusal is passed on", async () => {
  const sent = [];
  const old = async (b) => { sent.push(b); if ("feePolicy" in b) throw refuse(400, { message: ["property feePolicy should not exist"] }); return "ok"; };
  assert.deepEqual(await F.sendWithPolicy("feePolicy", { studentId: "s", feePolicy: "none" }, old), { result: "ok", dropped: true });
  assert.deepEqual(sent, [{ studentId: "s", feePolicy: "none" }, { studentId: "s" }]);
  for (const e of [refuse(400, { message: ["Lớp đã đủ học sinh"] }), refuse(409, {}), new Error("Network Error")])
    await assert.rejects(F.sendWithPolicy("feePolicy", { feePolicy: "none" }, async () => { throw e; }), (x) => x === e);
});

const dec = { studentPaymentRequestId: "d", title: "T12", finalAmount: 1500000, allowedActions: ["keep", "cancel"], defaultAction: "keep", amounts: { keep: 1500000, cancel: 0 } };
const jan = { studentPaymentRequestId: "j", title: "T1", finalAmount: 1500000, allowedActions: ["keep", "by_sessions", "cancel"], defaultAction: "keep", amounts: { keep: 1500000, by_sessions: 562000, cancel: 0 } };
const feb = { studentPaymentRequestId: "f", title: "T2", finalAmount: 1500000, allowedActions: ["cancel"], defaultAction: "cancel", amounts: { cancel: 0 } };
const preview = { blocked: false, remainingTotal: 3000000, classes: [{ classId: "1", className: "Toán", unpaid: [dec, jan] }, { classId: "2", className: "Anh", unpaid: [feb] }] };

test("left to pay follows the choices; a choice no longer allowed falls back", () => {
  assert.equal(C.leftToPay(preview, {}), preview.remainingTotal);
  assert.equal(C.leftToPay(preview, { j: "by_sessions" }), 2062000);
  assert.equal(C.leftToPay(preview, { j: "cancel", d: "cancel" }), 0);
  assert.equal(C.actionOf(feb, { f: "keep" }), "cancel");
});

const form = { status: "paused", from: "2027-01-13", back: "2027-03-01", reason: "schedule", note: "" };
test("form: what is needed for each status", () => {
  const check = (change) => Object.keys(C.checkForm({ ...form, ...change }, "2027-01-13"));
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ from: "2027-01-14" }), ["from"]);
  assert.deepEqual(check({ back: "" }), ["back"]);
  assert.deepEqual(check({ back: "2027-01-13" }), ["back"]);
  assert.deepEqual(check({ reason: "" }), ["reason"]);
  assert.deepEqual(check({ reason: "other", note: " abcd " }), ["note"]);
  assert.deepEqual(check({ status: "left", back: "" }), []);
  assert.deepEqual(check({ status: "graduated", back: "", reason: "" }), []);
});

test("body: only the fields of that status, every fee with its choice", () => {
  assert.deepEqual(C.changeBody(form, preview, { j: "by_sessions" }), {
    status: "paused", effectiveAt: "2027-01-13", expectedReturnAt: "2027-03-01", reason: "schedule",
    // The amount owed now, also when less will be left
    charges: [
      { studentPaymentRequestId: "d", action: "keep", expectedAmount: 1500000 },
      { studentPaymentRequestId: "j", action: "by_sessions", expectedAmount: 1500000 },
      { studentPaymentRequestId: "f", action: "cancel", expectedAmount: 1500000 },
    ],
  });
  assert.deepEqual(C.changeBody({ ...form, status: "graduated", note: "x" }, { ...preview, classes: [] }, {}), { status: "graduated", effectiveAt: "2027-01-13", charges: [] });
});

test("refusals: fees changed, cash waiting, no network", () => {
  assert.match(C.changeProblem(refuse(409, { code: "CHARGE_CHANGED" })), /vừa thay đổi/);
  assert.equal(C.changeProblem(refuse(409, { code: "CHARGE_CASH_PENDING" })), C.CASH_PENDING);
  assert.match(C.changeProblem(Object.assign(new Error("Network Error"), { isAxiosError: true })), /kiểm tra mạng/);
  const src = read("components/learning/ChangeLearning.tsx");
  assert.match(src, /setProblem\(changeProblem\(error\)\);[\s\S]{0,120}await reload\(\);/);
  assert.match(src, /if \(!ready \|\| inFlight\.current\) return;/);
  assert.match(src, /ready = !!preview && !preview\.blocked && !loading && !failed/);
});

test("codes of the server: action gone, not in the class, day not possible", async () => {
  assert.match(C.changeProblem(refuse(400, { code: "CHARGE_ACTION_INVALID", message: "x" })), /không còn dùng được/);
  assert.match(C.changeProblem(refuse(409, { code: "STUDENT_NOT_IN_CLASS", message: "x" })), /không còn trong lớp/);
  const day = refuse(400, { code: "LEAVE_DATE_INVALID", message: "Ngày rời lớp không được trước ngày vào lớp." });
  assert.equal(C.changeProblem(day), "Ngày rời lớp không được trước ngày vào lớp.");
  assert.match(C.changeProblem(refuse(400, { code: "LEAVE_DATE_INVALID", message: "bad date" })), /chọn ngày khác|Ngày/);
  // Shown at the day, without a "Thử lại" that cannot help
  answer = () => { throw day; };
  assert.deepEqual(await C.fetchLeavePreview("u", "2020-01-01"), { preview: null, dateProblem: C.changeProblem(day) });
  answer = () => { throw refuse(500); };
  await assert.rejects(C.fetchLeavePreview("u", "2027-01-01"));
});

test("history: the note takes the place of \"Lý do khác\"", () => {
  assert.equal(C.whyText({ reason: "other", note: "Chuyển sang tự học" }), "Lý do: Chuyển sang tự học");
  assert.equal(C.whyText({ reason: "schedule", note: "Ôn thi" }), "Lý do: Trùng lịch học chính khoá · Ôn thi");
  assert.equal(C.whyText({ reason: "other" }), "Lý do: Lý do khác");
  assert.equal(C.whyText({}), "");
});

test("months later: end of month, turn of the year", () => {
  assert.equal(C.monthsLater("2027-01-13", 1), "2027-02-13");
  assert.equal(C.monthsLater("2027-01-31", 1), "2027-02-28");
  assert.equal(C.monthsLater("2026-11-30", 3), "2027-02-28");
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
