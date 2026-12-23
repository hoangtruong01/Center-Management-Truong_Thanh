// lib/offline/attendance-queue.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const mobile = path.join(__dirname, "..");
const ts = require(path.join(mobile, "node_modules/typescript"));
const load = (rel, stubs) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(mobile, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};

const disk = {};
let nextResponse = null; // function(body) -> response or throws
const notified = [];
const Q = load("lib/offline/attendance-queue.ts", {
  zustand: require(path.join(mobile, "node_modules/zustand")),
  "@react-native-async-storage/async-storage": {
    default: {
      getItem: async (k) => disk[k] ?? null,
      setItem: async (k, v) => { disk[k] = v; },
      removeItem: async (k) => { delete disk[k]; },
    },
  },
  "@/lib/api": {
    __esModule: true,
    default: { post: async (url, body) => nextResponse(body) },
    isMustChangePassword: () => false,
    isNetworkError: (e) => !!e && !e.response,
  },
  "@/lib/api-compat": { postWithCompat: (ep, body, post) => post(ep, body) },
  "@/lib/errors": load("lib/errors.ts", {}),
  "@/lib/services/notification.service": {
    notificationService: { notifyAttendance: async (p) => { notified.push(p.studentId); } },
  },
});

const store = Q.useOfflineAttendanceStore;
const payload = (classId) => ({
  classId, className: "Toán 9A", date: "2026-12-23T05:00:00.000Z", startTime: "18:00",
  records: [{ studentId: "s1", status: "present" }, { studentId: "s2", status: "absent" }],
  studentNames: { s1: "An", s2: "Bình" },
});
const err = (status, message) => Object.assign(new Error("x"), { response: { status, data: { message } } });

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.stack); process.exitCode = 1; }
};

(async () => {
  await store.getState().load("t1");

  await test("online save returns skipped students, no notification for them", async () => {
    nextResponse = () => ({ data: { skippedStudentIds: ["s2"] } });
    notified.length = 0;
    const r = await store.getState().submit(payload("c1"));
    assert.deepEqual(r, { result: "sent", skippedStudentIds: ["s2"] });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(notified, ["s1"]);
  });

  await test("old server without skippedStudentIds", async () => {
    nextResponse = () => ({ data: { ok: true } });
    const r = await store.getState().submit(payload("c1"));
    assert.deepEqual(r, { result: "sent", skippedStudentIds: [] });
  });

  await test("offline -> queued; flush with skipped keeps a notice, not resent", async () => {
    nextResponse = () => { throw new Error("Network Error"); };
    const r = await store.getState().submit(payload("c2"));
    assert.deepEqual(r, { result: "queued" });
    nextResponse = () => ({ data: { skippedStudentIds: ["s1"] } });
    notified.length = 0;
    const f = await store.getState().flush();
    assert.deepEqual(f, { sent: 1, remaining: 0 });
    const item = store.getState().items.find((i) => i.classId === "c2");
    assert.ok(item.sentNotice.includes("1 học sinh không thuộc lớp"));
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(notified, ["s2"]);
    // next flush does not send it again
    let calls = 0;
    nextResponse = () => { calls++; return { data: {} }; };
    await store.getState().flush();
    assert.equal(calls, 0);
    assert.equal(store.getState().findPending("c2", "2026-12-23T05:00:00.000Z", "18:00"), undefined);
    await store.getState().remove(item.key);
  });

  await test("queued item answered 404 is marked failed with explanation, not retried", async () => {
    nextResponse = () => { throw new Error("Network Error"); };
    await store.getState().submit(payload("c3"));
    nextResponse = () => { throw err(404, "Không tìm thấy dữ liệu"); };
    const f = await store.getState().flush();
    assert.deepEqual(f, { sent: 0, remaining: 0 });
    const item = store.getState().items.find((i) => i.classId === "c3");
    assert.ok(item.failedMessage.startsWith("Bạn không có quyền điểm danh buổi này"));
    let calls = 0;
    nextResponse = () => { calls++; return { data: {} }; };
    await store.getState().flush();
    assert.equal(calls, 0);
  });

  await test("online 404 / 400 messages", () => {
    assert.ok(Q.attendanceErrorMessage(err(404, "Không tìm thấy dữ liệu")).startsWith("Bạn không có quyền"));
    // English class-validator text → the Vietnamese fallback, never shown as is
    assert.equal(Q.attendanceErrorMessage(err(400, ["note must be shorter than or equal to 2000 characters"])), "Máy chủ từ chối lưu điểm danh.");
  });

  await test("serverMessage: first Vietnamese message; English or missing → fallback (no axios text)", () => {
    assert.equal(Q.serverMessage(err(400, ["Ghi chú tối đa 2000 ký tự", "Lớp không hợp lệ"])), "Ghi chú tối đa 2000 ký tự");
    assert.equal(Q.serverMessage(err(400, "  Lớp đã đóng  ")), "Lớp đã đóng");
    assert.equal(Q.serverMessage(err(403, "Forbidden resource"), "Không lưu được"), "Không lưu được");
    const axiosLike = Object.assign(new Error("Request failed with status code 400"), { response: { status: 400, data: {} } });
    assert.equal(Q.serverMessage(axiosLike), "Máy chủ từ chối lưu điểm danh.");
  });

  console.log(`${passed} passed`);
})();
