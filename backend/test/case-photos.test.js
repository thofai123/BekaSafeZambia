import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import sharp from "sharp";
import { prisma } from "../src/db.js";

test("case uploads enforce ownership, image type and staff scope", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beka-photos-"));
  process.env.UPLOAD_DIR = dir;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { default: router, canAccessFile } = await import("../src/routes/integrations.js");
  const owner = { email: "a@example.test", role: "survivor" };
  const other = { ...owner, email: "b@example.test" };
  const responder = { role: "responder", department_id: "unit", email: "staff@example.test" };
  const c = { id: "case", created_by: owner.email, department_id: "unit", assigned_responder: responder.email };
  const messages = [];
  prisma.case.findUnique = async () => c;
  prisma.message.create = async ({ data }) => { messages.push(data); return data; };
  const app = express();
  app.use((req, res, next) => { req.user = req.headers.other ? other : owner; next(); });
  app.use(router);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#123456" } }).png().toBuffer();
  async function upload(bytes, headers) {
    const body = new FormData();
    body.append("case_id", c.id);
    body.append("message", "caption");
    body.append("file", new Blob([bytes]), "image.png");
    return fetch("http://127.0.0.1:" + server.address().port + "/upload", { method: "POST", body, headers });
  }
  assert.equal((await upload(image, { other: "1" })).status, 403);
  assert.equal((await upload("%PDF-1.4 invalid image")).status, 415);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await upload(image)).status, 201);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].message, "caption");
  const file = path.basename(messages[0].photo_url);
  assert.equal(await canAccessFile(owner, file), true);
  assert.equal(await canAccessFile(other, file), false);
  assert.equal(await canAccessFile(responder, file), true);
  assert.equal(await canAccessFile({ ...responder, email: "someone@example.test" }, file), false);
  assert.equal(await canAccessFile({ ...responder, role: "admin", department_id: "elsewhere" }, file), false);
});
