<script lang="ts">
  let { text, play = false }: { text: string; play?: boolean } = $props()

  const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ0123456789ABCDEF#$%&*'

  let shown = $state('')

  $effect(() => {
    const target = text
    if (!play || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown = target
      return
    }
    const chars = [...target]
    const started = performance.now()
    const duration = Math.min(1100, 300 + chars.length * 30)
    let frame = 0
    const tick = (now: number) => {
      const settled = Math.floor(((now - started) / duration) * chars.length)
      shown = chars
        .map((c, i) => (i < settled || /\s/.test(c) ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
        .join('')
      if (settled < chars.length) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
</script>

<span class="sr-only">{text}</span><span aria-hidden="true">{shown}</span>
