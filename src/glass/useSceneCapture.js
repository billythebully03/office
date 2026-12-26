import { useEffect } from 'react'
import html2canvas from 'html2canvas'

// Периодически снимает страницу (текст, картинки, фон) в скрытый canvas.
// Элементы с атрибутом data-glass-skip (сама строка ввода и бейдж) в снимок
// не попадают: это их собственный фон, а не то, что за ними.
// Снимок обновляется не каждый кадр, а с интервалом intervalMs, поэтому
// преломление отстаёт от прокрутки на доли секунды.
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
        out.width = snap.width
        out.height = snap.height
        out.getContext('2d').drawImage(snap, 0, 0)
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
