import { useEffect } from 'react'
import html2canvas from 'html2canvas'

// Высота зон прогрессивного размытия сверху и снизу (CSS px). Должна совпадать с .pblur в CSS.
export const ZONE_PX = 150

// Слои размытия: от слабого к сильному. Чем ближе к краю, тем сильнее размытие.
export const BLUR_LAYERS = [0.5, 1, 2, 4, 7, 11]

// Рисует размытые полосы у верхнего и нижнего края, чтобы снимок совпадал
// с тем, что видно на экране (там CSS-размытие, которое html2canvas не копирует).
function drawProgressiveBands(ctx, snap, W, H, k) {
  if (!('filter' in ctx)) return // Safari без поддержки ctx.filter: снимок остаётся резким
  const n = BLUR_LAYERS.length
  for (let i = 0; i < n; i++) {
    const reach = ZONE_PX * k * ((n - i) / n)
    const blur = BLUR_LAYERS[i]
    for (const [y, h] of [
      [0, reach],
      [H - reach, reach],
    ]) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, y, W, h)
      ctx.clip()
      ctx.filter = `blur(${blur}px)`
      ctx.drawImage(snap, 0, 0, W, H)
      ctx.restore()
    }
  }
}

// Периодически снимает страницу (текст, картинки, фон) в скрытый canvas.
// Элементы с атрибутом data-glass-skip (строка ввода, бейдж, сам canvas) в снимок не попадают.
export function useSceneCapture(targetRef, sceneCanvasRef, intervalMs = 150) {
  useEffect(() => {
    let alive = true
    let busy = false

    const tick = async () => {
      const target = targetRef.current
      const out = sceneCanvasRef.current
      if (!alive || busy || !target || !out) return
      busy = true
      try {
        const snap = await html2canvas(target, {
          backgroundColor: '#1c1c1e',
          scale: 1,
          logging: false,
          useCORS: true,
          ignoreElements: (el) => el.hasAttribute && el.hasAttribute('data-glass-skip'),
        })
        if (!alive) return
        // Размер канваса не меняем: текстура WebGL создана с ним один раз.
        // Снимок масштабируем в канвас; шейдер работает в относительных координатах.
        const W = out.width
        const H = out.height
        const ctx = out.getContext('2d')
        ctx.drawImage(snap, 0, 0, W, H)
        drawProgressiveBands(ctx, snap, W, H, H / window.innerHeight)
      } catch {
        // Снимок не удался: оставляем предыдущий кадр
      } finally {
        busy = false
      }
    }

    tick()
    const id = setInterval(tick, intervalMs)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [targetRef, sceneCanvasRef, intervalMs])
}
