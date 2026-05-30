import Anthropic from '@anthropic-ai/sdk'

// Single Anthropic client for all the app's AI features (brief auto-draft,
// ad-copy generation, performance recommender, chat). Reuses one instance
// so prompt-cache hits work across calls within a request.
let _client: Anthropic | null = null

export function getAnthropic(): Anthropic {
  if (_client) return _client
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not set')
  }
  _client = new Anthropic({ apiKey })
  return _client
}

// Prefer Sonnet for the launcher / recommender / chat (cheap + smart
// enough). Reserve Opus for the brief auto-draft (one-shot, quality
// matters more than latency or cost).
export const MODELS = {
  sonnet: 'claude-sonnet-4-6',
  opus: 'claude-opus-4-7',
  haiku: 'claude-haiku-4-5-20251001',
} as const
