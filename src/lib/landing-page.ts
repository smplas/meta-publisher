// Helpers for reading the landing page a launching campaign points at.
// Used by the Launch page's AI auto-draft.

export type LandingMeta = {
  url: string
  title: string | null
  description: string | null
  ogImage: string | null
  // First few hundred words of body copy with HTML stripped — handed to
  // the LLM so it has the actual page content to draft against, not just
  // the og tags.
  bodyExcerpt: string | null
}

// Fetch the page and pull a few useful signals. Never throws — returns
// nulls if the page is unreachable or malformed.
export async function fetchLandingMeta(url: string): Promise<LandingMeta> {
  let html = ''
  try {
    const res = await fetch(url, {
      // Pretend to be a browser; many CDN/edge providers (Vercel,
      // Cloudflare, etc.) reject empty or curl-style user agents.
      headers: { 'User-Agent': 'Mozilla/5.0 MetaPublisher/1.0' },
      // 8s timeout via AbortController so we don't hang the action.
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) html = await res.text()
  } catch {
    return { url, title: null, description: null, ogImage: null, bodyExcerpt: null }
  }

  return {
    url,
    title: extractMeta(html, 'og:title') ?? extractTitle(html),
    description: extractMeta(html, 'og:description') ?? extractMeta(html, 'description'),
    ogImage: extractMeta(html, 'og:image'),
    bodyExcerpt: extractBodyExcerpt(html),
  }
}

function extractMeta(html: string, key: string): string | null {
  // Look for both `name=` and `property=` variants, either attribute order.
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escapeRe(key)}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escapeRe(key)}["']`, 'i'),
  ]
  for (const re of patterns) {
    const m = html.match(re)
    if (m) return decodeEntities(m[1])
  }
  return null
}

function extractTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  return m ? decodeEntities(m[1].trim()) : null
}

function extractBodyExcerpt(html: string): string | null {
  // Strip script/style/svg blocks, then tags, collapse whitespace, take
  // the first ~2000 chars — plenty of context for a one-shot Claude draft
  // without blowing the prompt budget.
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<[^>]+>/g, ' ')
  text = decodeEntities(text).replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 2000) : null
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}
