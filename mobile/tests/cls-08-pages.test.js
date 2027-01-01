// CLS-08.MOB: the admin's account and class lists are loaded page by page;
// role, status and search are applied by the server.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const React = require("react");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};

// ---- a server with the paging of BE 70f462e ----
const ALLOWED = {
  "/users": { keys: ["page", "limit", "q", "sort", "role", "status", "branchId"], status: ["active", "pending", "locked"] },
  "/classes": { keys: ["page", "limit", "q", "sort", "branchId", "teacherId", "status", "studentId"], status: ["active", "inactive", "completed"] },
};
let db, calls, fail, gate, oldServer;
const refuse = (status) => { throw { response: { status, data: {} } }; };
const api = {
  async get(url, { params = {} } = {}) {
    calls.push({ url, params });
    if (fail && fail(params, url)) refuse(500);
    if (oldServer) return { data: db[url].filter((x) => !params.role || x.role === params.role) };
    const rule = ALLOWED[url];
    for (const [k, v] of Object.entries(params)) {
      if (!rule.keys.includes(k) || v === "" || v === undefined) refuse(400);
      if (k === "status" && !rule.status.includes(v)) refuse(400);
      if (k === "q" && v.length > 100) refuse(400);
      if (k === "limit" && (v < 1 || v > 200)) refuse(400);
    }
    const { page, limit, q, sort, ...exact } = params;
    const rows = db[url].filter(
      (x) => Object.entries(exact).every(([k, v]) => x[k] === v) && (!q || x.name.toLowerCase().includes(q.toLowerCase())),
    );
    if (sort !== undefined && sort !== "createdAt") rows.reverse();
    const data = { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
    if (gate) await gate(params, url);
    return { data };
  },
};
const user = (n, extra = {}) => ({ _id: `u${n}`, name: `Người ${n}`, role: "student", status: "active", ...extra });
const cls = (n, extra = {}) => ({
  _id: `c${n}`, name: `Lớp ${n}`, status: "active", studentCount: n,
  teacherId: { _id: "t1", name: "Cô Lan" }, branchId: { _id: "b1", name: "Cơ sở 1" }, ...extra,
});
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const reset = () => {
  db = { "/users": [], "/classes": [] };
  calls = [];
  fail = gate = null;
  oldServer = false;
};
const listCalls = () => calls.filter((c) => c.params.limit !== 1);

const errors = load("lib/errors.ts");
const cursor = load("lib/paging/cursor-page.ts");
const P = load("lib/paging/page-list.ts", { "@/lib/errors": errors, "@/lib/paging/cursor-page": cursor });
const H = load("lib/paging/use-paged-list.ts", { "@/lib/paging/page-list": P });
const paging = { "@/lib/api": { default: api, __esModule: true }, "@/lib/paging/page-list": P, "@/lib/paging/use-paged-list": H };
const A = load("lib/accounts/account-list.ts", paging);
const store = load("lib/stores/classes-store.ts", {
  "@/lib/classes/fee-policy": { sendWithPolicy: async (_f, body, send) => ({ result: await send(body), dropped: false }) },
  "@/lib/api": paging["@/lib/api"],
  "@/lib/constants/subjects": load("lib/constants/subjects.ts"),
  "./auth-store": { translateErrorMessage: (_e, text) => text },
});
const C = load("lib/classes/admin-class-list.ts", { ...paging, "@/lib/stores/classes-store": store });

const getUsers = async (params) => (await api.get("/users", { params })).data;
const newList = () => {
  const seen = { state: null };
  const list = P.createPagedList(getUsers, "Không thể tải danh sách người dùng", (s) => { seen.state = s; });
  return { list, seen };
};

// ---- the hooks run in the real React; the component draws nothing ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
global.window = { event: undefined, HTMLIFrameElement: class {} };
global.IS_REACT_ACT_ENVIRONMENT = true;
const mount = async (useHook, props) => {
  const { createRoot } = require("react-dom/client");
  const doc = { nodeType: 9, addEventListener() {}, removeEventListener() {}, activeElement: null };
  const box = { nodeType: 1, tagName: "DIV", nodeName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: doc, addEventListener() {}, removeEventListener() {}, textContent: "" };
  const root = createRoot(box);
  const view = { result: null, renders: 0 };
  const Probe = (p) => { view.result = useHook(p); view.renders++; return null; };
  view.render = (p) => React.act(async () => { root.render(React.createElement(Probe, p)); });
  view.wait = (ms) => React.act(async () => { await sleep(ms); });
  view.run = (fn) => React.act(async () => { await fn(view.result); });
  view.close = () => React.act(async () => { root.unmount(); });
  await view.render(props);
  return view;
};

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("120 accounts: 50, then 50, then 20, then no request at all", async () => {
  db["/users"] = many(120, user);
  const { list, seen } = newList();
  await list.show([{ sort: "createdAt" }]);
  assert.equal(seen.state.items.length, 50);
  assert.deepEqual(calls[0].params, { sort: "createdAt", page: 1, limit: 50 });
  await list.loadMore();
  assert.equal(seen.state.items.length, 100);
  await list.loadMore();
  assert.equal(seen.state.items.length, 120);
  assert.deepEqual(seen.state.items.map((u) => u._id), db["/users"].map((u) => u._id));
  await list.loadMore();
  assert.deepEqual(calls.map((c) => c.params.page), [1, 2, 3]);
});

test("exactly 50 accounts: one request", async () => {
  db["/users"] = many(50, user);
  const { list } = newList();
  await list.show([{}]);
  await list.loadMore();
  assert.equal(calls.length, 1);
});

test("two scroll events at once ask for one page", async () => {
  db["/users"] = many(120, user);
  const { list, seen } = newList();
  await list.show([{}]);
  await Promise.all([list.loadMore(), list.loadMore()]);
  assert.equal(calls.length, 2);
  assert.equal(seen.state.items.length, 100);
});

test("an account pushed onto the next page is not shown twice", async () => {
  db["/users"] = many(80, user);
  const { list, seen } = newList();
  await list.show([{}]);
  db["/users"].unshift(user(999)); // u50 moves to page 2
  await list.loadMore();
  const ids = seen.state.items.map((u) => u._id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 80);
});

test("next page fails: the loaded part stays, only \"Thử lại\" asks again", async () => {
  db["/users"] = many(80, user);
  const { list, seen } = newList();
  await list.show([{}]);
  fail = (p) => p.page === 2;
  await list.loadMore();
  assert.equal(seen.state.items.length, 50);
  assert.equal(seen.state.moreError, P.MSG_MORE_FAILED);
  assert.equal(seen.state.loadingMore, false);
  await list.loadMore(); // the end of the list is still on screen
  assert.equal(calls.length, 2);
  fail = null;
  await list.retry();
  assert.equal(seen.state.items.length, 80);
  assert.equal(seen.state.moreError, null);
});

test("first page fails: an error, not an empty list; \"Thử lại\" loads it", async () => {
  db["/users"] = many(3, user);
  fail = () => true;
  const { list, seen } = newList();
  assert.equal(await list.show([{}]), false);
  assert.ok(seen.state.error);
  assert.equal(seen.state.loading, false);
  fail = null;
  await list.retry();
  assert.equal(seen.state.items.length, 3);
  assert.equal(seen.state.error, null);
});

test("reload: the old items stay while loading and when it fails", async () => {
  db["/users"] = many(80, user);
  const { list, seen } = newList();
  await list.show([{}]);
  await list.loadMore();
  fail = () => true;
  const again = list.reload();
  assert.equal(seen.state.items.length, 80);
  assert.equal(await again, false);
  assert.equal(seen.state.items.length, 80);
  fail = null;
  await list.reload();
  assert.equal(seen.state.items.length, 50);
  await list.loadMore();
  assert.equal(seen.state.items.length, 80);
});

test("the slow answer of the filter before never replaces the new one", async () => {
  db["/users"] = [...many(60, user), user(900, { role: "admin" })];
  let release;
  gate = (p) => (p.role === "student" ? new Promise((r) => { release = r; }) : null);
  const { list, seen } = newList();
  const slow = list.show([{ role: "student" }]);
  await list.show([{ role: "admin" }]);
  release();
  await slow;
  assert.deepEqual(seen.state.items.map((u) => u._id), ["u900"]);
  await list.loadMore(); // no page 2 of the old filter either
  assert.equal(calls.length, 2);
});

test("a next page still on its way is dropped when the filter changes", async () => {
  db["/users"] = [...many(60, user), user(900, { role: "admin" })];
  const { list, seen } = newList();
  await list.show([{ role: "student" }]);
  let release;
  gate = (p) => (p.page === 2 ? new Promise((r) => { release = r; }) : null);
  const slow = list.loadMore();
  await list.show([{ role: "admin" }]);
  release();
  await slow;
  assert.deepEqual(seen.state.items.map((u) => u._id), ["u900"]);
  assert.equal(seen.state.loadingMore, false);
});

test("an older server answers a plain array: one complete list, no loop", async () => {
  db["/users"] = many(120, user);
  oldServer = true;
  const { list, seen } = newList();
  await list.show([{}]);
  await list.loadMore();
  assert.equal(seen.state.items.length, 120);
  assert.equal(calls.length, 1);
});

test("account query: only what is chosen is sent, search trimmed and at most 100 characters", () => {
  assert.deepEqual(A.accountParams("all", "all", "   "), { sort: "-createdAt" });
  assert.deepEqual(A.accountParams("teacher", "locked", " lan "), { sort: "-createdAt", role: "teacher", status: "locked", q: "lan" });
  assert.equal(A.accountParams("all", "all", "x".repeat(150)).q.length, 100);
});

test("account numbers: totals of the server, a missing one is not a false 0", async () => {
  db["/users"] = [...many(70, user), user(80, { role: "parent", status: "pending" }), user(81, { role: "teacher", status: "locked" })];
  const roles = await A.countRoles();
  assert.deepEqual(roles, { student: 70, parent: 1, teacher: 1, admin: 0 });
  assert.equal(A.allRoles(roles), 72);
  assert.deepEqual(await A.countStatuses("all"), { active: 70, locked: 1, pending: 1 });
  assert.deepEqual(await A.countStatuses("parent"), { active: 0, locked: 0, pending: 1 });
  assert.ok(calls.every((c) => c.params.limit === 1));
  fail = (p) => p.role === "admin";
  assert.equal(A.allRoles(await A.countRoles()), undefined);
});

const useAccounts = (p) => A.useAccountList(p.role, p.status, p.search);

test("typing: one search, 300 ms after the last letter", async () => {
  db["/users"] = [...many(60, user), user(900, { name: "Nguyễn Lan" })];
  const view = await mount(useAccounts, { role: "all", status: "all", search: "" });
  assert.equal(view.result.items.length, 50);
  calls = [];
  for (const search of ["l", "la", "lan"]) {
    await view.render({ role: "all", status: "all", search });
    await view.wait(60);
  }
  assert.equal(calls.length, 0);
  await view.wait(320);
  assert.deepEqual(calls.map((c) => c.params), [{ sort: "-createdAt", q: "lan", page: 1, limit: 50 }]);
  assert.deepEqual(view.result.items.map((u) => u._id), ["u900"]);
  await view.close();
});

test("role and status change at once and start again from page 1; the numbers follow the role, not the search", async () => {
  db["/users"] = [...many(120, user), user(900, { role: "teacher" }), user(901, { role: "teacher", status: "locked" })];
  const view = await mount(useAccounts, { role: "all", status: "all", search: "" });
  assert.equal(view.result.total, 122);
  assert.deepEqual(view.result.statuses, { active: 121, locked: 1, pending: 0, all: 122 });
  await view.run((r) => r.loadMore());
  assert.equal(view.result.items.length, 100);
  calls = [];
  await view.render({ role: "teacher", status: "all", search: "" });
  assert.deepEqual(listCalls().map((c) => c.params), [{ sort: "-createdAt", role: "teacher", page: 1, limit: 50 }]);
  assert.deepEqual(view.result.items.map((u) => u._id), ["u901", "u900"]);
  assert.deepEqual(view.result.statuses, { active: 1, locked: 1, pending: 0, all: 2 });
  assert.equal(view.result.total, 122);
  await view.render({ role: "teacher", status: "locked", search: "" });
  assert.deepEqual(view.result.items.map((u) => u._id), ["u901"]);
  await view.close();
});

test("numbers of the role before, answered late, are dropped", async () => {
  db["/users"] = [...many(5, user), user(900, { role: "teacher" })];
  let release = [];
  gate = (p) => (p.limit === 1 && p.status && !p.role ? new Promise((r) => release.push(r)) : null);
  const view = await mount(useAccounts, { role: "all", status: "all", search: "" });
  await view.render({ role: "teacher", status: "all", search: "" });
  assert.equal(view.result.statuses.active, 1);
  await view.run(async () => { release.forEach((r) => r()); });
  assert.equal(view.result.statuses.active, 1);
  await view.close();
});

test("after a change (lock, new account): list and numbers again, same filter", async () => {
  db["/users"] = many(3, user);
  const view = await mount(useAccounts, { role: "all", status: "active", search: "" });
  db["/users"][0].status = "locked";
  await view.run((r) => r.reload());
  assert.deepEqual(view.result.items.map((u) => u._id), ["u3", "u2"]);
  assert.deepEqual(view.result.statuses, { active: 2, locked: 1, pending: 0, all: 3 });
  await view.close();
});

test("screen closed before the answer: nothing is written", async () => {
  db["/users"] = many(3, user);
  let release;
  gate = (p) => (p.limit === 50 ? new Promise((r) => { release = r; }) : null);
  const view = await mount(useAccounts, { role: "all", status: "all", search: "" });
  const { renders } = view;
  await view.close();
  release();
  await sleep(5);
  assert.equal(view.renders, renders);
});

const useClasses = (p) => C.useAdminClassList(p.enabled, p.filter, p.search || "");

test("classes: \"Đã kết thúc\" shows ended then paused classes, with no gap and no repeat", async () => {
  db["/classes"] = [
    ...many(30, cls),
    ...many(70, (n) => cls(100 + n, { status: "completed" })),
    ...many(55, (n) => cls(300 + n, { status: "inactive" })),
  ];
  const view = await mount(useClasses, { enabled: true, filter: "inactive" });
  assert.deepEqual(view.result.counts, { all: 155, active: 30, inactive: 125 });
  assert.equal(view.result.items.length, 50);
  for (let i = 0; i < 4; i++) await view.run((r) => r.loadMore());
  const ids = view.result.items.map((c) => c._id);
  assert.equal(ids.length, 125);
  assert.equal(new Set(ids).size, 125);
  assert.ok(view.result.items.every((c) => !c.isActive));
  assert.deepEqual([ids[0], ids[69], ids[70], ids[124]], ["c170", "c101", "c355", "c301"]); // newest first in each group
  const asked = listCalls().length;
  await view.run((r) => r.loadMore());
  assert.equal(listCalls().length, asked);
  await view.close();
});

test("classes: no ended class yet, the paused ones still show at once", async () => {
  db["/classes"] = [cls(1), cls(2, { status: "inactive" })];
  const view = await mount(useClasses, { enabled: true, filter: "inactive" });
  assert.deepEqual(view.result.items.map((c) => c._id), ["c2"]);
  await view.close();
});

test("a class just created is the first of the list", async () => {
  db["/classes"] = many(60, cls);
  const view = await mount(useClasses, { enabled: true, filter: "all" });
  db["/classes"].push(cls(999));
  await view.run((r) => r.reload());
  assert.equal(view.result.items[0]._id, "c999");
  assert.equal(view.result.counts.all, 61);
  await view.close();
});

test("classes: one search 300 ms after the last letter, in both groups; the three numbers do not change", async () => {
  db["/classes"] = [
    cls(1, { name: "Toán A" }), cls(2), cls(3, { name: "Toán B", status: "completed" }),
    cls(4, { name: "Toán C", status: "inactive" }), cls(5, { status: "completed" }),
  ];
  const view = await mount(useClasses, { enabled: true, filter: "inactive" });
  const { counts } = view.result;
  assert.deepEqual(counts, { all: 5, active: 2, inactive: 3 });
  calls = [];
  for (const search of ["t", "to", "toán"]) {
    await view.render({ enabled: true, filter: "inactive", search });
    await view.wait(60);
  }
  assert.equal(calls.length, 0);
  await view.wait(320);
  assert.deepEqual(calls.map((c) => c.params), [
    { sort: "-createdAt", status: "completed", q: "toán", page: 1, limit: 50 },
    { sort: "-createdAt", status: "inactive", q: "toán", page: 1, limit: 50 },
  ]);
  assert.deepEqual(view.result.items.map((c) => c._id), ["c3", "c4"]);
  assert.deepEqual(view.result.counts, counts);
  await view.close();
});

test("classes: teacher and branch names stay, the size comes from studentCount", async () => {
  db["/classes"] = [cls(12)];
  const view = await mount(useClasses, { enabled: true, filter: "active" });
  const [c] = view.result.items;
  assert.equal(c.teacher.name, "Cô Lan");
  assert.equal(c.branch.name, "Cơ sở 1");
  assert.equal(C.classSize(c), 12);
  assert.equal(C.classSize({ studentIds: ["a", "b"] }), 2); // full list of the other roles
  assert.equal(C.classSize({ studentCount: 0, studentIds: ["a"] }), 0);
  await view.close();
});

test("classes: teachers, students and parents never call the paged list", async () => {
  const view = await mount(useClasses, { enabled: false, filter: "all" });
  assert.equal(calls.length, 0);
  await view.close();
});

test("full lists stay unpaged: teacher, branch and class pickers, timetable", async () => {
  for (const rel of ["lib/stores/users-store.ts", "lib/stores/branches-store.ts", "lib/stores/classes-store.ts"])
    assert.doesNotMatch(read(rel), /\bpage:\s*\d|params\.page|\blimit:/, rel);
  db["/classes"] = [cls(1)];
  oldServer = true;
  await store.useClassesStore.getState().fetchClasses();
  assert.deepEqual(calls, [{ url: "/classes", params: {} }]);
});

test("timetable: every session list asks for a date range", () => {
  for (const rel of ["app/(tabs)/schedule.tsx", "app/(tabs)/admin/attendance.tsx"]) {
    const asks = read(rel).split('api.get("/sessions/schedule"').slice(1);
    assert.ok(asks.length > 0, rel);
    for (const ask of asks) assert.match(ask.slice(0, 160), /startDate[\s\S]*endDate|scheduleParams\(/, rel);
  }
  // GET /sessions without a range would bring every session of the centre
  assert.doesNotMatch(read("app/(tabs)/schedule.tsx"), /\bfetchSessions\(|\bfetchSchedule\(/);
});

test("screens: no search or status filter left on the loaded part only", () => {
  const accounts = read("app/(tabs)/admin/accounts.tsx");
  assert.match(accounts, /useAccountList<User>\(selectedRole, statusFilter, searchQuery, learningFilter\)/);
  assert.doesNotMatch(accounts, /api\.get\(|\.items\.filter|fetchUsers/);
  assert.match(accounts, /onEndReached=\{accounts\.loadMore\}/);
  const classes = read("app/(tabs)/classes.tsx");
  assert.match(classes, /useAdminClassList\(isAdmin, activeFilter, searchQuery\)/);
  assert.match(classes, /\{isAdmin && \(\s*<SearchBar/); // the other roles have few classes
  assert.doesNotMatch(classes, /studentIds\?\.length/);
});

(async () => {
  for (const [name, fn] of tests) {
    reset();
    try {
      await fn();
      passed++;
      console.log("ok  ", name);
    } catch (e) {
      console.error("FAIL", name, "\n", e);
      process.exitCode = 1;
    }
  }
  console.log(`${passed} passed`);
})();
