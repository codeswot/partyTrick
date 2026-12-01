import { describe, expect, it } from 'vitest'
import { DEDUPE_MS, KEPT_ENTRIES, MessageLog, memoryStore } from './log.svelte'

describe('MessageLog', () => {
  it('folds identical received messages within the dedupe window', () => {
    const log = new MessageLog()
    expect(log.addReceived('hello', undefined, 1000)).toBe(true)
    expect(log.addReceived('hello', undefined, 1000 + DEDUPE_MS - 1)).toBe(false)
    expect(log.entries).toHaveLength(1)
    expect(log.entries[0].repeats).toBe(1)
  })

  it('folds a message that keeps repeating while it is the newest', () => {
    const log = new MessageLog()
    log.addReceived('hello', undefined, 1000)
    expect(log.addReceived('hello', undefined, 8000)).toBe(false)
    expect(log.addReceived('hello', undefined, 15000)).toBe(false)
    expect(log.entries).toHaveLength(1)
    expect(log.entries[0].repeats).toBe(2)
  })

  it('keeps an identical message once something else has arrived in between, or a long time has passed', () => {
    const log = new MessageLog()
    log.addReceived('hello', undefined, 1000)
    log.addReceived('other', undefined, 2000)
    expect(log.addReceived('hello', undefined, 1000 + DEDUPE_MS)).toBe(true)
    expect(log.addReceived('hello', undefined, 200_000)).toBe(true)
    expect(log.entries).toHaveLength(4)
  })

  it('keeps different messages and sent entries, newest first', () => {
    const log = new MessageLog()
    log.addSent('ping', 'audible-fast', 1000)
    log.addReceived('a', undefined, 1100)
    log.addReceived('b', undefined, 1200)
    expect(log.entries.map((e) => [e.direction, e.text])).toEqual([
      ['received', 'b'],
      ['received', 'a'],
      ['sent', 'ping'],
    ])
  })

  it('survives a reload, photos and drawings included', () => {
    const store = memoryStore()
    const log = new MessageLog(store)
    const photo = { bytes: Uint8Array.from([1, 2, 3, 250]), type: 'image/webp' as const }
    const doodle = { size: 16 as const, bits: Uint8Array.from({ length: 32 }, (_, i) => i) }
    log.addSent({ kind: 'photo', photo }, 'Both layers · fastest', 1000)
    log.addReceived({ kind: 'doodle', doodle, from: 'Ada' }, 'Light', 2000)
    log.addReceived('hello', 'Sound', 3000)
    log.addReceived('hello', 'Sound', 3500)

    const again = new MessageLog(store)
    expect(again.entries.map((e) => [e.direction, e.text, e.via, e.repeats])).toEqual([
      ['received', 'hello', 'Sound', 1],
      ['received', 'Drawing', 'Light', 0],
      ['sent', 'Photo, 4 bytes', 'Both layers · fastest', 0],
    ])
    expect(again.entries[1].payload).toEqual({ kind: 'doodle', doodle, from: 'Ada' })
    expect(again.entries[2].payload).toEqual({ kind: 'photo', photo })
    expect(again.entries[2].photoUrl).toMatch(/^blob:/)
    again.addSent('next', 'Sound', 4000)
    expect(new Set(again.entries.map((e) => e.id)).size).toBe(4)
  })

  it('keeps the newest entries only, and forgets everything when cleared', () => {
    const store = memoryStore()
    const log = new MessageLog(store)
    for (let i = 0; i < KEPT_ENTRIES + 5; i++) log.addSent(`m${i}`, 'Sound', i)
    expect(new MessageLog(store).entries).toHaveLength(KEPT_ENTRIES)
    expect(new MessageLog(store).entries[0].text).toBe(`m${KEPT_ENTRIES + 4}`)
    log.clear()
    expect(new MessageLog(store).entries).toEqual([])
  })

  it('starts empty from storage it cannot read', () => {
    expect(new MessageLog({ load: () => '{not json', save: () => {} }).entries).toEqual([])
  })

  it('tells apart identical text from different senders', () => {
    const log = new MessageLog()
    log.addReceived({ kind: 'text', text: 'hi', from: 'Ada' }, undefined, 1000)
    expect(log.addReceived({ kind: 'text', text: 'hi', from: 'Bo' }, undefined, 1100)).toBe(true)
  })
})
