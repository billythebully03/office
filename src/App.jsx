import { useEffect, useRef, useState } from 'react'
import { IoArrowUp, IoThumbsUp, IoThumbsUpOutline, IoCopyOutline, IoShareOutline } from 'react-icons/io5'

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

export default function App() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef(null)
  const timerRef = useRef(null)
  const rafRef = useRef(null)
  const stickRef = useRef(true) // следовать ли за новым текстом внизу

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
    <div className="app">
      <header className="header">
        <div className="identity">
          <img src="/bill.png" alt="Билл" className="avatar" />
          <div className="nameBadge">Билл</div>
        </div>
      </header>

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
                    {msg.liked ? <IoThumbsUp size={17} /> : <IoThumbsUpOutline size={17} />}
                  </button>
                  <button className="actionBtn" onClick={() => copy(msg)} aria-label="Копировать">
                    <IoCopyOutline size={17} />
                  </button>
                  <button className="actionBtn" onClick={() => share(msg)} aria-label="Поделиться">
                    <IoShareOutline size={17} />
                  </button>
                </div>
              )}
            </div>
          ),
        )}
      </main>

      <footer className="composer">
        <div className="bar">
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
            <IoArrowUp size={20} />
          </button>
        </div>
      </footer>
    </div>
  )
}
