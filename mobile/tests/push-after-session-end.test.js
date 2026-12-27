// The server ends a session (password reset, account locked) and drops the
// account's push tokens. Same person, same phone, signs in again → the phone
// must send its push token again, or notifications never come back.
// Run from mobile/: npm run test:unit
const assert = require("assert");
const { createPhone, until, wait } = require("./session-harness");

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/** Server with one account; revoke() = what a password reset by an admin does. */
const makeServer = () => {
  const s = { pushTokens: new Set(), valid: null, n: 0 };
  s.revoke = () => { s.valid = null; s.pushTokens.clear(); };
  s.handle = async (method, url, body, { authorization }) => {
    if (url === "/auth/login") {
      s.valid = `a${++s.n}`;
      return [201, { accessToken: s.valid, refreshToken: `r${s.n}`, user: { _id: body.email, role: "parent" } }];
    }
    if (authorization !== `Bearer ${s.valid}`) return [401, { code: "AUTH_SESSION_REVOKED" }];
    if (url === "/push/tokens") {
      if (method === "post") s.pushTokens.add(body.token);
      else s.pushTokens.delete(body.token);
    }
    return [200, {}];
  };
  return s;
};

test("session ended by the server, same person signs in again: the token is sent again", async () => {
  const server = makeServer();
  const phone = createPhone(server.handle);
  await phone.auth().login("u1", "secret1");
  assert.equal(await phone.push.registerPushToken("u1"), "registered");
  assert.equal(server.pushTokens.size, 1);

  server.revoke();
  phone.api.api.get("/classes").catch(() => {}); // never answers: its session is over
  await until(() => !phone.auth().isAuthenticated);
  await wait(5);
  assert.equal(phone.auth().isAuthenticated, false);
  assert.deepEqual(phone.replaced, ["/(auth)/login"]);
  assert.equal(await phone.push.isRegisteredFor("u1"), false);

  await phone.auth().login("u1", "secret2");
  assert.equal(await phone.push.registerPushToken("u1"), "registered");
  assert.equal(server.pushTokens.size, 1, "the server knows this phone again");
});

test("session still valid: the token is not sent twice", async () => {
  const server = makeServer();
  const phone = createPhone(server.handle);
  await phone.auth().login("u1", "secret1");
  await phone.push.registerPushToken("u1");
  await phone.api.api.get("/classes");
  await phone.push.registerPushToken("u1");
  assert.equal(phone.urls().filter((u) => u === "post /push/tokens").length, 1);
});

test("the choice 'off' and the device id survive the end of the session", async () => {
  const server = makeServer();
  const phone = createPhone(server.handle);
  await phone.auth().login("u1", "secret1");
  await phone.push.registerPushToken("u1");
  await phone.push.setPushPreference("u1", "off");
  const id = await phone.push.getDeviceId();
  server.revoke();
  phone.api.api.get("/classes").catch(() => {});
  await until(() => !phone.auth().isAuthenticated);
  await wait(5);
  assert.equal(await phone.push.getPushPreference("u1"), "off");
  assert.equal(await phone.push.getDeviceId(), id);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
