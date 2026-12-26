import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ThumbsUp, Copy, SquareArrowUp } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { useSceneCapture, BLUR_LAYERS } from './glass/useSceneCapture.js'

// Моковый ответ. Позже сюда подключим модель.
const MOCK_REPLY =
  'Это демо-ответ. Модели пока нет, но текст появляется так же, как появится настоящий ответ: кусками, плавно и быстро.'

const CHUNK_WORDS = 2 // сколько слов за один тик
const TICK_MS = 45 // интервал между кусками

function splitIntoChunks(text) {
  const words = text.match(/\S+\s*/g) || []
  const chunks = []
  for (let i = 0; i < words.length; i += CHUNK_WORDS) {
    chunks.push(words.slice(i, i + CHUNK_WORDS).join(''))
  }
  return chunks
}

// Прогрессивное размытие: слои с возрастающим blur, каждый виден только у своего края.
function ProgressiveBlur({ side }) {
  const dir = side === 'top' ? 'to bottom' : 'to top'
  const n = BLUR_LAYERS.length
  return (
    <div className={`pblur ${side}`} aria-hidden="true">
      {BLUR_LAYERS.map((px, i) => {
        const reach = ((n - i) / n) * 100
        const mask = `linear-gradient(${dir}, #000 0%, #000 ${Math.max(reach - 10, 0)}%, transparent ${reach}%)`
        const filter = `blur(${px}px)`
        return (
          <div
            key={px}
            className="pblurLayer"
            style={{
              backdropFilter: filter,
              WebkitBackdropFilter: filter,
              maskImage: mask,
              WebkitMaskImage: mask,
            }}
          />
        )
      })}
    </div>
  )
}

export default function App() {
  const [messages, setMessages] = useState([])
  const [sceneSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const appRef = useRef(null)
  const sceneRef = useRef(null)
  const scrollRef = useRef(null)
  const timerRef = useRef(null)
  const rafRef = useRef(null)
  const stickRef = useRef(true) // следовать ли за новым текстом внизу

  // Снимок страницы для преломления стекла
  useSceneCapture(appRef, sceneRef)

  useEffect(() => () => {
    clearInterval(timerRef.current)
    cancelAnimationFrame(rafRef.current)
  }, [])

  // Плавная прокрутка вниз, пока печатается ответ
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !stickRef.current) return
    cancelAnimationFrame(rafRef.current)
    const step = () => {
      const target = el.scrollHeight - el.clientHeight
      const diff = target - el.scrollTop
      if (Math.abs(diff) < 0.5) {
        el.scrollTop = target
        return
      }
      el.scrollTop += diff * 0.12
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }, [messages])

  // Если пользователь сам прокрутил вверх, перестаём догонять текст
  function onUserScroll() {
    const el = scrollRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.clientHeight - el.scrollTop < 24
    stickRef.current = atBottom
  }

  function send() {
    const text = input.trim()
    if (!text || busy) return

    const agentId = crypto.randomUUID()
    const chunks = splitIntoChunks(MOCK_REPLY)
    let i = 0

    stickRef.current = true
    setMessages((m) => [
      ...m,
      { id: crypto.randomUUID(), role: 'user', text },
      { id: agentId, role: 'agent', chunks: [], liked: false },
    ])
    setInput('')
    setBusy(true)

    clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      const chunk = chunks[i]
      i += 1
      setMessages((m) =>
        m.map((x) => (x.id === agentId ? { ...x, chunks: [...x.chunks, chunk] } : x)),
      )
      if (i >= chunks.length) {
        clearInterval(timerRef.current)
        setBusy(false)
      }
    }, TICK_MS)
  }

  function toggleLike(id) {
    setMessages((m) => m.map((x) => (x.id === id ? { ...x, liked: !x.liked } : x)))
  }

  function copy(msg) {
    navigator.clipboard?.writeText(msg.chunks.join(''))
  }

  function share(msg) {
    const text = msg.chunks.join('')
    if (navigator.share) {
      navigator.share({ text }).catch(() => {})
    } else {
      copy(msg)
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
      <canvas ref={sceneRef} data-glass-skip width={sceneSize.w} height={sceneSize.h} style={{ display: 'none' }} />

      <main
        className="messages"
        ref={scrollRef}
        onScroll={onUserScroll}
        onWheel={() => (stickRef.current = false)}
        onTouchStart={() => (stickRef.current = false)}
      >
        {messages.map((msg) =>
          msg.role === 'user' ? (
            <div key={msg.id} className="userMsg">
              {msg.text}
            </div>
          ) : (
            <div key={msg.id} className="agentMsg">
              <div className="agentText">
                {msg.chunks.map((c, idx) => (
                  <span key={idx} className="chunk">
                    {c}
                  </span>
                ))}
              </div>
              {msg.chunks.length > 0 && (
                <div className="actions">
                  <button
                    className={`actionBtn ${msg.liked ? 'active' : ''}`}
                    onClick={() => toggleLike(msg.id)}
                    aria-label="Нравится"
                  >
                    <ThumbsUp size={18} strokeWidth={1.8} fill={msg.liked ? 'currentColor' : 'none'} />
                  </button>
                  <button className="actionBtn" onClick={() => copy(msg)} aria-label="Копировать">
                    <Copy size={18} strokeWidth={1.8} />
                  </button>
                  <button className="actionBtn" onClick={() => share(msg)} aria-label="Поделиться">
                    <SquareArrowUp size={18} strokeWidth={1.8} />
                  </button>
                </div>
              )}
            </div>
          ),
        )}
      </main>

      <ProgressiveBlur side="top" />
      <header className="header">
        <div className="identity">
          <img src="/bill.png" alt="Билл" className="avatar" />
          <div className="nameBadge" data-glass-skip>
            <LiquidGlass isPill radius={999} sceneCanvasRef={sceneRef} />
            <span className="nameText">Билл</span>
          </div>
        </div>
      </header>

      <ProgressiveBlur side="bottom" />
      <footer className="composer">
        <div className="bar" data-glass-skip>
          <LiquidGlass isPill radius={26} sceneCanvasRef={sceneRef} />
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
