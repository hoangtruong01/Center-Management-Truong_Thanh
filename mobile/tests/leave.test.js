// lib/leave (ask leave, parent) — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ts = require("typescript");
const ROOT = path.join(__dirname, "..");

const calls = [];
let answer = () => ({ data: {} });
const ask = (method) => async (url, a, b) => {
  calls.push({ method, url, body: a, options: b });
  return answer(method, url, a);
};
const api = { get: ask("get"), post: ask("post"), delete: ask("delete") };
const effects = [];
const pushed = [];
const params = {};
const stubs = {
  "@/lib/api": { __esModule: true, default: api },
  "react-native": { Platform: { OS: "ios" }, Linking: {}, StyleSheet: { create: (x) => x }, View: "View", Text: "Text" },
  "expo-file-system/legacy": {},
  "expo-sharing": {},
  "expo-intent-launcher": {},
  react: { useEffect: (fn) => effects.push(fn) },
  "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
  "expo-router": {
    useLocalSearchParams: () => params,
    router: { push: (to) => pushed.push(to), setParams: (p) => pushed.push({ setParams: p }) },
  },
  "@/components/ui/PressScale": { PressScale: "PressScale" },
};
const cache = {};
function load(file) {
  if (cache[file]) return cache[file].exports;
  const mod = (cache[file] = { exports: {} });
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const need = (name) => {
    if (stubs[name]) return stubs[name];
    const base = name.startsWith("@/") ? name.slice(2) : path.posix.join(path.posix.dirname(file), name);
    const found = [`${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(path.join(ROOT, f)));
    if (!found) throw new Error(`no module ${name}`);
    return load(found);
  };
  new Function("require", "module", "exports", js)(need, mod, mod.exports);
  return mod.exports;
}

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const form = load("lib/leave/form.ts");
const text = load("lib/leave/text.ts");
const leave = load("lib/leave/api.ts");
const photos = load("lib/leave/photos.ts");
const A = "65f0a1b2c3d4e5f601234561";
const B = "65f0a1b2c3d4e5f601234562";
// 18:00 in Vietnam
const lesson = (classId, day, more) => ({ classId, className: classId === A ? "Toán 9A" : "Tiếng Anh 9", startTime: `${day}T11:00:00.000Z`, sessionId: null, ...more });
const httpError = (status, data) => ({ isAxiosError: true, response: { status, data } });

(async () => {
  await test("first day offered: today, or the day of a lesson out of reach", () => {
    const now = Date.parse("2026-12-28T03:00:00Z");
    assert.equal(form.firstDay(undefined, now), "2026-12-28");
    assert.equal(form.firstDay("2026-12-31T11:00:00Z", now), "2026-12-28");
    assert.equal(form.firstDay("2027-01-10T11:00:00Z", now), "2026-12-28");
    assert.equal(form.firstDay("2027-01-11T11:00:00Z", now), "2027-01-11");
    assert.equal(form.firstDay("not a date", now), "2026-12-28");
    // Lesson of 23:00 asked for just after midnight in Vietnam
    assert.equal(form.firstDay("2026-12-27T16:00:00Z", Date.parse("2026-12-27T17:30:00Z")), "2026-12-27");
  });

  await test("a range never exceeds 14 days nor turns upside down", () => {
    assert.equal(form.lastDay("2026-12-28"), "2027-01-10");
    const r = { from: "2026-12-28", to: "2027-01-04" };
    assert.deepEqual(form.moveRange(r, "to", "2027-01-20"), { from: "2026-12-28", to: "2027-01-10" });
    assert.deepEqual(form.moveRange(r, "to", "2026-12-20"), { from: "2026-12-28", to: "2026-12-28" });
    assert.deepEqual(form.moveRange(r, "from", "2027-01-06"), { from: "2027-01-06", to: "2027-01-06" });
    assert.deepEqual(form.moveRange(r, "from", "2026-12-10"), { from: "2026-12-10", to: "2026-12-23" });
  });

  await test("a lesson, a reason, and words for the reason \"Khác\"", () => {
    assert.deepEqual(Object.keys(form.checkLeave({ lessons: [], reason: null, note: "" })), ["lessons", "reason"]);
    const lessons = [lesson(A, "2026-12-28")];
    assert.deepEqual(form.checkLeave({ lessons, reason: "sick", note: "" }), {});
    assert.deepEqual(Object.keys(form.checkLeave({ lessons, reason: "other", note: "  " })), ["note"]);
    assert.deepEqual(form.checkLeave({ lessons, reason: "other", note: "Đi khám" }), {});
  });

  await test("one line per class, dates in Vietnam", () => {
    const lessons = [lesson(A, "2026-12-28"), lesson(B, "2027-01-02"), lesson(A, "2026-12-31")];
    assert.equal(form.classCount(lessons), 2);
    assert.deepEqual(text.linesByClass(lessons), ["Toán 9A: 28/12, 31/12", "Tiếng Anh 9: 02/01"]);
    assert.equal(text.lessonText("2026-12-28T11:00:00Z"), "Thứ hai 28/12, 18:00");
    assert.equal(text.vnDay("2026-12-27T17:30:00Z"), "2026-12-28");
  });

  await test("history and answer of a request", () => {
    const base = { createdAt: "2026-12-27T13:15:00Z", reviewedAt: null, reviewedBy: null };
    assert.equal(text.historyText({ ...base, status: "pending" }), "Gửi lúc 20:15 ngày 27/12");
    const seen = { ...base, reviewedAt: "2026-12-28T01:00:00Z", reviewedBy: { name: "Trần Mai", role: "teacher" } };
    assert.equal(text.historyText({ ...seen, status: "approved" }), "Trần Mai duyệt ngày 28/12");
    assert.equal(text.answerFrom(seen), "Giáo viên trả lời:");
    assert.equal(text.answerFrom({ reviewedBy: { role: "admin" } }), "Trung tâm trả lời:");
  });

  await test("badge: the request until attendance is taken, never over it", () => {
    const of = (status, attendance) => text.lessonBadge(status && { status }, attendance)?.label ?? null;
    assert.equal(of("pending"), "Đã xin nghỉ, chờ duyệt");
    assert.equal(of("approved", "in_progress"), "Có phép");
    assert.equal(of("approved", "no_status"), "Có phép");
    for (const a of ["present", "absent", "late", "excused", "cancelled"]) assert.equal(of("approved", a), null, a);
    assert.equal(of("rejected"), null);
    assert.equal(of(null), null);
  });

  await test("sending: only what the server takes, no empty note or photo list", async () => {
    calls.length = 0;
    answer = () => ({ data: { requests: [{ _id: "1" }, { _id: "2" }] } });
    const lessons = [lesson(A, "2026-12-28", { sessionId: B, teacherName: "x" }), lesson(B, "2027-01-02")];
    const made = await leave.sendLeave({ studentId: A, lessons, reason: "sick", note: "  ", imageIds: [] });
    assert.equal(made.length, 2);
    assert.deepEqual(calls[0].body, {
      studentId: A,
      lessons: [
        { classId: A, startTime: "2026-12-28T11:00:00.000Z", sessionId: B },
        { classId: B, startTime: "2027-01-02T11:00:00.000Z" },
      ],
      reason: "sick",
    });
    await leave.sendLeave({ studentId: A, lessons, reason: "other", note: " Đi khám ", imageIds: [B] });
    assert.equal(calls[1].body.note, "Đi khám");
    assert.deepEqual(calls[1].body.imageIds, [B]);
  });

  await test("server without leave requests: a clear sentence; a missing request is something else", async () => {
    const old = httpError(404, { message: "Cannot GET /leave-requests?page=1" });
    assert.equal(leave.leaveError(old, "x"), leave.MSG_NOT_OPEN);
    assert.ok(leave.isNotOpen(httpError(404, { message: "Cannot POST /leave-requests" })));
    assert.ok(!leave.isNotOpen(httpError(404, { message: "Không tìm thấy" })));
    answer = () => { throw old; };
    await assert.rejects(leave.getLeavePage({ page: 1 }), { message: leave.MSG_NOT_OPEN });
  });

  await test("server refusals are shown in its own words; an outdated timetable is noticed", () => {
    const late = httpError(409, { code: "LEAVE_TOO_LATE", message: "Buổi 18:00 ngày 28/12/2026 đã bắt đầu quá 2 giờ." });
    assert.equal(leave.leaveError(late, "x"), "Buổi 18:00 ngày 28/12/2026 đã bắt đầu quá 2 giờ.");
    assert.ok(leave.isStaleLesson(late));
    const image = httpError(400, { code: "LEAVE_IMAGE_INVALID", message: "Chỉ nhận ảnh JPG, PNG hoặc WEBP" });
    assert.equal(leave.leaveError(image, "x"), "Chỉ nhận ảnh JPG, PNG hoặc WEBP");
    assert.ok(!leave.isStaleLesson(image));
  });

  await test("photos: over 5 MB and HEIC are stopped on the phone", () => {
    const photo = (more) => photos.checkPhoto({ uri: "file:///a.jpg", name: "IMG_1.jpg", mimeType: "image/jpeg", size: 1000, ...more });
    assert.equal(photo().name, "IMG_1.jpg");
    assert.equal(photo({ size: 5 * 1024 * 1024 }).error, undefined);
    assert.equal(photo({ size: 5 * 1024 * 1024 + 1 }).error, photos.MSG_PHOTO_BIG);
    assert.equal(photo({ size: 11 * 1024 * 1024 }).error, photos.MSG_PHOTO_BIG);
    assert.equal(photo({ name: "IMG_2.HEIC", mimeType: "image/heic" }).error, photos.MSG_PHOTO_TYPE);
    assert.equal(photo({ name: "don.pdf", mimeType: "application/pdf" }).error, photos.MSG_PHOTO_TYPE);
    // Turned into JPG by iOS under its old name
    assert.equal(photo({ name: "IMG_3.HEIC" }).name, "IMG_3.jpg");
  });

  await test("a photo goes up in the field the server reads; one never sent is not deleted there", async () => {
    calls.length = 0;
    const added = [];
    const RealForm = global.FormData;
    global.FormData = class { append(...a) { added.push(a); } };
    answer = () => ({ data: { _id: A } });
    assert.equal(await photos.uploadPhoto({ uri: "file:///a.jpg", name: "a.jpg", mimeType: "image/jpeg" }), A);
    global.FormData = RealForm;
    assert.deepEqual(added, [["file", { uri: "file:///a.jpg", name: "a.jpg", type: "image/jpeg" }]]);
    assert.equal(calls[0].url, "/leave-requests/images");
    await photos.dropPhoto({ uri: "x" });
    assert.equal(calls.length, 1);
    await photos.dropPhoto({ uri: "x", id: A });
    assert.equal(calls[1].url, `/leave-requests/images/${A}`);
  });

  await test("buttons under a lesson", () => {
    const { LessonLeave } = load("components/leave/LessonLeave.tsx");
    const texts = (l) => {
      const row = LessonLeave({ lesson: l && lesson(A, "2026-12-28", l), studentId: B });
      return row ? row.props.children.filter(Boolean).map((b) => b.props.text) : null;
    };
    assert.equal(texts(undefined), null);
    assert.equal(texts({ canRequest: false, leave: null }), null);
    assert.deepEqual(texts({ canRequest: true, leave: null }), ["Xin nghỉ"]);
    assert.deepEqual(texts({ canRequest: false, leave: { requestId: "1", status: "pending" } }), ["Xem đơn"]);
    assert.deepEqual(texts({ canRequest: true, leave: { requestId: "1", status: "rejected" } }), ["Xem đơn", "Xin nghỉ lại"]);
  });

  await test("a notification link opens that request once; a strange id opens nothing", () => {
    const { useOpenLeave } = load("lib/leave/use-open-leave.ts");
    const run = (id) => {
      pushed.length = 0;
      effects.length = 0;
      params.leaveRequestId = id;
      useOpenLeave();
      effects.forEach((fn) => fn());
      return pushed.filter((p) => p.pathname);
    };
    assert.deepEqual(run(A), [{ pathname: "/leave/[id]", params: { id: A } }]);
    assert.deepEqual(pushed[0], { setParams: { leaveRequestId: undefined } });
    assert.deepEqual(run("../x"), []);
    assert.deepEqual(run(undefined), []);
  });

  console.log(`\n${passed} passed`);
})();
