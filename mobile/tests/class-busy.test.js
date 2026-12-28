// CLASS_BUSY (409): the server's sentence is shown and the admin can try again,
// when adding a student, approving one transfer, or several at once.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(require, mod, mod.exports);
  return mod.exports;
};
const E = load("lib/errors.ts");
const B = load("lib/classes/bulk-transfer.ts");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const BUSY = "Danh sách lớp vừa thay đổi liên tục nên chưa thêm được, vui lòng thử lại";
const names = { a: "An", b: "Bảo", c: "Chi" };
const text = (r, verb = "duyệt") => B.bulkFailureText(r, (id) => names[id], verb);

test("add a student: server's sentence, the list stays open", () => {
  const error = { response: { status: 409, data: { code: "CLASS_BUSY", message: BUSY } } };
  assert.equal(E.friendlyError(error, "Không thể thêm học sinh"), BUSY);
  const src = read("app/(tabs)/classes.tsx");
  const failed = src.split("const handleAddStudent")[1].split("} catch")[1].split("} finally")[0];
  assert.match(failed, /friendlyError\(error, "Không thể thêm học sinh"\)/);
  assert.doesNotMatch(failed, /setShowAddStudentModal\(false\)/);
});

test("bulk: every refusal with its reason, same reasons grouped", () => {
  assert.equal(text({ total: 2, success: 2, failed: 0, failures: [] }), null);
  assert.equal(
    text({ total: 4, success: 1, failed: 3, failures: [
      { requestId: "a", error: BUSY }, { requestId: "b", error: "Lớp đã đủ sĩ số (tối đa 2 học sinh)" }, { requestId: "c", error: BUSY },
    ] }),
    `Đã duyệt 1/4 yêu cầu.\n• An, Chi: ${BUSY}\n• Bảo: Lớp đã đủ sĩ số (tối đa 2 học sinh)`,
  );
  assert.equal(
    text({ total: 1, success: 0, failed: 1, failures: [{ requestId: "zz", error: " " }] }, "từ chối"),
    "Đã từ chối 0/1 yêu cầu.\n• Học sinh: Chưa từ chối được, vui lòng thử lại",
  );
  const many = Array.from({ length: 7 }, (_, i) => ({ requestId: "a", error: `Lý do ${i}` }));
  assert.match(text({ total: 7, success: 0, failed: 7, failures: many }), /Lý do 4\n… và 2 lý do khác$/);
});

test("bulk: failed requests stay selected after the list is loaded again", () => {
  assert.deepEqual(B.failedIds({ total: 1, success: 0, failed: 1, failures: [{ requestId: "a" }] }), ["a"]);
  const src = read("app/(tabs)/admin/class-transfer.tsx");
  assert.match(src, /const failed = failedIds\(result\);[\s\S]*?await settle\([^;]*;\n    setSelectedIds\(failed\);/);
  assert.equal(src.includes("thất bại`"), false, "no count without a reason");
});

console.log(`${passed} passed`);
