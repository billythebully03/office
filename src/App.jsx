import { useEffect, useRef, useState } from 'react'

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

const Icon = {
  Up: () => (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  ),
  Like: () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 10v11H3V10h4zM7 10l4-7a2 2 0 0 1 2 2v3h6.2a2 2 0 0 1 2 2.3l-1.4 7.2A2 2 0 0 1 17.8 19H7" />
    </svg>
  ),
  Copy: () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="12" height="12" rx="2.5" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  ),
  Share: () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  ),
}

export default function App() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef(null)
  const timerRef = useRef(null)

  useEffect(() => () => clearInterval(timerRef.current), [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  function send() {
    const text = input.trim()
    if (!text || busy) return

    const agentId = crypto.randomUUID()
    const chunks = splitIntoChunks(MOCK_REPLY)
    let i = 0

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

      <main className="messages">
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
                    <Icon.Like />
                  </button>
                  <button className="actionBtn" onClick={() => copy(msg)} aria-label="Копировать">
                    <Icon.Copy />
                  </button>
                  <button className="actionBtn" onClick={() => share(msg)} aria-label="Поделиться">
                    <Icon.Share />
                  </button>
                </div>
              )}
            </div>
          ),
        )}
        <div ref={endRef} />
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
            <Icon.Up />
          </button>
        </div>
      </footer>
    </div>
  )
}
