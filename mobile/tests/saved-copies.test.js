// UXM-04: copies of timetable, fees and grades for reading without network.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, req = require) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(req, mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const S = load("lib/offline/saved-copies.ts");
const T = load("lib/offline/saved-copy-text.ts");
const memory = (delay = 0) => {
  const m = new Map();
  const wait = () => new Promise((r) => setTimeout(r, delay));
  return {
    m,
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => { await wait(); m.set(k, v); },
    removeItem: async (k) => { m.delete(k); },
    getAllKeys: async () => [...m.keys()],
  };
};
const test = async (name, fn) => {
  try { await fn(); console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const fees = { method: "get", url: "/payment-requests/my-children" };

(async () => {
  await test("only the listed GET routes are kept", () => {
    assert.equal(S.copyRoute({ url: "/grades/student/a" }).kind, "grades");
    // The average shown with those grades is still there without network
    assert.equal(S.copyRoute({ url: "/grades/student/a/summary" }).kind, null);
    assert.equal(S.copyRoute({ url: "/classes", params: { studentId: "a" } }).kind, null);
    for (const r of [
      { url: "/grades/student/a", method: "post" }, { url: "/auth/me" }, { url: "/chat/conversations" },
      { url: "/payments/create" }, { url: "/grades/student/a/class/b/rank" }, { url: "/users" }, {},
    ]) assert.equal(S.copyRoute(r), null, JSON.stringify(r));
  });
  await test("query in the url or in params, any order: same copy", () => {
    const a = S.copyRoute({ url: "/sessions/student/a?startDate=1&endDate=2" });
    const b = S.copyRoute({ url: "/sessions/student/a", params: { endDate: 2, startDate: 1, x: undefined } });
    assert.equal(a.path, b.path);
    assert.notEqual(a.path, S.copyRoute({ url: "/sessions/student/a?startDate=9&endDate=2" }).path);
  });
  await test("the screen and the prefetch ask for the cancelled lessons the same way", () => {
    for (const f of ["app/(tabs)/schedule.tsx", "lib/offline/use-prefetch-schedule.ts"])
      assert.ok(read(f).includes('params: { startDate, endDate, status: "cancelled" }'), f);
  });
  await test("another account never reads the copy", async () => {
    const c = S.createSavedCopies(memory(), () => 5);
    await c.save("p1", fees, [{ amount: 1 }]);
    assert.deepEqual(await c.read("p1", fees), { at: 5, data: [{ amount: 1 }] });
    assert.equal(await c.read("p2", fees), null);
    assert.equal(await c.read(undefined, fees), null);
    assert.equal(await c.save(undefined, fees, []), null);
  });
  await test("logout deletes everything, also a save still being written; other keys stay", async () => {
    const st = memory(5);
    st.m.set("auth-user", "x");
    const c = S.createSavedCopies(st);
    await c.save("p1", fees, [1]);
    c.save("p1", { url: "/grades/student/a" }, [2]);
    c.save("p1", { url: "/grades/student/b" }, [3]);
    await c.clear();
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual([...st.m.keys()], ["auth-user"]);
    await c.save("p2", fees, [4]);
    assert.equal((await c.read("p2", fees)).data[0], 4);
  });
  await test("refused answers drop the copy; old and too large copies are not kept", async () => {
    const st = memory();
    let t = 0;
    const c = S.createSavedCopies(st, () => t);
    await c.save("p1", fees, [1]);
    await c.remove("p1", fees);
    assert.equal(await c.read("p1", fees), null);
    await c.save("p1", fees, [1]);
    await c.save("p1", fees, "x".repeat(500_000));
    assert.equal(st.m.size, 0);
    await c.save("p1", fees, [1]);
    t = 31 * 24 * 3600 * 1000;
    await S.createSavedCopies(st, () => t).save("p1", { url: "/grades/student/a" }, []);
    assert.equal(st.m.size, 1);
  });
  await test("broken storage never breaks a request", async () => {
    const bad = async () => { throw new Error("full"); };
    const c = S.createSavedCopies({ getItem: bad, setItem: bad, removeItem: bad, getAllKeys: bad });
    await c.save("p1", fees, []);
    assert.equal(await c.read("p1", fees), null);
    await c.clear();
  });
  await test("text: HH:mm dd/MM, and a clear line when there is no copy", () => {
    assert.equal(T.savedCopyText("fees", +new Date(2026, 11, 6, 7, 5)), "Đang xem bản lưu. Cập nhật lúc 07:05 06/12");
    assert.match(T.savedCopyText("schedule", "missing"), /chưa có bản lưu/);
    assert.equal(T.savedCopyText("grades", null), null);
  });
  await test("wired: logout clears, api saves after the stale-session check", () => {
    assert.ok(read("lib/stores/session-reset.ts").includes("clearSavedCopies()"));
    const api = read("lib/api.ts");
    const ok = api.slice(api.indexOf("api.interceptors.response.use("));
    assert.ok(ok.indexOf("isStaleRequest(response.config)") < ok.indexOf("savedCopies.save("));
  });
})();
