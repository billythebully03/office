import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { ChatScene } from './scene/chatScene.js'
import { getViewport, pixelRatio } from './scene/viewport.js'

// Моковый ответ. Позже сюда подключим модель.
const MOCK_REPLY =
  'Это демо-ответ. Модели пока нет, но текст появляется так же, как появится настоящий ответ: кусками, плавно и быстро.'
const TICK_MS = 45 // интервал между кусками
const WORDS_PER_TICK = 2
const FRICTION = 0.94 // затухание инерции за кадр после свайпа
const EASE = 0.2 // насколько за кадр лента догоняет цель (колесо даёт шаги по 100 px, это сглаживает их)

export default function App() {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendPng, setSendPng] = useState(true) // send.png из public/, иначе стрелка Lucide
  const appRef = useRef(null)
  const viewportRef = useRef(null)

  const messagesRef = useRef([])
  const sceneRef = useRef(null)
  const sceneInst = useRef(null)
  const layerRef = useRef(null)
  const timerRef = useRef(null)
  // Прокрутка: y — то, что видно; target — куда лента стремится; v — инерция после свайпа.
  // Доводки вниз во время печати нет: лента остаётся там, где её оставил пользователь.
  const S = useRef({
    y: 0,
    target: 0,
    v: 0,
    touching: false,
    lastY: 0,
    moved: 0,
    max: 0,
    scrollToEnd: false,
  })

  // На iOS клавиатура меняет visualViewport, но не всегда innerHeight/100dvh.
  useLayoutEffect(() => {
    const app = appRef.current
    const update = () => {
      const viewport = getViewport(window)
      app.style.setProperty('--app-width', `${viewport.width}px`)
      app.style.setProperty('--app-height', `${viewport.height}px`)
      app.style.setProperty('--app-top', `${viewport.top}px`)
      app.style.setProperty('--app-left', `${viewport.left}px`)
      viewportRef.current = { ...viewport, dpr: pixelRatio(window) }
    }
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(app)
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      window.visualViewport?.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('scroll', update)
    }
  }, [])

  // Сцена, иконки и цикл отрисовки
  useEffect(() => {
    const scene = new ChatScene(sceneRef.current)
    sceneInst.current = scene
    const icons = { like: new Image(), copy: new Image(), share: new Image() }
    for (const [kind, img] of Object.entries(icons)) {
      img.onload = () => scene.invalidate()
      img.src = `/${kind}.png`
    }
    scene.icons = icons

    let raf
    const loop = () => {
      const st = S.current
      const { width: W, height: H, dpr } = viewportRef.current

      // Инерция свайпа двигает цель
      if (!st.touching && Math.abs(st.v) > 0.05) {
        st.target += st.v
        st.v *= FRICTION
      } else if (!st.touching) {
        st.v = 0
      }

      const contentH = scene.paint({
        now: performance.now(),
        scrollTop: st.y,
        messages: messagesRef.current,
        width: W,
        height: H,
        dpr,
      })
      const max = Math.max(0, contentH - H)
      st.max = max

      // Однократный переход к новому сообщению при отправке
      if (st.scrollToEnd) {
        st.target = max
        st.scrollToEnd = false
      }

      st.target = Math.min(Math.max(st.target, 0), max)
      if (st.touching) {
        st.y = Math.min(Math.max(st.y, 0), max)
        st.target = st.y
      } else {
        st.y += (st.target - st.y) * EASE
        if (Math.abs(st.target - st.y) < 0.3) st.y = st.target
      }

      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(timerRef.current)
      scene.dispose()
    }
  }, [])

  // Жесты: колесо и касания обрабатываем сами, без нативного скролла
  useEffect(() => {
    const el = layerRef.current
    const st = S.current

    const onWheel = (e) => {
      e.preventDefault()
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      st.v = 0
      st.target = Math.min(Math.max(st.target + d, 0), st.max)
    }
    const onTouchStart = (e) => {
      const t = e.touches[0]
      st.touching = true
      st.v = 0
      st.target = st.y
      st.lastY = t.clientY
      st.moved = 0
    }
    const onTouchMove = (e) => {
      e.preventDefault()
      const t = e.touches[0]
      const dy = st.lastY - t.clientY
      st.lastY = t.clientY
      st.y = Math.min(Math.max(st.y + dy, 0), st.max)
      st.target = st.y
      st.v = dy
      st.moved += Math.abs(dy)
    }
    const onTouchEnd = () => {
      st.touching = false
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [])

  function send() {
    const text = input.trim()
    if (!text || busy) return

    const agent = { id: crypto.randomUUID(), role: 'agent', words: [], liked: false }
    messagesRef.current = [
      ...messagesRef.current,
      { id: crypto.randomUUID(), role: 'user', text },
      agent,
    ]
    S.current.scrollToEnd = true
    setInput('')
    setBusy(true)

    const words = MOCK_REPLY.match(/\S+/g) || []
    let i = 0
    clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      const t = performance.now()
      for (let k = 0; k < WORDS_PER_TICK && i < words.length; k++, i++) {
        agent.words.push({ w: words[i], t })
      }
      if (i >= words.length) {
        clearInterval(timerRef.current)
        setBusy(false)
      }
    }, TICK_MS)
  }

  // Клик по иконке: если палец сдвинулся заметно, это прокрутка, а не клик
  function onLayerClick(e) {
    const scene = sceneInst.current
    if (!scene || S.current.moved > 8) return
    const x = e.clientX
    const y = e.clientY + S.current.y
    const hit = scene.hitboxes.find(
      (h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h,
    )
    if (!hit) return
    const msg = messagesRef.current.find((m) => m.id === hit.id)
    if (!msg) return
    const text = msg.words.map((w) => w.w).join(' ')
    if (hit.kind === 'like') msg.liked = !msg.liked
    if (hit.kind === 'copy') navigator.clipboard?.writeText(text)
    if (hit.kind === 'share') {
      if (navigator.share) navigator.share({ text }).catch(() => {})
      else navigator.clipboard?.writeText(text)
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  return (
    <div className="app" ref={appRef}>
      <canvas ref={sceneRef} className="scene" />

      {/* Слой жестов и кликов: без нативной прокрутки, поэтому без рывков */}
      <div className="layer" ref={layerRef} onClick={onLayerClick} />

      <header className="header">
        <div className="identity">
          <img src="/bill.png" alt="Билл" className="avatar" />
          <div className="nameBadge">
            <LiquidGlass isPill radius={999} sceneCanvasRef={sceneRef} glow={0} shadow={0} contour={0.8} />
            <span className="nameText">Билл</span>
          </div>
        </div>
      </header>

      <footer className="composer">
        <div className="bar">
          <LiquidGlass isPill radius={26} sceneCanvasRef={sceneRef} glow={0} shadow={0} contour={0.8} />
          <input
            type="text"
            value={input}
            placeholder="Спрашивай, предлагай..."
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Сообщение"
          />
          <button
            className="sendBtn"
            onClick={send}
            disabled={!input.trim() || busy}
            aria-label="Отправить"
          >
            {sendPng ? (
              <img
                src="/send.png"
                alt=""
                width={18}
                height={18}
                className="sendImg"
                onError={() => setSendPng(false)}
              />
            ) : (
              <ArrowUp size={18} strokeWidth={2.6} />
            )}
          </button>
        </div>
      </footer>
    </div>
  )
}
