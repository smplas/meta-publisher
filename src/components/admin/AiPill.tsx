// Tiny inline marker for features powered by an LLM. Drop it next to
// any header / button / panel where the user is interacting with AI
// output, so the "this thinks for itself" surface is visually obvious.
export function AiPill({
  size = 'sm',
  tone = 'lime',
}: {
  size?: 'xs' | 'sm'
  tone?: 'lime' | 'mute'
}) {
  const sizes = {
    xs: 'text-[8px] px-1 py-px tracking-[0.15em]',
    sm: 'text-[9px] px-1.5 py-0.5 tracking-[0.18em]',
  }
  const tones = {
    lime: 'bg-lime-bright text-gray-900',
    mute: 'bg-gray-100 text-gray-600',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full font-mono uppercase font-semibold ${sizes[size]} ${tones[tone]}`}
    >
      AI
    </span>
  )
}
