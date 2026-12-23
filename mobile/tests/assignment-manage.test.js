// lib/assignments/manage.ts: teacher creates / edits / deletes assignments.
// Run from mobile/: npm run test:unit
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

const calls = [];
const routes = {};
const reply = (method, url, body) => {
  calls.push([method, url, body]);
  const r = routes[`${method} ${url}`];
  if (r instanceof Error) return Promise.reject(r);
  if (typeof r === "function") return Promise.resolve({ data: r(body) });
  if (r === undefined) return Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } }));
  return Promise.resolve({ data: r });
};
const fakeApi = {
  get: (u) => reply("GET", u),
  post: (u, b) => reply("POST", u, b),
  patch: (u, b) => reply("PATCH", u, b),
  delete: (u) => reply("DELETE", u),
};
const A = load("lib/assignments/api.ts", { "@/lib/api": { __esModule: true, default: fakeApi } });
const M = load("lib/assignments/manage.ts", {
  "@/lib/api": { __esModule: true, default: fakeApi },
  "./api": A,
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const NOW = new Date("2026-12-23T03:00:00Z"); // 10:00 Vietnam time
const original = A.normalizeAssignment({
  _id: "a1",
  title: "Bài chương 3",
  description: "Trang 45",
  classId: { _id: "c1", name: "Toán 9A" },
  type: "assignment",
  dueDate: "2026-12-20T14:00:00.000Z", // already overdue
  maxScore: 10,
});
const httpError = (status, code) => ({ response: { status, data: code ? { code } : {} } });

(async () => {
  await test("default due date: 7 days later at 21:00 Vietnam time", () => {
    assert.equal(M.defaultDueDate(NOW).toISOString(), "2026-12-30T14:00:00.000Z");
    // 01:00 on 24/12 in Vietnam is still the 23rd in UTC: count from the Vietnam day
    assert.equal(M.defaultDueDate(new Date("2026-12-23T18:00:00Z")).toISOString(), "2026-12-31T14:00:00.000Z");
    const d = M.emptyDraft(NOW, "c1");
    assert.equal(d.maxScore, "10");
    assert.equal(d.type, "assignment");
    assert.equal(d.classId, "c1");
  });

  await test("classes: closed classes hidden, sorted by name", () => {
    const list = M.parseTeachableClasses([
      { _id: "c2", name: "Văn 9B", status: "active" },
      { _id: "c1", name: "Anh 9A" },
      { _id: "c3", name: "Lý cũ", status: "completed" },
      { _id: "c4", name: "Hoá", status: "inactive" },
    ]);
    assert.deepEqual(list.map((c) => c._id), ["c1", "c2"]);
    assert.deepEqual(M.parseTeachableClasses({ classes: [{ _id: "x" }] }), [{ _id: "x", name: "Lớp học" }]);
    assert.deepEqual(M.parseTeachableClasses(null), []);
  });

  await test("validation when creating: required fields, past due date, score range", () => {
    const ok = M.emptyDraft(NOW, "c1");
    ok.title = "Bài 1";
    assert.deepEqual(M.validateDraft(ok, NOW), {});
    const bad = { ...ok, classId: "", title: "   ", dueDate: new Date("2026-12-22T00:00:00Z"), maxScore: "0" };
    const e = M.validateDraft(bad, NOW);
    assert.equal(e.classId, "Vui lòng chọn lớp");
    assert.equal(e.title, "Vui lòng nhập tiêu đề");
    assert.equal(e.dueDate, M.MSG_DUE_IN_PAST);
    assert.match(e.maxScore, /lớn hơn 0/);
    assert.match(M.validateDraft({ ...ok, maxScore: "101" }, NOW).maxScore, /không quá 100/);
    assert.equal(M.validateDraft({ ...ok, maxScore: "abc" }, NOW).maxScore, "Vui lòng nhập điểm tối đa");
    assert.deepEqual(M.validateDraft({ ...ok, maxScore: "7,5" }, NOW), {});
    assert.match(M.validateDraft({ ...ok, title: "x".repeat(201) }, NOW).title, /200/);
  });

  await test("validation when editing: overdue date kept is fine, changed to the past is refused", () => {
    const d = M.draftFrom(original);
    assert.equal(M.validateDraft({ ...d, title: "Tên mới" }, NOW, original).dueDate, undefined);
    const moved = { ...d, dueDate: new Date("2026-12-21T14:00:00Z") };
    assert.equal(M.validateDraft(moved, NOW, original).dueDate, M.MSG_DUE_IN_PAST);
  });

  await test("create body: trimmed, comma score, no empty description, no attachments", () => {
    const d = { ...M.emptyDraft(NOW, "c1"), title: "  Bài 1 ", description: "  ", maxScore: "7,5" };
    assert.deepEqual(M.createPayload(d), {
      title: "Bài 1",
      classId: "c1",
      type: "assignment",
      dueDate: "2026-12-30T14:00:00.000Z",
      maxScore: 7.5,
    });
  });

  await test("update body: only changed fields, never the class; null when nothing changed", () => {
    const d = M.draftFrom(original);
    assert.equal(M.updatePayload(d, original), null);
    assert.equal(M.isDirty(d, M.draftFrom(original)), false);
    const changed = { ...d, title: "Bài chương 4", classId: "other", dueDate: new Date("2026-12-31T14:00:00Z") };
    assert.deepEqual(M.updatePayload(changed, original), {
      title: "Bài chương 4",
      dueDate: "2026-12-31T14:00:00.000Z",
    });
    assert.deepEqual(M.updatePayload({ ...d, maxScore: "20", description: "" }, original), {
      description: "",
      maxScore: 20,
    });
    assert.equal(M.isDirty({ ...d, title: "Bài chương 3 " }, M.draftFrom(original)), false);
  });

  await test("locks from submissionCount / gradedCount", () => {
    assert.deepEqual(M.locksFor(null), { known: false, deleteLocked: false, maxScoreLocked: false });
    assert.deepEqual(M.locksFor({ submissionCount: 3, gradedCount: 0 }), { known: true, deleteLocked: true, maxScoreLocked: false });
    assert.deepEqual(M.locksFor({ submissionCount: 3, gradedCount: 1 }), { known: true, deleteLocked: true, maxScoreLocked: true });
    assert.equal(M.countsFromDetail({ submissionCount: 2 }), null);
    assert.deepEqual(M.countsFromDetail({ submissionCount: 2, gradedCount: 0 }), { submissionCount: 2, gradedCount: 0 });
  });

  await test("server refusals → Vietnamese messages", () => {
    assert.deepEqual(M.manageErrorMessage(httpError(400, "ASSIGNMENT_DUE_IN_PAST"), "create"), {
      message: M.MSG_DUE_IN_PAST, leave: false, field: "dueDate",
    });
    assert.equal(M.manageErrorMessage(httpError(409, "ASSIGNMENT_HAS_SUBMISSIONS"), "delete").message, "Bài đã có học sinh nộp, không xoá được");
    assert.equal(M.manageErrorMessage(httpError(409, "ASSIGNMENT_HAS_SUBMISSIONS"), "update").message, "Bài đã có học sinh nộp, không đổi lớp được");
    const grades = M.manageErrorMessage(httpError(409, "ASSIGNMENT_HAS_GRADES"), "update");
    assert.equal(grades.message, "Bài đã có điểm, không đổi được điểm tối đa");
    assert.equal(grades.field, "maxScore");
    const gone = M.manageErrorMessage(httpError(404), "create");
    assert.equal(gone.message, "Bạn không còn dạy lớp này");
    assert.equal(gone.leave, true);
    assert.equal(M.manageErrorMessage(new Error("Network Error"), "create"), null);
    assert.equal(M.manageErrorMessage(httpError(400), "create"), null);
  });

  await test("API: create, update, delete hit the right routes", async () => {
    calls.length = 0;
    routes["POST /assignments"] = (b) => ({ _id: "n1", ...b, classId: { _id: b.classId, name: "Toán 9A" } });
    routes["PATCH /assignments/a1"] = (b) => ({ ...original, _id: "a1", ...b, classId: { _id: "c1", name: "Toán 9A" } });
    routes["DELETE /assignments/a1"] = { message: "ok" };
    const created = await M.createAssignment({ ...M.emptyDraft(NOW, "c1"), title: "Bài 1" });
    assert.equal(created.className, "Toán 9A");
    const updated = await M.updateAssignment("a1", { title: "Mới" });
    assert.equal(updated.title, "Mới");
    await M.deleteAssignment("a1");
    assert.deepEqual(calls.map((c) => `${c[0]} ${c[1]}`), ["POST /assignments", "PATCH /assignments/a1", "DELETE /assignments/a1"]);
    assert.equal(calls[0][2].attachments, undefined);
  });

  await test("editable assignment: counts from detail, else from submissions, else unknown", async () => {
    routes["GET /assignments/a1"] = { _id: "a1", title: "T", classId: "c1", dueDate: NOW.toISOString(), maxScore: 10, submissionCount: 4, gradedCount: 2 };
    calls.length = 0;
    let r = await M.fetchEditableAssignment("a1");
    assert.deepEqual(r.counts, { submissionCount: 4, gradedCount: 2 });
    assert.equal(calls.length, 1, "no extra call when the detail has the counts");

    routes["GET /assignments/a1"] = { _id: "a1", title: "T", classId: "c1", dueDate: NOW.toISOString(), maxScore: 10 };
    routes["GET /submissions/assignment/a1"] = [{ _id: "s1", graded: true }, { _id: "s2", score: 8 }, { _id: "s3" }];
    r = await M.fetchEditableAssignment("a1");
    assert.deepEqual(r.counts, { submissionCount: 3, gradedCount: 2 });

    routes["GET /submissions/assignment/a1"] = new Error("Network Error");
    r = await M.fetchEditableAssignment("a1");
    assert.equal(r.counts, null);
    assert.equal(r.assignment._id, "a1");
  });

  await test("teachable classes come from GET /classes", async () => {
    routes["GET /classes"] = [{ _id: "c9", name: "Toán 8", status: "active" }];
    assert.deepEqual(await M.fetchTeachableClasses(), [{ _id: "c9", name: "Toán 8" }]);
  });

  await test("who gave the assignment is kept (teacher list shows colleagues' too)", () => {
    const base = { _id: "x", classId: "c1", dueDate: NOW.toISOString(), maxScore: 10 };
    const byObj = A.normalizeAssignment({ ...base, createdBy: { _id: "t2", name: "Cô Lan" } });
    assert.equal(byObj.createdById, "t2");
    assert.equal(byObj.teacherName, "Cô Lan");
    assert.equal(A.normalizeAssignment({ ...base, createdBy: "t3" }).createdById, "t3");
    assert.equal(A.normalizeAssignment(base).createdById, undefined);
  });

  await test("flash message is shown once", () => {
    M.setFlash("Đã giao bài cho lớp Toán 9A");
    assert.equal(M.takeFlash(), "Đã giao bài cho lớp Toán 9A");
    assert.equal(M.takeFlash(), null);
  });

  console.log(`${passed} passed`);
  if (process.exitCode) console.log("Some tests FAILED");
})();
