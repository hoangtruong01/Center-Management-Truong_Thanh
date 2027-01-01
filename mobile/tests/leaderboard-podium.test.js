// The leaderboard of every role is one component (UXM-06): same rows, and the
// number, cup and colours come from the server's rank (equal results share one:
// 1, 2, 2, 4), not from the place.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const fakes = { zustand: { create: () => () => ({}) }, "@/lib/api": {}, "@/lib/errors": {} };
  const need = (id) => fakes[id] ?? load(id.startsWith("@/") ? `${id.slice(2)}.ts` : path.posix.join(path.posix.dirname(rel), `${id}.ts`));
  new Function("require", "module", "exports", js)(need, mod, mod.exports);
  return mod.exports;
};
const { ownRows, adminRows } = load("lib/leaderboard/rows.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("student / teacher board: the badge shows the rank, never the place", () => {
  const src = read("components/leaderboard/OwnBoard.tsx");
  assert.ok(src.includes("const { rank } = row;"));
  assert.ok(src.includes("{rank === 1 ? ("), "cup for every first rank");
  assert.ok(src.includes("]}>{rank}</Text>"));
  assert.ok(!/place/i.test(src.slice(src.indexOf("function PodiumItem"))), "only the size follows the order");
});

test("admin board: no number written in the code", () => {
  const src = read("components/leaderboard/AdminBoard.tsx");
  assert.ok(src.includes("<Text style={styles.podiumRankText}>{item.rank}</Text>"));
  assert.ok(!/podiumRankText\}>\d</.test(src));
  assert.ok(src.includes("{item.rank === 1 && ("), "crown for every first rank");
});

const data = {
  score: [
    { rank: 1, studentName: "An", averageScore: 9.25, studentId: "a", totalGrades: 4, className: "Toán 9A" },
    { rank: 2, studentName: "Bình", averageScore: 8, studentId: "b", totalGrades: 2 },
  ],
  attendance: [{ rank: 1, studentName: "An", attendanceRate: 87.5, studentId: "a", presentCount: 7, totalSessions: 8, daysEnrolled: 30 }],
  summary: {},
};

test("rows of a teacher: totals shown", () => {
  const [an, binh] = ownRows(data, "score", "x");
  assert.deepEqual(an, { rank: 1, name: "An", initial: "A", key: "a", own: false, value: "9,3", short: "4 bài KT", detail: "4 bài kiểm tra" });
  assert.equal(binh.rank, 2);
  const [row] = ownRows(data, "attendance");
  assert.deepEqual([row.value, row.short, row.detail], ["87,5%", "7/8 buổi", "7/8 buổi"]);
});

test("rows of a student or parent: no totals, own row known", () => {
  const family = { score: [{ rank: 3, studentName: "Chi", averageScore: 7, isMe: true }], attendance: [{ rank: 1, studentName: "", attendanceRate: null }], summary: {} };
  const [chi] = ownRows(family, "score", "me");
  assert.deepEqual([chi.own, chi.value, "short" in chi, "detail" in chi], [true, "7,0", false, false]);
  const [noName] = ownRows(family, "attendance", "me");
  assert.deepEqual([noName.initial, noName.value], ["?", "—%"]);
});

test("rows of the admin", () => {
  const [an, binh] = adminRows(data, "score");
  assert.deepEqual(an, { rank: 1, name: "An", initial: "A", className: "Toán 9A", metric: "9,3", detail: "Top Điểm" });
  assert.equal(binh.className, "2 bài kiểm tra");
  const [row] = adminRows(data, "attendance");
  assert.deepEqual([row.className, row.metric, row.detail], ["7/8 buổi", "87,5%", "Theo học 30 ngày"]);
});

test("no data yet: no rows", () => {
  for (const board of ["score", "attendance"]) {
    assert.deepEqual(ownRows(null, board), []);
    assert.deepEqual(adminRows(null, board), []);
  }
});

test("old links still open the merged screens, and no file is over 400 lines", () => {
  const routes = {
    "app/leaderboard.tsx": '<Leaderboard view="own" />',
    "app/(tabs)/admin/leaderboard.tsx": '<Leaderboard view="admin" />',
    "app/(tabs)/evaluations.tsx": '<Evaluations view={role === "teacher" ? "teacher" : "student"} />',
    "app/(tabs)/admin/evaluations.tsx": '<Evaluations view="admin" />',
  };
  for (const [file, screen] of Object.entries(routes)) assert.ok(read(file).includes(screen), file);
  for (const dir of ["components/leaderboard", "components/evaluations"]) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) assert.ok(read(`${dir}/${f}`).split("\n").length <= 400, f);
  }
});

console.log(`${passed} passed`);
