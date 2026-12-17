// Staff phone registration, super admin approval and phone sign-in, against a real PostgreSQL
// database.
//
//   TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/beka_test npm run test:staff
//
// Same safety rules as auth.test.js: only TEST_DATABASE_URL is used, never the live database,
// and the accounts made here are deleted at the end. Skipped without TEST_DATABASE_URL.
// SMS and email are not configured in tests, so nothing is sent; each test replaces the stored
// code with a known one, the way a person would read it from the SMS.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "staff-test-7c1e9a4b2d8f5e3a6c0b9d7e4f1a8c5b2e9d6f3a";
process.env.ADMIN_MFA = "off";
process.env.CORS_ORIGINS = "https://app.test";
delete process.env.AFRICALA_API_TOKEN;
delete process.env.SMTP_HOST;

const testDb = process.env.TEST_DATABASE_URL;
const sameAsLive = !!testDb && testDb === process.env.DATABASE_URL;
if (testDb && !sameAsLive) process.env.DATABASE_URL = testDb;
const { prisma } = await import("../src/db.js");
let dbReady = !!testDb && !sameAsLive;
if (dbReady) { try { await prisma.$queryRaw`SELECT 1`; } catch { dbReady = false; } }

const { buildApp } = await import("../src/app.js");
const { hashPassword } = await import("../src/lib/passwords.js");

const tag = crypto.randomBytes(4).toString("hex");
const PASSWORD = "Station-duty-roster-42";
const NEW_PASSWORD = "Another-long-passphrase-7";
const MOBILE = { "X-BEKA-Client": "mobile" };
// Random Airtel-style numbers, in the forms people type them.
const number = () => `09${7}${crypto.randomInt(1000000, 9999999)}`;
const e164 = (local) => `+260${local.slice(1)}`;

test("staff phone registration and sign-in", { skip: !dbReady && "set TEST_DATABASE_URL to a throwaway database to run these" }, async (t) => {
  const server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  const madeIds = [];
  const dept = await prisma.department.create({ data: { code: `ST${tag}`, name: "Staff test department", handles: [] } });
  const person = async (name, data) => {
    const u = await prisma.user.create({ data: { email: `${name}-${tag}@staff.test`, email_verified: true, password_hash: await hashPassword(PASSWORD), created_by: "test", ...data } });
    madeIds.push(u.id);
    return u;
  };
  const superAdmin = await person("super", { role: "super_admin" });
  const deptAdmin = await person("deptadmin", { role: "admin", department_id: dept.id });
  const survivor = await person("survivor", { role: "survivor" });

  t.after(async () => {
    server.close();
    const users = await prisma.user.findMany({ where: { id: { in: madeIds } }, select: { email: true } });
    const emails = users.map((u) => u.email);
    await prisma.twoFactorCode.deleteMany({ where: { user_email: { in: emails } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { recipient_email: { in: emails } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: madeIds } } });
    await prisma.department.delete({ where: { id: dept.id } }).catch(() => {});
    await prisma.$disconnect();
  });

  const http = async (method, url, { body, headers = {} } = {}) => {
    const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...MOBILE, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, json };
  };
  const bearer = (token) => ({ authorization: `Bearer ${token}` });
  const emailLogin = async (u, password = PASSWORD) => (await http("POST", "/auth/login", { body: { email: u.email, password } })).json;
  const byPhone = (local) => prisma.user.findUnique({ where: { login_phone: e164(local) } });
  const remember = (u) => { madeIds.push(u.id); return u; };
  // Replace the newest live code of this kind with "123456", as if read from the SMS.
  const knownCode = async (email, purpose) => {
    const row = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: purpose }, orderBy: { created_date: "desc" } });
    assert.ok(row, `a ${purpose} code was issued`);
    await prisma.twoFactorCode.update({ where: { id: row.id }, data: { code_hash: await hashPassword("123456") } });
    return "123456";
  };
  const superToken = (await emailLogin(superAdmin)).access_token;
  const deptAdminToken = (await emailLogin(deptAdmin)).access_token;
  const review = (token, body) => http("POST", "/functions/adminReviewStaffRequest", { body, headers: bearer(token) });

  const officer = number();
  const declined = number();

  await t.test("registration checks the number, the password and the role", async () => {
    let r = await http("POST", "/auth/staff/register", { body: { full_name: "Bad Number", phone: "0211 123456", password: PASSWORD } });
    assert.equal(r.status, 400, "landlines are not mobile numbers");
    r = await http("POST", "/auth/staff/register", { body: { full_name: "Weak Password", phone: number(), password: "short1" } });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "weak_password");
  });

  await t.test("a registration starts unverified, with no permissions and no email address", async () => {
    const r = await http("POST", "/auth/staff/register", { body: { full_name: "Officer Mwanza", phone: officer.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3"), password: PASSWORD, requested_role: "responder", station: "Kabwata Police Station" } });
    assert.equal(r.status, 201);
    assert.equal(r.json.status, "phone_unverified");
    assert.match(r.json.phone_hint, /^\+260\s97\s•••\s\d{4}$/);
    const u = remember(await byPhone(officer));
    assert.equal(u.role, "user");
    assert.equal(u.staff_status, "phone_unverified");
    assert.equal(u.requested_station, "Kabwata Police Station");
    assert.match(u.email, /@staff\.beka\.invalid$/);
    assert.equal(u.phone_verified, false);
  });

  await t.test("nobody can sign in before the phone is verified", async () => {
    const r = await http("POST", "/auth/staff/login", { body: { phone: officer, password: PASSWORD } });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "phone_unverified");
  });

  await t.test("a wrong code is refused; the right one sends the registration for approval", async () => {
    const u = await byPhone(officer);
    const code = await knownCode(u.email, "staff-phone");
    let r = await http("POST", "/auth/staff/verify-phone", { body: { phone: officer, code: "000000" } });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "invalid_code");
    r = await http("POST", "/auth/staff/verify-phone", { body: { phone: officer, code } });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, "pending_approval");
    const after = await byPhone(officer);
    assert.equal(after.staff_status, "pending_approval");
    assert.equal(after.phone_verified, true);
    assert.equal(after.role, "user", "still no permissions");
    const note = await prisma.notification.findFirst({ where: { recipient_email: superAdmin.email, title: "Staff registration waiting for approval" } });
    assert.ok(note, "the super admin is told in the app");
    assert.match(note.body, /Officer Mwanza/);
    const logged = await prisma.auditLog.findFirst({ where: { action_type: "staff_registered", entity_id: after.id } });
    assert.ok(logged, "the registration is in the audit log");
  });

  await t.test("a pending registration can't sign in by phone or by its placeholder email", async () => {
    let r = await http("POST", "/auth/staff/login", { body: { phone: officer, password: PASSWORD } });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "staff_pending");
    const u = await byPhone(officer);
    r = await http("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "staff_pending");
  });

  await t.test("the same number can't register twice", async () => {
    const r = await http("POST", "/auth/staff/register", { body: { full_name: "Someone Else", phone: e164(officer), password: PASSWORD } });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "phone_taken");
  });

  await t.test("only a super admin sees and decides registrations", async () => {
    const id = (await byPhone(officer)).id;
    assert.equal((await http("POST", "/functions/adminListStaffRequests", { body: {}, headers: bearer(deptAdminToken) })).status, 403);
    assert.equal((await review(deptAdminToken, { user_id: id, decision: "approve", role: "responder", department_id: dept.id })).status, 403);
    const list = await http("POST", "/functions/adminListStaffRequests", { body: {}, headers: bearer(superToken) });
    assert.equal(list.status, 200);
    const row = list.json.requests.find((x) => x.id === id);
    assert.ok(row);
    assert.equal(row.login_phone, e164(officer));
    assert.equal(row.password_hash, undefined);
  });

  await t.test("approval needs a department, then makes the account a working staff account once", async () => {
    const id = (await byPhone(officer)).id;
    let r = await review(superToken, { user_id: id, decision: "approve", role: "responder" });
    assert.equal(r.status, 400, "no department chosen");
    r = await review(superToken, { user_id: id, decision: "approve", role: "responder", department_id: dept.id, note: "Checked with the station commander" });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, "active");
    const u = await byPhone(officer);
    assert.equal(u.role, "responder");
    assert.equal(u.staff_status, "active");
    assert.equal(u.department_id, dept.id);
    assert.equal(u.staff_reviewed_by, superAdmin.email);
    r = await review(superToken, { user_id: id, decision: "reject" });
    assert.equal(r.status, 409, "an approved registration can't be decided again");
    assert.ok(await prisma.auditLog.findFirst({ where: { action_type: "approve_staff", entity_id: id } }));
  });

  await t.test("an approved officer signs in with phone, password and the SMS code", async () => {
    let r = await http("POST", "/auth/staff/login", { body: { phone: officer, password: "wrong-password-123" } });
    assert.equal(r.status, 401);
    r = await http("POST", "/auth/staff/login", { body: { phone: officer, password: PASSWORD } });
    assert.equal(r.status, 200);
    assert.equal(r.json.mfa_required, true);
    assert.equal(r.json.access_token, undefined, "no session before the code");
    const u = await byPhone(officer);
    const code = await knownCode(u.email, "staff-login");
    r = await http("POST", "/auth/staff/login-code", { body: { phone: officer, password: PASSWORD, code: "999999" } });
    assert.equal(r.status, 400);
    r = await http("POST", "/auth/staff/login-code", { body: { phone: officer, password: PASSWORD, code } });
    assert.equal(r.status, 200);
    assert.ok(r.json.access_token && r.json.refresh_token);
    const me = await http("GET", "/auth/me", { headers: bearer(r.json.access_token) });
    assert.equal(me.status, 200);
    assert.equal(me.json.role, "responder");
    assert.equal(me.json.login_phone, e164(officer));
    r = await http("POST", "/auth/staff/login-code", { body: { phone: officer, password: PASSWORD, code } });
    assert.equal(r.status, 400, "a code works once");
  });

  await t.test("a declined registration can never sign in", async () => {
    let r = await http("POST", "/auth/staff/register", { body: { full_name: "Not Approved", phone: declined, password: PASSWORD, requested_role: "admin" } });
    assert.equal(r.status, 201);
    const u = remember(await byPhone(declined));
    await http("POST", "/auth/staff/verify-phone", { body: { phone: declined, code: await knownCode(u.email, "staff-phone") } });
    r = await review(superToken, { user_id: u.id, decision: "reject", note: "Not known at the station" });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, "rejected");
    assert.equal((await byPhone(declined)).role, "user");
    r = await http("POST", "/auth/staff/login", { body: { phone: declined, password: PASSWORD } });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "staff_rejected");
  });

  await t.test("a forgotten password is reset with an SMS code, and every device is signed out", async () => {
    const u = await byPhone(officer);
    const before = await prisma.authSession.count({ where: { user_id: u.id, revoked_at: null } });
    assert.ok(before > 0);
    let r = await http("POST", "/auth/staff/reset-password/request", { body: { phone: officer } });
    assert.equal(r.status, 200);
    const code = await knownCode(u.email, "password-reset");
    r = await http("POST", "/auth/staff/reset-password", { body: { phone: officer, code, new_password: "short" } });
    assert.equal(r.status, 400, "staff passwords need 12 characters");
    r = await http("POST", "/auth/staff/reset-password", { body: { phone: officer, code, new_password: NEW_PASSWORD } });
    assert.equal(r.status, 200);
    assert.equal(await prisma.authSession.count({ where: { user_id: u.id, revoked_at: null } }), 0);
    r = await http("POST", "/auth/staff/login", { body: { phone: officer, password: NEW_PASSWORD } });
    assert.equal(r.status, 200);
    assert.equal(r.json.mfa_required, true);
  });

  await t.test("existing staff add a phone to their account; a number belongs to one account", async () => {
    const own = number();
    const token = deptAdminToken;
    let r = await http("POST", "/auth/staff/link-phone/request", { body: { phone: officer }, headers: bearer(token) });
    assert.equal(r.status, 409, "the officer already uses that number");
    r = await http("POST", "/auth/staff/link-phone/request", { body: { phone: own }, headers: bearer(token) });
    assert.equal(r.status, 200);
    const code = await knownCode(deptAdmin.email, `link-phone:${e164(own)}`);
    r = await http("POST", "/auth/staff/link-phone/verify", { body: { phone: own, code }, headers: bearer(token) });
    assert.equal(r.status, 200);
    const u = await prisma.user.findUnique({ where: { id: deptAdmin.id } });
    assert.equal(u.login_phone, e164(own));
    assert.equal(u.staff_status, "active");
    r = await http("POST", "/auth/staff/login", { body: { phone: own, password: PASSWORD } });
    assert.equal(r.status, 200, "they can now sign in with the phone too");
  });

  await t.test("survivors can't link a staff phone, and access codes no longer work", async () => {
    const token = (await emailLogin(survivor)).access_token;
    let r = await http("POST", "/auth/staff/link-phone/request", { body: { phone: number() }, headers: bearer(token) });
    assert.equal(r.status, 403);
    r = await http("POST", "/functions/redeemAccessCode", { body: { code: "RSP-ANYTHING" }, headers: bearer(token) });
    assert.equal(r.status, 410);
    r = await http("POST", "/functions/adminCreateAccessCode", { body: {}, headers: bearer(superToken) });
    assert.equal(r.status, 410);
  });
});
