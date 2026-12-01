import { halve } from './doodle'
import { settings } from './settings.svelte'
import type { Doodle, Payload } from './payload'
import type { CompressedPhoto, PhotoLevel } from './photo'

export type Mode = 'sound-send' | 'sound-receive' | 'light-send' | 'light-receive'

export const MODES: { id: Mode; label: string }[] = [
  { id: 'sound-send', label: 'Send sound' },
  { id: 'sound-receive', label: 'Receive sound' },
  { id: 'light-send', label: 'Send light' },
  { id: 'light-receive', label: 'Receive light' },
]

function initialMode(): Mode {
  const hash = location.hash.slice(1)
  if (MODES.some((m) => m.id === hash)) return hash as Mode
  return hash === 'listen' ? 'sound-receive' : 'sound-send'
}

export interface Attachment extends CompressedPhoto {
  source: Blob
  level: PhotoLevel
  url: string
}

export const ui = $state<{
  mode: Mode
  text: string
  photo: Attachment | null
  doodle: Doodle | null
  lock: boolean
  panel: 'log' | 'settings' | null
  loop: boolean
  relay: boolean
  drawing: boolean
  sending: boolean
  receiving: boolean
  woken: { mode: Mode; at: number } | null
  standby: 'off' | 'waiting' | 'armed'
}>({
  mode: initialMode(),
  text: 'hello',
  photo: null,
  doodle: null,
  lock: false,
  panel: null,
  loop: false,
  relay: false,
  drawing: false,
  sending: false,
  receiving: false,
  woken: null,
  standby: 'off',
})

export function draft(carrier: 'sound' | 'light'): Payload {
  const from = settings.name || undefined
  if (carrier === 'sound' && ui.photo) return { kind: 'photo', photo: ui.photo.photo, from }
  if (ui.doodle) return { kind: 'doodle', doodle: carrier === 'light' ? halve(ui.doodle) : ui.doodle, from }
  return { kind: 'text', text: ui.text, from }
}
