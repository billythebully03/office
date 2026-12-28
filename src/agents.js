export const BILL = { id: 'bill', name: 'Билл', called: 'Билла', image: '/bill.png' }

// Имена файлов совпадают с идентификаторами агентов.
export const AGENTS = [
  { id: 'todd', name: 'Тод', called: 'Тода', image: '/todd.png' },
  { id: 'patrick', name: 'Патрик', called: 'Патрика', image: '/patrick.png' },
  { id: 'josy', name: 'Джози', called: 'Джози', image: '/josy.png' },
  { id: 'ralph', name: 'Ральф', called: 'Ральфа', image: '/ralph.png' },
]

export const ALL_AGENTS = [BILL, ...AGENTS]

export function agentTeam(values = []) {
  const team = []
  for (const value of values) {
    const agent = typeof value === 'string' ? ALL_AGENTS.find((item) => item.id === value) : value && ALL_AGENTS.find((item) => item.id === value.id)
    if (agent && !team.some((item) => item.id === agent.id)) team.push(agent)
  }
  return team.length ? team : [BILL]
}

export function teamLabel(values = []) {
  const team = agentTeam(values)
  if (team.length === 1) return team[0].name
  if (team.length === 2) return `${team[0].name} и ${team[1].name}`
  if (team.length === 3) return `${team[0].name}, ${team[1].name} и ${team[2].name}`
  return `${team[0].name}, ${team[1].name} и ещё ${team.length - 2}`
}

export function teamStatus(values = [], schedule = false) {
  const team = agentTeam(values)
  if (team.length > 1) return schedule ? `${teamLabel(team)} разбирают расписание…` : `${teamLabel(team)} уже в деле…`
  return ({ bill: 'Думаю…', todd: 'Тод смотрит календарь…', patrick: 'Патрик разбирает расписание…', josy: 'Джози вспоминает детали…', ralph: 'Ральф проверяет информацию…' })[team[0].id] || 'Думаю…'
}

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
    if (elapsed >= 0 && (message.calling.persistent || elapsed < CALL_DURATION_MS)) return { ...message.calling, kind: 'calling', image: message.calling.image || BILL.image, duration: message.calling.persistent ? Infinity : CALL_DURATION_MS, fade: CALL_FADE_MS }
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
