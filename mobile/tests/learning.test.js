// ACC-06.MOB: learning status and past classes — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ts = require("typescript");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

let answer;
const api = { get: async (url) => answer(url) };
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  if (id === "@/lib/api") return "fake-api";
  if (id.startsWith("@/")) return resolve.call(this, path.join(ROOT, `${id.slice(2)}.ts`), ...rest);
  return resolve.call(this, id, ...rest);
};
require.cache["fake-api"] = { id: "fake-api", filename: "fake-api", loaded: true, exports: { __esModule: true, default: api } };
Module._extensions[".ts"] = (m, file) =>
  m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
const S = require("../lib/learning/status.ts");
const A = require("../lib/learning/api.ts");

test("missing or unknown status counts as learning", () => {
  for (const v of [undefined, null, "", "other", "active"]) assert.equal(S.learningStatusOf(v), "active");
  assert.equal(S.learningStatusOf("paused"), "paused");
});

test("now: read from the user the server sends; an older server says nothing", () => {
  const at = "2027-01-13T05:00:00Z";
  assert.deepEqual(S.learningNow({ learningStatus: "paused", learningStatusAt: at, expectedReturnAt: "2027-03-01" }), { status: "paused", at, expectedReturnAt: "2027-03-01" });
  for (const u of [null, undefined, {}]) assert.equal(S.learningNow(u).status, "active");
});

test("the line says since when and when back, without an empty date", () => {
  assert.equal(S.learningLine({ status: "paused", at: "2027-01-13", expectedReturnAt: "2027-03-01" }), "Bảo lưu từ 13/01/2027, hẹn quay lại 01/03/2027");
  assert.equal(S.learningLine({ status: "left", at: "2027-01-13" }), "Nghỉ học từ 13/01/2027");
  assert.equal(S.learningLine({ status: "paused" }), "Bảo lưu");
  assert.equal(S.periodText({ joinedAt: "2026-10-01", leftAt: "2027-01-13" }), "01/10/2026 đến 13/01/2027");
  assert.equal(S.periodText({ leftAt: "2027-01-13" }), "Đến 13/01/2027");
  assert.equal(S.periodText({}), "");
});

test("an older server (404) gives null, other failures are thrown", async () => {
  answer = () => { throw { response: { status: 404 } }; };
  assert.equal(await A.fetchHistory("u"), null);
  assert.equal(await A.fetchPastClasses("u"), null);
  answer = () => { throw { response: { status: 500 } }; };
  await assert.rejects(A.fetchPastClasses("u"));
  answer = () => ({ data: { items: [] } });
  assert.deepEqual(await A.fetchHistory("u"), []);
  answer = () => ({ data: [{ enrollmentId: "a", leftAt: "2026-09-30" }, { enrollmentId: "b", leftAt: "2027-01-13" }] });
  assert.deepEqual((await A.fetchPastClasses("u")).map((c) => c.enrollmentId), ["b", "a"]);
});

test("families never see the reason or the note", () => {
  for (const f of ["components/learning/LearningCard.tsx", "components/learning/PastClasses.tsx", "app/learning/[id].tsx"]) assert.ok(!/\b(item|event|e|data|c)\.(reason|note)\b/.test(read(f)), f);
});

test("student: the status is asked for only without a class; parent: it comes with the list of children", () => {
  assert.ok(read("components/home/StudentHome.tsx").includes("useOwnLearning(id, schedule.data?.classes.length === 0, version)"));
  assert.ok(read("lib/learning/use-own-learning.ts").includes("useLoad(noClass ? userId : undefined"));
  assert.ok(read("components/home/ParentHome.tsx").includes("learningNow(selectedChild)"));
  assert.ok(read("lib/stores/children-store.ts").includes("learningStatus: c.learningStatus"));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
