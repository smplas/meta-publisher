'use client'

import { useTransition, useState } from 'react'
import { useToast } from '@/components/Toast'
import { deleteAssetAction } from './actions'
import type { Asset } from '@/lib/assets'

function formatBytes(n: number | null): string {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function AssetCard({ asset }: { asset: Asset }) {
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()
  const [confirming, setConfirming] = useState(false)

  function onDelete() {
    startTransition(async () => {
      const res = await deleteAssetAction(asset.id)
      if (res.ok) {
        toast(`Deleted ${asset.filename ?? 'asset'}`, 'success')
      } else {
        toast(res.error, 'error')
        setConfirming(false)
      }
    })
  }

  return (
    <div className="group relative bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="aspect-square bg-gray-50 relative">
        {asset.media_type === 'video' ? (
          <video
            src={asset.public_url}
            className="w-full h-full object-cover"
            muted
            playsInline
            preload="metadata"
            onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
            onMouseLeave={(e) => {
              e.currentTarget.pause()
              e.currentTarget.currentTime = 0
            }}
          />
        ) : (
          // Plain <img> rather than next/image so we don't need to register
          // the Supabase Storage host in next.config — the bucket is public
          // and these are admin-only views with light traffic.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={asset.public_url}
            alt={asset.filename ?? ''}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        )}
        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider bg-black/60 text-white">
          {asset.media_type}
        </span>
      </div>
      <div className="p-3">
        <p className="text-xs font-medium text-gray-900 truncate" title={asset.filename ?? ''}>
          {asset.filename ?? 'unnamed'}
        </p>
        <p className="text-[11px] text-gray-500 mt-0.5">
          {formatBytes(asset.size_bytes)} · {formatDate(asset.created_at)}
        </p>
        <div className="mt-2 flex items-center justify-between">
          <a
            href={asset.public_url}
            target="_blank"
            rel="noreferrer"
            className="text-[10px] font-mono uppercase tracking-wider text-gray-500 hover:text-gray-900 transition-colors"
          >
            Open →
          </a>
          {confirming ? (
            <div className="flex gap-1">
              <button
                onClick={onDelete}
                disabled={isPending}
                className="text-[10px] font-mono uppercase tracking-wider text-pink hover:text-pink-light disabled:opacity-50"
              >
                {isPending ? '…' : 'Confirm'}
              </button>
              <span className="text-[10px] text-gray-300">/</span>
              <button
                onClick={() => setConfirming(false)}
                disabled={isPending}
                className="text-[10px] font-mono uppercase tracking-wider text-gray-500 hover:text-gray-900"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirming(true)}
              className="text-[10px] font-mono uppercase tracking-wider text-gray-400 hover:text-gray-900 transition-colors opacity-0 group-hover:opacity-100"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function AssetGrid({ assets }: { assets: Asset[] }) {
  if (assets.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
        <p className="text-sm text-gray-500">
          No assets yet — drop a file above to get started.
        </p>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {assets.map((a) => (
        <AssetCard key={a.id} asset={a} />
      ))}
    </div>
  )
}
