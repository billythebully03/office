import { ambiguousTime, parseDate, parseTime, parseTimeRange } from './calendar.js'
import { clockIntent } from './clock.js'

const fold = (value = '') => String(value).toLowerCase().replace(/ё/gu, 'е')
const stripAddresses = (value = '') => String(value).replace(/@(?:bill|todd|patrick|josy|ralph)\b/giu, '').replace(/(?:^|[.!?;,\n]\s*|\s+и\s+)(Билл|Тод|Патрик|Джози|Ральф)(?=\s*[,!:—–-]|\s+(?:найди|поищи|проверь|посмотри|добавь|запиши|вспомни|запомни|разбери|помоги|сделай|ответь))/giu, (match) => match.replace(/Билл|Тод|Патрик|Джози|Ральф/giu, '')).replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/gu, '').trim()
const clauses = (text = '') => stripAddresses(String(text).split('\nОбщий контекст:')[0]).split(/;|[.!?]\s+|\s+(?:и|а|затем|потом|плюс|также)\s+/iu).map((part) => part.trim()).filter(Boolean)
const webExplicit = (value) => /интернет|в сети|погугли|загугли|гугл|источник/u.test(value)
const publicSchedule = (value) => /(?:расписание|режим|часы) работы|время работы|когда (?:откры|работает)|график работы/u.test(value)
const personalCalendar = (value) => /(?:в|мой|моем|мое|моё|у меня в)\s+календар|мо[её] расписан|расписан(?:ие|ия)?\s+(?:у меня|на (?:сегодня|завтра|неделю|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье))|свободн[а-я]*\s+(?:врем|окн|слот)|(?:мои|моя|мое|моё|у меня)\s+(?:встреч|событи|занят)|записан[а-я]*\s+(?:у меня|в календар)/u.test(value)

export function searchIntent(text = '') {
  return clauses(text).some((part) => {
    const value = fold(part)
    if (/(?<![\p{L}])(?:не ищи|не надо искать|без поиска|не гугли)(?![\p{L}])/u.test(value)) return false
    if (publicSchedule(value)) return true
    if (personalCalendar(value) && !webExplicit(value)) return false
    if (/календар|расписан|встреч|событи/u.test(value) && !webExplicit(value) && !/информац|актуальн|свеж|новост/u.test(value)) return false
    return /(?<![\p{L}])(?:найди|найти|поищи|поиск|ищи|погугли|загугли|гугли|гугл|интернет|в сети|проверь в сети|посмотри в сети|актуальн[\p{L}]*|свеж(?:ие|ую|ая)|последние новости|что пишут|где купить|сколько стоит|расписание работы|режим работы)(?![\p{L}])/u.test(value)
  })
}

export function eventCommand(text = '') {
  return clauses(text).some((part) => {
    const value = fold(part)
    if (/^напомни\s+(?:мне\s+)?что(?![\p{L}])/u.test(value)) return false
    return /^(?:пожалуйста[, ]+)?(?:поставь|поставить|запиши|записать|добавь|добавить|назначь|создай|напомни|забронируй|запланируй|внеси|планируй|перенеси|передвинь|сдвинь)(?:\s|$)|(?<![\p{L}])(?:мне нужно|надо|хочу|можешь|можно)\s+(?:поставить|записать|добавить|назначить|создать|напомнить|забронировать|запланировать|перенести)(?![\p{L}])/u.test(value)
  })
}

export function calendarQuery(text = '') {
  return clauses(text).some((part) => {
    const value = fold(part)
    if (publicSchedule(value) || webExplicit(value) && !personalCalendar(value)) return false
    return /(?:^|\s)(?:покажи|покажешь|посмотри|проверь|что|какое|какие|есть ли|сколько|выведи|скажи|подскажи|найди)(?:\s|$)/u.test(value) && /календар|расписан|свободн|занят|урок|встреч|событи|план|дела|записан/u.test(value)
  })
}

export function calendarIntent(text = '') {
  const value = fold(stripAddresses(text))
  if (publicSchedule(value) || webExplicit(value) && !personalCalendar(value)) return false
  return calendarQuery(value) || /^(?:календарь|расписание|свободно|занято|что на|что у меня на|что у меня (?:сегодня|завтра|послезавтра|в (?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)))(?:\s|$)/u.test(value)
}

export function inferredAgents(text = '') {
  const agents = []
  const add = (id) => { if (!agents.includes(id)) agents.push(id) }
  for (const part of clauses(text)) {
    const value = fold(part)
    if (clockIntent(part)) add('bill')
    if (searchIntent(part)) add('ralph')
    if (eventCommand(part)) add('todd')
    if (/конфликт|пересеч|сверь|сопостав|свободн[а-я]*\s+(?:врем|окн|слот)|проверь.*(?:календар|расписан)/u.test(value) && !searchIntent(part)) add(/конфликт|пересеч|сверь|сопостав/u.test(value) ? 'josy' : 'todd')
    else if (calendarIntent(part) && !searchIntent(part)) add('todd')
    if (/(?<![\p{L}])(?:запомни|вспомни|память|что ты знаешь|напомни мне что)(?![\p{L}])/u.test(value)) add('josy')
  }
  return agents
}

export function agentClauses(text = '', agent = '') { return clauses(text).filter((part) => inferredAgents(part).includes(agent)) }

export function rescheduleIntent(text = '') { return /(?<![\p{L}])(?:перенеси|перенести|передвинь|передвинуть|сдвинь|сдвинуть)(?![\p{L}])/iu.test(stripAddresses(text)) }

export function eventDetails(text = '', today) {
  const value = stripAddresses(String(text).split('\nОбщий контекст:')[0])
  const range = parseTimeRange(value)
  return { date: parseDate(value, today), start: range?.start || parseTime(value), end: range?.end || null, ambiguous: range ? null : ambiguousTime(value) }
}

export function calendarFollowup(text = '', draft = null, today) {
  if (!draft || !text.trim()) return null
  const value = stripAddresses(text)
  if (/^(?:нет|не надо|отмена|отменить|передумал|передумала)[.!?\s]*$/iu.test(value)) return { cancel: true }
  if (searchIntent(value) || calendarQuery(value) || eventCommand(value)) return null
  const details = eventDetails(value, today)
  if (details.date || details.start || details.ambiguous || /^(?:утра|утром|дня|днем|днём|вечера|вечером|ночи|ночью|am|pm)(?![\p{L}])/iu.test(value)) return { ...draft, ...details, date: details.date || draft.date, start: details.start || draft.start, end: details.end || draft.end, title: draft.title }
  if (draft.missing === 'title' && !/[?]/u.test(value) && value.length < 100) return { ...draft, title: value }
  return null
}

export function cleanSearchQuery(text = '') {
  let value = stripAddresses(String(text).split('\nОбщий контекст:')[0])
  value = value.replace(/^\s*(?:(?:пожалуйста|плиз)[, ]+)?(?:найди|найти|поищи|ищи|погугли|загугли|гугли|поиск|проверь|посмотри|узнай)(?:\s+(?:пожалуйста|мне|для меня|в интернете|в сети|в гугле|в google|в поиске|информацию|инфу|сведения|данные|про|о|об|по|на тему)(?=[\s,!:—–-]|$))?\s*[,!:—–-]*/iu, '')
  value = value.replace(/^\s*(?:(?:в интернете|в сети|в гугле|в google|информацию|инфу|сведения|данные|про|о|об|по|на тему|пожалуйста|плиз|мне|для меня)(?=[\s,!:—–-]|$)[\s,!:—–-]*)+/iu, '')
  value = value.replace(/\s+(?:пожалуйста|плиз)[.!?]*$/iu, '').replace(/[.!?]+$/u, '').trim()
  return value || stripAddresses(text).replace(/\s+/gu, ' ').trim()
}
