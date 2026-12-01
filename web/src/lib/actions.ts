export type Use =
  | { kind: 'link'; url: string }
  | { kind: 'wifi'; network: string; password: string }
  | { kind: 'invoice'; uri: string; sats: number | null }
  | { kind: 'phone'; uri: string }

const UNITS: Record<string, number> = { '': 1e8, m: 1e5, u: 1e2, n: 0.1, p: 0.0001 }

export function wifiText(network: string, password: string): string {
  const escape = (s: string) => s.replace(/([\\,:";])/g, '\\$1')
  return `WIFI:T:WPA;S:${escape(network)};P:${escape(password)};;`
}

export function invoiceText(input: string): { bolt11: string; sats: number | null } | null {
  const use = useFor(input)
  if (use?.kind !== 'invoice') return null
  return { bolt11: use.uri.slice('lightning:'.length).toLowerCase(), sats: use.sats }
}

export function useFor(text: string): Use | null {
  const t = text.trim()

  if (/^WIFI:/i.test(t)) {
    const field = (name: string) => (new RegExp(`(?:^WIFI:|;)${name}:((?:\\\\.|[^;])*)`, 'i').exec(t)?.[1] ?? '').replace(/\\(.)/g, '$1')
    const network = field('S')
    return network ? { kind: 'wifi', network, password: field('P') } : null
  }

  const invoice = /^(?:lightning:)?(ln(?:bc|tb|bcrt)(\d*)([munp]?)1[02-9ac-hj-np-z]+)$/i.exec(t)
  if (invoice) {
    const [, bolt11, digits, unit] = invoice
    const sats = digits ? Math.round(Number(digits) * UNITS[unit.toLowerCase()] * 1e4) / 1e4 : null
    return { kind: 'invoice', uri: `lightning:${bolt11}`, sats }
  }

  if (/^https?:\/\/\S+$/i.test(t)) {
    try {
      return { kind: 'link', url: new URL(t).href }
    } catch {
      return null
    }
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t) && /\.[a-z]{2,}(\/|$)/i.test(t)) return { kind: 'link', url: `https://${t}` }

  if (/^\+?[\d\s().-]{7,}$/.test(t) && t.replace(/\D/g, '').length >= 7) return { kind: 'phone', uri: `tel:${t.replace(/[^\d+]/g, '')}` }
  return null
}
