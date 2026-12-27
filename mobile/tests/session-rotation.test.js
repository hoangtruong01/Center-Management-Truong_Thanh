// DAT-08.MOB: the server gives a new refresh token at every refresh and has
// POST /auth/logout. Signing out ends the session there; nothing on the phone
// puts an older refresh token back over a newer one.
// Run from mobile/: npm run test:unit
const assert = require("assert");
const { createPhone, until, wait } = require("./session-harness");

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/**
 * Server with rotating refresh tokens. A token already followed by another one
 * still finds its session (as in the contract); an ended session gets 401.
 */
const makeServer = () => {
  let n = 0;
  const sessions = new Map(); // any refresh token of the session -> session
  const s = {
    access: new Map(), // access token -> session
    ended: [], // body of every POST /auth/logout
    before: {}, // path -> async hook run before the answer
    open: () => [...new Set(sessions.values())].filter((x) => !x.over),
    expireAccess: () => s.access.clear(),
  };
  const issue = (session) => {
    const pair = { accessToken: `a${++n}`, refreshToken: `r${n}` };
    session.current = pair.refreshToken;
    s.access.set(pair.accessToken, session);
    sessions.set(pair.refreshToken, session);
    return pair;
  };
  const revoked = [401, { code: "AUTH_SESSION_REVOKED" }];
  s.handle = async (method, url, body, { authorization }) => {
    if (url === "/auth/login") {
      const session = { user: body.email };
      return [201, { ...issue(session), user: { _id: body.email, name: "Cũ", role: "teacher" } }];
    }
    if (url === "/auth/refresh") {
      const session = sessions.get(body.refreshToken);
      const hook = s.before[url];
      if (!hook?.after && hook) await hook();
      if (!session || session.over) return revoked;
      const pair = issue(session);
      if (hook?.after) await hook.after();
      return [200, pair];
    }
    if (url === "/auth/logout") {
      s.ended.push(body);
      const answer = await s.before[url]?.();
      if (answer) return answer;
      const session = sessions.get(body.refreshToken);
      if (session) session.over = true;
      return [201, { message: "Đã đăng xuất" }];
    }
    const session = s.access.get(String(authorization).slice(7));
    if (!session) return [401, { message: "Unauthorized" }];
    if (session.over) return revoked;
    return [200, {}];
  };
  return s;
};

const signedIn = async (user = "u1") => {
  const server = makeServer();
  const phone = createPhone(server.handle);
  await phone.auth().login(user, "secret1");
  return { server, phone };
};
const gate = () => { let open; const p = new Promise((r) => (open = r)); return { p, open }; };

test("sign out: push token removed → session ended on the server → tokens deleted", async () => {
  const { server, phone } = await signedIn();
  await phone.push.registerPushToken("u1");
  let stillThere;
  server.before["/auth/logout"] = async () => { stillThere = !!(await phone.saved()); };
  await phone.auth().logout();
  assert.deepEqual(phone.urls().slice(-2), ["delete /push/tokens", "post /auth/logout"]);
  assert.deepEqual(server.ended, [{ refreshToken: "r1", pushToken: "ExponentPushToken[phone1]" }]);
  assert.equal(stillThere, true, "deleted on the phone only after the server was told");
  assert.equal(server.open().length, 0);
  assert.equal(await phone.saved(), null);
  assert.equal(phone.auth().isAuthenticated, false);
});

test("push never turned on: no pushToken in the body", async () => {
  const { server, phone } = await signedIn();
  await phone.auth().logout();
  assert.deepEqual(server.ended, [{ refreshToken: "r1" }]);
});

test("access token expired: removing the push token refreshes first, the newest token is sent", async () => {
  const { server, phone } = await signedIn();
  await phone.push.registerPushToken("u1");
  server.expireAccess();
  await phone.auth().logout();
  assert.equal(server.ended[0].refreshToken, "r2");
  assert.equal(server.open().length, 0);
});

test("older server (404), error or offline: signed out on the phone all the same", async () => {
  for (const answer of [[404, { message: "Cannot POST /auth/logout" }], [500, {}], "offline"]) {
    const { server, phone } = await signedIn();
    server.before["/auth/logout"] = async () => answer;
    await phone.auth().logout();
    assert.equal(await phone.saved(), null);
    assert.equal(phone.auth().user, null);
    assert.equal(phone.auth().error, null);
    assert.equal(phone.urls().filter((u) => u.includes("/auth/refresh")).length, 0, "no refresh because of it");
  }
});

test("server slow to answer: waits about 3 seconds, not more", async () => {
  const { server, phone } = await signedIn();
  const slow = gate();
  server.before["/auth/logout"] = () => slow.p;
  const t = Date.now();
  await phone.auth().logout();
  const took = Date.now() - t;
  assert.ok(took >= 2500 && took < 4500, `${took} ms`);
  assert.equal(await phone.saved(), null);
  slow.open();
  await until(() => server.open().length === 0);
  assert.equal(server.open().length, 0, "the request went on in the background");
});

test("'Đăng xuất khỏi mọi thiết bị' and a session ended by the server: /auth/logout is not called", async () => {
  const a = await signedIn();
  await a.phone.auth().logout({ endedOnServer: true });
  assert.equal(a.server.ended.length, 0);
  assert.equal(await a.phone.saved(), null);

  const b = await signedIn();
  b.server.open()[0].over = true;
  b.phone.api.api.get("/classes").catch(() => {});
  await until(() => !b.phone.auth().isAuthenticated);
  await wait(20);
  assert.equal(b.server.ended.length, 0);
});

test("/auth/logout-all still refreshes an expired access token", async () => {
  const { server, phone } = await signedIn();
  server.expireAccess();
  const res = await phone.api.api.post("/auth/logout-all");
  assert.equal(res.status, 200);
  assert.deepEqual(phone.urls().slice(-3), ["post /auth/logout-all", "post /auth/refresh", "post /auth/logout-all"]);
});

for (const [what, change, check] of [
  ["profile", (p) => p.auth().updateUser({ ...p.auth().user, name: "Mới" }), (s) => assert.equal(s.user.name, "Mới")],
  ["password-changed mark", (p) => p.auth().completePasswordChange(), (s) => assert.equal(s.mustChangePassword, false)],
]) {
  test(`saving the ${what} while the token is refreshed: the new token stays`, async () => {
    // Different moments, so that the writes really cross each other
    for (const [disk, after] of [[4, 0], [4, 2], [4, 4], [4, 6], [4, 9], [4, 12], [8, 5], [1, 3]]) {
      const { server, phone } = await signedIn();
      phone.storage.delay = disk;
      server.expireAccess();
      let refreshed;
      server.before["/auth/refresh"] = { after: async () => { refreshed = wait(after).then(() => change(phone)); } };
      await phone.api.api.get("/classes");
      await refreshed;
      await wait(disk * 8);
      phone.storage.delay = 0;
      const saved = await phone.saved();
      assert.equal(saved.refreshToken, "r2", `disk ${disk} ms, ${after} ms after the answer`);
      assert.equal(saved.accessToken, "a2");
      check(saved);
    }
  });
}

test("signing out during a refresh: the newest token is sent and nothing is written back", async () => {
  const { server, phone } = await signedIn();
  server.expireAccess();
  const answer = gate();
  server.before["/auth/refresh"] = { after: () => answer.p };
  phone.api.api.get("/classes").catch(() => {});
  await until(() => phone.urls().includes("post /auth/refresh"));
  const out = phone.auth().logout();
  await wait(10);
  assert.equal(server.ended.length, 0, "waits for the refresh");
  answer.open();
  await out;
  assert.equal(server.ended[0].refreshToken, "r2");
  await wait(10);
  assert.equal(await phone.saved(), null);
});

test("a refresh of the old session, refused after someone else signed in: the new session stays", async () => {
  const { server, phone } = await signedIn("u1");
  server.expireAccess();
  const answer = gate();
  server.before["/auth/refresh"] = () => answer.p;
  phone.api.api.get("/classes").catch(() => {});
  await until(() => phone.urls().includes("post /auth/refresh"));
  await phone.auth().logout(); // gives up waiting for the refresh after 3 seconds
  await phone.auth().login("u2", "secret1");
  server.open()[0].over = true; // u1's session is over
  answer.open();
  await until(() => server.ended.length === 1);
  await wait(20);
  assert.deepEqual(server.ended, [{ refreshToken: "r1" }], "never the token of the new account");
  assert.equal(phone.auth().isAuthenticated, true);
  assert.equal(phone.auth().user._id, "u2");
  assert.equal((await phone.saved()).refreshToken, "r2");
});

test("a profile saved just after signing out does not come back", async () => {
  const { phone } = await signedIn();
  const { user } = phone.auth();
  await phone.auth().logout();
  phone.auth().updateUser({ ...user, name: "Mới" });
  await wait(20);
  assert.equal(phone.local.has("auth-user"), false);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
