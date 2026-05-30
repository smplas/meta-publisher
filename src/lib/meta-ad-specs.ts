// What Meta wants for Instagram ad assets — single source of truth for
// the UI's asset checklist and for the AI analyser's prompt.
//
// Numbers are Meta's recommended specs as of v22 (2026). We bias toward
// the larger end of the spec so a single export covers all placements
// without forced downscaling.

export type AspectRatio = '9:16' | '1:1' | '4:5'
export type MediaKind = 'image' | 'video'

export type AdFormatSpec = {
  ratio: AspectRatio
  kind: MediaKind | 'either'
  pixels: string // e.g. "1080×1920"
  placements: string[] // human labels of placements this serves
  notes: string
}

// Full inventory the AI analyser can recommend from. Keep this list
// tight — these are the formats your product will actually ship.
export const INSTAGRAM_AD_FORMATS: AdFormatSpec[] = [
  {
    ratio: '9:16',
    kind: 'video',
    pixels: '1080×1920',
    placements: ['Reels', 'Stories'],
    notes:
      'Vertical full-bleed. Highest reach on Instagram. MP4 / MOV, ≤ 60s for Stories, ≤ 90s for Reels. Sound on, captions strongly recommended.',
  },
  {
    ratio: '1:1',
    kind: 'either',
    pixels: '1080×1080',
    placements: ['Feed', 'Explore'],
    notes:
      'Square — the safe default for Feed. Image or 15–60s video. Works in carousels too.',
  },
  {
    ratio: '4:5',
    kind: 'either',
    pixels: '1080×1350',
    placements: ['Feed'],
    notes:
      'Tall portrait — eats the most vertical real estate in Feed without being cropped. Higher CTR than 1:1 in many tests.',
  },
  {
    ratio: '9:16',
    kind: 'image',
    pixels: '1080×1920',
    placements: ['Stories', 'Reels static cards'],
    notes:
      'Vertical still — pairs with vertical video for static creative tests, or covers Stories when video isn’t ready.',
  },
]

// Aspect-ratio detector for an uploaded asset, given its dimensions.
// Returns the closest spec ratio or null if it doesn't match any.
export function classifyAspect(
  width: number | null,
  height: number | null,
): AspectRatio | null {
  if (!width || !height) return null
  const r = width / height
  // Tolerances ~3% to absorb minor encoding rounding.
  if (Math.abs(r - 9 / 16) < 0.03) return '9:16'
  if (Math.abs(r - 1) < 0.03) return '1:1'
  if (Math.abs(r - 4 / 5) < 0.03) return '4:5'
  return null
}
