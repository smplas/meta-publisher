# Security Policy

## Reporting a vulnerability

Please report security issues privately to **security@smpl.no**. We'll
acknowledge receipt within a few business days and keep you updated as we
investigate and ship a fix. Please don't open public issues for security
problems.

## Handling secrets

This app integrates with live third-party APIs (the Meta Marketing API,
Google OAuth, Supabase, Anthropic, and optionally Stripe). All credentials
are supplied via environment variables — see `.env.local.example`.

- Never commit a real `.env.local`, access token, service-role key, client
  secret or webhook signing secret.
- Rotate any credential that may have been exposed.
- The Supabase service-role key and the Meta access token grant broad
  access — store them only in your hosting provider's encrypted environment
  settings, never in the repo.
- Sign-in is restricted to the domains listed in `ALLOWED_EMAIL_DOMAINS`;
  keep that list tight.
- The `/api/cron/*` endpoints are protected by `CRON_SECRET` — set a strong
  random value (`openssl rand -hex 32`).
