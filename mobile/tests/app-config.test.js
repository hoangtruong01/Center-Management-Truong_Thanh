// PLT-05.MOB / PLT-06.MOB: /app/config rules + Expo/EAS configuration.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel) => {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(require, mod, mod.exports);
  return mod.exports;
};
const A = load("lib/app-config/app-config.ts");
const appJson = JSON.parse(read("app.json")).expo;
const evalConfig = (env, config = appJson) => {
  const mod = { exports: {} };
  new Function("process", "module", read("app.config.js"))({ env }, mod);
  return mod.exports({ config });
};
// Shape of BE/src/app-config/app-config.controller.ts
const cfg = (over = {}) => ({
  minAppVersion: { ios: "0.0.0", android: "0.0.0" },
  latestAppVersion: null,
  storeUrl: { ios: null, android: null },
  maintenance: { enabled: false, message: null },
  ...over,
});

const pending = [];
const test = (name, fn) => pending.push([name, fn]);

test("isOlder compares numbers, not text; unreadable versions never block", () => {
  assert.equal(A.isOlder("1.9.0", "1.10.0"), true);
  assert.equal(A.isOlder("1.10.0", "1.9.9"), false);
  assert.equal(A.isOlder("1.0.0", "1.0.0"), false);
  assert.equal(A.isOlder(undefined, "9.9.9"), false);
  assert.equal(A.isOlder("1.0.0", "abc"), false);
});

test("below the minimum → update, per platform, https store link only", () => {
  const c = cfg({ minAppVersion: { ios: "0.0.0", android: "2.0.0" }, storeUrl: { ios: null, android: "https://play.google.com/x" } });
  assert.deepEqual(A.gateFor(c, "android", "1.0.0"), { kind: "update", storeUrl: "https://play.google.com/x" });
  assert.equal(A.gateFor(c, "ios", "1.0.0").kind, "open");
  assert.equal(A.gateFor(c, "web", "1.0.0").kind, "open");
  assert.equal(A.gateFor(cfg({ minAppVersion: { android: "2.0.0" }, storeUrl: { android: "javascript:1" } }), "android", "1.0.0").storeUrl, null);
});

test("maintenance → server's message, or a default one", () => {
  assert.deepEqual(A.gateFor(cfg({ maintenance: { enabled: true, message: "Bảo trì tới 22h" } }), "ios", "1.0.0"), { kind: "maintenance", message: "Bảo trì tới 22h", expectedEndAt: null });
  const end = "2027-01-13T16:00:00.000Z";
  assert.equal(A.gateFor(cfg({ maintenance: { enabled: true, message: null, expectedEndAt: end } }), "ios", "1.0.0").expectedEndAt, end);
  assert.equal(A.gateFor(cfg({ maintenance: { enabled: true, message: null, expectedEndAt: "tối nay" } }), "ios", "1.0.0").expectedEndAt, null);
  assert.equal(A.gateFor(cfg({ maintenance: { enabled: true, message: null } }), "ios", "1.0.0").message, A.MSG_MAINTENANCE);
});

test("an update comes before maintenance, and covers admins too; maintenance does not", () => {
  const both = cfg({ minAppVersion: { ios: "2.0.0", android: "2.0.0" }, maintenance: { enabled: true, message: "x" } });
  const update = A.gateFor(both, "ios", "1.0.0");
  assert.equal(update.kind, "update");
  const maintenance = A.maintenanceOf({});
  for (const [admin, signingIn, under, old] of [[false, false, true, true], [true, false, false, true], [false, true, false, true]]) {
    assert.equal(A.isCovered(maintenance, { admin, signingIn }), under);
    assert.equal(A.isCovered(update, { admin, signingIn }), old);
    assert.equal(A.isCovered(A.OPEN, { admin, signingIn }), false);
  }
});

test("default server answer → open; offline / odd answers → null (nothing blocked)", async () => {
  assert.deepEqual(await A.loadGate(async () => cfg(), "ios", "1.0.0"), A.OPEN);
  assert.equal(await A.loadGate(async () => { throw new Error("Network Error"); }, "ios", "1.0.0"), null);
  assert.equal(await A.loadGate(async () => "<html>", "ios", "1.0.0"), null);
  assert.deepEqual(await A.loadGate(async () => ({}), "ios", "1.0.0"), A.OPEN);
});

test("OTA: runtimeVersion, channels, url from the EAS project (off without one)", () => {
  assert.deepEqual(appJson.runtimeVersion, { policy: "appVersion" });
  const eas = JSON.parse(read("eas.json")).build;
  assert.equal(eas.preview.channel, "preview");
  assert.equal(eas.production.channel, "production");
  const noProject = { ...appJson, extra: undefined };
  assert.equal(evalConfig({ EXPO_PUBLIC_EAS_PROJECT_ID: "p1" }, noProject).updates.url, "https://u.expo.dev/p1");
  const inJson = evalConfig({}, { ...appJson, extra: { eas: { projectId: "p2" } } });
  assert.equal(inJson.updates.url, "https://u.expo.dev/p2");
  assert.equal(inJson.extra.eas.projectId, "p2");
  assert.equal(evalConfig({}, noProject).updates.enabled, false);
  assert.equal(evalConfig({}).updates.url, `https://u.expo.dev/${appJson.extra.eas.projectId}`);
});

test("push: Android icon is 96x96 with transparency, has a color; Firebase file from env", () => {
  const opts = appJson.plugins.find((p) => Array.isArray(p) && p[0] === "expo-notifications")[1];
  assert.match(opts.color, /^#[0-9A-F]{6}$/i);
  const png = fs.readFileSync(path.join(ROOT, opts.icon));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [96, 96, 6]);
  assert.equal(evalConfig({ GOOGLE_SERVICES_JSON: "/x.json" }).android.googleServicesFile, "/x.json");
  assert.ok(!("googleServicesFile" in evalConfig({}).android));
});

test("root layout wraps the app in AppConfigGate", () => {
  assert.match(read("app/_layout.tsx"), /<AppConfigGate>[\s\S]*<Stack[\s\S]*<\/AppConfigGate>/);
});

(async () => {
  for (const [name, fn] of pending) {
    try { await fn(); console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
})();
