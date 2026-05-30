// Shared Anthropic client. The SDK reads ANTHROPIC_API_KEY from env
// automatically; we just memoise the instance.
//
// Default model is haiku-4-5: fast, cheap, more than capable for the
// short-form copy + UI helpers the app asks of it. Tasks that genuinely
// need bigger thinking can override per-call.

import Anthropic from '@anthropic-ai/sdk'

export const DEFAULT_MODEL = 'claude-haiku-4-5-20251001'

let _client: Anthropic | null = null

export function anthropic(): Anthropic {
  if (_client) return _client
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY is not set')
  }
  _client = new Anthropic()
  return _client
}
