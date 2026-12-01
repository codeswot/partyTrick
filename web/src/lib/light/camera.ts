export type Facing = 'environment' | 'user'

export interface Camera {
  facing: Facing
  label: string
  stop(): void
}

function requireCamera() {
  if (!window.isSecureContext) throw new Error('The camera needs HTTPS (or localhost)')
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera API')
}

export async function startCamera(video: HTMLVideoElement, facing: Facing): Promise<Camera> {
  requireCamera()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
  })
  const track = stream.getVideoTracks()[0]
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  try {
    await video.play()
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop())
    throw err
  }
  return {
    facing: (track.getSettings().facingMode as Facing | undefined) ?? facing,
    label: track.label,
    stop() {
      stream.getTracks().forEach((t) => t.stop())
      video.srcObject = null
    },
  }
}

export async function countCameras(): Promise<number> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter((d) => d.kind === 'videoinput').length
}

type FrameMetadata = { captureTime?: number; expectedDisplayTime?: number }
type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: FrameMetadata) => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export function watchFrames(video: HTMLVideoElement, onFrame: (timeMs: number) => void): () => void {
  const v = video as FrameVideo
  let stopped = false
  let id = 0
  if (v.requestVideoFrameCallback) {
    const tick = (now: number, meta: FrameMetadata) => {
      if (stopped) return
      onFrame(meta.captureTime ?? now)
      id = v.requestVideoFrameCallback!(tick)
    }
    id = v.requestVideoFrameCallback(tick)
    return () => {
      stopped = true
      v.cancelVideoFrameCallback?.(id)
    }
  }
  let lastTime = -1
  const tick = (now: number) => {
    if (stopped) return
    if (video.currentTime !== lastTime) {
      lastTime = video.currentTime
      onFrame(now)
    }
    id = requestAnimationFrame(tick)
  }
  id = requestAnimationFrame(tick)
  return () => {
    stopped = true
    cancelAnimationFrame(id)
  }
}

export interface Grids {
  lum: Uint8Array
  red: Uint8Array
  green: Uint8Array
  blue: Uint8Array
}

export function createSampler(size: number): (video: HTMLVideoElement) => Grids | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  const grids: Grids = {
    lum: new Uint8Array(size * size),
    red: new Uint8Array(size * size),
    green: new Uint8Array(size * size),
    blue: new Uint8Array(size * size),
  }
  return (video) => {
    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) return null
    const side = Math.min(w, h)
    g.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
    const { data } = g.getImageData(0, 0, size, size)
    for (let i = 0; i < size * size; i++) {
      const r = data[i * 4]
      const gr = data[i * 4 + 1]
      const b = data[i * 4 + 2]
      grids.red[i] = r
      grids.green[i] = gr
      grids.blue[i] = b
      grids.lum[i] = (r * 77 + gr * 150 + b * 29) >> 8
    }
    return grids
  }
}

export interface Torch {
  set(on: boolean): void
  close(): void
}

export async function openTorch(): Promise<Torch> {
  requireCamera()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' } },
  })
  const track = stream.getVideoTracks()[0]
  const close = () => stream.getTracks().forEach((t) => t.stop())
  let supported = false
  for (let attempt = 0; attempt < 5 && !supported; attempt++) {
    const capabilities = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean }
    supported = capabilities.torch === true
    if (!supported) await new Promise((r) => setTimeout(r, 150))
  }
  if (!supported) {
    close()
    throw new Error('This browser can’t control the flashlight. Use the screen lamp.')
  }
  const set = (on: boolean) => {
    track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {})
  }
  return {
    set,
    close() {
      set(false)
      setTimeout(close, 200)
    },
  }
}
