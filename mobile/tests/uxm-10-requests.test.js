// UXM-10.MOB "Yêu cầu cần xử lý": lib/approvals/requests.ts and the store behind
// the screens, against a small copy of the server's queue.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

// ---------- A small server ----------
let db = [];
let calls = [];
let offline = false;
let justReset = false;
let hasLeaves = false; // server with leave requests (ATT-01)
const JUST_RESET = "Admin Lan vừa cấp mật khẩu tạm cho tài khoản này lúc 10:05. Nếu cấp lại, mật khẩu đó sẽ hết dùng được.";
let failOnce = null; // (method, url) => error | null
const http = (status, data = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data } });
const NETWORK = () => Object.assign(new Error("Network Error"), { isAxiosError: true });
const TAKEN = () =>
  http(409, { code: "REQUEST_ALREADY_PROCESSED", message: "Yêu cầu này đã được xử lý hoặc đang được admin khác xử lý" });
const pendingCounts = () => {
  const c = { contact: 0, password_reset: 0, register: 0, total: 0 };
  if (hasLeaves) c.leave_request = 0;
  // Its total leaves the leave requests out
  for (const r of db) if (r.status === "pending") { c[r.type]++; if (r.type !== "leave_request") c.total++; }
  return c;
};
const hit = async (method, url, body, params) => {
  calls.push({ method, url, body, params });
  if (offline) throw NETWORK();
  const fail = failOnce && failOnce(method, url);
  if (fail) { failOnce = null; throw fail; }
};
const api = {
  get: async (url, { params } = {}) => {
    await hit("GET", url, undefined, params);
    if (url === "/admin/approvals/pending-count") return { data: pendingCounts() };
    const all = db.filter(
      (r) =>
        (params.status === "closed" ? r.status !== "pending" : r.status === params.status) &&
        (params.type ? params.type.split(",").includes(r.type) : r.type !== "leave_request") &&
        (!params.q || [r.name, r.email, r.phone].join(" ").toLowerCase().includes(params.q.toLowerCase())),
    );
    const from = (params.page ?? 1) * params.limit - params.limit;
    return { data: { items: all.slice(from, from + params.limit).map((r) => ({ ...r })), total: all.length, pendingCounts: pendingCounts() } };
  },
  patch: async (url, body) => {
    await hit("PATCH", url, body);
    const r = db.find((x) => url === `/admin/approvals/${x._id}/resolve`);
    if (r.status !== "pending") throw TAKEN();
    Object.assign(r, { status: "resolved", note: body.note ?? null });
    return { data: { ...r } };
  },
  post: async (url, body) => {
    await hit("POST", url, body);
    if (url.endsWith("/reset-password")) {
      const userId = url.split("/")[2];
      if (justReset && !body?.force) throw http(409, { code: "PASSWORD_JUST_RESET", message: JUST_RESET });
      for (const r of db) if (r.userId === userId && r.type === "password_reset") Object.assign(r, { status: "resolved", note: "Đã đặt lại mật khẩu" });
      return { data: { userId, tempPassword: "Tam-7K2M9", mustChangePassword: true } };
    }
    const r = db.find((x) => x.type === "register" && x.userId === body.userId);
    if (r.status !== "pending") throw TAKEN();
    r.status = url === "/admin/approve-user" ? "approved" : "rejected";
    if (body.reason) r.note = body.reason;
    return { data: { userId: body.userId, status: r.status } };
  },
};

const E = load("lib/errors.ts");
const F = load("lib/format/date.ts");
const apiStub = { "@/lib/api": { __esModule: true, default: api }, "@/lib/errors": E, "@/lib/format/date": F };
const V = load("lib/home/vn-clock.ts", { "@/lib/schedule/constants": {} });
const LT = load("lib/leave/text.ts", { "@/lib/format/date": F, "@/lib/home/vn-clock": V, "@/lib/schedule/cancelled-slots": load("lib/schedule/cancelled-slots.ts") });
const T = load("lib/accounts/temp-password.ts", { ...apiStub, "./status": {} });
const R = load("lib/approvals/requests.ts", { ...apiStub, "@/lib/leave/text": LT, "@/lib/accounts/temp-password": T });
const { useRequestsStore, NO_FILTER } = load("lib/stores/requests-store.ts", { "@/lib/errors": E, "@/lib/approvals/requests": R });
const S = () => useRequestsStore.getState();

const row = (n, over = {}) => ({
  _id: `r${n}`, type: "contact", status: "pending", createdAt: "2026-12-26T03:12:00Z", userId: null,
  name: `Người ${n}`, email: `n${n}@example.com`, phone: null, role: null, contactType: "other", message: "Xin lịch học", note: null, ...over,
});
const pw = (n, over) => row(n, { type: "password_reset", userId: `u${n}`, role: "student", contactType: null, message: null, ...over });
const rg = (n, over) => row(n, { type: "register", userId: `u${n}`, role: "parent", contactType: null, message: null, ...over });
const many = (n, over = {}, from = 1) => Array.from({ length: n }, (_, i) => row(from + i, over));

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const start = async (rows, filter = NO_FILTER) => {
  db = rows; calls = []; offline = false; failOnce = null; justReset = false; hasLeaves = false;
  useRequestsStore.setState(useRequestsStore.getInitialState(), true);
  await S().load(filter);
};
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- Counting and grouping ----------
test("counts: total of the three types, only types that have some are named", () => {
  const c = R.readCounts({ contact: 2, password_reset: 1, register: 1, total: 99 });
  assert.deepEqual(c, { contact: 2, password_reset: 1, register: 1, total: 4 });
  assert.equal(R.countsText(c), "2 liên hệ, 1 quên mật khẩu, 1 đăng ký");
  assert.equal(R.countsText(R.readCounts({ register: 3 })), "3 đăng ký");
  assert.equal(R.readCounts(null).total, 0);
});

test("filter by type; a phone number is searched without spaces", async () => {
  await start([row(1), pw(2), rg(3), row(4, { phone: "0900000004" })]);
  assert.equal(S().items.length, 4);
  assert.equal(S().counts.total, 4);
  await S().load({ type: "contact" });
  assert.deepEqual(S().items.map((r) => r._id), ["r1", "r4"]);
  await S().load({ type: null, q: "0900 000 004" });
  assert.deepEqual(S().items.map((r) => r._id), ["r4"]);
  assert.equal(R.searchText(" Lê Thị  Hoa "), "Lê Thị  Hoa");
});

test("texts of a card: type, topic, summary, how it was closed", () => {
  assert.equal(R.typeText(row(1, { contactType: "register" })), "Liên hệ · Đăng ký học");
  assert.equal(R.typeText(pw(1)), "Quên mật khẩu");
  assert.equal(R.summaryOf(pw(1)), "Xin cấp lại mật khẩu");
  assert.equal(R.summaryOf(rg(1)), "Đăng ký tài khoản phụ huynh");
  assert.equal(R.summaryOf(rg(1, { role: null })), "Đăng ký tài khoản");
  assert.equal(R.closedText(row(1, { status: "resolved" })), "Đã xử lý");
  const reset = pw(1, { status: "resolved", note: "Đã đặt lại mật khẩu" });
  assert.equal(R.closedText(reset), "Đã cấp lại");
  assert.equal(R.noteOf(reset), null, "the server's note repeats the label");
  assert.equal(R.closedText(pw(1, { status: "resolved", note: "Đã gọi" })), "Đã xử lý");
  assert.equal(R.closedText(rg(1, { status: "approved" })), "Đã duyệt");
  assert.equal(R.closedText(rg(1, { status: "rejected" })), "Đã từ chối");
  assert.equal(R.nameOf(row(1, { name: null })), "n1@example.com");
});

test("time in Vietnam time: today, yesterday, older", () => {
  const now = new Date("2026-12-26T17:30:00Z"); // 00:30 on 27/12 in Vietnam
  assert.equal(F.dayText("2026-12-26T17:05:00Z", now), "00:05 hôm nay");
  assert.equal(F.dayText("2026-12-26T09:25:00Z", now), "16:25 hôm qua");
  assert.equal(F.dayText("2026-12-25T10:00:00Z", now), "25/12/2026");
  assert.equal(F.dayText("", now), "—");
});

// ---------- Pages ----------
test("20 at a time; after one is handled the next page skips nobody", async () => {
  await start(many(45));
  assert.equal(S().items.length, 20);
  assert.equal(S().hasMore, true);
  S().open(S().items[0]);
  S().done(await R.resolveRequest(S().current, ""));
  await S().loadMore();
  await S().loadMore();
  assert.equal(S().hasMore, false);
  assert.deepEqual(S().items.map((r) => r._id), many(44, {}, 2).map((r) => r._id));
});

test("new requests arriving meanwhile give no duplicates", async () => {
  await start(many(30));
  db = [...many(5, {}, 101), ...db];
  await S().loadMore();
  const ids = S().items.map((r) => r._id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 30);
});

test("closed: asked from the server, 20 at a time", async () => {
  await start([...many(120), ...many(23, { status: "resolved" }, 201)], { ...NO_FILTER, closed: true });
  assert.equal(S().items.length, 20);
  assert.deepEqual(calls.map((c) => [c.params.status, c.params.limit]), [["closed", 20]]);
  await S().loadMore();
  assert.deepEqual([S().items.length, S().hasMore, S().counts.total], [23, false, 120]);
});

test("a list shorter than the screen still asks for its next page", () => {
  const screen = read("app/(tabs)/admin/requests.tsx");
  assert.match(screen, /contentContainerStyle=\{\[styles\.content, items\.length === 0 && styles\.stretch\]\}/);
  assert.doesNotMatch(screen, / content: \{[^}]*flexGrow/);
});

test("an old answer does not replace the newer filter", async () => {
  await start([row(1), rg(2)]);
  const slow = S().load({ type: "contact" });
  const fast = S().load({ type: "register" });
  await Promise.all([slow, fast]);
  assert.deepEqual(S().items.map((r) => r._id), ["r2"]);
});

test("empty list: nothing waiting", async () => {
  await start([row(1, { status: "resolved" })]);
  assert.deepEqual([S().items.length, S().counts.total, S().error, S().hasMore], [0, 0, null, false]);
  const screen = read("app/(tabs)/admin/requests.tsx");
  for (const text of ["Đã xử lý hết yêu cầu", "Yêu cầu mới sẽ hiện ở đây.", "Không có yêu cầu phù hợp", "Thử đổi bộ lọc hoặc từ khoá."]) {
    assert.ok(screen.includes(text), text);
  }
  // The admin home leaves out what is at zero
  assert.match(read("components/home/AdminTodos.tsx"), /lines\.filter\(\(\{ todo \}\) => todo\.data\?\.count\)/);
});

// ---------- Approve, refuse, close ----------
test("buttons: by type; a deleted account can only be closed or refused", () => {
  assert.deepEqual(R.actionsOf(row(1)), ["resolve"]);
  assert.deepEqual(R.actionsOf(pw(1)), ["reset"]);
  assert.deepEqual(R.actionsOf(rg(1)), ["reject", "approve"]);
  assert.deepEqual(R.actionsOf(pw(1, { role: null, name: null })), ["resolve"]);
  assert.deepEqual(R.actionsOf(rg(1, { role: null, name: null })), ["reject"]);
  assert.deepEqual(R.actionsOf(rg(1, { status: "approved" })), []);
  assert.equal(R.accountGone(row(1)), false, "a contact message has no account");
});

test("approve / refuse: sent by account, shown as closed, numbers updated", async () => {
  await start([rg(1), rg(2), row(3)]);
  S().open(S().items[0]);
  S().done(await R.approveRegister(S().current));
  await tick();
  assert.deepEqual(calls.find((c) => c.method === "POST"), { method: "POST", url: "/admin/approve-user", body: { userId: "u1" }, params: undefined });
  assert.equal(R.closedText(S().current), "Đã duyệt");
  assert.deepEqual(S().items.map((r) => r._id), ["r2", "r3"]);
  assert.equal(S().counts.total, 2);
  assert.deepEqual([S().leaving.at, S().leaving.item._id, S().leaving.item.status], [0, "r1", "pending"]);
  S().gone();
  assert.equal(S().leaving, null);

  S().open(S().items[0]);
  S().done(await R.rejectRegister(S().current, "  Trùng tài khoản  "));
  assert.deepEqual(calls.filter((c) => c.method === "POST")[1].body, { userId: "u2", reason: "Trùng tài khoản" });
  assert.equal(R.closedText(S().current), "Đã từ chối");
  assert.equal(R.noteOf(S().current), "Trùng tài khoản");
});

test("refusing needs a reason of 5 to 500 characters", () => {
  assert.equal(R.reasonError("  abcd "), "Nhập lý do từ 5 đến 500 ký tự.");
  assert.equal(R.reasonError("abcde"), null);
  assert.equal(R.reasonError("a".repeat(501)), R.MSG_REASON);
});

test("closing a contact: the note is optional and not sent when blank", async () => {
  await start([row(1), row(2)]);
  assert.equal((await R.resolveRequest(db[0], "   ")).note, null);
  assert.deepEqual(calls.at(-1).body, {});
  assert.equal((await R.resolveRequest(db[1], " Đã gọi lại ")).note, "Đã gọi lại");
});

test("temporary password: checked first, given back once, never in the store", async () => {
  await start([pw(1)]);
  S().open(S().items[0]);
  calls = [];
  const { request, password } = await R.issuePassword(S().current);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ["GET /admin/approvals", "POST /users/u1/reset-password"]);
  assert.equal(password, "Tam-7K2M9");
  S().done(request);
  assert.equal(R.closedText(S().current), "Đã cấp lại");
  assert.equal(JSON.stringify(S()).includes("Tam-7K2M9"), false);
});

// ---------- Someone else was first ----------
test("already handled by another admin: said so, list loaded again", async () => {
  for (const act of [(r) => R.approveRegister(r), (r) => R.rejectRegister(r, "Trùng tài khoản")]) {
    await start([rg(1), row(2)]);
    S().open(S().items[0]);
    db[0].status = "approved";
    const error = await act(S().current).catch((e) => e);
    assert.equal(S().handleTaken(error), true);
    await tick();
    assert.deepEqual(S().items.map((r) => r._id), ["r2"]);
    assert.equal(S().notice, "Yêu cầu này vừa được người khác xử lý. Danh sách đã được tải lại.");
  }
});

test("password already given by another admin: no second one is made", async () => {
  await start([pw(1)]);
  S().open(S().items[0]);
  db[0].status = "resolved";
  calls = [];
  const error = await R.issuePassword(S().current).catch((e) => e);
  assert.equal(R.isTaken(error), true);
  assert.equal(calls.some((c) => c.method === "POST"), false);
  assert.equal(S().handleTaken(http(400)), false, "other errors stay on the request");
});

test("another admin has just given a password: said so, a second press replaces it", async () => {
  await start([pw(1)]);
  justReset = true;
  const error = await R.issuePassword(db[0]).catch((e) => e);
  assert.equal(T.isJustReset(error), true);
  assert.equal(R.isTaken(error), false);
  assert.equal(R.actionError(error, "reset"), JUST_RESET);
  assert.equal(db[0].status, "pending");
  calls = [];
  assert.equal((await R.issuePassword(db[0], true)).password, "Tam-7K2M9");
  assert.deepEqual(calls.map((c) => [c.url, c.body]), [["/users/u1/reset-password", { force: true }]]);
  const screen = read("app/requests/[id].tsx");
  assert.match(screen, /if \(isJustReset\(e\)\) setAgain\(true\);\n      else if \(action === "reset" && isRefused\(e\)\)/);
  assert.match(screen, /issuePassword\(item, again\)/);
  assert.match(read("components/approvals/ActionSheet.tsx"), /button: again \? RESET_AGAIN : "Cấp mật khẩu tạm"/);
  assert.equal(T.RESET_AGAIN, "Vẫn cấp lại");
});

test("password refused by the server (archived account): its sentence, then it can be closed", async () => {
  await start([pw(1)]);
  failOnce = (m) => (m === "POST" ? http(409, { code: "USER_ARCHIVED", message: "Tài khoản đã lưu trữ" }) : null);
  const error = await R.issuePassword(db[0]).catch((e) => e);
  assert.equal(R.isTaken(error), false);
  assert.equal(R.isRefused(error), true);
  assert.equal(R.actionError(error, "reset"), "Tài khoản đã lưu trữ");
  assert.equal(R.actionError(http(404), "reset"), "Tài khoản không còn tồn tại.");
  assert.equal(R.isRefused(http(500)), false);
});

// ---------- Leave requests (ATT-01) ----------
const lv = (n, over) => row(n, {
  type: "leave_request", message: null,
  leave: { class: { name: "Toán 9A" }, reason: "sick", lessons: [{ startTime: "2026-12-28T11:00:00Z" }] }, ...over,
});

test("leave requests: asked for by name, counted in the total, own filter and words", async () => {
  await start([]);
  hasLeaves = true;
  db = [row(1), lv(2), lv(3, { leave: { ...lv(3).leave, reason: "family", lessons: [{ startTime: "2026-12-28T11:00:00Z" }, { startTime: "2026-12-31T11:00:00Z" }] } })];
  useRequestsStore.setState({ counts: null });
  calls = [];
  await S().load();
  // Not known yet: the first answer tells, then the list is asked again with them
  assert.deepEqual(calls.map((c) => c.params.type), [undefined, "contact,password_reset,register,leave_request"]);
  assert.deepEqual(S().items.map((r) => r._id), ["r1", "r2", "r3"]);
  assert.deepEqual([S().counts.total, S().counts.leave_request], [3, 2]);
  assert.equal(R.countsText(S().counts), "1 liên hệ, 2 đơn xin nghỉ");
  assert.deepEqual(S().items.slice(1).map(R.summaryOf), ["Toán 9A, thứ hai 28/12. Ốm", "Toán 9A, 2 buổi từ 28/12. Việc gia đình"]);
  calls = [];
  await S().load();
  assert.equal(calls.length, 1, "known from the last numbers");
  await S().load({ type: "leave_request" });
  assert.deepEqual(S().items.map((r) => r._id), ["r2", "r3"]);
  assert.equal(R.closedText(lv(1, { status: "cancelled" })), "Đã huỷ");
  assert.deepEqual(R.actionsOf(lv(1)), [], "answered on their own screen");
});

test("a server without leave requests: no filter for them, one question as before", async () => {
  await start([row(1)]);
  assert.deepEqual(calls.map((c) => "type" in c.params), [false]);
  assert.deepEqual(R.typesOf(S().counts), ["contact", "password_reset", "register"]);
  assert.equal(R.typesOf({ ...S().counts, leave_request: 0 }).length, 4);
});

test("leave request someone else answered: the list is loaded again and says so", async () => {
  await start([row(1)]);
  assert.equal(S().handleTaken(http(409, { code: "LEAVE_ALREADY_PROCESSED" })), true);
  await tick(); await tick();
  assert.equal(S().notice, `${R.MSG_TAKEN} ${R.MSG_RELOADED}`);
});

// ---------- Offline ----------
test("offline: the list says so, what was loaded stays, retry works", async () => {
  await start(many(25));
  offline = true;
  await S().loadMore();
  assert.equal(S().error, E.MSG_OFFLINE);
  assert.equal(S().items.length, 20);
  assert.equal(S().hasMore, true);
  await S().load({ type: "contact" });
  assert.deepEqual([S().items.length, S().error, S().isLoading], [0, E.MSG_OFFLINE, false]);
  offline = false;
  await S().load();
  assert.deepEqual([S().items.length, S().error], [20, null]);
});

test("offline while handling: request stays waiting; counts keep the last numbers", async () => {
  await start([row(1)]);
  S().open(S().items[0]);
  offline = true;
  const error = await R.resolveRequest(S().current, "").catch((e) => e);
  assert.equal(R.actionError(error, "resolve"), E.MSG_OFFLINE);
  assert.equal(S().handleTaken(error), false);
  assert.equal(S().items.length, 1);
  await S().loadCounts();
  assert.equal(S().counts.total, 1);
});

test("password: no answer after sending is not reported as 'nothing happened'", async () => {
  await start([pw(1)]);
  failOnce = (m) => (m === "POST" ? NETWORK() : null);
  assert.equal(R.actionError(await R.issuePassword(db[0]).catch((e) => e), "reset"), R.MSG_RESET_UNKNOWN);
  offline = true; // the check itself fails: nothing was sent
  assert.equal(R.actionError(await R.issuePassword(db[0]).catch((e) => e), "reset"), E.MSG_OFFLINE);
});

test("request screen: admins only, buttons off when offline except calling", () => {
  const src = read("app/requests/[id].tsx");
  assert.match(src, /if \(role !== "admin"\) return role \? <Redirect href="\/\(tabs\)" \/> : null;/);
  assert.match(src, /const off = offline \|\| busy;/);
  assert.equal((src.match(/disabled=\{off\}/g) || []).length, 4);
  const callButton = src.split("title={`Gọi ")[1].split("/>\n          )}")[0];
  assert.doesNotMatch(callButton, /disabled/);
  assert.match(read("lib/stores/session-reset.ts"), /useRequestsStore,\n/);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
