import { AGENT_PROFILES, AGENT_TOOLS } from '../src/plannerConfig.js'
import { appendToolTables } from './tables.js'
import { calendarTable, conflicts, dateShift, durationMinutes, expandedEvents, humanDate, parseDate, parseTime, suggestTime, timeMinutes, toTime } from './calendar.js'
import { clockContext, clockIntent } from './clock.js'
import { eventCommand, eventDetails } from './intent.js'
import { searchSummary } from './search.js'

const id = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const clean = (value, limit = 4000) => String(value || '').trim().slice(0, limit)
const normalize = (value) => String(value || '').toLowerCase().replace(/ё/gu, 'е')
const sum = (items = []) => items.reduce((total, item) => ({ tokens: total.tokens + Number(item?.usage?.tokens ?? item?.tokens ?? 0), requests: total.requests + Number(item?.usage?.requests ?? item?.requests ?? 0) }), { tokens: 0, requests: 0 })
const publicResult = (value) => String(value || '').split('\n').filter((line) => !/functionCall|tool_calls|"(?:name|args|function)"\s*:/iu.test(line)).join('\n').replace(/\b(?:call_agent|calendar_check|calendar_create|calendar_cancel|memory_recall|memory_save|web_search|current_time|read_schedule|render_table)\b/gu, '').trim()

const normalizeText = (value) => String(value || '').toLowerCase().replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim()

export function similarText(a, b) {
  const left = normalizeText(a); const right = normalizeText(b)
  if (!left || !right) return false
  if (left.length <= 24 || right.length <= 24) return left === right
  if (left.includes(right) || right.includes(left)) return true
  const leftWords = new Set(left.split(' ')); const rightWords = new Set(right.split(' '))
  if (!leftWords.size || !rightWords.size) return left === right
  let overlap = 0
  for (const word of leftWords) if (rightWords.has(word)) overlap++
  const union = leftWords.size + rightWords.size - overlap
  return overlap / union >= 0.66
}

export function duplicateOf(text, job, agent, item) {
  const value = normalizeText(text)
  if (!value) return false
  return job.events.some((event) => {
    if (event.agent === agent || event.type === 'status') return false
    if (!['message', 'comment', 'decision'].includes(event.type)) return false
    if (item && event.taskId === item.id) return false
    return similarText(value, event.text)
  })
}

function emitAnswer(job, item, agent, type, text, extra = {}) {
  const value = clean(text)
  if (!value || duplicateOf(value, job, agent, item)) return null
  return event(job, agent, type, value, { taskId: item?.id, ...extra })
}

function status(agent, task = '') {
  const text = normalize(String(task).split('\nОбщий контекст:')[0])
  if (agent === 'todd') return /провер|конфликт|свободн/u.test(text) ? 'Тод проверяет календарь и свободное время…' : /добав|постав|запиш|событи|встреч/u.test(text) ? 'Тод готовит запись в календаре…' : 'Тод смотрит календарь…'
  if (agent === 'josy') return /провер|конфликт|сход|свер/u.test(text) ? 'Джози проверяет детали и возможные конфликты…' : /запомни|сохран/u.test(text) ? 'Джози сохраняет важное…' : 'Джози вспоминает детали…'
  if (agent === 'ralph') return 'Ральф ищет и проверяет источники…'
  if (agent === 'patrick') return 'Патрик разбирает расписание…'
  return 'Билл собирает команду и план работы…'
}

function event(job, agent, type, text, extra = {}) {
  const item = extra.taskId && job.tasks.find((entry) => entry.id === extra.taskId)
  const duration = ['message', 'decision', 'comment'].includes(type) ? { durationMs: Math.max(0, Date.now() - (item?.startedAt || job.createdAt)) } : {}
  const value = { id: id(), seq: job.events.length + 1, agent, type, text: clean(text, 12000), ...(item ? { startedAt: item.startedAt, order: item.order } : { startedAt: Date.now() }), ...duration, ...extra }
  job.events.push(value)
  return value
}

function task(job, agent, prompt, { parent = null, depth = 0, trail = [], public: visible = true } = {}) {
  const value = { id: id(), agent, prompt: clean(prompt), parent, depth, trail: [...trail, agent], public: visible, status: 'queued', stage: 'model', createdAt: Date.now(), startedAt: Date.now(), order: job.events.length + 1, outputs: [], usage: { tokens: 0, requests: 0 } }
  job.tasks.push(value)
  if (visible) event(job, agent, 'status', status(agent, prompt), { taskId: value.id, order: value.order })
  return value
}

function agentHistory(history, agent) {
  return history.filter((entry) => entry.role === 'user' || entry.agent === agent || entry.agent === 'bill').slice(-6).map((entry) => ({ role: entry.role === 'agent' ? 'model' : 'user', parts: [{ text: entry.text }] }))
}

function taskPrompt(item, job) {
  if (item.stage === 'followup') {
    const children = job.tasks.filter((entry) => entry.parent === item.id && entry.status === 'done')
    const outputs = [...item.outputs, ...children.map((entry) => ({ name: 'call_agent', agent: entry.agent, result: { agent: entry.agent, text: entry.result || '', outputs: entry.outputs } }))]
    return `Исходная задача: ${item.prompt}\nРезультаты специалистов и инструментов: ${JSON.stringify(outputs)}\nДай только свой короткий человеческий ответ. Если коллега уже дал отдельный результат пользователю, не повторяй его и не выдавай за свой. Если есть полезный следующий шаг или противоречие — скажи. Если результатов достаточно и добавлять нечего, ответь одной короткой фразой, не пересказывая чужой ответ.`
  }
  return `${item.parent ? 'Коллега попросил помочь. ' : 'Пользователь написал: '}${item.prompt}\nТы отвечаешь от своего имени и лично за свою часть. Если нужна другая компетенция — обратись к коллеге, а не делай вид, что уже знаешь ответ. Для независимых частей можно позвать несколько специалистов параллельно. Не раскрывай технические названия инструментов или внутренние рассуждения. Если важное действие требует решения пользователя, предложи вариант и дождись подтверждения.`
}

function cleanOutputs(outputs) {
  return outputs.map((output) => ({ name: output.name, ...(output.agent ? { agent: output.agent } : {}), result: output.result }))
}

function visibleOutputs(item, outputs) {
  if (item.agent === 'josy' && /конфликт|пересеч|свободн|проверь/iu.test(item.prompt) && !/покажи|таблиц|выведи/iu.test(item.prompt)) return outputs.map((output) => output.name === 'calendar_check' ? { ...output, result: { ...output.result, table: undefined } } : output)
  return outputs
}

function josyCalendar(item, outputs, today) {
  const output = outputs.find((entry) => entry.name === 'calendar_check')?.result
  if (item.agent !== 'josy' || !output || !/конфликт|пересеч|свободн|проверь/iu.test(item.prompt)) return ''
  const date = parseDate(item.prompt, today) || output.date; const start = parseTime(item.prompt); const duration = durationMinutes(item.prompt)
  if (start && date) {
    const end = toTime(timeMinutes(start) + duration); const collisions = conflicts(output.events || [], date, start, end)
    if (collisions.length) { const alternative = suggestTime(output.events || [], date, start, duration); return `Я проверила: в ${start} уже ${collisions.map((entry) => entry.title.toLowerCase()).join(', ')}.${alternative ? ` Можно в ${alternative}.` : ' Лучше выбрать другое время.'}` }
    return `Я проверила — в ${start} на ${humanDate(date)} конфликтов нет.`
  }
  if (!output.events?.length) return `Я проверила — на ${humanDate(date || today)} пока пусто, конфликтов не вижу.`
  return 'Я проверила календарь. Вот что уже стоит:'
}

function fallbackText(item, outputs, fallback) {
  const text = fallback(outputs, item.agent)
  if (text) return text
  if (/привет|здравств|как дела/iu.test(item.prompt)) return ({ bill: 'Привет! Чем займёмся?', todd: 'Я здесь. Чем помочь с календарём?', patrick: 'Привет! Если есть расписание — пришли, разберу.', josy: 'Привет! Я рядом, если надо что-то запомнить.', ralph: 'Привет! Если нужно что-то проверить в сети — скажи.' })[item.agent] || ''
  if (item.agent === 'todd' && eventCommand(item.prompt)) { const details = eventDetails(item.prompt, item.today); if (!details.date) return 'На какой день ставим?'; if (details.ambiguous) return `Уточни: ${details.ambiguous}:00 утра или ${details.ambiguous + 12}:00?`; return details.start ? '' : 'Во сколько ставим?' }
  if (item.agent === 'bill') return 'Пока я не могу ответить в свободном чате. Календарь и расписание уже работают — попробуй прислать их или спросить про день.'
  return { todd: 'Уточни, что проверить в календаре — день, время или событие.', patrick: 'Пришли фото или напиши дни и время — я разберу.', josy: 'Пока я не могу ответить в свободном чате. Если нужно запомнить или проверить детали, напиши конкретнее.', ralph: 'Пока поиск недоступен. Попробуй чуть позже — не буду выдавать догадки за факты.' }[item.agent] || ''
}

function evidence(text, outputs) {
  const search = outputs.find((output) => output.name === 'web_search')?.result
  if (!search) return text
  if (!search.available || !search.results?.length) return search.message || 'Я ничего не нашёл. Попробуй уточнить запрос.'
  const sources = searchSummary(search)
  return text && search.results.some((entry) => text.includes(entry.url)) ? text : `${text || 'Вот что я нашёл:'}\n\n${sources}`
}

export class WorkflowRuntime {
  constructor({ store, workspace, env, generate, executeTool, fallbackTools, toolFallback, agentTasks, recall, today, clock }) {
    this.store = store; this.workspace = workspace; this.env = env; this.generate = generate; this.executeTool = executeTool; this.fallbackTools = fallbackTools; this.toolFallback = toolFallback; this.agentTasks = agentTasks; this.recall = recall; this.clock = clock || clockContext(new Date(), workspace.profile?.timezone || env.OFFICE_TIMEZONE); this.today = today || this.clock.today
  }

  async start(text, requested = []) {
    const previous = await this.store.job()
    if (previous?.status === 'waiting') return previous
    if (previous && previous.status === 'running') {
      const existing = previous.tasks.filter((entry) => !entry.parent && entry.status !== 'done')
      if (existing.length) {
        previous.followups.push(clean(text))
        const leaf = previous.tasks.filter((entry) => entry.status !== 'done' && !previous.tasks.some((child) => child.parent === entry.id && child.status !== 'done')).at(-1)
        const owner = !requested.length && leaf && leaf.agent !== 'bill' ? leaf.agent : 'bill'
        if (requested.length) for (const assignment of this.agentTasks(text, requested)) if (!previous.tasks.some((entry) => entry.agent === assignment.id && entry.status !== 'done' && entry.prompt === assignment.task)) task(previous, assignment.id, assignment.task)
        else task(previous, owner, `Уточнение пользователя: ${text}\nИсходная задача: ${previous.text}\nУже получено: ${previous.tasks.filter((entry) => entry.result).map((entry) => `${AGENT_PROFILES[entry.agent]?.name}: ${entry.result}`).join('; ')}`)
        previous.participants = [...new Set(previous.tasks.map((entry) => entry.agent))]; previous.updatedAt = Date.now(); await this.store.saveJob(previous, true); return previous
      }
    }
    const job = { id: id(), status: 'running', createdAt: Date.now(), updatedAt: Date.now(), text: clean(text), followups: [], tasks: [], events: [], pending: null, participants: [], leaseAt: null, leaseToken: null }
    if (requested.length > 1) {
      const assignments = this.agentTasks(text, requested)
      const manager = requested.includes('bill') ? task(job, 'bill', assignments.find((entry) => entry.id === 'bill')?.task || text) : null
      for (const assignment of assignments) if (assignment.id !== 'bill') task(job, assignment.id, assignment.task, manager ? { parent: manager.id, depth: 1, trail: ['bill'] } : {})
      if (manager) { manager.status = 'waiting'; manager.stage = 'waiting' }
    } else if (requested.length === 1) task(job, requested[0], text)
    else task(job, 'bill', text)
    job.participants = [...new Set(job.tasks.map((entry) => entry.agent))]
    await this.store.saveJob(job, true)
    return job
  }

  async context(item, job) {
    const history = await this.store.messages(12)
    const memory = await this.recall(this.store, item.prompt)
    const participants = [...new Set(job.tasks.map((entry) => entry.agent))]
    let calendar = ''
    if (['todd', 'josy'].includes(item.agent) && /календар|расписан|встреч|событи|конфликт|свободн|занят|добавь|запиши|поставь|завтра|сегодня|недел/iu.test(item.prompt)) { const events = await this.store.events(); const exceptions = await this.store.exceptions(); const from = dateShift(this.today, -1); const to = dateShift(this.today, 14); calendar = calendarTable(expandedEvents(events, from, to, exceptions), from, to, this.workspace.freeDays || []) }
    const personal = item.agent === 'ralph' ? [] : [this.workspace.profile?.name ? `Имя: ${this.workspace.profile.name}` : '', this.workspace.profile?.about ? `О пользователе: ${this.workspace.profile.about}` : '']
    return { ...this.clock, team: participants.map((agent) => AGENT_PROFILES[agent]?.name).filter(Boolean).join(', '), memory: [...personal, ...memory.map((entry) => entry.content)].filter(Boolean).join('; '), calendar, extra: item.agent === 'bill' ? 'Ты координатор. Не повторяй результаты, которые специалисты уже показали отдельно. Если кто-то нужен — вызови его. Если достаточно данных, не затягивай.' : 'Не отвечай за чужую компетенцию. Ты можешь попросить коллегу и дать короткий полезный комментарий, если это меняет решение. Ты отвечаешь пользователю лично от своего имени.' , history: agentHistory(history, item.agent) }
  }

  async runTask(job, item) {
    const context = await this.context(item, job)
    const history = context.history; delete context.history
    const state = { agent: item.agent, depth: item.depth, trail: item.trail, participants: [...job.participants], now: new Date(this.clock.now) }
    item.today = this.today
    const cancelled = () => job.status === 'cancelled'
    if (item.stage === 'followup') {
      if (item.agent === 'bill' && clockIntent(item.prompt)) {
        const result = await this.executeTool(this.store, this.workspace, 'current_time', {}, this.env, state)
        if (cancelled()) return
        if (result.text) { emitAnswer(job, item, 'bill', 'message', result.text, { usage: item.usage }); item.result = result.text; item.status = 'done'; return }
      }
      const response = await this.generate({ agent: item.agent, prompt: taskPrompt(item, job), history, context, env: this.env })
      if (cancelled()) return
      item.usage = sum([item.usage, response])
      const children = job.tasks.filter((entry) => entry.parent === item.id && entry.status === 'done')
      if (response.unavailable && item.agent === 'bill' && /добавь|запиши|поставь|назначь|создай/iu.test(item.prompt) && !children.some((entry) => entry.agent === 'todd')) {
        const child = task(job, 'todd', `${item.prompt}\nРезультаты коллег: ${children.map((entry) => `${AGENT_PROFILES[entry.agent]?.name}: ${entry.result}`).join('; ')}`, { parent: item.id, depth: item.depth + 1, trail: item.trail }); if (!job.participants.includes(child.agent)) job.participants.push(child.agent); item.stage = 'waiting'; item.status = 'waiting'; return
      }
      const fallback = children.length && item.agent === 'bill' ? (children.some((entry) => entry.result) && children.every((entry) => !entry.public) ? 'Готово — команда закончила. Если надо, продолжим.' : '') : fallbackText(item, item.outputs, this.toolFallback)
      const text = publicResult(evidence(appendToolTables(response.text || fallback, visibleOutputs(item, item.outputs)), item.outputs))
      if (text && item.public && (item.agent !== 'bill' || !item.outputs.some((output) => output.name === 'call_agent') || !/^(?:готово|всё готово|все готово|сделано)[.! ]*$/iu.test(text))) emitAnswer(job, item, item.agent, 'message', text, { usage: item.usage, durationMs: Date.now() - (item.startedAt || job.createdAt) })
      item.result = text; item.status = 'done'; return
    }
    const response = await this.generate({ agent: item.agent, prompt: taskPrompt(item, job), history, tools: true, context, env: this.env })
    item.usage = sum([item.usage, response])
    const calls = response.unavailable ? this.fallbackTools(item.agent, item.prompt, this.workspace, this.clock) : (response.calls || []).filter((call) => (AGENT_TOOLS[item.agent] || []).includes(call.name))
    const unique = calls.filter((call, index) => call?.name && calls.findIndex((entry) => entry?.name === call.name && JSON.stringify(entry.args || {}) === JSON.stringify(call.args || {})) === index).slice(0, 5)
    const delegated = []; const direct = []
    for (const call of unique) {
      if (call.name === 'call_agent' && AGENT_PROFILES[call.args?.agent] && call.args.agent !== item.agent && !item.trail.includes(call.args.agent) && item.depth < 3) delegated.push(call)
      else if (call.name !== 'call_agent') direct.push(call)
    }
    const outputs = await Promise.all(direct.map(async (call) => {
      try { return { name: call.name, result: await this.executeTool(this.store, this.workspace, call.name, call.args || {}, this.env, state) } }
      catch { return { name: call.name, result: { error: 'Пока не получилось это сделать. Попробуй ещё раз чуть позже.' } } }
    }))
    item.outputs.push(...cleanOutputs(outputs)); item.usage = sum([item.usage, ...outputs.map((output) => output.result)])
    if (cancelled()) return
    for (const call of delegated) {
      const child = task(job, call.args.agent, clean(call.args.task || item.prompt), { parent: item.id, depth: item.depth + 1, trail: item.trail, public: call.args.public === true || item.agent === 'bill' })
      if (!job.participants.includes(child.agent)) job.participants.push(child.agent)
    }
    if (delegated.length && item.public && item.agent !== 'bill' && response.text && response.text.length < 160 && /Билл|Тод|Патрик|Джози|Ральф/iu.test(response.text)) emitAnswer(job, item, item.agent, 'comment', response.text)
    for (const output of outputs) if (output.result?.conflict && output.result.pending) {
      const pending = output.result.pending
      if (!pending.alternative) { if (item.public) emitAnswer(job, item, item.agent, 'message', output.result.text); item.result = output.result.text; item.status = 'done'; continue }
      if (!job.pending) {
        job.pending = { id: id(), taskId: item.id, agent: item.agent, type: 'event', ...pending }
        event(job, item.agent, 'decision', output.result.text, { taskId: item.id, form: { kind: 'proposal', button: `Да, в ${pending.alternative}`, edit: 'Другое время' } })
      }
    }
    if (delegated.length) { item.stage = 'waiting'; item.status = 'waiting'; return }
    if (item.status === 'done') return
    if (job.pending) { item.stage = 'waiting'; item.status = 'waiting'; return }
    if (response.unavailable) {
      const josy = josyCalendar(item, outputs, this.today)
      const text = publicResult(evidence(appendToolTables(josy || fallbackText(item, outputs, this.toolFallback) || response.text || (item.agent === 'ralph' && /поиск|найди|поищи|интернет/iu.test(item.prompt) ? 'Пока поиск недоступен. Попробуй чуть позже — не буду выдавать догадки за факты.' : /привет|здравств/iu.test(item.prompt) ? 'Привет! Я рядом, если нужна помощь.' : ''), visibleOutputs(item, outputs)), outputs))
      if (text && item.public) emitAnswer(job, item, item.agent, 'message', text, { usage: item.usage, durationMs: Date.now() - (item.startedAt || job.createdAt) })
      item.result = text; item.status = 'done'; return
    }
    if (outputs.length) { item.stage = 'followup'; item.status = 'queued'; return }
    const text = publicResult(response.text)
    if (text && item.public) emitAnswer(job, item, item.agent, 'message', text, { usage: item.usage, durationMs: Date.now() - (item.startedAt || job.createdAt) })
    item.result = text; item.status = 'done'
  }

  async cancel(id) {
    const job = await this.store.job(id)
    if (!job) return null
    if (job.status === 'done' || job.status === 'cancelled') return job
    const agent = job.tasks.find((entry) => entry.status !== 'done')?.agent || job.participants[0] || 'bill'
    job.status = 'cancelled'
    job.pending = null
    for (const item of job.tasks) if (item.status !== 'done') { item.status = 'cancelled'; item.result = item.result || '' }
    event(job, agent, 'message', 'Ответ остановлен.', { durationMs: 0 })
    job.updatedAt = Date.now(); job.leaseAt = null; job.leaseToken = null
    await this.store.saveJob(job)
    return job
  }

  async advance(id) {
    const job = await this.store.job(id)
    if (!job) return null
    if (job.status === 'done' || job.status === 'waiting' || job.status === 'cancelled') return job
    const token = globalThis.crypto?.randomUUID?.() || String(Date.now())
    const claimed = await this.store.claimJob(job.id, token, Date.now() + 65_000)
    if (!claimed) return job
    const current = await this.store.job(job.id)
    if (!current) return job
    try {
      const now = Date.now()
      for (const item of current.tasks.filter((entry) => entry.status === 'running')) {
        const started = item.startedAt || item.createdAt || now
        if (now - started > 120_000) { item.status = 'queued'; item.startedAt = now; if (item.public) event(current, item.agent, 'status', status(item.agent, item.prompt), { taskId: item.id }) }
      }
      for (const item of current.tasks.filter((entry) => entry.status === 'waiting')) {
        if (current.pending?.taskId === item.id) continue
        const children = current.tasks.filter((entry) => entry.parent === item.id)
        if (children.length && children.every((entry) => entry.status === 'done')) { item.stage = 'followup'; item.status = 'queued' }
      }
      const ready = current.tasks.filter((entry) => entry.status === 'queued').slice(0, 3)
      if (ready.length) {
        for (const item of ready) { item.status = 'running'; item.startedAt = Date.now() }
        await Promise.all(ready.map((item) => this.runTask(current, item).catch(() => { item.status = 'done'; item.result = ''; if (item.public) event(current, item.agent, 'message', 'Не получилось закончить эту часть. Попробуем ещё раз чуть позже.', { taskId: item.id }) })))
      }
      if (current.pending) current.status = 'waiting'
      else if (current.status !== 'cancelled' && current.tasks.every((entry) => entry.status === 'done')) current.status = 'done'
      current.updatedAt = Date.now(); current.leaseAt = null; current.leaseToken = null
      await this.store.saveJob(current)
      return current
    } catch (error) { current.leaseAt = null; current.leaseToken = null; current.updatedAt = Date.now(); await this.store.saveJob(current); throw error }
  }

  async decide(id, choice, text = '') {
    const job = await this.store.job(id)
    if (!job?.pending) return job
    if (choice === 'edit' || /^(?:нет|не надо|отмена|поправить)$/iu.test(text)) {
      const pending = job.pending; const item = job.tasks.find((entry) => entry.id === pending.taskId); if (item) { item.status = 'done'; item.result = 'Ожидаю другое время.' } job.pending = null; job.status = job.tasks.every((entry) => entry.status === 'done') ? 'done' : 'running'; const workspace = await this.store.workspace(); if (workspace.pending) { workspace.pending = null; await this.store.saveWorkspace(workspace) } event(job, 'todd', 'message', 'Окей, пока ничего не меняю. Напиши, какое время подходит.', { taskId: pending.taskId, durationMs: 0 }); await this.store.saveJob(job); return job
    }
    if (choice !== 'confirm' && !/^(?:да|ок|окей|подходит|подтверждаю)$/iu.test(text)) return job
    const started = Date.now(); const pending = job.pending; const duration = Number(pending.end?.slice(0, 2)) * 60 + Number(pending.end?.slice(3)) - Number(pending.start?.slice(0, 2)) * 60 - Number(pending.start?.slice(3))
    const start = pending.alternative || pending.start
    const end = start ? `${String(Math.floor((Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + duration) / 60)).padStart(2, '0')}:${String((Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + duration) % 60).padStart(2, '0')}` : pending.end
    const result = await this.executeTool(this.store, this.workspace, 'calendar_create', { ...pending, start, end }, this.env, { agent: 'todd', depth: 0, trail: ['todd'], participants: ['todd'] })
    if (result.conflict) { if (!result.pending?.alternative) { job.pending = null; job.status = 'done'; event(job, 'todd', 'message', result.text, { taskId: pending.taskId }); await this.store.saveJob(job); return job } job.pending = { ...job.pending, ...result.pending }; event(job, 'todd', 'decision', result.text, { taskId: pending.taskId, form: { kind: 'proposal', button: `Да, в ${result.pending.alternative}`, edit: 'Другое время' } }); await this.store.saveJob(job); return job }
    job.pending = null; job.status = 'running'; const item = job.tasks.find((entry) => entry.id === pending.taskId); if (item) { item.status = 'done'; item.result = result.text || ''; }
    event(job, 'todd', 'message', appendToolTables(`Вы подтвердили действие. ${result.text || 'Готово.'}`, result.table ? [{ result }] : []), { taskId: pending.taskId, durationMs: Date.now() - started })
    if (job.tasks.every((entry) => entry.status === 'done')) job.status = 'done'
    await this.store.saveJob(job); return job
  }

  snapshot(job) {
    if (!job) return null
    return { id: job.id, text: job.text, followups: job.followups || [], status: job.status, events: job.events, participants: job.participants, pending: job.pending ? { id: job.pending.id, agent: job.pending.agent, type: job.pending.type } : null, createdAt: job.createdAt, updatedAt: job.updatedAt }
  }
}
