// lib/makeup/requests.ts: teacher asks for a make-up session (draft (4)).
// Run from mobile/: npm run test:unit  (TZ is pinned to Vietnam below)
process.env.TZ = "Asia/Ho_Chi_Minh";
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
  if (r instanceof Error || (r && r.response)) return Promise.reject(r);
  if (typeof r === "function") return Promise.resolve({ data: r(body) });
  if (r === undefined) return Promise.reject({ response: { status: 404, data: {} } });
  return Promise.resolve({ data: r });
};
const fakeApi = {
  get: (u, o) => reply("GET", u, o),
  post: (u, b) => reply("POST", u, b),
  patch: (u, b) => reply("PATCH", u, b),
};
const E = load("lib/errors.ts", {});
const CH = load("lib/schedule/changed.ts", {});
const SE = load("lib/schedule/session-errors.ts", { "@/lib/errors": E });
const M = load("lib/makeup/requests.ts", {
  "@/lib/api": { __esModule: true, default: fakeApi },
  "@/lib/errors": E,
  "@/lib/schedule/session-errors": SE,
  "@/lib/schedule/changed": CH,
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const ME = "t1";
const NOW = new Date("2026-12-23T10:00:00+07:00"); // Wednesday
const CLS = { _id: "c1", name: "Toán 9A", schedule: [{ dayOfWeek: 4, startTime: "17:30", endTime: "19:00" }, { dayOfWeek: 6, startTime: "08:00", endTime: "10:00" }] };
const httpError = (status, code) => ({ response: { status, data: code ? { code } : {} } });

(async () => {
  await test("status: pending / approved / refused / withdrawn / cancelled after approval", () => {
    assert.equal(M.requestStatusOf({ status: "pending" }), "pending");
    assert.equal(M.requestStatusOf({ status: "approved" }), "approved");
    assert.equal(M.requestStatusOf({ status: "cancelled", createdBy: ME, cancelledBy: "admin" }), "rejected");
    assert.equal(M.requestStatusOf({ status: "cancelled", createdBy: { _id: ME }, cancelledBy: ME }), "withdrawn");
    assert.equal(M.requestStatusOf({ status: "cancelled", createdBy: ME, cancelledBy: "admin", approvedAt: "2026-12-20" }), "cancelled");
    assert.deepEqual(["pending", "approved", "rejected", "withdrawn", "cancelled"].map(M.tabOf), ["pending", "approved", "closed", "closed", "closed"]);
  });

  await test("my requests: only make-up sessions I created, newest first, refusal reason kept", () => {
    const list = M.pickMyRequests([
      { _id: "a", type: "makeup", status: "pending", createdBy: ME, classId: { _id: "c1", name: "Toán 9A" }, startTime: "2026-12-27T11:00:00Z", endTime: "2026-12-27T12:30:00Z", note: "GV ốm" },
      { _id: "b", type: "makeup", status: "cancelled", createdBy: ME, cancelledBy: "adm", cancelReason: " Trùng phòng ", classId: "c2", startTime: "2026-12-29T11:00:00Z", endTime: "2026-12-29T12:30:00Z" },
      { _id: "c", type: "makeup", status: "approved", createdBy: "admin", startTime: "2026-12-30T11:00:00Z", endTime: "2026-12-30T12:00:00Z" },
      { _id: "d", type: "regular", status: "approved", createdBy: ME, startTime: "2026-12-31T11:00:00Z", endTime: "2026-12-31T12:00:00Z" },
    ], ME);
    assert.deepEqual(list.map((r) => r._id), ["b", "a"]);
    assert.equal(list[0].status, "rejected");
    assert.equal(list[0].cancelReason, "Trùng phòng");
    assert.equal(list[0].className, "Lớp học");
    assert.equal(list[1].className, "Toán 9A");
  });

  await test("defaults: tomorrow, the class's usual slot for that weekday, else 18:00 + 90'", () => {
    const d = M.emptyDraft(CLS, NOW);
    assert.equal(d.date.getDate(), 24); // Thursday
    assert.deepEqual([d.start, d.end], ["17:30", "19:00"]);
    const fri = M.emptyDraft(CLS, NOW, new Date("2026-12-25T12:00:00+07:00"));
    assert.deepEqual([fri.start, fri.end], ["17:30", "19:00"], "no lesson on Friday → first lesson of the class");
    const none = M.emptyDraft(undefined, NOW);
    assert.deepEqual([none.classId, none.start, none.end], ["", "18:00", "19:30"]);
    const past = M.emptyDraft(CLS, NOW, new Date("2026-12-20T12:00:00+07:00"));
    assert.equal(past.date.getDate(), 24, "a past day from the schedule falls back to tomorrow");
  });

  await test("validation: class, time order, not in the past, reason ≥ 5 characters", () => {
    const ok = { ...M.emptyDraft(CLS, NOW), reason: "GV nghỉ ốm" };
    assert.deepEqual(M.validateDraft(ok, NOW), {});
    const e = M.validateDraft({ ...ok, classId: "", end: "17:00", reason: " abc " }, NOW);
    assert.equal(e.classId, "Vui lòng chọn lớp");
    assert.equal(e.time, "Giờ kết thúc phải sau giờ bắt đầu");
    assert.match(e.reason, /tối thiểu 5 ký tự/);
    const past = { ...ok, date: new Date("2026-12-23T12:00:00+07:00"), start: "09:00", end: "10:00" };
    assert.equal(M.validateDraft(past, NOW).time, "Không chọn thời điểm đã qua");
  });

  await test("create body: makeup type, title, ISO times; missed session in the note until BE takes the id", () => {
    const d = { ...M.emptyDraft(CLS, NOW), reason: "  GV nghỉ ốm ", room: " P.201 ", originalSessionId: "s9", originalLabel: "T5 18/12 17:30" };
    const body = M.createPayload(d, "Toán 9A", false);
    assert.deepEqual(body, {
      classId: "c1",
      type: "makeup",
      title: "Học bù · Toán 9A",
      startTime: "2026-12-24T10:30:00.000Z",
      endTime: "2026-12-24T12:00:00.000Z",
      note: "Bù cho buổi T5 18/12 17:30. GV nghỉ ốm",
      room: "P.201",
    });
    const withId = M.createPayload(d, "Toán 9A", true);
    assert.equal(withId.originalSessionId, "s9");
    assert.equal(withId.note, "GV nghỉ ốm");
    assert.equal(M.reasonOf(body.note), "GV nghỉ ốm");
  });

  await test("change time of a pending request: only changed fields; resend keeps class, room, reason", () => {
    const r = M.normalizeRequest({ _id: "a", type: "makeup", status: "pending", classId: { _id: "c1", name: "Toán 9A" }, startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z", room: "P.1", note: "Bù cho buổi T5 18/12 17:30. GV ốm" });
    const d = M.draftFromRequest(r);
    assert.equal(M.updatePayload(d, r), null);
    assert.equal(M.isDirty(d, M.draftFromRequest(r)), false);
    assert.deepEqual(M.updatePayload({ ...d, start: "18:00", end: "19:30" }, r), {
      startTime: "2026-12-27T11:00:00.000Z",
      endTime: "2026-12-27T12:30:00.000Z",
    });
    const again = M.resendDraft(r, CLS, NOW);
    assert.deepEqual([again.classId, again.room, again.reason, again.originalSessionId], ["c1", "P.1", "GV ốm", ""]);
  });

  await test("missed sessions: cancelled or over, last 30 days, newest first, no make-ups", () => {
    const list = M.missedSessions([
      { _id: "old", startTime: "2026-11-01T10:30:00Z", status: "approved" },
      { _id: "past", startTime: "2026-12-18T10:30:00Z", status: "approved" },
      { _id: "cancelledFuture", startTime: "2026-12-26T10:30:00Z", status: "cancelled" },
      { _id: "future", startTime: "2026-12-26T01:00:00Z", status: "approved" },
      { _id: "mk", type: "makeup", startTime: "2026-12-19T10:30:00Z", status: "approved" },
    ], NOW);
    assert.deepEqual(list.map((m) => m._id), ["cancelledFuture", "past"]);
    assert.equal(list[1].label, "T6 18/12 17:30");
    assert.equal(list[0].cancelled, true);
  });

  await test("missed sessions: not the old slot of a moved lesson, unless that lesson is off too", async () => {
    const old = { startTime: "2026-12-18T10:30:00Z", status: "cancelled" };
    const list = M.missedSessions([
      { ...old, _id: "moved", movedToSessionId: "new" },
      { ...old, _id: "off", movedToSessionId: null },
      { ...old, _id: "older server" },
      { _id: "new", startTime: "2026-12-19T10:30:00Z", status: "approved" },
    ], NOW);
    assert.deepEqual(list.map((m) => m._id), ["new", "off", "older server"]);
  });

  const TEACHER_CLASH = { hasConflict: true, conflicts: [{ classId: { name: "Toán 8B" }, startTime: "2026-12-24T10:30:00Z", endTime: "2026-12-24T12:00:00Z" }] };

  await test("conflict check sends the slot + classId (and the request itself is excluded when editing)", async () => {
    calls.length = 0;
    routes["POST /sessions/check-conflict"] = TEACHER_CLASH;
    const d = M.emptyDraft(CLS, NOW);
    const r = await M.checkConflicts(d, "a1");
    assert.deepEqual(calls[0][2], { startTime: "2026-12-24T10:30:00.000Z", endTime: "2026-12-24T12:00:00.000Z", excludeSessionId: "a1", classId: "c1" });
    assert.equal(calls.length, 1);
    assert.equal(M.conflictText(r.teacher), "Trùng lịch dạy của bạn: Toán 8B 17:30–19:00");
    assert.equal(r.students, null, "no studentConflicts in the response → nothing shown");
  });

  await test("student clashes, teacher response (names only, no `sessions` key)", async () => {
    routes["POST /sessions/check-conflict"] = {
      hasConflict: false,
      conflicts: [],
      studentConflicts: { total: 2, items: [{ studentId: "s1", studentName: "Lê An" }, { studentId: "s2", studentName: " Trần Bình " }] },
    };
    const r = await M.checkConflicts(M.emptyDraft(CLS, NOW));
    assert.deepEqual(r.teacher, []);
    assert.deepEqual(r.students, { total: 2, names: ["Lê An", "Trần Bình"] });
    assert.equal(M.studentConflictText(r.students), "2 học sinh có lịch học lớp khác vào giờ này: Lê An, Trần Bình.");
    assert.equal(M.STUDENT_CONFLICT_NOTE, "Bạn vẫn gửi yêu cầu được; trung tâm sẽ xem khi duyệt.");
  });

  await test("student clashes, admin response (with sessions): same reading; > 5 names → 'và N học sinh khác'", () => {
    const items = ["A", "B", "C", "D", "E", "G", "H"].map((n, i) => ({
      studentId: `s${i}`,
      studentName: `HS ${n}`,
      sessions: [{ sessionId: "x", classId: "c9", className: "Lý 9", teacherName: null, startTime: "2026-12-24T10:30:00Z", endTime: "2026-12-24T12:00:00Z", status: "approved" }],
    }));
    const sc = M.parseStudentConflicts({ conflicts: [], studentConflicts: { total: 7, items } });
    assert.equal(sc.total, 7);
    assert.equal(
      M.studentConflictText(sc),
      "7 học sinh có lịch học lớp khác vào giờ này: HS A, HS B, HS C, HS D, HS E và 2 học sinh khác.",
    );
    assert.equal(M.studentConflictText({ total: 0, names: [] }), null);
    assert.equal(M.studentConflictText(M.parseStudentConflicts({ studentConflicts: { total: 3, items: [] } })), "3 học sinh có lịch học lớp khác vào giờ này.");
    assert.equal(M.parseStudentConflicts({ conflicts: [] }), null);
  });

  await test("older server: 400 to classId → asked once more without it, teacher warning kept, no error", async () => {
    calls.length = 0;
    routes["POST /sessions/check-conflict"] = (body) => {
      if (body.classId) throw httpError(400);
      return TEACHER_CLASH;
    };
    const fake = fakeApi.post;
    fakeApi.post = (u, b) => {
      calls.push(["POST", u, b]);
      try { return Promise.resolve({ data: routes[`POST ${u}`](b) }); } catch (e) { return Promise.reject(e); }
    };
    try {
      const r = await M.checkConflicts(M.emptyDraft(CLS, NOW));
      assert.equal(calls.length, 2);
      assert.equal(calls[0][2].classId, "c1");
      assert.equal("classId" in calls[1][2], false);
      assert.equal(r.teacher.length, 1);
      assert.equal(r.students, null);
    } finally {
      fakeApi.post = fake;
    }
  });

  await test("class out of scope: 404 → students dropped, teacher part from a call without classId", async () => {
    calls.length = 0;
    const fake = fakeApi.post;
    fakeApi.post = (u, b) => {
      calls.push(["POST", u, b]);
      return b.classId ? Promise.reject(httpError(404, "NOT_FOUND")) : Promise.resolve({ data: { hasConflict: false, conflicts: [] } });
    };
    try {
      const r = await M.checkConflicts(M.emptyDraft(CLS, NOW));
      assert.equal(calls.length, 2);
      assert.deepEqual(r, { teacher: [], students: null });
    } finally {
      fakeApi.post = fake;
    }
  });

  await test("other errors (offline, 500) are not retried: the form shows 'Chưa kiểm tra được'", async () => {
    calls.length = 0;
    const fake = fakeApi.post;
    fakeApi.post = (u, b) => {
      calls.push(["POST", u, b]);
      return Promise.reject(httpError(500));
    };
    try {
      await assert.rejects(M.checkConflicts(M.emptyDraft(CLS, NOW)));
      assert.equal(calls.length, 1);
    } finally {
      fakeApi.post = fake;
    }
  });

  await test("student clashes never block sending (form: only the teacher's own clash blocks)", () => {
    const src = fs.readFileSync(path.join(ROOT, "app/makeup/form.tsx"), "utf8");
    assert.match(src, /const blocked = conflictState === "conflict" \|\| conflictState === "checking";/);
    assert.match(src, /setConflictState\(teacher\.length > 0 \? "conflict" : "ok"\)/);
    assert.doesNotMatch(src, /blocked[^\n]*studentConflicts/);
    assert.doesNotMatch(src, /students[^\n]*"conflict"/);
  });

  await test("errors → Vietnamese, field to highlight, leave on 404", () => {
    assert.deepEqual(M.requestErrorMessage(httpError(409), "f"), { message: "Lớp đã có buổi học vào giờ này", leave: false, field: "time" });
    const busy = { response: { status: 409, data: { code: "TEACHER_CONFLICT", conflicts: [{ className: "Toán 9B" }] } } };
    assert.deepEqual(M.requestErrorMessage(busy, "f"), { message: "Giáo viên đã có buổi của lớp Toán 9B vào giờ này.", leave: false, field: "time" });
    const hidden = { response: { status: 409, data: { code: "TEACHER_CONFLICT", message: "Giáo viên đã có lịch khác", conflicts: [{ sessionId: null, classId: null, className: "" }] } } };
    assert.equal(M.requestErrorMessage(hidden, "f").message, "Giáo viên đã có lịch khác");
    assert.equal(M.requestErrorMessage(httpError(400, "SESSION_IN_PAST"), "f").message, "Không tạo hoặc dời buổi học vào thời điểm đã qua.");
    assert.equal(M.requestErrorMessage(httpError(400, "SESSION_INVALID_ORIGINAL"), "f").field, "original");
    assert.equal(M.requestErrorMessage(httpError(404), "f").leave, true);
    assert.equal(M.requestErrorMessage({ message: "Network Error" }, "Chưa gửi được yêu cầu, thử lại").message, "Chưa gửi được yêu cầu, thử lại");
  });

  await test("list: /sessions/my-requests when available, else the teacher's schedule filtered", async () => {
    calls.length = 0;
    delete routes["GET /sessions/my-requests"];
    routes["GET /sessions/schedule"] = [{ _id: "x", type: "makeup", status: "pending", createdBy: ME, startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" }];
    let list = await M.fetchMyRequests(ME, NOW);
    assert.deepEqual(calls.map((c) => c[1]), ["/sessions/my-requests", "/sessions/schedule"]);
    assert.equal(calls[1][2].params.teacherId, ME);
    assert.equal(list[0]._id, "x");

    calls.length = 0;
    routes["GET /sessions/my-requests"] = [{ _id: "y", type: "makeup", status: "approved", createdBy: ME, startTime: "2026-12-28T10:30:00Z", endTime: "2026-12-28T12:00:00Z" }];
    list = await M.fetchMyRequests(ME, NOW);
    assert.deepEqual(calls.map((c) => c[1]), ["/sessions/my-requests"]);
    assert.equal(list[0].status, "approved");

    routes["GET /sessions/my-requests"] = httpError(500);
    await assert.rejects(M.fetchMyRequests(ME, NOW));
  });

  await test("create / change / withdraw hit the agreed routes", async () => {
    calls.length = 0;
    routes["POST /sessions"] = (b) => ({ _id: "n", ...b, status: "pending", createdBy: ME });
    routes["PATCH /sessions/n"] = (b) => ({ _id: "n", type: "makeup", startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z", status: b.status || "pending", cancelledBy: ME, createdBy: ME });
    const created = await M.createRequest({ classId: "c1", type: "makeup", startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" });
    assert.equal(created.status, "pending");
    await M.updateRequest("n", { room: "P.2" });
    await M.withdrawRequest("n");
    assert.deepEqual(calls.map((c) => `${c[0]} ${c[1]}`), ["POST /sessions", "PATCH /sessions/n", "PATCH /sessions/n"]);
    assert.deepEqual(calls[2][2], { status: "cancelled" });
  });

  await test("flags on since BE 0cc56d3; default payload sends originalSessionId, note has no prefix", () => {
    assert.equal(M.ORIGINAL_SESSION_ENABLED, true);
    assert.equal(M.WITHDRAW_ENABLED, true);
    const d = { ...M.emptyDraft(CLS, NOW), reason: "GV ốm, xin bù", originalSessionId: "o1", originalLabel: "T5 18/12 17:30" };
    const body = M.createPayload(d, "Toán 9A");
    assert.equal(body.originalSessionId, "o1");
    assert.equal(body.note, "GV ốm, xin bù");
  });

  await test("my-requests shape (ids as strings): refused vs withdrawn vs cancelled after approval", () => {
    // As BE returns it: classId populated, createdBy / cancelledBy plain ids
    const base = { _id: "r1", type: "makeup", classId: { _id: "c1", name: "Toán 9A" }, createdBy: "665f00000000000000000001", startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" };
    const list = [
      { ...base, _id: "a", status: "cancelled", cancelledBy: "665f00000000000000000001" },
      { ...base, _id: "b", status: "cancelled", cancelledBy: "665f0000000000000000aaaa", cancelReason: " Hết phòng " },
      { ...base, _id: "c", status: "cancelled", cancelledBy: "665f0000000000000000aaaa", approvedAt: "2026-12-20T03:00:00Z" },
      { ...base, _id: "d", type: "exam", status: "pending" },
    ];
    const mine = M.pickMyRequests(list, "665f00000000000000000001");
    assert.deepEqual(mine.map((r) => [r._id, r.status]).sort(), [["a", "withdrawn"], ["b", "rejected"], ["c", "cancelled"]]);
    assert.equal(mine.find((r) => r._id === "b").cancelReason, "Hết phòng");
    assert.equal(mine[0].className, "Toán 9A");
  });

  await test("detail: read from my-requests (keeps cancelledBy), else /sessions/:id", async () => {
    calls.length = 0;
    routes["GET /sessions/my-requests"] = [{ _id: "w", type: "makeup", status: "cancelled", createdBy: ME, cancelledBy: ME, startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" }];
    routes["GET /sessions/w"] = { _id: "w", type: "makeup", status: "cancelled", startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" };
    let r = await M.fetchRequest("w");
    assert.equal(r.status, "withdrawn");
    assert.deepEqual(calls.map((c) => c[1]), ["/sessions/my-requests"]);

    calls.length = 0;
    routes["GET /sessions/old"] = { _id: "old", type: "makeup", status: "pending", startTime: "2026-12-27T10:30:00Z", endTime: "2026-12-27T12:00:00Z" };
    r = await M.fetchRequest("old");
    assert.equal(r.status, "pending");
    assert.deepEqual(calls.map((c) => c[1]), ["/sessions/my-requests", "/sessions/old"]);

    delete routes["GET /sessions/my-requests"]; // older server: 404
    calls.length = 0;
    r = await M.fetchRequest("old");
    assert.deepEqual(calls.map((c) => c[1]), ["/sessions/my-requests", "/sessions/old"]);

    routes["GET /sessions/my-requests"] = httpError(500);
    await assert.rejects(M.fetchRequest("old"));
  });

  await test("withdrawing a change of time: follows the status sent back, never says cancelled by itself", async () => {
    // As BE returns it: classId not populated, back to the approved time
    const back = { _id: "m", type: "makeup", classId: "c1", createdBy: ME, approvedAt: "2026-12-20T03:00:00Z", startTime: new Date(2026, 11, 28, 18, 0).toISOString(), endTime: new Date(2026, 11, 28, 19, 30).toISOString() };
    routes["PATCH /sessions/m"] = { ...back, status: "approved" };
    CH.takeScheduleChanged();
    const on = await M.withdrawRequest("m");
    assert.equal(on.status, "approved");
    assert.equal(M.withdrawnMoveText(on), "Buổi học vẫn diễn ra theo giờ đã duyệt: T2 28/12 · 18:00–19:30.");
    assert.equal(CH.takeScheduleChanged(), true, "the timetable loads again");
    assert.equal(CH.takeScheduleChanged(), false, "once");

    // The approved time is over: the lesson is off, with the server's reason
    routes["PATCH /sessions/m"] = { ...back, status: "cancelled", cancelledBy: ME, cancelReason: "Giáo viên đã rút yêu cầu dời giờ" };
    const off = await M.withdrawRequest("m");
    assert.equal(off.status, "cancelled", "it was approved: not a withdrawn request");
    assert.match(M.withdrawnMoveText(off), /T2 28\/12 · 18:00–19:30 đã nghỉ/);

    // A make-up request never approved: withdrawn, as before
    routes["PATCH /sessions/m"] = { ...back, status: "cancelled", cancelledBy: ME, approvedAt: null };
    assert.equal(M.withdrawnMoveText(await M.withdrawRequest("m")), null);
    const screen = fs.readFileSync(path.join(ROOT, "app/makeup/[id].tsx"), "utf8");
    assert.ok(screen.includes("withdrawnMoveText(await withdrawRequest(req._id))"));
    assert.ok(fs.readFileSync(path.join(ROOT, "app/(tabs)/schedule.tsx"), "utf8").includes("if (takeScheduleChanged()) loadSchedule(true);"));
  });

  await test("409 with a known reason shows it, not \"giờ này đã có buổi\"", () => {
    for (const code of ["RECORD_ARCHIVED", "SESSION_OLD_SLOT_RESTORED"]) {
      const text = "Giáo viên đã được lưu trữ, hãy chọn giáo viên khác";
      const e = M.requestErrorMessage({ response: { status: 409, data: { code, message: text } } }, "f");
      assert.deepEqual(e, { message: text, leave: false });
    }
  });

  await test("withdraw refused after the centre acted (403 FIELD_ADMIN_ONLY)", () => {
    const e = M.requestErrorMessage(httpError(403, "SESSION_FIELD_ADMIN_ONLY"), "x");
    assert.equal(e.leave, false);
    assert.match(e.message, /không rút được/);
  });

  console.log(`${passed} passed`);
  if (process.exitCode) console.log("Some tests FAILED");
})();
