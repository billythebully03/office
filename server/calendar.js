import { DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'
import { analyzeSchedule, DAY_WORDS } from './schedule.js'
import { clockContext } from './clock.js'

export function localDate(date = new Date(), timezone = DEFAULT_TIMEZONE) { return clockContext(date, timezone).today }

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
  const match = String(value).toLowerCase().match(/^(\d{1,2})(?::([0-5]\d))?\s*(утра|утром|дня|днём|днем|вечера|вечером|ночи|ночью|am|pm)?$/u)
  if (!match) return null
  let hour = Number(match[1]); const minute = Number(match[2] || 0); const period = match[3]
  if (hour > 23 || (hour === 0 && !match[2] && !period)) return null
  if (period) {
    if (hour > 12 && (period === 'am' || period === 'pm')) return null
    if (['pm', 'вечера', 'вечером', 'дня', 'днём', 'днем'].includes(period) && hour < 12) hour += 12
    if (['am', 'утра', 'утром', 'ночи', 'ночью'].includes(period) && hour === 12) hour = 0
  } else if (hour >= 1 && hour <= 7) hour += 12
  else if (hour >= 8 && hour <= 11 && referenceHour !== null && referenceHour >= 12) hour += 12
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function validDate(year, month, day) {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null
  const value = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

export function parseDate(text, today = localDate()) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const iso = value.match(/(?<![\d.])(20\d{2})-(\d{2})-(\d{2})(?![\d])/u)
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  for (const match of value.matchAll(/(?<![\d.])(\d{1,2})[.\/](\d{1,2})(?:[.\/](20\d{2}))?(?![\d])/gu)) {
    const day = Number(match[1]); const month = Number(match[2]); const prefix = value.slice(Math.max(0, match.index - 12), match.index)
    if (match[0].includes('.') && !match[3] && /(?<![\p{L}])(?:в|во|к|с|на|около)\s*$/u.test(prefix)) continue
    const year = match[3] ? Number(match[3]) : Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 && month <= 2 ? 1 : 0)
    const date = validDate(year, month, day); if (date) return date
  }
  const monthNames = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
  const monthText = value.match(/(?<![\d.])(\d{1,2})(?:-го|-е)?\s+(январ\w*|феврал\w*|марта?|апрел\w*|мая|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)(?:\s+(20\d{2}))?/u)
  if (monthText) { const month = monthNames.findIndex((item) => monthText[2].startsWith(item)) + 1; const year = Number(monthText[3] || Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 && month <= 2 ? 1 : 0)); return validDate(year, month, Number(monthText[1])) }
  if (/(?<![\p{L}])вчера(?![\p{L}])/u.test(value)) return dateShift(today, -1)
  if (/(?<![\p{L}])послезавтра(?![\p{L}])/u.test(value)) return dateShift(today, 2)
  if (/(?<![\p{L}])завтра(?![\p{L}])/u.test(value)) return dateShift(today, 1)
  if (/(?<![\p{L}])сегодня(?![\p{L}])/u.test(value)) return today
  if (/(?<![\p{L}])через\s+неделю(?![\p{L}])/u.test(value)) return dateShift(today, 7)
  const inDays = value.match(/(?<![\p{L}])через\s+(\d{1,2})\s+дн/iu)
  if (inDays) return dateShift(today, Number(inDays[1]))
  const token = value.match(/(?<![\p{L}])(понедельник(?:а|у)?|вторник(?:а|у)?|сред[ау]|среды|четверг(?:а|у)?|пятниц[ау]|пятницы|суббот[ау]|субботы|воскресень[ея]|воскресенью|пн|вт|ср|чт|пт|сб|вс)(?![\p{L}])/u)?.[1]
  if (!token) return /следующ.*недел/u.test(value) ? dateShift(today, 7) : null
  const day = DAY_WORDS[token]
  const distance = (day - weekday(today) + 7) % 7
  if (/следующ.*недел/u.test(value)) { const nextMonday = dateShift(today, 7 - weekday(today)); return dateShift(nextMonday, day) }
  if (/прошл.*недел/u.test(value)) { const lastMonday = dateShift(today, -weekday(today) - 7); return dateShift(lastMonday, day) }
  if (/(?:следующ|ближайш|будущ)(?:ий|ую|ем|ей|его)?\s+(?:в\s+)?$/u.test(value.slice(0, value.indexOf(token)))) return dateShift(today, distance || 7)
  return dateShift(today, distance)
}

const PERIOD = 'утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm'
const CLOCK = new RegExp(`(?<![\\p{L}\\p{N}.])(?:(в|во|на|к|с|около|после|до)\\s+)?(\\d{1,2})(?:(:|\\.)([0-5]\\d))?(?:\\s*(час(?:а|ов)?|ч|${PERIOD})(?![\\p{L}\\p{N}]))?(?![\\p{L}\\p{N}])`, 'giu')

function clockCandidates(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const candidates = []
  for (const match of value.matchAll(CLOCK)) {
    const [raw, prefix, digits, separator, minute, suffix] = match
    const index = match.index + (prefix ? raw.indexOf(digits) : 0)
    const before = value.slice(Math.max(0, index - 22), index)
    const after = value.slice(match.index + raw.length)
    const period = suffix && new RegExp(`^(?:${PERIOD})$`, 'u').test(suffix) ? suffix : after.match(new RegExp(`^\\s*(${PERIOD})(?![\\p{L}\\p{N}])`, 'u'))?.[1] || ''
    if (/через\s*$|(?<![\p{L}])на\s*$|(?<![\p{L}])за\s*$/u.test(before) && /час|минут/u.test(suffix || after.trim().split(/\s/u)[0])) continue
    if (/\d[./-]$/.test(before) || /^[./-]\d/.test(after)) continue
    if (!separator && /^\s*(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр)/u.test(after)) continue
    if (separator === '.' && !prefix && !period) continue
    if (!separator && !prefix && !suffix && !period && !/^\s*$/.test(value.slice(0, match.index)) && !/^\s*$/.test(after)) continue
    if (!separator && !prefix && !suffix && !period && !/^\s*(?:[.!?]|$)/.test(after)) continue
    const hour = Number(digits)
    if (hour > 23) continue
    candidates.push({ raw, prefix, digits, separator, minute, suffix, period, index, hour })
  }
  return candidates
}

export function parseTime(text, referenceHour = null) {
  for (const item of clockCandidates(text)) {
    if (item.separator === ':') {
      const result = parseClock(`${item.hour}:${item.minute} ${item.period}`.trim(), referenceHour)
      if (result) return result
    } else if (item.separator === '.' && item.minute) {
      const result = parseClock(`${item.hour}:${item.minute} ${item.period}`.trim(), referenceHour); if (result) return result
    } else {
      const hour = item.hour
      if (hour === 0 && item.digits === '00' && !item.period) return '00:00'
      if (hour >= 8 && hour <= 11 && !item.period && item.digits === String(hour) && (referenceHour === null || referenceHour < 12)) continue
      const result = parseClock(`${hour} ${item.period}`.trim(), referenceHour); if (result) return result
    }
  }
  return null
}

export function ambiguousTime(text) {
  const item = clockCandidates(text).find((entry) => entry.hour >= 8 && entry.hour <= 11 && !entry.separator && !entry.period && entry.digits === String(entry.hour))
  return item?.hour || null
}

export function parseTimeRange(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const range = value.match(/(?:\bс\s*)?(\d{1,2}(?::[0-5]\d)?(?:\s*(?:утра|дня|вечера|ночи))?)\s*(?:до|[-–—])\s*(\d{1,2}(?::[0-5]\d)?(?:\s*(?:утра|дня|вечера|ночи))?)/u)
  if (!range) return null
  const rawStart = range[1].trim(); const rawEnd = range[2].trim()
  const start = parseTime(rawStart) || (ambiguousTime(rawStart) ? parseClock(rawStart) : null)
  const end = parseTime(rawEnd, start ? Number(start.slice(0, 2)) : null) || (ambiguousTime(rawEnd) ? parseClock(rawEnd, start ? Number(start.slice(0, 2)) : null) : null)
  return start && end && timeMinutes(end) > timeMinutes(start) ? { start, end } : null
}

export function relativeTime(text, clock) {
  const match = String(text).toLowerCase().match(/(?<![\p{L}])через\s+(\d{1,3})\s*(минут(?:ы|у)?|мин|час(?:а|ов)?|ч)(?![\p{L}])/u)
  if (!match || !clock?.now) return null
  const amount = Number(match[1]); if (!amount) return null
  const date = new Date(new Date(clock.now).getTime() + amount * (/час|ч/u.test(match[2]) ? 60 : 1) * 60_000)
  const result = clockContext(date, clock.timezone)
  return { date: result.today, start: result.time }
}

export function durationMinutes(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const hour = value.match(/(?:длится|длительность|продолжительность|на)\s+(\d+(?:[.,]\d+)?)\s*(?:час(?:а|ов)?|ч)(?![а-я])/u)
  if (hour && (Number(hour[1].replace(',', '.')) <= 4 || /длит|продолжительн/u.test(hour[0]))) return Math.min(480, Math.max(15, Math.round(Number(hour[1].replace(',', '.')) * 60)))
  const minute = value.match(/(?:длится|длительность|продолжительность|на)\s+(\d+)\s*(?:минут(?:ы|у)?|мин)/u)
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

export function malformedScheduleEvent(event) {
  if (event?.source !== 'schedule' || typeof event.title !== 'string') return false
  const title = event.title.toLowerCase().replace(/ё/g, 'е')
  const days = title.match(/понедельник|вторник|сред|четверг|пятниц|суббот|воскресен/gu) || []
  const ranges = title.match(/\d{1,2}:\d{2}\s*[–—-]\s*\d{1,2}:\d{2}/gu) || []
  return ranges.length > 1 && /[•·;]|\)\s*[,;]?\s*\p{L}/u.test(title) || title.length > 85 && (days.length > 1 && /(?:закладываем|дорог|расписан|в\s*(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресен))/.test(title) || /закладываем|расписан/.test(title) && days.length > 0)
}

export function expandedEvents(events = [], from, to = from, exceptions = []) {
  const items = []
  for (let date = from; date <= to; date = dateShift(date, 1)) {
    for (const event of events) {
      if (event.active === false || malformedScheduleEvent(event)) continue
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
  return events.filter((event) => event.date === date && event.kind !== 'break' && !event.startInferred && !/·\s*после\s/i.test(event.title || '') && timeMinutes(event.start) < to && timeMinutes(event.end) > from).sort((a, b) => a.start.localeCompare(b.start))
}

export function suggestTime(events, date, start, duration = 60) {
  const base = timeMinutes(start)
  if (base === null) return null
  const occupied = events.filter((event) => event.date === date && event.kind !== 'break' && !event.startInferred && !/·\s*после\s/i.test(event.title || '')).sort((a, b) => a.start.localeCompare(b.start))
  let candidate = base
  for (const event of occupied) {
    const begin = timeMinutes(event.start); const end = timeMinutes(event.end)
    if (end <= candidate) continue
    if (begin >= candidate + duration) break
    candidate = Math.ceil((end + 30) / 30) * 30
  }
  return candidate + duration <= 23 * 60 + 59 ? toTime(candidate) : null
}

export function humanDate(date, today = localDate()) {
  const options = { day: 'numeric', month: 'long', timeZone: 'UTC', ...(String(date).slice(0, 4) !== String(today).slice(0, 4) ? { year: 'numeric' } : {}) }
  return new Intl.DateTimeFormat('ru-RU', options).format(new Date(`${date}T12:00:00Z`))
}

export function weekRange(today = localDate()) {
  const monday = dateShift(today, -weekday(today))
  return { from: monday, to: dateShift(monday, 6) }
}

const tableTitle = (value) => String(value || '—').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()

function eventDetails(event) {
  let title = String(event?.title || 'Занятие').trim(); const details = []
  if (event?.note) details.push(...String(event.note).split(/\s+·\s+/u).map((value) => value.trim()).filter(Boolean))
  if (title.includes(' · ')) { const parts = title.split(/\s+·\s+/u); title = parts.shift(); details.push(...parts) }
  const parenthetical = title.match(/\s*\(([^()]{1,90})\)\s*$/u)
  if (parenthetical && !/^(?:\d{1,2}:\d{2}|\d{1,2}\s*(?:час|мин))/u.test(parenthetical[1])) { title = title.slice(0, parenthetical.index).trim(); details.unshift(parenthetical[1]) }
  return { title: title || 'Занятие', note: [...new Set(details.filter(Boolean))].join(' · ') }
}

function markdownTable(headers, rows) {
  if (!rows.length) return ''
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.map(tableTitle).join(' | ')} |`)].join('\n')
}

export function calendarTable(events, from, to, freeDays = []) {
  const rows = []; const single = from === to; let notes = false
  for (let date = from; date <= to; date = dateShift(date, 1)) {
    const day = expandedEvents(events, date, date)
    for (const event of day) { const detail = eventDetails(event); const after = detail.note.match(/после\s+([^·]+)/iu)?.[1]?.trim(); const uncertainEnd = /окончание уточнить|время уточнить/iu.test(detail.note); if (after) detail.note = detail.note.replace(/после\s+[^·]+(?:·\s*)?/iu, '').trim(); if (event.source === 'override' && /^(?:окончание уточнить|время уточнить)$/iu.test(detail.note)) detail.note = ''; if (detail.note) notes = true; rows.push({ single, day: `${DAY_NAMES[weekday(date)]}, ${humanDate(date)}`, time: after ? `После ${after}` : uncertainEnd ? `${event.start}–?` : `${event.start}–${event.end}`, ...detail }) }
    if (!single && !day.length && freeDays.includes(weekday(date))) rows.push({ single, day: `${DAY_NAMES[weekday(date)]}, ${humanDate(date)}`, time: '—', title: 'Свободно', note: '' })
  }
  const headers = [...(single ? [] : ['День']), 'Время', 'Занятия и события', ...(notes ? ['Примечание'] : [])]
  return markdownTable(headers, rows.map((row) => [...(single ? [] : [row.day]), row.time, row.title, ...(notes ? [row.note] : [])]))
}

export function scheduleHeading(events, freeDays = []) {
  const days = [...new Set([...events.map((event) => event.weekday), ...freeDays].filter((day) => Number.isInteger(day) && DAY_NAMES[day]))]
  return days.length === 1 ? `## ${DAY_NAMES[days[0]]}` : ''
}

export function scheduleTable(events, freeDays = []) {
  const days = [...new Set([...events.map((event) => event.weekday), ...freeDays].filter((day) => Number.isInteger(day) && DAY_NAMES[day]))]
  const single = days.length === 1 && events.every((event) => event.weekday === days[0])
  const entries = events.map((event) => ({ day: event.weekday ?? 7, time: event.start, end: event.end, dayLabel: DAY_NAMES[event.weekday] || event.date || '—', ...eventDetails(event) }))
  for (const day of new Set(freeDays)) if (!events.some((event) => event.weekday === day)) entries.push({ day, time: '', end: '', dayLabel: DAY_NAMES[day], title: 'Свободно', note: '' })
  const notes = entries.some((entry) => entry.note)
  const headers = [...(single ? [] : ['День']), 'Время', 'Занятие', ...(notes ? ['Примечание'] : [])]
  const rows = entries.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time)).map((entry) => [...(single ? [] : [entry.dayLabel]), entry.time ? `${entry.time}–${entry.end || '—'}` : '—', entry.title, ...(notes ? [entry.note] : [])])
  return markdownTable(headers, rows)
}

export function analyzeScheduleText(text) {
  const result = analyzeSchedule(text)
  return { ...result, events: result.events.map((event) => normalizeEvent(event)).filter(Boolean) }
}

export function parseScheduleText(text) { return analyzeScheduleText(text).events }
