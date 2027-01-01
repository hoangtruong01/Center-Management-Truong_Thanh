// What the user typed is not lost or sent to the wrong person: chat text is
// kept per person, and the incident form is emptied only after it was sent.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

// Smallest React that runs a hook or a component without drawing it
const cells = [];
let at = 0;
const react = {
  useState: (first) => {
    const i = at++;
    if (!(i in cells)) cells[i] = first;
    return [cells[i], (v) => { cells[i] = typeof v === "function" ? v(cells[i]) : v; }];
  },
  useRef: (first) => {
    const i = at++;
    if (!(i in cells)) cells[i] = { current: first };
    return cells[i];
  },
};
const jsx = (type, props) => ({ type, props });
const names = new Proxy({}, { get: (_, k) => (k === "Platform" ? { OS: "ios" } : String(k)) });
const load = (rel) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const mod = { exports: {} };
  const need = (id) => {
    if (id === "react") return react;
    if (id === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (id === "@/lib/chat/send") return load("lib/chat/send.ts");
    if (id === "@/lib/incidents/types") return { incidentTypeOptions: [{ value: "bug_error", label: "Lỗi hệ thống", icon: "bug" }], getIncidentTypeIcon: () => "bug" };
    if (id.endsWith("-styles") || id.endsWith("/colors")) return { styles: {}, colors: {} };
    if (id === "@/lib/stores") return { getIncidentTypeLabel: () => "Lỗi hệ thống" };
    return names;
  };
  new Function("require", "module", "exports", js)(need, mod, mod.exports);
  return mod.exports;
};
const draw = (fn) => { at = 0; return fn(); };
const later = () => { let done; const promise = new Promise((r) => { done = r; }); return { promise, done }; };
/** Every element of a drawn tree */
const all = (n) => (Array.isArray(n) ? n.flatMap(all) : n && n.props ? [n, ...all(n.props.children)] : []);
const words = (n) => (Array.isArray(n) ? n.map(words).join("") : n && n.props ? words(n.props.children) : typeof n === "string" ? n : "");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const { useDrafts } = load("lib/chat/use-drafts.ts");
const chat = (send) => () => draw(() => useDrafts(send));

test("chat: text typed for A is not in the box of B, and A finds it again", () => {
  const d = chat(async () => ({ ok: true }));
  d().type("A", "gửi riêng A");
  assert.equal(d().draftOf("B").text, "");
  assert.equal(d().draftOf(undefined).text, "");
  assert.equal(d().draftOf("A").text, "gửi riêng A");
});

test("chat: sent to A while B is open: only the box of A is emptied", async () => {
  const wait = later();
  const sent = [];
  const d = chat((to, text) => { sent.push([to, text]); return wait.promise; });
  d().type("A", "cho A");
  const sending = d().submit("A");
  assert.equal(d().draftOf("A").sending, true);
  assert.equal(d().draftOf("B").sending, false);
  d().type("B", "đang gõ cho B");
  wait.done({ ok: true });
  await sending;
  assert.deepEqual(sent, [["A", "cho A"]]);
  assert.equal(d().draftOf("B").text, "đang gõ cho B");
  assert.deepEqual(d().draftOf("A"), { text: "", sending: false, error: null });
});

test("chat: A fails while B is open: the reason and the text stay with A", async () => {
  const wait = later();
  const d = chat(() => wait.promise);
  d().type("A", "cho A");
  const sending = d().submit("A");
  wait.done({ ok: false, error: "Chưa gửi được" });
  await sending;
  assert.equal(d().draftOf("B").error, null);
  assert.deepEqual(d().draftOf("A"), { text: "cho A", sending: false, error: "Chưa gửi được" });
  d().type("A", "cho A!");
  assert.equal(d().draftOf("A").error, null, "typing again takes the reason away");
});

test("chat: two presses send once; blank text is not sent", async () => {
  const wait = later();
  let n = 0;
  const d = chat(() => { n++; return wait.promise; });
  d().type("A", "một lần");
  const now = d();
  const both = [now.submit("A"), now.submit("A")];
  wait.done({ ok: true });
  await Promise.all(both);
  assert.equal(n, 1);
  d().type("A", "   ");
  await d().submit("A");
  assert.equal(n, 1);
});

const { ReportIncidentModal } = load("components/incidents/ReportIncidentModal.tsx");
/** The form with the kind chosen and the description typed */
const filledForm = (onSubmit) => {
  let closed = 0;
  const form = () => draw(() => ReportIncidentModal({ visible: true, isLoading: false, onSubmit, onClose: () => closed++ }));
  const press = (text) => all(form()).find((e) => e.props.onPress && words(e).includes(text)).props.onPress;
  press("Lỗi hệ thống")();
  press("Tiếp tục")();
  all(form()).find((e) => e.type === "TextInput").props.onChangeText("App bị thoát khi mở bài");
  return { form, press, closed: () => closed, typed: () => all(form()).find((e) => e.type === "TextInput")?.props.value };
};

test("report: a failed send keeps the step, the kind and the words", async () => {
  const f = filledForm(async () => false);
  await f.press("Gửi báo cáo")();
  assert.equal(f.typed(), "App bị thoát khi mở bài");
  assert.match(words(f.form()), /Lỗi hệ thống/);
});

test("report: emptied after it was sent; two presses send once", async () => {
  const wait = later();
  const sent = [];
  const f = filledForm((...a) => { sent.push(a); return wait.promise; });
  const press = f.press("Gửi báo cáo");
  const both = [press(), press()];
  assert.equal(f.typed(), "App bị thoát khi mở bài", "still there while sending");
  wait.done(true);
  await Promise.all(both);
  assert.deepEqual(sent, [["bug_error", "App bị thoát khi mở bài"]]);
  assert.equal(f.typed(), undefined, "back to the first step");
});

test("report: closed while sending and then refused: the words are still there", async () => {
  const wait = later();
  const f = filledForm(() => wait.promise);
  const sending = f.press("Gửi báo cáo")();
  const close = () => all(f.form()).find((e) => e.props.accessibilityLabel === "Đóng").props.onPress();
  close();
  wait.done(false);
  await sending;
  assert.equal(f.closed(), 1);
  assert.equal(f.typed(), "App bị thoát khi mở bài");
  close();
  assert.equal(f.typed(), undefined, "closing by hand empties it as before");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    cells.length = 0;
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
