# BEKA security audit — December 2026

Scope: the backend API (`backend/`), the web app and console (`app/`), the public website (`landing/`), the phone app's token storage (`mobile/`), dependencies, Git history and the production server settings seen during deployment.

## Summary

BEKA already had a sound base: parameterised database access through Prisma, bcrypt password hashing, roles read from the database on every request, rate limits on sign-in and codes, upload type checks by file content, and AI keys kept on the server.

The serious problems were in **who can see and change what**. Department administrators could read every survivor's private notes and emergency contacts, read or overwrite private records by "updating" them, delete evidence and edit messages in any department, and see survivors' live locations without the audited lookup. Department staff also could not see their own department's cases at all. All of these are fixed, with tests that fail on the old code and pass on the new.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Critical | Department admins and the super admin could list every survivor's **private incident notes, emergency contacts and notifications** (`GET /entities/IncidentLog` etc. returned everything for admins). | Fixed |
| 2 | High | Admins could **update, delete or read by updating** any record whose policy is owner-only: private notes, contacts, other people's messages, evidence in any department. A `PUT` with an empty body returned the full private record. | Fixed |
| 3 | High | Responders could edit case timelines and panic alerts in **any department**, and edit unassigned cases of other departments. | Fixed |
| 4 | High | `aiCaseAssist` had **no department check**: any staff member could get an AI summary (description, messages) of any case. | Fixed |
| 5 | High | The user list showed admins **every survivor in the country, with live locations**, bypassing the audited `getLivePosition`. Anonymous reporters could be matched to accounts. | Fixed |
| 6 | High | Department staff were treated as having **no department** (login check did not load it): VSU staff saw an empty console and admins could not add responders. | Fixed |
| 7 | Medium | Responders saw **panic alerts with locations from every department**. | Fixed |
| 8 | Medium | Staff could add timeline entries to any case; survivors could **move evidence onto someone else's case**. | Fixed |
| 9 | Medium | Admins could open any **private evidence-vault file** not linked to a case; the responder file check ignored the department. | Fixed |
| 10 | Medium | Reports accepted **any file URL** as an attachment (including other people's files). | Fixed |
| 11 | Medium | PDF/DOCX uploads opened **inline** with no sandbox. | Fixed |
| 12 | Medium | `sendAlertSMS` let any responder text **any number from the official sender ID** (no screen uses it). | Fixed: admins only |
| 13 | Medium | Production logs contained **personal data**: Prisma printed whole records (emails, case descriptions) on errors. | Fixed |
| 14 | Medium | Landing build tools: `cross-spawn` (critical) and `vite` (high) advisories. | Fixed (`vite` 7.3.8) |
| 15 | Low | File links and sign-in tokens were signed the same way with no type, so each relied on luck not to be accepted as the other. | Fixed (`typ` claim) |
| 16 | Low | `PATCH /auth/me` accepted any type and length (e.g. a `javascript:` picture URL, megabyte names). | Fixed |
| 17 | Low | Phone verification codes were stored in plain text. | Fixed (hashed) |
| 18 | Low | AI staff prompts mixed survivor text with instructions (prompt injection). | Mitigated (fenced as data) |
| 19 | Low | API responses had no CSP / Permissions-Policy / CORP headers. | Fixed |
| 20 | Low | Edge showed two "show password" eyes on password fields. | Fixed (UI) |

Checked and found sound: SQL injection (all queries parameterised; the one raw query uses tagged parameters), CORS (only the configured origins; tested), JWT (HS256 pinned, expiry, token version revocation, production refuses a weak secret), password hashing (bcrypt cost 12), sign-in lockout, upload type detection by content and re-encoding of images, AI keys never sent to apps, no secrets in either web build, no secrets in Git history, `.env` files ignored by Git, the phone app keeps its token in the encrypted SecureStore.

## Files changed

- `backend/src/routes/entities.js`: owner-only reads for private records; write rules rebuilt per policy (owner, department, assignment); case-linked records follow their case; user list limited to the department's staff and non-anonymous reporters; locations never listed; alerts scoped for responders.
- `backend/src/routes/functions.js`: department check on `aiCaseAssist`; `sendAlertSMS` admins only; report attachments must be the reporter's own uploads; text length limits; phone codes hashed; device fields bounded.
- `backend/src/routes/integrations.js`: file access only through a case the person can work on; documents download with a sandbox CSP; `ownedUploadUrl` helper.
- `backend/src/auth.js`: token types (`access`, `file`); department loaded on every request.
- `backend/src/routes/auth.js`: typed, bounded profile updates; correct "phone changed" check.
- `backend/src/index.js`: CSP, Permissions-Policy and CORP on API responses; production error logs without personal data.
- `backend/src/db.js`: Prisma error printing off in production.
- `backend/src/lib/aiFeatures.js`: case text fenced as untrusted data.
- `backend/test/security.test.js` (new) and `backend/package.json` (`npm run test:security`).
- `app/src/index.css`: single password eye.
- `landing/package.json`, `landing/package-lock.json`: vite 7.3.8.

## Tests

- `npm test` (existing RBAC, upload and SMS tests): 15 passed.
- `npm run test:security` against a real PostgreSQL database: 13 passed. The same tests run on the code before these fixes: 9 of 10 access checks failed, which confirms they detect the problems.
  They cover: every role against private records, update-to-read, cross-department edits and deletes, alerts, evidence re-linking, the user list and locations, AI and SMS functions, token confusion, document headers, report attachments, filter operators and SQL text, sign-in lockout, profile validation.
- Full server started in production mode: security headers present, unknown origins get no CORS header, malformed JSON gets a 400, server errors return "Something went wrong" and the log holds no personal data.
- Dependency audit: web app 0, landing 0, backend 4 high in Prisma's command-line tools (see below).
- Both web builds searched for keys and secret names: none.

The security tests need a **throwaway** database (`TEST_DATABASE_URL`) and refuse to run against the live `DATABASE_URL`.

## Remaining risks

1. **Secrets that appeared in chat or old files must be rotated** (Brevo, Gemini, Groq, Africala, database password, JWT secret). This is the most urgent open item.
2. **No database row-level security.** Access is enforced in the API with one database user. Adding PostgreSQL RLS is an architectural change; I have not made it without your approval.
3. **Email verification is not required before reporting or HELP.** This is deliberate for an emergency app; staff accounts are created by administrators.
4. **The web app keeps its sign-in token in localStorage.** Moving to HttpOnly cookies needs CSRF protection and changes to the phone app's sign-in; the page CSP below reduces the XSS risk meanwhile.
5. **Prisma 6 command-line tools** have 4 high advisories (`effect`, `deepmerge-ts`). They run only during `prisma generate/migrate`, not in the API. Fix with the planned Prisma 7 upgrade.
6. Staff can create in-app notifications for any address (low; could be used to send misleading in-app messages).
7. Rate limits are in memory: correct with one backend process; they reset on restart.
8. Registration reveals whether an email already has an account (409).
9. Node 20 reached end of life in April 2026 for the whole server.

## Production deployment checklist

- [ ] Apply the patch, `git push`, then on the server `git pull`, `npm ci -w backend`, `pm2 restart beka-backend`.
- [ ] Rebuild and upload the web app (`app/dist`) for the password-eye fix; rebuild the landing page with vite 7.3.8.
- [ ] Rotate every exposed secret; update `backend/.env`; restart.
- [ ] Confirm `NODE_ENV=production`, `CORS_ORIGINS` lists only the three BEKA origins, `ADMIN_MFA` is not `off`.
- [ ] Brevo: keep Authorized IPs limited to the server (31.97.158.222 and 2a02:4780:28:576e::1).
- [ ] Add the nginx headers below; watch the browser console for CSP reports for a week; then switch `Content-Security-Policy-Report-Only` to `Content-Security-Policy`.
- [ ] Remove stray configs from `/etc/nginx/sites-enabled/` (`*.save`, `*.confyyyyyyy`, `*.bak`): nginx loads them.
- [ ] Back up `/var/www/beka/backend/uploads` together with the database.
- [ ] Delete the old `lwipasilungwe` account once its last apps are moved.

## Server settings (nginx, for app.safe4all.online and safe4all.online)

Add inside each `server { … listen 443 … }` block. A `location` with its own `add_header` (for example `/downloads/`) does not inherit these, so repeat them there if needed.

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Permissions-Policy "camera=(self), microphone=(self), geolocation=(self)" always;
add_header Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com https://unpkg.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
```

Then `sudo nginx -t && sudo systemctl reload nginx`. No new environment variables are needed for the backend.
