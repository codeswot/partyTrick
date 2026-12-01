import { describePayload, type Payload } from './payload'

export interface LogEntry {
  id: number
  direction: 'sent' | 'received'
  text: string
  photoUrl?: string
  payload?: Payload
  via?: string
  at: number
  repeats: number
}

export const DEDUPE_MS = 2000
export const REPEAT_MS = 60_000
export const KEPT_ENTRIES = 100

export interface LogStore {
  load(): string | null
  save(json: string): void
}

const STORAGE_KEY = 'party-trick:log'

export const browserStore: LogStore = {
  load() {
    try {
      return localStorage.getItem(STORAGE_KEY)
    } catch {
      return null
    }
  },
  save(json) {
    try {
      localStorage.setItem(STORAGE_KEY, json)
    } catch {
      return
    }
  },
}

export const memoryStore = (): LogStore => {
  let kept: string | null = null
  return { load: () => kept, save: (json) => (kept = json) }
}

export function photoUrl(payload: Payload): string | undefined {
  if (payload.kind !== 'photo') return undefined
  return URL.createObjectURL(new Blob([payload.photo.bytes as Uint8Array<ArrayBuffer>], { type: payload.photo.type }))
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

function pack(payload: Payload | undefined): unknown {
  if (!payload) return undefined
  if (payload.kind === 'photo') return { ...payload, photo: { ...payload.photo, bytes: toBase64(payload.photo.bytes) } }
  if (payload.kind === 'doodle') return { ...payload, doodle: { ...payload.doodle, bits: toBase64(payload.doodle.bits) } }
  return payload
}

function unpack(stored: any): Payload | undefined {
  if (!stored) return undefined
  if (stored.kind === 'photo') return { ...stored, photo: { ...stored.photo, bytes: fromBase64(stored.photo.bytes) } }
  if (stored.kind === 'doodle') return { ...stored, doodle: { ...stored.doodle, bits: fromBase64(stored.doodle.bits) } }
  return stored
}

function keyOf(payload: Payload): string {
  const body = payload.kind === 'doodle' ? payload.doodle.bits.join() : describePayload(payload)
  return `${payload.from ?? ''}|${payload.kind}:${body}`
}

export class MessageLog {
  entries = $state<LogEntry[]>([])
  private nextId = 1
  private lastReceived = new Map<string, { at: number; id: number }>()

  constructor(private store: LogStore = memoryStore()) {
    try {
      const saved = JSON.parse(store.load() ?? '[]') as (Omit<LogEntry, 'payload'> & { payload?: unknown })[]
      this.entries = saved.map((e) => {
        const payload = unpack(e.payload)
        return { ...e, payload, photoUrl: payload ? photoUrl(payload) : undefined }
      })
      this.nextId = Math.max(0, ...this.entries.map((e) => e.id)) + 1
    } catch {
      this.entries = []
    }
  }

  addSent(message: Payload | string, via: string, at = Date.now()): void {
    const payload: Payload = typeof message === 'string' ? { kind: 'text', text: message } : message
    const entry = { direction: 'sent' as const, text: describePayload(payload), photoUrl: photoUrl(payload), payload, via, at, repeats: 0 }
    this.entries.unshift({ id: this.nextId++, ...entry })
    this.save()
  }

  addReceived(message: Payload | string, via?: string, at = Date.now()): boolean {
    const payload: Payload = typeof message === 'string' ? { kind: 'text', text: message } : message
    const key = keyOf(payload)
    const last = this.lastReceived.get(key)
    const newest = this.entries.find((e) => e.direction === 'received')
    const window = last !== undefined && newest?.id === last.id ? REPEAT_MS : DEDUPE_MS
    if (last !== undefined && at - last.at < window) {
      last.at = at
      const entry = this.entries.find((e) => e.id === last.id)
      if (entry) entry.repeats++
      this.save()
      return false
    }
    const id = this.nextId++
    this.lastReceived.set(key, { at, id })
    this.entries.unshift({ id, direction: 'received', text: describePayload(payload), photoUrl: photoUrl(payload), payload, via, at, repeats: 0 })
    this.save()
    return true
  }

  clear(): void {
    for (const e of this.entries) if (e.photoUrl) URL.revokeObjectURL(e.photoUrl)
    this.entries = []
    this.lastReceived.clear()
    this.save()
  }

  private save(): void {
    for (const e of this.entries.splice(KEPT_ENTRIES)) if (e.photoUrl) URL.revokeObjectURL(e.photoUrl)
    const plain = this.entries.map(({ photoUrl: _, payload, ...rest }) => ({ ...rest, payload: pack(payload) }))
    this.store.save(JSON.stringify(plain))
  }
}

export const messageLog = new MessageLog(browserStore)
