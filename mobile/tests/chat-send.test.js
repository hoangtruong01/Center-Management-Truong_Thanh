// lib/chat/send.ts: send a chat message once, socket first (BE 5ea2eca).
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const src = fs.readFileSync(path.join(ROOT, "lib/chat/send.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const C = mod.exports;

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

/** Fake transport; `acks` are returned in order (an Error = timeout). */
function deps({ connected = true, acks = [], reconnectOk = true, http = { _id: "h" }, saved = false } = {}) {
  const log = [];
  let online = connected;
  return {
    log,
    setOnline: (v) => (online = v),
    d: {
      isConnected: () => online,
      emitWithAck: async (p) => {
        log.push(["socket", p]);
        const a = acks.shift();
        if (a instanceof Error) {
          if (a.message === "drop") online = false;
          throw a;
        }
        return a;
      },
      reconnect: async () => {
        log.push(["reconnect"]);
        online = reconnectOk;
        return reconnectOk;
      },
      postHttp: async (p) => {
        log.push(["http", p]);
        if (http instanceof Error || (http && http.response)) throw http;
        return http;
      },
      wasSaved: async () => {
        log.push(["check"]);
        return saved;
      },
      now: () => 1000,
    },
  };
}
const kinds = (log) => log.map((l) => l[0]);
const httpError = (status) => ({ response: { status, data: {} } });

(async () => {
  await test("validation: empty after trim, over 2000; counter from 1800", () => {
    assert.equal(C.validateChatText("   "), C.MSG_EMPTY);
    assert.equal(C.validateChatText("a".repeat(2001)), C.MSG_TOO_LONG);
    assert.equal(C.validateChatText(" " + "a".repeat(2000) + " "), null);
    assert.equal(C.counterText("a".repeat(1799)), null);
    assert.equal(C.counterText("a".repeat(1850)), "1850/2000");
  });

  await test("socket ok: sent once, trimmed, no HTTP copy (was: socket + HTTP = saved twice)", async () => {
    const t = deps({ acks: [{ success: true }] });
    const r = await C.sendChatMessage("u2", "  chào cô  ", t.d);
    assert.deepEqual(r, { ok: true, via: "socket" });
    assert.deepEqual(t.log, [["socket", { receiverId: "u2", content: "chào cô" }]]);
  });

  await test("ack codes → Vietnamese, not shown as sent", async () => {
    for (const [code, msg] of [
      ["CHAT_RECEIVER_NOT_FOUND", C.MSG_NOT_IN_CONTACTS],
      ["CHAT_RATE_LIMITED", C.MSG_RATE_LIMITED],
      ["CHAT_INVALID_PAYLOAD", C.MSG_INVALID],
      ["CHAT_FAILED", C.MSG_FAILED],
      [undefined, C.MSG_FAILED],
    ]) {
      const t = deps({ acks: [{ error: "x", code }] });
      const r = await C.sendChatMessage("u2", "hi", t.d);
      assert.equal(r.ok, false);
      assert.equal(r.error, msg);
      assert.deepEqual(kinds(t.log), ["socket"]);
    }
  });

  await test("CHAT_UNAUTHORIZED: refresh + reconnect, retried once on the socket", async () => {
    const t = deps({ acks: [{ error: "Unauthorized", code: "CHAT_UNAUTHORIZED" }, { success: true }] });
    const r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: true, via: "socket" });
    assert.deepEqual(kinds(t.log), ["socket", "reconnect", "socket"]);
  });

  await test("dropped by the server mid-send (expired token): check saved, reconnect, retry", async () => {
    let t = deps({ acks: [new Error("drop"), { success: true }] });
    let r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: true, via: "socket" });
    assert.deepEqual(kinds(t.log), ["socket", "check", "reconnect", "socket"]);

    t = deps({ acks: [new Error("drop")], saved: true });
    r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: true, via: "socket" });
    assert.deepEqual(kinds(t.log), ["socket", "check"]);

    t = deps({ acks: [new Error("drop")], reconnectOk: false });
    r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: true, via: "http" });
    assert.deepEqual(kinds(t.log), ["socket", "check", "reconnect", "http"]);
  });

  await test("ack lost while still connected: no blind second copy", async () => {
    let t = deps({ acks: [new Error("timeout")] });
    let r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: false, error: C.MSG_FAILED });
    assert.deepEqual(kinds(t.log), ["socket", "check"]);

    t = deps({ acks: [new Error("timeout")], saved: true });
    r = await C.sendChatMessage("u2", "hi", t.d);
    assert.equal(r.ok, true);
  });

  await test("no socket: HTTP once; 404 / 400 / 429 / offline → Vietnamese", async () => {
    let t = deps({ connected: false });
    let r = await C.sendChatMessage("u2", "hi", t.d);
    assert.deepEqual(r, { ok: true, via: "http" });
    assert.deepEqual(kinds(t.log), ["http"]);
    for (const [err, msg] of [
      [httpError(404), C.MSG_NOT_IN_CONTACTS],
      [httpError(400), C.MSG_INVALID],
      [httpError(429), C.MSG_RATE_LIMITED],
      [new Error("Network Error"), C.MSG_OFFLINE],
    ]) {
      t = deps({ connected: false, http: err });
      r = await C.sendChatMessage("u2", "hi", t.d);
      assert.equal(r.ok, false);
      assert.equal(r.error, msg);
    }
  });

  await test("invalid text is not sent at all", async () => {
    const t = deps();
    const r = await C.sendChatMessage("u2", "   ", t.d);
    assert.deepEqual(r, { ok: false, error: C.MSG_EMPTY });
    assert.equal(t.log.length, 0);
  });

  await test("live messages filed under the other person; no duplicate by _id", () => {
    const m = { _id: "m1", senderId: { _id: "me" }, receiverId: { _id: "u2" }, content: "a" };
    assert.equal(C.conversationOf(m, true), "u2");
    assert.equal(C.conversationOf({ ...m, senderId: { _id: "u3" }, receiverId: { _id: "me" } }, false), "u3");
    const list = C.appendUnique([], m);
    assert.equal(C.appendUnique(list, { ...m }).length, 1);
    assert.equal(C.appendUnique(list, { ...m, _id: "m2" }).length, 2);
  });

  await test("BE 055e525: HTTP send also emits messageSent → event + reload keep one copy", () => {
    const m = { _id: "m9", senderId: { _id: "me" }, receiverId: { _id: "u2" }, content: "hi" };
    // messageSent from the HTTP path lands first, then the conversation reload brings the same _id
    let list = C.appendUnique([], m);
    list = C.appendUnique(list, { ...m, isRead: false });
    assert.equal(list.length, 1);
    // ...and the event landing after the reload is not added again either
    assert.equal(C.appendUnique([{ ...m }], m).length, 1);
  });

  await test("saved copy: to the receiver, same text, recent", () => {
    const since = new Date("2026-12-24T10:00:00Z").getTime();
    const list = [
      { senderId: "me", receiverId: "u2", content: "hi", createdAt: "2026-12-24T10:00:02Z" },
      { senderId: "u2", receiverId: "me", content: "yo", createdAt: "2026-12-24T10:00:03Z" },
    ];
    assert.equal(C.hasSavedCopy(list, "u2", "hi", since), true);
    assert.equal(C.hasSavedCopy(list, "u2", "yo", since), false);
    assert.equal(C.hasSavedCopy(list, "u2", "hi", since + 5 * 60000), false);
  });

  console.log(`${passed} passed`);
})();
