// GET /users is admin-only on the screens (teachers are losing it; students/parents get 403).
// Source scan: every call must sit in an admin-only file or behind an isAdmin check.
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

const walk = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    const rel = `${dir}/${d.name}`;
    if (d.isDirectory()) return walk(rel);
    return /\.(ts|tsx)$/.test(d.name) ? [rel] : [];
  });

test("classes tab: fetchUsers only for admins (was called for every role)", () => {
  const src = read("app/(tabs)/classes.tsx");
  const calls = src.match(/fetchUsers\(/g) || [];
  const guarded = src.match(/if \(isAdmin\) fetchUsers\(\{ role: "teacher" \}\)/g) || [];
  assert.equal(calls.length, guarded.length, "an unguarded fetchUsers() call is back in classes.tsx");
});

test("schedule tab: fetchUsers stays inside the isAdmin effect", () => {
  const src = read("app/(tabs)/schedule.tsx");
  assert.match(src, /if \(isAdmin\) \{\s*fetchBranches\(\);\s*fetchUsers\(\{ role: "teacher" \}\);/);
  assert.equal((src.match(/fetchUsers\(/g) || []).length, 1);
});

test("direct GET /users only in admin screens or admin-only blocks", () => {
  const allowed = new Set([
    "lib/accounts/account-list.ts", // used only by admin/accounts.tsx (checked below)
    "lib/classes/use-class-detail.ts", // "Thêm học sinh" button, inside {isAdmin && …}
    "lib/stores/users-store.ts", // called only behind isAdmin (tests above)
  ]);
  const offenders = [...walk("app"), ...walk("lib"), ...walk("components")].filter(
    (f) => !allowed.has(f) && /api\.get\(\s*["'`]\/users(["'`?]|\/\$\{)/.test(read(f)),
  );
  assert.deepEqual(offenders, []);
  const users = [...walk("app"), ...walk("lib"), ...walk("components")].filter((f) => read(f).includes("accounts/account-list"));
  assert.deepEqual(users, ["app/(tabs)/admin/accounts.tsx"]);
  // useClassDetail only calls it from openAddStudent: the admin's button, then "Thử lại" behind it
  const hook = read("lib/classes/use-class-detail.ts");
  const at = hook.indexOf('api.get("/users"');
  assert.ok(at - hook.lastIndexOf("const openAddStudent = async", at) < 300);
  const callers = [...walk("app"), ...walk("components")].filter((f) => /openAddStudent/.test(read(f)));
  assert.deepEqual(callers, ["components/classes/AddStudent.tsx", "components/classes/ClassStudents.tsx"]);
  const list = read("components/classes/ClassStudents.tsx");
  assert.match(list, /\{isAdmin && \(\s*<TouchableOpacity[^>]*onPress=\{openAddStudent\}/);
  assert.equal((list.match(/\{openAddStudent\}/g) || []).length, 1);
});

console.log(`${passed} passed`);
