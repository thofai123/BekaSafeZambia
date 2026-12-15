import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";

// One shared Prisma client for the whole process.
const base = new PrismaClient({
  // In production Prisma must not print errors itself: its messages quote the record being
  // saved (names, emails, descriptions). The app's error handler logs what failed instead.
  log: process.env.NODE_ENV === "production" ? [] : ["warn", "error"],
  errorFormat: process.env.NODE_ENV === "production" ? "minimal" : "pretty",
});

// ---------------------------------------------------------------------------
// Row-level security context
//
// PostgreSQL row-level security (migration 20261215000000_row_level_security) decides which
// rows of sensitive tables a query can see, from three settings: beka.role, beka.email and
// beka.dept. Every query sets them for its own transaction, so a pooled connection never
// carries one person's context into another request.
//
//   * During a request: the signed-in person (or "anon" when nobody is signed in).
//   * Trusted server logic (sign-in flows, staff alerts, background jobs, seeds): "system".
//   * No settings at all (someone connecting by hand): the database denies access.
// ---------------------------------------------------------------------------
const als = new AsyncLocalStorage();
export const SYSTEM = Object.freeze({ role: "system", email: "", dept: "" });

const currentContext = () => als.getStore()?.ctx || SYSTEM; // outside any request: background work

export function contextFor(user) {
  return user
    ? { role: String(user.role || "survivor"), email: String(user.email || ""), dept: String(user.department_id || "") }
    : { role: "anon", email: "", dept: "" };
}

const applyContext = (db, c) =>
  db.$executeRaw`SELECT set_config('beka.role', ${c.role}, true), set_config('beka.email', ${c.email}, true), set_config('beka.dept', ${c.dept}, true)`;

// Run fn with this database context (and everything it awaits). Prisma queries are lazy (they
// start when awaited), so a query returned unstarted is started here, inside the context.
export const runWithContext = (ctx, fn) =>
  als.run({ ctx, inTx: false }, () => {
    const result = fn();
    return result && typeof result.then === "function" ? result.then((value) => value) : result;
  });
// Run trusted server logic with full access. Use only after the code itself has checked permissions.
export const asSystem = (fn) => runWithContext(SYSTEM, fn);
// Express middleware: queries in this request run as the signed-in person.
export const requestContext = (req, _res, next) => runWithContext(contextFor(req.user), next);

const extended = base.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }) {
        // Inside an interactive transaction the context was set when it began.
        if (als.getStore()?.inTx) return query(args);
        const [, result] = await base.$transaction([applyContext(base, currentContext()), query(args)]);
        return result;
      },
    },
  },
});

async function transaction(arg, options) {
  if (typeof arg !== "function") {
    // A list of queries would run before any context could be set. Use an async callback instead.
    throw new Error("Use prisma.$transaction(async (tx) => ...) so the security context applies");
  }
  const ctx = currentContext();
  return extended.$transaction(async (tx) => {
    await applyContext(tx, ctx);
    return als.run({ ctx, inTx: true }, () => arg(tx));
  }, options);
}

export const prisma = new Proxy(extended, {
  get(target, prop, receiver) {
    if (prop === "$transaction") return transaction;
    return Reflect.get(target, prop, receiver);
  },
});
