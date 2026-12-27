// Subjects are saved under their Vietnamese name (BE common/enums/subject.enum.ts),
// as on the web. The codes older app versions saved ("math") are still read.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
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

// BE Subject enum
const SERVER = [
  "Toán", "Ngữ văn", "Tiếng Anh", "Vật lý", "Hóa học", "Sinh học", "Lịch sử", "Địa lý", "Giáo dục công dân",
  "Tiếng Pháp", "Tiếng Trung", "Tiếng Nhật", "Tiếng Hàn", "Âm nhạc", "Mỹ thuật", "Thể dục", "Tin học",
  "Lập trình", "Khoa học tự nhiên", "Khoa học xã hội", "Khác",
];
const OLD = {
  math: "Toán", literature: "Ngữ văn", english: "Tiếng Anh", physics: "Vật lý", chemistry: "Hóa học",
  biology: "Sinh học", history: "Lịch sử", geography: "Địa lý", informatics: "Tin học", other: "Khác",
};
const GRAY = ["#6B7280", "#4B5563"];

const S = load("lib/constants/subjects.ts");
const calls = [];
let answer;
const api = {
  get: async (url) => (calls.push({ url }), { data: answer }),
  post: async (url, body) => (calls.push({ url, body }), { data: { _id: "new", status: "active", ...body } }),
};
const common = { "@/lib/api": { default: api, __esModule: true }, "../api": { default: api, __esModule: true }, "@/lib/constants/subjects": S };
const errors = load("lib/errors.ts");
const classes = load("lib/stores/classes-store.ts", { ...common, "./auth-store": { translateErrorMessage: (_e, t) => t } });
const finance = load("lib/stores/finance-store.ts", {
  ...common,
  "@/lib/errors": errors,
  "@/lib/finance/expense": { expenseBody: (x) => x },
  "@/lib/finance/flags": { ADMIN_PAYROLL_ENABLED: false },
});

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("the picker keeps its 10 subjects, each one a name of the server", () => {
  assert.deepEqual([...S.SUBJECTS].sort(), Object.values(OLD).sort());
  for (const s of S.SUBJECTS) assert.ok(SERVER.includes(s), s);
});

test("an old code and its name read the same; other names pass through", () => {
  for (const [code, name] of Object.entries(OLD)) {
    assert.equal(S.getSubjectLabel(code), name);
    assert.equal(S.getSubjectLabel(name), name);
    assert.deepEqual(S.getSubjectColors(code), S.getSubjectColors(name));
  }
  for (const s of SERVER) assert.equal(S.getSubjectLabel(s), s);
  assert.equal(S.getSubjectLabel("Chưa xác định"), "Chưa xác định");
});

test("a class made on the web (\"Toán\") has its colour, not gray", () => {
  assert.deepEqual(S.getSubjectColors("Toán"), ["#3B82F6", "#2563EB"]);
  for (const s of ["Ngữ văn", "Tiếng Anh", "Vật lý", "Hóa học", "Sinh học", "Lịch sử", "Địa lý"])
    assert.notDeepEqual(S.getSubjectColors(s), GRAY, s);
  assert.deepEqual(S.getSubjectColors("Âm nhạc"), GRAY);
});

test("classes: old codes become names once loaded (lists, search, charts, new sessions)", async () => {
  answer = [
    { _id: "a", name: "A", status: "active", subject: "math", studentIds: [] },
    { _id: "b", name: "B", status: "active", subject: "Toán", studentIds: [] },
    { _id: "c", name: "C", status: "active", studentIds: [] },
  ];
  await classes.useClassesStore.getState().fetchClasses();
  assert.deepEqual(classes.useClassesStore.getState().classes.map((c) => c.subject), ["Toán", "Toán", undefined]);
  answer = { _id: "a", name: "A", status: "active", subject: "physics", studentIds: [] };
  await classes.useClassesStore.getState().fetchClassById("a");
  assert.equal(classes.useClassesStore.getState().currentClass.subject, "Vật lý");
});

test("income by subject: \"math\" and \"Toán\" are one row, largest first", async () => {
  answer = {
    branchId: "b1",
    revenueBySubject: [
      { subject: "Tiếng Anh", amount: 500 },
      { subject: "Toán", amount: 400 },
      { subject: "math", amount: 300 },
      { subject: "Không xác định", amount: 10 },
    ],
  };
  await finance.useFinanceStore.getState().fetchDashboard("b1", 2026);
  const { dashboard } = finance.useFinanceStore.getState();
  assert.equal(dashboard.branchId, "b1");
  assert.deepEqual(dashboard.revenueBySubject, [
    { subject: "Toán", amount: 700 },
    { subject: "Tiếng Anh", amount: 500 },
    { subject: "Không xác định", amount: 10 },
  ]);
});

test("the forms send names: no code left outside the reading table", () => {
  const code = new RegExp(`["'](${Object.keys(OLD).filter((c) => c !== "history" && c !== "other").join("|")})["']`);
  const walk = (dir) =>
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : [],
    );
  const left = [...walk("app"), ...walk("components"), ...walk("lib")].filter((f) => code.test(read(f)));
  assert.deepEqual(left, ["lib/constants/subjects.ts"]);
  const screen = read("app/(tabs)/classes.tsx");
  assert.match(screen, /\{SUBJECTS\.map\(\(item\) => \([\s\S]{0,700}subject: item,/);
  assert.match(screen, /subject: createForm\.subject,/);
});

test("subjects that come with a session are read too", () => {
  const src = read("app/(tabs)/schedule.tsx");
  const own = src.match(/subject: getSubjectLabel\(/g) || [];
  assert.equal(own.length, 3); // teacher, admin and student rows made from a session
  assert.match(read("lib/schedule/substitute.ts"), /subject: getSubjectLabel\(/);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
