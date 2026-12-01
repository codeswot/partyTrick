export interface Settings {
  pin: string
  name: string
  auto: boolean
  feel: boolean
}

const KEY = 'party-trick:settings'
const OLD_PIN_KEY = 'party-trick:pin'
const DEFAULTS: Settings = { pin: '', name: '', auto: false, feel: true }

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null
    if (saved) return { ...DEFAULTS, ...saved }
    return { ...DEFAULTS, pin: localStorage.getItem(OLD_PIN_KEY) ?? '' }
  } catch {
    return { ...DEFAULTS }
  }
}

export const settings = $state<Settings>(load())

export function saveSettings(changes: Partial<Settings>): void {
  Object.assign(settings, changes)
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
    localStorage.removeItem(OLD_PIN_KEY)
  } catch {
    return
  }
}

export function savePin(pin: string): void {
  saveSettings({ pin })
}
