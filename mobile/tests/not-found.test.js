// app/+not-found.tsx with the real expo-router path matching — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ROOT = path.join(__dirname, "..");
const ts = require("typescript");
const transpile = (file) =>
  ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

// ---------- expo-router's own files; everything native is replaced by an empty stand-in
globalThis.__DEV__ = false;
process.env.EXPO_OS = "ios";
const empty = new Proxy(function () {}, {
  get: (_, key) =>
    key === "Platform" ? { OS: "ios", select: (x) => x.ios } : key === "__esModule" ? false : key === Symbol.toPrimitive ? () => "" : empty,
  apply: () => empty,
  construct: () => empty,
});
const REAL = /^(\.|\/|[A-Z]:|node:|escape-string|query-string|fast-deep|nanoid|use-latest)/;
const loadBefore = Module._load;
const jsBefore = Module._extensions[".js"];
Module._load = (name, ...rest) => (REAL.test(name) || Module.builtinModules.includes(name) ? loadBefore(name, ...rest) : empty);
Module._extensions[".js"] = (mod, file) =>
  /expo-router[\\/]build[\\/]/.test(file) ? mod._compile(transpile(file), file) : jsBefore(mod, file);
const build = path.join(ROOT, "node_modules", "expo-router", "build");
const { getRoutes } = require(path.join(build, "getRoutes"));
const { getReactNavigationConfig } = require(path.join(build, "getReactNavigationConfig"));
const { getStateFromPath } = require(path.join(build, "fork", "getStateFromPath"));
Module._load = loadBefore;
Module._extensions[".js"] = jsBefore;

const files = fs.readdirSync(path.join(ROOT, "app"), { recursive: true }).map((f) => `./${f.replace(/\\/g, "/")}`).filter((f) => f.endsWith(".tsx"));
const context = Object.assign(() => ({ default() {} }), { keys: () => files, resolve: (x) => x, id: "0" });
const config = getReactNavigationConfig(getRoutes(context, { skipGenerated: true, ignoreEntryPoints: true, platform: "ios" }), true);
/** Screen a path opens, as "group/screen". */
const opens = (href) => {
  const names = [];
  let state = getStateFromPath(href, config);
  while (state) {
    const route = state.routes[state.routes.length - 1];
    names.push(route.name);
    state = route.state;
  }
  return names.join("/");
};

const push = { exports: {} };
new Function("require", "module", "exports", transpile(path.join(ROOT, "lib/push/push.ts")))(() => empty, push, push.exports);
const { routeForPush } = push.exports;

test("a notification for a screen this version does not have opens +not-found", () => {
  for (const route of ["/leave-requests/65f0a1b2c3d4e5f601234567", "/(tabs)/new-screen", "/assignments/a/b/c", "/(tabs)/admin/new?id=1"]) {
    assert.equal(opens(routeForPush({ route })), "+not-found", route);
  }
});

test("every existing screen still opens itself, the start of the app too", () => {
  assert.equal(opens("/"), "index");
  const screens = files.map((f) => f.slice(2, -4)).filter((f) => !/(^|\/)(_layout|\+not-found)$/.test(f));
  assert.ok(screens.length > 30);
  for (const screen of screens) {
    const href = `/${screen.replace(/(^|\/)index$/, "").replace(/\[\w+\]/g, "65f0a1b2c3d4e5f601234567")}`;
    assert.equal(opens(href).replace(/\/index$/, ""), screen.replace(/\/index$/, ""), href);
  }
});

test("links of the notifications in use are not caught", () => {
  for (const [route, screen] of [
    ["/(tabs)/payments", "(tabs)/payments"],
    ["/(tabs)/schedule", "(tabs)/schedule"],
    ["/(tabs)/schedule?leaveRequestId=65f0a1b2c3d4e5f601234567", "(tabs)/schedule"],
    ["/payroll", "payroll"],
    ["/assignments/65f0a1b2c3d4e5f601234567", "assignments/[id]"],
    [undefined, "(tabs)/notifications"],
  ]) assert.equal(opens(routeForPush({ route })), screen, String(route));
});

// ---------- the screen itself
const show = ({ isLoading = false, isAuthenticated = true, canGoBack = true } = {}) => {
  const calls = [];
  const stubs = {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "react-native": { ActivityIndicator: "Spinner", ScrollView: "ScrollView", View: "View", Text: "Text", StyleSheet: { create: (x) => x } },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "expo-router": {
      router: {
        canGoBack: () => canGoBack,
        canDismiss: () => true,
        dismissAll: () => calls.push("dismissAll"),
        replace: (to) => calls.push(`replace ${to}`),
        back: () => calls.push("back"),
      },
    },
    "@/components/ui": { Button: "Button", DuoIcon: "DuoIcon" },
    "@/lib/stores/auth-store": { useAuthStore: (pick) => pick({ isLoading, isAuthenticated }) },
    "@/lib/theme/colors": { colors: {} },
  };
  const mod = { exports: {} };
  new Function("require", "module", "exports", transpile(path.join(ROOT, "app/+not-found.tsx")))((n) => stubs[n], mod, mod.exports);
  const found = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node?.type) return;
    found.push(node);
    walk(node.props.children);
  };
  walk(mod.exports.default());
  return {
    calls,
    types: found.map((n) => n.type),
    words: found.filter((n) => n.type === "Text").map((n) => n.props.children),
    buttons: found.filter((n) => n.type === "Button").map((n) => n.props),
  };
};

test("signed in: Home, and Back only when there is a screen to go back to", () => {
  const s = show();
  assert.deepEqual(s.words, ["Không mở được mục này", "Có thể ứng dụng cần cập nhật lên bản mới."]);
  assert.deepEqual(s.buttons.map((b) => b.title), ["Về trang chủ", "Quay lại"]);
  s.buttons[0].onPress();
  s.buttons[1].onPress();
  assert.deepEqual(s.calls, ["dismissAll", "replace /", "back"]);
  assert.deepEqual(show({ canGoBack: false }).buttons.map((b) => b.title), ["Về trang chủ"]);
});

test("signed out: only the way to the sign-in screen", () => {
  assert.deepEqual(show({ isAuthenticated: false }).buttons.map((b) => b.title), ["Đăng nhập"]);
});

test("while the saved sign-in is being read: a spinner, no message", () => {
  const s = show({ isLoading: true });
  assert.ok(s.types.includes("Spinner"));
  assert.deepEqual([s.words, s.buttons], [[], []]);
});

console.log(`\n${passed} passed`);
