// lib/push/push.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/push/push.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;

const store = new Map();
const calls = [];
let token = "ExponentPushToken[abcDEF_123-x]";
let postError = null;
const stubs = {
  "react-native": { Platform: { OS: "android" } },
  "expo-constants": { __esModule: true, default: { expoConfig: { extra: { eas: { projectId: "p1" } } } } },
  "expo-device": { isDevice: true },
  "expo-notifications": {
    AndroidImportance: { HIGH: 4 },
    IosAuthorizationStatus: { PROVISIONAL: 3 },
    setNotificationChannelAsync: async () => {},
    getExpoPushTokenAsync: async () => ({ data: token }),
  },
  "@react-native-async-storage/async-storage": {
    __esModule: true,
    default: {
      getItem: async (k) => (store.has(k) ? store.get(k) : null),
      setItem: async (k, v) => void store.set(k, v),
      removeItem: async (k) => void store.delete(k),
    },
  },
  "@/lib/api": {
    __esModule: true,
    default: {
      post: async (url, body) => { calls.push(["post", url, body]); if (postError) throw postError; return { data: {} }; },
      delete: async (url, opts) => { calls.push(["delete", url, opts]); return { data: {} }; },
    },
  },
};
const mod = { exports: {} };
new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
const P = mod.exports;

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("routes from the server are kept", () => {
    assert.equal(P.routeForPush({ route: "/(tabs)/payments" }), "/(tabs)/payments");
    assert.equal(P.routeForPush({ route: "/(tabs)/schedule" }), "/(tabs)/schedule");
    assert.equal(P.routeForPush({ route: "/assignments/65f0a1b2c3d4e5f601234567" }), "/assignments/65f0a1b2c3d4e5f601234567");
  });
  await test("no route or unsafe route opens Notifications", () => {
    for (const r of [undefined, "", "https://evil.example", "//evil.example", "javascript:alert(1)", "assignments/1", "/a b"]) {
      assert.equal(P.routeForPush({ route: r }), "/notifications", String(r));
    }
    assert.equal(P.routeForPush(null), "/notifications");
  });
  await test("Để sau hides 7 days, shows once more, then stops", async () => {
    const t0 = 1_000_000;
    assert.equal(await P.isPromptSnoozed("u1", t0), false);
    await P.snoozePrompt("u1", t0);
    assert.equal(await P.isPromptSnoozed("u1", t0 + 6 * 86400000), true);
    assert.equal(await P.isPromptSnoozed("u1", t0 + 7 * 86400000 + 1), false);
    await P.snoozePrompt("u1", t0 + 8 * 86400000);
    assert.equal(await P.isPromptSnoozed("u1", t0 + 100 * 86400000), true);
  });
  await test("register sends token, platform and a stable deviceId", async () => {
    assert.equal(await P.registerPushToken("u1"), "registered");
    const [, url, body] = calls.pop();
    assert.equal(url, "/push/tokens");
    assert.equal(body.token, token);
    assert.equal(body.platform, "android");
    assert.ok(body.deviceId && body.deviceId.length <= 200);
    assert.equal(await P.getDeviceId(), body.deviceId);
  });
  await test("same token and user is not sent again; other user is", async () => {
    assert.equal(await P.registerPushToken("u1"), "registered");
    assert.equal(calls.length, 0);
    assert.equal(await P.registerPushToken("u2"), "registered");
    assert.equal(calls.pop()[2].deviceId, await P.getDeviceId());
    assert.equal(await P.isRegisteredFor("u2"), true);
  });
  await test("badly formed token is never sent", async () => {
    store.delete("push:registered");
    token = "not-a-token";
    assert.equal(await P.registerPushToken("u1"), "unavailable");
    assert.equal(calls.length, 0);
    token = "ExpoPushToken[zz9]";
  });
  await test("404 from server is ignored as not-supported", async () => {
    postError = { response: { status: 404 } };
    assert.equal(await P.registerPushToken("u1"), "not-supported");
    postError = null;
    calls.length = 0;
  });
  await test("logout deletes token with body {token} and forgets it", async () => {
    assert.equal(await P.registerPushToken("u1"), "registered");
    calls.length = 0;
    await P.unregisterPushToken();
    const [kind, url, opts] = calls.pop();
    assert.equal(kind, "delete");
    assert.equal(url, "/push/tokens");
    assert.deepEqual(opts.data, { token });
    assert.equal(store.has("push:registered"), false);
    assert.ok(store.has("push:deviceId"), "deviceId survives logout");
  });
  console.log(`${passed} passed`);
})();
