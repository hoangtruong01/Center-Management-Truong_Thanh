// #D: unused functions whose request body the server would refuse were removed;
// admin payroll (GET /admin/finance/payroll, not on the server: 404) stays behind its flag.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("removed: updateSession, updateAttendance, updateClass, payTeacher, handleDeleteSelectedOccurrence", () => {
  const gone = {
    "lib/stores/sessions-store.ts": /\bupdateSession\b/,
    "lib/stores/attendance-store.ts": /\bupdateAttendance\b/,
    "lib/stores/classes-store.ts": /\bupdateClass\b|UpdateClassData/,
    "lib/stores/finance-store.ts": /\bpayTeacher\b|payroll\/payout/,
    "app/(tabs)/schedule.tsx": /handleDeleteSelectedOccurrence|deleteOccurrenceReason|isDeletingOccurrence/,
    "app/(tabs)/classes.tsx": /\bupdateClass\b/,
    "lib/classes/use-class-detail.ts": /\bupdateClass\b/,
  };
  for (const [rel, re] of Object.entries(gone)) assert.ok(!re.test(read(rel)), `${rel} still has ${re}`);
});

test("kept: createClassTransferRequest (body = CreateClassTransferRequestDto)", () => {
  const src = read("lib/stores/classes-store.ts");
  assert.ok(src.includes('api.post("/admin/class-transfer-requests", data)'));
  assert.match(src, /createClassTransferRequest: \(data: \{\s*studentId: string;\s*fromClassId: string;\s*toClassId: string;\s*reason\?: string;\s*\}\)/);
});

test("admin payroll: store never calls the missing route while the flag is off", () => {
  const flags = read("lib/finance/flags.ts");
  assert.match(flags, /ADMIN_PAYROLL_ENABLED = false/);
  const store = read("lib/stores/finance-store.ts");
  const i = store.indexOf("fetchPayroll: async");
  const body = store.slice(i, i + 600);
  assert.ok(body.indexOf("if (!ADMIN_PAYROLL_ENABLED)") > -1, "fetchPayroll not guarded");
  assert.ok(body.indexOf("if (!ADMIN_PAYROLL_ENABLED)") < body.indexOf('api.get("/admin/finance/payroll"'));
  assert.match(read("app/(tabs)/admin/payroll.tsx"), /if \(!ADMIN_PAYROLL_ENABLED\) return <Redirect/);
});

test("users-store status matches UserStatus (active | pending | locked)", () => {
  const src = read("lib/stores/users-store.ts");
  assert.match(src, /status\?: "active" \| "pending" \| "locked";/);
});

test("tuition-store removed (no screen used it; payments go through payment-requests)", () => {
  assert.ok(!fs.existsSync(path.join(ROOT, "lib/stores/tuition-store.ts")));
  assert.ok(!/tuition-store/.test(read("lib/stores/index.ts")));
  assert.ok(!/useTuitionStore/.test(read("lib/stores/session-reset.ts")));
});

test("payment-requests-store: no unused class requests (GET /payment-requests/class)", () => {
  const src = read("lib/stores/payment-requests-store.ts");
  assert.ok(!/fetchClassRequests|classRequests|ClassPaymentRequest/.test(src));
});

console.log(`${passed} passed`);
