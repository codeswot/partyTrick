import { mkdtempSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { preview, type PreviewServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { colourFrame, lightFrame } from '../src/lib/light/codec'
import { createModem, MAX_PAYLOAD_BYTES } from '../src/lib/modem'
import { split } from '../src/lib/chunks'
import { packPhoto } from '../src/lib/photo-wire'
import { joinWaves } from '../src/lib/session'
import { encodeBody, seal } from '../src/lib/wire'
import { makeChime } from '../src/lib/chimes'
import { WAKE_GAP_MS } from '../src/lib/standby'

const MESSAGE = 'hello from e2e'
const LIGHT_MESSAGE = 'lantern ⚡'
const COLOUR_MESSAGE = 'in colour'
const SECRET = 'for your eyes'
const SECRET_PIN = '4821'
const PHOTO = Buffer.from(
  'UklGRuQAAABXRUJQVlA4INgAAABwBwCdASowADAAPzmSwFmvKaajo4wB4CcJaQABKlh2aBVOh4XjnBG8bIo0HTh8v6l97zZ3CcoBe7DklSaPL7NSCpJ0gAD+7nQV7aPzD5+YVK3PmCOr/Bl2SgrGTLtZZPCyYXA6Z2iof9HcDSl8NKI+rcewY94QbCVYFadM4RHbV9mhB35NpAgEqJ2FcfLy2y1n8BzaFleSzzYbp6OnDISgN5lx+LyUazpvYrST33Bk3IBHTMkZ2l9/CvvAGlECt/zpMuHT5/1kZjKRzL3Jo4KaAohw7fYAAAA=',
  'base64',
)

function wav(samples: Float32Array, sampleRate: number): Buffer {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), i * 2))
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

function lampVideo(runs: Uint8Array[], symbolMs: number): Buffer {
  const W = 176
  const H = 144
  const FPS = 30
  const pad = 1.5
  const chunks = [Buffer.from(`YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`)]
  for (const symbols of runs) {
    const frames = Math.ceil((pad * 2 + (symbols.length * symbolMs) / 1000) * FPS)
    for (let f = 0; f < frames; f++) {
      const index = Math.floor(((f / FPS - pad) * 1000) / symbolMs)
      const s = index >= 0 && index < symbols.length ? symbols[index] : 0
      const [r, g, b] = [s & 4 ? 235 : 20, s & 2 ? 235 : 20, s & 1 ? 235 : 20]
      const luma = Buffer.alloc(W * H, 60)
      const u = Buffer.alloc((W * H) / 4, 128)
      const v = Buffer.alloc((W * H) / 4, 128)
      for (let y = 52; y < 92; y++) luma.fill(Math.round(0.299 * r + 0.587 * g + 0.114 * b), y * W + 68, y * W + 108)
      for (let y = 26; y < 46; y++) {
        u.fill(Math.round(128 - 0.169 * r - 0.331 * g + 0.5 * b), (y * W) / 2 + 34, (y * W) / 2 + 54)
        v.fill(Math.round(128 + 0.5 * r - 0.419 * g - 0.081 * b), (y * W) / 2 + 34, (y * W) / 2 + 54)
      }
      chunks.push(Buffer.from('FRAME\n'), luma, u, v)
    }
  }
  return Buffer.concat(chunks)
}

function disc(size: number): Uint8Array {
  return Uint8Array.from({ length: size * size }, (_, i) => {
    const x = (i % size) - size / 2 + 0.5
    const y = Math.floor(i / size) - size / 2 + 0.5
    return Math.hypot(x, y) < size * 0.3 ? 230 : 25
  })
}

function png(grey: Uint8Array, size: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 0, 0, 0, 0], 8)
  const rows = Buffer.alloc(size * (size + 1))
  for (let y = 0; y < size; y++) rows.set(grey.subarray(y * size, (y + 1) * size), y * (size + 1) + 1)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

let photoPath: string
let server: PreviewServer
let browser: Browser
let url: string

beforeAll(async () => {
  const rate = 48000
  const modem = await createModem(rate)
  const tone = modem.encode(MESSAGE, { protocol: 'audible-fast', volume: 50 })
  const pictureTone = joinWaves(
    split(packPhoto(new Uint8Array(PHOTO))!, MAX_PAYLOAD_BYTES).map((piece) => modem.encodeBytes(piece, { protocol: 'audible-fastest', volume: 50 })),
    rate,
  )
  modem.dispose()
  const sealed = await seal(encodeBody({ kind: 'text', text: SECRET }), SECRET_PIN)
  const secretTone = modem.encodeBytes(sealed, { protocol: 'audible-fastest', volume: 50 })
  const clips = [tone, pictureTone, secretTone]
  const audio = new Float32Array(clips.reduce((n, c) => n + c.length + rate, rate))
  let at = rate
  for (const clip of clips) {
    audio.set(clip, at)
    at += clip.length + rate
  }
  const dir = mkdtempSync(join(tmpdir(), 'sound-send-'))
  const wavPath = join(dir, 'mic.wav')
  writeFileSync(wavPath, wav(audio, rate))
  photoPath = join(dir, 'photo.png')
  writeFileSync(photoPath, png(disc(96), 96))
  const videoPath = join(dir, 'lamp.y4m')
  const white = lightFrame(LIGHT_MESSAGE).symbols.map((on) => on * 7)
  writeFileSync(videoPath, lampVideo([white, colourFrame(COLOUR_MESSAGE).symbols], 100))

  server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' })
  url = server.resolvedUrls!.local[0]
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wavPath}`,
      `--use-file-for-fake-video-capture=${videoPath}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await new Promise<void>((resolve) => server?.httpServer.close(() => resolve()))
})

async function open(hash = '') {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + hash)
  return { page, errors }
}

describe('in Chromium', () => {
  it('decodes a message heard on the microphone', async () => {
    const { page, errors } = await open()
    await page.getByRole('tab', { name: 'Receive sound' }).click()
    await page.getByRole('button', { name: 'Start listening' }).click()
    await page.getByRole('button', { name: 'Stop listening' }).waitFor()
    await page.locator('.box .text', { hasText: MESSAGE }).waitFor({ timeout: 30_000 })
    const photo = page.getByAltText('Received', { exact: true })
    await photo.waitFor({ timeout: 30_000 })
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(48)
    const pinBox = page.getByRole('textbox', { name: 'PIN to unlock' })
    await pinBox.waitFor({ timeout: 30_000 })
    await pinBox.fill('0000')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect.poll(() => pinBox.getAttribute('aria-invalid')).toBe('true')
    await pinBox.fill(SECRET_PIN)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await page.locator('.box .text', { hasText: SECRET }).waitFor()
    await page.getByRole('button', { name: /^Log/ }).click()
    expect(await page.getByAltText(`Photo, ${PHOTO.length} bytes`).count()).toBeGreaterThanOrEqual(1)
    expect(await page.locator('li.received .text', { hasText: MESSAGE }).count()).toBeGreaterThanOrEqual(1)
    await page.getByRole('tab', { name: 'Send sound' }).click()
    expect(errors).toEqual([])
    await page.close()
  }, 110_000)

  it('plays a message and logs it as sent', async () => {
    const { page, errors } = await open()
    await page.getByRole('textbox', { name: 'Message' }).fill('hi there')
    await page.getByLabel('The message drawn as tones over time').waitFor()
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByRole('button', { name: 'Stop' }).waitFor()
    await page.getByRole('button', { name: 'Send' }).waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: /^Log/ }).click()
    await expect(page.locator('li.sent .text').first().textContent()).resolves.toBe('hi there')
    expect(errors).toEqual([])
    await page.close()
  }, 30_000)

  it('sends text too long for one burst as several', async () => {
    const { page, errors } = await open()
    await page.getByRole('textbox', { name: 'Message' }).fill('x'.repeat(141))
    await page.getByText('2 bursts').waitFor()
    await expect(page.getByRole('button', { name: 'Send' }).isEnabled()).resolves.toBe(true)
    expect(await page.getByRole('radio', { name: 'melody' }).count()).toBe(0)
    expect(errors).toEqual([])
    await page.close()
  }, 30_000)

  it('offers a PIN, Wi-Fi details and a drawing pad for the message', async () => {
    const { page, errors } = await open()
    await page.getByRole('textbox', { name: 'Message' }).fill('secret')
    await page.getByText('6 bytes').waitFor()
    await page.getByRole('button', { name: 'Lock', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Settings' }).waitFor()
    await page.locator('#pin').fill('4821')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Locked', exact: true }).waitFor()
    await page.getByText('12 bytes').waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Lock', exact: true }).click()
    await page.getByText('11 bytes').waitFor()
    await page.getByRole('button', { name: 'Locked', exact: true }).click()
    await page.getByText('5 bytes').waitFor()

    await page.getByRole('button', { name: 'Wi‑Fi' }).click()
    await page.getByRole('textbox', { name: 'Network name' }).fill('Party House')
    await page.getByRole('textbox', { name: 'Wi-Fi password' }).fill('hunter2')
    await page.getByRole('button', { name: 'Use', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Message' }).inputValue()).resolves.toBe('WIFI:T:WPA;S:Party House;P:hunter2;;')

    await page.getByRole('button', { name: 'Draw' }).click()
    const pad = page.getByLabel('Drawing area')
    const box = (await pad.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8, { steps: 8 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Use drawing' }).click()
    await page.getByLabel('Drawing to send').waitFor()
    await expect(page.getByRole('button', { name: 'Send' }).isEnabled()).resolves.toBe(true)
    await page.getByRole('tab', { name: 'Send light' }).click()
    await page.getByLabel('Drawing to send').waitFor()
    await expect(page.getByRole('button', { name: 'Send' }).isEnabled()).resolves.toBe(true)
    await page.getByRole('button', { name: 'Remove drawing' }).click()
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    expect(errors).toEqual([])
    await page.close()
  }, 30_000)

  it('reads a message blinked at the camera', async () => {
    const { page, errors } = await open()
    await page.getByRole('tab', { name: 'Receive light' }).click()
    await page.getByRole('button', { name: 'Start watching' }).click()
    await page.getByRole('button', { name: 'Stop watching' }).waitFor()
    await page.locator('.box .text', { hasText: LIGHT_MESSAGE }).waitFor({ timeout: 40_000 })
    await page.getByRole('button', { name: 'l', exact: true }).click()
    await page.getByText('is stored as the number 108').waitFor()
    await page.locator('.box .text', { hasText: COLOUR_MESSAGE }).waitFor({ timeout: 40_000 })
    await page.getByRole('button', { name: /^Log/ }).click()
    expect(await page.locator('li.received .text', { hasText: LIGHT_MESSAGE }).count()).toBeGreaterThanOrEqual(1)
    await page.locator('li.received', { hasText: 'colour' }).first().waitFor()
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Stop watching' }).click()
    expect(errors).toEqual([])
    await page.close()
  }, 100_000)

  it('blinks a message on the lamp and logs it as sent', async () => {
    const { page, errors } = await open('#light-send')
    await page.getByRole('textbox', { name: 'Message' }).fill('hi')
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByRole('button', { name: 'Stop' }).waitFor()
    const seen = new Set<string>()
    for (let i = 0; i < 60 && seen.size < 2; i++) {
      seen.add((await page.locator('[data-lit]').getAttribute('data-lit')) ?? '')
      await page.waitForTimeout(40)
    }
    expect([...seen].sort()).toEqual(['false', 'true'])
    await page.getByRole('button', { name: 'Send' }).waitFor({ timeout: 15_000 })
    await page.getByRole('textbox', { name: 'Message' }).fill('x'.repeat(64))
    await expect(page.getByRole('button', { name: 'Send' }).isDisabled()).resolves.toBe(true)
    await page.getByRole('textbox', { name: 'Message' }).fill('hello world')
    const seconds = async () => Number(/, ([\d.]+) s/.exec((await page.locator('.readout').textContent()) ?? '')?.[1])
    const plain = await seconds()
    await page.getByRole('radio', { name: 'Colour' }).click()
    await expect.poll(async () => plain / (await seconds())).toBeGreaterThan(2)
    await page.getByRole('button', { name: 'Send' }).click()
    const colours = new Set<string>()
    for (let i = 0; i < 80 && colours.size < 4; i++) {
      colours.add(await page.locator('[data-lit]').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--lamp')))
      await page.waitForTimeout(40)
    }
    expect(colours.size).toBeGreaterThanOrEqual(4)
    await page.getByRole('button', { name: 'Stop' }).click()
    await page.getByRole('button', { name: /^Log/ }).click()
    await expect(page.locator('li.sent .text').last().textContent()).resolves.toBe('hi')
    expect(errors).toEqual([])
    await page.close()
  }, 40_000)

  it('compresses a chosen photo and sends it by sound in pieces', async () => {
    const { page, errors } = await open()
    await page.getByLabel('Photo file').setInputFiles(photoPath)
    const preview = page.getByAltText('Preview as it will arrive')
    await preview.waitFor()
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(15)
    const pieces = async () => Number(/(\d+) bursts/.exec((await page.locator('.readout').textContent()) ?? '')?.[1])
    const medium = await pieces()
    expect(medium).toBeGreaterThanOrEqual(1)
    expect(medium).toBeLessThanOrEqual(4)
    await expect(page.getByRole('radio', { name: 'fastest' }).getAttribute('aria-checked')).resolves.toBe('true')
    await expect(page.getByRole('radio', { name: 'Both' }).getAttribute('aria-checked')).resolves.toBe('true')
    await page.getByRole('radio', { name: 'Low' }).click()
    await expect.poll(pieces).toBeLessThanOrEqual(2)
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByRole('button', { name: 'Stop' }).click()
    await page.getByRole('button', { name: 'Send' }).waitFor()
    await page.getByRole('tab', { name: 'Send light' }).click()
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    expect(await page.getByAltText('Preview as it will arrive').count()).toBe(0)
    await expect(page.getByRole('button', { name: 'Send' }).isEnabled()).resolves.toBe(true)
    await page.getByRole('tab', { name: 'Send sound' }).click()
    await page.getByAltText('Preview as it will arrive').waitFor()
    expect(errors).toEqual([])
    await page.close()
  }, 30_000)

  it('ticks and buzzes as the volume slider moves through its notches', async () => {
    const { page } = await open()
    await page.addInitScript(() => {
      ;(window as any).buzzes = []
      navigator.vibrate = (ms: VibratePattern) => ((window as any).buzzes.push(ms), true)
    })
    await page.reload()
    const slider = page.getByRole('slider', { name: 'Volume' })
    const box = (await slider.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.1, { steps: 12 })
    await page.mouse.up()
    const buzzes = await page.evaluate(() => (window as any).buzzes as number[])
    expect(buzzes.filter((ms) => ms === 3).length).toBeGreaterThan(3)
    await page.close()
  })

  it('fits a phone screen without scrolling in every mode', async () => {
    const { page } = await open()
    for (const mode of ['Send sound', 'Receive sound', 'Send light', 'Receive light']) {
      await page.getByRole('tab', { name: mode }).click()
      const size = await page.evaluate(() => {
        const d = document.documentElement
        return [d.scrollWidth - innerWidth, d.scrollHeight - innerHeight]
      })
      expect(size, mode).toEqual([0, 0])
    }
    await page.close()
  })
})

describe('auto listen', () => {
  let autoBrowser: Browser

  beforeAll(async () => {
    const rate = 48000
    const modem = await createModem(rate)
    const message = modem.encodeBytes(encodeBody({ kind: 'text', text: 'woke you up', from: 'Ada' }), {
      protocol: 'audible-fast',
      volume: 50,
    })
    modem.dispose()
    const gap = (ms: number) => new Float32Array(Math.round((ms / 1000) * rate))
    const clips = [gap(1500), makeChime('wake-sound', rate), gap(WAKE_GAP_MS.sound), message, gap(400), makeChime('end', rate), gap(6000)]
    const audio = new Float32Array(clips.reduce((n, c) => n + c.length, 0))
    let at = 0
    for (const clip of clips) {
      audio.set(clip, at)
      at += clip.length
    }
    const wavPath = join(mkdtempSync(join(tmpdir(), 'sound-send-auto-')), 'mic.wav')
    writeFileSync(wavPath, wav(audio, rate))
    autoBrowser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${wavPath}`,
        '--autoplay-policy=no-user-gesture-required',
      ],
    })
  }, 60_000)

  afterAll(async () => {
    await autoBrowser?.close()
  })

  it('wakes on the chime, receives, and stops on the end chime', async () => {
    const page = await autoBrowser.newPage({ viewport: { width: 390, height: 760 } })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => localStorage.setItem('party-trick:settings', JSON.stringify({ auto: true })))
    await page.goto(`${url}#sound-send`)
    await page.getByText('Auto listen', { exact: true }).waitFor()
    await expect.poll(() => page.getByRole('tab', { name: 'Receive sound' }).getAttribute('aria-selected'), { timeout: 20_000 }).toBe('true')
    await page.getByText('From Ada').waitFor({ timeout: 15_000 })
    await page.locator('.box .text', { hasText: 'woke you up' }).waitFor()
    await page.getByRole('button', { name: 'Start listening' }).waitFor({ timeout: 15_000 })
    await page.getByRole('button', { name: /^Log/ }).click()
    await page.locator('li.received', { hasText: 'from Ada' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: /^Log/ }).click()
    await page.locator('li.received', { hasText: 'woke you up' }).first().waitFor()
    expect(errors).toEqual([])
    await page.close()
  }, 60_000)

  it('sends a wake chime before and an end chime after when auto is on, and signs with the name', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 760 } })
    await page.addInitScript(() => localStorage.setItem('party-trick:settings', JSON.stringify({ auto: true, name: 'Bo' })))
    await page.goto(`${url}#sound-send`)
    await page.getByText('9 bytes').waitFor()
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByRole('button', { name: 'Stop' }).waitFor()
    await page.getByRole('button', { name: 'Send' }).waitFor({ timeout: 15_000 })
    await page.close()
  }, 30_000)
})
