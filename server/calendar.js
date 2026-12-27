import { DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'

const DAY_WORDS = { 'понедельник': 0, 'понедельника': 0, 'пн': 0, 'вторник': 1, 'вторника': 1, 'вт': 1, 'среду': 2, 'среда': 2, 'среды': 2, 'ср': 2, 'четверг': 3, 'четверга': 3, 'чт': 3, 'пятницу': 4, 'пятница': 4, 'пятницы': 4, 'пт': 4, 'субботу': 5, 'суббота': 5, 'субботы': 5, 'сб': 5, 'воскресенье': 6, 'воскресенья': 6, 'воскресенью': 6, 'вс': 6 }

export function localDate(date = new Date(), timezone = DEFAULT_TIMEZONE) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) } catch { return new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) }
}

export function dateShift(date, days) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function weekday(date) {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7
}

export function timeMinutes(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hour = Number(match[1]); const minute = Number(match[2])
  return hour < 24 && minute < 60 ? hour * 60 + minute : null
}

export function toTime(minutes) {
  const value = Math.max(0, Math.min(1439, minutes))
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

function parseClock(value, referenceHour = null) {
  const valueText = String(value).toLowerCase()
  const match = valueText.match(/(?:^|[^\d])(\d{1,2})(?:[:.]([0-5]\d))?\s*(утра|утром|дня|днём|днем|вечера|вечером|ночи|ночью|am|pm)?(?:\b|$)/u)
  if (!match) return null
  let hour = Number(match[1]); const minute = Number(match[2] || 0); const period = match[3]
  if (hour > 23 || (hour === 0 && !match[2] && !period)) return null
  if (period) {
    if (hour > 12 && (period === 'am' || period === 'pm')) return null
    if (['pm', 'вечера', 'вечером', 'дня', 'днём', 'днем'].includes(period) && hour < 12) hour += 12
    if (['am', 'утра', 'утром', 'ночи', 'ночью'].includes(period) && hour === 12) hour = 0
  } else if (hour >= 1 && hour <= 7) hour += 12
  else if (hour >= 8 && hour <= 11 && referenceHour !== null && referenceHour >= 12) hour += 12
  if (hour === 24) hour = 0
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function parseDate(text, today = localDate()) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const dotted = value.match(/\b(\d{1,2})[.\/](\d{1,2})(?:[.\/](20\d{2}))?\b/)
  if (dotted) {
    const day = Number(dotted[1]); const month = Number(dotted[2]); const year = dotted[3] ? Number(dotted[3]) : Number(today.slice(0, 4))
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const valid = new Date(`${candidate}T12:00:00Z`)
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && valid.toISOString().slice(0, 10) === candidate) return candidate
  }
  const monthNames = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
  const monthText = value.match(/(\d{1,2})\s+(январ\w*|феврал\w*|марта?|апрел\w*|мая|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)/u)
  if (monthText) { const month = monthNames.findIndex((item) => monthText[2].startsWith(item)) + 1; if (month) return `${today.slice(0, 4)}-${String(month).padStart(2, '0')}-${monthText[1].padStart(2, '0')}` }
  if (/сегодня/u.test(value)) return today
  if (/послезавтра/u.test(value)) return dateShift(today, 2)
  if (/завтра/u.test(value)) return dateShift(today, 1)
  const token = value.match(/(понедельник(?:а)?|вторник(?:а)?|сред[ау]|четверг(?:а)?|пятниц[ау]|суббот[ау]|воскресень[ея]|пн|вт|ср|чт|пт|сб|вс)/u)?.[1]
  if (!token) return null
  const day = DAY_WORDS[token]
  const distance = (day - weekday(today) + 7) % 7
  return dateShift(today, distance)
}

export function parseTime(text, referenceHour = null) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const ranges = [...value.matchAll(/(?:((?:на|в|к|с|около|после|во|до))\s+)?(\d{1,2})(?::([0-5]\d)|\.([0-5]\d))?(?:\s*(час(?:а|ов)?|ч|утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm))?/gu)]
  for (const range of ranges) {
    const hour = Number(range[2]); if (hour > 23) continue
    const minute = range[3] || range[4] || ''
    if (range[4] && !range[1] && !range[5]) continue
    const suffix = range[5] || value.slice(range.index + range[0].length).match(/^\s*(утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm)/u)?.[1] || ''
    const result = parseClock(`${hour}${minute ? `:${minute}` : ''} ${suffix}`, referenceHour)
    if (result) return result
  }
  return null
}

export function durationMinutes(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const hour = value.match(/(?:на\s+)?(\d+(?:[.,]\d+)?)\s*(?:час(?:а|ов)?|ч)(?![а-я])/u)
  if (hour) return Math.min(480, Math.max(15, Math.round(Number(hour[1].replace(',', '.')) * 60)))
  const minute = value.match(/(?:на\s+)?(\d+)\s*(?:минут(?:ы|у)?|мин)/u)
  if (minute) return Math.min(480, Math.max(15, Number(minute[1])))
  return 60
}

export function normalizeEvent(event) {
  if (!event || typeof event !== 'object') return null
  const title = String(event.title || (event.kind === 'break' ? 'Перерыв' : '')).trim().slice(0, 120)
  const start = String(event.start || event.start_time || '').trim()
  const end = String(event.end || event.end_time || '').trim()
  const date = event.date ? String(event.date).slice(0, 10) : null
  const rawDay = event.weekday ?? event.day
  const day = typeof rawDay === 'number' ? rawDay : typeof rawDay === 'string' && /^\d$/.test(rawDay) ? Number(rawDay) : DAY_NAMES.findIndex((value) => value.toLowerCase() === String(rawDay || '').toLowerCase())
  if (!title || timeMinutes(start) === null || !date && (day < 0 || day > 6)) return null
  const startMinutes = timeMinutes(start); const endMinutes = timeMinutes(end)
  return { title, date: date || null, weekday: date ? null : day, start, end: endMinutes !== null && endMinutes > startMinutes ? end : toTime(startMinutes + 60), kind: event.kind === 'break' ? 'break' : event.kind === 'lesson' || !date ? 'lesson' : 'event', source: event.source || 'manual', ...(event.id ? { id: event.id } : {}) }
}

export function expandedEvents(events = [], from, to = from, exceptions = []) {
  const items = []
  for (let date = from; date <= to; date = dateShift(date, 1)) {
    for (const event of events) {
      if (event.active === false) continue
      if (event.date && event.date !== date) continue
      if (!event.date && Number(event.weekday) !== weekday(date)) continue
      if (exceptions.some((item) => item.date === date && (item.event_id === event.id || item.title && item.title.toLowerCase() === event.title.toLowerCase()))) continue
      items.push({ ...event, date })
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
}

export function conflicts(events, date, start, end) {
  const from = timeMinutes(start); const to = timeMinutes(end)
  if (from === null || to === null) return []
  return events.filter((event) => event.date === date && event.kind !== 'break' && timeMinutes(event.start) < to && timeMinutes(event.end) > from).sort((a, b) => a.start.localeCompare(b.start))
}

export function suggestTime(events, date, start, duration = 60) {
  const base = timeMinutes(start)
  if (base === null) return null
  const occupied = events.filter((event) => event.date === date && event.kind !== 'break').sort((a, b) => a.start.localeCompare(b.start))
  let candidate = base
  for (const event of occupied) {
    const begin = timeMinutes(event.start); const end = timeMinutes(event.end)
    if (end <= candidate) continue
    if (begin >= candidate + duration) break
    candidate = Math.ceil((end + 30) / 30) * 30
  }
  return candidate + duration <= 23 * 60 + 59 ? toTime(candidate) : null
}

export function humanDate(date) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
}

export function weekRange(today = localDate()) {
  const monday = dateShift(today, -weekday(today))
  return { from: monday, to: dateShift(monday, 6) }
}

export function calendarTable(events, from, to) {
  const rows = []
  for (let date = from; date <= to; date = dateShift(date, 1)) {
    const day = expandedEvents(events, date, date)
    if (day.length) rows.push(`| ${DAY_NAMES[weekday(date)]}, ${humanDate(date)} | ${day.map((event) => `${event.start}–${event.end} ${event.title}`).join('; ')} |`)
  }
  return rows.length ? ['| День | Занятия и события |', '| --- | --- |', ...rows].join('\n') : ''
}

export function scheduleTable(events) {
  const rows = events.sort((a, b) => (a.weekday ?? 7) - (b.weekday ?? 7) || a.start.localeCompare(b.start))
  return rows.length ? ['| День | Время | Занятие |', '| --- | --- | --- |', ...rows.map((event) => `| ${DAY_NAMES[event.weekday] || event.date || '—'} | ${event.start}–${event.end} | ${event.title.replace(/\|/g, '/')} |`)].join('\n') : ''
}

export function parseScheduleText(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const events = []
  const segments = value.split(/[;\n]+|,\s*(?=(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|пн|вт|ср|чт|пт|сб|вс))/u)
  for (const segment of segments) {
    const days = [...segment.matchAll(/(понедельник|вторник|среда|среду|четверг|пятница|пятницу|суббота|субботу|воскресенье|пн|вт|ср|чт|пт|сб|вс)/gu)].map((match) => DAY_WORDS[match[1]])
    const range = segment.match(/(?:с\s*)?(\d{1,2}):(\d{2})\s*(?:[-–—]|до)\s*(\d{1,2}):(\d{2})/u)
    if (!days.length || !range) continue
    const start = `${range[1].padStart(2, '0')}:${range[2]}`; const end = `${range[3].padStart(2, '0')}:${range[4]}`
    const title = segment.slice((range.index || 0) + range[0].length).replace(/^[\s:—–,-]+/, '').trim() || 'Занятие'
    for (const day of new Set(days)) { const event = normalizeEvent({ title: title.charAt(0).toUpperCase() + title.slice(1), weekday: day, start, end, kind: /перерыв/u.test(title) ? 'break' : 'lesson', source: 'schedule' }); if (event) events.push(event) }
  }
  return events
}
