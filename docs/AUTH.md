# BEKA sign-in and sessions

How people sign in to the BEKA API, the web app (PWA and staff console) and the phone app, and
why it is built this way. Written December 2026 with the change that replaced the single
long-lived JWT.

## In one paragraph

Signing in creates a **server-side session** (one per device). The client gets a **15-minute
access token** (a JWT signed with `jose`) and a **refresh token** (256 random bits, stored on the
server only as a keyed hash). A refresh token works **once**: each refresh returns a new pair. If
an old refresh token turns up again after a 30-second grace period it was copied, so the whole
session is ended. The web app keeps both tokens in **HttpOnly cookies** that page scripts can
never read, and every state-changing request must carry a **CSRF token** and come from an
allowed origin. The phone app keeps both tokens in the phone's **secure storage** (Keychain /
Keystore) and sends `Authorization: Bearer`. Every request re-checks that the session is still
active and reads the person's role from the database, so sign-out, suspension and password
changes take effect immediately.

## What changed and why

| Before | Now | Why |
|---|---|---|
| One JWT valid 7 days (staff 12 h) | 15-minute access token + rotating refresh token | A stolen token is useful for minutes, not days |
| Web token in `localStorage` | HttpOnly, Secure, SameSite=Strict cookies | Injected scripts cannot read or steal it |
| Sign-out did nothing server-side | Sessions revoked in the database | Sign-out, "sign out everywhere" and suspension are immediate |
| No list of devices | `GET /auth/sessions`, `DELETE /auth/sessions/:id` | People can see and end their own sessions |
| `jsonwebtoken` | `jose` | Maintained, strict verification (alg, typ, iss, aud, exp, kid) |
| bcrypt (cost 12) | Argon2id (19 MiB, t=2, p=1, OWASP baseline) | Memory-hard; old bcrypt hashes still work and are upgraded on next sign-in |
| Hand-checked request bodies | `zod` schemas on every sign-in endpoint | Wrong types, oversized values and missing fields get a clean 400 |
| One secret for everything | Separate HKDF-derived keys per purpose, with rotation | A file link can never be used as a sign-in token, and secrets can be rotated without signing everyone out |

## Libraries

- `jose` 6: signing and verifying JWTs. No JWT encoding, parsing or cryptography is written by hand.
- `argon2` 0.45: password hashing (Argon2id). `bcryptjs` stays only to verify old hashes.
- `zod` 4: request validation.
- `cookie-parser`: reading cookies.
- `node:crypto`: random tokens, HKDF key derivation, HMAC for refresh-token hashes and CSRF tokens, timing-safe comparison.

## Tokens

**Access token** (JWT, HS256): header `typ: at+jwt`, `kid`. Claims `sub` (user id), `sid` (session id), `iss` (`AUTH_ISSUER`), `aud` (`AUTH_AUDIENCE`), `iat`, `exp` (+15 min), `jti`. No email, role or other personal data. Verification enforces the algorithm list, type, issuer, audience, expiry (5 s clock tolerance) and known `kid`; `alg: none` and other algorithms are refused.

**Refresh token**: 32 random bytes, base64url. Not a JWT. The database stores `HMAC(refresh-key, token)` only, so a database leak does not reveal usable tokens.

**File links**: short-lived JWTs with their own key, audience `beka-files` and type `file+jwt`, so they cannot be used as access tokens (and access tokens cannot be used as file links).

**Keys**: `JWT_SECRET` is the master secret. Four 256-bit keys are derived from it with HKDF-SHA256: access tokens, file links, refresh-token hashing, CSRF tokens. To rotate: move the old value to `JWT_SECRET_PREVIOUS`, set a new `JWT_SECRET`, restart. Tokens and refresh hashes made with the old key keep working; remove `JWT_SECRET_PREVIOUS` after the longest session limit (90 days by default). The server refuses to start in production with a missing, short or placeholder secret.

## Sessions

Tables `AuthSession` (one per signed-in device) and `AuthRefreshToken` (every refresh token the session has had). Both have row-level security that allows only trusted server code (`beka_is_system()`); they are not reachable through the records API.

| | Staff (super admin, admin, responder) | Survivors |
|---|---|---|
| Idle limit (extended by each refresh) | 4 hours | 30 days |
| Absolute limit (never extended) | 12 hours | 90 days |

Survivors stay signed in for a long time on purpose: the HELP button must work without a password in a moment of danger. Their access tokens are still 15 minutes and rotate.

**Rotation and reuse detection** (inside one database transaction):

1. Find the token by hash. Unknown: 401.
2. Session revoked, expired, or account suspended/deleted: 401 (and the session is marked revoked).
3. Token already used:
   - within `REFRESH_REUSE_GRACE_SECONDS` (30 s): **409 `refresh_in_progress`**. Two tabs or the phone's background task refreshed at the same moment; the client picks up the newer tokens and retries. Nothing is revoked.
   - later: **the session is revoked** (`refresh_token_reuse`) and 401 is returned. The revocation is committed before the response.
4. Otherwise the token is claimed with a conditional update (`used_at IS NULL`), so of two simultaneous requests exactly one wins; a new refresh token is stored; the idle limit is extended up to the absolute limit.

**What ends sessions**: sign-out (this device), sign out everywhere, ending one device from the list, password reset, suspension, a role change (redeeming a responder access code), account deletion (cascade), refresh-token reuse, idle or absolute limit. Old sessions are deleted 30 days after they end.

## Web app (PWA and console)

| Cookie | Contents | Flags |
|---|---|---|
| `__Host-beka_at` | access token | HttpOnly, Secure, SameSite=Strict, Path=/, expires with the token |
| `__Secure-beka_rt` | refresh token | HttpOnly, Secure, SameSite=Strict, Path=/api/auth (sent only to sign-in endpoints) |
| `__Host-beka_csrf` | CSRF token | Secure, SameSite=Strict, Path=/ (readable by the page on purpose) |

Outside production (http://localhost) the names drop the prefixes and the Secure flag.

The page stores only `beka_session` in `localStorage`: the session id, its end time and the CSRF token. None of these can sign anyone in. The old `auth_token` key is deleted on load.

**CSRF protection** (defence in depth):
1. SameSite=Strict cookies: browsers do not send them on requests started by other sites.
2. Origin check: any POST/PUT/PATCH/DELETE with an `Origin` header that is not in `CORS_ORIGINS` (or the API's own host) is refused with 403.
3. Signed double-submit token: cookie-authenticated state-changing requests must send `X-CSRF-Token` equal to `HMAC(csrf-key, session id)`. Cookie-based refresh and logout check it against the refresh token's session before using the token.

CORS allows credentials only for the explicit `CORS_ORIGINS` list, never `*`.

**Refresh in the page**: when a request gets 401 (`token_expired`, `invalid_token`, `session_ended`, or `unauthenticated`, because the browser deletes the access cookie when it expires), the client runs **one** shared refresh and retries the request **once**. If the refresh is refused, the page shows the signed-out state. If the network is down, the session is kept.

## Phone app

Requests carry `X-BEKA-Client: mobile`. Sign-in and refresh responses then include `access_token` and `refresh_token` in the body (the web never gets them). The app stores them in `expo-secure-store` as **one record** (`beka_session_v2`), written in one step so a crash cannot leave mismatched tokens. The old `beka_token` key is deleted.

`mobile/src/session.js` (no imports, fully tested with a fake server):
- refreshes 30 s before the access token expires, or on a 401 with an expired/invalid token;
- one refresh at a time; every waiting request shares it; one retry per request;
- before refreshing, re-reads secure storage, because the background location task may already have refreshed (reusing the old token would end the session);
- on 409 waits and picks up the tokens the other refresher saved;
- no connection, 429 or 5xx: keeps the session. Only the server saying the session ended signs the person out.

The background location task during a HELP alert uses the same module. "Same session?" checks (offline queue, panic delivery, offline profile) use the session id, which does not change on refresh.

Sign-out on the phone ends **this device** (`/auth/logout` with the refresh token, so it works even if the access token has expired). "Sign out everywhere" is available as `logoutEverywhere()`.

## Endpoints

| Method and path | Auth | Notes |
|---|---|---|
| `POST /auth/register` | none | Survivor account; signs in; emails a verification code. 10 per hour per IP |
| `POST /auth/login` | none | Generic error for unknown email or wrong password (same message, same timing). Locks after 10 failures per email / 30 per IP in 10 min. Admins get `{ mfa_required: true }` and an emailed code |
| `POST /auth/login-2fa` | none | Admins: password + code. 5 tries per code |
| `POST /auth/refresh` | refresh token | Web: cookie + CSRF. Phone: `{ refresh_token }`. 200, 401, 403 (CSRF) or 409 (retry) |
| `POST /auth/logout` | access or refresh token | Ends this session; clears cookies |
| `POST /auth/logout-all` | access token | Ends every session and removes push tokens |
| `GET /auth/sessions` | access token | Own active sessions: id, client, device, created, last used, limits, `current` |
| `DELETE /auth/sessions/:id` | access token | Own sessions only (others: 404) |
| `GET/PATCH/DELETE /auth/me` | access token | Profile; account deletion needs the password |
| `POST /auth/verify-otp`, `/auth/resend-otp` | none | Email verification. Keeps the current session if already signed in |
| `POST /auth/reset-password/request`, `/auth/reset-password` | none | Reset ends all sessions |

### Staff who sign in with their phone number

Staff register themselves at `/console/register`, but the account can't be used until a super admin approves it. Each staff member is identified by their own phone number (unique across accounts). Nobody shares a login.

1. **Register** (`POST /auth/staff/register`): full name, phone, password (12+ characters), role wanted (responder or admin) and station. The account is created with role `user` (no permissions), `staff_status = phone_unverified`, and a placeholder email on the reserved domain `staff.beka.invalid` (nothing is ever sent to it). A code is sent by SMS.
2. **Verify the phone** (`POST /auth/staff/verify-phone`): the status becomes `pending_approval`. The staff-approvals inbox (`STAFF_APPROVALS_EMAIL`, default bekaforall@gmail.com) gets an email and every super admin gets an in-app notification.
3. **Super admin decides** in the console under People → Waiting for approval (`adminListStaffRequests`, `adminReviewStaffRequest`). Approving sets the role and department and makes the account `active`; declining makes it `rejected`. Each decision is in the audit log, sent to the person by SMS and copied to the staff-approvals inbox. Only registrations still waiting can be decided.
4. **Sign in** at `/console/login` (`POST /auth/staff/login`, then `/auth/staff/login-code`): phone + password, then a 6-digit code sent by SMS to that phone. Same sessions, limits and lockouts as email sign-in.

| Method and path | Auth | Notes |
|---|---|---|
| `POST /auth/staff/register` | none | 5 per hour per IP. A number whose code was never entered can register again; any other registered number gets 409 |
| `POST /auth/staff/verify-phone`, `/auth/staff/resend-code` | none | 5 tries per code; at most 3 codes to a number per 10 minutes |
| `POST /auth/staff/login`, `/auth/staff/login-code` | none | 403 with `code` `phone_unverified`, `staff_pending`, `staff_rejected`, `account_suspended` or `not_staff` before any code is sent |
| `POST /auth/staff/reset-password/request`, `/auth/staff/reset-password` | none | Code by SMS; the reset ends all sessions |
| `POST /auth/staff/link-phone/request`, `/auth/staff/link-phone/verify` | access token (staff) | Staff who sign in by email add a verified phone (Account page) |

### Staff activity

Every staff sign-in (with how: password, password + emailed code, phone + SMS code), failed sign-in attempt on a staff account (wrong password, wrong code, suspended), sign-out and change of duty status (the console's On duty switch, stored as `is_available`) is written to the audit log by `lib/activity.js`. Survivors are not recorded, and attempts on unknown emails or numbers are not logged. Recording never blocks a sign-in.

Administrators read it in the console under Staff activity (`adminStaffActivity`, `adminStaffActivityLog` in `routes/activity.js`): who is online (used in the last 20 minutes), signed in, or signed out; last seen; on or off duty and since when; sign-ins and failed attempts in the period; and per person, their log and the devices they are signed in on. A super admin sees all staff and the IP address of each sign-in; a department admin sees the administrators and responders of their own department, without IP addresses; responders see nothing. Tests: `backend/test/activity.test.js` (`npm run test:activity`).

Registrations that aren't approved can't sign in through `/auth/login` either. Access codes are retired (`redeemAccessCode` and `adminCreateAccessCode` answer 410). Suspending or restoring a staff member is also copied to the staff-approvals inbox. Without SMS credentials outside production, codes are printed to the server log so the flow can be tried locally; production never logs codes.

Protected routes answer **401** with `code` (`token_expired`, `invalid_token`, `session_ended`, `unauthenticated`) and `WWW-Authenticate: Bearer error="invalid_token"`; **403** with `code` for permission, CSRF (`csrf_failed`) and origin (`origin_not_allowed`) failures.

## Settings

See `backend/.env.example`. New: `JWT_SECRET_PREVIOUS`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS`, `STAFF_SESSION_IDLE_HOURS`, `STAFF_SESSION_MAX_HOURS`, `SESSION_IDLE_DAYS`, `SESSION_MAX_DAYS`, `REFRESH_REUSE_GRACE_SECONDS`, `AUTH_COOKIE_PATH_PREFIX`. Removed: `JWT_EXPIRES_IN`, `STAFF_JWT_EXPIRES_IN`. `CORS_ORIGINS` must list the web app's origin (`https://app.safe4all.online`); requests from the API's own host are also accepted.

## Tests

```bash
# backend unit tests (no database)
cd backend && npm test
# sign-in + access control against a THROWAWAY database (never the live one)
TEST_DATABASE_URL=postgresql://USER:PASS@localhost:5432/beka_test npm run test:security
# phone session logic, from the repository root
node --experimental-vm-modules --test mobile/test/*.cjs
```

`backend/test/auth.test.js` covers: phone sign-in response and token claims; browser cookies and flags (and `__Host-`/`__Secure-` + Secure in production); expired, wrong-signature, wrong-issuer, wrong-audience, wrong-type, unknown-kid, `alg: none`, tampered, file-link, refresh-token and garbage tokens; rotation; reuse within and after the grace period (the whole session ends, including the newer token); five simultaneous refreshes (exactly one wins, nothing revoked); idle and absolute limits; staff versus survivor limits; logout, logout by refresh token, logout everywhere; listing and ending own sessions but not others'; password reset, suspension, role change and deletion ending sessions; CSRF missing, wrong and correct; foreign origins; cookie refresh needing CSRF without using up the token; CORS preflight; Argon2id hashing, bcrypt upgrade, generic errors, input validation; key rotation.

### Results (15 December 2026)

| Suite | Result |
|---|---|
| Backend unit tests | 15 passed |
| Access control (`security.test.js`, now on real sessions) | 16 checks passed |
| Sign-in and sessions (`auth.test.js`) | 17 checks passed |
| Phone session and offline queue | 9 passed |
| End-to-end script, 59 requests across all roles | all as expected (one wrong expectation in the script itself) |
| Real browser (Chromium + the web app) | sign-in sets the three cookies with the right flags; no token in `localStorage` or readable by the page; after the access token expired, a reload made one refresh and the retried request succeeded; PATCH without CSRF 403, with 200; logout cleared every cookie and later requests got 401 |

The browser run found a bug the API tests could not (the expired access cookie disappears, so the server reports `unauthenticated`, not `token_expired`); the web client now refreshes in that case too.

## Trade-offs and limits

- **Symmetric signing (HS256)**: only this API verifies tokens, so a shared secret is simpler and as strong. If another service ever needs to verify tokens without being able to mint them, move to EdDSA/ES256 with a published JWKS (the `kid` header is already in place).
- **Session lookup on every request**: one indexed query. It is what makes sign-out and suspension immediate; at BEKA's scale this cost is negligible.
- **30-second grace period**: a thief who uses a stolen refresh token within 30 seconds of the real client gets 409, not access; after 30 seconds any reuse ends the session. Shorter is safer but makes slow phones sign out spuriously.
- **Rate limits and login lockouts are in memory**: they reset on restart and are per process. Fine for one PM2 process; use Redis if the API is ever scaled out.
- **Everyone signs in once after deployment**: old 7-day tokens are not accepted. The previous phone app version stops working and must be updated (new APK).
- **Social sign-in** is not enabled (returns 501).
- **Admin second factor** is an emailed code. TOTP or passkeys would be stronger; not part of this change.
