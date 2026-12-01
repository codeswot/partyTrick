import { inked } from './doodle'
import type { Payload } from './payload'

async function toFile(payload: Payload): Promise<File | null> {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  if (payload.kind === 'photo') {
    const ext = payload.photo.type === 'image/webp' ? 'webp' : 'jpg'
    return new File([payload.photo.bytes as Uint8Array<ArrayBuffer>], `party-trick-${stamp}.${ext}`, { type: payload.photo.type })
  }
  if (payload.kind === 'doodle') {
    const { doodle } = payload
    const scale = Math.round(512 / doodle.size)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = doodle.size * scale
    const g = canvas.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.fillStyle = '#f3f6f1'
    for (let y = 0; y < doodle.size; y++) for (let x = 0; x < doodle.size; x++) if (inked(doodle, x, y)) g.fillRect(x * scale, y * scale, scale, scale)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob && new File([blob], `party-trick-${stamp}.png`, { type: 'image/png' })
  }
  return null
}

export function canSave(payload: Payload | null | undefined): boolean {
  return payload?.kind === 'photo' || payload?.kind === 'doodle'
}

export async function savePayload(payload: Payload): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = await toFile(payload)
  if (!file) return 'cancelled'
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Party Trick' })
      return 'shared'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'saved'
}
