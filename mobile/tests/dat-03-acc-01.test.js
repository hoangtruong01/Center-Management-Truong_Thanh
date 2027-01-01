// Archive instead of delete (DAT-03), several children / archived child
// (ACC-01), overdue fees and day marks. Run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
  return mod.exports;
};

let answer; // value or Error-like { response }
const calls = [];
const reply = (method) => async (url) => {
  calls.push(`${method} ${url}`);
  if (answer?.response || answer?.isAxiosError) throw answer;
  return { data: answer };
};
const E = load("lib/errors.ts");
const R = load("lib/archive/remove-session.ts", {
  "@/lib/errors": E,
  "@/lib/api": { default: { get: reply("GET"), delete: reply("DELETE") }, __esModule: true },
});
let alerts = [];
const Dialog = load("lib/archive/confirm-remove-session.ts", {
  "react-native": { Alert: { alert: (...a) => alerts.push(a) } },
  "./remove-session": R,
});
const C = load("lib/children/select-child.ts");
const D = load("lib/format/date.ts");
const O = load("lib/payments/overdue.ts", { "@/lib/format/date": D });
const Slots = load("lib/schedule/cancelled-slots.ts");
const W = load("lib/schedule/week-marks.ts", {
  "./cancelled-slots": Slots,
  "./match-slots": load("lib/schedule/match-slots.ts", { "./cancelled-slots": Slots }),
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const http = (status, data) => ({ response: { status, data } });
const ask = async (value) => {
  answer = value; alerts = []; calls.length = 0;
  let done = 0;
  await Dialog.confirmRemoveSession("s1", { name: "Toán 9A", setBusy: () => {}, onDone: () => { done++; } });
  return { alert: alerts[0], doneCount: () => done };
};

(async () => {
  await test("has attendance: says 'Lưu trữ' and how many records stop counting", async () => {
    const { alert, doneCount } = await ask({ mode: "archive", warnings: ["HAS_ATTENDANCE"], attendanceCount: 3, blockedBy: null });
    assert.equal(alert[0], "Lưu trữ buổi học");
    assert.match(alert[1], /3 lượt điểm danh của buổi này sẽ không còn được tính/);
    assert.deepEqual(alert[2].map((b) => b.text), ["Giữ lại", "Lưu trữ"]);
    assert.deepEqual(calls, ["GET /sessions/s1/delete-check"], "nothing removed before the answer");
    answer = { archived: true };
    await alert[2][1].onPress();
    assert.equal(calls[1], "DELETE /sessions/s1");
    assert.equal(alerts[1][0], "Đã lưu trữ buổi học");
    assert.equal(doneCount(), 1);
  });

  await test("no data: says 'Xoá vĩnh viễn'; the result follows the server's answer", async () => {
    const { alert } = await ask({ mode: "delete", warnings: [] });
    assert.equal(alert[2][1].text, "Xoá vĩnh viễn");
    assert.match(alert[1], /không khôi phục được/);
    answer = { archived: true }; // attendance was taken meanwhile
    await alert[2][1].onPress();
    assert.equal(alerts[1][0], "Đã lưu trữ buổi học");
  });

  await test("fixed schedule: only points to 'Nghỉ buổi này', no removal button", async () => {
    const { alert } = await ask({ mode: "archive", blockedBy: "FIXED_SCHEDULE" });
    assert.match(alert[1], /Nghỉ buổi này/);
    assert.deepEqual(alert[2].map((b) => b.text), ["Đóng"]);
    assert.equal(R.removeErrorText(http(409, { code: "SESSION_IN_FIXED_SCHEDULE", message: "x" })), R.FIXED_SCHEDULE_TEXT);
  });

  await test("old server, unknown answer, offline, record gone: never removes, never says 'Lưu trữ' as an action", async () => {
    for (const [value, text] of [
      [http(404, { message: "Cannot GET /sessions/s1/delete-check" }), R.OLD_SERVER_TEXT],
      [{}, R.OLD_SERVER_TEXT],
      [{ isAxiosError: true, message: "Network Error" }, E.MSG_OFFLINE],
      [http(404, { message: "Không tìm thấy buổi học" }), "Không tìm thấy buổi học"],
    ]) {
      const { alert } = await ask(value);
      assert.equal(alert[0], "Chưa kiểm tra được");
      assert.equal(alert[1], text);
      assert.deepEqual(alert[2].map((b) => b.text), ["Đóng"]);
    }
  });

  await test("removal refused: server's reason shown, list not reloaded", async () => {
    const { alert, doneCount } = await ask({ mode: "archive" });
    answer = http(409, { code: "ALREADY_ARCHIVED", message: "Buổi học đã được lưu trữ" });
    await alert[2][1].onPress();
    assert.equal(alerts[1][1], "Buổi học đã được lưu trữ");
    assert.equal(doneCount(), 0);
  });

  await test("no other place in the app deletes a user, class or session", () => {
    const files = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []);
    const hits = ["app", "lib", "components"].flatMap(files).filter((f) => /\.delete\(\s*[`"']\/(users|classes|sessions)\b/.test(read(f)));
    assert.deepEqual(hits, ["lib/archive/remove-session.ts"]);
  });

  const an = { _id: "a", name: "An", archivedAt: "2026-12-01" };
  const bao = { _id: "b", name: "Bảo" };
  const chi = { _id: "c", name: "Chi" };
  await test("child: current, remembered, first active; archived never by default", () => {
    assert.equal(C.pickChild([an, bao, chi]), bao);
    assert.equal(C.pickChild([an, bao, chi], null, "c"), chi);
    assert.equal(C.pickChild([an, bao], null, "a"), bao, "remembered but archived since");
    assert.equal(C.pickChild([an, bao], "a"), an, "chosen in this session to look back");
    assert.equal(C.pickChild([bao, chi], "a"), bao, "unlinked: moves on");
    assert.equal(C.pickChild([an]), an, "only an archived child");
    assert.equal(C.pickChild([]), null);
  });

  await test("a refused request about the selected child is recognised", () => {
    assert.equal(C.isAboutChild({ url: "/sessions/student/a?x=1" }, "a"), true);
    assert.equal(C.isAboutChild({ url: "/classes", params: { studentId: "a" } }, "a"), true);
    assert.equal(C.isAboutChild({ url: "/classes", params: { studentId: "b" } }, "a"), false);
    assert.equal(C.isAboutChild({ url: "/classes" }, null), false);
  });

  await test("notification: newly linked child is loaded; unlinked child opens Home", async () => {
    let state, opened;
    const store = { getState: () => state };
    const T = load("lib/notifications/open-target.ts", {
      "expo-router": { router: { push: (r) => { opened = r; } } },
      "@/lib/stores/auth-store": { useAuthStore: { getState: () => ({ user: { _id: "p", role: "parent" } }) } },
      "@/lib/stores/children-store": { useChildrenStore: store },
      "@/lib/push/push": { routeForPush: (d) => d.route },
      "@/lib/payments/fee-link": { childOfLink: () => null },
    });
    const open = async (fetched, extra = {}) => {
      state = {
        children: [bao], selectedChild: bao, parentId: "p", loadFailed: false, isLoading: false, ...extra,
        fetchChildren: async () => { if (fetched) state.children = fetched; },
        setSelectedChild: (c) => { state.selectedChild = c; },
      };
      await T.openNotificationTarget({ studentId: "c", route: "/grades" });
    };
    await open([bao, chi]);
    assert.equal(opened, "/grades");
    assert.equal(state.selectedChild, chi);
    await open([bao]);
    assert.equal(opened, "/(tabs)");
    await open(null, { loadFailed: true });
    assert.equal(opened, "/grades", "could not check: open as before");
  });

  await test("overdue from 00:00 (Vietnam) of the day after the due date", () => {
    const fee = { status: "pending", dueDate: "2026-12-25T00:00:00.000Z" };
    assert.equal(O.shownFeeStatus(fee, new Date("2026-12-25T16:59:59Z")), "pending", "23:59 on the due day");
    assert.equal(O.shownFeeStatus(fee, new Date("2026-12-25T17:00:00Z")), "overdue", "00:00 the next day");
    assert.equal(O.shownFeeStatus({ ...fee, status: "paid" }, new Date("2027-01-01")), "paid");
    assert.equal(O.shownFeeStatus({ status: "pending" }), "pending", "no due date");
  });

  await test("staff week strip: weekly slots and extra sessions, not cancelled ones", () => {
    const mon = new Date(2026, 11, 28);
    const tue = new Date(2026, 11, 29);
    const extra = (status) => [{ status, startTime: new Date(2026, 11, 29, 18).toISOString() }];
    assert.equal(W.hasStaffLessonOn([{ schedule: [{ dayOfWeek: 1 }] }], [], mon), true);
    assert.equal(W.hasStaffLessonOn([{ schedule: [{ dayOfWeek: 1 }] }, {}], [], tue), false);
    assert.equal(W.hasStaffLessonOn([], extra("pending"), tue), true);
    assert.equal(W.hasStaffLessonOn([], extra("cancelled"), tue), false);
  });

  console.log(`\n${passed} passed`);
})();
