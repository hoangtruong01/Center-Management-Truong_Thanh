// Admin incident status change / resolve: the BE (21fa44d) notifies the
// reporter with a generic lock-screen text, so the app must not POST its own
// notification (it used to put the admin's note on the lock screen).
// Also: no console.log of API data in the branches store.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("admin incidents: no app-side notification to the reporter", () => {
  const src = code("app/(tabs)/admin/incidents.tsx");
  assert.doesNotMatch(src, /notificationService/);
  assert.doesNotMatch(src, /\/notifications/);
  assert.doesNotMatch(src, /Phản hồi sự cố/);
  assert.match(src, /Alert\.alert\("Thành công", "Đã cập nhật trạng thái sự cố"\)/);
  assert.match(src, /Alert\.alert\("Thành công", "Đã giải quyết sự cố"\)/);
  assert.match(src, /adminNote: resolution/, "note still saved on the incident");
});

test("admin incidents: Từ chối sends the note just typed, other status changes do not", () => {
  const src = code("app/(tabs)/admin/incidents.tsx");
  const fn = src.slice(src.indexOf("const handleUpdateStatus"), src.indexOf("const handleResolve"));
  assert.match(fn, /const note = resolution\.trim\(\);/);
  assert.match(fn, /\.\.\.\(newStatus === "rejected" && note \? \{ adminNote: note \} : \{\}\)/);
  assert.match(fn, /status: newStatus,/);
  assert.match(src, /handleUpdateStatus\(selectedIncident, "rejected"\)/);
});

test("branches store: no console.log of API data", () => {
  assert.doesNotMatch(code("lib/stores/branches-store.ts"), /console\.log\(/);
});

test("notification service: no send / notifyAdmin left (server creates notifications)", () => {
  const src = code("lib/services/notification.service.ts");
  assert.doesNotMatch(src, /api\.post\(/);
  assert.doesNotMatch(src, /notifyAdmin|notify-admin|\bsend:/);
});

console.log(`${passed} passed`);
