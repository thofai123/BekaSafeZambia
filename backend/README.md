# BEKA API

Express serves authentication, role-scoped records, reporting, alert handling and evidence uploads. Prisma stores application data in PostgreSQL. The health endpoint is `GET /health`.

Follow the [root setup](../README.md#run-locally-in-wsl) for installation, migrations and startup. The server reads `backend/.env` and defaults to port 8080.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL`, `JWT_SECRET` | Database connection and token signing. Use at least 32 random characters for the production signing secret. |
| `PORT`, `NODE_ENV`, `CORS_ORIGINS` | Listener port, runtime mode and comma-separated browser origins. |
| `SMTP_HOST`, `SMTP_PORT`, `BREVO_SMTP_LOGIN`, `BREVO_SMTP_KEY`, `SMTP_FROM` | Brevo SMTP delivery of account verification, password resets, admin codes and staff invitations. The sender address must be verified in Brevo. `SMTP_USER` and `SMTP_PASS` remain supported for existing deployments. |
| `AFRICALA_API_TOKEN`, `SMS_SENDER_ID` | SMS delivery. |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | Optional server-side AI providers. |
| `UPLOAD_DIR` | Persistent storage for evidence files served through the API. |

The backend runs JavaScript directly. From the project root, generate the Prisma client with `npm --workspace backend run prisma:generate` and run access-control tests with `npm --workspace backend test`. For deployment set `NODE_ENV=production`, configure the allowed origins and delivery providers, apply the checked-in migrations and start the service as described in the root guide. WhatsApp intake is disabled.
