// lib/offline/attendance-queue.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const mobile = path.join(__dirname, "..");
const ts = require(path.join(mobile, "node_modules/typescript"));
const load = (rel, stubs) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(mobile, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};

const disk = {};
let nextResponse = null; // function(body) -> response or throws
let sessionNow = null; // function(url) -> session or throws
const posts = []; // every POST: { url, body, config }
const required = [];
const stubs = {
  zustand: require(path.join(mobile, "node_modules/zustand")),
  "@react-native-async-storage/async-storage": {
    default: {
      getItem: async (k) => disk[k] ?? null,
      setItem: async (k, v) => { disk[k] = v; },
      removeItem: async (k) => { delete disk[k]; },
    },
  },
  "@/lib/api": {
    __esModule: true,
    default: {
      get: async (url) => ({ data: await sessionNow(url) }),
      post: async (url, body, config) => {
        posts.push({ url, body, config });
        return nextResponse(body);
      },
    },
    isMustChangePassword: () => false,
    isNetworkError: (e) => !!e && !e.response,
  },
  // The real bridge: its retry (without startTime) must keep ?notify=1.
  "@/lib/api-compat": load("lib/api-compat.ts", {}),
  "@/lib/errors": load("lib/errors.ts", {}),
  "@/lib/format/date": load("lib/format/date.ts", {}),
};
const Q = load("lib/offline/attendance-queue.ts", new Proxy(stubs, {
  has: (t, n) => { required.push(n); return n in t; },
  get: (t, n) => t[n],
}));

const store = Q.useOfflineAttendanceStore;
const payload = (classId) => ({
  classId, className: "Toán 9A", date: "2026-12-23T05:00:00.000Z", startTime: "18:00",
  records: [{ studentId: "s1", status: "present" }, { studentId: "s2", status: "absent" }],
});
const NOTIFY = { params: { notify: "1" } };
const err = (status, message, code) => Object.assign(new Error("x"), { response: { status, data: { message, code } } });

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.stack); process.exitCode = 1; }
};

(async () => {
  await store.getState().load("t1");

  await test("no notification sent from the phone: the queue does not even load the notification service", () => {
    assert.equal(required.some((n) => /notification/.test(n)), false, required.join(", "));
    const src = fs.readFileSync(path.join(mobile, "lib/offline/attendance-queue.ts"), "utf8");
    assert.doesNotMatch(src, /notifyAttendance|\/notifications/);
  });

  await test("online save: POST /attendance/timetable?notify=1, returns skipped students, only one request", async () => {
    nextResponse = () => ({ data: { skippedStudentIds: ["s2"] } });
    posts.length = 0;
    const r = await store.getState().submit(payload("c1"));
    assert.deepEqual(r, { result: "sent", skippedStudentIds: ["s2"], excusedIds: [] });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(posts.length, 1, "no extra POST (e.g. /notifications) after the save");
    assert.equal(posts[0].url, "/attendance/timetable");
    assert.deepEqual(posts[0].config, NOTIFY);
    assert.equal("studentNames" in posts[0].body, false);
  });

  await test("older API refusing startTime: the retry without it still has ?notify=1", async () => {
    let n = 0;
    nextResponse = (body) => {
      n++;
      if ("startTime" in body && body.startTime) throw err(400, ["property startTime should not exist"]);
      return { data: {} };
    };
    posts.length = 0;
    const r = await store.getState().submit(payload("c1"));
    assert.equal(r.result, "sent");
    assert.equal(posts.length, 2);
    assert.equal("startTime" in posts[1].body, false);
    assert.deepEqual(posts.map((p) => p.config), [NOTIFY, NOTIFY]);
  });

  await test("old server without skippedStudentIds", async () => {
    nextResponse = () => ({ data: { ok: true } });
    const r = await store.getState().submit(payload("c1"));
    assert.deepEqual(r, { result: "sent", skippedStudentIds: [], excusedIds: [] });
  });

  await test("sent as absent, recorded as excused (approved leave request): said back; excused as sent is not", async () => {
    const [first] = payload("c1").records;
    nextResponse = () => ({ data: { skippedStudentIds: [], attendanceRecords: [{ studentId: first.studentId, status: "excused" }, { studentId: "zz", status: "excused" }] } });
    const send = (status) => store.getState().submit({ ...payload("c1"), records: [{ ...first, status }] });
    assert.deepEqual((await send("absent")).excusedIds, [first.studentId]);
    assert.deepEqual((await send("excused")).excusedIds, []);
  });

  await test("offline -> queued; flush with skipped keeps a notice, not resent", async () => {
    nextResponse = () => { throw new Error("Network Error"); };
    const r = await store.getState().submit(payload("c2"));
    assert.deepEqual(r, { result: "queued" });
    nextResponse = () => ({ data: { skippedStudentIds: ["s1"] } });
    posts.length = 0;
    const f = await store.getState().flush();
    assert.deepEqual(f, { sent: 1, remaining: 0 });
    const item = store.getState().items.find((i) => i.classId === "c2");
    assert.ok(item.sentNotice.includes("1 học sinh không thuộc lớp"));
    await new Promise((r) => setTimeout(r, 0));
    // resent from the queue: same ?notify=1 (the server dedupes per session), nothing else
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, "/attendance/timetable");
    assert.deepEqual(posts[0].config, NOTIFY);
    // next flush does not send it again
    let calls = 0;
    nextResponse = () => { calls++; return { data: {} }; };
    await store.getState().flush();
    assert.equal(calls, 0);
    assert.equal(store.getState().findPending("c2", "2026-12-23T05:00:00.000Z", "18:00"), undefined);
    await store.getState().remove(item.key);
  });

  await test("queued item answered 404 is marked failed with explanation, not retried", async () => {
    nextResponse = () => { throw new Error("Network Error"); };
    await store.getState().submit(payload("c3"));
    nextResponse = () => { throw err(404, "Không tìm thấy dữ liệu"); };
    const f = await store.getState().flush();
    assert.deepEqual(f, { sent: 0, remaining: 0 });
    const item = store.getState().items.find((i) => i.classId === "c3");
    assert.ok(item.failedMessage.startsWith("Bạn không có quyền điểm danh buổi này"));
    let calls = 0;
    nextResponse = () => { calls++; return { data: {} }; };
    await store.getState().flush();
    assert.equal(calls, 0);
  });

  await test("409 SESSION_CANCELLED: the server's own sentence, on the right lesson, not retried", async () => {
    const said = "Buổi học 18:00 ngày 23/12/2026 đã bị huỷ nên không ghi được điểm danh. Hãy tải lại lịch và liên hệ quản trị viên nếu lớp vẫn học.";
    const cancelled = () => { throw err(409, said, "SESSION_CANCELLED"); };
    nextResponse = () => { throw new Error("Network Error"); };
    await store.getState().submit(payload("c4"));
    await store.getState().submit({ ...payload("c4"), startTime: "19:30" });
    nextResponse = (body) => (body.startTime === "18:00" ? cancelled() : { data: {} });
    assert.deepEqual(await store.getState().flush(), { sent: 1, remaining: 0 });
    const left = store.getState().items.filter((i) => i.classId === "c4");
    assert.deepEqual(left.map((i) => [i.className, i.startTime, i.failedMessage]), [["Toán 9A", "18:00", said]]);
    assert.equal(left[0].records.length, 2);
    posts.length = 0;
    await store.getState().flush();
    assert.equal(posts.length, 0);
    await store.getState().remove(left[0].key);
    // Saved with a connection: refused at once, nothing queued
    nextResponse = cancelled;
    await assert.rejects(store.getState().submit(payload("c4")), (e) => Q.attendanceErrorMessage(e) === said);
    assert.equal(store.getState().items.some((i) => i.classId === "c4"), false);
    // Shown in full: neither the lesson nor the reason is cut
    const banner = fs.readFileSync(path.join(mobile, "components/PendingAttendanceBanner.tsx"), "utf8");
    assert.equal(/numberOfLines/.test(banner), false);
  });

  await test("closed or excused refused while waiting: kept with its choices, says what to do, not resent", async () => {
    for (const [status, code, says] of [[403, Q.ATTENDANCE_LOCKED, /đã khoá sửa.*báo admin/], [400, Q.EXCUSED_BY_LEAVE_ONLY, /chọn lại cho em đó/]]) {
      nextResponse = () => { throw new Error("Network Error"); };
      await store.getState().submit(payload("lk"));
      nextResponse = () => { throw err(status, "Máy chủ nói", code); };
      assert.deepEqual(await store.getState().flush(), { sent: 0, remaining: 0 });
      const [left] = store.getState().items.filter((i) => i.classId === "lk");
      assert.match(left.failedMessage, says);
      assert.equal(left.records.length, 2);
      posts.length = 0;
      await store.getState().flush();
      assert.equal(posts.length, 0);
      assert.equal(store.getState().findPending("lk", left.date, left.startTime), left, "shown again when the lesson is opened");
      await store.getState().remove(left.key);
    }
  });

  const closed = (state, nextOpenAt = null) => Object.assign(err(409, "Máy chủ nói"), { response: { status: 409, data: { code: Q.ATTENDANCE_CLOSED, state, nextOpenAt } } });
  const inAnHour = new Date(Date.now() + 3600000).toISOString();

  await test("closed between the two windows: kept, sent by itself when the lesson is open again", async () => {
    const mine = () => store.getState().items.filter((i) => i.classId === "pz");
    nextResponse = () => { throw closed("paused", inAnHour); };
    assert.deepEqual(await store.getState().submit(payload("pz")), { result: "queued", opensAt: inAnHour });
    await store.getState().remove(mine()[0].key);
    // Saved without network, the network is back between the windows
    nextResponse = () => { throw new Error("Network Error"); };
    await store.getState().submit(payload("pz"));
    await store.getState().submit(payload("pz2"));
    nextResponse = (body) => { if (body.classId === "pz") throw closed("paused", inAnHour); return { data: {} }; };
    assert.deepEqual(await store.getState().flush(true), { sent: 1, remaining: 1 }, "the other lesson is not held back");
    assert.deepEqual([mine()[0].opensAt, mine()[0].failedMessage, Q.isWaiting(mine()[0])], [inAnHour, undefined, true]);
    posts.length = 0;
    await store.getState().flush(true);
    assert.equal(posts.length, 0, "not asked every minute");
    await store.getState().flush();
    assert.equal(posts.length, 1, "asked when the app comes back or on tap");
    store.setState({ items: store.getState().items.map((i) => ({ ...i, opensAt: new Date(Date.now() - 1000).toISOString() })) });
    nextResponse = () => ({ data: {} });
    assert.deepEqual(await store.getState().flush(true), { sent: 1, remaining: 0 });
    assert.equal(mine().length, 0);
  });

  await test("closed for good: told to ask the admin, choices kept; not open yet: never sent by itself", async () => {
    for (const [state, says] of [["locked", /đã khoá sửa.*báo admin/], ["not_open", /chưa đến giờ điểm danh/]]) {
      nextResponse = () => { throw new Error("Network Error"); };
      await store.getState().submit(payload("cl"));
      nextResponse = () => { throw closed(state, state === "not_open" ? inAnHour : null); };
      assert.deepEqual(await store.getState().flush(true), { sent: 0, remaining: 0 });
      const [left] = store.getState().items.filter((i) => i.classId === "cl");
      assert.match(left.failedMessage, says);
      assert.equal(left.records.length, 2);
      await store.getState().remove(left.key);
      await assert.rejects(store.getState().submit(payload("cl")));
    }
    assert.equal(Q.isLockedRefusal(closed("locked")), true);
    assert.equal(Q.isLockedRefusal(closed("paused", inAnHour)), false);
    assert.equal(Q.isLockedRefusal(closed("not_open", inAnHour)), false);
  });

  await test("session moved while the save was waiting: sent to that session's new day and time", async () => {
    const queue = async () => {
      nextResponse = () => { throw new Error("network"); };
      await store.getState().submit({ ...payload("mv"), sessionId: "ss1" });
      posts.length = 0;
      nextResponse = () => ({ data: {} });
    };
    const mine = () => store.getState().items.filter((i) => i.classId === "mv");
    const moved = { status: "approved", startTime: "2026-12-24T11:30:00.000Z" }; // 18:30, next day
    await queue();
    sessionNow = (url) => { assert.equal(url, "/sessions/ss1"); return moved; };
    await store.getState().flush();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].body.startTime, "18:30");
    assert.equal(posts[0].body.date, "2026-12-24T05:00:00.000Z");
    assert.equal(posts[0].body.records.length, 2);
    assert.equal("sessionId" in posts[0].body, false, "the API refuses unknown fields");
    assert.equal(mine().length, 0);
    // The session cannot be read yet: nothing is sent, nothing is lost
    await queue();
    sessionNow = () => { throw new Error("network"); };
    await store.getState().flush();
    assert.equal(posts.length, 0);
    assert.equal(mine().length, 1);
    assert.equal(mine()[0].failedMessage, undefined);
    // Cancelled or deleted: not written to another lesson, kept with an explanation
    for (const now of [() => ({ ...moved, status: "cancelled" }), () => { throw err(404, "x"); }]) {
      await queue();
      sessionNow = now;
      await store.getState().flush();
      assert.equal(posts.length, 0);
      assert.equal(mine()[0].failedMessage, Q.SESSION_GONE_MESSAGE);
      assert.equal(mine()[0].records.length, 2);
    }
    await store.getState().remove(mine()[0].key);
  });

  await test("online 404 / 400 messages", () => {
    assert.ok(Q.attendanceErrorMessage(err(404, "Không tìm thấy dữ liệu")).startsWith("Bạn không có quyền"));
    // English class-validator text → the Vietnamese fallback, never shown as is
    assert.equal(Q.attendanceErrorMessage(err(400, ["note must be shorter than or equal to 2000 characters"])), "Máy chủ từ chối lưu điểm danh.");
  });

  await test("serverMessage: first Vietnamese message; English or missing → fallback (no axios text)", () => {
    assert.equal(Q.serverMessage(err(400, ["Ghi chú tối đa 2000 ký tự", "Lớp không hợp lệ"])), "Ghi chú tối đa 2000 ký tự");
    assert.equal(Q.serverMessage(err(400, "  Lớp đã đóng  ")), "Lớp đã đóng");
    assert.equal(Q.serverMessage(err(403, "Forbidden resource"), "Không lưu được"), "Không lưu được");
    const axiosLike = Object.assign(new Error("Request failed with status code 400"), { response: { status: 400, data: {} } });
    assert.equal(Q.serverMessage(axiosLike), "Máy chủ từ chối lưu điểm danh.");
  });

  await test("whole app: no notifyAttendance left; every attendance POST asks the server to notify", () => {
    const walk = (dir) =>
      fs.readdirSync(path.join(mobile, dir), { withFileTypes: true }).flatMap((d) => {
        const rel = `${dir}/${d.name}`;
        return d.isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(d.name) ? [rel] : [];
      });
    const files = [...walk("app"), ...walk("lib"), ...walk("components")];
    const withNotify = files.filter((f) => /notifyAttendance\s*\(|\.notifyAttendance\b/.test(fs.readFileSync(path.join(mobile, f), "utf8")));
    assert.deepEqual(withNotify, []);
    for (const f of files) {
      const src = fs.readFileSync(path.join(mobile, f), "utf8");
      const re = /api\.post\(\s*["'`]\/attendance(\/timetable)?["'`]/g;
      let m;
      while ((m = re.exec(src))) {
        const call = src.slice(m.index, m.index + 300);
        assert.match(call, /notify: "1"/, `${f}: POST ${m[0]} without ?notify=1`);
      }
    }
    // attendance-store's unused updateAttendance was removed (#D): marking goes
    // through the offline queue only; any POST /attendance left must carry notify=1 (loop above).
    const store = fs.readFileSync(path.join(mobile, "lib/stores/attendance-store.ts"), "utf8");
    assert.ok(!/api\.post\(/.test(store), "attendance-store posts attendance again: add ?notify=1 and a test");
  });

  console.log(`${passed} passed`);
})();
