// Group A response fixes: ChildInfo matches GET /users/parent/:id/children
// (no fullName), chat senderId may be a raw id or null, and the parent home
// decides "not linked" from the children load result, not user.childEmail.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  const stub = (name) => (name === "axios" ? { isAxiosError: () => false } : {});
  new Function("require", "module", "exports", js)(stub, mod, mod.exports);
  return mod.exports;
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const L = load("lib/children/link-status.ts");
const S = load("lib/chat/send.ts");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("parent home text follows the children load, not childEmail", () => {
  const base = { isLoading: false, loadFailed: false, loadedParentId: "p1", userId: "p1" };
  assert.equal(L.childLinkText(base), L.CHILD_NOT_LINKED_TEXT);
  assert.equal(L.childLinkText({ ...base, isLoading: true }), L.CHILD_LOADING_TEXT);
  assert.equal(L.childLinkText({ ...base, loadFailed: true }), L.CHILD_LOAD_FAILED_TEXT);
  // before the first fetch for this account finishes
  assert.equal(L.childLinkText({ ...base, loadedParentId: null }), L.CHILD_LOADING_TEXT);
  assert.equal(L.childLinkText({ ...base, loadedParentId: "other" }), L.CHILD_LOADING_TEXT);
});

test("home screen no longer keys the empty text on user.childEmail", () => {
  const src = read("components/home/ParentHome.tsx");
  assert.ok(!/user\?\.childEmail\s*\?\s*"Đang tải/.test(src));
  assert.ok(src.includes("childLinkText({"));
});

test("idOf handles populated, raw id, $oid and null senders", () => {
  assert.equal(S.idOf({ _id: "u1", name: "A" }), "u1");
  assert.equal(S.idOf("u1"), "u1");
  assert.equal(S.idOf({ $oid: "u1" }), "u1");
  assert.equal(S.idOf(null), "");
  assert.equal(S.idOf(undefined), "");
});

test("no direct senderId._id reads left in chat code", () => {
  for (const f of ["lib/stores/chat-store.ts", "components/chat/ConversationRow.tsx", "components/chat/ChatDetailModal.tsx"]) {
    assert.ok(!/senderId\._id/.test(read(f)), f);
  }
});

test("ChildInfo and the children mapper have no fullName", () => {
  const src = read("lib/stores/children-store.ts");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/fullName/.test(code));
  for (const f of [
    "components/home/ParentHome.tsx", "app/(tabs)/notifications.tsx", "components/ChildSelector.tsx",
    "app/assignments/[id].tsx", "app/assignments/index.tsx",
  ]) {
    assert.ok(!/[cC]hild\??\.fullName/.test(read(f)), f);
  }
});

console.log(`${passed} passed`);
