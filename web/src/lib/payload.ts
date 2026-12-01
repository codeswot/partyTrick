export interface Photo {
  bytes: Uint8Array
  type: 'image/webp' | 'image/jpeg'
}

export interface Doodle {
  size: 16 | 32
  bits: Uint8Array
}

export type Payload = (
  | { kind: 'text'; text: string; hops?: number }
  | { kind: 'photo'; photo: Photo }
  | { kind: 'doodle'; doodle: Doodle }
) & { from?: string }

export function describePayload(payload: Payload): string {
  if (payload.kind === 'text') return payload.text
  if (payload.kind === 'photo') return `Photo, ${payload.photo.bytes.length} bytes`
  return 'Drawing'
}
