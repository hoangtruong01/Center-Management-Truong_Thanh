// "Báo cáo sự cố" has one copy of its code, used by the chat tab (a sheet) and
// by its own screen; chat knows my messages whatever shape the sender has.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || {}, mod, mod.exports);
  return mod.exports;
};

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("both places draw the same component and read the same hook", () => {
  for (const f of ["app/incidents-report.tsx", "components/incidents/IncidentsListModal.tsx"]) {
    assert.match(read(f), /useMyIncidents\(/, f);
    assert.match(read(f), /<MyIncidents data=\{data\}/, f);
  }
  assert.match(read("app/(tabs)/incidents.tsx"), /<IncidentsListModal/);
});

test("the eight kinds keep their order and icons; an unknown kind has an icon", () => {
  const T = load("lib/incidents/types.ts", {
    "@/lib/stores/incidents-store": { getIncidentTypeLabel: (t) => "L:" + t },
  });
  assert.deepEqual(
    T.incidentTypeOptions.map((o) => o.value),
    ["bug_error", "ui_issue", "performance_issue", "login_issue", "data_issue", "payment_issue", "feature_request", "other"],
  );
  assert.equal(T.incidentTypeOptions[0].label, "L:bug_error");
  assert.equal(T.getIncidentTypeIcon("payment_issue"), "card");
  assert.equal(T.getIncidentTypeIcon("x"), "alert-circle");
});

test("my message: sender as an id, an object or {$oid}", () => {
  const { idOf } = load("lib/chat/send.ts");
  for (const sender of ["a1", { _id: "a1" }, { $oid: "a1" }]) assert.equal(idOf(sender), idOf("a1"));
  assert.notEqual(idOf({ _id: "b2" }), idOf("a1"));
  for (const f of ["ConversationRow", "ChatDetailModal"]) {
    assert.match(read(`components/chat/${f}.tsx`), /idOf\([\w.]+senderId\) === idOf\(user\?\._id\)/, f);
  }
});

let passed = 0;
for (const [name, fn] of tests) {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
}
console.log(`${passed} passed`);
