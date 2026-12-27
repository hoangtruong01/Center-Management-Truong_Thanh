// UXM-06 part 1: back returns to the previous screen; dead contact screen and duplicate my-payouts call removed.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, req) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(req, mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const test = async (name, fn) => {
  try { await fn(); console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("goBack: history first, then the fallback", () => {
    let can = true;
    const calls = [];
    const router = { canGoBack: () => can, back: () => calls.push("back"), replace: (r) => calls.push(r) };
    const { goBack } = load("lib/navigation/go-back.ts", () => ({ router }));
    goBack();
    can = false;
    goBack();
    goBack("/(tabs)/admin");
    assert.deepEqual(calls, ["back", "/(tabs)", "/(tabs)/admin"]);
  });

  await test("no screen keeps its own back helper; tabs keep history", () => {
    const files = [];
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) =>
      e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx$/.test(e.name) && files.push(`${d}/${e.name}`));
    walk("app"); walk("components");
    for (const f of files) assert.ok(!/safeGoBack/.test(read(f)), f);
    assert.match(read("app/(tabs)/_layout.tsx"), /backBehavior="history"/);
  });

  await test("contact screen is gone", () => {
    assert.ok(!fs.existsSync(path.join(ROOT, "app/(tabs)/contact.tsx")));
    assert.ok(!/name="contact"|shouldShowContact/.test(read("app/(tabs)/_layout.tsx")));
  });

  const store = (api) => {
    let state;
    const create = (f) => {
      const set = (p) => Object.assign(state, typeof p === "function" ? p(state) : p);
      state = {};
      Object.assign(state, f(set, () => state));
      return state;
    };
    return load("lib/stores/finance-store.ts", (n) =>
      n === "zustand" ? { create } :
      n === "../api" ? { __esModule: true, default: api, api } :
      n === "@/lib/errors" ? { friendlyError: (_e, m) => m } : new Proxy({}, { get: () => () => ({}) }),
    ).useFinanceStore;
  };
  await test("my-payouts has one caller, used after a confirmation", async () => {
    assert.equal(read("lib/stores/finance-store.ts").split('api.get("/admin/finance/payroll/my-payouts")').length - 1, 1);
    const s = store({ post: async () => {}, get: async () => ({ data: [{ _id: "p1" }] }) });
    await s.confirmPayout("p1");
    assert.equal(s.myPayouts.length, 1);
    assert.equal(s.isLoading, false);
  });
  await test("confirmed but reload failed: not reported as a failed confirmation", async () => {
    const s = store({ post: async () => {}, get: async () => { throw new Error("x"); } });
    await s.confirmPayout("p1");
    assert.equal(s.error, "Lỗi tải lịch sử nhận lương");
  });
  await test("confirmation refused: the error reaches the screen", async () => {
    const s = store({ post: async () => { throw new Error("x"); }, get: async () => ({ data: [] }) });
    await assert.rejects(s.confirmPayout("p1"));
  });
})();
