// UXM-14: what is said when something is finished. Only what the server has
// accepted counts; nothing is said twice, nothing is sent twice.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    fileName: rel,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};
const T = load("lib/done-text.ts", { "@/lib/format/numbers": load("lib/format/numbers.ts", { "./date": load("lib/format/date.ts") }) });
const D = load("lib/stores/done-store.ts");
const S = () => D.useDoneStore.getState();
/** From `from` up to the first `to` after it. */
const part = (src, from, to) => {
  const at = src.indexOf(from);
  assert.ok(at >= 0, `missing: ${from}`);
  return src.slice(at, src.indexOf(to, at));
};

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("homework: in time with confetti, late says how late and without", () => {
  const due = new Date(2026, 11, 25, 20, 0);
  const work = { title: "Chương 1", dueDate: due };
  const after = (min) => new Date(due.getTime() + min * 60000);
  assert.deepEqual(T.handedInText(work, { status: "submitted", submittedAt: after(-5) }), {
    title: "Đã nộp bài", text: "Chương 1 đã được gửi cho giáo viên.", quiet: false,
  });
  const late = T.handedInText(work, { status: "late", submittedAt: after(130) });
  assert.deepEqual([late.title, late.quiet], ["Đã nộp bài, muộn 2 giờ", true]);
  assert.deepEqual([0, 59, 60, 1439, 1440, 3000].map((m) => T.lateText(due, after(m))), ["1 phút", "59 phút", "1 giờ", "23 giờ", "1 ngày", "2 ngày"]);
});

test("fee: amount and class, each may be missing", () => {
  assert.equal(T.feeReceived("Học phí tháng 12, lớp Toán 9A", 1500000).title, "Đã nhận học phí");
  assert.match(T.feeReceived("Học phí tháng 12, lớp Toán 9A", 1500000).text, /^1\.500\.000.₫ cho Học phí tháng 12, lớp Toán 9A\. Khoản này/);
  assert.match(T.feeReceived("Học phí tháng 12").text, /^Học phí tháng 12\. Khoản này/);
  assert.equal(T.feeReceived().text, "Khoản này nằm trong mục Học phí.");
  assert.equal(T.feeName({ title: "Học phí Toán 9A", className: "Toán 9A" }), "Học phí Toán 9A");
});

test("attendance: how many are marked", () => {
  const rows = ["present", "present", "late", null].map((status) => ({ status }));
  assert.equal(T.markedText(rows), "Đã điểm danh 3 trên 4 em");
  assert.equal(T.markedKinds(rows), "2 có mặt, 1 muộn");
  assert.equal(T.markedText(rows.slice(0, 3)), "Đã điểm danh đủ 3 em");
});

test("two fees received together are shown one after the other", () => {
  const a = D.celebrate({ title: "A" });
  const b = D.celebrate({ title: "B" });
  assert.deepEqual(S().screens.map((x) => x.title), ["A", "B"]);
  D.closeCelebration(a);
  D.addAction(a, { label: "Bài tiếp theo" }); // answered after it was closed
  assert.deepEqual(S().screens.map((x) => [x.title, x.actions]), [["B", undefined]]);
  D.closeCelebration(b);
  assert.deepEqual(S().screens, []);
});

test("small bar: a new one replaces the old and has its full time", () => {
  const real = [global.setTimeout, global.clearTimeout];
  const timers = new Map();
  let n = 0;
  global.setTimeout = (fn, ms) => (timers.set(++n, { fn, ms }), n);
  global.clearTimeout = (id) => timers.delete(id);
  try {
    D.showDone("Đã duyệt yêu cầu");
    D.showDone("Đã từ chối yêu cầu");
    assert.equal(S().bar.text, "Đã từ chối yêu cầu");
    assert.equal(timers.size, 1);
    const [{ fn, ms }] = timers.values();
    assert.ok(ms >= 2800);
    fn();
    assert.equal(S().bar, null);
  } finally {
    [global.setTimeout, global.clearTimeout] = real;
  }
});

test("attendance kept on the phone keeps its own words, without a tick", () => {
  const src = read("app/(tabs)/schedule.tsx");
  const sent = part(src, 'if (result.result === "sent")', "setShowAttendanceModal(false)");
  const [server, phone] = sent.split("      } else {\n        Alert.alert(");
  assert.ok(server.includes("showDone("));
  assert.ok(phone.includes('"Đã lưu trên máy"') && !phone.includes("showDone"));
});

test("homework: said after the server's answer; a second press sends nothing", () => {
  const src = part(read("app/assignments/[id].tsx"), "const doSubmit", "\n  };");
  assert.ok(src.indexOf("|| sending.current) return") < src.indexOf("await submitAssignment("));
  assert.ok(src.indexOf("await submitAssignment(") < src.indexOf("celebrate("));
  assert.ok(!src.slice(src.indexOf("} catch (e: any)")).includes("celebrate("));
});

test("fees: 'Đã nhận học phí' only for success; cash gets the short line", () => {
  const modal = read("components/PaymentModal.tsx");
  assert.ok(part(modal, 'if (result.kind === "success")', "return true").includes("feeReceived("));
  assert.ok(part(modal, "// CASH", "} catch").includes("showDone(CASH_NOTED)"));
  assert.ok(!part(modal, "// CASH", "} catch").includes("celebrate"));
  const page = read("app/payment-result.tsx");
  assert.equal(page.split("feeReceived(").length, 2);
  assert.ok(part(page, 'case "success":', 'case "cancelled":').includes("feeReceived("));
});

test("payment link opened again: the result stays, the show does not start over", () => {
  const page = read("app/payment-result.tsx");
  assert.ok(page.indexOf(".load(userId)") < page.indexOf("const followed ="), "what is followed is read first");
  assert.ok(page.includes("seen = !first || !followed;"));
  assert.ok(page.includes("still={state.seen}"));
});

test("admin: the handled request keeps its place until it has slid out", () => {
  const { withLeaving } = load("lib/stores/requests-store.ts", { "@/lib/approvals/requests": {}, "@/lib/errors": {} });
  const items = [{ _id: "a" }, { _id: "c" }];
  assert.deepEqual(withLeaving({ items, leaving: { item: { _id: "b" }, at: 1 } }).map((r) => r._id), ["a", "b", "c"]);
  assert.equal(withLeaving({ items, leaving: null }), items);
});

test("admin: on an error nothing slides out and nothing is said", () => {
  const src = read("app/(tabs)/admin/class-transfer.tsx");
  for (const call of ["await approveClassTransferRequest(requestId);", "await rejectClassTransferRequest(requestId);"]) {
    assert.ok(src.indexOf("await settle([requestId]", src.indexOf(call)) < src.indexOf("} catch", src.indexOf(call)), call);
  }
  const cash = part(read("app/(tabs)/admin/payments.tsx"), "const handleConfirmCash", "\n  };");
  assert.ok(cash.indexOf("if (confirming.current) return;") < cash.indexOf("api.post("));
  assert.ok(cash.indexOf("api.post(") < cash.indexOf("leave([payment])") && cash.indexOf("leave([payment])") < cash.indexOf("} catch"));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed} passed`);
})();
