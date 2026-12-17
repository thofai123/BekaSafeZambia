# BekaSafeZambia

### Gender-Based Violence Reporting and Response Platform for Zambia

[Public website](https://safe4all.online) · [BEKA web app](https://app.safe4all.online/beka/) · [Staff console](https://app.safe4all.online/console) · [GitHub repository](https://github.com/zcsifvps-projects/safeforall)

[Set up on Windows, macOS or Linux](#fresh-rebuild-guide) · [Role structure](#role-structure) · [Database schema](#database-schema) · [Key flows](#key-flows) · [Database migration](#database-migration-step-by-step) · [Fresh rebuild guide](#fresh-rebuild-guide) · [Environment variables](#environment-variables-checklist) · [Roadmap](#roadmap)

---

## Overview

BEKA connects people reporting abuse in Zambia with the staff responsible for responding. A survivor can use the mobile app or browser to request emergency help, report an incident, keep a record of evidence and follow a case. A responder sees the case in a departmental queue. The console records who took the case, what action they took and when.

The survivor web app and staff console share one browser build. The public information site runs separately. Both authenticated clients use the same Express API, so a case created on a phone is available to authorized staff in the browser. The links above identify the configured public destinations. Local entry points are listed below.

| Application | Primary users | Local entry point | Deployment output |
| --- | --- | --- | --- |
| Native app | Survivors and signed-in response staff | Install an Android preview APK or run Expo from `mobile/` | EAS preview APK, Android production bundle or signed iOS build |
| Browser app and staff console | Survivors, responders, administrators | http://localhost:5173/beka/login or http://localhost:5173/console | Static `app/dist/` with client-side routing |
| API | Both clients | http://localhost:8080/health | Node process running `backend/src/index.js` |
| Public website | Visitors | http://localhost:3000 | Static pages in `landing/dist/client`, served by `landing/serve.mjs` (no dependencies) |

---

## Role Structure

| Account role | Entry point | Scope |
| --- | --- | --- |
| `survivor` | Mobile or [/beka/login](https://app.safe4all.online/beka/login) | Own reports, emergencies, messages, contacts, statements and evidence. Public registration creates a survivor account. |
| `responder` | Staff console or native staff view | Department and unrouted cases, subject to action-specific assignment checks. Departmentless staff can see unrouted cases. |
| `admin` | [Staff console](https://app.safe4all.online/console) | Department operations, including assignment and management of its responders. |
| `super_admin` | [Staff console](https://app.safe4all.online/console) | Cross-department oversight, department configuration, administrator management and access to the audit log. |

The schema retains the legacy `user` role. The staff role list contains only `responder`, `admin` and `super_admin`. The API checks the signed-in account and department on protected operations. See [role rules](docs/RBAC.md) and [server policy](backend/src/policies.js).

---

## Features

### For Survivors

- **Emergency help.** Activate PANIC, cancel during the countdown or let the app send the alert. GPS is optional. A queued alert can retry when the backend becomes reachable.
- **Trusted contacts.** Save contacts and choose whether each contact’s emergency SMS may include the location.
- **Reports and case history.** Describe an incident, follow the resulting case and exchange messages with response staff. The statement builder records incident details for later use.
- **Evidence and support.** Upload evidence to the protected vault, find support resources and use the assistant when the service is enabled.
- **Privacy on mobile.** Manage location access in Settings, use Silent Mode for discreet feedback and stop emergency tracking with **I'm safe**.

### For Responders

- Review assigned and available work in scope, acknowledge a panic alert and record status changes in the case timeline.
- Open an authorized case to review the report, see available location information and communicate with the survivor.
- Receive staff alerts for relevant work. An available response unit with a registered contact number can also receive emergency SMS.

### For Department Administrators

- Invite, update or suspend responders in the department and resend an invitation when needed.
- Assign cases to responders and transfer cases through the console. Assignment and status history let the next person see what has already happened.
- Maintain support resources and monitor the department queue, including cases awaiting acknowledgement.

### For Super Administrators

- Create departments, configure the incident types each handles and appoint department administrators.
- Review cases across departments, manage eligible staff accounts and inspect the audit trail.
- Use the initial seeded account to establish the first department administrators. Staff invitations and changes then go through the authorized console actions.

### Public (No Login Required)

- The [public website](https://safe4all.online) explains BEKA and links to the app. Its [privacy](https://safe4all.online/privacy), [terms](https://safe4all.online/terms) and [cookies](https://safe4all.online/cookies) pages describe the service.
- The web app exposes registration, sign-in and password recovery before authentication.

---

## Tech Stack

### Frontend

| Component | Stack | Development and release |
| --- | --- | --- |
| Survivor PWA and staff console | React, React Router, Vite and Tailwind | Vite serves the browser app locally. A production build emits static files into `app/dist`. |
| Native client | React Native, Expo SDK 54 and Expo Router | File-based screens live in `mobile/app`. EAS profiles control preview and signed production builds. |
| Public website | React, Vite and Tailwind | The build prerenders one static HTML page per route. A small Node server with no dependencies serves them. |

### Backend

| Component | Technology | Responsibility |
| --- | --- | --- |
| HTTP API | Node.js and Express | Authentication, entity access policies, business functions, file uploads and protected file reads. |
| Persistence | Prisma Client and PostgreSQL | Typed models, checked-in SQL migrations, transactions and per-year case numbering. |
| Integrations | SMTP, SMSala/Africala, optional Gemini and Groq | Account emails, emergency SMS and optional AI assistance. Credentials stay in the backend environment. |

### Infrastructure

| Service | Where it runs | Operational dependency |
| --- | --- | --- |
| PostgreSQL 16 | Local PostgreSQL service or the Compose database in development | Keep the connection URL with the backend and include the database in backups. |
| Browser app and API | Static web host and Node process behind an HTTPS reverse proxy | Forward API requests and protected upload reads to Express. Preserve client-side route fallback. |
| Evidence files | Backend upload directory on persistent storage | Restore file bytes and ownership metadata alongside database records. |
| Public site | Separate small Node process | Deploy `landing/dist/client` with `landing/serve.mjs`. No `npm install` is needed on the server. |
| Android and iOS | Expo/EAS and the operating system’s distribution channels | Use the project’s signing identities and a stable API URL for release builds. A quick tunnel is for device development. |

---

## Database Schema

[Prisma schema](backend/prisma/schema.prisma) · [Migration SQL](backend/prisma/migrations)

The tables below use the names and types in Prisma. A trailing `?` means nullable and `[]` means a list. Prisma relation fields are identified separately from stored columns. Most models have a generated string primary key and common creation/update metadata. Where present, `created_by` identifies the recorded creator and is also used in ownership filters. Several case links are stored as strings. Consult the handler when choosing between the internal record ID and the printable case reference.

### User

Identity, authentication state, staff membership and individual preferences. Token versioning allows the backend to invalidate sessions after an account change.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `department_id` | `String?` | Foreign key to Department |
| `department` | `Department?` | Prisma relation to Department, cleared when department is deleted |
| `id` | `String` | Primary key, default `cuid()` |
| `email` | `String` | Email, unique |
| `password_hash` | `String?` | Password hash |
| `google_id` | `String?` | Google id, unique |
| `role` | `Role` | Account or target role, default `survivor` |
| `first_name` | `String?` | First name |
| `last_name` | `String?` | Last name |
| `full_name` | `String?` | Full name |
| `phone` | `String?` | Phone |
| `phone_verified` | `Boolean` | Phone verified, default `false` |
| `email_verified` | `Boolean` | Email verified, default `false` |
| `emergency_title` | `String` | Emergency title, default `"I need help"` |
| `profile_picture` | `String?` | Profile picture |
| `specialization` | `Specialization` | Specialization, default `general` |
| `is_available` | `Boolean` | Is available, default `true` |
| `location_lat` | `Float?` | Location lat |
| `location_lng` | `Float?` | Location lng |
| `location_updated_at` | `DateTime?` | Location updated at |
| `notify_in_app` | `Boolean` | Notify in app, default `true` |
| `notify_sms` | `Boolean` | Account SMS preference, default `true` |
| `notify_push` | `Boolean` | Notify push, default `true` |
| `privacy_share_location` | `Boolean` | Account-level location-sharing preference, default `true` |
| `privacy_share_case` | `Boolean` | Privacy share case, default `true` |
| `privacy_allow_followup` | `Boolean` | Privacy allow followup, default `true` |
| `token_version` | `Int` | Session invalidation counter, default `0` |
| `suspended` | `Boolean` | Account access suspended, default `false` |
| `consent_version` | `String?` | Accepted consent text version |
| `consent_at` | `DateTime?` | Consent at |
| `deleted_at` | `DateTime?` | Deleted at |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### AccessCode

Codes redeemable for a role. Activation, expiry and usage limits determine whether redemption is allowed.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `code` | `String` | Lookup code, unique |
| `role` | `String` | Account or target role |
| `label` | `String?` | Label |
| `is_active` | `Boolean` | Is active, default `true` |
| `uses` | `Int` | Uses, default `0` |
| `max_uses` | `Int` | Max uses, default `1` |
| `expires_at` | `DateTime?` | Expires at |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### AuditLog

Server-written history of administrative or case actions. The actor, affected entity and before/after values support review by a super administrator.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `actor_id` | `String?` | Actor id |
| `actor_email` | `String?` | Actor email |
| `actor_role` | `String?` | Actor role |
| `action_type` | `String` | Action type |
| `entity_type` | `String` | Entity type |
| `entity_id` | `String` | Entity id |
| `related_case_id` | `String?` | Related Case record ID |
| `previous_value` | `Json?` | Previous value |
| `new_value` | `Json?` | New value |
| `timestamp` | `String` | Timestamp |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### Case

Central record for an incident report or panic alert. The primary key identifies the row in API actions. The unique case_id is its human-readable reference.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `department_id` | `String?` | Foreign key to Department |
| `department` | `Department?` | Prisma relation to Department, cleared when department is deleted |
| `id` | `String` | Primary key, default `cuid()` |
| `case_id` | `String?` | Printable reference such as GBV-2026-0001, unique |
| `incident_type` | `IncidentType` | Incident type |
| `description` | `String` | Description |
| `status` | `CaseStatus` | Status, default `received` |
| `risk_level` | `RiskLevel` | Risk level, default `medium` |
| `is_anonymous` | `Boolean` | Report display anonymity flag, default `false` |
| `reporter_email` | `String?` | Reporter email |
| `reporter_user_id` | `String?` | Reporting account ID |
| `survivor_name` | `String?` | Survivor name |
| `survivor_contact` | `String?` | Survivor contact |
| `location_lat` | `Float?` | Location lat |
| `location_lng` | `Float?` | Location lng |
| `location_captured_at` | `String?` | Time coordinates were obtained |
| `location_description` | `String?` | Location description |
| `assigned_responder` | `String?` | Assigned responder |
| `assigned_responder_name` | `String?` | Assigned responder name |
| `assigned_unit_id` | `String?` | Assigned unit id |
| `assigned_unit_name` | `String?` | Assigned unit name |
| `attachments` | `String[]` | Attachment data associated with the case |
| `ai_summary` | `String?` | Ai summary |
| `resolution_notes` | `String?` | Resolution notes |
| `resolved_at` | `String?` | Resolved at |
| `acknowledged_at` | `String?` | Acknowledged at |
| `acknowledged_by` | `String?` | Acknowledged by |
| `dispatched_at` | `String?` | Dispatched at |
| `escalation_count` | `Int` | Escalation count, default `0` |
| `report_source` | `ReportSource` | How the case was created, default `report` |
| `channel` | `Channel` | Channel recorded for this entry, default `app` |
| `client_idempotency_key` | `String?` | Identifier for recognizing a repeated submission, unique |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### CaseUpdate

Timeline of changes to a case. A record carries the type of change, optional note and before/after values.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `case_id` | `String` | Associated case identifier |
| `update_type` | `CaseUpdateType` | Update type |
| `note` | `String?` | Note |
| `old_value` | `String?` | Old value |
| `new_value` | `String?` | New value |
| `updated_by_name` | `String?` | Updated by name |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### EmergencyContact

Survivor’s saved recipient. Emergency dispatch finds contacts by creator email and checks notify_location separately for each message.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `user_id` | `String?` | User id |
| `name` | `String` | Name |
| `phone` | `String` | Phone |
| `relationship` | `String?` | Relationship |
| `priority` | `Int` | Contact priority, default `1` |
| `notify_location` | `Boolean` | Include available coordinates in this contact’s emergency SMS, default `true` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### EvidenceVault

Metadata describing a stored file. The bytes and upload ownership information live in backend storage. The case reference can be shown to staff or survivors.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `file_url` | `String` | File url |
| `file_name` | `String` | File name |
| `file_type` | `EvidenceType` | File type |
| `description` | `String?` | Description |
| `case_id` | `String?` | Associated case identifier |
| `case_ref` | `String?` | Printable case reference |
| `file_size_kb` | `Float?` | File size kb |
| `is_sensitive` | `Boolean` | Is sensitive, default `true` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### IncidentLog

Structured statement covering people involved, the incident, injuries, place and time. A statement can reference a police report and a BEKA case.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `who_perpetrator` | `String?` | Who perpetrator |
| `who_witnesses` | `String?` | Who witnesses |
| `what_happened` | `String` | What happened |
| `what_injuries` | `String?` | What injuries |
| `when_date` | `String` | When date |
| `when_time` | `String?` | When time |
| `where_location` | `String` | Where location |
| `where_province` | `Province?` | Where province |
| `prior_incidents` | `String?` | Prior incidents |
| `police_report_number` | `String?` | Police report number |
| `status` | `IncidentLogStatus` | Status, default `draft` |
| `linked_case_id` | `String?` | Linked Case record ID |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### Message

Case conversation. The sender role and channel describe the message source and is_read records read state.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `case_id` | `String` | Associated case identifier |
| `sender_name` | `String?` | Sender name |
| `sender_role` | `MessageSenderRole?` | Sender role |
| `message` | `String` | Message text or optional photo caption |
| `photo_url` | `String?` | Private image reference from the case upload endpoint |
| `channel` | `MessageChannel` | Channel recorded for this entry, default `chat` |
| `is_read` | `Boolean` | Is read, default `false` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### Notification

In-app notice addressed to an email. An optional case link allows the recipient to open the related work.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `recipient_email` | `String` | Recipient email |
| `title` | `String` | Title |
| `body` | `String` | Notification text |
| `type` | `NotificationType` | Classification of this record |
| `related_case_id` | `String?` | Related Case record ID |
| `is_read` | `Boolean` | Is read, default `false` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### OtpVerification

Phone verification challenge with expiry and verification state. Treat challenge values as sensitive.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `phone` | `String` | Phone |
| `otp` | `String` | Phone verification code |
| `expires_at` | `String` | Expires at |
| `verified` | `Boolean` | Verified, default `false` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### PanicAlert

Emergency activation with optional coordinates and silent-mode state. The linked case and unique retry key allow the handler to recognize an earlier submission.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `location_lat` | `Float?` | Location lat |
| `location_lng` | `Float?` | Location lng |
| `status` | `PanicStatus` | Status, default `triggered` |
| `responder_email` | `String?` | Responder email |
| `responder_name` | `String?` | Responder name |
| `is_silent` | `Boolean` | Is silent, default `false` |
| `linked_case_id` | `String?` | Linked Case record ID |
| `client_idempotency_key` | `String?` | Identifier for recognizing a repeated submission, unique |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### Resource

Support directory entry with service type, contact methods, location, opening hours, languages and availability.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `name` | `String` | Name |
| `type` | `ResourceType` | Classification of this record |
| `description` | `String?` | Description |
| `phone` | `String?` | Phone |
| `whatsapp` | `String?` | Whatsapp |
| `email` | `String?` | Email |
| `website` | `String?` | Website |
| `map_url` | `String?` | Map url |
| `document_url` | `String?` | Document url |
| `address` | `String?` | Address |
| `district` | `String?` | District |
| `province` | `Province?` | Province |
| `location_lat` | `Float?` | Location lat |
| `location_lng` | `Float?` | Location lng |
| `operating_hours` | `String?` | Operating hours |
| `languages` | `String[]` | Languages |
| `is_active` | `Boolean` | Is active, default `true` |
| `is_free` | `Boolean` | Is free, default `true` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### ResponseUnit

Response organization and duty details. PANIC selects active, available units with phone numbers and deduplicates their destination numbers.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `name` | `String` | Name |
| `unit_type` | `ResponseUnitType` | Unit type |
| `description` | `String?` | Description |
| `contact_phone` | `String?` | Contact phone |
| `contact_email` | `String?` | Contact email |
| `whatsapp` | `String?` | Whatsapp |
| `address` | `String?` | Address |
| `district` | `String?` | District |
| `province` | `Province?` | Province |
| `coverage_area` | `String?` | Coverage area |
| `location_lat` | `Float?` | Location lat |
| `location_lng` | `Float?` | Location lng |
| `on_call_status` | `OnCallStatus` | Duty status checked for emergency dispatch, default `available` |
| `operating_hours` | `String?` | Operating hours |
| `lead_contact_name` | `String?` | Lead contact name |
| `lead_contact_email` | `String?` | Lead contact email |
| `is_active` | `Boolean` | Is active, default `true` |
| `notes` | `String?` | Notes |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### StaffMessage

Internal staff communication, optionally linked to a case by record ID and display reference.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `sender_name` | `String?` | Sender name |
| `sender_role` | `StaffRole?` | Sender role |
| `message` | `String` | Message text |
| `related_case_id` | `String?` | Related Case record ID |
| `related_case_ref` | `String?` | Printable reference for the related case |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### TwoFactorCode

Email challenge with a stored hash, expiry, attempt count and consumption flag. Account setup and verification handlers control its lifecycle.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `user_email` | `String` | User email |
| `code_hash` | `String` | Hash used to verify the challenge |
| `expires_at` | `String` | Expires at |
| `consumed` | `Boolean` | Consumed, default `false` |
| `attempts` | `Int` | Attempts, default `0` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### WhatsAppSession

Retained intake conversation state. The inbound webhook currently returns HTTP 501. See the archived conversation design in the project structure.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `phone` | `String` | Phone |
| `phone_masked` | `String?` | Phone masked |
| `step` | `WhatsAppStep` | Saved conversation stage, default `greeting` |
| `draft` | `Json?` | Partial intake data |
| `linked_case_id` | `String?` | Linked Case record ID |
| `is_active` | `Boolean` | Is active, default `true` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### DeviceToken

Push destination associated with a user email and platform. Backend registration routes exist. Native registration remains disabled in this revision.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `user_email` | `String` | User email |
| `token` | `String` | Device push destination, unique |
| `platform` | `String?` | Platform |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |

### Department

Staff and case routing unit. The handles list specifies incident types accepted for routing. Disabling a department affects selection for new cases.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `id` | `String` | Primary key, default `cuid()` |
| `code` | `String` | Lookup code, unique |
| `name` | `String` | Name |
| `description` | `String?` | Description |
| `handles` | `String[]` | Incident types routed to this department |
| `is_active` | `Boolean` | Is active, default `true` |
| `created_date` | `DateTime` | Creation time, default `now()` |
| `updated_date` | `DateTime` | Last update, automatically updated |
| `created_by` | `String?` | Creator identifier used by the application |
| `users` | `User[]` | Related User records (Prisma relation) |
| `cases` | `Case[]` | Related Case records (Prisma relation) |

### CaseCounter

One row per year. Case creation increments the counter in the transaction used to allocate the next printable case reference.

| Field | Prisma type | Purpose or database rule |
| --- | --- | --- |
| `year` | `Int` | Case numbering year, primary key |
| `n` | `Int` | Last allocated sequence value |

---

## Backend Functions

Paths below are relative to the backend. The browser normally reaches them through `/api`. Protected routes require the bearer token. Configuration, input validation and role checks live in the named route modules.

| Route or group | Responsibility |
| --- | --- |
| `GET /health` | Process availability. A 200 response alone does not verify database, SMTP or SMS delivery. |
| `/auth/register`, `/auth/login`, `/auth/login-2fa`, `/auth/me` | Registration, sessions, administrator verification and profile access. Other account flows are in [auth routes](backend/src/routes/auth.js). |
| `/entities/:name` | Role-scoped list, filter, read and permitted mutations. See [entity handlers](backend/src/routes/entities.js). |
| `POST /functions/:name` | Business actions including `triggerEmergency`, `submitReport`, `acknowledgeAlert`, `updateLiveLocation`, `adminCreateStaff` and `adminAssignCase`. |
| `POST /integrations/upload`, `POST /integrations/file-link`, `GET /uploads/:file` | Upload, issue a protected link and serve evidence. See [integration routes](backend/src/routes/integrations.js). |

Business functions below use `POST /functions/<name>`. Authentication runs before protected handlers. Staff actions also check roles and, where applicable, department or assignment scope. See the [function implementations](backend/src/routes/functions.js).

| Functions | Caller and effect |
| --- | --- |
| `triggerEmergency`, `submitReport` | Signed-in clients create emergency or incident cases. Only the emergency action runs the PANIC dispatch sequence. |
| `acknowledgeAlert`, `updateCaseStatus` | Authorized staff take an alert or record a case transition. |
| `updateLiveLocation`, `getLivePosition` | The signed-in client uploads location. Authorized staff request a position within the handler’s access rules. |
| `notifyEmergencyContacts`, `sendAlertSMS`, `testSMS` | Contact notification, staff alert SMS and an administrator SMS test respectively. Native PANIC calls `triggerEmergency` directly. |
| `checkEscalations` | Administrators can run the overdue-case check. The backend also runs a periodic check. |
| `sendOTP`, `verifyOTP`, `redeemAccessCode` | Signed-in phone verification and existing access-code redemption. |
| `registerDevice`, `unregisterDevice` | Associate or remove a push destination for the account. |
| `adminListStaff`, `adminCreateStaff`, `adminUpdateStaff`, `adminSetSuspended`, `adminResendInvite` | Administrators manage eligible staff within their scope and issue setup invitations. |
| `adminAssignCase`, `adminTransferCase`, `adminCreateAccessCode` | Authorized administrators assign or route work and issue access codes under the handler’s restrictions. |
| `aiChat`, `aiCaseAssist` | Signed-in chat and staff case assistance use server-side AI credentials. |
| `whatsappWebhook` | Reserved endpoint. Returns HTTP 501 while intake is disabled. |

---

## Key Flows

### Staff invitation and first sign-in

Public registration is for survivors. To set up staff, sign in to the console, open **People → Add person**, choose a permitted role and department, and send the setup invitation. Staff use the emailed setup code through **Forgot password** to choose their password. Administrator sign-in uses an emailed second factor by default. Test SMTP before inviting the first administrator.

### Survivor screens and the staff console

Start the landing site with `npm run dev:landing` and the PWA with `npm run dev:app` in separate terminals. **Open App** uses port 5173 on the same host in development. Set `VITE_APP_URL` in `landing/.env` before building to override the production destination. Test installation on the PWA origin over HTTPS or localhost. A supporting browser decides when to offer installation. On iOS use **Share → Add to Home Screen**. Test the service worker with the production build, since development clears it.

Tap a blank area three times quickly on a survivor screen to use Quick exit. On mobile, hold the temperature for three seconds to return. The browser opens a weather search. Quick exit does not sign out, erase history or hide the app from the operating system.

In **My cases**, open a case and choose or take a photo. Add an optional caption and press **Send**. This requires a connection. The existing upload route verifies case ownership and re-encodes JPEG, PNG or WebP images before creating the message. Run `npm run db:deploy` and `npm --workspace backend run prisma:generate` before starting the updated backend. Preserve upload metadata alongside files when backing up. Test with synthetic photos and separate accounts.

The mobile staff bar opens Overview, Alerts, Cases and Account. Administrators also get read-only management lists. Use the browser console for management edits. Departments and audit records require a super administrator.

### PANIC, cancellation and offline replay

1. **Activate or cancel.** Home requires a 2.5-second hold. The PWA uses a three-second countdown. Native Home and the in-app lock screen use the same countdown, three seconds by default or five in Settings. Cancelling before expiry ends the attempt before any API request or offline entry is created.
2. **Capture location.** Onboarding explains foreground permission. HELP reads the phone's existing permission and attempts a bounded GPS lookup. A missing fix produces null coordinates. Settings can request access later or open the phone's settings after permanent denial. Each emergency contact has a separate **My location / Alert only** choice.
3. **Submit once.** The mobile client posts the coordinates, capture time when available, silent flag and an idempotency key to `POST /functions/triggerEmergency`. Overlapping attempts share in-flight work. Network errors and server failures eligible for retry enter the device queue. Replay reuses the original key.
4. **Create the case.** The backend scopes the key to the authenticated user. A database transaction creates the panic alert, allocates the case reference and links the alert to the case. A repeated key can return the existing case ID. Staff acknowledgement is a separate action.
5. **Dispatch notifications.** After commit, the API uses the existing SMSala integration for active response units with on-call status `available` and the survivor's saved contacts. Unit SMS includes the case reference. Contacts receive coordinates only where their own sharing setting permits it. The API also creates staff notifications and attempts push for eligible registered devices. Mobile push registration is currently disabled.
6. **Confirm and track.** Mobile checks the returned success flag and case ID. Feedback distinguishes a confirmed case, delivery problems and a locally saved alert. Silent Mode uses quiet feedback. A confirmed case can start foreground location updates; background updates require separate OS permission. **I'm safe** stops tracking. The phone's SMS composer is never part of this flow.

A survivor who has signed in online with this version can reopen the app offline and queue an incident report. On reconnect, app resume or the next retry while the app is running, the queue checks the signed-in account before sending each item. A phone without internet cannot reach the backend or SMS provider. After the server accepts PANIC, dispatch can proceed even if the app closes. Force-closing the app before submission leaves the item pending until BEKA runs again.

### What the emergency response means

| Mobile or API result | Meaning for the caller |
| --- | --- |
| Local countdown cancelled | The client has not attempted submission. |
| “Saved offline. Will send automatically when connection is restored.” | The device holds a pending item. Staff cannot see that item until a request reaches the backend. |
| “Alert not confirmed. Saved for retry.” | A retryable server failure left the outcome uncertain. Replay uses the same key. |
| `success: true` and a `case_id` | The server confirmed a case. The client can use the returned ID to start tracking. |
| `delivery.channels_failed: true` | The case exists but no successful SMS or staff push request was counted. In-app staff notices are tracked separately. |
| `idempotent: true` | An earlier request created the alert. Replaying the same key returns its case and alert IDs without sending the messages again. |

For an available on-call response unit, the SMS includes **BEKA ALERT [CRITICAL]**, the printable case reference, the map link or “Location unavailable”, and the instruction to open the app. The emergency-contact SMS identifies a BEKA user in urgent need of help and includes the map link only when available and permitted for that contact. The backend uses the configured sender ID, defaulting to `ZCSIF`. See the [dispatch handler](backend/src/routes/functions.js) and [SMS transport](backend/src/lib/sms.js).

### Incident routing, dispatch and evidence access

- **Incident reports.** `submitReport` validates the signed-in request, creates a case and routes it by incident type. Routing selects an active department handling the type, then falls back to VSU. The seed includes VSU, CYBER and CHILD. A department in the database does not imply a dedicated survivor intake screen.
- **Staff response.** Responders acknowledge alerts and update case status. Department administrators assign work. Case updates provide the case timeline; administrative actions also write audit records. The escalation loop periodically finds overdue unacknowledged cases. It runs inside the backend process. Review its concurrency assumptions before deploying multiple API replicas.
- **Evidence.** Uploads go through an authenticated multipart endpoint. Web and mobile clients can request a short-lived file link. File authorization uses the backend and ownership information. Back up the upload directory, including metadata, together with the database.

---

## Key Technical Notes

**Where to debug it.** Begin in [mobile PANIC submission](mobile/src/panic.js), [countdown](mobile/src/usePanicCountdown.js), [offline queue](mobile/src/offlineQueue.js) or [location](mobile/src/location.js). Trace the same key to [the backend handler](backend/src/routes/functions.js) and [SMS transport](backend/src/lib/sms.js). The transaction ends before provider calls. A case can exist even if every notification channel fails. An idempotent replay can confirm that case without dispatching another SMS. Provider HTTP success does not establish handset receipt.

- **Two case identifiers.** A fresh emergency response returns the database ID as `case_id` and the human-readable reference as `case_ref`. A replay can return `idempotent: true` with the original IDs and no new delivery counts. Use the internal ID for subsequent case actions.
- **Permission and sharing are separate.** Native HELP reads OS permission at activation. A phone can supply coordinates for response personnel while an individual trusted contact receives an alert without the coordinates.
- **Evidence has two storage dependencies.** Database restoration alone cannot recover file bytes. Reverse-proxy routing and filesystem ownership metadata participate in file access.
- **Scope and concurrency.** Department filters apply on the API. Assignment and acknowledgement handlers check for competing updates. Handle conflicts by refreshing the record before another staff action.
- **Optional integrations.** The AI provider, mobile push registration and the reserved WhatsApp endpoint have separate enablement states. See [WhatsApp intake](docs/whatsapp-intake.md) and [store submission notes](docs/STORE-SUBMISSION.md).

---

## Database Migration (Step by Step)

Run these steps from the checkout root. The migration SQL is versioned with the API. For an existing installation, first record its deployed revision, back up PostgreSQL and the evidence directory, and rehearse the upgrade against a restored copy. [Upgrade notes](docs/UPGRADE.md)

### Step 1 — Select the database

Choose one PostgreSQL 16 instance. If using an existing BEKA database, use its current connection details and check the database name before applying migrations.

- **Docker Compose, any OS with a running Docker engine.** From the repository root, run `npm run db:up`. Run `docker compose ps db` to check the service. The [development Compose configuration](docker-compose.yml) creates the `beka` database and exposes port 5432. Its local connection string is `postgresql://postgres:postgres@localhost:5432/beka`.
- **Native PostgreSQL, including Windows without WSL or Docker.** Start PostgreSQL using Windows Services, the macOS service installed with your PostgreSQL distribution, or your Linux service manager. For a new database, connect as a PostgreSQL administrator using pgAdmin or psql and run the SQL below. Substitute a locally generated password. Set `DATABASE_URL` to `postgresql://beka_app:PASSWORD@localhost:5432/beka`, URL-encoding special characters in the password.

```sql
CREATE ROLE beka_app LOGIN PASSWORD 'replace_with_your_local_password';
CREATE DATABASE beka OWNER beka_app;
```

### Step 2 — Set the connection and bootstrap identity

Create the local environment files using the [setup instructions](#fresh-rebuild-guide). Set `DATABASE_URL` for the selected instance. Set a random `JWT_SECRET` and the intended `SEED_ADMIN_EMAIL` before seeding. Set `SEED_ADMIN_PASSWORD` through the deployment secret store for a fresh production account.

### Step 3 — Generate and validate the Prisma client

```bash
npm ci
npm --workspace backend run prisma:generate
cd backend
npx prisma validate
cd ..
```

### Step 4 — Review the ordered SQL history

| Migration | Purpose |
| --- | --- |
| `20260724075905_init` | Initial schema, database enums and application tables. |
| `20260724132034_add_email_verified` | Adds the account email verification field. |
| `20261123000000_security_and_mobile` | Extends the schema for mobile and security workflows. Review this SQL when upgrading older data. |
| `20261128000000_rbac_departments` | Introduces departmental routing and role-related database changes. Check existing staff membership after upgrade. |

### Step 5 — Apply pending migrations

```bash
npm run db:deploy
cd backend
npx prisma migrate status
cd ..
```

A fresh database receives the full history. For an upgrade, confirm Prisma reports the intended database and no pending migrations after deployment. If it reports drift or a failed migration, inspect the recorded history and migration SQL before continuing. Develop new migrations against a development database with `npm run db:migrate`. Commit the schema and reviewed SQL together.

### Step 6 — Seed the initial administrator and departments

Run `npm run db:seed` when bootstrapping the installation. The seed creates a verified super administrator or promotes the existing account with the configured email. On an existing account it preserves the password. It inserts missing VSU, CYBER and CHILD departments by code. Review membership and routing in the console. [Seed implementation](backend/prisma/seed.js)

### Step 7 — Prepare resources and file storage

To load the supplied resource directory, run `npm --workspace backend run db:seed:resources` and verify the published contacts. Set `UPLOAD_DIR` to a directory writable by the API service account, mount persistent storage in production and restore the corresponding files if migrating an existing database.

### Step 8 — Verify application access

Start the backend and browser app. Check API health, sign in as the intended administrator, verify the departments, invite a test responder and route a test case. Verify a survivor can open their own case and authorized evidence. Check department restrictions with a second staff account. Use designated test recipients before exercising emergency SMS.

---

## Ownership Transfer Guide

### Existing deployment

Record the deployed commit and identify the accounts that control the repository, DNS, hosting, database, evidence storage and notification services. Grant the incoming maintainer access through their own accounts. Perform the acceptance checks below while the current operator can still recover each service.

### Services and acceptance checks

| Asset | What the incoming maintainer needs | Acceptance check |
| --- | --- | --- |
| Repository | Access to `zcsifvps-projects/safeforall`, branch permissions and the deployed revision | Clone with the new maintainer's own account and build the same revision. |
| Hosting, DNS and TLS | Owner-controlled VPS/host, DNS zone, certificates, process definitions and restart procedure | Locate both Node services and confirm which host serves each public route. |
| PostgreSQL and uploads | Database role, migration history, backup access and evidence storage ownership | Restore into isolation and retrieve a test case and its authorized evidence. |
| Expo and stores | Expo project membership, existing package identifiers, Android signing arrangements, Apple team and store permissions | Produce an internal build under the owning accounts. Preserve the existing application identifiers for an update. |
| Email and SMS | Owner access to SMTP and SMSala accounts, verified sender, billing and delivery reporting | Receive an admin code and both PANIC messages using test recipients. |
| Support, legal and optional AI | Monitored contact inbox, approved operator details and content, provider accounts and an authorized operational contact | Confirm who handles incidents, outages, failed notifications and credential rotation. |

Record recovery contacts and credential locations in the operator’s secret store. Confirm the replacement administrator can receive MFA email and access production backups before removing an outgoing account.

---

## Fresh Rebuild Guide

### Step 1 — Clone and install

Choose a terminal on the computer where you will run BEKA. Install Git, Node.js 20.19 or newer (20.x, 22.x or 24.x) with npm, and either PostgreSQL 16 or Docker with Compose. The native PostgreSQL route works on Windows without WSL or Docker.

| System | Terminal | Local database options |
| --- | --- | --- |
| Windows | PowerShell in a folder you own, such as Documents | PostgreSQL for Windows or a running Docker Desktop engine with Compose |
| macOS | Terminal | Native PostgreSQL or Docker with Compose |
| Linux | Your usual terminal | Native PostgreSQL or Docker Engine with the Compose plugin |
| WSL (optional) | Your Linux distribution’s terminal | PostgreSQL inside the distribution or a Docker engine accessible from WSL |

From the folder where you keep projects, check the prerequisites and clone the repository. If you already have a checkout, open its root and continue at `npm ci`.

```text
git --version
node --version
npm --version
git clone https://github.com/zcsifvps-projects/safeforall.git beka
cd beka
npm ci
```

The root install covers the browser app and backend. For the public website or the full web build, also run `npm --prefix landing ci`. For mobile development, run `npm --prefix mobile ci --legacy-peer-deps`. On Windows, if PowerShell blocks the npm script wrapper, use `npm.cmd` and `npx.cmd` for the commands in this guide.

Create the local configuration files once. Both examples preserve an existing configuration.

**Windows PowerShell**

```powershell
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path app/.env)) { Copy-Item app/.env.example app/.env }
```

**macOS, Linux or WSL**

```sh
test -e backend/.env || cp backend/.env.example backend/.env
test -e app/.env || cp app/.env.example app/.env
```

### Step 2 — Review deployment-specific values

Check `mobile/app.json` for the API address, Expo project and application identifiers. Review public app links in `landing/src/routes/`, the browser API base and Vite proxy target. Keep existing signing identities and package IDs when releasing an update to an installed application.

### Step 3 — Verify public content and services

Check the operator, contact inbox and legal text in [legal configuration](landing/src/lib/legal-config.ts). Verify support-directory phone numbers, response unit availability, the sending email address and registered SMS sender.

### Step 4 — Configure the environment and database

Complete the [environment variables checklist](#environment-variables-checklist) and follow the [database migration steps](#database-migration-step-by-step). For local work, use `NODE_ENV=development` and set `CORS_ORIGINS=http://localhost:5173,http://localhost:3000` in `backend/.env` when using the default local ports. To generate a signing secret in any of the terminals above, run the command below and copy its output into `JWT_SECRET`.

```text
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

### Step 5 — Start the local applications

After migrating the database, open each terminal at the repository root. Keep the processes running while testing. These commands are the same in PowerShell, macOS Terminal and Linux shells.

| Terminal | Command | Open or check |
| --- | --- | --- |
| 1 · Backend | `npm run dev:backend` | [API health](http://localhost:8080/health) should return JSON. |
| 2 · Browser app | `npm run dev:app` | [Survivor login](http://localhost:5173/beka/login) or [staff console](http://localhost:5173/console) |
| 3 · Public website (optional) | `npm run dev:landing` | [Local website](http://localhost:3000) |
| 4 · Mobile development (optional) | `npm run dev:mobile` | Start Expo after configuring a device-reachable API address as described below. |

**Android preview on a physical phone, from any OS.** The phone needs an API address it can reach. For a development tunnel, install `cloudflared` on the computer running the API and run `cloudflared tunnel --url http://localhost:8080` in a separate terminal. Keep it running, open the generated HTTPS address followed by `/health` on the phone, and set `expo.extra.apiUrl` in `mobile/app.json` to that HTTPS address without `/health`. A phone’s `localhost` refers to the phone itself.

From the checkout root, build the preview using your project’s Expo account and signing credentials:

```text
cd mobile
npx eas-cli@latest build -p android --profile preview
cd ..
```

Install the resulting APK on the test phone. With Android platform-tools on your PATH and USB debugging enabled, run `adb devices`, then `adb install -r "path/to/downloaded.apk"` using the actual file path. The URL is embedded at build time. If the tunnel URL changes, update the setting and rebuild the APK.

**Optional shortcut for the existing WSL checkout.** If your project is at `~/beka` and PostgreSQL is installed as a service inside WSL, start it with `sudo service postgresql start`. Use the same root npm commands above. For a quick tunnel, the existing `set-tunnel.sh` helper edits `~/beka/mobile/app.json` and checks API reachability. From `~/beka`, run `bash set-tunnel.sh https://YOUR-ADDRESS.trycloudflare.com` with the actual tunnel URL. The existing WSL preview command from `mobile/` is `EAS_SKIP_AUTO_FINGERPRINT=1 npx eas-cli@latest build -p android --profile preview`.

**Stable test address.** A named Cloudflare Tunnel can publish a test subdomain on your existing domain to the local API at `http://localhost:8080`. Set the mobile API base to that HTTPS hostname and rebuild the preview once. Keep the tunnel and API running for device tests.

### Step 6 — Build, deploy and prepare recovery

BEKA runs on Node.js 20.19 or newer, so it can share a VPS whose other applications use Node 20. Every package in both lockfiles accepts Node 20.19+, so `npm ci` installs without engine warnings. On a server short of memory, build the browser applications on another computer and copy `app/dist` and `landing/dist` across; the server then only needs `npm ci -w backend` for the API. In a service definition set the working directory to `backend/` or `landing/`.

1. **Prepare a release.** Record the source revision and intended database. Provision the operator's HTTPS domains, persistent PostgreSQL database, evidence volume and service credentials. Review the legal/contact content and replace development URLs. Rotate previously exposed credentials before using real accounts.
2. **Build the browser applications.** Install locked dependencies with `npm ci` and `npm --prefix landing ci`. Set the browser API base first, then run `npm run build`. Keep `app/dist` for the PWA and `landing/dist/client` for the public website.
3. **Upgrade the API.** Back up PostgreSQL and the complete upload directory; verify a restore on an isolated system. Set the production environment, generate the Prisma client, then run `npm run db:deploy`. Start the API using `npm run start:backend`. Start landing with `npm run start:landing`. Run both under the operator's process manager. Keep a single escalation loop unless multi-instance behavior has been tested.
4. **Configure the reverse proxy.** Serve `app/dist` with an `index.html` fallback for `/beka/*` and `/console/*`. Forward `/api/` to Express with that prefix stripped. Forward `/uploads/` requests to Express so ownership or signed-link checks still run. Forward public website traffic to the landing Node service.
5. **Build native releases.** Replace the quick tunnel in `mobile/app.json` with the production API, e.g. `https://<app-host>/api` for the proxy layout above. From `mobile/` run `npx eas-cli@latest build -p android --profile production` or `npx eas-cli@latest build -p ios --profile production`. Test the signed artifacts internally before submitting them. The [store submission notes](docs/STORE-SUBMISSION.md) describe the remaining owner tasks.
6. **Verify and recover.** Check public HTTPS health, browser deep links, administrator MFA, case routing and authenticated evidence access. Retain the previous web artifacts, backend release and database backup. If a release fails, check schema compatibility before switching back. Restoring a database backup can discard cases created after the backup; reconcile incoming cases with the response team before a restore.

### Step 7 — Verify the rebuilt system

From the root, `npm --workspace backend test` runs the role-rule suite. From `backend/`, run `npx prisma validate` with a configured database URL. Run `npm run build` in the root for both web applications. From `mobile/`, run `npx expo export --platform android --platform ios` for native JavaScript bundle checks.

| Symptom or test | Expected behavior or first check |
| --- | --- |
| Phone cannot sign in, browser still works | Open the configured API's `/health` from the phone. Check for an expired tunnel, incorrect API prefix or an earlier APK. |
| Admin sign-in code never arrives | Verify SMTP delivery and sender configuration. API logs and the email provider distinguish a rejected request from mail delivery delay. |
| HELP cancelled during countdown | No request, queued event or case. Confirm with the web console before testing a complete activation. |
| Location denied | No repeated permission prompt during HELP. With connectivity the case can be created without coordinates. Check Settings → Safety → Enable location. |
| Repeated taps, timeout or reconnect | Verify one case for the original key and that an offline item leaves the queue after a confirmed response. Test account switching with pending items. Reports and alerts replay only for their recorded account. Older ownerless entries stay on the phone without being submitted. |
| Case appears but no SMS arrives | Check the API token, sender ID, available active units, the survivor's contacts and provider response. Test actual receipt with designated numbers for both groups. Review log access and message-content redaction before enabling live alerts. |
| Evidence upload works but viewing fails | Check the protected upload route, URL prefix, authentication, persistent storage and file ownership metadata. |
| Staff queue appears empty | Check the account's department, case assignment and role. A departmentless staff member sees unrouted cases. |

---

## Project Structure

The browser and native clients call the same Express API. Prisma connects the API to PostgreSQL. Evidence files and their ownership metadata live in a separate upload directory. The public website is a separate server-rendered application. The repository root manages `app` and `backend` as npm workspaces. Landing and mobile have their own lockfiles and installation steps.

| Path | Technology and responsibility | Start here when changing |
| --- | --- | --- |
| [app](app/README.md) | React, Vite, React Router, Tailwind | Routes in `src/App.jsx`, staff interface in `src/console/`, REST client in `src/api/client.js` |
| [mobile](mobile/README.md) | Expo SDK 54, React Native, Expo Router | Screens in `app/`, request and device logic in `src/`, native settings in `app.json`, build profiles in `eas.json` |
| [backend](backend/README.md) | Express, Prisma, PostgreSQL | HTTP handlers in `src/routes/`, entity authorization in `src/policies.js`, role and department rules in `src/lib/rbac.js` |
| [landing](landing/README.md) | React, Vite, Tailwind, static prerender | Pages listed in `src/site.tsx`, operator/contact details in `src/lib/legal-config.ts`, production server in `serve.mjs` |
| [Database schema](backend/prisma/schema.prisma) | Prisma models and database enums | Migrations in `backend/prisma/migrations/`; first-admin and department setup in `backend/prisma/seed.js` |
| [Upgrade notes](docs/UPGRADE.md) | Earlier department migration and smoke checks | Read when upgrading an older installation |
| [WhatsApp reference](docs/whatsapp-intake.md) | Archived intake conversation for future work | Incoming WhatsApp intake is disabled. The API returns HTTP 501. |

---

## Environment Variables Checklist

### Backend, database and integrations

Use [backend/.env.example](backend/.env.example) for the starting keys. The API and Prisma commands must see the same database URL. Store production secrets in the service environment. Commit example values only.

| Location | Setting | Meaning |
| --- | --- | --- |
| Backend | `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` | PostgreSQL connection, token signing secret and token lifetime. Production startup requires a signing secret of at least 32 characters. |
| Backend | `NODE_ENV`, `PORT`, `CORS_ORIGINS` | Set production mode and allowed browser origins. The API defaults to port 8080. |
| Initial seed | `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Bootstrap the designated owner. The production seed requires a strong password of at least 12 characters. |
| Backend email | `SMTP_HOST`, `SMTP_PORT`, `BREVO_SMTP_LOGIN`, `BREVO_SMTP_KEY`, `SMTP_FROM` | Brevo SMTP delivers registration, verification, password-reset, staff-invitation and administrator sign-in codes. Verify the sender in Brevo. Existing deployments can continue using `SMTP_USER` and `SMTP_PASS`. Keep admin MFA enabled in production. |
| Backend SMS | `AFRICALA_API_TOKEN`, `SMS_SENDER_ID` | SMSala credentials and registered sender identity. The code defaults the sender to `ZCSIF`. |
| Evidence | `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `PUBLIC_UPLOAD_BASE` | Persistent storage path, size limit and URL prefix. The URL prefix must reach the protected Express handler. |
| Backend integrations | `ESCALATION_MINUTES`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `AI_ENABLED` | Escalation threshold and optional AI configuration. Review external data processing before enabling AI for real cases. |
| Admin authentication | `ADMIN_MFA` | Controls administrator email verification at login. Verify SMTP before enabling production access. |
| Consent | `CONSENT_VERSION` | Identifies the consent text version recorded by account flows. |
| AI models | `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GROQ_MODEL`, `AI_TIMEOUT_MS` | Optional model and timeout overrides. Check provider availability for the configured models. |

The default token lifetime is `7d`. Brevo SMTP defaults to `smtp-relay.brevo.com:587`. Set `BREVO_SMTP_LOGIN` to the SMTP login from Brevo, `BREVO_SMTP_KEY` to its SMTP key and `SMTP_FROM` to a sender verified in Brevo. Keep secrets in the backend environment rather than source control. Email requests now return an error when the provider is missing or rejects delivery. Administrator MFA is enabled unless `ADMIN_MFA=off`. The default AI request timeout is `12000` milliseconds. The example environment sets the upload limit to 25 MiB. If `MAX_UPLOAD_BYTES` is absent, the route falls back to 8 MiB. The `LLM_PROVIDER` entry in the example is a legacy placeholder. Configure the provider-specific keys above for the current AI implementation.

### Browser, public website and native builds

| Component | Setting | Where to set it |
| --- | --- | --- |
| Vite browser app | `VITE_API_BASE_URL` | Build-time public API prefix, normally `/api`. Start from [app/.env.example](app/.env.example). |
| Vite development proxy | `BACKEND_URL` | Development process environment when forwarding to a different API target. |
| Public website server | `HOST`, `PORT` | Landing service environment. Defaults are `0.0.0.0` and `3000`. |
| Expo client | `expo.extra.apiUrl`, `expo.extra.eas.projectId` | Build configuration in [mobile/app.json](mobile/app.json). The API address must be reachable from the phone. |
| EAS preview command | `EAS_SKIP_AUTO_FINGERPRINT` | Set to `1` in the optional WSL preview shortcut. Build profiles are in [mobile/eas.json](mobile/eas.json). |

---

## Login Portals

| Audience | Configured destination | Local route |
| --- | --- | --- |
| Survivor | [Sign in](https://app.safe4all.online/beka/login) or [register](https://app.safe4all.online/beka/register) | [Local survivor login](http://localhost:5173/beka/login) |
| Responder or department administrator | [Staff console](https://app.safe4all.online/console) | [Local console](http://localhost:5173/console) |
| Super administrator | [Staff console](https://app.safe4all.online/console), using the platform account | [Local console](http://localhost:5173/console) |
| Native user | Installed BEKA app, with the API address embedded at build time | Use the phone tunnel or a reachable test API. |
| Public visitor | [BekaSafeZambia website](https://safe4all.online) | [Local public site](http://localhost:3000) |

---

## Roadmap

The following are release checks and deferred work visible in this revision. Record the tested commit, environment, device and outcome for each release check.

| Area | Next verifiable milestone |
| --- | --- |
| Physical-device testing | Test a signed build against the intended API. Verify countdown cancellation, a confirmed alert, denied GPS permission, per-contact location privacy, tracking and **I'm safe**. |
| Offline replay | Verify one case after reconnection. Verify that a second account cannot send the first account’s queued items, including after a cold start. |
| Provider delivery | Using designated test contacts and response units, confirm SMS receipt for both groups and receipt of administrator MFA email. Review SMS logging for exposure of numbers and message text. |
| Deployment recovery | Restore a database and its evidence files together in isolation. Verify private file access, role boundaries, deep links and the deployed API base. |
| Mobile release | Replace the temporary API address, complete internal Android/iOS testing and record store submission and signing ownership. |
| Deferred integrations | WhatsApp intake has an archived reference. Native push registration is disabled. Any activation requires a separate implementation and delivery test. |

---

## Author

BEKA · BekaSafeZambia lists the **Zambian Cybersecurity Initiative Foundation (ZCSIF)** as its operator. The repository commit history records individual contributions.

[Project repository](https://github.com/zcsifvps-projects/safeforall) · [Project contact](mailto:support@safe4all.zm) · [Operator details](landing/src/lib/legal-config.ts)
