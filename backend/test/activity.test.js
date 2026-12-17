// Staff activity (sign-ins, failed attempts, sign-outs, duty changes) and who may see it, against a
// real PostgreSQL database.
//
//   TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/beka_test npm run test:activity
//
// Same safety rules as auth.test.js: only TEST_DATABASE_URL is used, never the live database,
// and the accounts made here are deleted at the end. Skipped without TEST_DATABASE_URL.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "activity-test-5d2b8e1f4a7c0e3b6d9f2a5c8e1b4d7f0a3c6e9b";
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
const PASSWORD = "Activity-test-passphrase-3";
const MOBILE = { "X-BEKA-Client": "mobile", "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile" };

test("staff activity", { skip: !dbReady && "set TEST_DATABASE_URL to a throwaway database to run these" }, async (t) => {
  const server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  const madeIds = [];
  const deptA = await prisma.department.create({ data: { code: `AA${tag}`, name: "Activity A", handles: [] } });
  const deptB = await prisma.department.create({ data: { code: `AB${tag}`, name: "Activity B", handles: [] } });
  const person = async (name, data) => {
    const u = await prisma.user.create({ data: { email: `${name}-${tag}@activity.test`, email_verified: true, password_hash: await hashPassword(PASSWORD), created_by: "test", ...data } });
    madeIds.push(u.id);
    return u;
  };
  const superAdmin = await person("super", { role: "super_admin" });
  const adminA = await person("admina", { role: "admin", department_id: deptA.id });
  const respA = await person("respa", { role: "responder", department_id: deptA.id });
  const respB = await person("respb", { role: "responder", department_id: deptB.id });
  const phoneStaff = await person("phone", { role: "responder", department_id: deptA.id, login_phone: `+26097${crypto.randomInt(1000000, 9999999)}`, staff_status: "active" });
  const survivor = await person("survivor", { role: "survivor" });

  t.after(async () => {
    server.close();
    await prisma.auditLog.deleteMany({ where: { entity_id: { in: madeIds } } }).catch(() => {});
    const users = await prisma.user.findMany({ where: { id: { in: madeIds } }, select: { email: true } });
    await prisma.twoFactorCode.deleteMany({ where: { user_email: { in: users.map((u) => u.email) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: madeIds } } });
    await prisma.department.deleteMany({ where: { id: { in: [deptA.id, deptB.id] } } }).catch(() => {});
    await prisma.$disconnect();
  });

  const http = async (method, url, { body, headers = {} } = {}) => {
    const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...MOBILE, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, json };
  };
  const bearer = (token) => ({ authorization: `Bearer ${token}` });
  const login = async (u, password = PASSWORD) => http("POST", "/auth/login", { body: { email: u.email, password } });
  const events = (u, action) => prisma.auditLog.findMany({ where: { entity_type: "User", entity_id: u.id, ...(action ? { action_type: action } : {}) }, orderBy: { created_date: "asc" } });
  const knownCode = async (email, purpose) => {
    const row = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: purpose }, orderBy: { created_date: "desc" } });
    await prisma.twoFactorCode.update({ where: { id: row.id }, data: { code_hash: await hashPassword("123456") } });
    return "123456";
  };

  const tokens = {};
  await t.test("a staff sign-in is recorded with how and where; a survivor's is not", async () => {
    for (const [k, u] of Object.entries({ superAdmin, adminA, respA, respB })) {
      const r = await login(u);
      assert.equal(r.status, 200);
      tokens[k] = r.json.access_token;
    }
    const [e] = await events(respA, "sign_in");
    assert.ok(e, "the sign-in is in the log");
    assert.equal(e.actor_id, respA.id);
    assert.equal(e.new_value.method, "password");
    assert.equal(e.new_value.client, "mobile");
    assert.equal(e.new_value.device, "Chrome on Android");
    assert.equal((await login(survivor)).status, 200);
    assert.equal((await events(survivor)).length, 0, "survivors are not tracked");
  });

  await t.test("a wrong password on a staff account is recorded, without naming anyone as the actor", async () => {
    assert.equal((await login(respA, "not-the-password-123")).status, 401);
    const failed = await events(respA, "sign_in_failed");
    assert.equal(failed.length, 1);
    assert.equal(failed[0].actor_id, null);
    assert.equal(failed[0].new_value.reason, "wrong_password");
    const before = await prisma.auditLog.count({ where: { action_type: "sign_in_failed" } });
    await http("POST", "/auth/login", { body: { email: `nobody-${tag}@activity.test`, password: "whatever-password-1" } });
    assert.equal(await prisma.auditLog.count({ where: { action_type: "sign_in_failed" } }), before, "unknown emails are not logged");
  });

  await t.test("going off and on duty is recorded only when it changes", async () => {
    await http("PATCH", "/auth/me", { body: { is_available: false }, headers: bearer(tokens.respA) });
    await http("PATCH", "/auth/me", { body: { is_available: false }, headers: bearer(tokens.respA) });
    await http("PATCH", "/auth/me", { body: { is_available: true }, headers: bearer(tokens.respA) });
    await http("PATCH", "/auth/me", { body: { is_available: false }, headers: bearer(tokens.respA) });
    const duty = (await events(respA)).filter((e) => e.action_type.startsWith("duty_")).map((e) => e.action_type);
    assert.deepEqual(duty, ["duty_off", "duty_on", "duty_off"]);
  });

  await t.test("phone sign-in and a wrong SMS code are recorded", async () => {
    let r = await http("POST", "/auth/staff/login", { body: { phone: phoneStaff.login_phone, password: PASSWORD } });
    assert.equal(r.status, 200);
    r = await http("POST", "/auth/staff/login-code", { body: { phone: phoneStaff.login_phone, password: PASSWORD, code: "000000" } });
    assert.equal(r.status, 400);
    const code = await knownCode(phoneStaff.email, "staff-login");
    r = await http("POST", "/auth/staff/login-code", { body: { phone: phoneStaff.login_phone, password: PASSWORD, code } });
    assert.equal(r.status, 200);
    const log = (await events(phoneStaff)).map((e) => [e.action_type, e.new_value?.reason || e.new_value?.method]);
    assert.deepEqual(log, [["sign_in_failed", "wrong_code"], ["sign_in", "phone + SMS code"]]);
  });

  await t.test("signing out is recorded", async () => {
    const r = await login(respB);
    const out = await http("POST", "/auth/logout", { body: { refresh_token: r.json.refresh_token }, headers: bearer(r.json.access_token) });
    assert.equal(out.status, 200);
    assert.equal((await events(respB, "sign_out")).length, 1);
  });

  await t.test("a super admin sees everyone; a department admin sees only their department; responders see nobody", async () => {
    let r = await http("POST", "/functions/adminStaffActivity", { body: {}, headers: bearer(tokens.superAdmin) });
    assert.equal(r.status, 200);
    const all = Object.fromEntries(r.json.staff.map((s) => [s.id, s]));
    for (const u of [superAdmin, adminA, respA, respB, phoneStaff]) assert.ok(all[u.id], `super admin sees ${u.email}`);
    assert.equal(all[survivor.id], undefined, "survivors are not staff");
    assert.equal(all[respA.id].status, "online");
    assert.equal(all[respA.id].on_duty, false);
    assert.equal(all[respA.id].failed_sign_ins, 1);
    assert.ok(all[respA.id].sign_ins >= 1);
    assert.ok(all[respA.id].duty_changed_at);
    assert.equal(all[phoneStaff.id].contact, phoneStaff.email, "email staff show their email");

    r = await http("POST", "/functions/adminStaffActivity", { body: {}, headers: bearer(tokens.adminA) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.staff.map((s) => s.id).sort(), [adminA.id, respA.id, phoneStaff.id].sort());

    r = await http("POST", "/functions/adminStaffActivity", { body: {}, headers: bearer(tokens.respA) });
    assert.equal(r.status, 403);
  });

  await t.test("one person's log: allowed only within the admin's department; IP addresses only for the super admin", async () => {
    let r = await http("POST", "/functions/adminStaffActivityLog", { body: { user_id: respA.id }, headers: bearer(tokens.adminA) });
    assert.equal(r.status, 200);
    const actions = r.json.events.map((e) => e.action);
    for (const a of ["sign_in", "sign_in_failed", "duty_off", "duty_on"]) assert.ok(actions.includes(a), `includes ${a}`);
    assert.ok(r.json.events.every((e) => e.details.ip === undefined), "no IP addresses for a department admin");
    assert.ok(r.json.devices.length >= 1, "the devices signed in now are listed");

    assert.equal((await http("POST", "/functions/adminStaffActivityLog", { body: { user_id: respB.id }, headers: bearer(tokens.adminA) })).status, 403);
    assert.equal((await http("POST", "/functions/adminStaffActivityLog", { body: { user_id: superAdmin.id }, headers: bearer(tokens.adminA) })).status, 403);
    assert.equal((await http("POST", "/functions/adminStaffActivityLog", { body: { user_id: survivor.id }, headers: bearer(tokens.superAdmin) })).status, 403);

    r = await http("POST", "/functions/adminStaffActivityLog", { body: { user_id: respA.id }, headers: bearer(tokens.superAdmin) });
    assert.ok(r.json.events.some((e) => e.details.ip), "the super admin sees where sign-ins came from");
  });
});
