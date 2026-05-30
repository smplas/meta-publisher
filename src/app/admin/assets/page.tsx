import { PageHeader } from '@/components/admin/PageHeader'
import { listAssets } from '@/lib/assets'
import { AssetUploadForm } from './AssetUploadForm'
import { AssetGrid } from './AssetGrid'

export const dynamic = 'force-dynamic'

export default async function AssetsPage() {
  const assets = await listAssets()
  const videoCount = assets.filter((a) => a.media_type === 'video').length
  const imageCount = assets.length - videoCount

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Assets"
        subtitle="Videos and images for ad creatives. Drop in After Effects exports, the launcher pulls from here."
        right={
          assets.length > 0 ? (
            <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
              {imageCount} image{imageCount === 1 ? '' : 's'} · {videoCount} video{videoCount === 1 ? '' : 's'}
            </span>
          ) : null
        }
      />

      <AssetUploadForm />
      <AssetGrid assets={assets} />
    </div>
  )
}
