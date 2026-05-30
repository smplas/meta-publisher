# Meta Publisher

A self-hostable web app for planning, launching and monitoring Meta
(Instagram + Facebook) ad campaigns — AI-assisted ad copy, reusable audience
presets, an asset library, one-click launch to the Meta Marketing API, and a
performance view with AI-generated recommendations.

Built with **Next.js** (App Router), **NextAuth** (Google sign-in),
**Supabase** (Postgres + Storage), the **Anthropic API** (ad-copy
generation) and the **Meta Marketing API**. Stripe → Conversions API
forwarding is optional.

## Features

- **Launch composer** — pick an audience preset, attach assets, generate
  on-brand copy variants, set targeting + budget, and publish a *paused*
  campaign in one click (so nothing goes live until you say so).
- **AI ad copy** — Claude drafts copy variants from your landing page and
  brand description, biased by what has actually performed before.
- **Audience presets** — reusable persona + age-band + voice bundles.
- **Asset library** — upload images/videos once, reuse them across launches.
- **Performance view** — pull live insights and get prioritised, concrete
  next actions.

## Quickstart

```bash
npm install
cp .env.local.example .env.local   # then fill it in
npm run dev
```

1. Fill in `.env.local` — Google OAuth, Supabase, Anthropic, the Meta
   Marketing API credentials, the allowed sign-in domains, your brand
   description, and default targeting.
2. Apply the SQL in `supabase/migrations/` to your Supabase project.
3. Run `npm run dev` and sign in with an email on `ALLOWED_EMAIL_DOMAINS`.

See `.env.local.example` for the full list of configuration variables.

## Configuration highlights

| Variable | Purpose |
| --- | --- |
| `ALLOWED_EMAIL_DOMAINS` / `NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS` | Restrict sign-in to your team's email domains |
| `BRAND_DESCRIPTION` | One-line description of your product, markets and voice — injected into the AI prompts |
| `DEFAULT_TARGETING_COUNTRIES` | Comma-separated ISO country codes for default targeting |
| `DEFAULT_INTEREST_IDS` | Comma-separated Meta interest IDs to attach by default |
| `META_ACCESS_TOKEN` / `META_AD_ACCOUNT_ID` / `META_PAGE_ID` / `META_INSTAGRAM_ACTOR_ID` | Meta Marketing API credentials |
| `ANTHROPIC_API_KEY` | Powers AI ad-copy generation |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase project |

## Security

This app talks to live ad-account APIs and stores credentials in environment
variables. Read [`SECURITY.md`](SECURITY.md) before deploying, and never
commit a real `.env.local`.

## Built by SmplCo

We build AI-assisted products for founders and teams. Want this customised
and run for your company?
→ <https://smpl.as/contact?utm_source=github&utm_campaign=oss-meta-publisher>

## License

MIT — see [`LICENSE`](LICENSE).
