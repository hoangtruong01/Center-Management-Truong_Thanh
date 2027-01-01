// NTF-02.MOB: notifications and chat messages are loaded page by page, the
// unread numbers come from the server.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};

// ---- a server with the paging of BE ec11d12 ----
const day = (n) => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
const older = (before) => (x) => {
  if (!before) return true;
  const [at, id] = before.split("_");
  return x.createdAt < at || (x.createdAt === at && x._id < id);
};
const page = (rows, { limit, before }) => {
  const left = rows.filter(older(before)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a._id < b._id ? 1 : -1));
  const items = left.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: left.length > limit ? `${last.createdAt}_${last._id}` : null };
};
let db, chat, calls, fail, gate;
const count = () => {
  const unread = db.filter((n) => !n.read);
  const byStudent = {};
  for (const n of unread) if (n.studentId) byStudent[n.studentId] = (byStudent[n.studentId] || 0) + 1;
  return { count: unread.length, byStudent };
};
// BE e5ef416: an empty studentId is refused
const inScope = (n, params) => {
  if ("studentId" in params && !params.studentId) throw { response: { status: 400 } };
  return !params.studentId || !n.studentId || n.studentId === params.studentId;
};
const api = {
  async get(url, { params = {} } = {}) {
    calls.push({ url, params });
    if (fail && fail(url, params)) throw { response: { status: 500 } };
    let data;
    if (url === "/notifications/unread-count") data = count();
    else if (url === "/notifications") data = page(db.filter((n) => inScope(n, params)), params);
    else if (url === "/chat/messages") {
      data = page(chat, params);
      data.items = [...data.items].reverse();
    } else data = [];
    data = JSON.parse(JSON.stringify(data)); // read now, answered later
    if (gate) await gate(url, params);
    return { data };
  },
  async patch(url, body, { params = {} } = {}) {
    calls.push({ url, params, body });
    if (fail && fail(url, params)) throw { response: { status: 500 } };
    const id = /notifications\/(\w+)\/read$/.exec(url)?.[1];
    db.forEach((n) => { if (id ? n._id === id : inScope(n, params)) n.read = true; });
    return { data: {} };
  },
  async delete(url, { params = {} } = {}) {
    calls.push({ url, params });
    if (fail && fail(url, params)) throw { response: { status: 500 } };
    const id = /notifications\/(\w+)$/.exec(url)?.[1];
    db = db.filter((n) => (id ? n._id !== id : !n.userId || !inScope(n, params)));
    return { data: {} };
  },
  post: async () => ({ data: {} }),
};
const noti = (n, extra = {}) => ({ _id: `n${String(n).padStart(5, "0")}`, title: `T${n}`, body: `B${n}`, type: "info", userId: "me", studentId: null, read: false, createdAt: day(n), ...extra });
const msg = (n) => ({ _id: `m${String(n).padStart(5, "0")}`, senderId: { _id: n % 2 ? "me" : "u2" }, receiverId: { _id: n % 2 ? "u2" : "me" }, content: `tin ${n}`, createdAt: day(n) });

const P = load("lib/paging/cursor-page.ts");
const U = load("lib/notifications/unread.ts");
const newStore = () => {
  calls = []; fail = null; gate = null;
  return load("lib/stores/notifications-store.ts", {
    "@/lib/api": { __esModule: true, default: api },
    "@react-native-async-storage/async-storage": { __esModule: true, default: { removeItem: async () => {} } },
    "@/lib/notifications/unread": U,
    "@/lib/paging/cursor-page": P,
    "./auth-store": { translateErrorMessage: (_e, text) => text, useAuthStore: { getState: () => ({ user: { _id: "me", role: "parent" } }) } },
  }).useNotificationsStore;
};
const CP = load("lib/chat/pages.ts", { "@/lib/paging/cursor-page": P });
const newChat = () => {
  calls = []; fail = null; gate = null;
  return load("lib/stores/chat-store.ts", {
    "../api": { __esModule: true, default: api },
    "../socket": { __esModule: true, default: { isConnected: () => true } },
    "../chat/send": load("lib/chat/send.ts"),
    "../chat/pages": CP,
    "../paging/cursor-page": P,
  }).useChatStore;
};
const listCalls = () => calls.filter((c) => c.url === "/notifications").map((c) => c.params);
const range = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => noti(from - i)._id);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("2,000 notifications: opens with one page of 30, the unread number is the real one", async () => {
  db = Array.from({ length: 2000 }, (_, i) => noti(i + 1));
  const s = newStore();
  await s.getState().fetchNotifications();
  assert.deepEqual(listCalls(), [{ limit: 30 }]);
  assert.deepEqual(s.getState().notifications.map((n) => n._id), range(2000, 1971));
  assert.equal(s.getState().unreadCount, 2000);
});
test("scrolling loads the next pages once each, to the end, nothing missing or twice", async () => {
  db = Array.from({ length: 95 }, (_, i) => noti(i + 1, { createdAt: day(Math.ceil((i + 1) / 4)) })); // 4 in the same moment
  const s = newStore();
  await s.getState().fetchNotifications();
  await Promise.all([s.getState().loadMore(), s.getState().loadMore()]); // two scroll events
  assert.equal(listCalls().length, 2);
  for (let i = 0; i < 5; i++) await s.getState().loadMore();
  assert.equal(listCalls().length, 4, "stops at the end");
  const ids = s.getState().notifications.map((n) => n._id);
  assert.equal(new Set(ids).size, 95);
  assert.equal(ids.length, 95);
  assert.equal(s.getState().nextCursor, null);
});
test("next page failed: what is loaded stays, asked again from the same place", async () => {
  db = Array.from({ length: 40 }, (_, i) => noti(i + 1));
  const s = newStore();
  await s.getState().fetchNotifications();
  fail = (_u, p) => !!p.before;
  await s.getState().loadMore();
  assert.equal(s.getState().moreFailed, true);
  assert.equal(s.getState().isLoadingMore, false);
  assert.equal(s.getState().notifications.length, 30);
  fail = null;
  await s.getState().loadMore();
  assert.equal(s.getState().moreFailed, false);
  assert.equal(s.getState().notifications.length, 40);
});
test("reconnect after scrolling: new ones on top, loaded pages stay; too many new ones → starts again", async () => {
  db = Array.from({ length: 100 }, (_, i) => noti(i + 1));
  const s = newStore();
  await s.getState().fetchNotifications();
  await s.getState().loadMore();
  db.push(noti(101), noti(102));
  await s.getState().fetchNotifications({ silent: true });
  assert.deepEqual(s.getState().notifications.map((n) => n._id), range(102, 41));
  await s.getState().loadMore();
  assert.deepEqual(s.getState().notifications.map((n) => n._id), range(102, 11));
  for (let i = 103; i <= 150; i++) db.push(noti(i));
  await s.getState().fetchNotifications({ silent: true });
  assert.deepEqual(s.getState().notifications.map((n) => n._id), range(150, 121));
  await s.getState().loadMore();
  assert.deepEqual(s.getState().notifications.map((n) => n._id), range(150, 91), "no gap");
});
test("list never opened: a background refresh only asks the number", async () => {
  db = [noti(1)];
  const s = newStore();
  await s.getState().fetchNotifications({ silent: true });
  assert.deepEqual(calls.map((c) => c.url), ["/notifications/unread-count"]);
  assert.equal(s.getState().unreadCount, 1);
});
test("parent with two children: one child's pages, numbers of the other child", async () => {
  db = [];
  for (let i = 1; i <= 80; i++) db.push(noti(i, { studentId: i % 2 ? "an" : "binh" }));
  db.push(noti(81), noti(82, { userId: null }));
  const s = newStore();
  await s.getState().fetchNotifications({ studentId: "an" });
  assert.deepEqual(listCalls(), [{ limit: 30, studentId: "an" }]);
  assert.ok(s.getState().notifications.every((n) => n.studentId !== "binh"));
  await s.getState().loadMore();
  assert.equal(s.getState().notifications.length, 42);
  assert.deepEqual(U.unreadFor(s.getState(), "an"), { shown: 42, others: 40, otherIds: ["binh"] });
  assert.deepEqual(U.unreadFor(s.getState(), null), { shown: 82, others: 0, otherIds: [] });
  // Switching child: never the other child's list under the new name, even while loading
  const switching = s.getState().fetchNotifications({ studentId: "binh" });
  assert.ok(s.getState().notifications.every((n) => n.studentId !== "an"));
  await switching;
  assert.equal(s.getState().notifications.filter((n) => n.studentId === "binh").length, 28);
});
test("switching child twice quickly: the last one is shown whatever answers last", async () => {
  db = Array.from({ length: 10 }, (_, i) => noti(i + 1, { studentId: i % 2 ? "an" : "binh" }));
  const s = newStore();
  let release;
  gate = (u, p) => (p.studentId === "an" ? new Promise((r) => (release = r)) : null);
  const slow = s.getState().fetchNotifications({ studentId: "an" });
  await s.getState().fetchNotifications({ studentId: "binh" });
  release();
  await slow;
  assert.ok(s.getState().notifications.every((n) => n.studentId === "binh"));
  assert.equal(s.getState().isLoading, false);
});
test("live notification: counted once; about the other child it is only counted", async () => {
  db = [noti(1, { studentId: "an" })];
  const s = newStore();
  await s.getState().fetchNotifications({ studentId: "an" });
  s.getState().addIncoming(noti(2, { studentId: "an" }));
  s.getState().addIncoming(noti(2, { studentId: "an" }));
  s.getState().addIncoming(noti(3, { studentId: "binh" }));
  s.getState().addIncoming(noti(3, { studentId: "binh" }));
  assert.deepEqual(s.getState().notifications.map((n) => n._id), [noti(2)._id, noti(1)._id]);
  assert.equal(s.getState().unreadCount, 3);
  assert.deepEqual(s.getState().unreadByStudent, { an: 2, binh: 1 });
});
test("live notification while the number is asked: asked again, not counted twice or lost", async () => {
  db = [noti(1), noti(2)];
  const s = newStore();
  let done = false;
  gate = async (u) => {
    if (u !== "/notifications/unread-count" || done) return;
    done = true;
    db.push(noti(3));
    s.getState().addIncoming(noti(3));
  };
  await s.getState().fetchUnreadCount();
  assert.equal(s.getState().unreadCount, 3);
});
test("read and delete lower the numbers; a push about one not loaded is marked read too", async () => {
  db = Array.from({ length: 40 }, (_, i) => noti(i + 1, { studentId: "an" }));
  const s = newStore();
  await s.getState().fetchNotifications();
  const [a, b] = s.getState().notifications;
  await Promise.all([s.getState().markAsRead(a._id), s.getState().markAsRead(a._id)]); // double tap
  assert.equal(s.getState().unreadCount, 39);
  await s.getState().deleteNotification(b._id);
  await s.getState().deleteNotification(a._id); // already read
  assert.equal(s.getState().unreadCount, 38);
  assert.deepEqual(s.getState().unreadByStudent, { an: 38 });
  await s.getState().markAsRead(noti(1)._id); // on page 2
  assert.equal(db.find((n) => n._id === noti(1)._id).read, true);
  assert.equal(s.getState().unreadCount, 37);
  await s.getState().markAllAsRead(null);
  assert.deepEqual(calls.filter((c) => c.url.endsWith("read-all")), [{ url: "/notifications/read-all", params: {}, body: undefined }]);
  assert.equal(s.getState().unreadCount, 0);
  assert.deepEqual(s.getState().unreadByStudent, {});
});
test("delete all: general notifications of older pages take their place", async () => {
  db = Array.from({ length: 80 }, (_, i) => noti(i + 1, i % 2 ? {} : { userId: null }));
  const s = newStore();
  await s.getState().fetchNotifications();
  await s.getState().deleteAllNotifications(null);
  assert.deepEqual(calls.filter((c) => c.url === "/notifications").at(-2).params, {}, "no empty studentId");
  for (let i = 0; i < 3; i++) await s.getState().loadMore();
  assert.equal(s.getState().notifications.length, 40);
  assert.ok(s.getState().notifications.every((n) => n.isBroadcast));
  assert.equal(s.getState().unreadCount, 40);
});
const twoChildren = () => {
  db = [];
  for (let i = 1; i <= 80; i++) db.push(noti(i, { studentId: i % 2 ? "an" : "binh" }));
  db.push(noti(81), noti(82, { userId: null })); // the parent's own, a general one
};
test("one child: mark all read covers pages not loaded, the other child's stay unread", async () => {
  twoChildren();
  const s = newStore();
  await s.getState().fetchNotifications({ studentId: "an" });
  await s.getState().markAllAsRead("an");
  const sent = calls.filter((c) => /read/.test(c.url) && !/unread/.test(c.url));
  assert.deepEqual(sent, [{ url: "/notifications/read-all", params: { studentId: "an" }, body: undefined }], "one request");
  assert.equal(calls.at(-1).url, "/notifications/unread-count");
  assert.ok(s.getState().notifications.every((n) => n.isRead));
  assert.equal(s.getState().unreadCount, 40);
  assert.deepEqual(U.unreadFor(s.getState(), "an"), { shown: 0, others: 40, otherIds: ["binh"] });
  // The number asked again failed: still right
  twoChildren();
  await s.getState().fetchNotifications({ studentId: "an" });
  fail = (u) => u.endsWith("unread-count");
  await s.getState().markAllAsRead("an");
  assert.equal(s.getState().unreadCount, 40);
  assert.deepEqual(s.getState().unreadByStudent, { binh: 40 });
});
test("one child: delete all keeps the other child's and the general ones", async () => {
  twoChildren();
  const s = newStore();
  await s.getState().fetchNotifications({ studentId: "an" });
  await s.getState().deleteAllNotifications("an");
  assert.equal(db.length, 41);
  assert.deepEqual(s.getState().notifications.map((n) => n._id), [noti(82)._id]);
  assert.equal(s.getState().unreadCount, 41);
  await s.getState().fetchNotifications({ studentId: "binh" });
  assert.equal(s.getState().notifications.length, 30);
  // Another child selected while the question was open: only the one named is deleted
  twoChildren();
  await s.getState().fetchNotifications({ studentId: "binh" });
  await s.getState().deleteAllNotifications("an");
  assert.ok(s.getState().notifications.some((n) => n.studentId === "binh"));
  assert.equal(db.filter((n) => n.studentId === "binh").length, 40);
});
test("mark all / delete all refused: nothing changes, the screen is told", async () => {
  twoChildren();
  const s = newStore();
  await s.getState().fetchNotifications({ studentId: "an" });
  fail = (u) => u === "/notifications/read-all" || u === "/notifications";
  await assert.rejects(s.getState().markAllAsRead("an"));
  await assert.rejects(s.getState().deleteAllNotifications("an"));
  assert.equal(s.getState().unreadCount, 82);
  assert.equal(s.getState().notifications.length, 30);
  const n = read("app/(tabs)/notifications.tsx");
  assert.ok(n.includes("await markAllAsRead(childFilter);"));
  assert.ok(n.includes("onPress: () => deleteAll(childFilter),"));
});
test("first page failed: message for the screen, number kept", async () => {
  db = [noti(1)];
  const s = newStore();
  await s.getState().fetchUnreadCount();
  fail = () => true;
  await s.getState().fetchNotifications();
  assert.equal(s.getState().error, "Không thể tải thông báo");
  assert.equal(s.getState().isLoading, false);
  assert.equal(s.getState().unreadCount, 1);
});
test("a server without paging: its array is one complete page", () => {
  assert.deepEqual(P.readPage([1, 2]), { items: [1, 2], nextCursor: null });
  assert.deepEqual(P.readPage(null), { items: [], nextCursor: null });
});

test("chat: newest 30 first, older ones above when scrolled up, to the start", async () => {
  chat = Array.from({ length: 70 }, (_, i) => msg(i + 1));
  const s = newChat();
  await s.getState().fetchMessages("u2");
  assert.deepEqual(calls[0], { url: "/chat/messages", params: { with: "u2", limit: 30 } });
  const texts = () => s.getState().messages.u2.map((m) => Number(m.content.slice(4)));
  assert.deepEqual([texts()[0], texts().at(-1), texts().length], [41, 70, 30]);
  await Promise.all([s.getState().loadOlderMessages("u2"), s.getState().loadOlderMessages("u2")]);
  assert.equal(calls.length, 2);
  for (let i = 0; i < 3; i++) await s.getState().loadOlderMessages("u2");
  assert.equal(calls.length, 3, "stops at the first message");
  assert.deepEqual(texts(), Array.from({ length: 70 }, (_, i) => i + 1));
});
test("chat: opened again or reloaded after sending keeps the older pages; a live message is not lost", async () => {
  chat = Array.from({ length: 70 }, (_, i) => msg(i + 1));
  const s = newChat();
  await s.getState().fetchMessages("u2");
  await s.getState().loadOlderMessages("u2");
  chat.push(msg(71));
  gate = (u) => { if (u === "/chat/messages") s.getState().addMessage(msg(72)); }; // 72 comes while loading
  await s.getState().fetchMessages("u2");
  gate = null;
  const n = s.getState().messages.u2.map((m) => Number(m.content.slice(4)));
  assert.deepEqual(n, Array.from({ length: 62 }, (_, i) => i + 11));
  await s.getState().loadOlderMessages("u2");
  assert.equal(s.getState().messages.u2.length, 72);
});
test("chat: older page failed → stays, tried again on tap", async () => {
  chat = Array.from({ length: 40 }, (_, i) => msg(i + 1));
  const s = newChat();
  await s.getState().fetchMessages("u2");
  fail = (_u, p) => !!p.before;
  const log = console.error; console.error = () => {};
  await s.getState().loadOlderMessages("u2");
  console.error = log;
  assert.deepEqual([s.getState().older.u2.failed, s.getState().older.u2.loading, s.getState().messages.u2.length], [true, false, 30]);
  fail = null;
  await s.getState().loadOlderMessages("u2");
  assert.equal(s.getState().messages.u2.length, 40);
});
test("screens use them", () => {
  const n = read("app/(tabs)/notifications.tsx");
  assert.ok(n.includes("fetchNotifications({ studentId: childFilter });"));
  assert.ok(n.includes("onEndReached={() => !moreFailed && loadMore()}"));
  assert.ok(!n.includes("visibleCount"));
  for (const f of ["StudentHome", "ParentHome"]) assert.ok(read(`components/home/${f}.tsx`).includes("void fetchUnreadCount();"), f);
  assert.ok(read("components/home/TeacherHome.tsx").includes("fetchUnreadCount()"));
  assert.ok(read("components/chat/ChatDetailModal.tsx").includes("{...olderMessages}"));
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
