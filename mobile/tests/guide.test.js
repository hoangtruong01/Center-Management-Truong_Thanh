// HDSD-01.MOB: the in-app user guide — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ts = require("typescript");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

Module._extensions[".ts"] = (m, file) =>
  m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
const { guideOf, parts, plain, searchGuides, topicsOf } = require("../lib/guide/index.ts");

const ROLES = ["admin", "teacher", "student", "parent"];
const all = (role) => topicsOf(role).flatMap((t) => t.guides);
const lines = (g) => [g.when, ...g.steps, ...(g.notes ?? [])];

// Words of every screen, without the guide itself
const walk = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return /(^|\/)guide$/.test(rel) ? [] : walk(rel);
    return /\.tsx?$/.test(e.name) ? [rel] : [];
  });
const sources = ["app", "components", "lib"].flatMap(walk).map((f) => read(f).replace(/\s+/g, " ")).join("\n");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A whole label: between quotes, or the whole text of an element. */
const onScreen = (label) => new RegExp(`["'\`>}] ?${escape(label)}(?: \\*)? ?["'\`<{($]`).test(sources);

test("every role has guides; an unknown role has none", () => {
  for (const role of ROLES) assert.ok(all(role).length >= 10, role);
  assert.ok(all("admin").length > Math.max(all("teacher").length, all("student").length, all("parent").length));
  assert.deepStrictEqual(topicsOf(undefined), []);
  assert.deepStrictEqual(topicsOf("owner"), []);
});

test("ids are unique within a role, every guide is complete", () => {
  for (const role of ROLES) {
    const ids = all(role).map((g) => g.id);
    assert.strictEqual(new Set(ids).size, ids.length, role);
    for (const g of all(role)) {
      assert.match(g.id, /^[a-z0-9-]+$/);
      assert.ok(g.title && g.when && g.steps.length, `${role}/${g.id}`);
      for (const line of lines(g)) assert.strictEqual(line.split("**").length % 2, 1, `${g.id}: ${line}`);
    }
  }
});

test("a guide is either for the app or for the web, never both", () => {
  for (const role of ROLES)
    for (const g of all(role)) {
      if (g.web) assert.ok(!g.open && !g.where, `${role}/${g.id}`);
      else assert.ok(g.where, `${role}/${g.id}`);
    }
});

test("a role only opens its own guides", () => {
  assert.ok(guideOf("admin", "tien-mat"));
  for (const role of ["teacher", "student", "parent", undefined]) assert.strictEqual(guideOf(role, "tien-mat"), undefined, String(role));
  for (const role of ["teacher", "student", "parent"])
    for (const g of all(role)) assert.ok(!g.open || !g.open.to.includes("/admin"), `${role}/${g.id}`);
});

test("every button opens a screen that exists", () => {
  const exists = (to) => [`app${to}.tsx`, `app${to}/index.tsx`].some((f) => fs.existsSync(path.join(ROOT, f)));
  for (const role of ROLES) for (const g of all(role)) if (g.open) assert.ok(exists(g.open.to), `${role}/${g.id}: ${g.open.to}`);
});

test("names in bold are really on the app's screens", () => {
  const missing = [];
  for (const role of ROLES)
    for (const g of all(role)) {
      if (g.web) continue;
      for (const p of lines(g).flatMap(parts)) {
        if (p.strong && !onScreen(p.text)) missing.push(`${role}/${g.id}: ${p.text}`);
      }
    }
  assert.deepStrictEqual(missing, []);
});

test("where: each part is a tab or a tile of that role's home", () => {
  const home = { admin: "Admin", teacher: "Teacher", student: "Student", parent: "Parent" };
  const tabs = read("app/(tabs)/_layout.tsx");
  for (const role of ROLES)
    for (const g of all(role)) {
      if (g.web || (role === "student" && g.id === "xin-nghi")) continue;
      const [tab, tile] = g.where.split(" › ");
      assert.ok(tabs.includes(`"${tab}"`), `${role}/${g.id}: ${tab}`);
      if (tile) assert.ok(read(`components/home/${home[role]}Home.tsx`).includes(`label: "${tile}"`), `${role}/${g.id}: ${tile}`);
    }
});

test("search: accents, capitals and đ do not matter; the closest come first", () => {
  assert.strictEqual(plain("Đóng HỌC phí"), "dong hoc phi");
  const first = (role, q) => searchGuides(topicsOf(role), q)[0]?.id;
  assert.strictEqual(first("parent", "hoc phi"), "dong-hoc-phi");
  assert.strictEqual(first("parent", "ĐÓNG học PHÍ"), "dong-hoc-phi");
  assert.strictEqual(first("teacher", "diem danh"), "diem-danh");
  assert.strictEqual(first("admin", "tien mat"), "tien-mat");
  assert.ok(searchGuides(topicsOf("admin"), "quen mat khau").some((g) => g.id === "cap-lai-mat-khau"));
  assert.deepStrictEqual(searchGuides(topicsOf("admin"), "   "), []);
  assert.deepStrictEqual(searchGuides(topicsOf("student"), "zzz"), []);
  assert.ok(!searchGuides(topicsOf("parent"), "tien mat").some((g) => g.id === "tien-mat"));
});

test("bold parts of a line", () => {
  assert.deepStrictEqual(parts("Bấm **Lưu**."), [
    { text: "Bấm ", strong: false },
    { text: "Lưu", strong: true },
    { text: ".", strong: false },
  ]);
});

test("nothing is asked from the server", () => {
  const files = ["app/guide/index.tsx", "app/guide/[id].tsx", ...fs.readdirSync(path.join(ROOT, "components/guide")).map((f) => `components/guide/${f}`), "lib/guide/index.ts", "lib/guide/center.ts"];
  for (const f of files) assert.ok(!/@\/lib\/api|fetch\(|axios/.test(read(f)), f);
});

test("Tài khoản: the three help items all do something", () => {
  const src = read("app/(tabs)/profile.tsx");
  assert.ok(!src.includes("onPress: () => {}"));
  assert.ok(!src.includes('"Trợ giúp"'));
  assert.match(src, /label: "Hướng dẫn sử dụng",[\s\S]{0,80}router\.push\("\/guide"\)/);
  assert.match(src, /label: "Liên hệ hỗ trợ",[\s\S]{0,80}callCenter/);
  assert.match(src, /label: "Về ứng dụng",[\s\S]{0,80}showAbout/);
});

test("sign-in screen: Liên hệ admin calls the center, no dead link beside it", () => {
  const src = read("app/(auth)/login.tsx");
  assert.match(src, /onPress=\{callCenter\}[\s\S]{0,200}Liên hệ admin/);
  assert.ok(!src.includes("Trợ giúp"));
  assert.ok(!/<TouchableOpacity style=\{styles\.helpLink\}>/.test(src));
});

console.log(`\n${passed} passed`);
