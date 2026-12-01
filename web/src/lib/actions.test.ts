import { describe, expect, it } from 'vitest'
import { useFor, wifiText } from './actions'

describe('uses for received text', () => {
  it('recognises links, with or without the https', () => {
    expect(useFor('https://example.com/a?b=1')).toEqual({ kind: 'link', url: 'https://example.com/a?b=1' })
    expect(useFor('example.com/party')).toEqual({ kind: 'link', url: 'https://example.com/party' })
    expect(useFor('hello there')).toBeNull()
    expect(useFor('javascript:alert(1)')).toBeNull()
    expect(useFor('v1.2')).toBeNull()
  })

  it('round-trips Wi-Fi details, including awkward characters', () => {
    expect(useFor(wifiText('Party House', 'p;ss:w"rd\\1'))).toEqual({ kind: 'wifi', network: 'Party House', password: 'p;ss:w"rd\\1' })
    expect(useFor('WIFI:T:WPA;S:cafe;P:;;')).toEqual({ kind: 'wifi', network: 'cafe', password: '' })
  })

  it('reads the amount from a Lightning invoice and never anything to auto-pay', () => {
    const body = '1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypq'
    expect(useFor(`lnbc2500u${body}`)).toEqual({ kind: 'invoice', uri: `lightning:lnbc2500u${body}`, sats: 250000 })
    expect(useFor(`lightning:LNBC20M${body.toUpperCase()}`)).toMatchObject({ kind: 'invoice', sats: 2000000 })
    expect(useFor(`lnbc${body}`)).toMatchObject({ kind: 'invoice', sats: null })
    expect(useFor(`lnbc10n${body}`)).toMatchObject({ sats: 1 })
  })

  it('recognises phone numbers but not short numbers', () => {
    expect(useFor('+44 20 7946 0958')).toEqual({ kind: 'phone', uri: 'tel:+442079460958' })
    expect(useFor('12345')).toBeNull()
  })
})
