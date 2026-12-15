// Sign-in, sessions and token tests against a real PostgreSQL database.
//
//   TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/beka_test npm run test:auth
//
// Same safety rules as security.test.js: only TEST_DATABASE_URL is used, never the live
// database, and every row created here is deleted at the end. Skipped without TEST_DATABASE_URL.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SignJWT } from "jose";

const SECRET = "auth-test-0f8a5c2e9b7d4a1f6c3e8b5a2d9f7c4e1b8a5d2f";
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = SECRET;
process.env.ADMIN_MFA = "off";
process.env.CORS_ORIGINS = "https://app.test";
process.env.REFRESH_REUSE_GRACE_SECONDS = "30";

const testDb = process.env.TEST_DATABASE_URL;
const sameAsLive = !!testDb && testDb === process.env.DATABASE_URL;
if (testDb && !sameAsLive) process.env.DATABASE_URL = testDb;
const { prisma, asSystem } = await import("../src/db.js");
let dbReady = !!testDb && !sameAsLive;
if (dbReady) { try { await prisma.$queryRaw`SELECT 1`; } catch { dbReady = false; } }

const { buildApp } = await import("../src/app.js");
const { hashPassword } = await import("../src/lib/passwords.js");
const { signFileLink } = await import("../src/lib/tokens.js");
const bcrypt = (await import("bcryptjs")).default;

const tag = crypto.randomBytes(4).toString("hex");
const mail = (n) => `${n}-${tag}@auth.test`;
const PASSWORD = "Correct-horse-battery-9";
const accessKey = new Uint8Array(crypto.hkdfSync("sha256", SECRET, "beka-auth-v1", "access-token", 32));
const kid = crypto.createHash("sha256").update(`kid:${SECRET}`).digest("base64url").slice(0, 16);
const decode = (jwt) => jwt.split(".").slice(0, 2).map((p) => JSON.parse(Buffer.from(p, "base64url").toString()));
const sys = (fn) => asSystem(fn);

test("authentication and sessions", { skip: !dbReady && "set TEST_DATABASE_URL to a throwaway database to run these" }, async (t) => {
  const server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  const made = [];
  const person = async (name, data = {}) => {
    const u = await prisma.user.create({ data: { email: mail(name), email_verified: true, password_hash: await hashPassword(PASSWORD), role: "survivor", created_by: mail(name), ...data } });
    made.push(u.email);
    return u;
  };
  t.after(async () => {
    server.close();
    await prisma.twoFactorCode.deleteMany({ where: { user_email: { in: made } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { email: { in: made } } }); // sessions and refresh tokens cascade
    await prisma.$disconnect();
  });

  // ---- clients -------------------------------------------------------------------------
  const http = async (method, url, { body, headers = {} } = {}) => {
    const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, json, headers: r.headers, cookies: r.headers.getSetCookie() };
  };
  const MOBILE = { "X-BEKA-Client": "mobile" };
  const mobileLogin = async (u) => (await http("POST", "/auth/login", { body: { email: u.email, password: PASSWORD }, headers: MOBILE })).json;
  const bearer = (token) => ({ authorization: `Bearer ${token}` });
  const refreshMobile = (rt) => http("POST", "/auth/refresh", { body: { refresh_token: rt }, headers: MOBILE });

  // A browser: keeps cookies, sends the Origin header, sends the CSRF token when told to.
  const browser = () => {
    const jar = new Map();
    let csrf = null;
    const take = (r) => {
      for (const c of r.cookies) {
        const [pair, ...attrs] = c.split(";");
        const [k, v] = pair.split("=");
        if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || /expires=thu, 01 jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
      }
      if (r.json?.csrf_token) csrf = r.json.csrf_token;
      return r;
    };
    return {
      jar,
      get csrf() { return csrf; },
      req: async (method, url, { body, withCsrf = true, origin = "https://app.test", csrfValue } = {}) => take(await http(method, url, {
        body,
        headers: { origin, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(withCsrf && (csrfValue || csrf) ? { "x-csrf-token": csrfValue || csrf } : {}) },
      })),
    };
  };

  const forge = async ({ sub, sid, iss = "beka-api", aud = "beka-apps", exp = "15m", key = accessKey, header = {} }) =>
    new SignJWT({ sid }).setProtectedHeader({ alg: "HS256", typ: "at+jwt", kid, ...header }).setSubject(sub).setIssuer(iss).setAudience(aud)
      .setIssuedAt().setExpirationTime(exp).setJti(crypto.randomUUID()).sign(key);

  // ---- tests ----------------------------------------------------------------------------
  await t.test("phone sign-in returns a short access token and an opaque refresh token", async () => {
    const u = await person("mobile");
    const r = await http("POST", "/auth/login", { body: { email: u.email, password: PASSWORD }, headers: MOBILE });
    assert.equal(r.status, 200);
    assert.equal(r.cookies.length, 0, "phones get no cookies");
    const [header, claims] = decode(r.json.access_token);
    assert.equal(header.alg, "HS256");
    assert.equal(header.typ, "at+jwt");
    assert.ok(header.kid);
    assert.equal(claims.sub, u.id);
    assert.equal(claims.iss, "beka-api");
    assert.equal(claims.aud, "beka-apps");
    assert.ok(claims.jti && claims.sid);
    assert.equal(claims.exp - claims.iat, 900, "access tokens last 15 minutes");
    for (const k of ["email", "role", "password_hash"]) assert.equal(claims[k], undefined, `no ${k} in the token`);
    assert.match(r.json.refresh_token, /^[A-Za-z0-9_-]{43}$/, "refresh token is 256 random bits, not a JWT");
    const row = await sys(() => prisma.authRefreshToken.findFirst({ where: { session_id: claims.sid } }));
    assert.notEqual(row.token_hash, r.json.refresh_token, "only a keyed hash is stored");
    assert.equal(r.json.password_hash, undefined);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(r.json.access_token) })).status, 200);
  });

  await t.test("browser sign-in uses HttpOnly cookies and never exposes tokens to the page", async () => {
    const u = await person("web");
    const b = browser();
    const r = await b.req("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    assert.equal(r.status, 200);
    assert.equal(r.json.access_token, undefined);
    assert.equal(r.json.refresh_token, undefined);
    assert.ok(r.json.csrf_token && r.json.session.id);
    const at = r.cookies.find((c) => c.startsWith("beka_at="));
    const rt = r.cookies.find((c) => c.startsWith("beka_rt="));
    const cs = r.cookies.find((c) => c.startsWith("beka_csrf="));
    assert.match(at, /HttpOnly/); assert.match(at, /SameSite=Strict/); assert.match(at, /Path=\/;/);
    assert.match(rt, /HttpOnly/); assert.match(rt, /SameSite=Strict/); assert.match(rt, /Path=\/api\/auth/, "refresh cookie only goes to the auth endpoints");
    assert.doesNotMatch(cs, /HttpOnly/, "the page must read the CSRF token");
    assert.equal((await b.req("GET", "/auth/me")).status, 200);
  });

  await t.test("in production the cookies are Secure and use __Host- / __Secure- names", () => {
    const here = fileURLToPath(new URL("../src/lib/authTransport.js", import.meta.url));
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
      const { setSessionCookies } = await import(${JSON.stringify(here)});
      const set = []; const res = { cookie: (n, v, o) => set.push({ n, o }) };
      const later = new Date(Date.now() + 3600e3).toISOString();
      setSessionCookies(res, { access_token: "a", refresh_token: "r", csrf_token: "c", access_expires_at: later, session_expires_at: later });
      console.log(JSON.stringify(set));`], { env: { ...process.env, NODE_ENV: "production", JWT_SECRET: SECRET } }).toString();
    const set = JSON.parse(out);
    assert.deepEqual(set.map((c) => c.n), ["__Host-beka_at", "__Secure-beka_rt", "__Host-beka_csrf"]);
    for (const c of set) { assert.equal(c.o.secure, true); assert.equal(c.o.sameSite, "strict"); }
    assert.equal(set[0].o.httpOnly, true); assert.equal(set[1].o.httpOnly, true);
    assert.equal(set[0].o.path, "/"); assert.equal(set[2].o.path, "/");
  });

  await t.test("access tokens are fully checked", async () => {
    const u = await person("verify");
    const s = await mobileLogin(u);
    const sid = decode(s.access_token)[1].sid;
    const me = (token) => http("GET", "/auth/me", { headers: bearer(token) });
    const list = (token) => http("GET", "/entities/IncidentLog", { headers: bearer(token) });
    assert.equal((await me(await forge({ sub: u.id, sid }))).status, 200, "a correct token works");
    const expired = await list(await forge({ sub: u.id, sid, exp: Math.floor(Date.now() / 1000) - 60 }));
    assert.equal(expired.status, 401, "expired tokens are refused, not treated as anonymous");
    assert.equal(expired.json.code, "token_expired");
    assert.match(expired.headers.get("www-authenticate"), /invalid_token/);
    const wrongKey = new Uint8Array(crypto.randomBytes(32));
    for (const [what, token] of [
      ["wrong signature", await forge({ sub: u.id, sid, key: wrongKey })],
      ["wrong issuer", await forge({ sub: u.id, sid, iss: "someone-else" })],
      ["wrong audience", await forge({ sub: u.id, sid, aud: "other-app" })],
      ["wrong type", await forge({ sub: u.id, sid, header: { typ: "JWT" } })],
      ["unknown key id", await forge({ sub: u.id, sid, header: { kid: "nope" } })],
      ["no session", await forge({ sub: u.id, sid: "not-a-session" })],
      ["someone else's session", await forge({ sub: (await person("other")).id, sid })],
      ["alg none", `${Buffer.from(JSON.stringify({ alg: "none", typ: "at+jwt", kid })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: u.id, sid, iss: "beka-api", aud: "beka-apps", exp: 9999999999, iat: 1, jti: "x" })).toString("base64url")}.`],
      ["tampered payload", (() => { const [h, , sig] = s.access_token.split("."); const p = { ...decode(s.access_token)[1], sub: "someone" }; return `${h}.${Buffer.from(JSON.stringify(p)).toString("base64url")}.${sig}`; })()],
      ["file link", await signFileLink("0".repeat(32) + ".jpg")],
      ["refresh token", s.refresh_token],
      ["garbage", "abc.def"],
    ]) {
      const r = await list(token);
      assert.equal(r.status, 401, `${what} is refused`);
    }
    assert.equal((await http("GET", "/entities/IncidentLog")).status, 200, "no token at all is simply anonymous");
  });

  await t.test("refresh rotates the token, and reuse after the grace period ends the session", async () => {
    const u = await person("rotate");
    const s = await mobileLogin(u);
    const r1 = await refreshMobile(s.refresh_token);
    assert.equal(r1.status, 200);
    assert.notEqual(r1.json.refresh_token, s.refresh_token, "a new refresh token every time");
    assert.notEqual(r1.json.access_token, s.access_token);
    assert.equal(r1.json.session.id, s.session.id, "same session");
    // Using the old token again straight away (two tabs) only asks the client to retry.
    const again = await refreshMobile(s.refresh_token);
    assert.equal(again.status, 409);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(r1.json.access_token) })).status, 200, "a near-simultaneous repeat does not end the session");
    // Later, the old token turns up again: it was copied. The whole session ends.
    await sys(() => prisma.authRefreshToken.updateMany({ where: { session_id: s.session.id, used_at: { not: null } }, data: { used_at: new Date(Date.now() - 60e3) } }));
    const stolen = await refreshMobile(s.refresh_token);
    assert.equal(stolen.status, 401);
    assert.equal(stolen.json.code, "refresh_token_reused");
    const session = await sys(() => prisma.authSession.findUnique({ where: { id: s.session.id } }));
    assert.equal(session.revoke_reason, "refresh_token_reuse");
    assert.equal((await refreshMobile(r1.json.refresh_token)).status, 401, "the legitimate newer token stops working too");
    assert.equal((await http("GET", "/auth/me", { headers: bearer(r1.json.access_token) })).status, 401, "and so does its access token");
  });

  await t.test("five simultaneous refreshes with one token: exactly one wins, nothing is revoked", async () => {
    const u = await person("race");
    const s = await mobileLogin(u);
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => refreshMobile(s.refresh_token)));
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [200, 409, 409, 409, 409]);
    const winner = results.find((r) => r.status === 200);
    assert.equal((await refreshMobile(winner.json.refresh_token)).status, 200, "the session is still good");
  });

  await t.test("invalid refresh tokens are refused", async () => {
    assert.equal((await refreshMobile("x".repeat(43))).status, 401);
    assert.equal((await refreshMobile("short")).status, 400);
    assert.equal((await http("POST", "/auth/refresh", { body: {}, headers: MOBILE })).status, 401);
  });

  await t.test("idle and absolute session limits", async () => {
    const u = await person("limits");
    const idle = await mobileLogin(u);
    await sys(() => prisma.authSession.update({ where: { id: idle.session.id }, data: { idle_expires_at: new Date(Date.now() - 1000) } }));
    const r = await refreshMobile(idle.refresh_token);
    assert.equal(r.status, 401); assert.equal(r.json.code, "session_expired");
    const old = await mobileLogin(u);
    await sys(() => prisma.authSession.update({ where: { id: old.session.id }, data: { expires_at: new Date(Date.now() - 1000) } }));
    assert.equal((await http("GET", "/auth/me", { headers: bearer(old.access_token) })).status, 401, "access stops at the absolute limit");
    assert.equal((await refreshMobile(old.refresh_token)).status, 401);
    // Refresh extends the idle limit but never past the absolute one.
    const s = await mobileLogin(u);
    const before = await sys(() => prisma.authSession.findUnique({ where: { id: s.session.id } }));
    const after = (await refreshMobile(s.refresh_token)).json.session;
    assert.ok(new Date(after.idle_expires_at) <= new Date(before.expires_at));
    assert.equal(new Date(after.expires_at).getTime(), before.expires_at.getTime(), "absolute limit never moves");
  });

  await t.test("staff sessions are short; survivor sessions are long", async () => {
    const staff = await person("staffer", { role: "responder", password_hash: await hashPassword("A-long-staff-password-1") });
    const r = await http("POST", "/auth/login", { body: { email: staff.email, password: "A-long-staff-password-1" }, headers: MOBILE });
    const h = (x) => (new Date(x) - Date.now()) / 3600e3;
    assert.ok(h(r.json.session.expires_at) <= 12.01 && h(r.json.session.idle_expires_at) <= 4.01);
    const surv = await mobileLogin(await person("longlived"));
    assert.ok(h(surv.session.expires_at) > 24 * 80);
  });

  await t.test("logout ends this device only; logout-all ends every device", async () => {
    const u = await person("logout");
    const a = await mobileLogin(u);
    const b = await mobileLogin(u);
    const c = await mobileLogin(u);
    assert.equal((await http("POST", "/auth/logout", { headers: { ...MOBILE, ...bearer(a.access_token) } })).status, 200);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(a.access_token) })).status, 401, "access token dies with its session");
    assert.equal((await refreshMobile(a.refresh_token)).status, 401);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(b.access_token) })).status, 200, "other devices stay signed in");
    // A phone whose access token already expired can still sign out with its refresh token.
    assert.equal((await http("POST", "/auth/logout", { body: { refresh_token: b.refresh_token }, headers: MOBILE })).status, 200);
    assert.equal((await refreshMobile(b.refresh_token)).status, 401);
    const d = await mobileLogin(u);
    const all = await http("POST", "/auth/logout-all", { headers: { ...MOBILE, ...bearer(d.access_token) } });
    assert.equal(all.status, 200);
    for (const s of [c, d]) assert.equal((await http("GET", "/auth/me", { headers: bearer(s.access_token) })).status, 401);
  });

  await t.test("people can list and end their own sessions, and nobody else's", async () => {
    const u = await person("devices");
    const v = await person("victim");
    const mine1 = await mobileLogin(u);
    const mine2 = await mobileLogin(u);
    const theirs = await mobileLogin(v);
    const list = await http("GET", "/auth/sessions", { headers: bearer(mine1.access_token) });
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.map((s) => s.id).sort(), [mine1.session.id, mine2.session.id].sort());
    assert.equal(list.json.find((s) => s.id === mine1.session.id).current, true);
    for (const s of list.json) for (const k of ["user_agent", "user_id"]) assert.equal(s[k], undefined);
    assert.equal((await http("DELETE", `/auth/sessions/${theirs.session.id}`, { headers: bearer(mine1.access_token) })).status, 404);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(theirs.access_token) })).status, 200);
    assert.equal((await http("DELETE", `/auth/sessions/${mine2.session.id}`, { headers: bearer(mine1.access_token) })).status, 200);
    assert.equal((await http("GET", "/auth/me", { headers: bearer(mine2.access_token) })).status, 401);
    // Nobody can read session tables directly through the generic records API.
    assert.equal((await http("GET", "/entities/AuthSession", { headers: bearer(mine1.access_token) })).status, 404);
  });

  await t.test("password reset: the code is checked first, then the new password is set", async () => {
    const u = await person("reset2");
    const code = "654321";
    await sys(() => prisma.twoFactorCode.create({ data: { user_email: u.email, code_hash: bcrypt.hashSync(code, 4), expires_at: new Date(Date.now() + 600e3).toISOString(), created_by: "password-reset" } }));
    const check = (c) => http("POST", "/auth/reset-password/verify", { body: { email: u.email, reset_token: c } });
    const attempts = async () => (await sys(() => prisma.twoFactorCode.findFirst({ where: { user_email: u.email, created_by: "password-reset" } }))).attempts;

    assert.equal((await check("000000")).status, 400, "a wrong code is refused");
    assert.equal(await attempts(), 1, "a wrong code costs an attempt");
    const ok = await check(code);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(await attempts(), 1, "a right code costs nothing");
    const stillOld = await http("POST", "/auth/login", { body: { email: u.email, password: PASSWORD }, headers: MOBILE });
    assert.equal(stillOld.status, 200, "checking the code changes nothing on the account");

    const noCode = await http("POST", "/auth/reset-password", { body: { email: u.email, reset_token: "111111", new_password: "Another-new-password-7" } });
    assert.equal(noCode.status, 400, "the password step still needs the right code");
    const set = await http("POST", "/auth/reset-password", { body: { email: u.email, reset_token: code, new_password: "Another-new-password-7" } });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.equal((await check(code)).status, 400, "the code is used up once the password is set");
    const fresh = await http("POST", "/auth/login", { body: { email: u.email, password: "Another-new-password-7" }, headers: MOBILE });
    assert.equal(fresh.status, 200);
  });

  await t.test("password reset: five wrong checks lock the code", async () => {
    const u = await person("reset3");
    const code = "222333";
    await sys(() => prisma.twoFactorCode.create({ data: { user_email: u.email, code_hash: bcrypt.hashSync(code, 4), expires_at: new Date(Date.now() + 600e3).toISOString(), created_by: "password-reset" } }));
    for (let i = 0; i < 5; i++) assert.equal((await http("POST", "/auth/reset-password/verify", { body: { email: u.email, reset_token: "999999" } })).status, 400);
    const locked = await http("POST", "/auth/reset-password/verify", { body: { email: u.email, reset_token: code } });
    assert.equal(locked.status, 429, "even the right code is refused after five wrong tries");
  });

  await t.test("a password reset, suspension, deletion or role change ends every session", async () => {
    const u = await person("reset");
    const s = await mobileLogin(u);
    const code = "123456";
    await sys(() => prisma.twoFactorCode.create({ data: { user_email: u.email, code_hash: bcrypt.hashSync(code, 4), expires_at: new Date(Date.now() + 600e3).toISOString(), created_by: "password-reset" } }));
    const rp = await http("POST", "/auth/reset-password", { body: { email: u.email, reset_token: code, new_password: "Brand-new-password-42" } });
    assert.equal(rp.status, 200, JSON.stringify(rp.json));
    assert.equal((await http("GET", "/auth/me", { headers: bearer(s.access_token) })).status, 401);
    assert.equal((await refreshMobile(s.refresh_token)).status, 401);

    const admin = await person("admin", { role: "super_admin", password_hash: await hashPassword("Admin-password-long-1") });
    const adminToken = (await http("POST", "/auth/login", { body: { email: admin.email, password: "Admin-password-long-1" }, headers: MOBILE })).json.access_token;
    const target = await person("suspend", { role: "responder" });
    const ts = await mobileLogin(target);
    const susp = await http("POST", "/functions/adminSetSuspended", { body: { user_id: target.id, suspended: true }, headers: bearer(adminToken) });
    assert.equal(susp.status, 200, JSON.stringify(susp.json));
    assert.equal((await http("GET", "/auth/me", { headers: bearer(ts.access_token) })).status, 401);
    assert.equal((await refreshMobile(ts.refresh_token)).status, 401);
    const blocked = await http("POST", "/auth/login", { body: { email: target.email, password: PASSWORD }, headers: MOBILE });
    assert.equal(blocked.status, 403, "suspended accounts cannot sign in");

    const promoted = await person("promoted");
    const ps = await mobileLogin(promoted);
    const codeValue = `T${tag}`.toUpperCase();
    const ac = await prisma.accessCode.create({ data: { code: codeValue, role: "responder", is_active: true, max_uses: 1, uses: 0, created_by: admin.email } });
    const red = await http("POST", "/functions/redeemAccessCode", { body: { code: codeValue }, headers: bearer(ps.access_token) });
    assert.equal(red.status, 200, JSON.stringify(red.json));
    await prisma.accessCode.delete({ where: { id: ac.id } });
    assert.equal((await http("GET", "/auth/me", { headers: bearer(ps.access_token) })).status, 401, "signs in again to get staff session limits");

    const gone = await person("deleted");
    const gs = await mobileLogin(gone);
    const del = await http("DELETE", "/auth/me", { body: { password: PASSWORD }, headers: { ...MOBILE, ...bearer(gs.access_token) } });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    assert.equal((await refreshMobile(gs.refresh_token)).status, 401);
    assert.equal(await sys(() => prisma.authSession.count({ where: { user_id: gone.id } })), 0, "sessions removed with the account");
  });

  await t.test("browser requests need the CSRF token and an allowed origin", async () => {
    const u = await person("csrf");
    const b = browser();
    await b.req("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    const patch = (opts) => b.req("PATCH", "/auth/me", { body: { full_name: "Changed" }, ...opts });
    assert.equal((await patch({ withCsrf: false })).status, 403, "no CSRF token");
    assert.equal((await patch({ csrfValue: "forged-value" })).status, 403, "wrong CSRF token");
    const other = await mobileLogin(await person("csrf2"));
    const otherCsrf = (await http("POST", "/auth/refresh", { body: { refresh_token: other.refresh_token }, headers: MOBILE })).json; // phone: no CSRF
    assert.equal(otherCsrf.csrf_token, undefined, "phones are not given CSRF tokens");
    assert.equal((await patch({ origin: "https://evil.example" })).status, 403, "other sites are refused");
    assert.equal((await patch()).status, 200, "the real page works");
    assert.equal((await b.req("GET", "/auth/me", { withCsrf: false })).status, 200, "reads need no CSRF token");
    // A Bearer request (the phone) needs no CSRF token.
    const m = await mobileLogin(u);
    assert.equal((await http("PATCH", "/auth/me", { body: { full_name: "Phone" }, headers: bearer(m.access_token) })).status, 200);
  });

  await t.test("browser refresh rotates cookies and needs the CSRF token", async () => {
    const u = await person("webrefresh");
    const b = browser();
    await b.req("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    const oldRt = b.jar.get("beka_rt");
    const noCsrf = await b.req("POST", "/auth/refresh", { body: {}, withCsrf: false });
    assert.equal(noCsrf.status, 403, "a cross-site refresh is refused");
    assert.equal(b.jar.get("beka_rt"), oldRt, "and did not use up the refresh token");
    const ok = await b.req("POST", "/auth/refresh", { body: {} });
    assert.equal(ok.status, 200);
    assert.notEqual(b.jar.get("beka_rt"), oldRt, "new refresh cookie");
    assert.equal(ok.json.refresh_token, undefined);
    assert.equal((await b.req("GET", "/auth/me")).status, 200);
    const out = await b.req("POST", "/auth/logout", { body: {} });
    assert.equal(out.status, 200);
    assert.ok(out.cookies.some((c) => c.startsWith("beka_at=;")), "cookies cleared");
    assert.equal((await b.req("GET", "/auth/me")).status, 401);
  });

  await t.test("CORS allows credentials only for listed origins", async () => {
    const pre = (origin) => fetch(`${base}/auth/me`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "x-csrf-token" } });
    const good = await pre("https://app.test");
    assert.equal(good.headers.get("access-control-allow-origin"), "https://app.test");
    assert.equal(good.headers.get("access-control-allow-credentials"), "true");
    const bad = await pre("https://evil.example");
    assert.equal(bad.headers.get("access-control-allow-origin"), null);
  });

  await t.test("passwords: Argon2id, old hashes upgraded, generic errors, validation", async () => {
    const reg = await http("POST", "/auth/register", { body: { email: mail("argon"), password: "A-good-new-password-5", accept_terms: true }, headers: MOBILE });
    made.push(mail("argon"));
    assert.equal(reg.status, 201);
    assert.ok(reg.json.access_token && reg.json.refresh_token, "new accounts are signed in");
    const fresh = await prisma.user.findUnique({ where: { email: mail("argon") } });
    assert.match(fresh.password_hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const legacy = await person("legacy", { password_hash: bcrypt.hashSync(PASSWORD, 4) });
    assert.equal((await http("POST", "/auth/login", { body: { email: legacy.email, password: PASSWORD }, headers: MOBILE })).status, 200, "old bcrypt passwords still work");
    assert.match((await prisma.user.findUnique({ where: { id: legacy.id } })).password_hash, /^\$argon2id\$/, "and are upgraded on sign-in");
    const wrong = await http("POST", "/auth/login", { body: { email: legacy.email, password: "Not-the-password-1" } });
    const unknown = await http("POST", "/auth/login", { body: { email: mail("nobody"), password: "Not-the-password-1" } });
    assert.equal(wrong.status, 401); assert.equal(unknown.status, 401);
    assert.equal(wrong.json.message, unknown.json.message, "same answer for unknown email and wrong password");
    for (const body of [{ email: "not-an-email", password: "x" }, { email: legacy.email }, { email: legacy.email, password: "x".repeat(2000) }, { email: ["a"], password: "x" }]) {
      const r = await http("POST", "/auth/login", { body });
      assert.equal(r.status, 400, `rejected: ${JSON.stringify(body).slice(0, 40)}`);
      assert.equal(r.json.code, "invalid_request");
    }
  });

  await t.test("signing keys rotate without signing everyone out", () => {
    const here = fileURLToPath(new URL("../src/lib/tokens.js", import.meta.url));
    const run = (env, code) => execFileSync(process.execPath, ["--input-type=module", "-e", `const t = await import(${JSON.stringify(here)}); ${code}`], { env: { ...process.env, ...env } }).toString().trim();
    const OLD = "rotation-old-secret-7c1e9a4b2d8f6e3a5c0b9d7f1e4a8c2b";
    const NEW = "rotation-new-secret-3e8b1d6a9c4f2e7b0a5d8c1f6e9b4a2d";
    const token = run({ JWT_SECRET: OLD }, `console.log((await t.signAccessToken({ userId: "u", sessionId: "s" })).token)`);
    const hash = run({ JWT_SECRET: OLD }, `console.log(t.hashRefreshToken("abc"))`);
    assert.equal(run({ JWT_SECRET: NEW, JWT_SECRET_PREVIOUS: OLD }, `console.log((await t.verifyAccessToken(${JSON.stringify(token)})).sub)`), "u", "old tokens verify during rotation");
    assert.equal(run({ JWT_SECRET: NEW, JWT_SECRET_PREVIOUS: OLD }, `console.log(t.refreshTokenHashes("abc").includes(${JSON.stringify(hash)}))`), "true", "old refresh tokens are still found");
    assert.equal(run({ JWT_SECRET: NEW }, `try { await t.verifyAccessToken(${JSON.stringify(token)}); console.log("accepted") } catch { console.log("refused") }`), "refused", "and stop once the old key is removed");
  });
});
