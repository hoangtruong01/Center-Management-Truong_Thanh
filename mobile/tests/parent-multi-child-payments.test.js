// Parent payments with several children (GET /payment-requests/my-children
// returns every child): totals per child and per family, the family total says
// how many children it covers, and each payment goes for the section's child.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => stubs[n] || require(n), mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const S = load("lib/payments/children-summary.ts", {
  "./overdue": load("lib/payments/overdue.ts", { "@/lib/format/date": load("lib/format/date.ts") }),
});
const P = load("lib/payments/payer.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const children = [
  { studentId: "s1", studentName: "An", requests: [
    { _id: "r1", studentId: "s1", status: "pending", finalAmount: 1000000 },
    { _id: "r2", studentId: "s1", status: "paid", finalAmount: 500000 },
  ] },
  { studentId: "s2", studentName: "Bình", requests: [
    { _id: "r3", studentId: "s2", status: "pending", dueDate: "2026-01-05T00:00:00.000Z", finalAmount: 800000 },
  ] },
  { studentId: "s3", studentName: "Chi", requests: [] }, // linked, no fee yet
];

test("per-child pending summary", () => {
  assert.deepEqual(S.pendingSummary(children[0].requests), { count: 1, amount: 1000000, overdue: 0 });
  assert.deepEqual(S.pendingSummary(children[1].requests), { count: 1, amount: 800000, overdue: 1 });
  assert.deepEqual(S.pendingSummary([]), { count: 0, amount: 0, overdue: 0 });
  assert.deepEqual(S.pendingSummary(undefined), { count: 0, amount: 0, overdue: 0 });
});

test("family total adds children and counts who owes", () => {
  assert.deepEqual(S.familySummary(children), {
    count: 2, amount: 1800000, overdue: 1, childCount: 3, childrenWithPending: 2,
  });
  assert.equal(S.childrenSuffix(S.familySummary(children)), " · của 2 con");
  assert.equal(S.childrenSuffix(S.familySummary([children[0], children[2]])), "");
  assert.deepEqual(S.familySummary([]), { count: 0, amount: 0, overdue: 0, childCount: 0, childrenWithPending: 0 });
});

test("paying from a child's section sends that child's id", () => {
  assert.deepEqual(P.resolvePayer("parent", "s2", [children[1].requests[0]]), { ok: true, studentId: "s2" });
  // a fee of another child under the wrong section is refused
  assert.equal(P.resolvePayer("parent", "s1", [children[1].requests[0]]).ok, false);
  // populated studentId still compared by _id
  assert.deepEqual(P.resolvePayer("parent", "s1", [{ _id: "r1", studentId: { _id: "s1" } }]), { ok: true, studentId: "s1" });
});

test("screens: section passes child.studentId; summaries via helper", () => {
  const pay = read("app/(tabs)/payments.tsx");
  assert.ok(pay.includes("onPay={(request) => handlePay(request, child.studentId)}"));
  assert.ok(pay.includes("familySummary(childrenRequests)"));
  assert.ok(pay.includes("pendingSummary(childData.requests)"));
  const home = read("components/home/ParentHome.tsx");
  assert.ok(home.includes("familySummary(childrenRequests)"));
  // The card "Học phí" lists the open fees: no second red line for them
  assert.ok(home.includes("badge: familyFees.count") && !home.includes("<FeeBanner"));
});

console.log(`${passed} passed`);
