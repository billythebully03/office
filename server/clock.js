import { DAY_NAMES, DEFAULT_TIMEZONE } from '../src/plannerConfig.js'

export function timezoneFor(value) {
  const timezone = String(value || '').trim() || DEFAULT_TIMEZONE
  try { new Intl.DateTimeFormat('en-GB', { timeZone: timezone }).format(); return timezone } catch { return DEFAULT_TIMEZONE }
}

export function clockContext(now = new Date(), requestedTimezone = DEFAULT_TIMEZONE) {
  const date = now instanceof Date ? now : new Date(now)
  const timezone = timezoneFor(requestedTimezone)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const value = (type) => parts.find((part) => part.type === type)?.value || ''
  const today = `${value('year')}-${value('month')}-${value('day')}`
  const time = `${value('hour')}:${value('minute')}`
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7
  const offset = new Intl.DateTimeFormat('en', { timeZone: timezone, timeZoneName: 'shortOffset' }).formatToParts(date).find((part) => part.type === 'timeZoneName')?.value || ''
  return { today, time, timezone, weekday, dayName: DAY_NAMES[weekday], now: date.toISOString(), offset }
}

export function clockText(context) {
  const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${context.today}T12:00:00Z`)).replace(/\s*г\.$/u, ' года')
  const zone = context.timezone === 'Europe/Moscow' ? 'МСК' : context.timezone
  return `Сейчас ${context.time} (${zone}). ${context.dayName}, ${date}.`
}

export function clockIntent(text = '') {
  const value = String(text).toLowerCase().replace(/ё/gu, 'е').trim()
  if (/сколько (?:ещ[её] )?времени (?:осталось|до|через)|время (?:работы|начала|окончания|встречи|урока)|какое время (?:у|стоит|назначено)|во сколько (?:у меня|начина|будет|откры|закры|встреч|урок|занят)/u.test(value)) return false
  return /(?:который|какой) (?:сейчас )?час|час сейчас|сколько (?:сейчас )?времени(?:\s*(?:сейчас|на часах|у нас|у меня|в (?:москве|подольске|россии)))?[?!.]*$|(?:какое|какая) (?:сейчас |сегодня )?(?:время|дата|число)|какой (?:сегодня|сейчас) (?:день|год)|какой день (?:недели )?сегодня|сегодня (?:какое число|какой день|какая дата)|текущ(?:ее|ая) (?:время|дата)|время (?:сейчас|на часах|в (?:москве|подольске|россии))|сейчас (?:какое )?время|дата сегодня|какой (?:сейчас|сегодня) (?:год|день недели)|сколько времени сейчас/u.test(value)
}
