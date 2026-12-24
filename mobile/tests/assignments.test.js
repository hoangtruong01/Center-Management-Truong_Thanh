// lib/assignments/api.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const source = fs.readFileSync(path.join(ROOT, "lib/assignments/api.ts"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

// Fake api: routes -> data
const routes = {};
const calls = [];
const fakeApi = {
  get: async (url, opts) => {
    calls.push(["GET", url, opts]);
    const r = routes[url];
    if (r instanceof Error) throw r;
    if (r === undefined) throw Object.assign(new Error("404"), { response: { status: 404 } });
    return { data: r };
  },
  post: async (url, body) => {
    calls.push(["POST", url, body]);
    return { data: { _id: "new", assignmentId: body.assignmentId, studentId: "s1", submittedAt: new Date().toISOString(), status: "submitted", fileUrls: [], content: body.content } };
  },
};
const mod = { exports: {} };
new Function("require", "module", "exports", js)(
  (name) => (name === "@/lib/api" ? { __esModule: true, default: fakeApi } : require(name)),
  mod,
  mod.exports,
);
const A = mod.exports;

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  const now = new Date(2026, 11, 23, 10, 0); // 23/12 10:00
  const mk = (due) => A.normalizeAssignment({ _id: "a", title: "T", classId: { _id: "c1", name: "Toán 9A" }, type: "assignment", dueDate: due.toISOString(), maxScore: 10 });

  await test("state open / due today / overdue", () => {
    assert.equal(A.stateOf(mk(new Date(2026, 11, 26, 23, 59)), undefined, now), "open");
    assert.equal(A.stateOf(mk(new Date(2026, 11, 23, 21, 0)), undefined, now), "due_today");
    assert.equal(A.stateOf(mk(new Date(2026, 11, 22, 23, 59)), undefined, now), "overdue");
    // due earlier today = overdue, not "due today"
    assert.equal(A.stateOf(mk(new Date(2026, 11, 23, 8, 0)), undefined, now), "overdue");
  });

  await test("state with submission", () => {
    const a = mk(new Date(2026, 11, 26));
    const s = A.normalizeSubmission({ _id: "s", assignmentId: "a", studentId: "u", submittedAt: now.toISOString(), status: "late", graded: false });
    assert.equal(A.stateOf(a, s, now), "late");
    assert.equal(A.stateOf(a, { ...s, status: "submitted" }, now), "submitted");
    assert.equal(A.stateOf(a, { ...s, graded: true, grade: 8.5 }, now), "graded");
  });

  await test("pill labels", () => {
    const open = mk(new Date(2026, 11, 26, 23, 59));
    assert.equal(A.pillFor({ assignment: open, state: "open" }, now).label, "Còn 3 ngày");
    const tomorrow = mk(new Date(2026, 11, 24, 9, 0));
    assert.equal(A.pillFor({ assignment: tomorrow, state: "open" }, now).label, "Còn 1 ngày");
    const over = mk(new Date(2026, 11, 22, 23, 59));
    assert.equal(A.pillFor({ assignment: over, state: "overdue" }, now).label, "Quá hạn 1 ngày");
    const overToday = mk(new Date(2026, 11, 23, 8, 0));
    assert.equal(A.pillFor({ assignment: overToday, state: "overdue" }, now).label, "Quá hạn");
    const sub = { grade: 8.5, maxScore: 10 };
    assert.equal(A.pillFor({ assignment: open, submission: sub, state: "graded" }, now).label, "8,5 / 10");
  });

  await test("formatDue", () => {
    assert.equal(A.formatDue(new Date(2026, 11, 26, 23, 59)), "23:59, thứ Bảy 26/12");
  });

  await test("normalizeSubmission reads fileUrls, falls back to fileUrl", () => {
    assert.deepEqual(A.normalizeSubmission({ _id: 1, fileUrls: ["a", "b"], fileUrl: "a" }).fileUrls, ["a", "b"]);
    assert.deepEqual(A.normalizeSubmission({ _id: 1, fileUrl: "x" }).fileUrls, ["x"]);
    assert.deepEqual(A.normalizeSubmission({ _id: 1 }).fileUrls, []);
    assert.equal(A.normalizeSubmission({ _id: 1, assignmentId: { _id: "a9", title: "t" }, studentId: { _id: "u", name: "Lan" } }).studentName, "Lan");
  });

  await test("fetchStudentAssignments: one call to /assignments/my, grade + feedback merged", async () => {
    routes["/assignments/my"] = {
      studentId: "u1",
      classes: [{ _id: "c1", name: "Toán 9A" }],
      counts: { total: 2 },
      items: [
        { assignment: { _id: "a1", title: "B1", classId: "c1", className: "Toán 9A", teacherName: "Thầy An", dueDate: "2030-01-01T16:59:00.000Z", maxScore: 10, type: "assignment", attachments: [] }, state: "due_today", submission: null, grade: null },
        { assignment: { _id: "a2", title: "B2", classId: "c1", className: "Toán 9A", dueDate: "2020-01-01", maxScore: 10, type: "test" }, state: "graded",
          submission: { _id: "s1", submittedAt: now.toISOString(), status: "late", content: "x", fileUrls: ["/submissions/files/0123456789abcdef01234567"] },
          grade: { score: 8.5, maxScore: 10, feedback: "Làm tốt", gradedAt: now.toISOString() } },
      ],
    };
    calls.length = 0;
    const r = await A.fetchStudentAssignments("u1");
    assert.equal(calls.length, 1);
    assert.equal(calls[0][2].params, undefined); // student: no id sent
    assert.equal(r.items[0].state, "due_today"); // server state kept
    assert.equal(r.items[0].assignment.className, "Toán 9A");
    assert.equal(r.items[0].assignment.teacherName, "Thầy An");
    const s = r.items[1].submission;
    assert.equal(s.graded, true);
    assert.equal(s.grade, 8.5);
    assert.equal(s.feedback, "Làm tốt");
    assert.equal(s.status, "late");
    assert.equal(s.assignmentId, "a2");
    assert.equal(A.pillFor(r.items[1]).label, "8,5 / 10");
    assert.deepEqual(r.classes, [{ _id: "c1", name: "Toán 9A" }]);
    calls.length = 0;
    await A.fetchStudentAssignments("child1", { asParent: true });
    assert.deepEqual(calls[0][2], { params: { studentId: "child1" } });
  });

  await test("normalizeSubmission reads files names, score and feedback", () => {
    const s = A.normalizeSubmission({ _id: "s", assignmentId: "a", studentId: "u", submittedAt: now.toISOString(), status: "submitted", graded: false, grade: null,
      fileUrls: ["/submissions/files/x"], files: [{ fileUrl: "/submissions/files/x", fileName: "Bài làm.pdf" }], score: 7, maxScore: 10, feedback: "Ổn", gradedAt: now.toISOString() });
    assert.equal(s.fileNames["/submissions/files/x"], "Bài làm.pdf");
    assert.equal(s.graded, true);
    assert.equal(s.grade, 7);
    assert.equal(s.feedback, "Ổn");
    const u = A.normalizeSubmission({ _id: "s", assignmentId: "a", studentId: "u", submittedAt: now.toISOString(), status: "submitted", score: null, feedback: null });
    assert.equal(u.graded, false);
    assert.equal(u.feedback, undefined);
  });

  await test("gradeSubmission: feedback omitted on first grade if empty, always sent on regrade", async () => {
    calls.length = 0;
    await A.gradeSubmission({ submissionId: "s1", score: 8, feedback: "  " });
    assert.deepEqual(calls[0][2], { submissionId: "s1", score: 8 });
    await A.gradeSubmission({ submissionId: "s1", score: 9, feedback: "", regrade: true });
    assert.deepEqual(calls[1][2], { submissionId: "s1", score: 9, feedback: "" });
    await A.gradeSubmission({ submissionId: "s1", score: 9, feedback: " Tốt ", regrade: true });
    assert.deepEqual(calls[2][2], { submissionId: "s1", score: 9, feedback: "Tốt" });
  });

  await test("gradeErrorMessage: SCORE_EXCEEDS_MAX and 404", () => {
    const e = (status, data) => ({ response: { status, data } });
    assert.equal(A.gradeErrorMessage(e(400, { code: "SCORE_EXCEEDS_MAX", maxScore: 9.5 })), "Điểm không được lớn hơn 9,5.");
    assert.ok(A.gradeErrorMessage(e(404, { message: "Không tìm thấy dữ liệu" })).includes("không dạy lớp"));
    assert.equal(A.gradeErrorMessage(e(400, { message: "Khác" })), null);
  });

  await test("submitAssignment trims content and omits empty fields", async () => {
    calls.length = 0;
    await A.submitAssignment({ assignmentId: "a1", content: "  bài làm  ", fileUrls: [] });
    assert.deepEqual(calls[0], ["POST", "/submissions", { assignmentId: "a1", content: "bài làm" }]);
  });

  await test("fetchAssignmentSubmissions: not submitted from roster, grades map", async () => {
    routes["/assignments/a1"] = { _id: "a1", title: "B1", classId: { _id: "c1", name: "Toán" }, dueDate: "2030-01-01", maxScore: 10, type: "assignment" };
    routes["/submissions/assignment/a1"] = [{ _id: "s1", assignmentId: "a1", studentId: { _id: "u1", name: "Lan" }, submittedAt: now.toISOString(), status: "submitted", graded: true, grade: 7 }];
    routes["/classes/c1"] = { _id: "c1", studentIds: [{ _id: "u1", name: "Lan" }, { _id: "u2", name: "Minh" }] };
    routes["/grades/assignment/a1"] = [{ studentId: { _id: "u1" }, score: 7, feedback: "Tốt" }];
    const r = await A.fetchAssignmentSubmissions("a1");
    assert.deepEqual(r.notSubmitted, [{ _id: "u2", name: "Minh" }]);
    assert.equal(r.rosterKnown, true);
    assert.equal(r.grades.get("u1").feedback, "Tốt");
    // roster as plain ids -> unknown, no false "everyone submitted"
    routes["/classes/c1"] = { _id: "c1", studentIds: ["u1", "u2"] };
    const r2 = await A.fetchAssignmentSubmissions("a1");
    assert.equal(r2.rosterKnown, false);
  });

  console.log(`\n${passed} passed`);
})();

