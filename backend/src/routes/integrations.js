import { caseInScope, isSuper } from "../lib/rbac.js";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import { fileTypeFromFile } from "file-type";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { requireAuth, signFileLink, verifyFileLink } from "../auth.js";
import { prisma } from "../db.js";
import { isAdmin, isStaff } from "../policies.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "..", "..", "uploads"));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || 8 * 1024 * 1024; // 8MB

// Allowed by detected content (magic bytes), never by the client's filename or mimetype.
const ALLOWED = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "audio/x-m4a": ".m4a",
  "audio/mp4": ".m4a",
  "audio/aac": ".m4a",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  // Temporary name with no user-controlled extension; renamed after the type check.
  filename: (_req, _file, cb) => cb(null, `${crypto.randomBytes(16).toString("hex")}.part`),
});

const upload = multer({ storage, limits: { fileSize: MAX_BYTES, files: 1 } });

function receiveFile(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    res.status(tooBig ? 413 : 400).json({
      message: tooBig ? `File too large (max ${Math.round(MAX_BYTES / 1024 / 1024)} MB).` : "Upload failed",
    });
  });
}

const router = express.Router();

// POST /integrations/upload  (multipart form-data, field "file") -> { file_url }
// Used by the Evidence Vault and incident report attachments.
router.post("/upload", requireAuth, receiveFile, async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "No file uploaded" });
  const tmpPath = req.file.path;
  let finalPath;
  try {
    const detected = await fileTypeFromFile(tmpPath);
    const ext = detected && ALLOWED[detected.mime];
    if (!ext) {
      fs.rmSync(tmpPath, { force: true });
      return res.status(415).json({ message: "Unsupported file. Use JPG, PNG, WebP, PDF or DOCX." });
    }
    const caseId = req.body.case_id;
    if (caseId !== undefined) {
      const c = typeof caseId === "string" && caseId && await prisma.case.findUnique({ where: { id: caseId } });
      if (!c || isStaff(req.user) || ![c.created_by, c.reporter_email].includes(req.user.email)) {
        fs.rmSync(tmpPath, { force: true });
        return res.status(403).json({ message: "Case unavailable" });
      }
      if (!detected.mime.startsWith("image/")) {
        fs.rmSync(tmpPath, { force: true });
        return res.status(415).json({ message: "Choose a JPG, PNG or WebP photo." });
      }
    }
    const id = path.basename(tmpPath, ".part");
    finalPath = path.join(UPLOAD_DIR, `${id}${ext}`);
    if (detected.mime.startsWith("image/")) {
      // Re-encode: applies EXIF rotation, then drops EXIF/GPS and any appended data.
      await sharp(tmpPath).rotate().toFile(finalPath);
      fs.rmSync(tmpPath, { force: true });
    } else {
      fs.renameSync(tmpPath, finalPath);
    }
    fs.writeFileSync(`${finalPath}.meta.json`, JSON.stringify({ caseId, owner: req.user.email, at: new Date().toISOString() }));
    const publicBase = process.env.PUBLIC_UPLOAD_BASE || "/uploads";
    if (caseId) {
      const message = await prisma.message.create({ data: {
        case_id: caseId, photo_url: `${publicBase}/${id}${ext}`, created_by: req.user.email,
        sender_name: "Survivor", sender_role: "survivor", message: String(req.body.message || "").trim(),
      } });
      return res.status(201).json(message);
    }
    res.json({
      file_url: `${publicBase}/${id}${ext}`,
      file_name: req.file.originalname,
      file_size_kb: Math.round(fs.statSync(finalPath).size / 1024),
      content_type: detected.mime,
    });
  } catch {
    fs.rmSync(tmpPath, { force: true });
    if (finalPath) { fs.rmSync(finalPath, { force: true }); fs.rmSync(`${finalPath}.meta.json`, { force: true }); }
    res.status(400).json({ message: "Could not process this file. Try a different one." });
  }
});

// The old open LLM proxy was removed: AI now runs only through the guarded /functions/aiChat and /functions/aiCaseAssist.
router.post("/llm", (_req, res) => res.status(410).json({ message: "Removed" }));

const FILE_RE = /^[a-f0-9]{32}\.(jpg|png|webp|pdf|docx|m4a)$/;

function metadataOf(file) {
  try { return JSON.parse(fs.readFileSync(path.join(UPLOAD_DIR, `${file}.meta.json`), "utf8")); } catch { return null; }
}

// Staff can open a file only through a case they can work on: evidence linked to the
// case, or a report attachment. Files that hang off no case stay private to their owner.
async function staffCanSee(user, file) {
  const publicBase = process.env.PUBLIC_UPLOAD_BASE || "/uploads";
  const ev = await prisma.evidenceVault.findFirst({ where: { file_url: { endsWith: `/${file}` } } });
  let c = ev?.case_id ? await prisma.case.findUnique({ where: { id: ev.case_id } }) : null;
  if (!c) c = await prisma.case.findFirst({ where: { attachments: { hasSome: [`/uploads/${file}`, `${publicBase}/${file}`] } } });
  if (!c) return false;
  if (isSuper(user)) return true;
  return caseInScope(user, c) && (isAdmin(user) || c.assigned_responder === user.email || c.assigned_responder == null);
}

export async function canAccessFile(user, file) {
  if (!user || !FILE_RE.test(file)) return false;
  const meta = metadataOf(file);
  if (meta?.caseId) {
    const c = await prisma.case.findUnique({ where: { id: meta.caseId } });
    if (!c) return false;
    if (!isStaff(user)) return meta.owner === user.email && [c.created_by, c.reporter_email].includes(user.email);
    return caseInScope(user, c) && (isAdmin(user) || c.assigned_responder === user.email);
  }
  if (meta?.owner === user.email) return true;
  return isStaff(user) ? staffCanSee(user, file) : false;
}

// A file URL from a report, accepted only if this person uploaded that file.
// Returns the normalised URL, or null.
export function ownedUploadUrl(url, email) {
  if (typeof url !== "string") return null;
  const file = path.basename(url.split("?")[0]);
  if (!FILE_RE.test(file)) return null;
  const meta = metadataOf(file);
  if (!meta || meta.owner !== email) return null;
  return `${process.env.PUBLIC_UPLOAD_BASE || "/uploads"}/${file}`;
}

// GET /uploads/:file  -> Bearer token or a short-lived signed link. Never public.
export async function serveUpload(req, res) {
  const file = req.params.file;
  if (!FILE_RE.test(file)) return res.status(404).end();
  const okSig = req.query.sig && (await verifyFileLink(String(req.query.sig), file));
  if (!okSig && !(await canAccessFile(req.user, file))) return res.status(401).json({ message: "Authentication required" });
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Uploaded files never run as a page: no scripts, no plugins, and documents download instead of opening inline.
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  if (!/\.(jpg|png|webp)$/.test(file)) res.setHeader("Content-Disposition", "attachment");
  res.sendFile(path.join(UPLOAD_DIR, file), (err) => { if (err && !res.headersSent) res.status(404).end(); });
}

// POST /integrations/file-link { file_url } -> { url } valid for 10 minutes
router.post("/file-link", requireAuth, async (req, res) => {
  const file = path.basename(String(req.body?.file_url || ""));
  if (!(await canAccessFile(req.user, file))) return res.status(403).json({ message: "Forbidden" });
  res.json({ url: `/uploads/${file}?sig=${encodeURIComponent(await signFileLink(file))}` });
});

export default router;
export { UPLOAD_DIR };
