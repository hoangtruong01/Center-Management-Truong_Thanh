// lib/attendance/streak.ts + lib/notifications/open-target.ts — run from mobile/: npm run test:unit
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

const gets = [];
let reply = { data: { currentStreak: 4, bestStreak: 9, totalPresent: 20, totalSessions: 22 } };
const S = load("lib/attendance/streak.ts", {
  "@/lib/api": { __esModule: true, default: { get: async (url, opts) => { gets.push([url, opts]); if (reply instanceof Error) throw reply; return reply; } } },
});

const pushed = [];
let user = { _id: "p1", role: "parent" };
const kids = { children: [{ _id: "c1" }, { _id: "c2" }], selectedChild: { _id: "c1" } };
const childStore = { getState: () => ({ ...kids, fetchChildren: async () => {}, setSelectedChild: (c) => { kids.selectedChild = c; } }) };
const pushMod = load("lib/push/push.ts", {
  "react-native": { Platform: { OS: "android" } },
  "expo-constants": { __esModule: true, default: {} },
  "expo-device": { isDevice: false },
  "expo-notifications": {},
  "@react-native-async-storage/async-storage": { __esModule: true, default: {} },
  "@/lib/api": { __esModule: true, default: {} },
});
const O = load("lib/notifications/open-target.ts", {
  "expo-router": { router: { push: (r) => pushed.push(r) } },
  "@/lib/stores/auth-store": { useAuthStore: { getState: () => ({ user }) } },
  "@/lib/stores/children-store": { useChildrenStore: childStore },
  "@/lib/push/push": pushMod,
  "@/lib/payments/fee-link": load("lib/payments/fee-link.ts"),
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("student calls without studentId, parent passes child id", async () => {
    await S.fetchAttendanceStreak();
    assert.deepEqual(gets.pop(), ["/attendance/streak", { params: undefined }]);
    await S.fetchAttendanceStreak("c1");
    assert.deepEqual(gets.pop(), ["/attendance/streak", { params: { studentId: "c1" } }]);
  });
  await test("real streak text", async () => {
    assert.equal(S.streakLine(await S.fetchAttendanceStreak()), "Có mặt 4 ngày học liên tiếp");
    assert.equal(S.streakLine(S.parseStreak({ currentStreak: 0, bestStreak: 5 })), "Chuỗi đã ngắt · kỷ lục 5 ngày học");
  });
  await test("hidden when no data, bad shape or error", async () => {
    assert.equal(S.streakLine(S.parseStreak({ currentStreak: 0, bestStreak: 0, totalSessions: 0 })), null);
    assert.equal(S.streakLine(S.parseStreak({ currentStreak: "12" })), null);
    assert.equal(S.streakLine(S.parseStreak(null)), null);
    assert.equal(S.streakLine(S.parseStreak({ currentStreak: -1, bestStreak: 2 })), null);
    reply = new Error("500");
    await assert.rejects(S.fetchAttendanceStreak()); // screen catches → hides
  });
  await test("notification link: only safe in-app paths", () => {
    assert.equal(O.inAppRouteFor("/assignments/65f0a1b2c3d4e5f601234567"), "/assignments/65f0a1b2c3d4e5f601234567");
    assert.equal(O.inAppRouteFor("/(tabs)/payments"), "/(tabs)/payments");
    for (const l of [null, "", "https://x.example", "//x", "javascript:alert(1)", "/notifications"]) {
      assert.equal(O.inAppRouteFor(l), null, String(l));
    }
  });
  await test("parent: switch to the child, then open link", async () => {
    await O.openNotificationTarget({ studentId: "c2", route: "/assignments/a1" });
    assert.equal(kids.selectedChild._id, "c2");
    assert.equal(pushed.pop(), "/assignments/a1");
  });
  await test("unknown child or student role: no switch; bad route → Notifications", async () => {
    await O.openNotificationTarget({ studentId: "zz", route: "https://x" });
    assert.equal(kids.selectedChild._id, "c2");
    assert.equal(pushed.pop(), "/notifications");
    user = { _id: "s1", role: "student" };
    await O.openNotificationTarget({ studentId: "c1", route: "/(tabs)/schedule" });
    assert.equal(kids.selectedChild._id, "c2");
    assert.equal(pushed.pop(), "/(tabs)/schedule");
  });
  console.log(`${passed} passed`);
})();
