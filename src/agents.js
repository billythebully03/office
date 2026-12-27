export const BILL = { id: 'bill', name: 'Билл', called: 'Билла', image: '/bill.png' }

// Имена файлов совпадают с идентификаторами агентов.
export const AGENTS = [
  { id: 'todd', name: 'Тод', called: 'Тода', image: '/todd.png' },
  { id: 'patrick', name: 'Патрик', called: 'Патрика', image: '/patrick.png' },
  { id: 'josy', name: 'Джози', called: 'Джози', image: '/josy.png' },
  { id: 'ralph', name: 'Ральф', called: 'Ральфа', image: '/ralph.png' },
]

export const ALL_AGENTS = [BILL, ...AGENTS]
export const ACCENT_COLOR = '#ffffff'
export const USER_BUBBLE_COLOR = '#2c2c2e'

export const CALL_VERBS = ['Зову', 'Бужу', 'Вызываю']
export const CALL_FADE_MS = 300
export const CALL_DURATION_MS = 2400
export const CALL_EXIT_MS = CALL_DURATION_MS - CALL_FADE_MS
export const CALL_SWITCH_MS = CALL_DURATION_MS
export const CALL_SHIMMER_MS = 2100
export const TOOL_FADE_MS = 240
export const SEARCH_DURATION_MS = 1500
export const THINKING_DURATION_MS = 1500

export const TOOL_DEFINITIONS = {
  search: { kind: 'search', image: '/net.png', duration: SEARCH_DURATION_MS, texts: ['Ищу в интернете...', 'Копаюсь в сети...'] },
  thinking: { kind: 'thinking', image: '/guess.png', duration: THINKING_DURATION_MS, texts: ['Думаю...', 'Размышляю о смысле бытия...', 'Философствую...'] },
}

export function chooseCall(random = Math.random, requestedAgent = null) {
  const pick = (items) => items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))]
  const verb = pick(CALL_VERBS)
  const agent = requestedAgent || pick(AGENTS)
  return { agent, text: `${verb} ${agent.called}` }
}

export function createToolActivity(kind, startedAt, random = Math.random, agent = null) {
  const definition = TOOL_DEFINITIONS[kind]
  if (!definition) return null
  const index = Math.min(definition.texts.length - 1, Math.max(0, Math.floor(random() * definition.texts.length)))
  return { kind, image: agent?.image || definition.image, text: definition.texts[index], startedAt, duration: definition.duration, fade: TOOL_FADE_MS }
}

export function createMockActivities(startedAt, random = Math.random, agent = null, search = true) {
  const activities = []
  let next = startedAt
  if (search) {
    const activity = createToolActivity('search', next, random, agent)
    activities.push(activity)
    next += activity.duration
  }
  activities.push(createToolActivity('thinking', next, random, agent))
  return activities
}

export function activityOpacity(elapsed, duration, fade = TOOL_FADE_MS, reduced = false) {
  if (elapsed < 0 || elapsed >= duration) return 0
  if (reduced) return 1
  if (elapsed < fade) return ease(elapsed / fade)
  if (elapsed > duration - fade) return ease((duration - elapsed) / fade)
  return 1
}

export function callingOpacity(elapsed, reduced = false) {
  return activityOpacity(elapsed, CALL_DURATION_MS, CALL_FADE_MS, reduced)
}

export function activeActivity(message, now) {
  if (message?.calling) {
    const elapsed = now - message.calling.startedAt
    if (elapsed >= 0 && elapsed < CALL_DURATION_MS) return { ...message.calling, kind: 'calling', image: message.calling.image || BILL.image, duration: CALL_DURATION_MS, fade: CALL_FADE_MS }
  }
  return message?.activities?.find((activity) => now >= activity.startedAt && now < activity.startedAt + activity.duration) || null
}

function ease(value) {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

export function callingShimmer(elapsed) {
  return (elapsed % CALL_SHIMMER_MS) / CALL_SHIMMER_MS
}
