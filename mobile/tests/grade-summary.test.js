// LRN-02: average and rank come from GET /grades/student/:id/summary, shown as
// sent; an older server without it (404) → the app works them out as before.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};

// ---- fake server ----
let routes = {};
const calls = [];
const api = {
  get: async (url) => {
    calls.push(url);
    const a = routes[url];
    if (a === undefined) throw { isAxiosError: true, response: { status: 404, data: { message: `Cannot GET ${url}` } } };
    if (a instanceof Error || a?.isAxiosError) throw a;
    return { data: a };
  },
};
const D = load("lib/format/date.ts");
const N = load("lib/format/numbers.ts", { "./date": D });
const G = load("lib/services/grading.service.ts", { "../api": { __esModule: true, default: api } });
const S = load("lib/grades/summary.ts", {
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/format/numbers": N,
  "@/lib/services/grading.service": G,
});

const grade = (classId, score, maxScore = 10) => ({ classId: { _id: classId, name: `Lớp ${classId}` }, score, maxScore });
// Same answer as the contract in tasks-be.md: current class / no grade yet / left class
const SUMMARY = {
  average10: 5.7,
  averagePercent: 57,
  byClass: [
    { classId: "b", average10: null, rank: null, classSize: 12 },
    { classId: "c", average10: 1, rank: null, classSize: null },
    { classId: "a", average10: 8.4, rank: 2, classSize: 4 },
  ],
};
const reset = (r) => { routes = r; calls.length = 0; };

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("the server's numbers are shown as sent, not worked out again", async () => {
  // Working it out from these grades would give 9,0 and 5,0
  reset({ "/grades/student/s1": [grade("a", 9), grade("c", 5)], "/grades/student/s1/summary": SUMMARY });
  const r = await S.loadStudentGrades("s1", { ranks: true });
  assert.equal(r.summary.average10, 5.7);
  assert.deepEqual(S.classAverages(r), [
    { classId: "a", name: "Lớp a", count: 1, average: 8.4, rank: 2, classSize: 4 },
    { classId: "c", name: "Lớp c", count: 1, average: 1, rank: null, classSize: null },
  ]);
  assert.deepEqual(calls.sort(), ["/grades/student/s1", "/grades/student/s1/summary"], "two requests, no /rank per class");
});

test("best rank: the lowest number, classes without a rank are ignored", () => {
  assert.equal(S.rankText(S.bestRank(S.parseSummary(SUMMARY))), "#2/4");
  const by = (...ranks) => ({ average10: 5, byClass: ranks.map((rank, i) => ({ classId: `${i}`, average10: 5, rank, classSize: 10 + i })) });
  assert.equal(S.rankText(S.bestRank(by(3, null, 1))), "#1/12");
  assert.equal(S.bestRank(by(null, null)), null);
  assert.equal(S.bestRank(null), null);
  assert.equal(S.rankText({ rank: 2, classSize: null }), "#2");
});

test("text: null is 'Chưa có điểm', 0 is a score, unknown is '—', never rounded again", () => {
  assert.equal(S.averageText(null), "Chưa có điểm");
  assert.equal(S.averageText(undefined), "—");
  assert.equal(S.averageText(0), "0,0");
  assert.equal(S.averageText(8), "8,0");
  assert.equal(S.averageText(5.7), "5,7");
  assert.equal(S.averageText(8.35), "8,35");
  assert.equal(S.averageOutOf10(8.4), "8,4/10");
  assert.equal(S.averageOutOf10(null), "Chưa có điểm");
  assert.equal(S.averageBarWidth(8.4), "84%");
  assert.equal(S.averageBarWidth(null), "0%");
});

test("student with no grade: average null, no row", async () => {
  reset({ "/grades/student/s1": [], "/grades/student/s1/summary": { average10: null, averagePercent: null, byClass: [SUMMARY.byClass[0]] } });
  const r = await S.loadStudentGrades("s1");
  assert.equal(r.summary.average10, null);
  assert.deepEqual(S.classAverages(r), []);
});

test("older server (404): same numbers as before, ranks class by class, no error", async () => {
  reset({
    "/grades/student/s1": [grade("a", 8), grade("a", 7), grade("c", 5)],
    "/grades/student/s1/class/a/rank": { rank: 2, totalStudents: 9, averageScore: 75, totalGrades: 2 },
    // class c: /rank refused → shown without a rank
  });
  const r = await S.loadStudentGrades("s1", { ranks: true });
  assert.deepEqual(r.summary, {
    average10: 6.7,
    byClass: [
      { classId: "a", average10: 7.5, rank: 2, classSize: 9 },
      { classId: "c", average10: 5, rank: null, classSize: null },
    ],
  });
  reset({ "/grades/student/s1": [grade("a", 8)] });
  assert.equal((await S.loadStudentGrades("s1")).summary.average10, 8);
  assert.ok(!calls.some((u) => u.endsWith("/rank")), "ranks only when asked for");
});

test("older server: no grade, or nothing to divide by → null, not 0", async () => {
  reset({ "/grades/student/s1": [] });
  assert.equal((await S.loadStudentGrades("s1")).summary.average10, null);
  assert.equal(S.legacySummary([grade("a", 0, 0)], {}).average10, null);
  assert.equal(S.legacySummary([grade("a", 0)], {}).average10, 0);
});

test("summary fails for another reason: grades kept, average unknown, nothing worked out", async () => {
  for (const failure of [{ isAxiosError: true, response: { status: 500 } }, { isAxiosError: true, message: "Network Error" }, "<html>"]) {
    reset({ "/grades/student/s1": [grade("a", 9)], "/grades/student/s1/summary": failure });
    const r = await S.loadStudentGrades("s1", { ranks: true });
    assert.equal(r.summary, null);
    assert.equal(S.classAverages(r)[0].average, undefined);
    assert.equal(S.averageOutOf10(S.classAverages(r)[0].average), "—");
    assert.equal(calls.length, 2, "no /rank call");
  }
});

test("grades cannot be loaded: the error reaches the screen", async () => {
  const down = { isAxiosError: true, response: { status: 500 } };
  reset({ "/grades/student/s1": down, "/grades/student/s1/summary": SUMMARY });
  await assert.rejects(S.loadStudentGrades("s1"), (e) => e === down);
});

test("home screen: no average worked out, no /rank call", () => {
  const src = fs.readFileSync(path.join(ROOT, "app/(tabs)/index.tsx"), "utf8");
  assert.ok(src.includes("useStudentGrades()"));
  for (const old of ["totalMax", "getStudentRankInClass", "getMyGrades"]) assert.ok(!src.includes(old), old);
});

test("the two grade screens read the same average", () => {
  for (const f of ["app/grades/index.tsx", "app/grades/[id].tsx"]) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.ok(src.includes("loadStudentGrades(targetStudentId)"), f);
    assert.ok(src.includes("averageText("), f);
    assert.ok(!src.includes("totalMax"), f);
  }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
