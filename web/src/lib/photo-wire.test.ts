import { describe, expect, it } from 'vitest'
import { packPhoto, unpackPhoto } from './photo-wire'

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
const latin1 = (b: Uint8Array) => String.fromCharCode(...b)

const WEBP = bytes('UklGRuQAAABXRUJQVlA4INgAAABwBwCdASowADAAPzmSwFmvKaajo4wB4CcJaQABKlh2aBVOh4XjnBG8bIo0HTh8v6l97zZ3CcoBe7DklSaPL7NSCpJ0gAD+7nQV7aPzD5+YVK3PmCOr/Bl2SgrGTLtZZPCyYXA6Z2iof9HcDSl8NKI+rcewY94QbCVYFadM4RHbV9mhB35NpAgEqJ2FcfLy2y1n8BzaFleSzzYbp6OnDISgN5lx+LyUazpvYrST33Bk3IBHTMkZ2l9/CvvAGlECt/zpMuHT5/1kZjKRzL3Jo4KaAohw7fYAAAA=')
const JPEG = bytes('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/wAALCAAgACABAREA/8QAGAAAAwEBAAAAAAAAAAAAAAAAAAQFAQL/xAAiEAADAAICAwACAwAAAAAAAAABAgMAEQQhBTFBElETInH/2gAIAQEAAD8AkBCxAAJJ9AZTh4Ojr+VqCe/gGzhfwbqpMaByPhGsmNMqxVgQR0QcreEgrVerDZTof6corax5ryMCIhdim/Zwpay8yclgWkw21N+sn+bgodLAaLdHOvDUCUeZ6LdjHk5a/wAzxvqTg/12emH7BzK8tRRZR1WjHsA9KP2cT8zQMySHZXs4ku1IKnRHo46OctECcmC1191gecs0K8aCz391iTbZizHZPsnP/9k=')

function withProfile(webp: Uint8Array): Uint8Array {
  const vp8 = webp.subarray(12)
  const extra = new Uint8Array(18 + 8 + 456)
  extra.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x20])
  extra.set([0x49, 0x43, 0x43, 0x50, 0xc8, 0x01, 0, 0], 18)
  const out = new Uint8Array(12 + extra.length + vp8.length)
  out.set(webp.subarray(0, 12))
  out.set(extra, 12)
  out.set(vp8, 12 + extra.length)
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

describe('photo wire format', () => {
  it('sends only the image data of a WebP and rebuilds an identical simple file', () => {
    const wire = packPhoto(WEBP)!
    expect(wire.length).toBe(WEBP.length - 20 + 1)
    expect(unpackPhoto(wire)).toEqual({ bytes: WEBP, type: 'image/webp' })
  })

  it('drops the colour profile a browser adds', () => {
    const bloated = withProfile(WEBP)
    expect(bloated.length).toBeGreaterThan(WEBP.length + 450)
    expect(packPhoto(bloated)).toEqual(packPhoto(WEBP))
  })

  it('removes metadata from a JPEG and leaves a valid file', () => {
    const wire = packPhoto(JPEG)!
    expect(wire.length).toBeLessThan(JPEG.length)
    const photo = unpackPhoto(wire)!
    expect(photo.type).toBe('image/jpeg')
    expect([...photo.bytes.subarray(0, 2)]).toEqual([0xff, 0xd8])
    expect([...photo.bytes.subarray(-2)]).toEqual([0xff, 0xd9])
    expect(latin1(photo.bytes)).not.toContain('JFIF')
    const scan = latin1(JPEG).lastIndexOf('\xff\xda')
    expect(latin1(photo.bytes).endsWith(latin1(JPEG.subarray(scan)))).toBe(true)
  })

  it('refuses anything that is not a photo', () => {
    expect(packPhoto(new TextEncoder().encode('hello there, world'))).toBeNull()
    expect(unpackPhoto(new Uint8Array([0x07, 1, 2, 3]))).toBeNull()
    expect(unpackPhoto(new Uint8Array([0x02, 1, 2, 3]))).toBeNull()
  })
})
