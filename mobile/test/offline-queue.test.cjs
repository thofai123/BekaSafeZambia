// Run from the repository root with node --experimental-vm-modules --test mobile/test/offline-queue.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const vm = require("node:vm");

async function moduleWithMocks(file, imports) {
  const source = await readFile(path.join(__dirname, "../src", file), "utf8");
  const mod = new vm.SourceTextModule(source);
  await mod.link((name) => {
    const exports = imports[name];
    return new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
    });
  });
  await mod.evaluate();
  return mod.namespace;
}

test("only the original account replays a report and panic after reconnect", async () => {
  const legacy = { id: "legacy", fn: "triggerEmergency", payload: {}, ts: 1 };
  let stored = JSON.stringify([legacy]);
  let active = "A";
  let fail = true;
  const requests = [];
  const q = await moduleWithMocks("offlineQueue.js", {
    "@react-native-async-storage/async-storage": { default: {
      getItem: async () => stored, setItem: async (_, value) => { stored = value; },
    } },
    "@react-native-community/netinfo": { default: {} },
    "./api": {
      getSessionOwner: () => active, getSessionId: () => "session-" + active,
      api: async (_, route, payload) => {
        if (fail) throw Object.assign(new Error("offline"), { network: true });
        requests.push([active, route, payload.client_idempotency_key]);
        return { success: true, case_id: "case" };
      },
    },
  });
  const retry = (owner) => q.flushQueue(owner, async (payload) => {
    if (fail) throw Object.assign(new Error("offline"), { network: true });
    requests.push([active, "panic", payload.client_idempotency_key]);
    return { success: true, case_id: "panic-case" };
  }, () => {});
  await assert.rejects(q.enqueue("submitReport", {}));
  assert.equal(await q.pendingPanic("A"), undefined);
  await q.enqueue("submitReport", { client_idempotency_key: "report-A" }, "A");
  await q.enqueue("triggerEmergency", { client_idempotency_key: "panic-A" }, "A");
  await retry("A");
  assert.equal(JSON.parse(stored).length, 3);
  active = "B";
  fail = false;
  await q.enqueue("submitReport", { client_idempotency_key: "report-B" }, "B");
  assert.equal(await q.pendingPanic("B"), undefined);
  await retry("A"); // stale callback after the account switched
  await retry("B");
  assert.deepEqual(requests, [["B", "/functions/submitReport", "report-B"]]);
  active = "A";
  await Promise.all([retry("A"), retry("A")]);
  assert.deepEqual(requests.slice(1), [["A", "/functions/submitReport", "report-A"], ["A", "panic", "panic-A"]]);
  assert.deepEqual(JSON.parse(stored), [legacy]);
});

test("offline restart restores only the profile confirmed for the saved session", async () => {
  const store = new Map();
  const sessionSrc = new vm.SourceTextModule(await readFile(path.join(__dirname, "../src/session.js"), "utf8"));
  await sessionSrc.link(() => { throw new Error("no imports"); });
  await sessionSrc.evaluate();
  const imports = {
    "expo-constants": { default: {} },
    "expo-secure-store": {
      getItemAsync: async (key) => store.get(key) || null,
      setItemAsync: async (key, value) => { store.set(key, value); },
      deleteItemAsync: async (key) => { store.delete(key); },
    },
    "./session": { createSessionStore: sessionSrc.namespace.createSessionStore },
  };
  const grant = (id) => ({ access_token: `at-${id}`, refresh_token: `rt-${id}`, session: { id } });
  store.set("beka_token", "legacy");
  const first = await moduleWithMocks("api.js", imports);
  await first.startSession(grant("session-A"));
  await first.rememberProfile("session-A", { id: "A", role: "survivor", consent_at: "today" });
  const restarted = await moduleWithMocks("api.js", imports);
  const loaded = await restarted.loadSession();
  assert.equal(store.has("beka_token"), false, "the old token is removed");
  assert.equal((await restarted.offlineProfile(loaded.session_id)).id, "A");
  await restarted.startSession(grant("session-B"));
  assert.equal(await restarted.offlineProfile("session-B"), null);
  assert.equal(restarted.getSessionOwner(), null);
  await restarted.endSessionLocally();
  assert.equal(store.size, 0);
});
