// lib/payments/payer.ts: a parent paying must send the child's studentId;
// a student paying for themselves never sends it.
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
  new Function("require", "module", "exports", js)((n) => (n in stubs ? stubs[n] : require(n)), mod, mod.exports);
  return mod.exports;
};

const P = load("lib/payments/payer.ts");

// Store: the real createPayment, with api.post recorded.
const posts = [];
const api = {
  post: async (url, body) => {
    posts.push({ url, body });
    return { data: { paymentId: "pay1" } };
  },
};
const compat = load("lib/api-compat.ts", { "@/lib/api": { __esModule: true, default: api } });
const E = load("lib/errors.ts");
const zustand = {
  create: (fn) => {
    let state;
    const set = (p) => { state = { ...state, ...(typeof p === "function" ? p(state) : p) }; };
    state = fn(set, () => state);
    const hook = () => state;
    hook.getState = () => state;
    return hook;
  },
};
const store = load("lib/stores/payments-store.ts", {
  zustand,
  "@/lib/api": { __esModule: true, default: api },
  "@/lib/errors": E,
  "@/lib/api-compat": compat,
  "@/lib/payments/payer": P,
}).usePaymentsStore;

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("student: no studentId", () => {
  assert.deepEqual(P.resolvePayer("student", null, [{ _id: "r1", studentId: "s1" }]), { ok: true });
  assert.deepEqual(P.resolvePayer("student", "s9", [{ _id: "r1", studentId: "s1" }]), { ok: true });
});

test("parent: studentId = the child being viewed (not taken from the fee)", () => {
  assert.deepEqual(P.resolvePayer("parent", "c1", [{ _id: "r1", studentId: "c1" }]), { ok: true, studentId: "c1" });
  // fee without owner info: still the viewed child
  assert.deepEqual(P.resolvePayer("parent", "c1", [{ _id: "r1" }]), { ok: true, studentId: "c1" });
  // populated owner object
  assert.deepEqual(P.resolvePayer("parent", "c1", [{ _id: "r1", studentId: { _id: "c1" } }]), { ok: true, studentId: "c1" });
});

test("parent: fees of several children, or of another child → stop", () => {
  const many = P.resolvePayer("parent", "c1", [{ _id: "r1", studentId: "c1" }, { _id: "r2", studentId: "c2" }]);
  assert.deepEqual(many, { ok: false, message: "Mỗi lần thanh toán cho một học sinh" });
  const other = P.resolvePayer("parent", "c1", [{ _id: "r2", studentId: "c2" }]);
  assert.deepEqual(other, { ok: false, message: "Mỗi lần thanh toán cho một học sinh" });
});

test("parent without a known child → stop, nothing sent", () => {
  assert.equal(P.resolvePayer("parent", null, [{ _id: "r1", studentId: "c1" }]).ok, false);
  assert.equal(P.resolvePayer("parent", "", []).message, P.MSG_NO_CHILD);
});

test("body: studentId key only when given", () => {
  assert.deepEqual(P.createPaymentBody({ requestIds: ["r1"], method: "PAYOS" }), {
    requestIds: ["r1"], method: "PAYOS", platform: "mobile",
  });
  assert.equal("studentId" in P.createPaymentBody({ requestIds: ["r1"], method: "CASH", studentId: undefined }), false);
  assert.deepEqual(P.createPaymentBody({ requestIds: ["r1"], method: "CASH", studentId: "c1" }), {
    requestIds: ["r1"], method: "CASH", platform: "mobile", studentId: "c1",
  });
});

test("store: POST /payments/create — parent body has studentId, student body has none", async () => {
  posts.length = 0;
  const s = store.getState();
  const parent = P.resolvePayer("parent", "c1", [{ _id: "r1", studentId: "c1" }]);
  await s.createPayment({ requestIds: ["r1"], method: "PAYOS", studentId: parent.studentId });
  const student = P.resolvePayer("student", null, [{ _id: "r2", studentId: "s1" }]);
  await s.createPayment({ requestIds: ["r2"], method: "PAYOS", studentId: student.studentId });
  assert.equal(posts.length, 2);
  assert.equal(posts[0].url, "/payments/create");
  assert.equal(posts[0].body.studentId, "c1");
  assert.equal("studentId" in posts[1].body, false);
});

test("amount on screen is sent; an older server gets it once more without, any other refusal is not resent", async () => {
  const base = { requestIds: ["r1"], method: "CASH" };
  assert.equal(P.createPaymentBody({ ...base, expectedAmount: 0 }).expectedAmount, 0);
  for (const bad of [undefined, 1000.5, NaN, "1000"]) assert.equal("expectedAmount" in P.createPaymentBody({ ...base, expectedAmount: bad }), false);
  const refuse = (status, data) => Object.assign(new Error("x"), { response: { status, data } });
  const send = async (answers) => {
    const bodies = [];
    const run = compat.postWithCompat("/payments/create", P.createPaymentBody({ ...base, expectedAmount: 900000 }), async (_, body) => {
      bodies.push(body);
      const a = answers[bodies.length - 1];
      if (a) throw a;
      return "ok";
    });
    return { bodies, result: await run.catch((e) => e) };
  };
  const unknown = refuse(400, { code: "VALIDATION_FAILED", message: ["property expectedAmount should not exist"] });
  const old = await send([unknown]);
  assert.equal(old.result, "ok");
  assert.deepEqual(old.bodies.map((b) => b.expectedAmount), [900000, undefined]);
  assert.equal(old.bodies[1].platform, "mobile");
  assert.equal((await send([unknown, unknown])).bodies.length, 2, "only once");
  const changed = refuse(409, { code: "CHARGE_AMOUNT_CHANGED", currentAmount: 550000 });
  const now = await send([changed]);
  assert.equal(now.bodies.length, 1);
  assert.equal(now.result, changed);
});

test("screen wiring: modal gets the viewed child and checks before sending", () => {
  const screen = fs.readFileSync(path.join(ROOT, "app/(tabs)/payments.tsx"), "utf8");
  assert.ok(screen.includes("handlePay(request, child.studentId)"), "child section passes its studentId");
  assert.ok(screen.includes("childStudentId={payingChildId}"));
  assert.ok(screen.includes("payerRole={user?.role}"));
  const modal = fs.readFileSync(path.join(ROOT, "components/PaymentModal.tsx"), "utf8");
  assert.ok(/resolvePayer\(payerRole, childStudentId/.test(modal));
  assert.ok(modal.includes("studentId: payer.studentId"));
});

(async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed++;
      console.log("ok  ", name);
    } catch (e) {
      console.log("FAIL", name, "\n   ", e.message);
      process.exitCode = 1;
    }
  }
  console.log(`${passed} passed`);
})();
