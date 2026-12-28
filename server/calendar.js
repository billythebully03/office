import { DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'
import { analyzeSchedule, DAY_WORDS } from './schedule.js'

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
    const day = Number(dotted[1]); const month = Number(dotted[2]); const year = dotted[3] ? Number(dotted[3]) : Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 && month <= 2 ? 1 : 0)
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const valid = new Date(`${candidate}T12:00:00Z`)
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && valid.toISOString().slice(0, 10) === candidate) return candidate
  }
  const monthNames = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
  const monthText = value.match(/(\d{1,2})\s+(январ\w*|феврал\w*|марта?|апрел\w*|мая|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)/u)
  if (monthText) { const month = monthNames.findIndex((item) => monthText[2].startsWith(item)) + 1; if (month) { const year = value.match(/(?:январ\w*|феврал\w*|марта?|апрел\w*|мая|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)\s+(20\d{2})/iu)?.[1] || String(Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 && month <= 2 ? 1 : 0)); return `${year}-${String(month).padStart(2, '0')}-${monthText[1].padStart(2, '0')}` } }
  if (/вчера/u.test(value)) return dateShift(today, -1)
  if (/послезавтра/u.test(value)) return dateShift(today, 2)
  if (/завтра/u.test(value)) return dateShift(today, 1)
  if (/сегодня/u.test(value)) return today
  if (/через неделю/u.test(value)) return dateShift(today, 7)
  const inDays = value.match(/через\s+(\d{1,2})\s+дн/iu)
  if (inDays) return dateShift(today, Number(inDays[1]))
  const token = value.match(/(понедельник(?:а|у)?|вторник(?:а|у)?|сред[ау]|среды|четверг(?:а|у)?|пятниц[ау]|пятницы|суббот[ау]|субботы|воскресень[ея]|воскресенью|пн|вт|ср|чт|пт|сб|вс)/u)?.[1]
  if (!token) return /следующ.*недел/u.test(value) ? dateShift(today, 7) : null
  const day = DAY_WORDS[token]
  const distance = (day - weekday(today) + 7) % 7
  if (/следующ.*недел/u.test(value)) { const nextMonday = dateShift(today, 7 - weekday(today)); return dateShift(nextMonday, day) }
  if (/прошл.*недел/u.test(value)) { const lastMonday = dateShift(today, -weekday(today) - 7); return dateShift(lastMonday, day) }
  return dateShift(today, distance)
}

export function parseTime(text, referenceHour = null) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  const ranges = [...value.matchAll(/(?:((?:на|в|к|с|около|после|во|до))\s+)?(\d{1,2})(?::([0-5]\d)|\.([0-5]\d))?(?:\s*(час(?:а|ов)?|ч|утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm))?/gu)]
  for (const range of ranges) {
    const hour = Number(range[2]); if (hour > 23) continue
    const minute = range[3] || range[4] || ''
    if (!minute && !range[5] && /^\s*(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр)/iu.test(value.slice(range.index + range[0].length))) continue
    if (range[4] && !range[1] && !range[5]) continue
    const suffix = range[5] || value.slice(range.index + range[0].length).match(/^\s*(утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm)/u)?.[1] || ''
    const result = parseClock(`${hour}${minute ? `:${minute}` : ''} ${suffix}`, referenceHour)
    if (result) return result
  }
  return null
}

export function ambiguousTime(text) {
  const value = String(text).toLowerCase().replace(/ё/g, 'е')
  if (/\d{1,2}[:.]\d{2}|\b(?:утра|утром|дня|днем|вечера|вечером|ночи|ночью|am|pm)\b/iu.test(value)) return null
  const match = value.match(/(?:\bв|\bво|\bна|\bк|\bс|\bоколо)\s+(8|9|10|11)(?:\s*(?:час(?:а|ов)?|ч))?(?![\d:])/iu)
  return match ? Number(match[1]) : null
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

export function humanDate(date) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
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
