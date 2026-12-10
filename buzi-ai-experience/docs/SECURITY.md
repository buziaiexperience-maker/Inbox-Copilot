# Security policy

## Secrets
- No secret is ever committed. `.env` is git-ignored; `.env.example` holds names only.
- OAuth tokens (YouTube refresh token, Instagram long-lived token) are stored AES-256-GCM encrypted with `DATA_ENCRYPTION_KEY`. They are never returned by the API or written to logs; the logger redacts token-like fields.
- Production refuses to start without `SESSION_SECRET` and `DATA_ENCRYPTION_KEY`.

## Access
- Roles: viewer, editor and admin. Admin-only actions: operating mode, budget, brand, platform accounts and resuming publishing.
- Passwords are hashed with scrypt. Logins are rate-limited (5 per 15 min per IP + email).
- Session cookies are HMAC-signed, HttpOnly and SameSite=Strict, Secure in production, and expire after `SESSION_HOURS`.
- CSRF: every state-changing request needs the `x-buzi-request: 1` header (a cross-site form cannot set it).
- Headers: CSP, X-Frame-Options DENY, nosniff and HSTS in production.
- `/public-media` serves only the Reel and cover of approved episodes, through HMAC-signed links that expire.

## AI-specific
- Prompt injection: retrieved content is wrapped as untrusted data; agents can't call tools that change anything; outputs are schema-validated; publishing decisions are made in code.
- Agents can't widen their own permissions. Only the orchestrator changes state, along allowed transitions.

## Operations
- Every human and system action is in `audit_log`.
- Kill switch: any editor can stop all publishing instantly; only an admin can resume.
- Reporting a vulnerability: open a private security advisory on the repository.
