import { useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { ChatScene } from './scene/chatScene.js'

// Моковый ответ. Позже сюда подключим модель.
const MOCK_REPLY =
  'Это демо-ответ. Модели пока нет, но текст появляется так же, как появится настоящий ответ: кусками, плавно и быстро.'
const TICK_MS = 45 // интервал между кусками
const WORDS_PER_TICK = 2

const dpr = () => Math.min(window.devicePixelRatio || 1, 2)

export default function App() {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [sceneSize] = useState(() => ({
    w: Math.round(window.innerWidth * dpr()),
    h: Math.round(window.innerHeight * dpr()),
  }))

  // Данные чата живут в ref: рисование идёт каждый кадр, React не перерисовывает на каждое слово
  const messagesRef = useRef([])
  const sceneRef = useRef(null)
  const sceneInst = useRef(null)
  const scrollerRef = useRef(null)
  const spacerRef = useRef(null)
  const stickRef = useRef(true) // следовать ли за новым текстом внизу
  const timerRef = useRef(null)

  // Цикл отрисовки: сцена на canvas + плавная прокрутка вниз
  useEffect(() => {
    const scene = new ChatScene(sceneRef.current)
    sceneInst.current = scene
    let raf

    const loop = () => {
      const scroller = scrollerRef.current
      if (scroller && stickRef.current) {
        const target = scroller.scrollHeight - scroller.clientHeight
        const diff = target - scroller.scrollTop
        if (diff > 0.5) scroller.scrollTop += diff * 0.12
        else if (diff > 0) scroller.scrollTop = target
      }
      const h = scene.paint({
        now: performance.now(),
        scrollTop: scroller ? scroller.scrollTop : 0,
        messages: messagesRef.current,
        width: window.innerWidth,
        height: window.innerHeight,
      })
      if (spacerRef.current) spacerRef.current.style.height = `${h}px`
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      clearInterval(timerRef.current)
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
    stickRef.current = true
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

  // Клики по иконкам под ответом определяем по координатам на сцене
  function onScrollerClick(e) {
    const scroller = scrollerRef.current
    const scene = sceneInst.current
    if (!scroller || !scene) return
    const x = e.clientX
    const y = e.clientY + scroller.scrollTop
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

  // Если пользователь сам прокрутил вверх, перестаём догонять текст
  function onScroll() {
    const el = scrollerRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  return (
    <div className="app">
      <canvas
        ref={sceneRef}
        className="scene"
        width={sceneSize.w}
        height={sceneSize.h}
      />

      {/* Прозрачный слой прокрутки: даёт нативный скролл и клики по иконкам */}
      <div
        className="scroller"
        ref={scrollerRef}
        onScroll={onScroll}
        onWheel={() => (stickRef.current = false)}
        onTouchStart={() => (stickRef.current = false)}
        onClick={onScrollerClick}
      >
        <div className="spacer" ref={spacerRef} />
      </div>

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
            <ArrowUp size={20} strokeWidth={2.6} />
          </button>
        </div>
      </footer>
    </div>
  )
}
