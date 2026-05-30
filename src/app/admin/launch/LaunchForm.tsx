'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useToast } from '@/components/Toast'
import {
  analyzeLandingPageAction,
  launchCampaignAction,
  pauseCampaignAction,
  type CopyVariant,
  type LandingAnalysis,
  type LaunchResult,
} from './actions'
import {
  PerformanceMemoryPanel,
  type PerformersByAudience,
} from './PerformanceMemoryPanel'
import type { Asset } from '@/lib/assets'
import { AUDIENCE_PRESETS, type AudienceKey } from '@/lib/audiences'
import { DEFAULT_PLACEMENT_POSITIONS, PLACEMENT_OPTIONS } from '@/lib/meta'

const DEFAULT_DESTINATION = 'https://example.com/landing'

const CTAS = [
  { value: 'LEARN_MORE', label: 'Learn more' },
  { value: 'SIGN_UP', label: 'Sign up' },
  { value: 'SUBSCRIBE', label: 'Subscribe' },
  { value: 'DOWNLOAD', label: 'Download' },
  { value: 'SHOP_NOW', label: 'Shop now' },
  { value: 'GET_OFFER', label: 'Get offer' },
  { value: 'BOOK_TRAVEL', label: 'Book now' },
  { value: 'CONTACT_US', label: 'Contact us' },
] as const

const OBJECTIVES = [
  { value: 'OUTCOME_TRAFFIC', label: 'Traffic — landing page visits', help: 'Optimises for link clicks. Best for getting people onto a page.' },
  { value: 'OUTCOME_AWARENESS', label: 'Awareness — reach', help: 'Maximises unique people who see the ad. Cheaper, less intent.' },
  { value: 'OUTCOME_ENGAGEMENT', label: 'Engagement — views', help: 'Optimises for video views / post engagement. Top-of-funnel.' },
  { value: 'OUTCOME_LEADS', label: 'Leads — form submissions', help: 'Only if your landing page is a lead form Meta can read.' },
] as const

// A synthetic "blank" variant always sits at the top of the variants
// list — the user can pick this to write copy from scratch instead of
// starting from an AI suggestion.
const BLANK_VARIANT: CopyVariant = {
  angle: 'Write from scratch',
  primaryText: '',
  headline: null,
}

function defaultCampaignName(): string {
  const d = new Date()
  const stamp = d.toISOString().slice(0, 10) // YYYY-MM-DD
  return `Campaign ${stamp}`
}

type InterestOption = { id: string; label: string; audienceSizeNote: string }

export function LaunchForm({
  assets,
  countries,
  interestOptions,
  defaultInterestIds,
  performersByAudience,
}: {
  assets: Asset[]
  countries: { code: string; label: string }[]
  interestOptions: InterestOption[]
  defaultInterestIds: string[]
  performersByAudience: PerformersByAudience
}) {
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()
  const [isAnalyzing, startAnalyzeTransition] = useTransition()

  const [result, setResult] = useState<Extract<LaunchResult, { ok: true }> | null>(null)
  // Multi-select: each launch can include up to 5 assets and Meta auto-
  // matches each one to the placements its aspect ratio fits best.
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [audience, setAudience] = useState<AudienceKey | ''>('')
  const [analysis, setAnalysis] = useState<LandingAnalysis | null>(null)

  // Targeting overrides — initialised to the global defaults.
  const [selectedCountries, setSelectedCountries] = useState<string[]>(
    countries.map((c) => c.code),
  )
  const [selectedPositions, setSelectedPositions] = useState<string[]>([
    ...DEFAULT_PLACEMENT_POSITIONS,
  ])
  const [selectedInterestIds, setSelectedInterestIds] =
    useState<string[]>(defaultInterestIds)
  // Default expanded so countries + placements + interests are visible at
  // a glance — the previous collapsed-by-default state hid useful knobs.
  const [targetingOpen, setTargetingOpen] = useState(true)

  // ── Step 3: copy ────────────────────────────────────────────────
  //
  // The "chosen variant" is the spine of Step 3 — it owns the message +
  // headline that get sent to Meta. The chosen variant slot starts at
  // null (nothing picked yet), and gets stamped to either an AI variant
  // OR a special BLANK_VARIANT when the user clicks Write from scratch.
  // The message/headline inputs live inside the chosen card so the user
  // edits in place without scrolling back and forth.
  const [chosenIdx, setChosenIdx] = useState<number | null>(null)
  const [message, setMessage] = useState<string>('')
  const [headline, setHeadline] = useState<string>('')
  const [novelty, setNovelty] = useState<number>(30)

  const [cta, setCta] = useState<string>('LEARN_MORE')
  const [objective, setObjective] = useState<string>('OUTCOME_TRAFFIC')
  // Default to live — review happens in the launcher, not in Ads Manager.
  // Flip off only when you specifically want to eyeball it in Meta first.
  const [goLive, setGoLive] = useState<boolean>(true)

  const audiencePreset = audience ? AUDIENCE_PRESETS[audience] : null

  const linkRef = useRef<HTMLInputElement>(null)

  // Compose the variant list for Step 3: blank-slate option first, then
  // the AI variants (if analysis has fired).
  const variants: CopyVariant[] = analysis
    ? [BLANK_VARIANT, ...analysis.copyVariants]
    : [BLANK_VARIANT]

  function toggleAsset(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 5) {
        toast('Max 5 assets per launch', 'info')
        return prev
      }
      return [...prev, id]
    })
  }

  function pickVariant(i: number) {
    setChosenIdx(i)
    const v = variants[i]
    if (!v) return
    setMessage(v.primaryText)
    setHeadline(v.headline ?? '')
    if (v !== BLANK_VARIANT) {
      toast(`Picked "${v.angle}"`, 'info')
    }
  }

  function fillFromPerformer(copyText: string) {
    // Treat past-winner clicks as "write from scratch starting from this
    // seed". Drop into the blank slot at index 0.
    setChosenIdx(0)
    setMessage(copyText)
    setHeadline('')
    toast('Filled from past winner', 'info')
  }

  function onAnalyze() {
    if (!audience) {
      toast('Pick an audience first — the AI tailors copy around it.', 'error')
      return
    }
    const url = linkRef.current?.value.trim() || DEFAULT_DESTINATION
    startAnalyzeTransition(async () => {
      const res = await analyzeLandingPageAction(url, audience, novelty)
      if (res.ok) {
        setAnalysis(res.analysis)
        toast(
          res.analysis.sourceTitle
            ? `Analyzed "${res.analysis.sourceTitle}" for ${AUDIENCE_PRESETS[audience].label}`
            : 'Analysis ready',
          'success',
        )
        // Auto-adopt the AI's CTA + objective — user can still override.
        setCta(res.analysis.recommendedCta)
        setObjective(res.analysis.recommendedObjective)
        // If no choice has been made yet, default-select the first AI
        // variant (offset by 1 because BLANK_VARIANT lives at index 0).
        if (chosenIdx === null && res.analysis.copyVariants.length > 0) {
          setChosenIdx(1)
          setMessage(res.analysis.copyVariants[0].primaryText)
          setHeadline(res.analysis.copyVariants[0].headline ?? '')
        }
      } else {
        toast(res.error, 'error')
      }
    })
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (selectedIds.length === 0) {
      toast('Pick at least one asset', 'error')
      return
    }
    if (!audience) {
      toast('Pick an audience first', 'error')
      return
    }
    if (chosenIdx === null || !message.trim()) {
      toast('Pick or write the ad copy in step 3', 'error')
      return
    }
    if (selectedCountries.length === 0) {
      toast('Pick at least one country', 'error')
      return
    }
    if (selectedPositions.length === 0) {
      toast('Pick at least one placement', 'error')
      return
    }
    const fd = new FormData(e.currentTarget)
    fd.set('assetIds', selectedIds.join(','))
    fd.set('audience', audience)
    fd.set('message', message)
    fd.set('headline', headline)
    fd.set('callToAction', cta)
    fd.set('objective', objective)
    fd.set('countries', selectedCountries.join(','))
    fd.set('positions', selectedPositions.join(','))
    fd.set('interestIds', selectedInterestIds.join(','))
    fd.set('goLive', String(goLive))
    startTransition(async () => {
      const res = await launchCampaignAction(fd)
      if (res.ok) {
        setResult(res)
        toast(
          res.status === 'ACTIVE'
            ? `Launched live: ${res.name}`
            : `Launched paused: ${res.name}`,
          'success',
        )
      } else {
        toast(res.error, 'error')
      }
    })
  }

  if (assets.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
        <p className="text-sm text-gray-500 mb-3">
          The launcher needs at least one uploaded asset.
        </p>
        <Link
          href="/admin/assets"
          className="inline-block text-xs font-mono uppercase tracking-wider text-gray-900 hover:text-gray-700 transition-colors"
        >
          Open library →
        </Link>
      </div>
    )
  }

  if (result) {
    return (
      <SuccessPanel
        result={result}
        reset={() => {
          setResult(null)
          setAnalysis(null)
          setSelectedIds([])
          setChosenIdx(null)
          setMessage('')
          setHeadline('')
        }}
      />
    )
  }

  // Step gating — used to colour each step's circle. A step is "active"
  // (lime) when its precondition is met; otherwise it stays grey until
  // the user has done the upstream work. Pure visual hint — never blocks
  // interaction.
  const stepDone = {
    audience: audience !== '',
    assets: selectedIds.length > 0,
    copy: chosenIdx !== null && message.trim().length > 0,
    targeting: selectedCountries.length > 0 && selectedPositions.length > 0,
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* ── Step 1: audience ─────────────────────────────────────── */}
      <Step
        number={1}
        done={stepDone.audience}
        title="Pick the audience"
        subtitle="Drives the AI voice and the Meta age band. Everything downstream tailors to this choice."
        right={
          audiencePreset && (
            <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
              Age · {audiencePreset.ageMin}–{audiencePreset.ageMax}
            </span>
          )
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.values(AUDIENCE_PRESETS).map((p) => {
            const selected = audience === p.key
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setAudience(p.key)}
                className={`text-left p-4 rounded-xl border-2 transition-all ${
                  selected
                    ? 'border-lime-bright bg-lime/20 shadow-sm'
                    : 'border-gray-100 hover:border-gray-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 text-sm">{p.label}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{p.tagline}</p>
                  </div>
                  {selected && (
                    <span className="w-5 h-5 rounded-full bg-lime-bright flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-gray-900" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </Step>

      {/* ── Step 2: assets ────────────────────────────────────────── */}
      <Step
        number={2}
        done={stepDone.assets}
        title="Pick one or more assets"
        subtitle="Each selected asset becomes its own ad in the same ad set — Meta auto-matches creative to placement. Include a 9:16 video AND a 1:1 or 4:5 image for full Reels + Feed coverage."
        right={
          <div className="flex items-center gap-3">
            {selectedIds.length > 0 && (
              <span className="font-mono text-[10px] uppercase tracking-wider text-gray-900">
                {selectedIds.length} selected
              </span>
            )}
            <Link
              href="/admin/assets"
              className="font-mono text-[10px] uppercase tracking-wider text-gray-500 hover:text-gray-900"
            >
              Library →
            </Link>
          </div>
        }
      >
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {assets.map((a) => {
            const order = selectedIds.indexOf(a.id)
            const selected = order >= 0
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => toggleAsset(a.id)}
                className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                  selected ? 'border-lime-bright shadow-lg' : 'border-transparent hover:border-gray-200'
                }`}
              >
                {a.media_type === 'video' ? (
                  <video
                    src={a.public_url}
                    className="w-full h-full object-cover"
                    muted
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.public_url}
                    alt={a.filename ?? ''}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                )}
                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full text-[9px] font-mono uppercase tracking-wider bg-black/60 text-white">
                  {a.media_type}
                </span>
                {selected && (
                  <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-lime-bright flex items-center justify-center font-mono text-[10px] font-semibold text-gray-900">
                    {order + 1}
                  </span>
                )}
                {selected && (
                  <span className="absolute inset-0 bg-lime/15 pointer-events-none" />
                )}
              </button>
            )
          })}
        </div>
      </Step>

      {/* ── Step 3: copy — the dominant section ───────────────────── */}
      <Step
        number={3}
        done={stepDone.copy}
        title="Pick your copy"
        subtitle="Click Analyze to draft 3 angles — or write from scratch. Past winners for this audience are right above, click any chip to reuse it."
        right={
          analysis && (
            <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
              {variants.length - 1} AI variant{variants.length - 1 === 1 ? '' : 's'}
            </span>
          )
        }
      >
        <div className="space-y-5">
          {/* Performance memory chips */}
          <PerformanceMemoryPanel
            audience={audience}
            performersByAudience={performersByAudience}
            onUse={fillFromPerformer}
          />

          {/* Destination URL + Novelty slider + Analyze button */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-3">
            <Field label="Destination URL" hint="Add UTMs here if you want them tracked.">
              <input
                ref={linkRef}
                name="link"
                type="url"
                required
                defaultValue={DEFAULT_DESTINATION}
                className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
              />
            </Field>

            <div className="flex flex-wrap items-end gap-4">
              <label className="flex-1 min-w-[14rem]">
                <span className="text-xs font-medium text-gray-900 block mb-1">
                  Novelty <span className="font-mono text-gray-500">· {novelty}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={novelty}
                  onChange={(e) => setNovelty(Number(e.target.value))}
                  className="w-full accent-gray-900"
                />
                <span className="text-[11px] text-gray-500 block mt-1">
                  0% = stay close to what worked · 100% = go wild
                </span>
              </label>
              <button
                type="button"
                onClick={onAnalyze}
                disabled={isAnalyzing || isPending || !audience}
                title={!audience ? 'Pick an audience first' : ''}
                className="shrink-0 px-4 py-2 rounded-md bg-gray-900 text-white text-xs font-mono uppercase tracking-wider hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isAnalyzing ? 'Analyzing…' : analysis ? 'Re-analyze →' : 'Analyze with AI →'}
              </button>
            </div>
          </div>

          {/* Variant cards — the obvious next action after Analyze */}
          <div className="space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
              Choose the copy this campaign will ship with
            </p>
            <div className="space-y-2.5">
              {variants.map((v, i) => (
                <VariantCard
                  key={i}
                  index={i}
                  variant={v}
                  selected={chosenIdx === i}
                  message={chosenIdx === i ? message : v.primaryText}
                  headline={chosenIdx === i ? headline : v.headline ?? ''}
                  onPick={() => pickVariant(i)}
                  onMessageChange={setMessage}
                  onHeadlineChange={setHeadline}
                />
              ))}
            </div>
            {!analysis && (
              <p className="text-[11px] text-gray-500">
                Or click <strong className="text-gray-900">Analyze with AI</strong> above
                to draft 3 angles for the {audiencePreset?.label ?? 'chosen'} persona.
              </p>
            )}
          </div>

          {/* CTA + Objective pills */}
          {analysis && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-gray-50/40 p-4">
              <Field label="Call to action">
                <select
                  value={cta}
                  onChange={(e) => setCta(e.target.value)}
                  className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                >
                  {CTAS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Objective"
                hint={OBJECTIVES.find((o) => o.value === objective)?.help ?? ''}
              >
                <select
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                >
                  {OBJECTIVES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </div>
      </Step>

      {/* ── Step 4: targeting + budget ────────────────────────────── */}
      <Step
        number={4}
        done={stepDone.targeting}
        title="Targeting & budget"
        subtitle="Defaults: your configured target countries, Instagram-only placements. Most launches won't need to change anything here."
        right={
          <button
            type="button"
            onClick={() => setTargetingOpen((x) => !x)}
            className="font-mono text-[10px] uppercase tracking-wider text-gray-500 hover:text-gray-900"
          >
            {targetingOpen ? 'Collapse' : 'Edit'}
          </button>
        }
      >
        {/* Always-visible summary line + budget */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-1">
          <Summary label="Countries" value={`${selectedCountries.length} of ${countries.length}`} />
          <Summary label="Placements" value={`${selectedPositions.length} selected`} />
          <Summary
            label="Age band"
            value={
              audiencePreset
                ? `${audiencePreset.ageMin}–${audiencePreset.ageMax}`
                : 'pick audience'
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-5">
          <Field label="Campaign name" hint="Internal label — also used as the prefix for ad set + ad names.">
            <input
              name="name"
              required
              defaultValue={defaultCampaignName()}
              className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
            />
          </Field>
          <Field label="Daily budget (NOK)" hint="Minimum 20 NOK.">
            <input
              name="dailyBudgetNok"
              type="number"
              min={20}
              step={10}
              required
              defaultValue={50}
              className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
            />
          </Field>
        </div>

        {targetingOpen && (
          <div className="space-y-5 text-xs mt-6 pt-5 border-t border-gray-100">
            {/* Countries */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="font-mono uppercase tracking-wider text-gray-500">
                  Countries · {selectedCountries.length} of {countries.length} selected
                </p>
                <div className="flex gap-3 text-[10px] font-mono uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setSelectedCountries(countries.map((c) => c.code))}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCountries([])}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    None
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {countries.map((c) => {
                  const on = selectedCountries.includes(c.code)
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() =>
                        setSelectedCountries((prev) =>
                          on ? prev.filter((x) => x !== c.code) : [...prev, c.code],
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors ${
                        on
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      <span
                        className={`font-mono text-[10px] ${
                          on ? 'text-white/60' : 'text-gray-400'
                        }`}
                      >
                        {c.code}
                      </span>
                      <span>{c.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Placements */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="font-mono uppercase tracking-wider text-gray-500">
                  Placements · {selectedPositions.length} selected
                </p>
                <div className="flex gap-3 text-[10px] font-mono uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPositions(PLACEMENT_OPTIONS.map((p) => p.position))
                    }
                    className="text-gray-500 hover:text-gray-900"
                  >
                    All (IG + FB)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPositions([...DEFAULT_PLACEMENT_POSITIONS])}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    IG only
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PLACEMENT_OPTIONS.map((p) => {
                  const on = selectedPositions.includes(p.position)
                  return (
                    <button
                      key={p.position}
                      type="button"
                      onClick={() =>
                        setSelectedPositions((prev) =>
                          on ? prev.filter((x) => x !== p.position) : [...prev, p.position],
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors ${
                        on
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
              {selectedPositions.length === 0 && (
                <p className="text-[11px] text-pink mt-2">
                  Nothing selected — Meta will reject this. Pick at least one
                  placement.
                </p>
              )}
            </div>

            {/* Interests — OR'd into Meta's flexible_spec.interests. More
                selected = BROADER audience (people interested in ANY of
                them match). Keep the default list short — adding narrower
                interests pre-data shrinks the pool faster than it sharpens
                it. */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="font-mono uppercase tracking-wider text-gray-500">
                  Interests · {selectedInterestIds.length} selected{' '}
                  <span className="text-gray-400 normal-case tracking-normal">
                    (OR'd — more = broader)
                  </span>
                </p>
                <div className="flex gap-3 text-[10px] font-mono uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedInterestIds(interestOptions.map((i) => i.id))
                    }
                    className="text-gray-500 hover:text-gray-900"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInterestIds([])}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    None (broad)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {interestOptions.map((opt) => {
                  const on = selectedInterestIds.includes(opt.id)
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSelectedInterestIds((prev) =>
                          on
                            ? prev.filter((x) => x !== opt.id)
                            : [...prev, opt.id],
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition-colors ${
                        on
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          on ? 'text-white/60' : 'text-gray-400'
                        }`}
                      >
                        {opt.audienceSizeNote}
                      </span>
                    </button>
                  )
                })}
              </div>
              {selectedInterestIds.length === 0 && (
                <p className="text-[11px] text-gray-500 mt-2">
                  No interests = broad targeting (country + age + creative
                  signal only). Fine for established creative, slower learning
                  for fresh ad sets.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedCountries(countries.map((c) => c.code))
                setSelectedPositions([...DEFAULT_PLACEMENT_POSITIONS])
                setSelectedInterestIds(defaultInterestIds)
              }}
              className="text-[10px] font-mono uppercase tracking-wider text-gray-500 hover:text-gray-900"
            >
              Reset to defaults
            </button>
          </div>
        )}
      </Step>

      {/* ── Step 5: review + launch ──────────────────────────────── */}
      <Step
        number={5}
        done={false}
        title="Review & launch"
        subtitle="One ad set, one campaign, one ad per selected asset. The toggle controls whether it goes live immediately."
      >
        <ReviewSummary
          audience={audiencePreset?.label ?? 'not picked'}
          assetCount={selectedIds.length}
          message={message}
          countries={selectedCountries.length}
          placements={selectedPositions.length}
        />

        <div className="flex items-center justify-between gap-4 flex-wrap mt-5">
          <label className="flex items-center gap-2 text-xs text-gray-500 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={goLive}
              onChange={(e) => setGoLive(e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
            <span>
              {goLive ? (
                <>
                  Go live immediately. Spending starts as soon as Meta picks up impressions —
                  usually within minutes.
                </>
              ) : (
                <>
                  Create <strong className="font-mono uppercase text-gray-900">PAUSED</strong>.
                  You&apos;ll need to unpause from Meta Ads Manager.
                </>
              )}
            </span>
          </label>
          <button
            type="submit"
            disabled={isPending || selectedIds.length === 0 || !audience || chosenIdx === null}
            title={
              selectedIds.length === 0
                ? 'Pick at least one asset'
                : !audience
                  ? 'Pick an audience'
                  : chosenIdx === null
                    ? 'Pick or write the copy in step 3'
                    : ''
            }
            className="px-5 py-2.5 rounded-md bg-gray-900 text-white text-sm font-mono uppercase tracking-wider hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isPending
              ? `Launching${selectedIds.length > 1 ? ` ${selectedIds.length} ads` : ''}…`
              : `Launch ${selectedIds.length || ''} ${selectedIds.length === 1 ? 'ad' : 'ads'} ${goLive ? 'live' : 'paused'} →`}
          </button>
        </div>
      </Step>
    </form>
  )
}

// ─── Sub-components ────────────────────────────────────────────────

function Step({
  number,
  done,
  title,
  subtitle,
  right,
  children,
}: {
  number: number
  done: boolean
  title: string
  subtitle?: string
  right?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="bg-white rounded-2xl border border-gray-100 p-6">
      <header className="flex items-start justify-between gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold transition-colors ${
              done
                ? 'bg-lime-bright text-gray-900'
                : 'bg-gray-100 text-gray-500'
            }`}
          >
            {number}
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-900 text-sm">{title}</h2>
            {subtitle && (
              <p className="text-xs text-gray-500 mt-0.5 max-w-2xl">{subtitle}</p>
            )}
          </div>
        </div>
        {right && <div className="shrink-0 mt-1">{right}</div>}
      </header>
      <div className="pl-0 sm:pl-10">{children}</div>
    </section>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: React.ReactNode
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-gray-900 block mb-1">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-gray-500 block mt-1">{hint}</span>}
    </label>
  )
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500 mb-0.5">
        {label}
      </p>
      <p className="text-sm text-gray-900">{value}</p>
    </div>
  )
}

// The selectable copy card. Renders the variant as either a compact
// teaser (when not selected) or a full edit-in-place form (when picked).
// Selecting expands the card and reveals the message + headline inputs
// so the user edits exactly the words that will ship.
function VariantCard({
  variant,
  selected,
  message,
  headline,
  onPick,
  onMessageChange,
  onHeadlineChange,
}: {
  index: number
  variant: CopyVariant
  selected: boolean
  message: string
  headline: string
  onPick: () => void
  onMessageChange: (v: string) => void
  onHeadlineChange: (v: string) => void
}) {
  const isBlank = variant.primaryText === '' && variant.angle === 'Write from scratch'

  return (
    <div
      className={`rounded-xl border-2 transition-all ${
        selected
          ? 'border-lime-bright bg-lime/10 shadow-sm'
          : 'border-gray-100 bg-white hover:border-gray-300'
      }`}
    >
      <button
        type="button"
        onClick={onPick}
        className="w-full text-left p-4"
        aria-pressed={selected}
      >
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
              selected
                ? 'border-lime-bright bg-lime-bright'
                : 'border-gray-300 bg-white'
            }`}
          >
            {selected && (
              <span className="h-2 w-2 rounded-full bg-gray-900" />
            )}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
                {variant.angle}
              </span>
              {!isBlank && (
                <span className="font-mono text-[10px] text-gray-400">
                  {variant.primaryText.length} chars
                </span>
              )}
            </div>
            {isBlank && !selected ? (
              <p className="text-sm text-gray-500 italic">
                Start from a blank slate. Write your own primary text and headline.
              </p>
            ) : (
              <p className="text-sm text-gray-900 leading-relaxed">
                {variant.primaryText}
              </p>
            )}
            {!selected && variant.headline && (
              <p className="text-xs text-gray-500 mt-1.5">
                Headline: <span className="text-gray-700">{variant.headline}</span>
              </p>
            )}
          </div>
        </div>
      </button>

      {selected && (
        <div className="border-t border-lime/60 bg-white/60 px-4 py-4 space-y-3 rounded-b-xl">
          <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
            Edit before it ships
          </p>
          <Field
            label="Primary text"
            hint="Shown above the asset on Instagram. Under 125 characters keeps it from getting truncated."
          >
            <textarea
              value={message}
              onChange={(e) => onMessageChange(e.target.value)}
              required
              rows={3}
              className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:border-gray-900 resize-y"
            />
          </Field>
          <Field
            label="Headline (optional)"
            hint="Only shown on some Feed placements. ≤ 27 chars before truncation."
          >
            <input
              value={headline}
              onChange={(e) => onHeadlineChange(e.target.value)}
              maxLength={40}
              className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
            />
          </Field>
        </div>
      )}
    </div>
  )
}

function ReviewSummary({
  audience,
  assetCount,
  message,
  countries,
  placements,
}: {
  audience: string
  assetCount: number
  message: string
  countries: number
  placements: number
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <Summary label="Audience" value={audience} />
        <Summary
          label="Assets"
          value={`${assetCount} ad${assetCount === 1 ? '' : 's'}`}
        />
        <Summary label="Countries" value={`${countries}`} />
        <Summary label="Placements" value={`${placements}`} />
      </div>
      {message && (
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500 mb-1">
            Primary text
          </p>
          <p className="text-sm text-gray-900 leading-relaxed">{message}</p>
        </div>
      )}
    </div>
  )
}

function SuccessPanel({
  result,
  reset,
}: {
  result: Extract<LaunchResult, { ok: true }>
  reset: () => void
}) {
  const { toast } = useToast()
  const [paused, setPaused] = useState<boolean>(result.status === 'PAUSED')
  const [isPausing, startPause] = useTransition()
  const isLive = !paused

  function onPause() {
    if (!confirm(`Pause "${result.name}"? Spending stops within a minute. You can re-enable from Meta Ads Manager.`)) {
      return
    }
    startPause(async () => {
      const res = await pauseCampaignAction(result.campaignId)
      if (res.ok) {
        setPaused(true)
        toast('Campaign paused', 'success')
      } else {
        toast(res.error, 'error')
      }
    })
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-8">
      <div className="flex items-start gap-4">
        <div className="w-8 h-8 rounded-full bg-lime flex items-center justify-center flex-shrink-0">
          <svg className="w-4 h-4 text-gray-900" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-semibold text-gray-900">
              Campaign created — {result.ads.length} ad{result.ads.length === 1 ? '' : 's'}
            </h2>
            <span
              className={`font-mono uppercase tracking-wider text-[9px] px-1.5 py-0.5 rounded-full ${
                isLive ? 'bg-lime text-gray-900' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {isLive ? 'LIVE' : 'PAUSED'}
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            <span className="font-medium text-gray-900">{result.name}</span>{' '}
            {isLive
              ? 'is delivering. Insights show up in /admin/performance within ~15 minutes of the first impression.'
              : 'is paused — unpause from Meta Ads Manager when ready.'}
          </p>

          <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="font-mono uppercase tracking-wider text-gray-500">Campaign ID</dt>
              <dd className="font-mono text-gray-900 mt-0.5">{result.campaignId}</dd>
            </div>
            <div>
              <dt className="font-mono uppercase tracking-wider text-gray-500">Ad set ID</dt>
              <dd className="font-mono text-gray-900 mt-0.5">{result.adSetId}</dd>
            </div>
          </dl>

          <div className="mt-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500 mb-2">
              Ads created
            </p>
            <ul className="space-y-1.5">
              {result.ads.map((ad) => (
                <li
                  key={ad.adId}
                  className="flex items-center justify-between gap-3 text-xs bg-gray-50 rounded-md px-3 py-2"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="font-mono uppercase tracking-wider text-[9px] px-1.5 py-0.5 rounded-full bg-black/70 text-white shrink-0">
                      {ad.mediaType}
                    </span>
                    <span className="truncate text-gray-900">
                      {ad.assetFilename ?? '(unnamed)'}
                    </span>
                  </span>
                  <span className="font-mono text-gray-500 shrink-0">{ad.adId}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-5 flex gap-3 flex-wrap">
            <a
              href={result.manageUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block px-4 py-2 rounded-md bg-gray-900 text-white text-xs font-mono uppercase tracking-wider hover:bg-gray-700 transition-colors"
            >
              Open in Meta Ads Manager →
            </a>
            {isLive && (
              <button
                type="button"
                onClick={onPause}
                disabled={isPausing}
                className="inline-block px-4 py-2 rounded-md bg-pink text-gray-900 text-xs font-mono uppercase tracking-wider hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {isPausing ? 'Pausing…' : 'Pause campaign'}
              </button>
            )}
            <button
              type="button"
              onClick={reset}
              className="inline-block px-4 py-2 rounded-md border border-gray-200 text-gray-900 text-xs font-mono uppercase tracking-wider hover:bg-gray-50 transition-colors"
            >
              Launch another
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
