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

const home = read("app/(tabs)/index.tsx");
const block = (role, next) => {
  const qa = home.indexOf("const getQuickActions");
  assert.ok(qa > -1, "getQuickActions not found");
  const start = home.indexOf(`    ${role}: [`, qa);
  const end = home.indexOf(`    ${next}: [`, start);
  assert.ok(start > -1 && end > start, `quick actions for ${role} not found`);
  return home.slice(start, end);
};

test("parent home: Điểm số → /grades and Xếp hạng → /leaderboard", () => {
  const p = block("parent", "teacher");
  assert.match(p, /label: "Điểm số",[\s\S]*?router\.push\("\/grades"\)/);
  assert.match(p, /label: "Xếp hạng",[\s\S]*?router\.push\("\/leaderboard"\)/);
});

test("Xếp hạng does not promise a per-child rank (needs LRN-02.BE)", () => {
  assert.ok(!block("parent", "teacher").includes("Thứ hạng của con"));
});

test("grades screen follows the parent's selected child", () => {
  const g = read("app/grades/index.tsx");
  assert.match(g, /user\?\.role === "parent" \? selectedChild\?\._id/);
  assert.match(g, /<ChildSelector \/>/);
});

test("teacher home: Đánh giá của tôi → /(tabs)/evaluations", () => {
  const t = block("teacher", "admin");
  assert.match(t, /label: "Đánh giá của tôi",[\s\S]*?router\.push\("\/\(tabs\)\/evaluations"\)/);
});

test("Chat tab visible for parent", () => {
  const layout = read("app/(tabs)/_layout.tsx");
  const m = layout.match(/const shouldShowChat =([^;]+);/);
  assert.ok(m, "shouldShowChat not found");
  assert.match(m[1], /role === "parent"/);
  assert.match(layout, /name="incidents"[\s\S]*?title: "Chat"[\s\S]*?href: shouldShowChat \?/);
});
