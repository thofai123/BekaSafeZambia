// Run from the repository root with node --experimental-vm-modules --test mobile/test/session.test.cjs
// The phone's sign-in session against a fake server: rotation, one refresh at a time, retry once,
// what ends a session and what does not.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const vm = require("node:vm");

async function load() {
  const mod = new vm.SourceTextModule(await readFile(path.join(__dirname, "../src/session.js"), "utf8"));
  await mod.link(() => { throw new Error("session.js must not import anything"); });
  await mod.evaluate();
  return mod.namespace.createSessionStore;
}

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return { data, writes: 0,
    getItemAsync: async (k) => data[k] ?? null,
    setItemAsync: async function (k, v) { this.writes++; data[k] = v; },
    deleteItemAsync: async (k) => { delete data[k]; } };
}

const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, clone() { return this; }, text: async () => JSON.stringify(body) });
const grant = (n, accessExp = new Date(Date.now() + 900e3).toISOString()) => ({
  access_token: `at${n}`, refresh_token: `rt${n}`, session: { id: "s1", access_expires_at: accessExp, expires_at: new Date(Date.now() + 86400e3).toISOString() },
});

// A server with one session. Each refresh token works once; the access token at<N> is valid
// only while it is the newest one.
function fakeServer() {
  const s = { n: 1, used: new Set(), refreshCalls: 0, ended: false, down: false, calls: [] };
  s.fetch = async (url, init) => {
    if (s.down) throw new TypeError("Network request failed");
    const p = new URL(url).pathname;
    s.calls.push({ p, auth: init.headers?.Authorization, client: init.headers?.["X-BEKA-Client"] });
    if (p === "/auth/refresh") {
      s.refreshCalls++;
      await new Promise((r) => setTimeout(r, 5));
      const { refresh_token } = JSON.parse(init.body);
      if (s.ended) return json(401, { code: "session_revoked" });
      if (s.used.has(refresh_token)) return json(409, { code: "refresh_in_progress" });
      if (refresh_token !== `rt${s.n}`) return json(401, { code: "invalid_refresh_token" });
      s.used.add(refresh_token);
      s.n++;
      return json(200, grant(s.n));
    }
    if (s.ended) return json(401, { code: "session_ended" });
    if (init.headers?.Authorization !== `Bearer at${s.n}`) return json(401, { code: "token_expired" });
    return json(200, { ok: true });
  };
  return s;
}

test("stores one record, removes the old token key, and sends the phone header", async () => {
  const create = await load();
  const storage = fakeStorage({ beka_token: "old-long-lived-token" });
  const server = fakeServer();
  const store = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test", legacyKeys: ["beka_token"] });
  await store.load();
  assert.equal(storage.data.beka_token, undefined);
  await store.save(grant(1));
  assert.deepEqual(Object.keys(storage.data), ["beka_session_v2"]);
  const res = await store.authFetch("/entities/Case");
  assert.equal(res.status, 200);
  assert.equal(server.calls[0].client, "mobile");
});

test("an expired access token is refreshed once and the request retried once", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const store = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test" });
  await store.save(grant(1));
  server.n = 1; server.used.clear();
  // The server moved on (e.g. the token expired early): at1 is refused, rt1 still works.
  const realFetch = server.fetch; let first = true;
  server.fetch = async (url, init) => { if (first && !url.endsWith("/auth/refresh")) { first = false; return json(401, { code: "token_expired" }); } return realFetch(url, init); };
  const store2 = create({ storage, fetchImpl: (...a) => server.fetch(...a), baseUrl: "https://api.test" });
  await store2.load();
  const res = await store2.authFetch("/entities/Case");
  assert.equal(res.status, 200);
  assert.equal(server.refreshCalls, 1);
  assert.equal(JSON.parse(storage.data.beka_session_v2).refresh_token, "rt2", "the rotated refresh token is saved");
});

test("five requests that all find the token expired share a single refresh", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const store = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test" });
  await store.save(grant(1, new Date(Date.now() - 1000).toISOString())); // already expired
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => store.authFetch("/entities/Case")));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(server.refreshCalls, 1, "exactly one refresh");
});

test("a refresh already done by the background task is picked up, not repeated", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const foreground = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test" });
  const background = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test" });
  await foreground.save(grant(1));
  await background.load();
  assert.equal(await background.refresh(), "ok");
  // The foreground still holds rt1 in memory. Reusing it would look like theft.
  assert.equal(await foreground.refresh(), "ok");
  assert.equal(server.refreshCalls, 1, "the foreground used what the background saved");
  assert.equal(foreground.refreshToken(), "rt2");
});

test("two stores refreshing at the same moment both end up with the new tokens", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const a = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test", wait: () => new Promise((r) => setTimeout(r, 20)) });
  const b = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test", wait: () => new Promise((r) => setTimeout(r, 20)) });
  await a.save(grant(1));
  await b.load();
  const [ra, rb] = await Promise.all([a.refresh(), b.refresh()]);
  assert.deepEqual([ra, rb], ["ok", "ok"]);
  assert.equal(a.refreshToken(), "rt2");
  assert.equal(b.refreshToken(), "rt2");
  assert.equal(server.ended, false);
});

test("no connection keeps the session; the server ending it signs out", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const store = create({ storage, fetchImpl: server.fetch, baseUrl: "https://api.test" });
  let endedCalls = 0;
  store.onEnded(() => endedCalls++);
  await store.save(grant(1, new Date(Date.now() - 1000).toISOString()));
  server.down = true;
  assert.equal(await store.refresh(), "offline");
  assert.ok(storage.data.beka_session_v2, "still signed in while offline");
  assert.equal(endedCalls, 0);
  server.down = false; server.ended = true;
  assert.equal(await store.refresh(), "ended");
  assert.equal(storage.data.beka_session_v2, undefined, "tokens removed from the phone");
  assert.equal(endedCalls, 1);
});

test("a 401 that is not about an expired token is not retried", async () => {
  const create = await load();
  const storage = fakeStorage();
  const server = fakeServer();
  const store = create({ storage, fetchImpl: async (url, init) => (url.endsWith("/auth/refresh") ? server.fetch(url, init) : json(401, { message: "Invalid email or password", code: "invalid_credentials" })), baseUrl: "https://api.test" });
  await store.save(grant(1));
  const res = await store.authFetch("/auth/login", { method: "POST" });
  assert.equal(res.status, 401);
  assert.equal(server.refreshCalls, 0);
});
