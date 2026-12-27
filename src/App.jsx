import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { AgentIdentity, GLASS_STYLE } from './AgentIdentity.jsx'
import { ALL_AGENTS, BILL, CALL_DURATION_MS, CALL_SWITCH_MS, createMockActivities, chooseCall } from './agents.js'
import { MentionPicker } from './MentionPicker.jsx'
import { ToolMenu } from './ToolMenu.jsx'
import { FileAttachment } from './FileAttachment.jsx'
import { DocumentWorkspace } from './DocumentWorkspace.jsx'
import { agentForMention, filterMentionAgents, getMentionAtCaret, insertMentionTrigger, insertMessageMention, replaceMention, resolveMentionAgent } from './mentions.js'
import { markdownText, markdownWords, streamMarkdown } from './markdown.js'
import { mockReplyFor } from './mockReply.js'
import { ChatScene } from './scene/chatScene.js'
import { gestureAxis } from './scene/scrollGesture.js'
import { DESKTOP_WORKSPACE_QUERY, workspacePanelWidth } from './workspace.js'
import { BOTTOM_BLUR_GAP, GLASS_MARGIN } from './scene/progressiveBlur.js'
import { getKeyboardInset, getLayoutViewport, getViewport, pixelRatio } from './scene/viewport.js'
import { Snowfall } from './seasonal/Snowfall.jsx'
import { resolveSnowMode } from './seasonal/snow.js'

// Моковый ответ. Позже сюда подключим модель.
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
  const [toolsOpen, setToolsOpen] = useState(false)
  const [searchEnabled, setSearchEnabled] = useState(false)
  const [usageVisible, setUsageVisible] = useState(false)
  const [mention, setMention] = useState(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [fileEntries, setFileEntries] = useState([])
  const [workspaceSelection, setWorkspaceSelection] = useState(null)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const snowOverrideRef = useRef(false)
  const appRef = useRef(null)
  const barRef = useRef(null)
  const inputRef = useRef(null)
  const textLayerRef = useRef(null)
  const fileLayerRef = useRef(null)
  const fileSignatureRef = useRef('[]')
  const workspaceTimerRef = useRef(null)
  const workspaceTriggerRef = useRef(null)
  const workspaceActiveRef = useRef(false)
  const mentionRef = useRef(null)
  const viewportRef = useRef(null)
  const baseViewportRef = useRef(null)
  const updateViewportRef = useRef(null)
  const inputFocusedRef = useRef(false)
  const keyboardWasOpenRef = useRef(false)

  const messagesRef = useRef([])
  const sceneRef = useRef(null)
  const sceneInst = useRef(null)
  const paintRef = useRef(null)
  const layerRef = useRef(null)
  const timerRef = useRef(null)
  const switchTimerRef = useRef(null)
  const activityTimersRef = useRef([])
  const replyTimerRef = useRef(null)
  const usageVisibleRef = useRef(false)
  const responseCountRef = useRef(0)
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
      app.style.setProperty('--workspace-width', `${workspacePanelWidth(stable.width)}px`)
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
    const statusImages = {}
    const imagePaths = new Set(ALL_AGENTS.map((agent) => agent.image))
    for (const path of imagePaths) {
      const image = new Image()
      image.onload = () => scene.invalidate()
      image.src = path
      statusImages[path] = image
    }
    scene.statusImages = statusImages
    scene.statusImage = statusImages[BILL.image]

    const paint = (now) => {
      const st = S.current
      const { width: viewportWidth, height: H, dpr, visualTop } = viewportRef.current
      const desktopWorkspace = workspaceActiveRef.current && window.matchMedia(DESKTOP_WORKSPACE_QUERY).matches
      const W = desktopWorkspace ? Math.max(1, viewportWidth - workspacePanelWidth(viewportWidth) - 24) : viewportWidth
      const sceneRect = sceneRef.current.getBoundingClientRect()
      const barRect = barRef.current.getBoundingClientRect()
      const bottomBlurStart = barRect.top - sceneRect.top - BOTTOM_BLUR_GAP
      const bottomBlurEnd = barRect.bottom - sceneRect.top + GLASS_MARGIN
      const contentH = scene.paint({
        now,
        scrollTop: st.y,
        messages: messagesRef.current,
        width: W,
        height: H,
        dpr,
        topBlurEdge: visualTop,
        bottomBlurStart,
        bottomBlurEnd,
        usageVisible: usageVisibleRef.current,
        dim: workspaceActiveRef.current && !desktopWorkspace,
      })
      scene.syncText(textLayerRef.current, st.y)
      if (fileLayerRef.current) fileLayerRef.current.style.transform = `translateY(${-st.y}px)`
      if (scene.fileSignature !== fileSignatureRef.current) {
        fileSignatureRef.current = scene.fileSignature
        setFileEntries(scene.fileEntries)
      }
      return contentH
    }
    paintRef.current = paint

    let raf
    const loop = () => {
      const st = S.current
      const { visibleBottom } = viewportRef.current
      // Инерция свайпа двигает цель
      if (!st.touching && Math.abs(st.v) > 0.05) {
        st.target += st.v
        st.v *= FRICTION
      } else if (!st.touching) {
        st.v = 0
      }

      const contentH = paint(performance.now())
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
      clearTimeout(workspaceTimerRef.current)
      paintRef.current = null
      scene.dispose()
    }
  }, [])

  // Жесты: колесо и касания обрабатываем сами, без нативного скролла.
  useEffect(() => {
    const el = layerRef.current
    const st = S.current
    let gesture = null

    const onWheel = (event) => {
      if (event.ctrlKey) return
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (viewportRef.current?.height || 1) : 1
      st.v = 0
      st.target = Math.min(Math.max(st.target + event.deltaY * unit, 0), st.max)
    }
    const onDown = (event) => {
      if (event.defaultPrevented || appRef.current?.dataset.snowDragging === 'true' || (event.pointerType === 'mouse' && event.button !== 0)) return
      if (event.target?.closest?.('button, input')) return
      gesture = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, lastY: event.clientY, axis: null }
      st.moved = 0
      st.v = 0
      if (event.pointerType === 'touch') { st.touching = true; st.target = st.y }
    }
    const onMove = (event) => {
      if (!gesture || event.pointerId !== gesture.id || appRef.current?.dataset.snowDragging === 'true') return
      const dx = event.clientX - gesture.x
      const dy = event.clientY - gesture.y
      st.moved = Math.max(st.moved, Math.hypot(dx, dy))
      if (!gesture.axis) gesture.axis = gestureAxis(dx, dy)
      if (gesture.axis === 'y' && gesture.type === 'touch') {
        if (event.cancelable) event.preventDefault()
        const delta = gesture.lastY - event.clientY
        gesture.lastY = event.clientY
        st.y = Math.min(Math.max(st.y + delta, 0), st.max)
        st.target = st.y
        st.v = delta
      }
    }
    const finish = (event) => {
      if (!gesture || event.pointerId !== gesture.id) return
      if (gesture.axis !== 'y' || gesture.type !== 'touch') st.v = 0
      st.touching = false
      gesture = null
    }

    const onUp = (event) => finish(event)
    const onCancel = (event) => finish(event)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp, { passive: true })
    window.addEventListener('pointercancel', onCancel, { passive: true })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [])

  function toggleSnow() {
    snowOverrideRef.current = true
    setSnowEnabled((value) => !value)
  }

  function refreshMention(value, caret = value.length) {
    const token = getMentionAtCaret(value, caret)
    const options = token ? filterMentionAgents(token.query) : []
    setMention(token)
    setMentionOpen(Boolean(token && options.length))
    setMentionIndex(0)
    if (token && options.length) setToolsOpen(false)
  }

  function updateInput(value, caret = value.length) {
    setInput(value)
    refreshMention(value, caret)
  }

  function focusInput(caret) {
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      if (caret !== undefined) inputRef.current?.setSelectionRange(caret, caret)
    })
  }

  function toggleTools() {
    setMentionOpen(false)
    setToolsOpen((value) => !value)
  }

  function openMention() {
    const element = inputRef.current
    const start = element?.selectionStart ?? input.length
    const end = element?.selectionEnd ?? start
    const next = insertMentionTrigger(input, start, end)
    setToolsOpen(false)
    setInput(next.text)
    refreshMention(next.text, next.caret)
    focusInput(next.caret)
  }

  function selectMention(agent) {
    const token = mention || getMentionAtCaret(input, inputRef.current?.selectionStart ?? input.length)
    const next = replaceMention(input, token, agent)
    setInput(next.text)
    setMention(null)
    setMentionOpen(false)
    setMentionIndex(0)
    focusInput(next.caret)
  }

  function onMessageMention(event) {
    const link = event.target.closest?.('[data-mention]')
    if (!link) return
    event.preventDefault()
    event.stopPropagation()
    if (S.current.moved > 8) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString()) return
    const element = inputRef.current
    const start = element?.selectionStart ?? input.length
    const end = element?.selectionEnd ?? start
    const next = insertMessageMention(input, link.dataset.mention, start, end)
    setInput(next.text)
    setMention(null)
    setMentionOpen(false)
    setToolsOpen(false)
    focusInput(next.caret)
  }

  function toggleSearch() {
    setSearchEnabled((value) => !value)
    setToolsOpen(false)
  }

  function toggleUsage() {
    const next = !usageVisibleRef.current
    usageVisibleRef.current = next
    setUsageVisible(next)
    setToolsOpen(false)
    sceneInst.current?.invalidate()
    paintRef.current?.(performance.now())
  }

  function openWorkspace(entry, trigger) {
    clearTimeout(workspaceTimerRef.current)
    workspaceTriggerRef.current = trigger || document.activeElement
    workspaceActiveRef.current = true
    setWorkspaceSelection(entry)
    setWorkspaceOpen(true)
    sceneInst.current?.invalidate()
    if (!window.matchMedia(DESKTOP_WORKSPACE_QUERY).matches) inputRef.current?.blur()
    setToolsOpen(false)
    setMentionOpen(false)
  }

  const closeWorkspace = useCallback(() => {
    setWorkspaceOpen(false)
    clearTimeout(workspaceTimerRef.current)
    workspaceTimerRef.current = setTimeout(() => {
      workspaceActiveRef.current = false
      setWorkspaceSelection(null)
      sceneInst.current?.invalidate()
      if (workspaceTriggerRef.current?.isConnected) workspaceTriggerRef.current.focus({ preventScroll: true })
    }, 340)
  }, [])

  function send() {
    const text = input.trim()
    if (!text || busy) return

    const requested = resolveMentionAgent(text)
    const call = chooseCall(Math.random, requested)
    const startedAt = performance.now()
    const messageNumber = ++responseCountRef.current
    const activities = createMockActivities(startedAt + CALL_DURATION_MS, Math.random, call.agent, searchEnabled)
    const agent = { id: crypto.randomUUID(), role: 'agent', markdown: '', words: [], liked: false, calling: { text: call.text, startedAt }, activities, usage: { tokens: 0, requests: 0 } }
    const user = { id: crypto.randomUUID(), role: 'user', text }
    messagesRef.current = [...messagesRef.current, user, agent]
    S.current.scrollToEnd = true
    setInput('')
    setHasMessages(true)
    setBusy(true)
    setToolsOpen(false)
    setMention(null)
    setMentionOpen(false)
    setStatusText(call.text)
    setActiveAgent(BILL)
    sceneInst.current?.invalidate()
    paintRef.current?.(startedAt + 1)

    clearInterval(timerRef.current)
    clearTimeout(switchTimerRef.current)
    activityTimersRef.current.forEach(clearTimeout)
    activityTimersRef.current = []
    clearTimeout(replyTimerRef.current)
    switchTimerRef.current = setTimeout(() => setActiveAgent(call.agent), CALL_SWITCH_MS)
    for (const activity of activities) {
      activityTimersRef.current.push(setTimeout(() => {
        setStatusText(activity.text)
        sceneInst.current?.invalidate()
        paintRef.current?.(Math.max(performance.now(), activity.startedAt + 1))
      }, activity.startedAt - startedAt))
    }
    const replyDelay = activities.reduce((end, activity) => Math.max(end, activity.startedAt - startedAt + activity.duration), CALL_DURATION_MS)
    replyTimerRef.current = setTimeout(() => {
      setStatusText('')
      const chunks = streamMarkdown(mockReplyFor(messageNumber), WORDS_PER_TICK)
      let index = 0
      const write = () => {
        const t = performance.now()
        if (index < chunks.length) agent.markdown += chunks[index++]
        const words = markdownWords(agent.markdown, agent.files)
        for (let wordIndex = agent.words.length; wordIndex < words.length; wordIndex++) agent.words.push({ w: words[wordIndex], t })
        if (index >= chunks.length) {
          agent.durationMs = Math.max(0, performance.now() - startedAt)
          sceneInst.current?.invalidate()
          clearInterval(timerRef.current)
          setBusy(false)
        }
      }
      write()
      paintRef.current?.(performance.now())
      if (index < chunks.length) timerRef.current = setInterval(write, TICK_MS)
    }, replyDelay)
  }

  useEffect(() => {
    if (!mentionOpen) return
    const outside = (event) => {
      if (!barRef.current?.contains(event.target)) setMentionOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [mentionOpen])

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
    const text = msg.markdown ? markdownText(msg.markdown, msg.files) : msg.words.map((w) => w.w).join(' ')
    if (hit.kind === 'like') msg.liked = !msg.liked
    if (hit.kind === 'copy') navigator.clipboard?.writeText(text)
    if (hit.kind === 'share') {
      if (navigator.share) navigator.share({ text }).catch(() => {})
      else navigator.clipboard?.writeText(text)
    }
  }

  function onKeyDown(e) {
    const options = mention ? filterMentionAgents(mention.query) : []
    if (mentionOpen && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const direction = e.key === 'ArrowDown' ? 1 : -1
        setMentionIndex((index) => (index + direction + options.length) % options.length)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMentionOpen(false)
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !agentForMention(mention.query)) {
        e.preventDefault()
        selectMention(options[mentionIndex] || options[0])
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  const mentionAgents = mention ? filterMentionAgents(mention.query) : []
  const highlightedMention = mentionOpen && mentionAgents[mentionIndex] ? `mention-${mentionAgents[mentionIndex].id}` : undefined
  const activeWorkspace = fileEntries.find((entry) => entry.id === workspaceSelection?.id) || workspaceSelection

  return (
    <div className="app" ref={appRef} data-snow-mode={snowEnabled ? 'on' : 'off'} data-has-messages={hasMessages ? 'true' : 'false'} data-workspace-open={activeWorkspace ? 'true' : 'false'}>
      <canvas ref={sceneRef} className="scene" aria-hidden="true" />
      {snowEnabled && <Snowfall barRef={barRef} />}

      {/* Слой жестов и кликов: без нативной прокрутки, поэтому без рывков */}
      <div className="layer" ref={layerRef} onClick={onLayerClick}>
        <div className="textLayer" role="log" aria-label="Сообщения" aria-live="off" onClick={onMessageMention}>
          <div ref={textLayerRef} className="textContent" />
        </div>
        <div className="fileLayer">
          <div ref={fileLayerRef} className="fileContent">
            {fileEntries.map((entry) => <FileAttachment key={entry.id} entry={entry} onOpen={openWorkspace} sceneCanvasRef={sceneRef} />)}
          </div>
        </div>
      </div>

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
          <img src="/snow.png" alt="" width="26" height="26" className="snowIcon" draggable="false" />
        </button>
      )}
      <div className="visuallyHidden" role="status" aria-live="polite">{statusText}</div>

      <header className="header">
        <AgentIdentity agent={activeAgent} sceneCanvasRef={sceneRef} />
      </header>

      <footer className="composer">
        <div className="composerBody">
          <div className="bar" ref={barRef}>
          <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneRef} />
          <ToolMenu open={toolsOpen} searchEnabled={searchEnabled} usageVisible={usageVisible} sceneCanvasRef={sceneRef} onToggle={toggleTools} onClose={() => setToolsOpen(false)} onMention={openMention} onSearch={toggleSearch} onUsage={toggleUsage} />
          <input
            ref={inputRef}
            type="text"
            value={input}
            placeholder="Спрашивай, предлагай..."
            onChange={(e) => updateInput(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onKeyDown={onKeyDown}
            onFocus={(e) => {
              inputFocusedRef.current = true
              updateViewportRef.current?.()
              const token = getMentionAtCaret(e.target.value, e.target.selectionStart ?? e.target.value.length)
              if (!token || !agentForMention(token.query)) refreshMention(e.target.value, e.target.selectionStart ?? e.target.value.length)
            }}
            onBlur={(event) => {
              inputFocusedRef.current = false
              updateViewportRef.current?.()
              if (event.relatedTarget?.closest?.('.toolDrop-mention')) return
              setTimeout(() => {
                if (!mentionRef.current?.contains(document.activeElement)) setMentionOpen(false)
              }, 0)
            }}
            aria-label="Сообщение"
            aria-autocomplete="list"
            aria-controls="mention-picker"
            aria-expanded={mentionOpen}
            aria-activedescendant={highlightedMention}
          />
          <MentionPicker pickerRef={mentionRef} open={mentionOpen} agents={mentionAgents} highlighted={mentionIndex} onHighlight={setMentionIndex} onSelect={selectMention} />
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
                draggable="false"
                onError={() => setSendPng(false)}
              />
            ) : (
              <ArrowUp size={18} strokeWidth={2.6} />
            )}
          </button>
          </div>
        </div>
        <p className="composerCredit">made by @ibartyom</p>
      </footer>
      {activeWorkspace && <DocumentWorkspace file={activeWorkspace.file} open={workspaceOpen} sceneCanvasRef={sceneRef} onClose={closeWorkspace} />}
    </div>
  )
}
