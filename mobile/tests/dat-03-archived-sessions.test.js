// DAT-03.MOB: the admin sees the archived sessions and restores them.
// Run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
  return mod.exports;
};

const http = (status, data) => ({ response: { status, data } });
const calls = [];
let onGet, onPost;
const api = {
  get: async (url, config) => { calls.push({ method: "GET", url, params: config?.params }); return { data: await onGet() }; },
  post: async (url, body) => { calls.push({ method: "POST", url, body }); return { data: await onPost() }; },
};
const A = load("lib/archive/archived-sessions.ts", {
  "@/lib/api": { default: api, __esModule: true },
  "@/lib/errors": load("lib/errors.ts"),
  "@/lib/format/date": load("lib/format/date.ts"),
});
let alerts = [];
const Dialog = load("lib/archive/confirm-restore-session.ts", {
  "react-native": { Alert: { alert: (title, message, buttons) => alerts.push({ title, message, buttons }) } },
});
const store = A.useArchivedSessionsStore;

const makeup = {
  _id: "s1", type: "makeup", classId: { _id: "c1", name: "Toán 9A" },
  startTime: "2026-12-26T11:00:00.000Z", endTime: "2026-12-26T12:30:00.000Z",
  archivedAt: "2026-12-26T18:00:00.000Z", archiveReason: "Trùng lịch",
};
const exam = {
  _id: "s2", type: "exam", classId: null, title: "Kiểm tra giữa kỳ",
  startTime: "2026-12-20T01:00:00.000Z", endTime: "2026-12-20T02:00:00.000Z",
  archivedAt: "2026-12-27T02:00:00.000Z",
};
const reset = (list = [makeup, exam]) => {
  store.setState(store.getInitialState(), true);
  calls.length = 0; alerts = [];
  onGet = async () => list;
  onPost = async () => ({ restored: true });
};
const ids = () => store.getState().items?.map((i) => i._id);

/** Opens the question for one session and presses "Khôi phục". */
const restore = async (id, press = "Khôi phục") => {
  const item = store.getState().items.find((i) => i._id === id);
  const busy = [];
  const done = [];
  Dialog.confirmRestoreSession(item, {
    restore: store.getState().restore,
    setBusy: (b) => busy.push(b),
    onDone: (m) => done.push(m),
  });
  const question = alerts.shift();
  await question.buttons.find((b) => b.text === press).onPress?.();
  return { question, busy, done, after: alerts };
};

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("asks the server for archived sessions only, over all time", async () => {
    reset();
    await store.getState().load();
    assert.deepEqual(calls, [{ method: "GET", url: "/sessions/schedule", params: {
      startDate: "2000-01-01T00:00:00.000Z", endDate: "2100-01-01T00:00:00.000Z", archivedOnly: "true",
    } }]);
  });

  await test("a row says class, kind, day and time, archive day and reason; last archived first", async () => {
    reset();
    await store.getState().load();
    assert.deepEqual(store.getState().items, [
      { _id: "s2", name: "Kiểm tra giữa kỳ · Kiểm tra", detail: "Chủ nhật, 20/12/2026 · 08:00 – 09:00", archivedText: "Lưu trữ ngày 27/12/2026" },
      // archived at 01:00 on the 27th in Vietnam, still the 26th in UTC
      { _id: "s1", name: "Toán 9A · Học bù", detail: "Thứ Bảy, 26/12/2026 · 18:00 – 19:30", archivedText: "Lưu trữ ngày 27/12/2026 · Trùng lịch" },
    ]);
  });

  await test("a server without archivedOnly: normal sessions are never listed as archived", async () => {
    reset([{ ...makeup, archivedAt: undefined }, { ...exam, archivedAt: null }]);
    await store.getState().load();
    assert.deepEqual(ids(), []);
    assert.deepEqual(A.toArchivedSessions({ message: "?" }), []);
  });

  await test("no number before the first answer; a failed reload keeps the list and says why", async () => {
    reset();
    onGet = async () => { throw { isAxiosError: true, message: "Network Error" }; };
    await store.getState().load();
    assert.equal(store.getState().items, null);
    assert.match(store.getState().error, /Không kết nối được máy chủ/);
    onGet = async () => [makeup];
    await store.getState().load();
    assert.equal(store.getState().error, null);
    onGet = async () => { throw http(400, { message: "x must be a string" }); };
    await store.getState().load();
    assert.deepEqual(ids(), ["s1"]);
    assert.equal(store.getState().error, A.LOAD_ERROR);
    assert.equal(store.getState().loading, false);
  });

  await test("asks first; 'Để sau' sends nothing", async () => {
    reset();
    await store.getState().load();
    const { question, done } = await restore("s1", "Để sau");
    assert.equal(question.title, "Khôi phục buổi học?");
    assert.ok(question.message.startsWith("Toán 9A · Học bù\nThứ Bảy, 26/12/2026 · 18:00 – 19:30\n\n"));
    assert.match(question.message, /Điểm danh của buổi được tính lại\.$/);
    assert.deepEqual(question.buttons.map((b) => b.text), ["Để sau", "Khôi phục"]);
    assert.deepEqual(done, []);
    assert.ok(!calls.some((c) => c.method === "POST"));
  });

  await test("restored: one request, leaves the list, says so", async () => {
    reset();
    await store.getState().load();
    const { busy, done, after } = await restore("s1");
    assert.deepEqual(calls.filter((c) => c.method === "POST"), [{ method: "POST", url: "/sessions/s1/restore", body: undefined }]);
    assert.deepEqual(done, ["Đã khôi phục Toán 9A · Học bù."]);
    assert.deepEqual(ids(), ["s2"]);
    assert.deepEqual(busy, [true, false]);
    assert.deepEqual(after, []);
  });

  await test("NOT_ARCHIVED: someone else restored it, leaves the list", async () => {
    reset();
    await store.getState().load();
    onPost = async () => { throw http(409, { code: "NOT_ARCHIVED", message: "Bản ghi không ở trạng thái lưu trữ" }); };
    const { done, after } = await restore("s1");
    assert.deepEqual(done, ["Toán 9A · Học bù đã được khôi phục trước đó."]);
    assert.deepEqual(ids(), ["s2"]);
    assert.deepEqual(after, []);
  });

  const refusals = [
    ["slot taken", http(409, { code: "SESSION_SLOT_TAKEN", message: "Khung giờ này của lớp đã có buổi học khác" }), "Khung giờ này của lớp đã có buổi học khác"],
    ["class still archived", http(409, { code: "RECORD_ARCHIVED", message: "Lớp học đang được lưu trữ. Hãy khôi phục trước." }), "Lớp học đang được lưu trữ. Hãy khôi phục trước."],
    ["teacher busy", http(409, { code: "TEACHER_CONFLICT", message: "Giáo viên đã có lịch: Lý 8B 18:00–19:30 ngày 26/12/2026" }), "Giáo viên đã có lịch: Lý 8B 18:00–19:30 ngày 26/12/2026"],
    ["no network", { isAxiosError: true, message: "Network Error" }, "Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại."],
    ["server without the route", http(404, { message: "Cannot POST /sessions/s1/restore" }), "Không thực hiện được, vui lòng thử lại."],
  ];
  for (const [name, error, text] of refusals) {
    await test(`refused (${name}): shows the reason with only 'Đóng', the session stays in the list`, async () => {
      reset();
      await store.getState().load();
      onPost = async () => { throw error; };
      const { busy, done, after } = await restore("s1");
      assert.equal(after.length, 1);
      assert.equal(after[0].title, "Chưa khôi phục được");
      assert.ok(after[0].message.endsWith(`\n\n${text}`), after[0].message);
      assert.deepEqual(after[0].buttons.map((b) => b.text), ["Đóng"]);
      assert.deepEqual(done, []);
      assert.deepEqual(ids(), ["s2", "s1"]);
      assert.deepEqual(busy, [true, false]);
    });
  }

  await test("a slow older load does not bring back a restored session", async () => {
    reset();
    await store.getState().load();
    let answer;
    onGet = () => new Promise((resolve) => { answer = () => resolve([makeup, exam]); });
    const slow = store.getState().load();
    await restore("s1");
    answer();
    await slow;
    assert.deepEqual(ids(), ["s2"]);
    assert.equal(store.getState().loading, false);
  });

  await test("only the admin's timetable has the filter; restoring loads the timetable again; logout clears the list", () => {
    const screen = read("app/(tabs)/schedule.tsx");
    const admin = screen.indexOf("  // Admin View\n  if (isAdmin && showArchived) {");
    assert.ok(admin > 0);
    assert.ok(screen.indexOf("<ArchivedSessionsView") > admin);
    assert.ok(screen.indexOf("<ArchiveFilter") > screen.indexOf("  if (isAdmin) {\n    return (", admin));
    assert.equal(screen.split("<ArchiveFilter").length, 2);
    assert.match(screen, /onRestored=\{\(\) => void loadSchedule\(true\)\}/);
    assert.match(screen, /if \(isAdmin\) \{\n\s+fetchBranches\(\);[^}]*\}\);\n\s+void loadArchived\(\);\n\s+\}/);
    for (const other of ["TeacherScheduleView", "StudentScheduleView"])
      assert.ok(!/archive/i.test(read(`components/schedule/${other}.tsx`)), other);
    assert.match(read("lib/stores/session-reset.ts"), /useArchivedSessionsStore,\n/);
  });

  console.log(`${passed} passed`);
})();
