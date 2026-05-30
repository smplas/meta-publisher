// Audience presets for the Launch composer.
//
// Each preset bundles three things that need to move together:
//
//   1. The age band sent to Meta targeting. Meta's absolute floor is 13.
//      ⚠️ For audiences targeting under-18 in the EU/EEA, Meta enforces DSA
//      rules: you can only target by age + gender + location. Interest,
//      behavioural, Custom Audience, Lookalike, and Pixel-based targeting
//      are all stripped from the EU portion of the audience. Don't bother
//      layering interest targeting on an under-18 EU audience — Meta ignores
//      it.
//   2. A voice prompt injected into the AI ad-copy generator so the
//      generated copy actually speaks to that persona — not a blended
//      "everyone" tone that lands with nobody.
//   3. A UI label + tagline shown on the form.
//
// The two presets below are GENERIC EXAMPLES — replace them with the
// audiences that matter for your product. Everything downstream reads these
// dynamically (via AUDIENCE_PRESETS / audienceKeys), so you can add, remove
// or rename presets here without touching anything else.

export type AudienceKey = 'primary_user' | 'decision_maker'

export type AudiencePreset = {
  key: AudienceKey
  label: string
  tagline: string
  ageMin: number
  ageMax: number
  // Goes straight into the analyser system prompt to lock the voice.
  voicePrompt: string
}

export const AUDIENCE_PRESETS: Record<AudienceKey, AudiencePreset> = {
  primary_user: {
    key: 'primary_user',
    label: 'Primary User',
    tagline: 'The people who actually use the product',
    ageMin: 18,
    ageMax: 34,
    voicePrompt: `THE AUDIENCE IS THE PRIMARY USER OF THE PRODUCT.
Write copy that speaks DIRECTLY to the person who will use it day to day.

  - "you" = the user
  - Lead with the outcome they personally get, the friction it removes, and
    how it fits the way they already work or live.
  - Keep the language concrete and specific to their world — avoid generic
    "everyone" claims that land with nobody.

Tone: direct, confident, peer-to-peer. Talk with them, not at them.`,
  },
  decision_maker: {
    key: 'decision_maker',
    label: 'Decision Maker',
    tagline: 'The people who evaluate, choose and pay',
    ageMin: 30,
    ageMax: 55,
    voicePrompt: `THE AUDIENCE IS THE DECISION MAKER / BUYER (not the end user).
Write copy that speaks to the person who evaluates, approves and pays.

  - They care about: outcomes they can measure, lower risk, time saved, and
    value for what they're already spending.
  - Address the "is this worth it / am I making the right call" question.
  - Do NOT speak to the end user directly — they are the beneficiary, not
    the audience here.

Tone: respectful, credible, concrete. Like talking to a peer who has to
justify the decision to someone else.`,
  },
}

export function getAudience(key: string | null | undefined): AudiencePreset | null {
  if (!key) return null
  if (key in AUDIENCE_PRESETS) return AUDIENCE_PRESETS[key as AudienceKey]
  return null
}

export function audienceKeys(): AudienceKey[] {
  return Object.keys(AUDIENCE_PRESETS) as AudienceKey[]
}
