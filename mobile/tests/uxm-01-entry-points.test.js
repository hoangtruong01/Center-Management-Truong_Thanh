// UXM-01.MOB: entry points to screens that already existed.
// Parent: "Điểm số" + "Xếp hạng" on home and the Chat tab; teacher: "Đánh giá của tôi".
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const home = (role) => read(`components/home/${role}Home.tsx`);
const goes = (role, label, to) => {
  const at = home(role).split("\n").find((l) => l.includes(`label: "${label}"`));
  assert.ok(at && at.includes(`router.push("${to}")`), `${role}: ${label}`);
};

test("parent home: Tiến độ → /grades and Xếp hạng → /leaderboard", () => {
  goes("Parent", "Tiến độ", "/grades");
  goes("Parent", "Xếp hạng", "/leaderboard");
});

test("nothing the old home opened is lost", () => {
  const incidents = ["Sự cố", "/incidents-report"];
  for (const [label, to] of [["Bài tập", "/assignments"], ["Điểm số", "/grades"], ["Tài liệu", "/(tabs)/materials"], ["Lớp học", "/(tabs)/classes"], ["Thanh toán", "/(tabs)/payments"], ["Xếp hạng", "/leaderboard"], ["Đánh giá GV", "/(tabs)/evaluations"], incidents]) goes("Student", label, to);
  for (const [label, to] of [["Giáo viên", "/(tabs)/incidents"], ["Lớp học", "/(tabs)/classes"], ["Bài tập của con", "/assignments"], ["Chuyên cần", "/attendance"], incidents]) goes("Parent", label, to);
  for (const [label, to] of [["Chấm bài", "/assignments"], ["Tài liệu", "/(tabs)/materials"], ["Buổi bù", "/makeup"], ["Lớp học", "/(tabs)/classes"], ["Cảnh báo vắng", "/attendance/alerts"], ["Tiền lương", "/payroll"], incidents]) goes("Teacher", label, to);
});

test("admin home: every item of the old menu is still there", () => {
  const src = home("Admin");
  const items = { "Khóa học": "openClasses", "Yêu cầu": "openRequests", "Tài khoản": "openAccounts", "Lịch dạy học": "() => openSchedule(now)", "Thanh toán": "openPayments", "Sự cố": "openIncidents", "Cơ sở": "openBranches", "Tài chính": "openFinance" };
  const line = (label) => src.split("\n").find((l) => l.includes(`label: "${label}"`)) ?? "";
  for (const [label, open] of Object.entries(items)) assert.ok(line(label).includes(`onPress: ${open} }`), label);
  for (const [label, to] of [["Điểm danh", "attendance"], ["Chuyển lớp", "class-transfer"], ["Bảng xếp hạng", "leaderboard"], ["Đánh giá GV", "evaluations"], ["Tính lương", "payroll"]]) goes("Admin", label, `/(tabs)/admin/${to}`);
  for (const to of ["accounts", "finance", "requests", "payments", "incidents", "branches"]) assert.ok(src.includes(`router.push("/(tabs)/admin/${to}")`), to);
});

test("Xếp hạng does not promise a per-child rank (needs LRN-02.BE)", () => {
  assert.ok(!home("Parent").includes("Thứ hạng của con"));
});

test("grades screen follows the parent's selected child", () => {
  const g = read("app/grades/index.tsx");
  assert.match(g, /user\?\.role === "parent" \? selectedChild\?\._id/);
  assert.match(g, /<ChildSelector \/>/);
});

test("teacher home: Đánh giá của tôi → /(tabs)/evaluations", () => {
  goes("Teacher", "Đánh giá của tôi", "/(tabs)/evaluations");
});

test("Chat tab visible for parent", () => {
  const layout = read("app/(tabs)/_layout.tsx");
  const m = layout.match(/const shouldShowChat =([^;]+);/);
  assert.ok(m, "shouldShowChat not found");
  assert.match(m[1], /role === "parent"/);
  assert.match(layout, /name="incidents"[\s\S]*?title: "Chat"[\s\S]*?href: shouldShowChat \?/);
});
