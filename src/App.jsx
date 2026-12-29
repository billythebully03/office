import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { AgentIdentity, GLASS_STYLE } from './AgentIdentity.jsx'
import { ALL_AGENTS, BILL, agentTeam, teamStatus } from './agents.js'
import { MentionPicker } from './MentionPicker.jsx'
import { ToolMenu } from './ToolMenu.jsx'
import { Landing } from './Landing.jsx'
import { PlannerForm } from './PlannerForm.jsx'
import { officeRequest } from './officeApi.js'
import { scheduleImage } from './scheduleImages.js'
import { agentForMention, filterMentionAgents, getMentionAtCaret, insertMentionTrigger, insertMessageMention, replaceMention, resolveMentionAgents } from './mentions.js'
import { markdownText, markdownWords, streamMarkdown } from './markdown.js'
import { copyMessage, forwardMessage, readLike, saveLike } from './messageActions.js'
import { inferredAgents } from '../server/intent.js'
import { ChatScene } from './scene/chatScene.js'
import { gestureAxis } from './scene/scrollGesture.js'
import { BOTTOM_BLUR_GAP, GLASS_MARGIN } from './scene/progressiveBlur.js'
import { getKeyboardInset, getLayoutViewport, getViewport, pixelRatio } from './scene/viewport.js'
import { Snowfall } from './seasonal/Snowfall.jsx'
import { resolveSnowMode } from './seasonal/snow.js'

const TICK_MS = 35 // плавное появление текста после ответа модели
const WORDS_PER_TICK = 4
const FRICTION = 0.94 // затухание инерции за кадр после свайпа
const EASE = 0.2 // насколько за кадр лента догоняет цель (колесо даёт шаги по 100 px, это сглаживает их)

export default function App() {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendPng, setSendPng] = useState(true) // send.png из public/, иначе стрелка Lucide
  const [hasMessages, setHasMessages] = useState(false)
  const [snowEnabled, setSnowEnabled] = useState(() => resolveSnowMode(window.location.search, import.meta.env.VITE_SNOW_MODE))
  const [activeAgents, setActiveAgents] = useState([BILL])
  const [statusText, setStatusText] = useState('')
  const [toolsOpen, setToolsOpen] = useState(false)
  const [searchEnabled, setSearchEnabled] = useState(false)
  const [usageVisible, setUsageVisible] = useState(false)
  const [mention, setMention] = useState(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [started, setStarted] = useState(false)
  const [starting, setStarting] = useState(false)
  const [onboarding, setOnboarding] = useState(false)
  const [formEntries, setFormEntries] = useState([])
  const [attachments, setAttachments] = useState([])
  const [notice, setNotice] = useState('')
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false)
  const snowOverrideRef = useRef(false)
  const appRef = useRef(null)
  const barRef = useRef(null)
  const inputRef = useRef(null)
  const textLayerRef = useRef(null)
  const formLayerRef = useRef(null)
  const formSignatureRef = useRef('[]')
  const photoRef = useRef(null)
  const photoAutoRef = useRef(false)
  const onboardingMessageRef = useRef(null)
  const startedRef = useRef(false)
  const busyRef = useRef(false)
  const busyTextRef = useRef('')
  const busyMessageIdRef = useRef('')
  const cancelledMessagesRef = useRef(new Set())
  const controllerRef = useRef(null)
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
  const timersRef = useRef(new Map())
  const jobRef = useRef(null)
  const pollersRef = useRef(new Map())
  const seenEventsRef = useRef(new Set())
  const confirmationRef = useRef(false)
  const usageVisibleRef = useRef(false)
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
      const W = viewportWidth
      const sceneRect = sceneRef.current.getBoundingClientRect()
      const barRect = barRef.current?.getBoundingClientRect() || { top: H - 86, bottom: H }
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
      })
      scene.syncText(textLayerRef.current, st.y)
      if (formLayerRef.current) formLayerRef.current.style.transform = `translateY(${-st.y}px)`
      if (scene.formSignature !== formSignatureRef.current) {
        formSignatureRef.current = scene.formSignature
        setFormEntries(scene.formEntries)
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
      for (const timer of timersRef.current.values()) clearInterval(timer)
      for (const timer of pollersRef.current.values()) clearTimeout(timer)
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
      if (event.target?.closest?.('.markdownTableText[data-scrollable="true"]') && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) return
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
    if (confirmationRef.current) return
    setMentionOpen(false)
    setToolsOpen((value) => !value)
  }

  function openMention() {
    if (confirmationRef.current) return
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
    if (!link || confirmationRef.current) return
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

  function notify(message) { setNotice(message); setTimeout(() => setNotice(''), 4500) }
  function confirmation(value) { confirmationRef.current = Boolean(value); setAwaitingConfirmation(Boolean(value)); if (value) { setToolsOpen(false); setMentionOpen(false) } }

  function repaint() { sceneInst.current?.invalidate(); paintRef.current?.(performance.now()) }

  function newAgent(message = {}) { const id = message.id || crypto.randomUUID(); return { id, role: 'agent', agent: 'bill', markdown: '', words: [], liked: readLike(message.historyId || id), showActions: true, ...message } }

  function restoreMessages(result, greeting) {
    const history = Array.isArray(result.history) ? result.history : []
    const messages = []
    const jobEvents = result.job?.events ? result.job.events.slice().sort((a, b) => (a.order || a.seq || 0) - (b.order || b.seq || 0)) : []
    for (const entry of history.filter((entry) => entry?.text && ['user', 'agent'].includes(entry.role))) {
      if (entry.role === 'user') { messages.push({ id: entry.id || crypto.randomUUID(), role: 'user', text: entry.text }); continue }
      const event = jobEvents.find((item) => item.id === entry.id && ['message', 'decision', 'comment'].includes(item.type))
      const id = event ? (event.taskId && event.type !== 'comment' ? `job:${result.job.id}:task:${event.taskId}` : `job:${result.job.id}:event:${event.id}`) : entry.id || crypto.randomUUID()
      const duration = entry.durationMs ?? entry.duration_ms ?? event?.durationMs
      const message = newAgent({ id, historyId: entry.id, agent: entry.agent || 'bill', markdown: entry.text, words: markdownWords(entry.text).map((word) => ({ w: word, t: performance.now() - 500 })), ...(Number.isFinite(duration) ? { durationMs: duration } : {}), ...(event ? { workflow: true, eventType: event.type, eventSeq: event.seq } : {}) })
      const previous = event?.taskId && event.type !== 'comment' ? messages.findIndex((item) => item.id === id) : -1
      if (previous >= 0) messages[previous] = message
      else messages.push(message)
    }
    if (result.job) {
      const remaining = messages.filter((entry) => entry.role === 'user')
      const add = (text, id) => { const index = remaining.findIndex((entry) => entry.text === text); if (index >= 0) { remaining.splice(index, 1); return } if (text) messages.push({ id, role: 'user', text }) }
      add(result.job.text, `job:${result.job.id}:user`)
      for (const [index, text] of (result.job.followups || []).entries()) add(text, `job:${result.job.id}:followup:${index}`)
    }
    if (!messages.length && !result.job) messages.push(greeting)
    if (result.form && messages.length) { const last = messages.at(-1); if (last.role === 'agent' && last.markdown === result.text) last.form = result.form }
    if (!result.job) return messages
    const orderById = new Map()
    for (const item of jobEvents) if (item.order) orderById.set(item.id, item.order)
    const agents = messages.filter((entry) => entry.role === 'agent' && orderById.has(entry.historyId)).slice().sort((a, b) => (orderById.get(a.historyId) || 0) - (orderById.get(b.historyId) || 0))
    let agentIndex = 0
    return messages.map((entry) => entry.role === 'agent' && orderById.has(entry.historyId) ? agents[agentIndex++] : entry)
  }

  function reveal(agent, text, startedAt, immediate = false) {
    clearInterval(timersRef.current.get(agent.id)); timersRef.current.delete(agent.id)
    if (!agent.workflow) clearInterval(timerRef.current)
    const now = performance.now()
    if (immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      agent.markdown = text
      agent.words = markdownWords(text).map((word) => ({ w: word, t: now - 500 }))
      agent.durationMs = Number.isFinite(agent.serverDurationMs) ? agent.serverDurationMs : Math.max(0, now - startedAt)
      if (!agent.workflow) { setBusy(false); busyRef.current = false }
      repaint(); return
    }
    const chunks = streamMarkdown(text, WORDS_PER_TICK)
    let index = 0
    const write = () => {
      const time = performance.now()
      if (index < chunks.length) agent.markdown += chunks[index++]
      const words = markdownWords(agent.markdown)
      for (let wordIndex = agent.words.length; wordIndex < words.length; wordIndex++) agent.words.push({ w: words[wordIndex], t: time })
      if (index >= chunks.length) {
        agent.durationMs = Number.isFinite(agent.serverDurationMs) ? agent.serverDurationMs : Math.max(0, time - startedAt)
        if (!agent.workflow) { setBusy(false); busyRef.current = false }
        clearInterval(timersRef.current.get(agent.id)); timersRef.current.delete(agent.id)
      }
      repaint()
    }
    agent.markdown = ''; agent.words = []
    write(); if (index < chunks.length) { const timer = setInterval(write, TICK_MS); timersRef.current.set(agent.id, timer); if (!agent.workflow) timerRef.current = timer }
  }

  function setResponse(message, response, startedAt, immediate = false) {
    const agent = ALL_AGENTS.find((entry) => entry.id === response.agent) || BILL
    setActiveAgents(agentTeam(response.agents?.length ? response.agents : [agent])); setStatusText(response.text?.length > 160 ? `${agent.name} ответил.` : markdownText(response.text || ''))
    if (response.messageId && message.id !== response.messageId) { clearInterval(timersRef.current.get(message.id)); timersRef.current.delete(message.id); message.id = response.messageId; message.historyId = response.messageId; message.liked = readLike(response.messageId) }
    message.agent = agent.id; message.calling = null; message.activities = []; message.form = response.form || null
    if (Number.isFinite(response.durationMs)) message.serverDurationMs = response.durationMs
    message.usage = response.usage || { tokens: 0, requests: 0 }
    confirmation(['review', 'proposal'].includes(response.form?.kind))
    if (typeof response.onboarding === 'boolean') setOnboarding(response.onboarding)
    reveal(message, response.text || 'Готово.', startedAt, immediate)
  }

  function applyJob(job, scroll = false) {
    if (!job) return
    const nearBottom = S.current.max - S.current.y < 140
    const events = (job.events || []).slice().sort((a, b) => (a.order || a.seq || 0) - (b.order || b.seq || 0))
    for (const event of events) {
      if (seenEventsRef.current.has(event.id)) continue
      seenEventsRef.current.add(event.id)
      const agent = ALL_AGENTS.find((entry) => entry.id === event.agent) || BILL
      const messageId = event.taskId && event.type !== 'comment' ? `job:${job.id}:task:${event.taskId}` : `job:${job.id}:event:${event.id}`
      let message = messagesRef.current.find((entry) => entry.id === messageId)
      if (!message) { message = newAgent({ id: messageId, agent: agent.id, workflow: true, showActions: ['message', 'decision', 'comment'].includes(event.type) }); messagesRef.current = [...messagesRef.current, message] }
      if (message.eventSeq && message.eventSeq > event.seq) continue
      message.eventSeq = event.seq; message.agent = agent.id; message.eventType = event.type
      if (event.type === 'status') {
        if (message.markdown) continue
        message.calling = { text: event.text, startedAt: performance.now(), image: agent.image, persistent: true }
        message.activities = []; message.form = null
      } else {
        message.calling = null; message.activities = []; message.form = event.form ? { ...event.form, jobId: job.id } : null
        if (['message', 'decision', 'comment'].includes(event.type) && message.historyId !== event.id) { message.historyId = event.id; message.liked = readLike(event.id) }
        message.showActions = ['message', 'decision', 'comment'].includes(event.type); message.usage = event.usage || { tokens: 0, requests: 0 }
        if (Number.isFinite(event.durationMs)) message.serverDurationMs = event.durationMs
        else if (Number.isFinite(job.createdAt)) message.serverDurationMs = Math.max(0, Date.now() - job.createdAt)
        if (message.markdown !== event.text) reveal(message, event.text || '', performance.now(), false)
      }
      setStatusText(event.type === 'status' ? event.text : event.text.length > 160 ? `${agent.name} ответил.` : event.text)
    }
    if (job.participants?.length) setActiveAgents(agentTeam(job.participants))
    if (job.pending) confirmation(true)
    else if (jobRef.current === job.id) confirmation(false)
    if (scroll || nearBottom) S.current.scrollToEnd = true
    setHasMessages(true); repaint()
  }

  function clearPollers() {
    for (const timer of pollersRef.current.values()) clearTimeout(timer)
    pollersRef.current.clear()
  }

  function scheduleJob(job, delay = 250) {
    if (!job?.id) return
    if (job.status === 'done' || job.status === 'cancelled') { clearTimeout(pollersRef.current.get(job.id)); pollersRef.current.delete(job.id); if (jobRef.current === job.id) jobRef.current = null; busyRef.current = false; setBusy(false); busyTextRef.current = ''; busyMessageIdRef.current = ''; return }
    if (job.status === 'waiting') { clearTimeout(pollersRef.current.get(job.id)); pollersRef.current.delete(job.id); busyRef.current = false; setBusy(false); busyTextRef.current = ''; busyMessageIdRef.current = ''; return }
    if (pollersRef.current.has(job.id)) clearTimeout(pollersRef.current.get(job.id))
    const timer = setTimeout(async () => {
      pollersRef.current.delete(job.id)
      try {
        const last = Math.max(0, ...(messagesRef.current.filter((entry) => entry.id.startsWith(`job:${job.id}:`)).map((entry) => entry.eventSeq || 0)))
        const result = await officeRequest({ action: 'advance', jobId: job.id, since: last })
        if (result.job) { applyJob(result.job); scheduleJob(result.job, 1100) }
      } catch (error) { notify(error.message); scheduleJob(job, 3000) }
    }, delay)
    pollersRef.current.set(job.id, timer)
  }

  async function startOffice() {
    if (starting || busyRef.current) return
    setStarting(true); const startedAt = performance.now()
    try {
      const result = await officeRequest({ action: 'start' })
      setStarted(true); startedRef.current = true; setHasMessages(true)
      const message = newAgent()
      onboardingMessageRef.current = message
      messagesRef.current = restoreMessages(result, message)
      setOnboarding(Boolean(result.onboarding))
      if (result.persistent === false) notify('Пока данные сохраняются только в этой сессии.')
      if (result.job) {
        jobRef.current = result.job.id; applyJob(result.job, true); scheduleJob(result.job)
        if (result.job.status === 'running') { busyRef.current = true; setBusy(true); busyTextRef.current = result.job.text; busyMessageIdRef.current = `job:${result.job.id}` }
      }
      else if (!result.history?.length) setResponse(message, result, startedAt, true)
      else { const last = result.history.findLast((entry) => entry.role === 'agent'); if (last?.agent) setActiveAgents(agentTeam([last.agent])); if (['review', 'proposal'].includes(result.form?.kind)) confirmation(true) }
      S.current.scrollToEnd = true
      repaint()
    } catch (error) {
      notify(error.message)
    } finally { setStarting(false) }
  }

  function openPhoto(auto = false) { if (confirmationRef.current) return; photoAutoRef.current = auto; photoRef.current?.click(); setToolsOpen(false) }

  async function addPhotos(files, auto = false) {
    if (!files?.length) return
    try {
      const images = await Promise.all(Array.from(files).slice(0, 2).map(scheduleImage))
      if (images.reduce((sum, image) => sum + image.data.length, 0) > 2_000_000) throw new Error('Фото вместе слишком большие. Выбери одно или уменьши их.')
      if (auto) await send('', images)
      else setAttachments((previous) => [...previous, ...images].slice(0, 2))
    } catch (error) { notify(error.message) }
    if (photoRef.current) photoRef.current.value = ''
  }

  function expectedAgents(text, images = []) {
    const find = (id) => ALL_AGENTS.find((agent) => agent.id === id) || BILL
    const requested = resolveMentionAgents(text)
    const inferred = inferredAgents(text)
    const command = inferred.includes('todd') && /поставь|запиши|добавь|назначь|создай|напомни|забронируй|запланируй|перенеси/iu.test(text)
    if (requested.length) {
      if (inferred.length > 1) return agentTeam([...requested, ...inferred.map(find)])
      return searchEnabled && !command && !inferred.includes('todd') && !requested.some((agent) => agent.id === 'ralph') ? [...requested, find('ralph')] : requested
    }
    if (images.length || /\d{1,2}:\d{2}\s*[–—-]\s*\d{1,2}:\d{2}/u.test(text) && /понедельник|вторник|сред|четверг|пятниц|суббот|воскресен|расписан/iu.test(text) || onboarding && /расписани|пн|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье/iu.test(text)) return [find('todd'), find('patrick')]
    if (/день[- ]исключ|не как обычно|вместо обычн/iu.test(text)) return [find('todd')]
    if (inferred.length) return agentTeam(inferred.map(find))
    if (searchEnabled) return [find('ralph')]
    return [BILL]
  }

  async function cancelResponse(text = busyTextRef.current) {
    const previousJob = jobRef.current
    const cancelled = cancelledMessagesRef.current.has(busyMessageIdRef.current)
    controllerRef.current?.abort()
    controllerRef.current = null
    clearPollers()
    if (previousJob) {
      try {
        const result = await officeRequest({ action: 'cancel', jobId: previousJob })
        if (result?.job) applyJob(result.job, text)
      } catch (error) { notify(error.message || 'Не удалось остановить ответ. Попробуй ещё раз.') }
      if (jobRef.current === previousJob) jobRef.current = null
    }
    if (!cancelled) {
      cancelledMessagesRef.current.add(busyMessageIdRef.current)
      messagesRef.current = messagesRef.current.filter((entry) => entry.id !== busyMessageIdRef.current)
      notify('Ответ остановлен.')
    }
    busyRef.current = false; setBusy(false); busyTextRef.current = ''; busyMessageIdRef.current = ''
    repaint()
  }

  async function send(value = input, suppliedImages = attachments, choice = null, decisionJob = null) {
    const text = typeof value === 'string' ? value.trim() : ''
    const images = suppliedImages || []
    if ((!text && !images.length && !choice) || busyRef.current || confirmationRef.current && !choice) return
    const startedAt = performance.now(); let selected = expectedAgents(text, images)
    const previous = onboardingMessageRef.current
    const proposal = messagesRef.current.slice().reverse().find((item) => item.role === 'agent' && item.form?.kind === 'proposal')
    if (choice) { const owner = proposal?.agent || previous?.agent; if (owner) selected = [ALL_AGENTS.find((entry) => entry.id === owner) || BILL] }
    const updateProposal = proposal && (Boolean(choice) || /^(да|нет|ок|окей|подходит|другое время|отмена|передумал|передумала)/iu.test(text))
    const update = (onboarding && previous && (Boolean(choice) || Boolean(text) || Boolean(images.length))) || Boolean(updateProposal)
    const message = update ? (updateProposal ? proposal : previous) : newAgent({ showActions: true })
    const preservedForm = update && choice && ['review', 'proposal'].includes(message?.form?.kind) ? message.form : null
    const controller = new AbortController(); controllerRef.current = controller
    cancelledMessagesRef.current.delete(message.id)
    busyMessageIdRef.current = message.id; busyTextRef.current = text
    if (decisionJob) { setBusy(true); busyRef.current = true; setToolsOpen(false); setMentionOpen(false); try { const response = await officeRequest({ action: 'decision', jobId: decisionJob, choice, text }, { signal: controller.signal }); if (response.job) { jobRef.current = response.job.id; applyJob(response.job, true); scheduleJob(response.job, 150) } } catch (error) { if (controllerRef.current && !controllerRef.current.signal.aborted) notify(error.message) } finally { if (controllerRef.current === controller) controllerRef.current = null; setBusy(false); busyRef.current = false; busyTextRef.current = ''; busyMessageIdRef.current = ''; repaint() } return }
    if (!update) {
      if (text || images.length) messagesRef.current = [...messagesRef.current, { id: crypto.randomUUID(), role: 'user', text: text || 'Фото расписания' }]
      messagesRef.current = [...messagesRef.current, message]
    } else if (!preservedForm) { message.form = null; message.markdown = ''; message.words = [] }
    message.calling = preservedForm ? null : { text: teamStatus(selected, Boolean(images.length) || /расписан|занят|урок/iu.test(text)), startedAt, image: selected[0].image, persistent: true }
    message.activities = []
    S.current.scrollToEnd = true; setInput(''); setAttachments([]); setHasMessages(true); setBusy(true); busyRef.current = true; setToolsOpen(false); setMention(null); setMentionOpen(false); setStatusText(message.calling?.text || 'Подтверждение…'); setActiveAgents(selected); repaint()
    try {
      const response = await officeRequest({ action: 'message', text, choice, workflow: true, search: searchEnabled, images: images.map(({ data, mimeType }) => ({ data, mimeType })) }, { signal: controller.signal })
      if (cancelledMessagesRef.current.has(message.id)) {
        if (response.job) { try { await officeRequest({ action: 'cancel', jobId: response.job.id }) } catch { notify('Не удалось остановить ответ. Попробуй ещё раз.') } clearPollers(); jobRef.current = null }
        return
      }
      if (response.job) {
        if (!update) messagesRef.current = messagesRef.current.filter((item) => item.id !== message.id)
        jobRef.current = response.job.id; applyJob(response.job, true); scheduleJob(response.job)
        return
      }
      if (response.update && !update && previous) {
        messagesRef.current = messagesRef.current.filter((item) => item.id !== message.id)
        setResponse(previous, response, startedAt, true)
      } else setResponse(message, response, startedAt, Boolean(response.update || update || ['review', 'proposal'].includes(response.form?.kind)))
      if (response.onboarding) onboardingMessageRef.current = message
      else if (onboarding && (response.update || update)) onboardingMessageRef.current = message
      if (response.onboarding === false) setOnboarding(false)
      S.current.scrollToEnd = true
    } catch (error) {
      if (!controller.signal.aborted) setResponse(message, { agent: 'bill', text: error.message, ...(preservedForm ? { form: preservedForm } : {}) }, startedAt, true)
    } finally { if (controllerRef.current === controller) controllerRef.current = null; repaint() }
  }

  function submitForm(text, kind, choice = null, jobId = null) { send(text, [], choice, jobId) }

  function openCalendar() { if (confirmationRef.current) return; setToolsOpen(false); if (onboarding) { notify('Календарь откроется после знакомства.'); return }; send('Покажи моё расписание на неделю', []) }
  function openMemory() { if (confirmationRef.current) return; setToolsOpen(false); if (onboarding) { notify('Память откроется после знакомства.'); return }; send('Что ты помнишь?', []) }

  useEffect(() => {
    if (!mentionOpen) return
    const outside = (event) => {
      if (!barRef.current?.contains(event.target)) setMentionOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [mentionOpen])

  // Клик по иконке: если палец сдвинулся заметно, это прокрутка, а не клик
  async function messageAction(id, kind) {
    const msg = messagesRef.current.find((item) => item.id === id)
    if (!msg) return
    if (kind === 'like') { msg.liked = !msg.liked; saveLike(msg.historyId || msg.id, msg.liked); repaint(); return }
    const text = msg.markdown ? markdownText(msg.markdown) : (msg.text || msg.words.map((word) => word.w).join(' '))
    if (!text) return
    if (kind === 'copy') { const copied = await copyMessage(text); notify(copied ? 'Скопировано.' : 'Не удалось скопировать. Выдели текст вручную.'); return }
    if (kind === 'share') { const result = await forwardMessage(text); if (result === 'copied') notify('Скопировано для пересылки.'); else if (result === 'failed') notify('Не удалось переслать. Выдели текст вручную.'); }
  }

  function onLayerClick(e) {
    const button = e.target.closest?.('.messageAction')
    if (button) { e.preventDefault(); e.stopPropagation(); messageAction(button.dataset.messageId, button.dataset.action); return }
    const scene = sceneInst.current
    if (!scene || S.current.moved > 8) return
    const rect = sceneRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top + S.current.y
    const hit = scene.hitboxes.find((item) => x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h)
    if (hit) messageAction(hit.id, hit.kind)
  }

  function onKeyDown(e) {
    if (busyRef.current) {
      if (e.key === 'Escape') { e.preventDefault(); cancelResponse() }
      return
    }
    if (confirmationRef.current) return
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

  return (
    <div className="app" ref={appRef} data-snow-mode={started && snowEnabled ? 'on' : 'off'} data-has-messages={hasMessages ? 'true' : 'false'} data-started={started ? 'true' : 'false'}>
      <canvas ref={sceneRef} className="scene" aria-hidden="true" />
      {started && snowEnabled && <Snowfall barRef={barRef} />}

      <div className="layer" ref={layerRef} onClick={onLayerClick}>
        <div className="textLayer" role="log" aria-label="Сообщения" aria-live="off" onClick={onMessageMention}>
          <div ref={textLayerRef} className="textContent" />
        </div>
        <div className="formLayer"><div ref={formLayerRef} className="formContent">{formEntries.map((entry) => <PlannerForm key={entry.id} entry={entry} busy={busy} sceneCanvasRef={sceneRef} onSubmit={submitForm} onPhoto={openPhoto} />)}</div></div>
      </div>

      {!started && <Landing onStart={startOffice} loading={starting} />}
      {notice && !toolsOpen && !mentionOpen && <div className="officeNotice" role="status">{notice}</div>}
      {started && (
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

      {started && <header className="header">
        <AgentIdentity agents={activeAgents} sceneCanvasRef={sceneRef} />
      </header>}

      {started && <footer className="composer">
        <div className="composerBody">
          {attachments.length > 0 && <div className="attachmentPreview" aria-label="Прикреплённые фото">{attachments.map((image) => <div key={image.id}><img src={image.preview} alt={image.name} /><button type="button" aria-label={`Убрать ${image.name}`} onClick={() => setAttachments((items) => items.filter((item) => item.id !== image.id))}>×</button></div>)}</div>}
          <div className="bar" ref={barRef}>
          <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneRef} />
          <ToolMenu open={toolsOpen} disabled={busy || awaitingConfirmation} searchEnabled={searchEnabled} usageVisible={usageVisible} onToggle={toggleTools} onClose={() => setToolsOpen(false)} onMention={openMention} onSearch={toggleSearch} onUsage={toggleUsage} onPhoto={() => openPhoto(false)} onCalendar={openCalendar} onMemory={openMemory} />
          <input
            ref={inputRef}
            type="text"
            value={input}
            placeholder={awaitingConfirmation ? 'Сначала подтверди действие выше…' : busy ? 'Ответ в процессе…' : 'Спрашивай, предлагай...'}
            disabled={busy || awaitingConfirmation}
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
            onClick={() => send()}
            disabled={(!input.trim() && !attachments.length) || busy || awaitingConfirmation}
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
          {busy && (
            <button
              className="stopBtn"
              onClick={() => cancelResponse()}
              aria-label="Остановить ответ"
            >
              <Square size={14} fill="currentColor" strokeWidth={0} />
            </button>
          )}
          </div>
        </div>
        <p className="composerCredit">made by @ibartyom</p>
      </footer>}
      <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => addPhotos(event.target.files, photoAutoRef.current)} />
    </div>
  )
}
