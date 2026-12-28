// lib/admin/overview.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/admin/overview.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const gets = [];
const stubs = { "@/lib/api": { __esModule: true, default: { get: async (u, o) => { gets.push([u, o]); return { data: {
  overview: { students: { total: 248, newThisMonth: 5, trend: "+12% so với tháng trước" }, teachers: { total: 18, active: 15 }, classes: { total: 20, active: 12 }, revenue: {} },
} }; } } } };
const mod = { exports: {} };
new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
const O = mod.exports;
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
(async () => {
  await test("one call to /admin/stats/overview, fields mapped", async () => {
    const o = await O.fetchAdminOverview();
    assert.deepEqual(gets, [["/admin/stats/overview", { params: undefined }]]);
    assert.deepEqual(o, { studentsTotal: 248, studentsTrend: "+12% so với tháng trước", teachersTotal: 18, teachersActive: 15, classesTotal: 20, classesActive: 12, revenueThisMonth: undefined });
    assert.equal(O.parseAdminOverview({ overview: { revenue: { thisMonth: 13500000 } } }).revenueThisMonth, 13500000);
  });
  await test("missing or bad fields stay undefined → —", () => {
    const o = O.parseAdminOverview({ overview: { students: { total: "248", trend: "" }, teachers: { total: -1 } } });
    assert.deepEqual(o, { studentsTotal: undefined, studentsTrend: undefined, teachersTotal: undefined, teachersActive: undefined, classesTotal: undefined, classesActive: undefined, revenueThisMonth: undefined });
    assert.equal(O.countText(undefined), "—");
    assert.equal(O.countText(0), "0");
    assert.deepEqual(O.parseAdminOverview(null).studentsTotal, undefined);
  });
  console.log(`${passed} passed`);
})();
