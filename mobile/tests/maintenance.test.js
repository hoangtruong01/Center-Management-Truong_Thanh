// PLT-20: 503 MAINTENANCE keeps the session and what was typed; admin form and words.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { createPhone, until, wait } = require("./session-harness");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(
    (n) => stubs[n] ?? (n.startsWith("@/") ? load(`${n.slice(2)}.ts`, stubs) : n.startsWith("./") ? load(path.posix.join(path.posix.dirname(rel), `${n}.ts`), stubs) : require(n)),
    mod, mod.exports,
  );
  return mod.exports;
};
const END = "2027-01-13T16:00:00.000Z";
const CLOSED = [503, { statusCode: 503, code: "MAINTENANCE", message: "Đang nâng cấp", expectedEndAt: END }];

/** Signed in as `role`, then the server closes: `s.closed`. */
const open = async (role, over = {}) => {
  const s = { closed: false, expired: false, ...over };
  const phone = createPhone(async (method, url, body, headers) => {
    if (url === "/auth/login") return s.closed && role !== "admin" ? CLOSED : [200, { accessToken: "a1", refreshToken: "r1", user: { _id: "u1", role } }];
    if (s.closed && role !== "admin") return CLOSED;
    if (url === "/auth/refresh") return [200, { accessToken: "a2", refreshToken: "r2" }];
    if (s.expired && headers.authorization === "Bearer a1") return [401, {}];
    return [200, { url, body }];
  });
  if (!s.signedOut) await phone.auth().login("x@y.vn", "secret1");
  return { s, phone, closed: () => phone.gate.useGate.getState().gate };
};
const settled = (p) => { const r = { state: "waiting" }; p.then((v) => Object.assign(r, { state: "ok", v }), (e) => Object.assign(r, { state: "failed", e })); return r; };

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("reading: covered, still signed in, nothing fails; filled by itself when it is over", async () => {
  const { s, phone, closed } = await open("parent");
  s.closed = true;
  const r = settled(phone.api.default.get("/payments/my"));
  await until(() => closed().kind === "maintenance");
  await wait(20);
  assert.deepEqual(closed(), { kind: "maintenance", message: "Đang nâng cấp", expectedEndAt: END });
  assert.equal(r.state, "waiting");
  assert.equal(phone.auth().isAuthenticated, true);
  assert.equal((await phone.saved()).refreshToken, "r1");
  assert.deepEqual(phone.replaced, []);
  s.closed = false;
  phone.gate.maintenanceOver();
  await until(() => r.state === "ok");
  assert.equal(r.v.data.url, "/payments/my");
});

test("sending: never sent again on its own, handed back as not saved", async () => {
  const { s, phone, closed } = await open("teacher");
  s.closed = true;
  const r = settled(phone.api.default.post("/attendance", { a: 1 }));
  await until(() => closed().kind === "maintenance");
  s.closed = false;
  phone.gate.maintenanceOver();
  await until(() => r.state === "failed");
  assert.equal(phone.urls().filter((u) => u === "post /attendance").length, 1);
  const E = load("lib/errors.ts");
  assert.equal(E.friendlyError(r.e, "x"), E.MSG_AFTER_MAINTENANCE);
  assert.equal(E.friendlyError({ response: { status: 503, data: {} } }, "x"), E.MSG_SERVER);
});

test("a screen that keeps asking asks once when it is over", async () => {
  const { s, phone, closed } = await open("parent");
  s.closed = true;
  const all = [1, 2, 3].map(() => settled(phone.api.default.get("/payments/1", { params: { a: 1 } })));
  const other = settled(phone.api.default.get("/payments/2"));
  await until(() => closed().kind === "maintenance" && phone.log.length === 5);
  await wait(20);
  s.closed = false;
  phone.gate.maintenanceOver();
  await until(() => [...all, other].every((r) => r.state === "ok"));
  assert.equal(phone.log.length, 7);
});

test("expired token: refresh closed too → same wait, then refreshed as usual", async () => {
  let refreshClosed = true;
  const phone = createPhone(async (m, url, b, headers) => {
    if (url === "/auth/login") return [200, { accessToken: "a1", refreshToken: "r1", user: { _id: "u1", role: "student" } }];
    if (url === "/auth/refresh") return refreshClosed ? CLOSED : [200, { accessToken: "a2", refreshToken: "r2" }];
    return headers.authorization === "Bearer a1" ? [401, {}] : [200, "ok"];
  });
  await phone.auth().login("x@y.vn", "secret1");
  const r = settled(phone.api.default.get("/x"));
  await until(() => phone.gate.useGate.getState().gate.kind === "maintenance");
  await wait(20);
  assert.equal(r.state, "waiting");
  refreshClosed = false;
  phone.gate.maintenanceOver();
  await until(() => r.state === "ok");
  assert.equal((await phone.saved()).accessToken, "a2");
});

test("signing in: an admin gets in; others go back to the screen without an error", async () => {
  const a = await open("admin", { closed: true, signedOut: true });
  a.phone.gate.reportMaintenance(CLOSED[1]);
  a.phone.gate.openAdminSignIn();
  await a.phone.auth().login("a@y.vn", "secret1");
  assert.equal(a.phone.auth().isAuthenticated, true);
  assert.equal(a.phone.gate.useGate.getState().adminSignIn, false);

  const p = await open("parent", { closed: true, signedOut: true });
  p.phone.gate.openAdminSignIn();
  await assert.rejects(p.phone.auth().login("p@y.vn", "secret1"), (e) => e.maintenance === true);
  const { error, isLoading, isAuthenticated } = p.phone.auth();
  assert.deepEqual([error, isLoading, isAuthenticated], [null, false, false]);
  assert.equal(p.phone.gate.useGate.getState().adminSignIn, false);
  assert.equal(p.closed().kind, "maintenance");
});

test("signed out while waiting: the old request never comes back", async () => {
  const { s, phone, closed } = await open("parent");
  s.closed = true;
  const r = settled(phone.api.default.get("/payments/my"));
  await until(() => closed().kind === "maintenance");
  phone.api.abortSessionRequests();
  s.closed = false;
  const before = phone.log.length;
  phone.gate.maintenanceOver();
  await wait(30);
  assert.equal(r.state, "waiting");
  assert.equal(phone.log.length, before);
});

test("a 503 without the code, or no answer, is not maintenance; an update asked for stays", async () => {
  const { phone } = await open("parent");
  const { isMaintenanceError, reportMaintenance, maintenanceOver, setGate, useGate } = phone.gate;
  assert.equal(isMaintenanceError({ response: { status: 503, data: {} } }), false);
  assert.equal(isMaintenanceError(new Error("Network Error")), false);
  setGate({ kind: "update", storeUrl: null });
  reportMaintenance(CLOSED[1]);
  maintenanceOver();
  assert.equal(useGate.getState().gate.kind, "update");
});

// ---- Admin ----
const gates = [];
const calls = [];
let reply = {};
const api = Object.fromEntries(["get", "put", "post"].map((m) => [m, async (url, body) => { calls.push([m, url, body]); return { data: reply }; }]));
const M = load("lib/app-config/admin-maintenance.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "./gate-store": { reportMaintenance: (x) => gates.push(["on", x.message]), maintenanceOver: () => gates.push(["off"]) },
});
const now = new Date("2027-01-13T14:20:00.000Z"); // 21:20 in Vietnam

test("form: what is saved, a first message, an end that is still ahead", () => {
  assert.deepEqual(M.formOf({ message: null, expectedEndAt: null }, now), { message: M.FIRST_MESSAGE, timed: false, day: "2027-01-13", time: "23:00" });
  assert.deepEqual(M.formOf({ message: "a", expectedEndAt: END }, now), { message: "a", timed: true, day: "2027-01-13", time: "23:00" });
  const past = "2027-01-12T16:00:00.000Z";
  assert.equal(M.formOf({ message: "a", expectedEndAt: past }, now).timed, false);
  assert.equal(M.formOf({ message: "a", expectedEndAt: past, enabled: true }, now).timed, true);
});

test("body: Vietnam time, must be ahead unless unchanged, trimmed message", () => {
  const form = { message: " a ", timed: true, day: "2027-01-13", time: "23:00" };
  assert.deepEqual(M.bodyOf(form, null, now), { body: { message: "a", expectedEndAt: END } });
  assert.deepEqual(M.bodyOf({ ...form, timed: false }, END, now), { body: { message: "a", expectedEndAt: null } });
  assert.match(M.bodyOf({ ...form, time: "21:20" }, null, now).wrong, /sau giờ hiện tại/);
  assert.match(M.bodyOf({ ...form, message: "  " }, null, now).wrong, /lời nhắn/);
  const past = "2027-01-13T14:00:12.345Z";
  assert.deepEqual(M.bodyOf({ ...form, time: "21:00" }, past, now), { body: { message: "a", expectedEndAt: past } });
});

test("words: since when, from when to when", () => {
  assert.equal(M.sinceText("2027-01-13T15:05:00.000Z", now), "22:05");
  assert.equal(M.sinceText("2027-01-12T15:05:00.000Z", now), "22:05 ngày 12/01/2027");
  assert.equal(M.sinceText(null, now), "");
  assert.equal(M.spanText({ startedAt: "2027-01-13T15:05:00.000Z", endedAt: "2027-01-13T15:40:00.000Z" }), "13/01/2027, 22:05 đến 22:40");
  assert.equal(M.spanText({ startedAt: "2027-01-13T16:05:00.000Z", endedAt: "2027-01-13T17:10:00.000Z" }), "13/01/2027, 23:05 đến 14/01/2027, 00:10");
  assert.equal(M.spanText({ startedAt: "2027-01-13T15:05:00.000Z", endedAt: null }), "13/01/2027, 22:05");
});

test("on, off and save use the agreed routes, and the strip follows the answer", async () => {
  reply = { enabled: true, message: "a", history: null };
  const body = { message: "a", expectedEndAt: null };
  assert.deepEqual((await M.startMaintenance(body)).history, []);
  reply = { enabled: false, message: "a", history: [] };
  await M.stopMaintenance();
  await M.saveMaintenance(body);
  assert.deepEqual(calls, [["post", "/admin/maintenance/start", body], ["post", "/admin/maintenance/stop", undefined], ["put", "/admin/maintenance", body]]);
  assert.deepEqual(gates, [["on", "a"], ["off"], ["off"]]);
  assert.equal(M.useMaintenance.getState().state.enabled, false);
});

test("screens wired: checks only while shown, hotlines, sign-in only when nobody is signed in", () => {
  const gate = read("components/app-config/AppConfigGate.tsx");
  assert.ok(gate.includes('AppState.currentState === "active" && check(false), CHECK_MS'));
  assert.ok(gate.includes("const CHECK_MS = 60_000"));
  assert.ok(gate.includes("onSignIn={signedIn ? undefined : signIn}"));
  const cover = read("components/app-config/GateCover.tsx");
  assert.ok(cover.includes("CENTER_LINES.map") && cover.includes("callPhone(label)") && cover.includes("Đăng nhập quản trị"));
  assert.ok(read("components/home/AdminHome.tsx").includes('"/(tabs)/admin/maintenance"'));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.stack); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
