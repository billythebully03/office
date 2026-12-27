import { AGENT_PROFILES, DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'
import { analyzeScheduleText, calendarTable, conflicts, dateShift, durationMinutes, expandedEvents, humanDate, localDate, malformedScheduleEvent, normalizeEvent, parseDate, parseTime, scheduleTable, suggestTime, timeMinutes, toTime, weekRange, weekday } from './calendar.js'
import { generate, unavailableMessage } from './gemini.js'
import { getStore, persistent } from './store.js'
import { searchWeb } from './search.js'

const id = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const clean = (value, length = 500) => String(value || '').trim().slice(0, length)
const yes = (value) => /^(да|давай|подходит|подтверждаю|верно|всё верно|все верно|сохрани|сохранить|ок|окей|ага|точно|правильно|подтвердить|всё так|все так)[!.\s]*$/iu.test(value.trim())
const no = (value) => /^(нет|не надо|отмена|отменить|не подходит|передумал|передумала)[!.\s]*$/iu.test(value.trim())
const normalize = (value) => String(value).toLowerCase().replace(/ё/g, 'е')
const eventIntent = (value) => /поставь|запиши|добавь|назначь|создай|встреч|событие|напомни|забронируй|запланируй/u.test(normalize(value))
const calendarIntent = (value) => /календар|расписани|что (?:у меня )?(?:на|в)|покажи (?:мо[её]|неделю)|свободн|занят/u.test(normalize(value))
const cancelIntent = (value) => /отмен|не будет|убери|удали|перенес/u.test(normalize(value))
const memoryIntent = (value) => /запомни|не забывай|помни|я (?:работаю|учусь|живу|люблю|не люблю|предпочитаю)|мне (?:нравится|не нравится)/u.test(normalize(value))

function form(kind, extra = {}) { return { kind, ...extra } }
function greeting(workspace) {
  if (workspace.onboarding?.step === 'done') return { agent: 'bill', text: workspace.profile?.name ? `С возвращением, ${workspace.profile.name}! Чем займёмся?` : 'С возвращением! Чем займёмся?', form: null }
  if (workspace.onboarding?.step === 'about') return { agent: 'bill', text: `Привет, ${workspace.profile?.name || 'друг'}! Расскажи пару слов о себе: чем занимаешься и как обычно проходит твой день?`, form: form('about', { label: 'Пара слов о тебе', placeholder: 'Например, учусь и подрабатываю по вечерам', button: 'Продолжить', skip: 'Пока пропустить', step: 2 }) }
  if (workspace.onboarding?.step === 'schedule') return { agent: 'bill', text: 'Теперь про расписание. Ты работаешь или учишься? Пришли фото расписания кнопкой с плюсом или опиши дни и время — я разберу и покажу таблицу на проверку.', form: form('schedule', { label: 'Твоё расписание', placeholder: 'Например, пн и ср с 9:00 до 14:00 — занятия', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }) }
  if (workspace.onboarding?.step === 'review') return reviewMessage((workspace.draft || []).filter((event) => !malformedScheduleEvent(event)), '', workspace.draftFreeDays || [])
  return { agent: 'bill', text: 'Привет! Я Билл, я здесь за порядок. Давай начнём с простого — как тебя зовут?', form: form('name', { label: 'Как тебя зовут?', placeholder: 'Твоё имя', button: 'Продолжить', step: 1 }) }
}

function reviewMessage(draft, note, freeDays = []) {
  const table = scheduleTable(draft, freeDays)
  return { agent: 'patrick', text: `Вот как я разобрал расписание. ${note ? `${note} ` : ''}Проверь, всё ли верно${table ? ' — если да, сохраню' : ' — не всё удалось разобрать, можно поправить'}.\n\n${table}`, form: form('review', { button: 'Всё верно', edit: 'Поправить', step: 3 }) }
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
  return (query ? memories.map((entry) => ({ entry, score: memoryScore(entry, query) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).map((item) => item.entry) : memories).slice(0, 6)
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
  const collisions = conflicts(expanded, date, start, end)
  if (collisions.length) {
    const alternative = suggestTime(expanded, date, start, timeMinutes(end) - timeMinutes(start))
    const pending = { title: args.title || 'Встреча', date, start, end, alternative, conflicts: collisions.map((entry) => ({ title: entry.title, start: entry.start, end: entry.end })) }
    workspace.pending = pending; await store.saveWorkspace(workspace)
    return { conflict: true, pending, text: `Не, братан, ${humanDate(date)} в ${start} уже стоит ${collisions[0].title.toLowerCase()}. ${alternative ? `Как насчёт ${alternative}?` : 'В этот день уже плотновато — выберем другое время?'}` }
  }
  const [event] = await store.addEvents([{ title: args.title || 'Встреча', date, start, end, kind: 'event', source: 'assistant' }])
  workspace.pending = null; await store.saveWorkspace(workspace)
  return { event, text: `Готово, ${humanDate(date)} в ${start} — ${event.title.toLowerCase()}.` }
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

async function parseSchedule(text, images, env) {
  const local = analyzeScheduleText(text)
  const note = local.unresolved.length ? `Не нашёл время для: ${local.unresolved.map((day) => DAY_NAMES[day]).join(', ')}. Уточни, пожалуйста.` : ''
  if (!images.length && (local.events.length || local.freeDays.length)) return { ...local, note, usage: { tokens: 0, requests: 0 } }
  const response = await generate({ agent: 'patrick', prompt: `Распознай недельное расписание из сообщения или изображения. Верни только JSON с events, note и freeDays. weekday: 0 понедельник, 6 воскресенье. Время 24-часовое HH:MM. kind: lesson или break. Каждое занятие — отдельный объект events, даже если в день несколько занятий. Название должно содержать только предмет/событие и, если указано, преподавателя или формат (например, Математика (Ксения), Английский (Настя) · заочно). Дорогу и пояснения не помещай в название следующего занятия: если дорога указана, добавь её кратко в note самого занятия. Не распространяй время одного занятия на другие дни. «Тот же» относится к предыдущему совпадающему предмету; «свободно» означает день без занятий, укажи его в freeDays. Не выдумывай: если время или день нельзя прочитать, объясни в note. Если пользователь написал даты вместо повторов, укажи weekday, если день понятен. Текст пользователя: ${text || 'фото расписания'}`, parts: images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })), schema: true, env })
  if (response.unavailable) return local.events.length || local.freeDays.length ? { ...local, note: note || 'Фото пока не прочиталось, но расписание из текста удалось разобрать.', usage: response.usage } : { unavailable: true, status: response.status, events: [], freeDays: [], note: '' }
  const modelEvents = (response.data?.events || []).map((event) => normalizeEvent({ ...event, title: event.note ? `${event.title || 'Занятие'} · ${clean(event.note, 80)}` : event.title, date: null, source: 'schedule' })).filter(Boolean)
  const merged = [...local.events]
  for (const event of modelEvents) if (!merged.some((item) => item.weekday === event.weekday && item.start === event.start && item.end === event.end)) merged.push(event)
  const freeDays = [...new Set([...local.freeDays, ...(response.data?.freeDays || []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)])]
  return { events: merged, freeDays, unresolved: local.unresolved, note: clean(response.data?.note, 160) || note, usage: response.usage }
}

async function calendarTool(store, workspace, name, args) {
  if (name === 'calendar_create') return createEvent(store, workspace, args)
  if (name === 'calendar_cancel') return cancelEvent(store, args)
  const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE)
  const date = args.date || today; const range = args.week ? weekRange(date) : { from: date, to: date }
  const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, range.from, range.to, exceptions)
  return { date, from: range.from, to: range.to, events: expanded, table: calendarTable(expanded, range.from, range.to, workspace.freeDays || []) }
}

async function executeTool(store, workspace, name, args, env, depth = 0) {
  if (name === 'read_schedule') return parseSchedule(clean(args.text, 1500), [], env)
  if (name === 'memory_save') { const key = clean(args.key, 65) || memoryKey(args.content); const content = clean(args.content, 500); if (!content) return { error: 'Пустой факт не сохраняю.' }; await store.putMemory(key, content, args.category || 'fact'); return { saved: true, key, content } }
  if (name === 'memory_recall') return { memories: await recall(store, clean(args.query, 100)) }
  if (name === 'web_search') return searchWeb(clean(args.query, 350), env)
  if (name === 'calendar_check' || name === 'calendar_create' || name === 'calendar_cancel') return calendarTool(store, workspace, name, args)
  if (name === 'call_agent' && depth < 1 && AGENT_PROFILES[args.agent]) { const result = await generate({ agent: args.agent, prompt: `Билл передал задачу: ${clean(args.task, 600)}. Отвечай коротко и по делу. Если нужно, можешь вызвать доступный инструмент, но не вызывай самого себя.`, tools: true, context: { today: localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE), timezone: workspace.profile?.timezone || DEFAULT_TIMEZONE }, env }); if (result.calls?.length) { const values = []; for (const call of result.calls.slice(0, 2)) { if (call.name === 'call_agent') continue; values.push({ name: call.name, result: await executeTool(store, workspace, call.name, call.args, env, depth + 1) }) } return { agent: args.agent, text: result.text, results: values } } return { agent: args.agent, text: result.text || unavailableMessage(result) } }
  return { error: 'Этот инструмент сейчас недоступен.' }
}

async function generalReply(store, workspace, text, images, env) {
  const today = localDate(new Date(), workspace.profile?.timezone || DEFAULT_TIMEZONE)
  const requested = text.match(/@(bill|todd|patrick|josy|ralph)\b/i)?.[1]?.toLowerCase()
  const agent = requested || 'bill'
  const history = (await store.messages(6)).map((entry) => ({ role: entry.role === 'agent' ? 'model' : 'user', parts: [{ text: entry.text }] }))
  const relevant = await recall(store, text)
  const context = { today, timezone: workspace.profile?.timezone || DEFAULT_TIMEZONE, memory: [workspace.profile?.name ? `Имя: ${workspace.profile.name}` : '', workspace.profile?.about ? `О пользователе: ${workspace.profile.about}` : '', ...relevant.map((entry) => entry.content)].filter(Boolean).join('; '), extra: 'Билл — менеджер: при необходимости позови специалиста через call_agent, не притворяйся, что вызвал его. Если пользователь прямо обратился к агенту, тот отвечает сам, но может попросить другого.' }
  const response = await generate({ agent, prompt: text, history, tools: true, context, env })
  if (response.unavailable) return { agent, text: unavailableMessage(response), usage: response.usage }
  if (response.calls?.length) {
    const outputs = []
    for (const call of response.calls.slice(0, 2)) {
      if (call.name === 'call_agent' && call.args?.agent === agent) continue
      outputs.push({ name: call.name, agent: call.args?.agent, result: await executeTool(store, workspace, call.name, call.args || {}, env) })
    }
    const final = await generate({ agent, prompt: `Пользователь написал: ${text}\nРезультаты инструментов: ${JSON.stringify(outputs)}\nТеперь дай короткий ответ пользователю. Не повторяй техническую структуру и не выдумывай результаты.`, history, context, env })
    return { agent: outputs.find((output) => output.name === 'call_agent')?.agent || agent, text: final.text || response.text || outputs.map((output) => output.result?.text || output.result?.message).filter(Boolean).join('\n') || unavailableMessage(final), usage: { tokens: (response.usage?.tokens || 0) + (final.usage?.tokens || 0), requests: (response.usage?.requests || 0) + (final.usage?.requests || 0) } }
  }
  return { agent, text: response.text || unavailableMessage(response), usage: response.usage }
}

async function processOffice(body, env = process.env, store = getStore(env)) {
  const action = body?.action || 'message'
  if (action === 'status') return { configured: Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GROQ_API_KEY), persistent: persistent(env), search: Boolean(env.TAVILY_API_KEY) }
  const workspace = await store.workspace(); const today = localDate(new Date(), workspace.profile?.timezone || env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE)
  if (action === 'start') return { ...greeting(workspace), onboarding: workspace.onboarding?.step !== 'done', persistent: persistent(env), configured: Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GROQ_API_KEY) }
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
      return { agent: 'bill', text: `Готово${workspace.profile?.name ? `, ${workspace.profile.name}` : ''}! Расписание сохранил. Если что-то отменят или перенесут, просто скажи — уберу только на этот день. Теперь можно ставить встречи.`, form: null, onboarding: false, update: true }
    }
    if (step === 'review' && (body?.choice === 'edit' || /поправ|исправ|не так|нет/iu.test(text))) return { agent: 'patrick', text: 'Что поправить? Напиши дни и время, которые отличаются, или пришли другое фото — я обновлю таблицу.', form: form('schedule', { label: 'Поправить расписание', placeholder: 'Например, вторник с 10:00 до 13:00', button: 'Обновить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
    if (/пропуст|потом|нет расписан|не учусь|не работаю|дальше/iu.test(text) && !images.length) { workspace.onboarding.step = 'done'; await store.saveWorkspace(workspace); return { agent: 'bill', text: 'Окей, без расписания пока. Если появится — просто пришли фото или опиши. Чем займёмся?', form: null, onboarding: false, update: true } }
    if (text || images.length) {
      const parsed = await parseSchedule(text, images, env)
      if (parsed.events.length || parsed.freeDays?.length) { const merged = step === 'review' ? mergeDraft(workspace.draft || [], parsed.events, workspace.draftFreeDays || [], parsed.freeDays || []) : { events: parsed.events, freeDays: parsed.freeDays || [] }; workspace.draft = merged.events; workspace.draftFreeDays = merged.freeDays; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace); return { ...reviewMessage(merged.events, parsed.note, merged.freeDays), onboarding: true, update: true, usage: parsed.usage } }
      if (parsed.unavailable) return { agent: 'patrick', text: images.length ? 'Я не смог прочитать фото: модель сейчас недоступна. Можно описать расписание текстом или попробовать ещё раз после подключения Gemini.' : 'Пока не могу разобрать расписание автоматически — подключи Gemini или напиши дни и время явно, например: «Пн 09:00–14:00, среда 10:00–13:00».', form: form('schedule', { label: 'Расписание', placeholder: 'Пн 09:00–14:00, среда 10:00–13:00', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
      return { agent: 'patrick', text: `${parsed.note || 'Не удалось уверенно разобрать дни и время.'} Можно прислать более чёткое фото или написать, например: «Пн 09:00–14:00, среда 10:00–13:00».`, form: form('schedule', { label: 'Расписание', placeholder: 'Пн 09:00–14:00, среда 10:00–13:00', button: 'Продолжить', photo: 'Прикрепить фото', skip: 'Пока пропустить', step: 3 }), onboarding: true, update: true }
    }
    return { ...greeting(workspace), onboarding: true, update: true }
  }
  if (!text && !images.length && !body?.choice) return { agent: 'bill', text: 'Напиши, чем помочь, или пришли фото расписания.' }
  if (images.length) {
    const parsed = await parseSchedule(text, images, env)
    if (parsed.events.length || parsed.freeDays?.length) { workspace.draft = parsed.events; workspace.draftFreeDays = parsed.freeDays || []; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace); return { ...reviewMessage(parsed.events, parsed.note, parsed.freeDays), onboarding: true, update: false, usage: parsed.usage } }
    return { agent: 'patrick', text: parsed.unavailable ? 'Не удалось прочитать фото: проверь подключение Gemini. Можно описать расписание текстом.' : parsed.note || 'Не увидел ясных дней и времени. Пришли более чёткое фото или опиши расписание текстом.' }
  }
  const explicitSchedule = analyzeScheduleText(text)
  const eventCommand = /^(?:поставь|запиши|добавь|назначь|создай|напомни|забронируй|запланируй)(?:\s|$)/iu.test(text)
  const calendarQuery = /^(?:покажи|что|какое|какие|есть ли|сколько|выведи)(?:\s|$)/iu.test(text)
  if ((explicitSchedule.events.length || explicitSchedule.freeDays.length) && !cancelIntent(text) && !calendarQuery && (!eventCommand || /расписан/iu.test(text) && !/встреч|событи/iu.test(text))) {
    workspace.draft = explicitSchedule.events; workspace.draftFreeDays = explicitSchedule.freeDays; workspace.onboarding.step = 'review'; await store.saveWorkspace(workspace)
    return { ...reviewMessage(explicitSchedule.events, explicitSchedule.unresolved.length ? `Не нашёл время для: ${explicitSchedule.unresolved.map((day) => DAY_NAMES[day]).join(', ')}.` : '', explicitSchedule.freeDays), onboarding: true, update: false }
  }
  if (workspace.pending) {
    if (yes(text) || body?.choice === 'confirm' || parseTime(text, Number(workspace.pending.start.slice(0, 2)))) {
      const chosen = parseTime(text, Number(workspace.pending.start.slice(0, 2))) || workspace.pending.alternative
      if (chosen) { const duration = timeMinutes(workspace.pending.end) - timeMinutes(workspace.pending.start); const result = await createEvent(store, workspace, { ...workspace.pending, start: chosen, end: toTime(timeMinutes(chosen) + duration) }); return { agent: 'todd', text: result.text, form: result.conflict ? form('proposal', { button: `Да, в ${result.pending.alternative}`, edit: 'Другое время' }) : null } }
    }
    if (no(text) || body?.choice === 'edit') { workspace.pending = null; await store.saveWorkspace(workspace); return { agent: 'todd', text: 'Окей. Какое время тебе подходит?' } }
  }
  if (cancelIntent(text) && /урок|занят|встреч|событи|расписан|сегодня|завтра|понедельник|вторник|сред|четверг|пятниц|суббот|воскресен/iu.test(text)) {
    const date = parseDate(text, today); if (!date) return { agent: 'todd', text: 'На какой день отменяем?' }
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
    const date = parseDate(text, today); const start = parseTime(text)
    if (!date || !start) return { agent: 'todd', text: !date ? 'На какой день ставим?' : 'Во сколько ставим?' }
    const duration = durationMinutes(text); const result = await createEvent(store, workspace, { title: eventTitle(text), date, start, end: toTime(timeMinutes(start) + duration) })
    return { agent: 'todd', text: result.text || result.error, form: result.conflict && result.pending?.alternative ? form('proposal', { button: `Да, в ${result.pending.alternative}`, edit: 'Другое время' }) : null }
  }
  if (calendarIntent(text)) {
    const explicitDate = parseDate(text, today); const baseDate = explicitDate || today; const date = /следующ.*недел/iu.test(text) ? dateShift(baseDate, 7) : baseDate; const range = /недел/iu.test(text) || /расписан/iu.test(text) && !explicitDate ? weekRange(date) : { from: date, to: date }; const events = await store.events(); const exceptions = await store.exceptions(); const expanded = expandedEvents(events, range.from, range.to, exceptions); const table = calendarTable(expanded, range.from, range.to, workspace.freeDays || [])
    const legacy = events.some(malformedScheduleEvent) ? ' Старую запись, которую раньше разобрал неверно, не учитываю. Пришли расписание ещё раз — обновлю его.' : ''
    if (!table && range.from === range.to) return { agent: 'todd', text: `${DAY_NAMES[weekday(date)]}, ${humanDate(date)} — свободно.${legacy}` }
    return { agent: 'todd', text: table ? `Вот что у тебя ${range.from === range.to ? `на ${humanDate(date)} (${DAY_NAMES[weekday(date)].toLowerCase()})` : 'на неделю'}.\n\n${table}${legacy ? `\n\n${legacy.trim()}` : ''}` : `Пока здесь пусто. Можешь добавить встречу или прислать расписание.${legacy}` }
  }
  if (memoryIntent(text)) {
    const content = clean(text.replace(/^\s*(?:запомни|не забывай|помни)[:,\s]*/iu, ''), 500)
    await store.putMemory(memoryKey(content), content, 'fact')
    return { agent: 'josy', text: 'Запомнил. Когда это понадобится, вспомню.' }
  }
  if (/что (?:ты )?помнишь|что знаешь обо мне|вспомни|напомни (?:мне )?что/iu.test(text)) { const memory = await recall(store, text.replace(/что (?:ты )?помнишь|что знаешь обо мне|вспомни|напомни (?:мне )?что/giu, '')); return { agent: 'josy', text: memory.length ? memory.map((entry) => entry.content).join('\n') : 'Пока я знаю о тебе немного. Расскажи, что важно — запомню.' } }
  if (/найди|поищи|поиск|в интернете|сейчас|актуальн/iu.test(text) && /@?ralph|ральф|найди|поищи|в интернете|поиск/iu.test(text)) { const results = await searchWeb(text, env); if (!results.available) return { agent: 'ralph', text: results.message }; const reply = await generalReply(store, workspace, `${text}\nРезультаты поиска: ${JSON.stringify(results.results)}`, [], env); return { ...reply, agent: 'ralph' } }
  return generalReply(store, workspace, text, images, env)
}

export async function handleOffice(body, env = process.env, store = getStore(env)) {
  const result = await processOffice(body, env, store)
  if (body?.action === 'message' && body.text && !result.onboarding && !result.update) {
    await store.addMessage({ role: 'user', text: clean(body.text, 4000) })
    if (result.text) await store.addMessage({ role: 'agent', text: result.text, agent: result.agent })
  }
  return result
}
