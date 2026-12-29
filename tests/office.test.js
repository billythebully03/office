import assert from 'node:assert/strict'
import test from 'node:test'
import { ambiguousTime, analyzeScheduleText, durationMinutes, expandedEvents, humanDate, parseDate, parseTime, parseTimeRange, relativeTime } from '../server/calendar.js'
import { clockContext, clockIntent, clockText } from '../server/clock.js'
import { agentClauses, calendarFollowup, calendarIntent, cleanSearchQuery, eventCommand, inferredAgents, searchIntent } from '../server/intent.js'
import { handleOffice } from '../server/office.js'
import { duplicateOf, similarText, WorkflowRuntime } from '../server/workflow.js'
import { searchSummary, searchWeb } from '../server/search.js'
import { MemoryStore, SupabaseStore } from '../server/store.js'
import { resolveMentionAgents } from '../src/mentions.js'
import { formatResponseTime } from '../src/responseTime.js'

const now = new Date('2026-12-26T13:30:00Z')
async function office() { const store = new MemoryStore({}); const workspace = await store.workspace(); workspace.onboarding.step = 'done'; await store.saveWorkspace(workspace); return store }
const send = (store, text, extra = {}) => handleOffice({ action: 'message', text, workflow: true, ...extra }, {}, store, now)

async function advance(store, job) {
  let current = job
  for (let step = 0; step < 5 && current.status === 'running'; step++) current = (await handleOffice({ action: 'advance', jobId: current.id }, {}, store, now)).job
  return current
}

test('server clock is authoritative, includes timezone and does not require web search', async () => {
  const clock = clockContext(now, 'Europe/Moscow')
  assert.deepEqual({ date: clock.today, time: clock.time, day: clock.dayName }, { date: '2026-12-26', time: '16:30', day: 'Суббота' })
  assert.match(clockText(clock), /16:30 \(МСК\).*26 декабря 2026 года/)
  assert.equal(clockIntent('Который час?'), true)
  assert.equal(clockIntent('Какая сегодня дата?'), true)
  assert.equal(clockIntent('Во сколько у меня встреча?'), false)
  assert.deepEqual(inferredAgents('какой сейчас час и найди выставку'), ['bill', 'ralph'])
  const result = await send(await office(), 'Который сейчас час?')
  assert.equal(result.agent, 'bill')
  assert.match(result.text, /16:30.*26 декабря 2026/)
  assert.equal(result.job, undefined)
})

test('Russian dates and times are not confused with each other', () => {
  assert.equal(parseDate('завтра в 18:00', '2026-12-26'), '2026-12-27')
  assert.equal(parseDate('послезавтра', '2026-12-26'), '2026-12-28')
  assert.equal(parseDate('в понедельник', '2026-12-26'), '2026-12-28')
  assert.equal(parseDate('8 января', '2026-12-26'), '2027-01-08')
  assert.equal(parseDate('28.12.2026', '2026-12-26'), '2026-12-28')
  assert.equal(humanDate('2026-12-28', '2026-12-26'), '28 декабря')
  assert.match(humanDate('2030-01-08', '2026-12-26'), /8 января 2030/)
  assert.equal(parseDate('2026-02-30', '2026-12-26'), null)
  assert.equal(parseDate('31 февраля', '2026-12-26'), null)
  assert.equal(parseDate('в 8.12', '2026-12-26'), null)
  assert.equal(parseTime('28 декабря в 18:30'), '18:30')
  assert.equal(parseTime('28.12.2026'), null)
  assert.equal(parseTime('8 декабря'), null)
  assert.equal(parseTime('в 8 утра'), '08:00')
  assert.equal(parseTime('в 8 вечера'), '20:00')
  assert.equal(parseTime('в 08:10'), '08:10')
  assert.equal(parseTime('в 8.12'), '08:12')
  assert.equal(parseTime('в 8'), null)
  assert.equal(ambiguousTime('в 8'), 8)
  assert.equal(ambiguousTime('в 9'), 9)
  assert.equal(ambiguousTime('в 10'), 10)
  assert.equal(ambiguousTime('в 11'), 11)
  assert.equal(ambiguousTime('в 08'), null)
  assert.equal(ambiguousTime('в 10:00'), null)
  assert.equal(parseTime('в 10'), null)
  assert.equal(parseTime('в 10:00'), '10:00')
  assert.equal(ambiguousTime('в 8 вечера'), null)
  assert.equal(parseTime('на 2 часа'), null)
  assert.equal(parseTime('через 15 минут'), null)
  assert.deepEqual(parseTimeRange('с 18:00 до 19:30'), { start: '18:00', end: '19:30' })
  assert.equal(durationMinutes('на 2 часа'), 120)
  assert.equal(durationMinutes('в 8 часов'), 60)
  assert.deepEqual(relativeTime('через 2 часа', clockContext(new Date('2026-12-26T20:30:00Z'), 'Europe/Moscow')), { date: '2026-12-27', start: '01:30' })
})

test('event requests ask only for missing details and continue in context', async () => {
  const store = await office()
  assert.equal((await send(store, 'Поставь встречу')).text, 'На какой день ставим?')
  assert.equal((await send(store, 'завтра')).text, 'Во сколько ставим?')
  const result = await send(store, '18:00')
  assert.equal(result.agent, 'todd')
  assert.equal(typeof result.messageId, 'string')
  assert.match(result.text, /27 декабря в 18:00/)
  assert.equal(result.text.includes('|'), false)
  assert.equal((await store.events()).length, 1)
  assert.equal((await store.workspace()).calendarDraft, null)
  const restored = await handleOffice({ action: 'start' }, {}, store, now)
  assert.ok(restored.history.some((entry) => entry.role === 'user' && entry.text === '18:00'))
  assert.ok(restored.history.some((entry) => entry.id === result.messageId && entry.role === 'agent' && Number.isFinite(entry.durationMs)))
})

test('ambiguous hours are clarified rather than guessed', async () => {
  const store = await office()
  const question = await send(store, 'Поставь тренировку завтра в 8')
  assert.match(question.text, /8:00 утра или 20:00/)
  assert.equal((await store.events()).length, 0)
  const result = await send(store, 'вечером')
  assert.match(result.text, /20:00 — тренировка/)
  assert.equal((await store.events())[0].start, '20:00')
  assert.equal(calendarFollowup('вечером', { date: '2026-12-27', ambiguous: 8 }, '2026-12-26').date, '2026-12-27')
})

test('a one-off event is not confused with recurring schedule and can be moved', async () => {
  const store = await office()
  const event = await send(store, 'Поставь встречу с Анной завтра в 18:00')
  assert.match(event.text, /встреча с анной/)
  const moved = await send(store, 'Перенеси встречу с Анной на послезавтра в 19:30')
  assert.match(moved.text, /28 декабря в 19:30/)
  const events = await store.events()
  assert.equal(events.filter((entry) => entry.active !== false).length, 1)
  assert.equal(events.find((entry) => entry.active !== false).start, '19:30')
  assert.equal(analyzeScheduleText('работаю пн-пт с 9 до 18').events.length, 5)
})

test('simple named events preserve their title without inventing a date', async () => {
  const store = await office(); const result = await send(store, 'Поставь поход к врачу завтра в 18:00')
  assert.match(result.text, /поход к врачу/)
  assert.equal((await store.events())[0].title, 'Поход к врачу')
})

test('explicit relative exception dates override stale context and recurring lessons stay intact', async () => {
  const store = await office(); const workspace = await store.workspace(); workspace.lastCalendarDate = '2026-12-28'; await store.saveWorkspace(workspace)
  await store.addEvents([{ title: 'Алгебра', weekday: 0, start: '08:10', end: '08:50', kind: 'lesson', source: 'schedule' }])
  const proposal = await send(store, 'не совсем! завтра день-исключение, у меня в 08:10 Линейка, потом контрольная по геометрии урок и потом классный час.')
  assert.equal(proposal.form.kind, 'proposal')
  assert.match(proposal.text, /27 декабря/)
  assert.match(proposal.text, /08:10/)
  assert.match(proposal.text, /После линейки/)
  assert.match(proposal.text, /После контрольной по геометрии/)
  assert.equal((await store.exceptions()).length, 0)
  const ack = await send(store, '', { choice: 'confirm' })
  assert.match(ack.text, /Вы подтвердили действие/)
  assert.equal(expandedEvents(await store.events(), '2026-12-28', '2026-12-28', await store.exceptions()).some((entry) => entry.title === 'Алгебра'), true)
  assert.equal(expandedEvents(await store.events(), '2027-01-04', '2027-01-04', await store.exceptions()).some((entry) => entry.title === 'Алгебра'), true)
})

test('natural mentions and search intent route to the correct specialists', () => {
  assert.deepEqual(resolveMentionAgents('Ральф, найди выставку и Тод, добавь встречу').map((agent) => agent.id), ['ralph', 'todd'])
  assert.equal(searchIntent('Ральф, найди в интернете информацию про музей'), true)
  assert.equal(searchIntent('найди свободное время в календаре'), false)
  assert.equal(searchIntent('поиск свободного времени в моём календаре'), false)
  assert.equal(searchIntent('найди расписание работы музея'), true)
  assert.equal(calendarIntent('найди свободное время в календаре'), true)
  assert.equal(calendarIntent('найди расписание работы музея'), false)
  assert.equal(eventCommand('напомни мне что я говорил'), false)
  assert.equal(cleanSearchQuery('Ральф, найди в интернете информацию про музей'), 'музей')
  assert.equal(cleanSearchQuery('найди мне, пожалуйста, музей'), 'музей')
  assert.equal(cleanSearchQuery('покажи расписание'), 'покажи расписание')
})

test('search keeps real sources, deduplicates, and retries a simpler query when empty', async () => {
  const requests = []
  const fetcher = async (_url, options) => { const body = JSON.parse(options.body); requests.push(body); return { ok: true, status: 200, json: async () => ({ answer: requests.length === 1 ? '' : 'Музей открыт с 10:00.', results: requests.length === 1 ? [] : [{ title: 'Музей', url: 'https://example.org/museum', content: 'Официальный сайт' }, { title: 'Дубликат', url: 'https://example.org/museum' }, { title: 'Неверная ссылка', url: 'javascript:bad' }] }) } }
  const result = await searchWeb('найди актуальные новости про музей', { TAVILY_API_KEY: 'test' }, fetcher)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].query, 'актуальные новости про музей')
  assert.equal(requests[1].query, 'музей')
  assert.equal(requests[0].include_answer, true)
  assert.equal(result.results.length, 1)
  assert.match(searchSummary(result), /Музей открыт с 10:00[\s\S]*Официальный сайт[\s\S]*https:\/\/example.org\/museum/)
  assert.equal((await searchWeb('музей', {}, fetcher)).available, false)
})

test('compound natural requests assign separate clauses to specialists', async () => {
  const text = 'Найди выставку; проверь конфликты на 28 декабря; добавь встречу 28 декабря в 18:00'
  assert.deepEqual(inferredAgents(text), ['ralph', 'josy', 'todd'])
  assert.deepEqual(agentClauses(text, 'ralph'), ['Найди выставку'])
  assert.deepEqual(agentClauses(text, 'todd'), ['добавь встречу 28 декабря в 18:00'])
  assert.equal(searchIntent('найди выставку и проверь календарь'), true)
  assert.deepEqual(inferredAgents('найди выставку и проверь календарь'), ['ralph', 'todd'])
  const store = await office(); const initial = await send(store, text)
  assert.deepEqual(initial.job.participants, ['ralph', 'josy', 'todd'])
  const job = await advance(store, initial.job)
  assert.ok(job.events.some((entry) => entry.agent === 'ralph' && entry.type === 'message'))
  assert.ok(job.events.some((entry) => entry.agent === 'josy' && entry.type === 'message'))
  assert.ok(job.events.some((entry) => entry.agent === 'todd' && entry.type === 'message'))
})

test('legacy Supabase schemas retain real response timings in workspace fallback', async () => {
  const store = new SupabaseStore('https://example.org', 'test', {}, 'guest'); const messages = []; const durations = new Map(); const requests = []
  store.request = async (table, options = {}) => {
    requests.push({ table, options })
    if (table === 'office_messages' && options.method === 'POST') { if ('duration_ms' in options.body) throw new Error('column missing', { cause: 'PGRST204 duration_ms' }); messages.push({ ...options.body }); return null }
    if (table === 'office_workspace' && options.method === 'POST') { durations.set(options.body.id, options.body.data); return null }
    if (table === 'office_workspace') return [...durations].map(([id, data]) => ({ id, data }))
    if (table === 'office_messages') return [...messages]
    return []
  }
  await store.addMessage({ id: 'answer', role: 'agent', text: 'Готово', agent: 'todd', durationMs: 1234 })
  assert.equal(requests.filter((entry) => entry.table === 'office_messages').length, 2)
  assert.equal((await store.messages())[0].duration_ms, 1234)
})

test('compound clock and search requests keep both specialist results', async () => {
  const store = await office(); const initial = await send(store, 'какой сейчас час и найди выставку')
  assert.deepEqual(initial.job.participants, ['bill', 'ralph'])
  const job = await advance(store, initial.job)
  assert.ok(job.events.some((entry) => entry.agent === 'bill' && /16:30/.test(entry.text)))
  assert.ok(job.events.some((entry) => entry.agent === 'ralph' && /не могу выйти в сеть/.test(entry.text)))
})

test('running workflow can be cancelled and stays cancelled', async () => {
  const store = await office()
  const started = (await send(store, 'какой сейчас час и @ralph найди выставку')).job
  const job = await store.job(started.id)
  assert.equal(job.status, 'running')
  const cancelled = await handleOffice({ action: 'cancel', jobId: job.id }, {}, store, now)
  assert.equal(cancelled.job.status, 'cancelled')
  assert.ok(cancelled.job.events.at(-1).text.includes('остановлен'))
  const afterCancel = await handleOffice({ action: 'advance', jobId: job.id }, {}, store, now)
  assert.equal(afterCancel.job.status, 'cancelled')
  assert.notEqual((await send(store, 'какой сейчас час и @ralph найди выставку')).job.id, job.id)
})

test('a stalled task is requeued and can finish instead of hanging forever', async () => {
  const store = await office()
  const started = (await send(store, 'какой сейчас час и @ralph найди выставку')).job
  let job = await store.job(started.id)
  const item = job.tasks.find((entry) => entry.agent === 'ralph')
  item.status = 'running'
  item.startedAt = Date.now() - 200_000
  await store.saveJob(job)
  job = await advance(store, job)
  assert.equal(job.status, 'done')
  assert.ok(job.events.some((entry) => entry.type === 'status' && entry.agent === 'ralph'))
  assert.ok(job.events.some((entry) => entry.type === 'message' && entry.agent === 'ralph'))
})

test('similar answers from different agents are detected and suppressed', () => {
  assert.equal(similarText('Я проверил календарь, конфликтов нет.', 'Я проверила календарь, конфликтов нет.'), true)
  assert.equal(similarText('Встреча записана на 28 декабря.', 'Встреча добавлена на 28 декабря.'), true)
  assert.equal(similarText('Найдена выставка в музее.', 'Пока поиск недоступен.'), false)
  const job = { events: [{ id: 'e1', agent: 'bill', type: 'message', text: 'Я проверил календарь, конфликтов нет.' }] }
  assert.equal(duplicateOf('Я проверила календарь, конфликтов нет.', job, 'josy', null), true)
  assert.equal(duplicateOf('Согласен, всё верно.', job, 'josy', null), false)
})

test('workflow events carry order so answers keep their start order', async () => {
  const store = await office()
  const started = (await send(store, '@bill собери команду; @todd добавь встречу завтра в 18:00')).job
  const job = await store.job(started.id)
  const statuses = job.events.filter((entry) => entry.type === 'status').map((entry) => entry.agent)
  assert.ok(statuses.includes('bill'))
  assert.ok(statuses.includes('todd'))
  const billStatus = job.events.find((entry) => entry.type === 'status' && entry.agent === 'bill')
  const toddStatus = job.events.find((entry) => entry.type === 'status' && entry.agent === 'todd')
  assert.ok(Number.isFinite(billStatus?.order) && Number.isFinite(toddStatus?.order))
  assert.ok(billStatus.order <= toddStatus.order)
})

test('workflow authors, conflict approval and timings are durable', async () => {
  const store = await office()
  await store.addEvents([{ title: 'Тренировка', date: '2026-12-28', start: '18:00', end: '19:00', kind: 'event', source: 'manual' }])
  let job = (await send(store, '@ralph найди информацию про выставку; @josy проверь конфликты на 28 декабря; @todd добавь встречу 28 декабря в 18:00')).job
  assert.deepEqual(job.participants, ['ralph', 'josy', 'todd'])
  job = await advance(store, job)
  assert.equal(job.status, 'waiting')
  assert.ok(job.events.filter((entry) => entry.type === 'message' || entry.type === 'decision').every((entry) => Number.isFinite(entry.durationMs)))
  assert.ok(job.events.some((entry) => entry.agent === 'josy' && /Я проверила/.test(entry.text)))
  assert.ok(job.events.some((entry) => entry.agent === 'ralph' && /не могу выйти в сеть/.test(entry.text)))
  const decision = await handleOffice({ action: 'decision', jobId: job.id, choice: 'confirm' }, {}, store, now)
  assert.equal(decision.job.status, 'done')
  assert.match(decision.job.events.at(-1).text, /Вы подтвердили действие.*19:30/)
  assert.equal((await store.events()).find((entry) => entry.title === 'Встреча').start, '19:30')
  assert.equal(formatResponseTime(0), '<1с')
  assert.equal(formatResponseTime(1500), '1с')
})
