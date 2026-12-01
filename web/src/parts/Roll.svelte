<script lang="ts">
  import { AUDIBLE, TONE_SPACING_HZ, TONES_PER_BAND, ULTRASOUND } from '../lib/score'

  let { analyser }: { analyser: AnalyserNode | null } = $props()

  let canvas = $state<HTMLCanvasElement>()

  const GAP = 8
  const HEIGHT = TONES_PER_BAND * 2 + GAP
  const STEP = 2

  $effect(() => {
    if (!canvas || !analyser) return
    const node = analyser
    const g = canvas.getContext('2d')!
    canvas.width = Math.round(canvas.clientWidth)
    canvas.height = HEIGHT
    const w = canvas.width
    g.clearRect(0, 0, w, HEIGHT)

    const bins = new Uint8Array(node.frequencyBinCount)
    const hzPerBin = node.context.sampleRate / node.fftSize
    const rowBin = new Int32Array(HEIGHT).fill(-1)
    for (let r = 0; r < TONES_PER_BAND; r++) {
      rowBin[TONES_PER_BAND - 1 - r] = Math.round((ULTRASOUND.lowHz + r * TONE_SPACING_HZ) / hzPerBin)
      rowBin[HEIGHT - 1 - r] = Math.round((AUDIBLE.lowHz + r * TONE_SPACING_HZ) / hzPerBin)
    }
    const column = g.createImageData(STEP, HEIGHT)

    let frame = 0
    const draw = () => {
      node.getByteFrequencyData(bins)
      g.globalCompositeOperation = 'copy'
      g.drawImage(canvas!, -STEP, 0)
      g.globalCompositeOperation = 'source-over'
      for (let y = 0; y < HEIGHT; y++) {
        const bin = rowBin[y]
        const v = bin < 0 || bin >= bins.length ? 0 : (bins[bin] / 255) ** 2
        const whiten = v ** 3
        for (let x = 0; x < STEP; x++) {
          const i = (y * STEP + x) * 4
          column.data[i] = 134 + 109 * whiten
          column.data[i + 1] = 245
          column.data[i + 2] = 107 + 134 * whiten
          column.data[i + 3] = 255 * Math.min(1, v * 1.5)
        }
      }
      g.putImageData(column, w - STEP, 0)
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  })
</script>

<div class="roll">
  <canvas bind:this={canvas} aria-label="Tones the microphone hears, scrolling over time"></canvas>
  <span class="band high">ultrasound</span>
  <span class="band low">audible</span>
</div>

<style>
  .roll {
    position: relative;
    flex: 1;
    min-height: 96px;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
  }

  .band {
    position: absolute;
    left: 0;
    font-size: 10px;
    line-height: 12px;
    color: var(--green-dim);
  }

  .band.high {
    top: 0;
  }

  .band.low {
    top: 52%;
  }
</style>
