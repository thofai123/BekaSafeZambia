// Access-control tests against a real PostgreSQL database.
//
// They sign in real users of every role through real tokens and try to reach data they
// must not reach. Run with a throwaway database that has the migrations applied:
//
//   TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/beka_test npm run test:security
//
// The tests create and then delete their own rows. They only ever use TEST_DATABASE_URL and
// refuse to run when it is the same database as DATABASE_URL, so they can never touch live data.
// Without TEST_DATABASE_URL they are skipped.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-0123456789";
process.env.ADMIN_MFA = "off";
delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY; delete process.env.AFRICALA_API_TOKEN;
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "beka-sec-"));
process.env.UPLOAD_DIR = uploadDir;

const testDb = process.env.TEST_DATABASE_URL;
const sameAsLive = !!testDb && testDb === process.env.DATABASE_URL;
if (sameAsLive) console.error("TEST_DATABASE_URL must not be the live DATABASE_URL. Skipping.");
if (testDb && !sameAsLive) process.env.DATABASE_URL = testDb;
const { prisma } = await import("../src/db.js");
let dbReady = !!testDb && !sameAsLive;
if (dbReady) { try { await prisma.$queryRaw`SELECT 1`; } catch { dbReady = false; } }

const { signFileLink } = await import("../src/auth.js");
const { createSession, SESSION_POLICY } = await import("../src/lib/sessions.js");
const { runWithContext, contextFor } = await import("../src/db.js");
const { buildApp } = await import("../src/app.js");

const tag = crypto.randomBytes(4).toString("hex");
const mail = (n) => `${n}-${tag}@sec.test`;

test("access control holds for every role", { skip: !dbReady && "set TEST_DATABASE_URL to a throwaway database to run these" }, async (t) => {
  // ---------- app ----------
  // The real application (same middleware, headers, database context and routes as production).
  const server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  // ---------- data ----------
  const vsu = await prisma.department.create({ data: { code: `VSU${tag}`, name: "VSU test", handles: [] } });
  const child = await prisma.department.create({ data: { code: `CH${tag}`, name: "Child test", handles: [] } });
  const user = (name, data) => prisma.user.create({ data: { email: mail(name), email_verified: true, ...data } });
  const U = {
    super: await user("super", { role: "super_admin" }),
    vsuAdmin: await user("vsuadmin", { role: "admin", department_id: vsu.id }),
    childAdmin: await user("childadmin", { role: "admin", department_id: child.id }),
    vsuResp: await user("vsuresp", { role: "responder", department_id: vsu.id }),
    childResp: await user("childresp", { role: "responder", department_id: child.id }),
    alice: await user("alice", { role: "survivor", location_lat: -15.4, location_lng: 28.3 }),
    bob: await user("bob", { role: "survivor", location_lat: -15.5, location_lng: 28.2 }),
    carol: await user("carol", { role: "survivor" }),
  };
  const caseVsu = await prisma.case.create({ data: { incident_type: "physical_violence", description: "vsu case", department_id: vsu.id, created_by: U.alice.email, reporter_email: U.alice.email } });
  const caseChild = await prisma.case.create({ data: { incident_type: "physical_violence", description: "child case", department_id: child.id, created_by: U.bob.email, reporter_email: U.bob.email } });
  const caseAnon = await prisma.case.create({ data: { incident_type: "physical_violence", description: "anonymous", department_id: vsu.id, created_by: U.carol.email, is_anonymous: true } });
  const note = await prisma.incidentLog.create({ data: { what_happened: "my private note", when_date: "2026-12-01", where_location: "home", created_by: U.alice.email } });
  const contact = await prisma.emergencyContact.create({ data: { name: "Mum", phone: "+260970000000", created_by: U.alice.email } });
  const update = await prisma.caseUpdate.create({ data: { case_id: caseVsu.id, update_type: "note", note: "timeline", created_by: U.vsuResp.email } });
  const alertChild = await prisma.panicAlert.create({ data: { status: "triggered", linked_case_id: caseChild.id, created_by: U.bob.email } });
  const msg = await prisma.message.create({ data: { case_id: caseVsu.id, message: "hello", sender_name: "Alice", sender_role: "survivor", created_by: U.alice.email } });
  const bobEvidence = await prisma.evidenceVault.create({ data: { file_name: "photo.jpg", file_type: "photo", file_url: "/uploads/x.jpg", created_by: U.bob.email } });

  t.after(async () => {
    server.close();
    fs.rmSync(uploadDir, { recursive: true, force: true });
    const emails = Object.values(U).map((u) => u.email);
    const caseIds = [caseVsu.id, caseChild.id, caseAnon.id];
    await prisma.notification.deleteMany({ where: { recipient_email: { in: emails } } });
    await prisma.message.deleteMany({ where: { case_id: { in: caseIds } } });
    await prisma.caseUpdate.deleteMany({ where: { case_id: { in: caseIds } } });
    await prisma.panicAlert.deleteMany({ where: { created_by: { in: emails } } });
    await prisma.evidenceVault.deleteMany({ where: { created_by: { in: emails } } });
    await prisma.incidentLog.deleteMany({ where: { created_by: { in: emails } } });
    await prisma.emergencyContact.deleteMany({ where: { created_by: { in: emails } } });
    await prisma.auditLog.deleteMany({ where: { actor_email: { in: emails } } }).catch(() => {});
    await prisma.case.deleteMany({ where: { OR: [{ id: { in: caseIds } }, { created_by: { in: emails } }] } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.department.deleteMany({ where: { id: { in: [vsu.id, child.id] } } });
    await prisma.$disconnect();
  });

  // Each person signs in once through a real server session (as the phone app does).
  const sessions = new Map();
  const tokenFor = async (u) => {
    if (!sessions.has(u.id)) sessions.set(u.id, (await createSession(u, { client: "mobile" })).access_token);
    return sessions.get(u.id);
  };
  const call = async (who, method, url, body) => {
    const headers = { "content-type": "application/json" };
    if (who) headers.authorization = `Bearer ${typeof who === "string" ? who : await tokenFor(who)}`;
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, json, headers: r.headers };
  };
  const ids = (r) => (Array.isArray(r.json) ? r.json.map((x) => x.id) : []);
  // Denied: 403 when the API refuses, 404 when the database hides the record altogether.
  const denied = (r, msg) => assert.ok([403, 404].includes(r.status), `${msg || "expected denial"} (got ${r.status})`);

  await t.test("private survivor records are invisible to every staff role", async () => {
    for (const who of [U.super, U.vsuAdmin, U.vsuResp]) {
      assert.ok(!ids(await call(who, "GET", "/entities/IncidentLog")).includes(note.id), `${who.role} must not list incident notes`);
      assert.ok(!ids(await call(who, "GET", "/entities/EmergencyContact")).includes(contact.id), `${who.role} must not list emergency contacts`);
      assert.equal((await call(who, "GET", `/entities/IncidentLog/${note.id}`)).status, 404);
    }
    assert.ok(ids(await call(U.alice, "GET", "/entities/IncidentLog")).includes(note.id), "the owner still sees her note");
  });

  await t.test("staff cannot read private records by updating them, nor change or delete them", async () => {
    for (const who of [U.super, U.vsuAdmin, U.childAdmin]) {
      const r = await call(who, "PUT", `/entities/IncidentLog/${note.id}`, {});
      denied(r, `${who.role} PUT IncidentLog`);
      assert.equal(r.json?.what_happened, undefined, "no content leaks in the response");
      denied(await call(who, "DELETE", `/entities/EmergencyContact/${contact.id}`));
      denied(await call(who, "DELETE", `/entities/EvidenceVault/${bobEvidence.id}`));
      denied(await call(who, "PUT", `/entities/Message/${msg.id}`, { message: "tampered" }));
    }
    assert.equal((await call(U.alice, "PUT", `/entities/Message/${msg.id}`, { message: "edited by me" })).status, 200);
  });

  await t.test("case timelines and alerts follow the department", async () => {
    assert.equal((await call(U.childAdmin, "PUT", `/entities/CaseUpdate/${update.id}`, { note: "x" })).status, 403);
    assert.equal((await call(U.childResp, "PUT", `/entities/CaseUpdate/${update.id}`, { note: "x" })).status, 403);
    assert.equal((await call(U.vsuAdmin, "PUT", `/entities/CaseUpdate/${update.id}`, { note: "fixed typo" })).status, 200);
    assert.equal((await call(U.childResp, "POST", "/entities/CaseUpdate", { case_id: caseVsu.id, update_type: "note", note: "x" })).status, 403);
    assert.equal((await call(U.vsuResp, "POST", "/entities/CaseUpdate", { case_id: caseVsu.id, update_type: "note", note: "ok" })).status, 201);
    assert.equal((await call(U.vsuResp, "POST", "/entities/CaseUpdate", { update_type: "note", note: "no case" })).status, 400);
    assert.ok(!ids(await call(U.vsuResp, "GET", "/entities/PanicAlert")).includes(alertChild.id), "VSU responder must not see Child Protection alerts");
    assert.ok(ids(await call(U.childResp, "GET", "/entities/PanicAlert")).includes(alertChild.id));
    denied(await call(U.vsuResp, "PUT", `/entities/PanicAlert/${alertChild.id}`, { status: "acknowledged" }));
    denied(await call(U.vsuResp, "PUT", `/entities/Case/${caseChild.id}`, { status: "in_progress" }), "responder cannot edit another department's unassigned case");
  });

  await t.test("department staff see their own department's cases", async () => {
    const vsuCases = ids(await call(U.vsuAdmin, "GET", "/entities/Case"));
    assert.ok(vsuCases.includes(caseVsu.id));
    assert.ok(!vsuCases.includes(caseChild.id));
    assert.ok(ids(await call(U.vsuResp, "GET", "/entities/Case")).includes(caseVsu.id));
  });

  await t.test("evidence cannot be moved onto someone else's case", async () => {
    assert.equal((await call(U.bob, "PUT", `/entities/EvidenceVault/${bobEvidence.id}`, { case_id: caseVsu.id })).status, 403);
    assert.equal((await call(U.bob, "PUT", `/entities/EvidenceVault/${bobEvidence.id}`, { case_id: caseChild.id })).status, 200);
  });

  await t.test("admins list only their department's staff and its non-anonymous reporters, never locations", async () => {
    const r = await call(U.vsuAdmin, "GET", "/entities/User?limit=200");
    const emails = r.json.map((u) => u.email);
    assert.ok(emails.includes(U.alice.email), "reporter of a VSU case is listed");
    assert.ok(emails.includes(U.vsuResp.email));
    assert.ok(!emails.includes(U.bob.email), "Child Protection reporter is hidden");
    assert.ok(!emails.includes(U.carol.email), "anonymous reporter is never revealed");
    assert.ok(!emails.includes(U.childResp.email));
    for (const u of r.json.filter((x) => x.email !== U.vsuAdmin.email)) {
      assert.equal(u.location_lat, undefined, `location of ${u.email} must not be listed`);
      assert.equal(u.password_hash, undefined);
    }
    const me = await call(U.alice, "GET", "/auth/me");
    assert.equal(me.json.location_lat, -15.4, "people still see their own location");
  });

  await t.test("server functions enforce department and role", async () => {
    denied(await call(U.childAdmin, "POST", "/functions/aiCaseAssist", { case_id: caseVsu.id }));
    assert.equal((await call(U.vsuResp, "POST", "/functions/sendAlertSMS", { phone: "0970000000", message: "hi" })).status, 403);
  });

  await t.test("file links and sign-in tokens cannot stand in for each other", async () => {
    const fileToken = await signFileLink("0".repeat(32) + ".jpg");
    assert.equal((await call(fileToken, "GET", "/auth/me")).status, 401);
    const file = crypto.randomBytes(16).toString("hex") + ".pdf";
    fs.writeFileSync(path.join(uploadDir, file), "%PDF-1.4\n");
    fs.writeFileSync(path.join(uploadDir, `${file}.meta.json`), JSON.stringify({ owner: U.alice.email }));
    const asSig = await fetch(`${base}/uploads/${file}?sig=${encodeURIComponent(await tokenFor(U.alice))}`);
    assert.equal(asSig.status, 401, "a sign-in token is not a file link");
    const own = await call(U.alice, "GET", `/uploads/${file}`);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get("content-disposition"), "attachment", "documents download instead of opening");
    assert.match(own.headers.get("content-security-policy"), /sandbox/);
    assert.equal((await call(U.vsuAdmin, "GET", `/uploads/${file}`)).status, 401, "a private file is not open to admins");
  });

  await t.test("reports only attach the reporter's own uploads", async () => {
    const mine = crypto.randomBytes(16).toString("hex") + ".jpg";
    const theirs = crypto.randomBytes(16).toString("hex") + ".jpg";
    fs.writeFileSync(path.join(uploadDir, `${mine}.meta.json`), JSON.stringify({ owner: U.alice.email }));
    fs.writeFileSync(path.join(uploadDir, `${theirs}.meta.json`), JSON.stringify({ owner: U.bob.email }));
    const r = await call(U.alice, "POST", "/functions/submitReport", {
      incident_type: "emotional_abuse", description: "test", attachments: [`/uploads/${mine}`, `/uploads/${theirs}`, "https://evil.example/x.jpg"],
    });
    assert.equal(r.status, 200);
    const saved = await prisma.case.findUnique({ where: { id: r.json.case_id } });
    assert.deepEqual(saved.attachments, [`/uploads/${mine}`]);
  });

  await t.test("filters ignore operators and injection attempts", async () => {
    const q = (where) => `/entities/Case/filter?where=${encodeURIComponent(JSON.stringify(where))}`;
    // Operators other than $in are dropped, so a survivor can never widen her own scope.
    const onlyAlice = (r) => r.json.every((c) => c.created_by === U.alice.email || c.reporter_email === U.alice.email);
    for (const where of [{ created_by: { not: U.alice.email } }, { OR: [{ created_by: U.bob.email }] }, { created_by: { $in: [U.bob.email, U.alice.email] } }]) {
      const r = await call(U.alice, "GET", q(where));
      assert.equal(r.status, 200);
      assert.ok(onlyAlice(r) && !ids(r).includes(caseChild.id), `scope held for ${JSON.stringify(where)}`);
    }
    assert.deepEqual(ids(await call(U.alice, "GET", q({ description: "' OR 1=1 --" }))), [], "SQL text is just a value");
    assert.equal((await call(U.alice, "GET", "/entities/Case/filter?where=%7Bbroken")).status, 200);
    assert.equal((await call(U.alice, "GET", "/entities/Case?sort=password_hash")).status, 200, "unknown sort fields fall back safely");
  });

  await t.test("repeated wrong passwords lock the account for a while", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await call(null, "POST", "/auth/login", { email: U.carol.email, password: "wrong-password" })).status);
    assert.equal(statuses[0], 401);
    assert.equal(statuses.at(-1), 429);
  });

  await t.test("the database itself enforces the same rules (row-level security)", async () => {
    const as = (u, fn) => runWithContext(contextFor(u), fn);
    // Private notes: only the owner, even when asked directly through the database.
    assert.deepEqual((await as(U.vsuAdmin, () => prisma.incidentLog.findMany({ where: { id: note.id } }))), []);
    assert.deepEqual((await as(U.super, () => prisma.incidentLog.findMany({ where: { id: note.id } }))), []);
    assert.equal((await as(U.alice, () => prisma.incidentLog.findMany({ where: { id: note.id } }))).length, 1);
    assert.equal((await as(U.vsuAdmin, () => prisma.incidentLog.updateMany({ where: { id: note.id }, data: { what_happened: "x" } }))).count, 0);
    assert.equal((await as(U.vsuAdmin, () => prisma.emergencyContact.deleteMany({ where: { id: contact.id } }))).count, 0);
    // Cases: department and reporter only.
    const seen = async (u) => (await as(u, () => prisma.case.findMany({ where: { id: { in: [caseVsu.id, caseChild.id] } }, select: { id: true } }))).map((c) => c.id).sort();
    assert.deepEqual(await seen(U.childAdmin), [caseChild.id]);
    assert.deepEqual(await seen(U.vsuResp), [caseVsu.id]);
    assert.deepEqual(await seen(U.alice), [caseVsu.id]);
    assert.deepEqual(await seen(null), [], "anonymous requests see no cases");
    assert.equal((await as(U.childResp, () => prisma.case.updateMany({ where: { id: caseVsu.id }, data: { status: "closed" } }))).count, 0);
    await assert.rejects(as(U.vsuResp, () => prisma.case.update({ where: { id: caseVsu.id }, data: { department_id: child.id } })), "a responder cannot move a case out of the department");
    // Audit trail: append-only, readable only by a super admin.
    await as(U.vsuAdmin, () => prisma.auditLog.createMany({ data: [{ action_type: "test", entity_type: "Test", entity_id: tag, timestamp: new Date().toISOString(), actor_email: U.vsuAdmin.email }] }));
    const entry = await prisma.auditLog.findFirst({ where: { entity_id: tag } });
    assert.ok(entry, "an admin can add to the audit trail");
    assert.deepEqual(await as(U.vsuAdmin, () => prisma.auditLog.findMany({ where: { id: entry.id } })), []);
    assert.equal((await as(U.super, () => prisma.auditLog.findMany({ where: { id: entry.id } }))).length, 1);
    assert.equal((await as(U.super, () => prisma.auditLog.updateMany({ where: { id: entry.id }, data: { action_type: "edited" } }))).count, 0, "even a super admin cannot edit the audit trail");
    assert.equal((await prisma.auditLog.deleteMany({ where: { id: entry.id } })).count, 0, "nobody can delete audit entries, not even server code");
    // A connection that sets no context sees nothing.
    const bare = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('beka.role', '', true)`;
      return tx.incidentLog.count();
    });
    assert.equal(bare, 0);
  });

  await t.test("staff actions that write audit entries and notifications still work", async () => {
    const assign = await call(U.vsuAdmin, "POST", "/functions/adminAssignCase", { case_id: caseVsu.id, responder_email: U.vsuResp.email });
    assert.equal(assign.status, 200, JSON.stringify(assign.json));
    assert.equal((await prisma.case.findUnique({ where: { id: caseVsu.id } })).assigned_responder, U.vsuResp.email);
    assert.equal(await prisma.notification.count({ where: { recipient_email: U.vsuResp.email, related_case_id: caseVsu.id } }), 1);
    const status = await call(U.vsuResp, "POST", "/functions/updateCaseStatus", { case_id: caseVsu.id, status: "in_progress", note: "on my way" });
    assert.equal(status.status, 200, JSON.stringify(status.json));
    const note2 = await call(U.vsuResp, "POST", "/entities/Notification", { recipient_email: U.alice.email, title: "Update", body: "An officer is on the case", type: "case_update" });
    assert.equal(note2.status, 201);
    assert.ok(ids(await call(U.alice, "GET", "/entities/Notification")).includes(note2.json.id), "the survivor receives it");
    assert.ok(!ids(await call(U.vsuResp, "GET", "/entities/Notification")).includes(note2.json.id), "the officer cannot read her inbox");
    const transfer = await call(U.vsuAdmin, "POST", "/functions/adminTransferCase", { case_id: caseVsu.id, department_id: child.id });
    assert.equal(transfer.status, 200, JSON.stringify(transfer.json));
    assert.ok(await prisma.auditLog.count({ where: { related_case_id: caseVsu.id } }) >= 3, "assignment, status and transfer were audited");
    assert.ok(!ids(await call(U.vsuAdmin, "GET", "/entities/Case")).includes(caseVsu.id), "after the transfer VSU no longer sees it");
    assert.ok(ids(await call(U.childAdmin, "GET", "/entities/Case")).includes(caseVsu.id), "Child Protection now does");
  });

  await t.test("staff are alerted when a survivor presses HELP", async () => {
    const r = await call(U.alice, "POST", "/functions/triggerEmergency", { location_lat: -15.41, location_lng: 28.28 });
    assert.equal(r.status, 200);
    const c = await prisma.case.findUnique({ where: { id: r.json.case_id } });
    assert.equal(c.created_by, U.alice.email);
    const told = await prisma.notification.count({ where: { related_case_id: c.id } });
    assert.ok(told >= 2, `officers got in-app alerts (${told})`);
    await prisma.notification.deleteMany({ where: { related_case_id: c.id } });
  });

  await t.test("sign-in is hardened", async () => {
    const staff = await createSession(U.vsuResp, { client: "web" });
    const survivor = await createSession(U.alice, { client: "mobile" });
    const hours = (t) => (new Date(t.session_expires_at) - Date.now()) / 3600e3;
    assert.ok(hours(staff) <= 12.01, "staff sessions last at most 12 hours");
    assert.ok(hours(survivor) >= 24, "survivors stay signed in");
    assert.ok(SESSION_POLICY.staff.idleMs <= SESSION_POLICY.staff.maxMs, "idle limit fits inside the absolute limit");
    // Unknown email and wrong password take about as long as each other.
    const time = async (email) => { const t0 = performance.now(); await call(null, "POST", "/auth/login", { email, password: "Wrong-password-1" }); return performance.now() - t0; };
    const unknown = await time(`nobody-${tag}@sec.test`);
    const known = await time(U.bob.email);
    assert.ok(unknown > known * 0.5, `unknown email is not answered faster (${unknown.toFixed(0)} vs ${known.toFixed(0)} ms)`);
    // Common and short passwords are refused.
    assert.equal((await call(null, "POST", "/auth/register", { email: `weak-${tag}@sec.test`, password: "password123", accept_terms: true })).status, 400);
  });

  await t.test("profile updates are typed and bounded", async () => {
    assert.equal((await call(U.alice, "PATCH", "/auth/me", { notify_sms: "yes" })).status, 400);
    assert.equal((await call(U.alice, "PATCH", "/auth/me", { profile_picture: "javascript:alert(1)" })).status, 400);
    assert.equal((await call(U.alice, "PATCH", "/auth/me", { full_name: "x".repeat(500) })).status, 400);
    assert.equal((await call(U.alice, "PATCH", "/auth/me", { role: "super_admin" })).json.role, "survivor", "role cannot be self-assigned");
    const ok = await call(U.alice, "PATCH", "/auth/me", { full_name: "Alice M", notify_sms: false });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.full_name, "Alice M");
  });
});
