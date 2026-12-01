import { MAX_PAYLOAD_BYTES } from './modem'
import type { Photo } from './payload'
import { packPhoto, unpackPhoto } from './photo-wire'

export const PHOTO_LEVELS = [
  { id: 'low', label: 'Low', pieces: 2 },
  { id: 'medium', label: 'Medium', pieces: 4 },
  { id: 'high', label: 'High', pieces: 8 },
] as const

export type PhotoLevel = (typeof PHOTO_LEVELS)[number]['id']

const PIECE_HEADER_BYTES = 4

export function photoBudget(level: PhotoLevel): number {
  return PHOTO_LEVELS.find((l) => l.id === level)!.pieces * (MAX_PAYLOAD_BYTES - PIECE_HEADER_BYTES)
}

export interface CompressedPhoto {
  wire: Uint8Array
  photo: Photo
  width: number
  height: number
}

const SIDES = [192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32, 24, 16]
const QUALITIES = [0.5, 0.35, 0.25, 0.15, 0.08, 0.03]
const DECENT_QUALITY = 0.25

function writableType(): Photo['type'] {
  const probe = document.createElement('canvas')
  probe.width = probe.height = 1
  return probe.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
}

export async function compressPhoto(file: Blob, budget: number): Promise<CompressedPhoto> {
  const bitmap = await createImageBitmap(file)
  const type = writableType()
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d', { alpha: false })!
  const longest = Math.max(bitmap.width, bitmap.height)
  let fallback: CompressedPhoto | null = null
  try {
    for (const side of SIDES) {
      const scale = Math.min(1, side / longest)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      g.imageSmoothingQuality = 'high'
      g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of QUALITIES) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
        const wire = blob && packPhoto(new Uint8Array(await blob.arrayBuffer()))
        if (!wire || wire.length > budget) continue
        const result = { wire, photo: unpackPhoto(wire)!, width: canvas.width, height: canvas.height }
        if (quality >= DECENT_QUALITY) return result
        fallback ??= result
        break
      }
    }
  } finally {
    bitmap.close()
  }
  if (!fallback) throw new Error('This photo can’t be made small enough to send.')
  return fallback
}
