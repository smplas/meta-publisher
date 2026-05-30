'use client'

import { useRef, useState } from 'react'
import { useToast } from '@/components/Toast'
import { registerUploadAction, requestUploadAction } from './actions'

const ACCEPT = 'image/*,video/*'

type UploadState = 'idle' | 'requesting' | 'uploading' | 'registering'

export function AssetUploadForm() {
  const { toast } = useToast()
  const [state, setState] = useState<UploadState>('idle')
  const [progress, setProgress] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const isBusy = state !== 'idle'

  async function uploadFile(file: File) {
    setState('requesting')
    setProgress(0)

    // Step 1 — ask the server for a signed upload URL.
    const ticket = await requestUploadAction({
      filename: file.name,
      mimeType: file.type,
      size: file.size,
    })
    if (!ticket.ok) {
      setState('idle')
      toast(ticket.error, 'error')
      return
    }

    // Step 2 — PUT the bytes directly to Supabase. XMLHttpRequest so
    // we get a real upload progress bar (fetch doesn't expose progress
    // for request bodies in browsers).
    setState('uploading')
    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', ticket.uploadUrl, true)
        xhr.setRequestHeader('Authorization', `Bearer ${ticket.token}`)
        xhr.setRequestHeader('Content-Type', file.type)
        xhr.setRequestHeader('x-upsert', 'false')
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100))
        }
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve()
          else reject(new Error(`Supabase upload ${xhr.status}: ${xhr.responseText.slice(0, 200)}`))
        }
        xhr.onerror = () => reject(new Error('Network error during upload'))
        xhr.send(file)
      })
    } catch (err) {
      setState('idle')
      setProgress(0)
      toast(err instanceof Error ? err.message : 'Upload failed', 'error')
      return
    }

    // Step 3 — register the asset in publisher_assets so it shows up in the grid.
    setState('registering')
    const reg = await registerUploadAction({
      storagePath: ticket.storagePath,
      filename: file.name,
      mimeType: file.type,
      size: file.size,
    })
    setState('idle')
    setProgress(0)
    if (reg.ok) {
      toast(`Uploaded ${file.name}`, 'success')
      formRef.current?.reset()
    } else {
      toast(reg.error, 'error')
    }
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) void uploadFile(f)
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) void uploadFile(f)
  }

  const label =
    state === 'requesting'
      ? 'Preparing upload…'
      : state === 'uploading'
        ? `Uploading… ${progress}%`
        : state === 'registering'
          ? 'Finishing up…'
          : null

  return (
    <form ref={formRef} className="mb-6">
      <input
        ref={inputRef}
        type="file"
        name="file"
        accept={ACCEPT}
        onChange={onFileChange}
        className="hidden"
        disabled={isBusy}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        disabled={isBusy}
        className={`w-full rounded-2xl border-2 border-dashed p-10 text-center transition-colors relative overflow-hidden ${
          dragOver
            ? 'border-gray-900 bg-lime/30'
            : 'border-gray-200 bg-white hover:border-gray-300'
        } ${isBusy ? 'opacity-90 cursor-wait' : 'cursor-pointer'}`}
      >
        {isBusy ? (
          <>
            <p className="text-sm font-medium text-gray-900 relative z-10">{label}</p>
            {state === 'uploading' && (
              <div
                className="absolute inset-y-0 left-0 bg-lime/40 transition-all"
                style={{ width: `${progress}%` }}
              />
            )}
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-gray-900">
              Drop a file here or click to browse
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Images (JPG, PNG, WebP) or videos (MP4, MOV) up to 50&nbsp;MB · uploads go
              directly to Supabase
            </p>
          </>
        )}
      </button>
    </form>
  )
}
