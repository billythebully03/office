import { AGENT_PROFILES, AGENT_TOOLS, DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'
import { ambiguousTime, analyzeScheduleText, calendarTable, conflicts, dateShift, durationMinutes, expandedEvents, humanDate, localDate, malformedScheduleEvent, normalizeEvent, parseDate, parseTime, scheduleHeading, scheduleTable, suggestTime, timeMinutes, toTime, weekRange, weekday } from './calendar.js'
import { dayOverrideIntent, overrideSummary, parseDayOverride } from './dayPlan.js'
import { WorkflowRuntime } from './workflow.js'
import { generate, unavailableMessage } from './gemini.js'
import { getStore, persistent } from './store.js'
import { searchWeb } from './search.js'
import { appendToolTables, renderTableTool } from './tables.js'
import { agentAddresses, resolveMentionAgents } from '../src/mentions.js'

const id = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const clean = (value, length = 500) => String(value || '').trim().slice(0, length)
const yes = (value) => /^(да|давай|подходит|подтверждаю|верно|всё верно|все верно|сохрани|сохранить|ок|окей|ага|точно|правильно|подтвердить|всё так|все так)[!.\s]*$/iu.test(value.trim())
const no = (value) => /^(нет|не надо|отмена|отменить|не подходит|передумал|передумала)[!.\s]*$/iu.test(value.trim())
const normalize = (value) => String(value).toLowerCase().replace(/ё/g, 'е')
const eventIntent = (value) => /поставь|запиши|добавь|назначь|создай|встреч|событие|напомни(?!\s+(?:мне\s+)?что)|забронируй|запланируй/u.test(normalize(value))
const calendarIntent = (value) => /календар|расписани|что (?:у меня )?(?:на|в)|покажи (?:мо[её]|неделю)|свободн|занят/u.test(normalize(value))
const cancelIntent = (value) => /отмен|не будет|убери|удали|перенес/u.test(normalize(value))
const memoryIntent = (value) => /запомни|не забывай|(?:^|\s)помни(?:\s|,|:|$)|я (?:работаю|учусь|живу|люблю|не люблю|предпочитаю)|мне (?:нравится|не нравится)/u.test(normalize(value))

function form(kind, extra = {}) { return { kind, ...extra } }
function greeting(workspace) {
  if (workspace.onboarding?.step === 'done' && workspace.pending?.type === 'override') return overrideProposal(workspace.pending.plan)
  if (workspace.onboarding?.step === 'done' && workspace.pending?.alternative) return { agent: 'todd', text: `У нас ещё есть неподтверждённое время: ${humanDate(workspace.pending.date)} в ${workspace.pending.alternative}. Подходит?`, form: form('proposal', { button: `Да, в ${workspace.pending.alternative}`, edit: 'Другое время' }) }
  if (workspace.onboarding?.step === 'done') return { agent: 'bill', text: workspace.profile?.name ? `С возвращением, ${workspace.profile.name}! Чем займёмся?` : 'С возвращением! Чем займёмся?', form: null }
  if (workspace.onboarding?.step === 'about') return { agent: 'bill', text: `Привет, ${workspace.profile?.name || 'друг'}! Расскажи пару слов о себе: чем занимаешься и как обычно проходит твой день?`, form: form('about', { label: 'Пара слов о тебе', placeholder: 'Например, учусь и подрабатываю по вечерам', button: 'Продолжить', skip: 'Пока пропустить', step: 2 }) }
  if (workspace.onboarding?.step === 'schedule') return { agent: 'bill', text: 'Теперь про расписание. Ты работаешь или учишься? Пришли фото расписания кнопкой инструментов или опиши дни и время — я разберу и покажу таблицу на проверку.', form: form('schedule', { label: 'Твоё расписание', placeholder: 'Например, пн и ср с 9:00 до 14:00 — занятия', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }) }
  if (workspace.onboarding?.step === 'review') return reviewMessage((workspace.draft || []).filter((event) => !malformedScheduleEvent(event)), '', workspace.draftFreeDays || [])
  return { agent: 'bill', text: 'Привет! Я Билл, я здесь за порядок. Давай начнём с простого — как тебя зовут?', form: form('name', { label: 'Как тебя зовут?', placeholder: 'Твоё имя', button: 'Продолжить', step: 1 }) }
}

function scheduleWarnings(events) {
  const warnings = []
  const sorted = [...events].sort((a, b) => (a.weekday ?? 7) - (b.weekday ?? 7) || a.start.localeCompare(b.start))
  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1]; const current = sorted[index]
    if (previous.weekday === current.weekday && previous.end > current.start) warnings.push(`${DAY_NAMES[current.weekday]}: ${previous.start}–${previous.end} и ${current.start}–${current.end} пересекаются`)
  }
  return warnings
}

function reviewMessage(draft, note, freeDays = []) {
  const table = scheduleTable(draft, freeDays); const heading = scheduleHeading(draft, freeDays); const warnings = scheduleWarnings(draft)
  const detail = [note, warnings.length ? `Тод заметил пересечение: ${warnings.join('; ')}.` : ''].filter(Boolean).join(' ')
  const intro = `Вот как я разобрал расписание. ${detail ? `${detail} ` : ''}Проверь, всё ли верно${table ? ' — если да, сохраню' : ' — не всё удалось разобрать, можно поправить'}.`
  return { agent: 'patrick', agents: draft.length > 1 ? ['todd', 'patrick'] : ['patrick'], text: `${intro}${heading ? `\n\n${heading}` : ''}${table ? `\n\n${table}` : ''}`, form: form('review', { button: 'Всё верно', edit: 'Поправить', step: 3 }) }
}

function mergeDraft(previous, parsed, previousFree = [], parsedFree = []) {
  const changed = new Set([...parsed.map((event) => event.weekday), ...parsedFree]); const free = new Set(parsedFree)
  const subject = (event) => normalize(event.title).split(/\s*(?:\(|·)/u)[0].trim()
  const events = previous.filter((event) => {
    if (malformedScheduleEvent(event) || free.has(event.weekday)) return false
    const replacements = parsed.filter((item) => item.weekday === event.weekday)
    if (!replacements.length) return true
    const old = previous.filter((item) => item.weekday === event.weekday)
    return replacements.length < old.length && !replacements.some((item) => subject(item) === subject(event))
  })
  const freeDays = [...new Set([...previousFree.filter((day) => !changed.has(day)), ...parsedFree])]
  return { events: [...events, ...parsed], freeDays }
}

async function saveSchedule(store, workspace, draft, freeDays = []) {
  const valid = draft.map(normalizeEvent).filter((event) => event && !malformedScheduleEvent(event))
  const days = new Set([...valid.map((event) => event.weekday), ...freeDays])
  for (const event of await store.events()) {
    if (event.source === 'schedule' && event.active !== false && (malformedScheduleEvent(event) || days.has(event.weekday))) await store.updateEvent(event.id, { active: false })
  }
  if (valid.length) await store.addEvents(valid)
  workspace.freeDays = [...new Set([...(workspace.freeDays || []).filter((day) => !valid.some((event) => event.weekday === day)), ...freeDays])]
  workspace.draft = []; workspace.draftFreeDays = []; workspace.onboarding.step = 'done'
  await store.saveWorkspace(workspace)
  return valid
}

function memoryKey(value) { return clean(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 65) || 'note' }
function memoryScore(entry, text) {
  const words = normalize(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3)
  const content = normalize(`${entry.key} ${entry.content}`)
  return words.reduce((sum, word) => sum + (content.includes(word) ? 1 : 0), 0)
}
async function recall(store, query = '') {
  const memories = await store.memories()
  const words = normalize(query).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3)
  return (words.length ? memories.map((entry) => ({ entry, score: memoryScore(entry, query) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).map((item) => item.entry) : memories).slice(0, 6)
}

async function snapshot(store, workspace, date) {
  const events = await store.events(); const exceptions = await store.exceptions(); const range = weekRange(date)
  return { events, exceptions, expanded: expandedEvents(events, range.from, range.to, exceptions), range }
}

function eventTitle(text) {
  const value = clean(text, 160)
  const meeting = value.match(/встреч[ау]\s+с\s+([\p{L}\p{N}][\p{L}\p{N}\s-]{1,42}?)(?=\s+(?:на|в|во|к|с|завтра|сегодня|послезавтра|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?:\s|$)|$)/iu)?.[1]
  if (meeting) return `Встреча с ${meeting.trim().slice(0, 65)}`
  const explicit = value.match(/(?:событие|занятие|урок|звонок|тренировк[ау])\s+([\p{L}\p{N}][\p{L}\p{N}\s-]{1,42}?)(?=\s+(?:на|в|во|к|с|завтра|сегодня|послезавтра|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?:\s|$)|$)/iu)?.[1]
  if (explicit) return explicit.trim().slice(0, 80)
  if (/встреч/u.test(value.toLowerCase())) return 'Встреча'
  if (/звонок/u.test(value.toLowerCase())) return 'Звонок'
  if (/трениров/u.test(value.toLowerCase())) return 'Тренировка'
  return 'Событие'
}

async function createEvent(store, workspace, args) {
  const date = args.date; const start = args.start; const end = args.end || toTime(timeMinutes(start) + (args.duration || 60))
  if (!date || !/^20\d{2}-\d{2}-\d{2}$/.test(date) || timeMinutes(start) === null || timeMinutes(end) === null || timeMinutes(end) <= timeMinutes(start)) return { error: 'Укажи дату и время начала и конца.' }
  const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, date, date, exceptions)
  const duplicate = events.find((event) => event.active !== false && event.date === date && event.start === start && event.end === end && normalize(event.title) === normalize(args.title || 'Встреча'))
  if (duplicate) { workspace.pending = null; await store.saveWorkspace(workspace); const table = calendarTable(expandedEvents(events, date, date, exceptions), date, date); return { event: duplicate, text: `Уже записано: ${humanDate(date)} в ${start} — ${duplicate.title.toLowerCase()}.`, table } }
  const collisions = conflicts(expanded, date, start, end)
  if (collisions.length) {
    const alternative = suggestTime(expanded, date, start, timeMinutes(end) - timeMinutes(start))
    const pending = { title: args.title || 'Встреча', date, start, end, alternative, conflicts: collisions.map((entry) => ({ title: entry.title, start: entry.start, end: entry.end })) }
    workspace.pending = pending; await store.saveWorkspace(workspace)
    return { conflict: true, pending, text: `Тут пересечение: ${humanDate(date)} в ${start} уже стоит ${collisions[0].title.toLowerCase()}. ${alternative ? `Как насчёт ${alternative}?` : 'В этот день уже плотновато — выберем другое время?'}` }
  }
  const record = { id: id(), title: args.title || 'Встреча', date, start, end, kind: 'event', source: 'assistant' }
  const [saved] = await store.addEvents([record]); const event = saved || record
  workspace.pending = null; await store.saveWorkspace(workspace)
  const table = calendarTable(expandedEvents(await store.events(), date, date, await store.exceptions()), date, date)
  return { event, text: `Готово, ${humanDate(date)} в ${start} — ${event.title.toLowerCase()}.`, table }
}

function overrideProposal(plan) {
  const summary = overrideSummary(plan)
  return { agent: 'todd', text: `Понял, это день-исключение. На ${humanDate(plan.date)} обычные уроки не будут учитываться, а вот это добавлю отдельно:\n\n${summary}\n\n${plan.inferred ? 'Точное время после первого события не указано — не буду его придумывать. ' : ''}Подтверди, и я сохраню изменения только на этот день.`, form: form('proposal', { button: 'Подтвердить день', edit: 'Поправить' }) }
}

async function applyOverride(store, workspace, plan) {
  const events = await store.events(); const exceptions = await store.exceptions(); const existing = events.filter((event) => event.date === plan.date && event.source === 'override' && event.active !== false)
  const recurring = events.filter((event) => !event.date && Number(event.weekday) === weekday(plan.date) && event.active !== false && !malformedScheduleEvent(event))
  for (const event of recurring) if (!exceptions.some((item) => item.date === plan.date && (item.event_id === event.id || item.title && normalize(item.title) === normalize(event.title)))) await store.addException({ event_id: event.id, date: plan.date, title: event.title })
  const titleKey = (title) => normalize(title).split(' · ')[0].trim()
  for (const event of existing) if (!plan.events.some((item) => titleKey(item.title) === titleKey(event.title))) await store.updateEvent(event.id, { active: false })
  const toAdd = []
  for (const event of plan.events) {
    const previous = existing.find((item) => titleKey(item.title) === titleKey(event.title)); const title = event.note ? `${event.title} · ${event.note}` : event.title
    if (previous) { if (previous.start !== event.start || previous.end !== event.end || previous.title !== title) await store.updateEvent(previous.id, { start: event.start, end: event.end, title }) }
    else { const { note, inferred, startInferred, ...record } = event; toAdd.push({ ...record, id: id(), title }) }
  }
  if (toAdd.length) await store.addEvents(toAdd)
  workspace.dayOverrides = { ...(workspace.dayOverrides || {}), [plan.date]: { events: plan.events, confirmed: true } }; workspace.pending = null
  await store.saveWorkspace(workspace)
  const expanded = expandedEvents(await store.events(), plan.date, plan.date, await store.exceptions()); const table = calendarTable(expanded, plan.date, plan.date)
  return { agent: 'todd', text: `Вы подтвердили действие. На ${humanDate(plan.date)} сохранил этот порядок; обычное расписание в другие дни не менял.${table ? `\n\n${table}` : ''}${plan.inferred ? '\n\nЕсли узнаешь точное время после линейки, скажи — обновлю.' : ''}`, form: null }
}

async function cancelEvent(store, args) {
  const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, args.date, args.date, exceptions)
  const matching = expanded.filter((event) => { const title = normalize(args.title || ''); const stored = normalize(event.title); const similar = !title || stored.includes(title) || title.includes(stored) || title.slice(0, 5) === stored.slice(0, 5); return similar && (!args.kind || event.kind === args.kind) && (!args.start || event.start === args.start) })
  if (matching.length !== 1) return { ambiguous: matching.length > 1, count: matching.length, matches: matching }
  const event = matching[0]
  if (event.weekday !== null && event.weekday !== undefined || event.source === 'schedule') {
    await store.addException({ event_id: event.id, date: args.date, title: event.title })
  } else await store.updateEvent(event.id, { active: false })
  return { event, text: `Убрал ${event.title.toLowerCase()} на ${humanDate(args.date)}. ${event.source === 'schedule' ? 'В остальные дни расписание не менял.' : ''}` }
}

function modelScheduleEvents(values = []) {
  const events = []
  for (const raw of values) {
    if (!raw || typeof raw !== 'object') continue
    const rawTitle = String(raw.title || '').trim()
    const event = normalizeEvent({ ...raw, title: raw.note ? `${raw.title || 'Занятие'} · ${clean(raw.note, 80)}` : raw.title, date: null, source: 'schedule' })
    if (!event) continue
    if (malformedScheduleEvent({ source: 'schedule', title: rawTitle })) {
      const recovered = analyzeScheduleText(`${DAY_NAMES[event.weekday]} • ${rawTitle.replace(/^\s*\)\s*•?\s*/u, '')}`).events
      if (recovered.length) events.push(...recovered)
      continue
    }
    events.push(event)
  }
  return events
}

async function parseSchedule(text, images, env) {
  const local = analyzeScheduleText(text)
  const note = local.unresolved.length ? `Не нашёл время для: ${local.unresolved.map((day) => DAY_NAMES[day]).join(', ')}. Уточни, пожалуйста.` : ''
  if (!images.length && (local.events.length || local.freeDays.length)) return { ...local, note, table: scheduleTable(local.events, local.freeDays), agents: local.events.length > 1 ? ['todd', 'patrick'] : ['patrick'], usage: { tokens: 0, requests: 0 } }
  const response = await generate({ agent: 'patrick', prompt: `Распознай недельное расписание из сообщения или изображения. Верни только JSON с events, note и freeDays. weekday: 0 понедельник, 6 воскресенье. Время 24-часовое HH:MM. kind: lesson или break. Каждое занятие — отдельный объект events, даже если в день несколько занятий. Разделители •, ·, ; и переносы строк отделяют занятия, а не становятся частью названия. Название должно содержать только предмет/событие и, если указано, преподавателя или формат. Дорогу и пояснения добавь в note самого занятия, не в название следующего. Не распространяй время одного занятия на другие дни. «Тот же» относится к предыдущему совпадающему предмету; «свободно» означает день без занятий, укажи его в freeDays. Не выдумывай: если время или день нельзя прочитать, объясни в note. Текст пользователя: ${text || 'фото расписания'}`, parts: images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })), schema: true, env })
  if (response.unavailable) return local.events.length || local.freeDays.length ? { ...local, note: note || 'Фото пока не прочиталось, но расписание из текста удалось разобрать.', table: scheduleTable(local.events, local.freeDays), usage: response.usage } : { unavailable: true, status: response.status, events: [], freeDays: [], note: '', usage: response.usage }
  const modelEvents = modelScheduleEvents(response.data?.events || [])
  const merged = [...local.events]
  for (const event of modelEvents) if (!merged.some((item) => item.weekday === event.weekday && item.start === event.start && item.end === event.end)) merged.push(event)
  const freeDays = [...new Set([...local.freeDays, ...(response.data?.freeDays || []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)])]
  return { events: merged, freeDays, unresolved: local.unresolved, note: clean(response.data?.note, 160) || note, table: scheduleTable(merged, freeDays), agents: merged.length > 1 ? ['todd', 'patrick'] : ['patrick'], usage: response.usage }
}

async function calendarTool(store, workspace, name, args) {
  if (name === 'calendar_create') return createEvent(store, workspace, args)
  if (name === 'calendar_cancel') return cancelEvent(store, args)
  const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE)
  const date = args.date || today; const range = args.week ? weekRange(date) : { from: date, to: date }
  const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, range.from, range.to, exceptions)
  return { date, from: range.from, to: range.to, events: expanded, table: calendarTable(expanded, range.from, range.to, workspace.freeDays || []) }
}

const TOOL_AGENTS = { calendar_check: 'todd', calendar_create: 'todd', calendar_cancel: 'todd', read_schedule: 'patrick', memory_recall: 'josy', memory_save: 'josy', web_search: 'ralph' }
const addParticipant = (state, agent) => { if (agent && AGENT_PROFILES[agent] && !state.participants.includes(agent)) state.participants.push(agent) }
const sumUsage = (values = []) => values.reduce((total, item) => ({ tokens: total.tokens + Number(item?.usage?.tokens || 0), requests: total.requests + Number(item?.usage?.requests || 0) }), { tokens: 0, requests: 0 })

function toolFallback(outputs = [], agent = '') {
  const messages = []
  for (const output of outputs) {
    const result = output.result || {}
    if (result.text || result.message) { messages.push(result.text || result.message); continue }
    if (result.error) { messages.push(result.error); continue }
    if (output.name === 'memory_save' && result.saved) messages.push('Я запомнила.')
    if (output.name === 'memory_recall' && result.memories) messages.push(result.memories.length ? result.memories.map((entry) => entry.content).join('\n') : 'Пока я не нашла этого в памяти.')
    if (output.name === 'web_search' && result.available && result.results?.length) messages.push(`Вот что нашёл:\n\n${result.results.map((entry) => `${entry.title}\n${entry.url}`).join('\n\n')}`)
    if (output.name === 'web_search' && result.available && !result.results?.length) messages.push('Я ничего не нашёл. Попробуй уточнить запрос.')
    if (output.name === 'read_schedule' && result.table) messages.push('Вот как я разобрал расписание.')
    if (output.name === 'calendar_check') messages.push(result.table ? (agent === 'josy' || output.agent === 'josy' ? 'Вот что я нашла в календаре.' : 'Вот что нашёл в календаре.') : result.from === result.to ? 'На этот день пока пусто.' : 'На этой неделе пока пусто.')
    if (output.name === 'render_table' && result.table) messages.push('Вот таблица.')
    if (output.name === 'call_agent' && result.results?.length) messages.push(toolFallback(result.results))
  }
  return [...new Set(messages.filter(Boolean))].join('\n\n')
}

function agentTasks(text, requested) {
  const mentions = agentAddresses(text).filter((match) => requested.includes(match.agent))
  return requested.map((id) => {
    const index = mentions.findIndex((mention) => mention.agent === id)
    if (index < 0) return { id, task: text }
    const start = mentions[index].end; const end = mentions[index + 1]?.index ?? text.length
    const segment = text.slice(start, end).replace(/^[\s,:;—–-]+|[\s,:;—–-]+$/gu, '').trim()
    return { id, task: segment && !/^(?:и|а|также|помогите|вместе)$/iu.test(segment) ? `${segment}\nОбщий контекст: ${text}` : text }
  })
}

function friendlyGreeting(agent, task) {
  if (!/привет|здравств|как дела|добрый (?:день|вечер|утро)/iu.test(task || '')) return ''
  return ({ bill: 'Привет! Чем займёмся?', todd: 'Я здесь. Чем помочь с календарём?', patrick: 'Привет! Если есть расписание — пришли, разберу.', josy: 'Привет! Я рядом, если надо что-то запомнить.', ralph: 'Привет! Если нужно что-то проверить в сети — скажи.' })[agent] || ''
}

function fallbackAgentTools(agent, task, workspace) {
  const text = String(task || '').split('\nОбщий контекст:')[0].replace(/^\s*(?:@(?:bill|todd|patrick|josy|ralph)|Билл|Тод|Патрик|Джози|Ральф)\s*[,!:—–-]?\s*/iu, '').trim() || String(task || '')
  if (agent === 'bill' && /найди|поищи|поиск|интернет/iu.test(text) && /календар|расписан|встреч|событи|добавь|запиши|поставь|конфликт/iu.test(text)) return [{ name: 'call_agent', args: { agent: 'ralph', task: text } }, ...(/конфликт|проверь|свободн/iu.test(text) ? [{ name: 'call_agent', args: { agent: 'josy', task: `Проверь календарь и возможные конфликты: ${text}` } }] : [])]
  if (agent === 'todd' && /календар|расписан|свободн|занят|встреч|событи|урок|конфликт|пересеч|что .*на|покажи|добавь|запиши|поставь|назначь|создай/iu.test(text)) {
    const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE); const date = parseDate(text, today); const start = parseTime(text)
    if (/добавь|запиши|поставь|назначь|создай/iu.test(text) && date && start) return [{ name: 'calendar_create', args: { title: eventTitle(text), date, start, end: toTime(timeMinutes(start) + durationMinutes(text)) } }]
    if (/добавь|запиши|поставь|назначь|создай/iu.test(text) && (!date || !start)) return []
    return [{ name: 'calendar_check', args: { ...(date ? { date } : {}), week: /недел/iu.test(text) || /календар|расписан/iu.test(text) && !date } }]
  }
  if (agent === 'patrick' && /расписан|занят|урок|фото/iu.test(text)) {
    const parsed = analyzeScheduleText(text)
    if (parsed.events.length || parsed.freeDays.length) return [{ name: 'read_schedule', args: { text } }]
  }
  if (agent === 'josy') {
    if (/конфликт|пересеч|свободн|календар|расписан|занят/iu.test(text)) { const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE); const date = parseDate(text, today); return [{ name: 'calendar_check', args: { ...(date ? { date } : {}), week: /недел/iu.test(text) } }] }
    if (/вспомни|что помнишь|что знаешь|память/iu.test(text)) return [{ name: 'memory_recall', args: { query: text.replace(/вспомни|что помнишь|что знаешь|память/giu, '').trim() } }]
    if (/запомни|не забывай|(?:^|\s)помни(?:\s|,|:|$)/iu.test(text)) { const content = text.replace(/^\s*(?:запомни|не забывай|помни)[:,\s]*/iu, '').replace(/^что\s+/iu, '').trim(); if (content) return [{ name: 'memory_save', args: { key: memoryKey(content), content } }] }
  }
  if (agent === 'ralph' && /найди|поищи|поиск|интернет|актуальн/iu.test(text)) return [{ name: 'web_search', args: { query: text.replace(/@(?:bill|todd|patrick|josy|ralph)\b/giu, '').replace(/^\s*(?:найди|поищи|поиск)\s*(?:в интернете)?\s*[:,—-]?\s*/iu, '').trim() } }]
  return []
}

async function executeCalls(store, workspace, calls, env, state) {
  const unique = calls.filter((call, index) => call?.name && calls.findIndex((item) => item?.name === call.name && JSON.stringify(item.args || {}) === JSON.stringify(call.args || {})) === index).slice(0, 5)
  return Promise.all(unique.map(async (call) => {
    try { return { name: call.name, agent: call.args?.agent || state.agent, result: await executeTool(store, workspace, call.name, call.args || {}, env, state) } }
    catch { return { name: call.name, agent: call.args?.agent || state.agent, result: { error: 'Пока не получилось это сделать. Попробуй ещё раз чуть позже.' } } }
  }))
}

async function executeTool(store, workspace, name, args = {}, env, state = { depth: 0, trail: [], participants: [] }) {
  if (state.agent && !(AGENT_TOOLS[state.agent] || []).includes(name)) return { error: 'Для этого нужен специалист с доступом к инструменту.' }
  addParticipant(state, TOOL_AGENTS[name])
  if (name === 'render_table') return renderTableTool(args)
  if (name === 'read_schedule') { const result = await parseSchedule(clean(args.text, 4000), [], env); for (const agent of result.agents || []) addParticipant(state, agent); return result }
  if (name === 'memory_save') { const key = clean(args.key, 65) || memoryKey(args.content); const content = clean(args.content, 500); if (!content) return { error: 'Пустой факт не сохраняю.' }; await store.putMemory(key, content, args.category || 'fact'); return { saved: true, key, content } }
  if (name === 'memory_recall') return { memories: await recall(store, clean(args.query, 100)) }
  if (name === 'web_search') return searchWeb(clean(args.query, 350), env)
  if (name === 'calendar_check' || name === 'calendar_create' || name === 'calendar_cancel') return calendarTool(store, workspace, name, args)
  if (name === 'call_agent' && AGENT_PROFILES[args.agent]) {
    if (state.depth >= 2 || state.trail.includes(args.agent)) return { error: 'Этот специалист уже участвует в задаче.' }
    addParticipant(state, args.agent)
    const context = { today: localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE), timezone: workspace.profile?.timezone || DEFAULT_TIMEZONE, team: state.participants.map((agent) => AGENT_PROFILES[agent].name).join(', ') }
    const result = await generate({ agent: args.agent, prompt: `Коллега попросил помочь: ${clean(args.task, 1000)}. Отвечай коротко и по делу. Если нужны другие специалисты или инструменты — действительно используй их, но не вызывай самого себя.`, tools: true, context, env })
    const fallbackCalls = result.unavailable ? fallbackAgentTools(args.agent, args.task, workspace) : []
    if (result.unavailable && !fallbackCalls.length) return { agent: args.agent, text: args.agent === 'patrick' && /расписан|фото/iu.test(args.task) ? 'Пришли фото или напиши дни и время — я разберу.' : friendlyGreeting(args.agent, args.task) || unavailableMessage(result), unavailable: true, usage: result.usage }
    const calls = result.unavailable ? fallbackCalls : result.calls || []
    const outputs = calls.length ? await executeCalls(store, workspace, calls, env, { ...state, agent: args.agent, depth: state.depth + 1, trail: [...state.trail, args.agent] }) : []
    let final = result
    if (outputs.length && !result.unavailable) final = await generate({ agent: args.agent, prompt: `Задача: ${clean(args.task, 1000)}\nРезультаты: ${JSON.stringify(outputs)}\nОбъедини выводы в короткий человеческий ответ. Не показывай техническую структуру и не переписывай таблицу, если она уже есть.`, context, env })
    return { agent: args.agent, text: final.text || toolFallback(outputs) || result.text, results: outputs, usage: sumUsage([result, final === result ? null : final, ...outputs.map((output) => output.result)]) }
  }
  return { error: 'Этот инструмент сейчас недоступен.' }
}

async function generalReply(store, workspace, text, images, env) {
  const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE)
  const requested = resolveMentionAgents(text).map((agent) => agent.id)
  const agent = requested[0] || 'bill'
  const history = (await store.messages(6)).map((entry) => ({ role: entry.role === 'agent' ? 'model' : 'user', parts: [{ text: entry.text }] }))
  const relevant = await recall(store, text)
  const context = { today, timezone: workspace.profile?.timezone || DEFAULT_TIMEZONE, memory: [workspace.profile?.name ? `Имя: ${workspace.profile.name}` : '', workspace.profile?.about ? `О пользователе: ${workspace.profile.about}` : '', ...relevant.map((entry) => entry.content)].filter(Boolean).join('; '), extra: 'Билл объединяет команду. Если пользователь прямо обратился к специалисту, тот отвечает сам; независимые задачи можно выполнять параллельно. Не показывай технические ID и не объявляй инструменты.' }
  if (requested.length > 1) {
    const state = { depth: 0, trail: ['bill'], participants: [...requested] }
    const tasks = agentTasks(text, requested).filter((entry) => entry.id !== 'bill')
    const outputs = await executeCalls(store, workspace, tasks.map((entry) => ({ name: 'call_agent', args: { agent: entry.id, task: entry.task } })), env, state)
    const fallback = toolFallback(outputs)
    const final = await generate({ agent: 'bill', prompt: `Пользователь написал: ${text}\nОтветы команды: ${JSON.stringify(outputs)}\nОбъедини выводы коротко и по-человечески. Не повторяй техническую структуру и не переписывай таблицы.`, history, context: { ...context, team: state.participants.map((id) => AGENT_PROFILES[id].name).join(', ') }, env })
    return { agent, agents: state.participants, text: appendToolTables(final.text || fallback || unavailableMessage(final), outputs), usage: sumUsage([final, ...outputs.map((output) => output.result)]) }
  }
  const response = await generate({ agent, prompt: text, history, tools: true, context, env })
  if (response.unavailable) {
    if (requested.length) {
      const state = { agent, depth: 0, trail: [agent], participants: [agent] }
      const outputs = await executeCalls(store, workspace, fallbackAgentTools(agent, text, workspace), env, state)
      if (outputs.length) return { agent, agents: state.participants, text: appendToolTables(toolFallback(outputs) || unavailableMessage(response), outputs), usage: sumUsage([response, ...outputs.map((output) => output.result)]) }
    }
    return { agent, agents: [agent], text: friendlyGreeting(agent, text) || unavailableMessage(response), usage: response.usage }
  }
  if (response.calls?.length) {
    const state = { agent, depth: 0, trail: [agent], participants: requested.length ? [agent] : [] }
    const outputs = await executeCalls(store, workspace, response.calls.filter((call) => call.name !== 'call_agent' || call.args?.agent !== agent), env, state)
    const final = await generate({ agent, prompt: `Пользователь написал: ${text}\nРезультаты: ${JSON.stringify(outputs)}\nТеперь дай короткий ответ пользователю. Не повторяй техническую структуру, не выдумывай результаты и не переписывай таблицы.`, history, context: { ...context, team: state.participants.map((id) => AGENT_PROFILES[id].name).join(', ') }, env })
    const fallback = toolFallback(outputs)
    const team = state.participants.length ? state.participants : [agent]
    return { agent: team[0], agents: team, text: appendToolTables(final.text || fallback || response.text || unavailableMessage(final), outputs), usage: sumUsage([response, final, ...outputs.map((output) => output.result)]) }
  }
  return { agent, agents: [agent], text: response.text || unavailableMessage(response), usage: response.usage }
}

function runtime(store, workspace, env, today) { return new WorkflowRuntime({ store, workspace, env, today, generate, executeTool, fallbackTools: fallbackAgentTools, toolFallback, agentTasks, recall }) }
async function startWorkflow(store, workspace, text, env) { const today = localDate(new Date(), workspace.profile?.timezone || env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE); const runner = runtime(store, workspace, env, today); const job = await runner.start(text, resolveMentionAgents(text).map((agent) => agent.id)); return { job: runner.snapshot(job), agent: job.participants[0] || 'bill', agents: job.participants } }
async function completeWorkflow(store, workspace, text, env) { const today = localDate(new Date(), workspace.profile?.timezone || env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE); const runner = runtime(store, workspace, env, today); let job = await runner.start(text, resolveMentionAgents(text).map((agent) => agent.id)); for (let step = 0; step < 2 && job.status === 'running'; step++) job = await runner.advance(job.id) || job; const messages = job.events.filter((event) => event.type === 'message' || event.type === 'decision').map((event) => ({ agent: event.agent, text: event.text, ...(event.form ? { form: event.form } : {}) })); const decision = job.events.findLast((event) => event.type === 'decision'); return { job: runner.snapshot(job), messages, agent: decision?.agent || job.participants[0] || 'bill', agents: job.participants, text: messages.map((entry) => entry.text).join('\n\n'), ...(decision?.form ? { form: decision.form } : {}), usage: sumUsage(job.tasks) } }

async function processOffice(body, env = process.env, store = getStore(env)) {
  const action = body?.action || 'message'
  if (action === 'status') return { configured: Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GROQ_API_KEY), persistent: persistent(env), search: Boolean(env.TAVILY_API_KEY) }
  const workspace = await store.workspace(); const today = localDate(new Date(), workspace.profile?.timezone || env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE)
  if (action === 'start') { const runner = runtime(store, workspace, env, today); const job = await store.job(); return { ...greeting(workspace), ...(job && ['running', 'waiting'].includes(job.status) ? { job: runner.snapshot(job) } : {}), onboarding: workspace.onboarding?.step !== 'done', persistent: persistent(env), configured: Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GROQ_API_KEY) } }
  if (action === 'advance' || action === 'decision') { const runner = runtime(store, workspace, env, today); const job = action === 'decision' ? await runner.decide(body.jobId, body.choice, clean(body.text, 4000)) : await runner.advance(body.jobId); return { job: runner.snapshot(job) } }
  const text = clean(body?.text, 4000); const images = (body?.images || []).filter((image) => image && ['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType) && typeof image.data === 'string' && image.data.length < 2_800_000).slice(0, 3)
  const step = workspace.onboarding?.step || 'name'
  if (step === 'name') {
    if (!text) return { ...greeting(workspace), onboarding: true }
    const name = text.replace(/^(меня зовут|я|зови меня|моё имя|мое имя)\s+/iu, '').trim().split(/[,.!]/)[0].slice(0, 50) || 'друг'
    workspace.profile.name = name; workspace.onboarding.step = 'about'; await store.saveWorkspace(workspace); await store.putMemory('name', `Имя пользователя: ${name}`, 'fact')
    return { ...greeting(workspace), onboarding: true, update: true }
  }
  if (step === 'about') {
    if (text && !/пропуст|потом|дальше/iu.test(text)) { workspace.profile.about = text; await store.putMemory('about', text, 'fact') }
    workspace.onboarding.step = 'schedule'; await store.saveWorkspace(workspace)
    return { ...greeting(workspace), onboarding: true, update: true }
  }
  if (step === 'schedule' || step === 'review') {
    if (step === 'review' && (yes(text) || body?.choice === 'confirm')) {
      const draft = (workspace.draft || []).map(normalizeEvent).filter((event) => event && !malformedScheduleEvent(event))
      const freeDays = workspace.draftFreeDays || []
      if (!draft.length && !freeDays.length) { workspace.draft = []; workspace.draftFreeDays = []; workspace.onboarding.step = 'schedule'; await store.saveWorkspace(workspace); return { agent: 'patrick', text: 'Старый разбор оказался неверным. Пришли расписание ещё раз — я разделю занятия по дням и времени.', form: form('schedule', { label: 'Твоё расписание', placeholder: 'Например, вторник с 15:00 до 17:00 — физика', button: 'Продолжить', photo: 'Прикрепить фото', step: 3 }), onboarding: true, update: true } }
      await saveSchedule(store, workspace, draft, freeDays)
      return { agent: 'bill', text: `Вы подтвердили расписание. Готово${workspace.profile?.name ? `, ${workspace.profile.name}` : ''}! Я его сохранил. Если что-то отменят или перенесут, просто скажи — уберу только на этот день. Теперь можно ставить встречи.`, form: null, onboarding: false, update: true }
    }
    if (step === 'review' && (body?.choice === 'edit' || /поправ|исправ|не так|нет/iu.test(text))) return { agent: 'patrick', text: 'Что поправить? Напиши дни и время, которые отличаются, или пришли другое фото — я обновлю таблицу.', form: form('schedule', { label: 'Поправить расписание', placeholder: 'Например, вторник с 10:00 до 13:00', button: 'Обновить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
    if (/пропуст|потом|нет расписан|не учусь|не работаю|дальше/iu.test(text) && !images.length) { workspace.onboarding.step = 'done'; await store.saveWorkspace(workspace); return { agent: 'bill', text: 'Окей, без расписания пока. Если появится — просто пришли фото или опиши. Чем займёмся?', form: null, onboarding: false, update: true } }
    if (text || images.length) {
      const parsed = await parseSchedule(text, images, env)
      if (parsed.events.length || parsed.freeDays?.length) { const merged = step === 'review' ? mergeDraft(workspace.draft || [], parsed.events, workspace.draftFreeDays || [], parsed.freeDays || []) : { events: parsed.events, freeDays: parsed.freeDays || [] }; workspace.draft = merged.events; workspace.draftFreeDays = merged.freeDays; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace); return { ...reviewMessage(merged.events, parsed.note, merged.freeDays), onboarding: true, update: true, usage: parsed.usage } }
      if (parsed.unavailable) return { agent: 'patrick', text: images.length ? 'Пока не удалось прочитать фото. Можно попробовать ещё раз или описать расписание текстом.' : 'Пока не удалось разобрать расписание. Напиши дни и время явно, например: «Пн 09:00–14:00, среда 10:00–13:00».', form: form('schedule', { label: 'Расписание', placeholder: 'Пн 09:00–14:00, среда 10:00–13:00', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
      return { agent: 'patrick', text: `${parsed.note || 'Не удалось уверенно разобрать дни и время.'} Можно прислать более чёткое фото или написать, например: «Пн 09:00–14:00, среда 10:00–13:00».`, form: form('schedule', { label: 'Расписание', placeholder: 'Пн 09:00–14:00, среда 10:00–13:00', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
    }
    return { ...greeting(workspace), onboarding: true, update: true }
  }
  if (!text && !images.length && !body?.choice) return { agent: 'bill', text: 'Напиши, чем помочь, или пришли фото расписания.' }
  if (images.length) {
    const parsed = await parseSchedule(text, images, env)
    if (parsed.events.length || parsed.freeDays?.length) { workspace.draft = parsed.events; workspace.draftFreeDays = parsed.freeDays || []; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace); return { ...reviewMessage(parsed.events, parsed.note, parsed.freeDays), onboarding: true, update: false, usage: parsed.usage } }
    return { agent: 'patrick', text: parsed.unavailable ? 'Пока не удалось прочитать фото. Можно попробовать ещё раз или описать расписание текстом.' : parsed.note || 'Не увидел ясных дней и времени. Пришли более чёткое фото или опиши расписание текстом.' }
  }
  if (workspace.pending?.type === 'override') {
    if (yes(text) || body?.choice === 'confirm') return applyOverride(store, workspace, workspace.pending.plan)
    if (no(text) || body?.choice === 'edit') { workspace.pending = null; await store.saveWorkspace(workspace); return { agent: 'todd', text: 'Окей, пока ничего не меняю. Напиши, что поправить в этом дне.', form: null } }
  }
  if (dayOverrideIntent(text)) {
    const plan = parseDayOverride(text, today)
    const explicit = /\b20\d{2}-\d{2}-\d{2}\b|\b\d{1,2}[./]\d{1,2}(?:[./]20\d{2})?\b|\d{1,2}\s+(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр)/iu.test(text)
    const contextual = workspace.pending?.plan?.date || workspace.pending?.date || workspace.lastCalendarDate
    if (plan && !explicit && /не совсем|не так|нет,|не верно/iu.test(text) && contextual && Math.abs((new Date(`${contextual}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 86400000) <= 7) { plan.date = contextual; for (const event of plan.events) event.date = contextual }
    if (plan?.events.length) { workspace.pending = { type: 'override', plan }; workspace.lastCalendarDate = plan.date; await store.saveWorkspace(workspace); return overrideProposal(plan) }
    return { agent: 'todd', text: 'Понял, день будет другим. Напиши дату и порядок событий; время укажи там, где оно известно, остальное не буду угадывать.' }
  }
  const explicitSchedule = analyzeScheduleText(text)
  const eventCommand = /^(?:поставь|запиши|добавь|назначь|создай|напомни|забронируй|запланируй)(?:\s|$)/iu.test(text)
  const calendarQuery = /^(?:покажи|что|какое|какие|есть ли|сколько|выведи)(?:\s|$)/iu.test(text)
  if ((explicitSchedule.events.length || explicitSchedule.freeDays.length) && !cancelIntent(text) && !calendarQuery && (!eventCommand || /расписан/iu.test(text) && !/встреч|событи/iu.test(text))) {
    workspace.draft = explicitSchedule.events; workspace.draftFreeDays = explicitSchedule.freeDays; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace)
    const review = reviewMessage(explicitSchedule.events, explicitSchedule.unresolved.length ? `Не нашёл время для: ${explicitSchedule.unresolved.map((day) => DAY_NAMES[day]).join(', ')}.` : '', explicitSchedule.freeDays)
    const requested = resolveMentionAgents(text).map((agent) => agent.id)
    return { ...review, ...(requested.length > 1 ? { agents: [...new Set([...requested, ...(review.agents || [])])] } : {}), onboarding: true, update: false }
  }
  if (resolveMentionAgents(text).length > 1 && body?.workflow) return startWorkflow(store, workspace, text, env)
  if (resolveMentionAgents(text).length > 1) return completeWorkflow(store, workspace, text, env)
  if (body?.workflow && /найди|поищи|поиск|в интернете/iu.test(text) && (eventIntent(text) || calendarIntent(text))) return startWorkflow(store, workspace, text, env)
  if (workspace.pending) {
    if (yes(text) || body?.choice === 'confirm' || parseTime(text, Number(workspace.pending.start.slice(0, 2)))) {
      const chosen = parseTime(text, Number(workspace.pending.start.slice(0, 2))) || workspace.pending.alternative
      if (chosen) { const duration = timeMinutes(workspace.pending.end) - timeMinutes(workspace.pending.start); const result = await createEvent(store, workspace, { ...workspace.pending, start: chosen, end: toTime(timeMinutes(chosen) + duration) }); return { agent: 'todd', text: appendToolTables(result.conflict ? result.text : `Вы подтвердили действие. ${result.text}`, result.table ? [{ result }] : []), form: result.conflict && result.pending?.alternative ? form('proposal', { button: `Да, в ${result.pending.alternative}`, edit: 'Другое время' }) : null } }
    }
    if (no(text) || body?.choice === 'edit') { workspace.pending = null; await store.saveWorkspace(workspace); return { agent: 'todd', text: 'Окей. Какое время тебе подходит?' } }
  }
  if (cancelIntent(text) && /урок|занят|встреч|событи|расписан|сегодня|завтра|понедельник|вторник|сред|четверг|пятниц|суббот|воскресен/iu.test(text)) {
    const date = parseDate(text, today); if (!date) return { agent: 'todd', text: 'На какой день отменяем?' }
    workspace.lastCalendarDate = date; await store.saveWorkspace(workspace)
    const titleSource = text.replace(/\s+(?:в|во|на|сегодня|завтра|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?:\s|$).*$/iu, '')
    const titleMatch = titleSource.match(/(?:отменили|отмени|отменить|убери|удали|не будет|перенесли)\s+(?:у меня\s+)?(?:урок|занятие|встречу|событие)?\s*(?:по\s+)?([\p{L}][\p{L}\s-]{1,35})$/iu)?.[1]
    const title = titleMatch && titleMatch.trim().length > 2 && !/^(урок|занятие|встречу|событие)$/iu.test(titleMatch.trim()) ? titleMatch.trim() : undefined
    const kind = /урок|занят/iu.test(text) ? 'lesson' : /встреч|событи/iu.test(text) ? 'event' : undefined
    const result = await cancelEvent(store, { date, title, kind, start: parseTime(text) || undefined })
    if (result.ambiguous) return { agent: 'todd', text: `В этот день несколько событий. Какое именно отменить: ${result.matches.map((event) => `${event.start} ${event.title}`).join(', ')}?` }
    if (!result.event) return { agent: 'todd', text: 'На этот день у меня такого события нет. Уточни название или время.' }
    return { agent: 'todd', text: result.text }
  }
  if (eventIntent(text)) {
    const date = parseDate(text, today); const start = parseTime(text); const ambiguous = ambiguousTime(text)
    if (!date || !start) return { agent: 'todd', text: !date ? 'На какой день ставим?' : 'Во сколько ставим?' }
    workspace.lastCalendarDate = date; await store.saveWorkspace(workspace)
    if (ambiguous) return { agent: 'todd', text: `Уточни: ${ambiguous}:00 утра или ${ambiguous + 12}:00? Не хочу записать не в то время.` }
    const duration = durationMinutes(text); const result = await createEvent(store, workspace, { title: eventTitle(text), date, start, end: toTime(timeMinutes(start) + duration) })
    return { agent: 'todd', text: appendToolTables(result.text || result.error, result.table ? [{ result }] : []), form: result.conflict && result.pending?.alternative ? form('proposal', { button: `Да, в ${result.pending.alternative}`, edit: 'Другое время' }) : null }
  }
  if (calendarIntent(text)) {
    const explicitDate = parseDate(text, today); const baseDate = explicitDate || today; const date = /следующ.*недел/iu.test(text) && !explicitDate ? dateShift(baseDate, 7) : baseDate; if (explicitDate) { workspace.lastCalendarDate = date; await store.saveWorkspace(workspace) } const namedDay = /понедельник|вторник|сред[ау]|четверг|пятниц|суббот|воскресен/iu.test(text); const range = /недел/iu.test(text) && !namedDay || /расписан/iu.test(text) && !explicitDate ? weekRange(date) : { from: date, to: date }; const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, range.from, range.to, exceptions); const table = calendarTable(expanded, range.from, range.to, workspace.freeDays || [])
    const legacy = events.some(malformedScheduleEvent) ? ' Старую запись, которую раньше разобрал неверно, не учитываю. Пришли расписание ещё раз — обновлю его.' : ''
    if (!table && range.from === range.to) return { agent: 'todd', text: `${DAY_NAMES[weekday(date)]}, ${humanDate(date)} — свободно.${legacy}` }
    return { agent: 'todd', text: table ? `Вот что у тебя ${range.from === range.to ? `на ${humanDate(date)} (${DAY_NAMES[weekday(date)].toLowerCase()})` : 'на неделю'}.\n\n${table}${legacy ? `\n\n${legacy.trim()}` : ''}` : `Пока здесь пусто. Можешь добавить встречу или прислать расписание.${legacy}` }
  }
  if (/что (?:ты )?помнишь|что знаешь обо мне|вспомни|напомни (?:мне )?что/iu.test(text)) { const memory = await recall(store, text.replace(/@(?:bill|todd|patrick|josy|ralph)\b|что (?:ты )?помнишь|что знаешь обо мне|вспомни|напомни (?:мне )?что/giu, '')); return { agent: 'josy', text: memory.length ? memory.map((entry) => entry.content).join('\n') : 'Пока я знаю о тебе немного. Расскажи, что важно — запомню.' } }
  if (memoryIntent(text)) {
    const content = clean(text.replace(/@(?:bill|todd|patrick|josy|ralph)\b/giu, '').replace(/^\s*(?:запомни|не забывай|помни)[:,\s]*/iu, '').replace(/^\s*что\s+/iu, ''), 500)
    await store.putMemory(memoryKey(content), content, 'fact')
    return { agent: 'josy', text: 'Я запомнила. Когда это понадобится, вспомню.' }
  }
  if (body?.workflow && /найди|поищи|поиск|в интернете/iu.test(text) && /@?ralph|ральф|найди|поищи|в интернете|поиск/iu.test(text)) return startWorkflow(store, workspace, resolveMentionAgents(text).some((agent) => agent.id === 'ralph') ? text : `${text} @ralph`, env)
  if (/найди|поищи|поиск|в интернете|сейчас|актуальн/iu.test(text) && /@?ralph|ральф|найди|поищи|в интернете|поиск/iu.test(text)) { const query = text.replace(/@(?:bill|todd|patrick|josy|ralph)\b/giu, '').replace(/^\s*(?:найди|поищи|поиск)\s*(?:в интернете)?\s*[:,—-]?\s*/iu, '').trim(); const results = await searchWeb(query || text, env); if (!results.available) return { agent: 'ralph', text: results.message }; if (!results.results?.length) return { agent: 'ralph', text: 'Ничего не нашёл. Попробуй уточнить запрос.' }; const sources = results.results.map((entry) => `${entry.title}\n${entry.url}`).join('\n\n'); if (!env.GEMINI_API_KEY && !env.GOOGLE_API_KEY && !env.GROQ_API_KEY) return { agent: 'ralph', text: `Вот что нашёл:\n\n${sources}` }; const reply = await generalReply(store, workspace, `${text}\nРезультаты поиска: ${JSON.stringify(results.results)}`, [], env); return { ...reply, agent: 'ralph', text: reply.text && !reply.text.includes(results.results[0]?.url) ? `${reply.text}\n\n${sources}` : reply.text || sources } }
  if (body?.workflow) return startWorkflow(store, workspace, text, env)
  return generalReply(store, workspace, text, images, env)
}

export async function handleOffice(body, env = process.env, store = getStore(env)) {
  const result = await processOffice(body, env, store)
  if ((body?.action || 'message') === 'message' && body.text && !result.onboarding && !result.update) {
    await store.addMessage({ role: 'user', text: clean(body.text, 4000) })
    if (result.text && !result.job) await store.addMessage({ role: 'agent', text: result.text, agent: result.agent })
  }
  if (result.job?.events?.length) for (const event of result.job.events) if (event.type === 'message' && event.text && event.seq > Number(body?.since || 0)) await store.addMessage({ id: event.id, role: 'agent', text: event.text, agent: event.agent })
  if (!result.job && result.text && !result.messages) result.messages = [{ agent: result.agent || 'bill', text: result.text, ...(result.form ? { form: result.form } : {}) }]
  return result
}
