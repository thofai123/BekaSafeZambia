// Tokens and keys.
//
// All signing and verification uses the `jose` library. Nothing here implements JWT encoding
// or cryptography by hand; keys for each purpose are derived from JWT_SECRET with HKDF
// (node:crypto), so one secret in .env yields separate keys for access tokens, file links,
// refresh-token hashes and CSRF tokens.
//
// Key rotation: set JWT_SECRET to the new value and JWT_SECRET_PREVIOUS to the old one.
// New tokens use the new key; tokens and refresh hashes made with the old key keep working
// until they expire. Remove JWT_SECRET_PREVIOUS after the longest session lifetime.
import crypto from "node:crypto";
import { SignJWT, jwtVerify, errors as joseErrors } from "jose";

const isProd = process.env.NODE_ENV === "production";
const WEAK = /change-me|replace-with|secret123|your-|example/i;

function primarySecret() {
  const s = process.env.JWT_SECRET;
  if (s && s.length >= 32 && !WEAK.test(s)) return s;
  if (isProd) {
    console.error("FATAL: JWT_SECRET must be set (32+ random characters) in production.");
    process.exit(1);
  }
  return "dev-only-secret-not-for-production-use-1234567890";
}

const derive = (secret, purpose) => new Uint8Array(crypto.hkdfSync("sha256", secret, "beka-auth-v1", purpose, 32));
const kidOf = (secret) => crypto.createHash("sha256").update(`kid:${secret}`).digest("base64url").slice(0, 16);

function keySet(secret) {
  return {
    kid: kidOf(secret),
    access: derive(secret, "access-token"),
    fileLink: derive(secret, "file-link"),
    refreshHash: Buffer.from(derive(secret, "refresh-token-hash")),
    csrf: Buffer.from(derive(secret, "csrf-token")),
  };
}

const KEYS = [keySet(primarySecret())];
if (process.env.JWT_SECRET_PREVIOUS && process.env.JWT_SECRET_PREVIOUS.length >= 32) KEYS.push(keySet(process.env.JWT_SECRET_PREVIOUS));
const CURRENT = KEYS[0];

function keyFor(kid, purpose) {
  const k = KEYS.find((x) => x.kid === kid);
  if (!k) throw new joseErrors.JWKSNoMatchingKey();
  return k[purpose];
}

export const ISSUER = process.env.AUTH_ISSUER || "beka-api";
export const AUDIENCE = process.env.AUTH_AUDIENCE || "beka-apps";
const FILE_AUDIENCE = "beka-files";

function seconds(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
export const ACCESS_TOKEN_TTL = seconds(process.env.ACCESS_TOKEN_TTL_SECONDS, 15 * 60);

// ---------------------------------------------------------------------------
// Access tokens: short-lived JWTs, minimal claims (who, which session).
// ---------------------------------------------------------------------------
export async function signAccessToken({ userId, sessionId }) {
  const jwt = await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "at+jwt", kid: CURRENT.kid })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL}s`)
    .setJti(crypto.randomUUID())
    .sign(CURRENT.access);
  return { token: jwt, expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL * 1000) };
}

/** Verifies signature, algorithm, type, issuer, audience and expiry. Throws if anything is wrong. */
export async function verifyAccessToken(token) {
  const { payload } = await jwtVerify(token, (header) => keyFor(header.kid, "access"), {
    algorithms: ["HS256"],
    issuer: ISSUER,
    audience: AUDIENCE,
    typ: "at+jwt",
    requiredClaims: ["sub", "sid", "jti", "iat", "exp"],
    clockTolerance: 5,
  });
  if (typeof payload.sub !== "string" || typeof payload.sid !== "string") throw new joseErrors.JWTClaimValidationFailed("bad claims", payload);
  return payload;
}

export const isExpiredError = (e) => e instanceof joseErrors.JWTExpired;

// ---------------------------------------------------------------------------
// File links: 10-minute signed URLs so <img> tags can show private evidence.
// ---------------------------------------------------------------------------
export async function signFileLink(file, ttlSeconds = 600) {
  return new SignJWT({ f: file })
    .setProtectedHeader({ alg: "HS256", typ: "file+jwt", kid: CURRENT.kid })
    .setIssuer(ISSUER)
    .setAudience(FILE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(CURRENT.fileLink);
}

export async function verifyFileLink(sig, file) {
  try {
    const { payload } = await jwtVerify(sig, (header) => keyFor(header.kid, "fileLink"), {
      algorithms: ["HS256"], issuer: ISSUER, audience: FILE_AUDIENCE, typ: "file+jwt",
    });
    return payload.f === file;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Refresh tokens: random and opaque. Only a keyed hash is stored.
// ---------------------------------------------------------------------------
export const newRefreshToken = () => crypto.randomBytes(32).toString("base64url");
const hmac = (key, value) => crypto.createHmac("sha256", key).update(value).digest("base64url");
export const hashRefreshToken = (raw) => hmac(CURRENT.refreshHash, raw);
// Every key's hash, so tokens issued before a key rotation are still found.
export const refreshTokenHashes = (raw) => KEYS.map((k) => hmac(k.refreshHash, raw));

// ---------------------------------------------------------------------------
// CSRF tokens: bound to the session (signed double-submit).
// ---------------------------------------------------------------------------
export const csrfTokenFor = (sessionId) => hmac(CURRENT.csrf, `csrf:${sessionId}`);

export function verifyCsrfToken(token, sessionId) {
  if (typeof token !== "string" || !sessionId) return false;
  const given = Buffer.from(token);
  return KEYS.some((k) => {
    const expected = Buffer.from(hmac(k.csrf, `csrf:${sessionId}`));
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
}
