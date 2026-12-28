// "Tạo tài khoản mới": branch required for student/parent/teacher, parent's
// child email (optional) → CreateUserDto.branchId / childEmail.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : n === "@/lib/theme/colors" ? load("lib/theme/colors.ts") : require(n)), mod, mod.exports);
  return mod.exports;
};

const posts = [];
const api = { post: async (url, body) => { posts.push({ url, body }); return { data: { tempPassword: "Ab3$xyz9" } }; } };
const E = load("lib/errors.ts");
const S = load("lib/accounts/status.ts", { "@/lib/api": { __esModule: true, default: api }, "@/lib/errors": E });
const T = load("lib/accounts/temp-password.ts", { "@/lib/api": { __esModule: true, default: api }, "@/lib/errors": E, "./status": S });
const L = load("lib/auth/login-input.ts");
const B = load("lib/branches/status.ts");
const N = load("lib/accounts/new-account.ts", { "@/lib/auth/login-input": L, "@/lib/branches/status": B });

// Keys CreateUserDto accepts (BE/src/users/dto/create-user.dto.ts).
const DTO = new Set([
  "name", "email", "phone", "branchId", "password", "role", "avatarUrl", "dateOfBirth", "gender", "status",
  "mustChangePassword", "childEmail", "parentName", "parentPhone", "subjects", "teacherNote", "qualification",
  "hasScholarship", "scholarshipType", "scholarshipPercent",
]);

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const base = { fullName: "Trần Bình", email: "binh@example.com", phone: "", role: "student", branchId: "b1", childEmail: "" };

test("branch required for student, parent, teacher", () => {
  for (const role of ["student", "parent", "teacher"]) {
    assert.equal(N.newAccountError({ ...base, role, branchId: "" }), "Vui lòng chọn cơ sở", role);
    assert.equal(N.newAccountError({ ...base, role }), null, role);
  }
  assert.equal(N.needsBranch("admin"), false);
});

test("name / email checked before sending", () => {
  assert.equal(N.newAccountError({ ...base, fullName: "  " }), N.MSG_NAME_REQUIRED);
  assert.equal(N.newAccountError({ ...base, email: "" }), N.MSG_EMAIL_REQUIRED);
  assert.equal(N.newAccountError({ ...base, email: "binh@" }), N.MSG_EMAIL_INVALID);
});

test("parent: child email optional; if given must be an email and not the parent's own", () => {
  const parent = { ...base, role: "parent" };
  assert.equal(N.newAccountError({ ...parent, childEmail: "" }), null);
  assert.equal(N.newAccountError({ ...parent, childEmail: "con@" }), N.MSG_CHILD_EMAIL_INVALID);
  assert.equal(N.newAccountError({ ...parent, childEmail: " BINH@example.com " }), N.MSG_CHILD_EMAIL_SELF);
  assert.equal(N.CHILD_EMAIL_NOTE, "Dùng để liên kết phụ huynh với học sinh");
});

test("body: branchId always sent when chosen; childEmail only for parent, trimmed + lower-case; no password", () => {
  const student = T.createPayload({ ...base, childEmail: "x@y.com" });
  assert.deepEqual(student, { name: "Trần Bình", email: "binh@example.com", role: "student", branchId: "b1" });
  const parent = T.createPayload({ ...base, role: "parent", childEmail: "  Con.An@Example.com " });
  assert.equal(parent.childEmail, "con.an@example.com");
  assert.equal(parent.branchId, "b1");
  [student, parent].forEach((b) => {
    assert.equal("password" in b, false);
    Object.keys(b).forEach((k) => assert.ok(DTO.has(k), `${k} not in CreateUserDto`));
  });
  assert.equal("childEmail" in T.createPayload({ ...base, role: "parent" }), false);
});

test("createAccount posts that body to /users", async () => {
  posts.length = 0;
  await T.createAccount({ ...base, role: "parent", childEmail: "con@x.com" });
  assert.equal(posts[0].url, "/users");
  assert.deepEqual(posts[0].body, {
    name: "Trần Bình", email: "binh@example.com", role: "parent", branchId: "b1", childEmail: "con@x.com",
  });
});

test("default branch: the one chosen in the app if open; else the only open one; else none", () => {
  const list = [{ _id: "b1", isActive: true }, { _id: "b2", isActive: false }, { _id: "b3" }];
  assert.equal(N.defaultBranchId(list, "b3"), "b3");
  assert.equal(N.defaultBranchId(list, "b2"), ""); // closed branch not preselected; 2 open → admin chooses
  assert.equal(N.defaultBranchId([{ _id: "b1" }], null), "b1");
  assert.equal(N.defaultBranchId([], "b1"), "");
  // closed by status only (set from the web) is not preselected either
  assert.equal(N.defaultBranchId([{ _id: "b1", status: "inactive", isActive: true }, { _id: "b4" }], "b1"), "b4");
});

test("screen wiring", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/admin/accounts.tsx"), "utf8");
  assert.ok(src.includes("newAccountError(newUserForm)"));
  assert.ok(src.includes("needsBranch(newUserForm.role)"));
  assert.ok(src.includes('newUserForm.role === "parent"'));
  assert.ok(src.includes("Email học sinh (con)"));
  assert.ok(src.includes("defaultBranchId(branches, selectedBranchId)"));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
