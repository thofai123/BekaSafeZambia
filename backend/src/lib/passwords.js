// Password and one-time-code hashing.
//
// New hashes use Argon2id with the OWASP-recommended minimum (19 MiB memory, 2 passes, 1 lane).
// Hashes made before this change are bcrypt; they still verify, and a successful sign-in
// replaces them with Argon2id (see needsRehash).
import crypto from "node:crypto";
import argon2 from "argon2";
import bcrypt from "bcryptjs";

const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const MAX_INPUT = 1024; // longer input is refused before hashing (avoids slow-hash abuse)

export function hashPassword(plain) {
  return argon2.hash(String(plain), ARGON2_OPTIONS);
}

// A real Argon2id hash of a random value. Checking against it when an account does not exist
// makes a sign-in for an unknown email take as long as a wrong password.
let dummy;
const dummyHash = async () => (dummy ??= await argon2.hash(crypto.randomUUID(), ARGON2_OPTIONS));

/** Returns { ok, needsRehash }. Never throws on bad input. */
export async function verifyPassword(plain, hash) {
  if (typeof plain !== "string" || plain.length > MAX_INPUT || !hash) {
    await argon2.verify(await dummyHash(), typeof plain === "string" ? plain.slice(0, MAX_INPUT) : "").catch(() => false);
    return { ok: false, needsRehash: false };
  }
  if (hash.startsWith("$argon2")) {
    const ok = await argon2.verify(hash, plain).catch(() => false);
    return { ok, needsRehash: ok && argon2.needsRehash(hash, ARGON2_OPTIONS) };
  }
  if (/^\$2[aby]\$/.test(hash)) {
    const ok = await bcrypt.compare(plain, hash).catch(() => false);
    return { ok, needsRehash: ok };
  }
  return { ok: false, needsRehash: false };
}

export async function comparePassword(plain, hash) {
  return (await verifyPassword(plain, hash)).ok;
}
