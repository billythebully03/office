import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { AgentIdentity, GLASS_STYLE } from './AgentIdentity.jsx'
import { BILL, CALL_DURATION_MS, CALL_SWITCH_MS, TOOL_DEFINITIONS, createMockActivities, chooseCall } from './agents.js'
import { ChatScene } from './scene/chatScene.js'
import { BOTTOM_BLUR_GAP, GLASS_MARGIN } from './scene/progressiveBlur.js'
import { getKeyboardInset, getLayoutViewport, getViewport, pixelRatio } from './scene/viewport.js'
import { Snowfall } from './seasonal/Snowfall.jsx'
import { resolveSnowMode } from './seasonal/snow.js'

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
  const [hasMessages, setHasMessages] = useState(false)
  const [snowEnabled, setSnowEnabled] = useState(() => resolveSnowMode(window.location.search, import.meta.env.VITE_SNOW_MODE))
  const [activeAgent, setActiveAgent] = useState(BILL)
  const [statusText, setStatusText] = useState('')
  const snowOverrideRef = useRef(false)
  const appRef = useRef(null)
  const barRef = useRef(null)
  const inputRef = useRef(null)
  const viewportRef = useRef(null)
  const baseViewportRef = useRef(null)
  const updateViewportRef = useRef(null)
  const inputFocusedRef = useRef(false)
  const keyboardWasOpenRef = useRef(false)

  const messagesRef = useRef([])
  const sceneRef = useRef(null)
  const sceneInst = useRef(null)
  const layerRef = useRef(null)
  const timerRef = useRef(null)
  const switchTimerRef = useRef(null)
  const activityTimersRef = useRef([])
  const replyTimerRef = useRef(null)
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

  useEffect(() => {
    const update = () => {
      if (!snowOverrideRef.current) setSnowEnabled(resolveSnowMode(window.location.search, import.meta.env.VITE_SNOW_MODE))
    }
    const timer = setInterval(update, 60_000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  // Клавиатура двигает только строку ввода; сцена и шапка не меняют размер.
  useLayoutEffect(() => {
    const app = appRef.current
    const update = () => {
      const layout = getLayoutViewport(window)
      const visual = getViewport(window)
      const previous = baseViewportRef.current
      const focused = inputFocusedRef.current || document.activeElement === inputRef.current
      const priorInset = previous ? getKeyboardInset(window, previous.height) : 0
      if (focused && priorInset > 80) keyboardWasOpenRef.current = true
      const keepHeight = previous && layout.width === previous.width && layout.height < previous.height && (focused || keyboardWasOpenRef.current)
      if (!previous || layout.width !== previous.width || !keepHeight) baseViewportRef.current = layout
      if (priorInset <= 1) keyboardWasOpenRef.current = false
      const stable = baseViewportRef.current
      const keyboardInset = getKeyboardInset(window, stable.height)
      const visibleBottom = Math.min(stable.height, visual.top + visual.height)
      app.style.setProperty('--app-width', `${stable.width}px`)
      app.style.setProperty('--app-height', `${stable.height}px`)
      app.style.setProperty('--visual-top', `${visual.top}px`)
      app.style.setProperty('--visual-height', `${visual.height}px`)
      app.style.setProperty('--greeting-top', `${visual.top + Math.max(160, visual.height * 0.47)}px`)
      app.style.setProperty('--keyboard-inset', `${keyboardInset}px`)
      app.dataset.keyboardOpen = focused && Math.max(keyboardInset, stable.height - visual.height) > 80 ? 'true' : 'false'
      viewportRef.current = { ...stable, visualTop: visual.top, visibleBottom, dpr: pixelRatio(window) }
    }
    updateViewportRef.current = update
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
      updateViewportRef.current = null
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
    const statusImages = { calling: new Image(), search: new Image(), thinking: new Image() }
    for (const [kind, image] of Object.entries(statusImages)) {
      image.onload = () => scene.invalidate()
      image.src = kind === 'calling' ? BILL.image : TOOL_DEFINITIONS[kind].image
    }
    scene.statusImages = statusImages
    scene.statusImage = statusImages.calling

    let raf
    const loop = () => {
      const st = S.current
      const { width: W, height: H, dpr, visualTop, visibleBottom } = viewportRef.current
      const sceneRect = sceneRef.current.getBoundingClientRect()
      const barRect = barRef.current.getBoundingClientRect()
      const bottomBlurStart = barRect.top - sceneRect.top - BOTTOM_BLUR_GAP
      const bottomBlurEnd = barRect.bottom - sceneRect.top + GLASS_MARGIN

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
        topBlurEdge: visualTop,
        bottomBlurStart,
        bottomBlurEnd,
      })
      const max = Math.max(0, contentH - visibleBottom)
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
      clearTimeout(switchTimerRef.current)
      activityTimersRef.current.forEach(clearTimeout)
      activityTimersRef.current = []
      clearTimeout(replyTimerRef.current)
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
      if (e.defaultPrevented || appRef.current?.dataset.snowDragging === 'true') return
      const t = e.touches[0]
      st.touching = true
      st.v = 0
      st.target = st.y
      st.lastY = t.clientY
      st.moved = 0
    }
    const onTouchMove = (e) => {
      if (e.defaultPrevented || appRef.current?.dataset.snowDragging === 'true') return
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

  function toggleSnow() {
    snowOverrideRef.current = true
    setSnowEnabled((value) => !value)
  }

  function send() {
    const text = input.trim()
    if (!text || busy) return

    const call = chooseCall()
    const startedAt = performance.now()
    const activities = createMockActivities(startedAt + CALL_DURATION_MS)
    const agent = { id: crypto.randomUUID(), role: 'agent', words: [], liked: false, calling: { text: call.text, startedAt }, activities }
    messagesRef.current = [
      ...messagesRef.current,
      { id: crypto.randomUUID(), role: 'user', text },
      agent,
    ]
    S.current.scrollToEnd = true
    setInput('')
    setHasMessages(true)
    setBusy(true)
    setStatusText(call.text)
    setActiveAgent(BILL)
    sceneInst.current?.invalidate()

    clearInterval(timerRef.current)
    clearTimeout(switchTimerRef.current)
    activityTimersRef.current.forEach(clearTimeout)
    activityTimersRef.current = []
    clearTimeout(replyTimerRef.current)
    switchTimerRef.current = setTimeout(() => setActiveAgent(call.agent), CALL_SWITCH_MS)
    for (const activity of activities) {
      activityTimersRef.current.push(setTimeout(() => setStatusText(activity.text), activity.startedAt - startedAt))
    }
    const replyDelay = activities.reduce((end, activity) => Math.max(end, activity.startedAt - startedAt + activity.duration), CALL_DURATION_MS)
    replyTimerRef.current = setTimeout(() => {
      setStatusText('')
      const words = MOCK_REPLY.match(/\S+/g) || []
      let i = 0
      const write = () => {
        const t = performance.now()
        for (let k = 0; k < WORDS_PER_TICK && i < words.length; k++, i++) agent.words.push({ w: words[i], t })
        if (i >= words.length) {
          clearInterval(timerRef.current)
          setBusy(false)
        }
      }
      write()
      if (i < words.length) timerRef.current = setInterval(write, TICK_MS)
    }, replyDelay)
  }

  // Клик по иконке: если палец сдвинулся заметно, это прокрутка, а не клик
  function onLayerClick(e) {
    const scene = sceneInst.current
    if (!scene || S.current.moved > 8) return
    const rect = sceneRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top + S.current.y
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
    <div className="app" ref={appRef} data-snow-mode={snowEnabled ? 'on' : 'off'} data-has-messages={hasMessages ? 'true' : 'false'}>
      <canvas ref={sceneRef} className="scene" aria-hidden="true" />
      {snowEnabled && <Snowfall barRef={barRef} />}

      {/* Слой жестов и кликов: без нативной прокрутки, поэтому без рывков */}
      <div className="layer" ref={layerRef} onClick={onLayerClick} />

      <div className={`emptyGreeting${hasMessages ? ' is-hidden' : ''}`} aria-hidden={hasMessages}>
        <div className="greetingLine">
          <p lang="en">Let It Snow <span className="emptySnowflake" aria-hidden="true">❄️</span></p>
        </div>
      </div>
      {hasMessages && (
        <button
          type="button"
          className="snowToggle"
          onClick={toggleSnow}
          aria-label={snowEnabled ? 'Выключить снег' : 'Включить снег'}
          aria-pressed={snowEnabled}
        >
          <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneRef} />
          <img src="/snow.png" alt="" width="32" height="32" className="snowIcon" />
        </button>
      )}
      <div className="visuallyHidden" role="status" aria-live="polite">{statusText}</div>

      <header className="header">
        <AgentIdentity agent={activeAgent} sceneCanvasRef={sceneRef} />
      </header>

      <footer className="composer">
        <div className="bar" ref={barRef}>
          <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneRef} />
          <button type="button" className="toolsBtn" aria-label="Инструменты">
            <img src="/tools.png" alt="" width="22" height="22" className="toolsIcon" />
          </button>
          <input
            ref={inputRef}
            type="text"
            value={input}
            placeholder="Спрашивай, предлагай..."
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => {
              inputFocusedRef.current = true
              updateViewportRef.current?.()
            }}
            onBlur={() => {
              inputFocusedRef.current = false
              updateViewportRef.current?.()
            }}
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
        <p className="composerCredit">made by @ibartyom</p>
      </footer>
    </div>
  )
}
