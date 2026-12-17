import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";

import { attachUser, rejectInvalidCredentials } from "./auth.js";
import { originGuard, csrfGuard } from "./lib/authTransport.js";
import { requestContext, asSystem } from "./db.js";
import authRoutes from "./routes/auth.js";
import staffAuthRoutes from "./routes/staffAuth.js";
import activityRoutes from "./routes/activity.js";
import entityRoutes from "./routes/entities.js";
import functionRoutes from "./routes/functions.js";
import integrationRoutes, { serveUpload } from "./routes/integrations.js";
import { rateLimit } from "./lib/security.js";


// The whole HTTP application: middleware, security headers, routes and error handling.
// index.js starts it; the tests build the same app so they exercise the real wiring.
export function buildApp() {
  const app = express();
  const isProd = process.env.NODE_ENV === "production";

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind nginx: use the real client IP for rate limits

  // Allowed browser origins. Native mobile apps send no Origin header and are unaffected.
  // Credentials (cookies) are only ever allowed for this explicit list, never for "*".
  const origins = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (isProd && origins.length === 0) console.warn("[cors] CORS_ORIGINS is empty in production: browsers cannot sign in");
  app.use(cors({
    origin: origins.length ? origins : !isProd,
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-BEKA-Client"],
    maxAge: 600,
  }));

  // Basic security headers.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    // The API returns data, never pages: nothing in a response may load or run anything.
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    next();
  });

  // Global flood guard per IP.
  app.use((req, res, next) => {
    if (!rateLimit(`global:${req.ip}`, 600, 60 * 1000).ok) return res.status(429).json({ message: "Too many requests" });
    next();
  });

  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  // State-changing requests from browsers must come from an allowed site.
  app.use(originGuard);
  app.use(attachUser);
  // Cookie-authenticated state-changing requests must carry the session's CSRF token.
  app.use(csrfGuard);
  // Database queries in each request run as the signed-in person (row-level security, see db.js).
  app.use(requestContext);

  app.get("/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));
  app.get("/public-settings", (_req, res) => res.json({ id: "beka", public_settings: { app_name: "BEKA", requires_auth: false } }));

  // Evidence files: never public. Needs a Bearer token or a short-lived signed link.
  app.get("/uploads/:file", (req, res, next) => (req.query.sig ? next() : rejectInvalidCredentials(req, res, next)), serveUpload);

  // Sign-in, sign-up, codes and password resets run before anyone is signed in and manage
  // codes for an email address, so they are trusted server logic.
  app.use("/auth/staff", (req, res, next) => asSystem(next), staffAuthRoutes);
  app.use("/auth", (req, res, next) => asSystem(next), authRoutes);
  // Expired or invalid credentials get 401 (so clients refresh) instead of being treated as anonymous.
  app.use("/entities", rejectInvalidCredentials, entityRoutes);
  app.use("/functions", rejectInvalidCredentials, activityRoutes, functionRoutes);
  app.use("/integrations", rejectInvalidCredentials, integrationRoutes);

  app.use((req, res) => res.status(404).json({ message: "Not found" }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    // Database errors can quote the data being saved (names, descriptions), so production logs
    // record only what failed and where. Development logs keep the full error.
    if (isProd) console.error(`[error] ${req.method} ${req.path}: ${err.name || "Error"}${err.code ? ` ${err.code}` : ""}`);
    else console.error(err);
    const status = err.status && err.status < 500 ? err.status : 500;
    // Never leak internals (Prisma errors, stack traces) to clients.
    res.status(status).json({ message: status === 500 ? "Something went wrong" : err.message });
  });
  return app;
}
