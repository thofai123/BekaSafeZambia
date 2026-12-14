import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "./db.js";

const isProd = process.env.NODE_ENV === "production";
let secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32 || /change-me|replace-with|secret123/i.test(secret)) {
  if (isProd) {
    console.error("FATAL: JWT_SECRET must be set (32+ characters) in production.");
    process.exit(1);
  }
  secret = "dev-only-secret-not-for-production-use-1234567890";
}
const JWT_SECRET = secret;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tv: user.token_version || 0, typ: "access" },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN, algorithm: "HS256" },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
}

// Short-lived signed links for evidence files (so <img> tags work without headers).
export function signFileLink(file, ttlSeconds = 600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  // typ keeps file links and sign-in tokens apart: neither can be used as the other.
  const sig = jwt.sign({ f: file, exp, typ: "file" }, JWT_SECRET, { algorithm: "HS256" });
  return sig;
}
export function verifyFileLink(sig, file) {
  try {
    const c = verifyToken(sig);
    return c.typ === "file" && c.f === file;
  } catch { return false; }
}

export async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}

export async function comparePassword(plain, hash) {
  if (!hash || typeof plain !== "string") return false;
  return bcrypt.compare(plain, hash);
}

/**
 * Attaches req.user if a valid Bearer token is present. The role is always read
 * from the database (not trusted from the token), so demoted, deleted or
 * password-reset users lose access immediately.
 */
export async function attachUser(req, _res, next) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme === "Bearer" && token) {
    try {
      const claims = verifyToken(token);
      // Only sign-in tokens (older ones carry no typ) can authenticate a request.
      if ((claims.typ && claims.typ !== "access") || typeof claims.sub !== "string") throw new Error("not an access token");
      const u = await prisma.user.findUnique({ where: { id: claims.sub } });
      if (u && !u.deleted_at && !u.suspended && (u.token_version || 0) === (claims.tv || 0)) {
        req.user = { sub: u.id, id: u.id, email: u.email, role: u.role, full_name: u.full_name, department_id: u.department_id ?? null };
      }
    } catch {
      // invalid/expired token -> anonymous
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ message: "Authentication required" });
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Authentication required" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: "Forbidden" });
    next();
  };
}
