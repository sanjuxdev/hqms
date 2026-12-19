# Deployment guide

## Single-host container

1. Provision a managed PostgreSQL database (Supabase Postgres) and copy the
   pooled connection string. Use `?sslmode=require`.
2. Build the image:
   ```bash
   docker build --build-arg VITE_AUTH_MODE=local -t hqms .
   ```
   `VITE_AUTH_MODE=supabase` switches the login page to the server-mediated
   Google PKCE flow; it never embeds a Supabase key in the browser bundle.
3. Set runtime environment variables in the hosting platform:
   - `HQMS_DB_URL` — Postgres connection string
   - `HQMS_COOKIE_SECURE=1` — requires HTTPS (terminate TLS at the platform/proxy)
   - `HQMS_AUTH_MODE=local` or `supabase`
   - `HQMS_DEV=0` — disables demo seeding and `/api/sim/*`
   - `HQMS_KIOSK_KEY` — optional shared secret for kiosk registration; if set,
     put the kiosk behind a reverse proxy that injects `X-Kiosk-Key` or pair it
     with a reception session
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` when
     using Supabase Auth (server-side only)
4. Apply migrations once (the container command runs `alembic upgrade head`
   on start):
   ```bash
   alembic upgrade head
   ```
5. Verify:
   - `GET /api/health` returns `{"status":"ok"}`
   - `GET /login` signs in with a real staff account
   - `/kiosk.html` and `/display.html` load without a session
   - `/display.html` updates over `/api/stream` (and falls back to polling)
6. Create the first production admin with the local CLI or SQL against the
   `users` table using an Argon2 hash. Do not deploy `HQMS_DEV=1`.

## Security checklist

- Session cookie is HttpOnly + SameSite=Lax (+ Secure when `HQMS_COOKIE_SECURE=1`).
- CSRF double-submit via `hqms_csrf` cookie + `X-CSRF-Token` header.
- Login rate limiting and session limits are server-side.
- CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and
  `Permissions-Policy` are attached by middleware.
- No patient identifiers exist in the schema; kiosk/display show ticket codes only.
- `queue_events` and `auth_events` are append-only (PostgreSQL triggers).
