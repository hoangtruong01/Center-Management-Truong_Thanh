// NTF-20: announcements of the centre: what is sent and to whom, sending again
// without doubling, the list, recall, and how the receiver opens one.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const calls = [];
let answer = async () => ({});
const ask = (method) => async (url, a, b) => {
  calls.push({ method, url, body: method === "post" ? a : undefined, params: method === "get" ? a?.params : b?.params });
  return { data: await answer(method, url, method === "get" ? a?.params : a) };
};
const api = { __esModule: true, default: { get: ask("get"), post: ask("post") } };
const cache = {};
const load = (rel) => {
  if (cache[rel]) return cache[rel];
  const js = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n === "@/lib/api" ? api : n.startsWith("@/") ? load(`${n.slice(2)}.ts`) : require(n)), mod, mod.exports);
  return (cache[rel] = mod.exports);
};
const A = load("lib/announcements/announcements.ts");
const store = load("lib/stores/announcements-store.ts").useAnnouncementsStore;
const S = () => store.getState();
const draft = (over) => ({ ...A.NEW_DRAFT, title: "Nghỉ học", body: "Trung tâm nghỉ.", ...over });
const row = (id, over) => ({ id, title: id, body: "x", roles: ["parent"], scope: "all", branch: null, class: null, sentAt: "2027-01-11T02:15:00.000Z", sentBy: null, recipientCount: 19, readCount: 14, recalledAt: null, ...over });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("nothing missing before it is sent; a template's blanks have to be filled in", () => {
  assert.deepEqual(A.wrongOf(draft()), {});
  assert.deepEqual(Object.keys(A.wrongOf(draft({ title: " ", body: "", roles: [] }))), ["title", "body", "roles"]);
  assert.equal(A.wrongOf(draft({ scope: "branch" })).target, "Chọn cơ sở");
  assert.equal(A.wrongOf(draft({ scope: "class", branchId: "b" })).target, "Chọn lớp");
  for (const t of A.TEMPLATES.filter((x) => x.title)) {
    assert.deepEqual(Object.keys(A.wrongOf(draft(t))), ["title", "body"], t.label);
    assert.ok(t.title.length <= A.TITLE_MAX && t.body.length <= A.BODY_MAX);
  }
  assert.equal(A.templateOf({ title: "", body: "" }).key, "own");
  assert.equal(A.templateOf({ title: "Của tôi", body: "" }), undefined);
});

test("only the place chosen is sent; nobody is counted before it is chosen", () => {
  const d = draft({ roles: ["parent", "teacher"], branchId: "b1", classId: "c1" });
  assert.deepEqual(A.targetOf(d), { roles: ["teacher", "parent"], scope: "all" });
  assert.deepEqual(A.targetOf({ ...d, scope: "class" }), { roles: ["teacher", "parent"], scope: "class", classId: "c1" });
  assert.equal(A.targetOf({ ...d, scope: "branch", branchId: "" }), null);
  assert.equal(A.targetOf({ ...d, roles: [] }), null);
});

test("words: who and where, how many", () => {
  assert.equal(A.sentToText(row("a", { scope: "branch", branch: { id: "b", name: "Cơ sở 1" } })), "Phụ huynh · Cơ sở 1");
  assert.equal(A.sentToText(row("a", { roles: ["student", "parent", "teacher"] })), "Tất cả · Toàn trung tâm");
  assert.equal(A.readText(row("a")), "14/19 đã đọc");
  assert.equal(A.audienceText({ total: 48, teachers: 6, students: 42, parents: 0 }), "6 giáo viên, 42 học sinh");
});

test("sent again after a failure: same id for the same text, another one once it changed or was sent", async () => {
  const sent = () => calls.filter((c) => c.method === "post").map((c) => c.body);
  calls.length = 0;
  S().write(draft({ title: " Nghỉ học " }));
  answer = async () => { throw new Error("Network Error"); };
  await assert.rejects(S().send());
  await assert.rejects(S().send());
  assert.equal(S().draft.body, "Trung tâm nghỉ.", "what was written stays");
  S().write({ body: "Trung tâm nghỉ thứ hai." });
  await assert.rejects(S().send());
  answer = async (method) => (method === "post" ? { id: "n", recipientCount: 35 } : { items: [], nextCursor: null });
  assert.equal(await S().send(), 35);
  S().write(draft({ body: "Trung tâm nghỉ thứ hai." }));
  await S().send();
  const ids = sent().map((b) => b.requestId);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[1], ids[2]);
  assert.equal(ids[2], ids[3]);
  assert.notEqual(ids[3], ids[4]);
  assert.deepEqual(Object.keys(sent()[0]).sort(), ["body", "requestId", "roles", "scope", "title"]);
  assert.equal(sent()[0].title, "Nghỉ học");
  assert.deepEqual(S().draft, A.NEW_DRAFT);
});

test("the id belongs to another announcement: the next try has a new one", async () => {
  calls.length = 0;
  S().write(draft());
  answer = async () => { throw { response: { status: 409, data: { code: "REQUEST_ID_REUSED" } } }; };
  await assert.rejects(S().send());
  await assert.rejects(S().send());
  assert.notEqual(calls[0].body.requestId, calls[1].body.requestId);
  S().write(A.NEW_DRAFT);
});

test("list: pages without repeats, only the last search counts, recall marks the row", async () => {
  answer = async (method, url, params) => (params.cursor ? { items: [row("b"), row("c")], nextCursor: null } : { items: [row("a"), row("b")], nextCursor: "k" });
  await S().load("");
  await S().loadMore();
  assert.deepEqual(S().items.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(S().nextCursor, null);
  const waiting = {};
  answer = (method, url, params) => new Promise((ok) => (waiting[params.q] = () => ok({ items: [row(params.q)], nextCursor: null })));
  const first = S().load("cũ"), second = S().load("mới");
  waiting["mới"](); await second;
  waiting["cũ"](); await first;
  assert.deepEqual(S().items.map((x) => x.id), ["mới"]);
  answer = async () => ({ recalledAt: "2027-01-12T01:00:00.000Z" });
  await S().recall("mới");
  assert.equal(S().items[0].recalledAt, "2027-01-12T01:00:00.000Z");
  assert.equal(S().items[0].title, "mới");
});

test("receiver: opened in full, never through its link; forgotten at sign-out", () => {
  const config = load("lib/notifications/type-config.ts");
  assert.equal(config.notificationTypeConfig("announcement").icon, "megaphone");
  const screen = read("app/(tabs)/notifications.tsx");
  assert.ok(screen.includes("notification.type === ANNOUNCEMENT ? null : inAppRouteFor(notification.link)"));
  assert.ok(read("lib/push/use-push.ts").includes("params: { open: String(data.notificationId) }"));
  assert.match(read("lib/stores/session-reset.ts"), /useAnnouncementsStore,\n/);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.stack); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
