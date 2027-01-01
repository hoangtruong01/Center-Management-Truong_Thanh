// lib/feedback/periods.ts: branch label on the admin evaluation period card.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const src = fs.readFileSync(path.join(ROOT, "lib/feedback/periods.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const mod = { exports: {} };
const palette = { exports: {} };
new Function("module", "exports", ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/theme/colors.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(palette, palette.exports);
new Function("require", "module", "exports", js)((id) => (id === "@/lib/theme/colors" ? palette.exports : require(id)), mod, mod.exports);
const P = mod.exports;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const BRANCHES = [{ _id: "b1", name: "Cơ sở Thủ Đức" }, { _id: "b2", name: "Cơ sở Gò Vấp" }];

test("populated branch shows its name", () => {
  assert.equal(P.periodBranchLabel({ _id: "b1", name: "Cơ sở Thủ Đức" }, BRANCHES), "Cơ sở Thủ Đức");
});

test("bare id string is looked up in the loaded branches (was: 'Tất cả cơ sở')", () => {
  assert.equal(P.periodBranchLabel("b2", BRANCHES), "Cơ sở Gò Vấp");
});

test("no branch (missing, empty, null) means every branch", () => {
  assert.equal(P.periodBranchLabel(undefined, BRANCHES), P.ALL_BRANCHES);
  assert.equal(P.periodBranchLabel("", BRANCHES), P.ALL_BRANCHES);
  assert.equal(P.periodBranchLabel(null, BRANCHES), P.ALL_BRANCHES);
});

test("unknown id (deleted branch, or list not loaded yet) is not shown as every branch", () => {
  assert.equal(P.periodBranchLabel("zz", BRANCHES), P.UNKNOWN_BRANCH);
  assert.equal(P.periodBranchLabel("b1", []), P.UNKNOWN_BRANCH);
  assert.equal(P.periodBranchLabel({ _id: "b1" }, BRANCHES), "Cơ sở Thủ Đức");
});

test("class card: no rating yet (server sends 0) → null, shown as 'Chưa có đánh giá'", () => {
  assert.equal(P.classRating({ totalEvaluated: 0, averageRating: 0 }), null);
  assert.equal(P.classRating({ averageRating: 4.2 }), null); // count missing
  assert.equal(P.classRating({ totalEvaluated: 3, averageRating: null }), null);
  assert.equal(P.classRating({ totalEvaluated: 3, averageRating: 4.3 }), 4.3);
  assert.equal(P.NO_CLASS_RATING, "Chưa có đánh giá");
});

test("period status follows the server enum draft | active | closed", () => {
  assert.equal(P.periodStatusConfig("draft").label, "Nháp");
  assert.equal(P.periodStatusConfig("active").label, "Đang mở");
  assert.equal(P.periodStatusConfig("closed").label, "Đã đóng");
  // was: a closed period showed as "Chưa bắt đầu"
  assert.notEqual(P.periodStatusConfig("closed").label, "Chưa bắt đầu");
});

test("period status: missing = active (server default); unknown is not guessed", () => {
  assert.equal(P.periodStatusConfig(undefined).label, "Đang mở");
  assert.equal(P.periodStatusConfig(null).label, "Đang mở");
  assert.equal(P.periodStatusConfig("inactive").label, "Không rõ trạng thái");
  assert.equal(P.periodStatusConfig("completed").label, "Không rõ trạng thái");
});

test("admin screen: no old enum left; period body never sends a status outside the enum", () => {
  const screen = ["PeriodsAdmin", "PeriodModal", "PeriodStats"]
    .map((f) => fs.readFileSync(path.join(ROOT, `components/evaluations/${f}.tsx`), "utf8"))
    .join("\n");
  assert.ok(!/"inactive"|"completed"/.test(screen), "old status values still in the admin screen");
  assert.ok(screen.includes("periodStatusConfig"));
  const sent = screen.match(/status:\s*"(\w+)"/g) || [];
  sent.forEach((s) => assert.ok(/"(draft|active|closed)"/.test(s), `status outside the enum: ${s}`));
});

const S = new Date("2026-12-01T00:00:00.000Z");
const E = new Date("2026-12-15T00:00:00.000Z");

test("edit: emptied description is sent as \"\" (was dropped, old text kept)", () => {
  const body = P.periodBody({ name: " Kỳ 1 ", description: "   ", startDate: S, endDate: E, branchId: "" }, true);
  assert.equal(body.description, "");
  assert.equal(body.name, "Kỳ 1");
  assert.equal("branchId" in body, false); // every branch, as before
});

test("create: empty description is left out; filled one is trimmed", () => {
  assert.equal("description" in P.periodBody({ name: "A", description: "", startDate: S, endDate: E }, false), false);
  assert.equal(P.periodBody({ name: "A", description: " Ghi chú ", startDate: S, endDate: E }, true).description, "Ghi chú");
});

test("period body keys are all in Create/UpdateEvaluationPeriodDto", () => {
  const DTO = new Set(["name", "description", "startDate", "endDate", "branchId", "classIds", "teacherIds", "status"]);
  const body = P.periodBody({ name: "A", description: "x", startDate: S, endDate: E, branchId: "b1" }, true);
  Object.keys(body).forEach((k) => assert.ok(DTO.has(k), k));
  assert.equal(body.startDate, "2026-12-01T00:00:00.000Z");
});

console.log(`${passed} passed`);
