// A tap on a fee notification: the right child and the right fee, or nothing.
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
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? (id.startsWith("@/") ? load(`${id.slice(2)}.ts`, stubs) : require(id)), mod, mod.exports);
  return mod.exports;
};
const L = load("lib/payments/fee-link.ts");
const O = load("lib/payments/overdue.ts");
const N = load("lib/notifications/type-config.ts");
const CHILD = "65f0a1b2c3d4e5f601234567";
const LINK = `/(tabs)/payments?child=${CHILD}&request=65f0a1b2c3d4e5f6012345aa`;

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("child of the link: only from the fee screen's link", () => {
  assert.equal(L.childOfLink(LINK), CHILD);
  assert.equal(L.childOfLink(`/(tabs)/payments?request=1&child=${CHILD}`), CHILD);
  for (const other of [null, "", "/(tabs)/payments", "/(tabs)/payments?xchild=1", `/(tabs)/schedule?child=${CHILD}`, "/(tabs)/payments?child=a%20b"]) {
    assert.equal(L.childOfLink(other), null, String(other));
  }
});

test("fee of the link: own list, or the named child's; anything else is null", () => {
  const kids = [{ studentId: "a", requests: [{ _id: "1" }] }, { studentId: "b", requests: [{ _id: "2" }] }];
  assert.deepEqual(L.linkedFee({ child: "b", request: "2" }, null, kids), { fee: { _id: "2" }, childId: "b" });
  assert.deepEqual(L.linkedFee({ request: "1" }, null, kids), { fee: { _id: "1" }, childId: "a" });
  assert.equal(L.linkedFee({ child: "a", request: "2" }, null, kids), null, "never another child's fee");
  assert.equal(L.linkedFee({ child: "a" }, null, kids), null, "a grouped notification chooses no fee");
  assert.equal(L.linkedFee({ child: "a", request: "9" }, null, kids), null);
  assert.deepEqual(L.linkedFee({ child: "me", request: "7" }, [{ _id: "7" }], []), { fee: { _id: "7" } });
  assert.equal(L.linkedFee({ request: "7" }, null, []), null);
});

test("no child in the notification: the one in the link is selected", async () => {
  const pushed = [];
  const kids = { children: [{ _id: "a" }, { _id: CHILD }], selectedChild: { _id: "a" } };
  const { openNotificationTarget } = load("lib/notifications/open-target.ts", {
    "expo-router": { router: { push: (r) => pushed.push(r) } },
    "@/lib/stores/auth-store": { useAuthStore: { getState: () => ({ user: { _id: "p", role: "parent" } }) } },
    "@/lib/stores/children-store": { useChildrenStore: { getState: () => ({ ...kids, fetchChildren: async () => {}, setSelectedChild: (c) => { kids.selectedChild = c; } }) } },
    "@/lib/push/push": { routeForPush: (d) => d.route },
  });
  await openNotificationTarget({ route: LINK });
  assert.equal(kids.selectedChild._id, CHILD);
  assert.deepEqual(pushed, [LINK]);
  await openNotificationTarget({ route: "/(tabs)/schedule?date=2027-01-26" });
  await openNotificationTarget({ route: "/(tabs)/schedule" });
  assert.match(pushed[1], /^\/\(tabs\)\/schedule\?date=2027-01-26&at=\d+$/, "the same day can be opened again");
  assert.equal(pushed[2], "/(tabs)/schedule");
});

test("overdue: the server's word first, the date when it does not say", () => {
  const now = new Date("2027-01-10T03:00:00Z");
  const fee = { status: "pending", dueDate: "2027-01-05" };
  assert.equal(O.isOverdueFee(fee, now), true);
  assert.equal(O.isOverdueFee({ ...fee, isOverdue: false }, now), false);
  assert.equal(O.isOverdueFee({ status: "pending", dueDate: "2027-02-05", isOverdue: true }, now), true);
  assert.equal(O.isOverdueFee({ ...fee, status: "paid", isOverdue: true }, now), false);
});

test("looks: reminder has its own; a warning about a fee is red", () => {
  assert.deepEqual(N.notificationTypeConfig("reminder"), { icon: "alarm", tone: "violet", label: "Nhắc nhở" });
  assert.equal(N.notificationTypeConfig("warning", LINK).tone, "red");
  assert.equal(N.notificationTypeConfig("warning", "/(tabs)/schedule").tone, "amber");
  assert.equal(N.notificationTypeConfig("warning").tone, "amber");
});

(async () => {
  let passed = 0;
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
