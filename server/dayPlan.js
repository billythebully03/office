import { parseDate, timeMinutes, toTime } from './calendar.js'

const clean = (value) => String(value || '').replace(/\s+/gu, ' ').trim()
const cap = (value) => value ? value.charAt(0).toUpperCase() + value.slice(1) : ''

export function dayOverrideIntent(text = '') {
  if (/нет исключ|без исключ|^(?:когда|во сколько|что|покажи)(?:\s|$|[?])/iu.test(text)) return false
  return /день[- ]исключ|исключени|не как обычно|вместо (?:обычн|урок|занят)|необычн|особый день|только на (?:сегодня|завтра|послезавтра)|(?:линейк|контрольн|классн\w*\s+час).*(?:потом|затем|после этого)/iu.test(text)
}

export function explicitDay(text = '', today) { return parseDate(text, today) }

function titleFor(value) {
  const text = clean(value).replace(/^(?:и\s+)?(?:потом|затем|после этого|далее|а потом|и ещё|еще)\s*[, :—-]*/iu, '')
  if (/линейк/iu.test(text)) return 'Линейка'
  if (/классн\w*\s+час/iu.test(text)) return 'Классный час'
  if (/контрольн|проверочн|самостоятел/iu.test(text)) {
    const subject = text.match(/(?:по|по предмету)\s+([\p{L}][\p{L}\s-]{1,45})/iu)?.[1]?.replace(/\s+(?:урок|занятие|и|а|но)$/iu, '').trim()
    return `Контрольная${subject ? ` по ${subject.toLowerCase()}` : ''}`
  }
  if (/урок/iu.test(text)) {
    const subject = text.match(/урок\s+(?:по\s+)?([\p{L}][\p{L}\s-]{1,45})/iu)?.[1]
    return subject ? cap(subject.trim()) : 'Урок'
  }
  return cap(text.replace(/^(?:у меня|будет|есть|в|во|на|с|по)\s+/iu, '').replace(/[.,;:—-]+$/gu, '').trim())
}

function afterTitle(title) {
  if (/линейк/iu.test(title)) return 'линейки'
  if (/классн\w*\s+час/iu.test(title)) return 'классного часа'
  return title.replace(/^Контрольная по /iu, 'контрольной по ').toLowerCase()
}

function durationFor(title) {
  if (/линейк/iu.test(title)) return 20
  if (/классн/iu.test(title)) return 30
  if (/контрольн|урок|занят|геометри|алгебр|физик|русск|английск|информат/iu.test(title)) return 40
  return 40
}

function rangeIn(value) {
  const match = value.match(/(\d{1,2}[:.]\d{2})\s*(?:[-–—]|до)\s*(\d{1,2}[:.]\d{2})/iu)
  if (!match) return null
  const start = match[1].replace('.', ':').padStart(5, '0'); const end = match[2].replace('.', ':').padStart(5, '0')
  return timeMinutes(start) !== null && timeMinutes(end) > timeMinutes(start) ? { start, end, raw: match[0] } : null
}

function startIn(value) {
  const match = value.match(/(?:в|во|с|на|к|начало\s+в)?\s*(\d{1,2})[:.](\d{2})/iu)
  if (!match) return null
  const start = `${match[1].padStart(2, '0')}:${match[2]}`
  return timeMinutes(start) === null ? null : { start, raw: match[0] }
}

export function parseDayOverride(text = '', today, fallbackDate = null) {
  const date = explicitDay(text, today) || fallbackDate
  if (!date) return null
  const source = String(text).replace(/^.*?(?:день[- ]исключени[ея]|не как обычно|вместо обычного|необычный день|особый день)\s*[,.:—-]*/iu, '').trim() || String(text)
  const parts = source.split(/\n|[;•]|,\s*(?=(?:потом|затем|после этого|далее|в\s*\d|с\s*\d|\d{1,2}:|линейк|контрольн|классн|урок|занят|собран|встреч))|\s+(?:и\s+)?(?:потом|затем|после этого|далее)\s*[, :—-]*|\s+и\s+(?=(?:в\s*\d|с\s*\d|\d{1,2}:|линейк|контрольн|классн|урок|занят|собран|встреч))/iu).map(clean).filter(Boolean)
  const events = []
  let previousEnd = null; let previousTitle = ''
  for (const part of parts) {
    if (/^(?:у меня|завтра|сегодня|послезавтра|не совсем|всё|все|да|нет|будет|расписание|день)[\s,.!:—-]*$/iu.test(part)) continue
    const range = rangeIn(part); const single = range ? null : startIn(part)
    let title = part.replace(range?.raw || single?.raw || '', '').replace(/^(?:у меня|будет|есть|в|во|на|с|по)\s+/iu, '').replace(/^[\s,:—–-]+|[\s,:—–-]+$/gu, '').trim()
    if (!title || /^(?:и|а|но|потом|затем)$/iu.test(title)) continue
    title = titleFor(title)
    if (!title || /^(?:Завтра|Сегодня|Послезавтра|День|Расписание)$/iu.test(title)) continue
    const start = range?.start || single?.start || (previousEnd ? toTime(timeMinutes(previousEnd) + 10) : null)
    if (!start) continue
    const end = range?.end || toTime(timeMinutes(start) + durationFor(title))
    if (timeMinutes(end) <= timeMinutes(start)) continue
    const startInferred = !range && !single
    const note = startInferred ? `после ${previousTitle} · время уточнить` : !range ? 'окончание уточнить' : ''
    events.push({ title, date, weekday: null, start, end, kind: /контрольн|урок|занят/iu.test(title) ? 'lesson' : 'event', source: 'override', inferred: !range, startInferred, ...(note ? { note } : {}) })
    previousEnd = end; previousTitle = afterTitle(title)
  }
  return { date, events, inferred: events.some((event) => event.inferred) }
}

export function overrideSummary(plan) {
  if (!plan?.events.length) return ''
  return plan.events.map((event) => event.startInferred ? `После ${event.note?.match(/после\s+([^·]+)/iu)?.[1]?.trim() || 'предыдущего события'} — ${event.title}` : `${event.start}${event.inferred ? ' (окончание уточним)' : `–${event.end}`} — ${event.title}`).join('\n')
}
