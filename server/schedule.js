export const DAY_WORDS = {
  'понедельник': 0, 'понедельника': 0, 'понедельнику': 0, 'пн': 0,
  'вторник': 1, 'вторника': 1, 'вторнику': 1, 'вт': 1,
  'среда': 2, 'среду': 2, 'среды': 2, 'ср': 2,
  'четверг': 3, 'четверга': 3, 'четвергу': 3, 'чт': 3,
  'пятница': 4, 'пятницу': 4, 'пятницы': 4, 'пт': 4,
  'суббота': 5, 'субботу': 5, 'субботы': 5, 'сб': 5,
  'воскресенье': 6, 'воскресенья': 6, 'воскресенью': 6, 'вс': 6,
}

const DAY_SOURCE = 'понедельник(?:а|у)?|вторник(?:а|у)?|сред[ау]|среды|четверг(?:а|у)?|пятниц[ау]|пятницы|суббот[ау]|субботы|воскресень[ея]|воскресенью|пн|вт|ср|чт|пт|сб|вс'
const DAY_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${DAY_SOURCE})(?![\\p{L}\\p{N}])`, 'giu')
const SUBJECTS = [
  { pattern: /английск(?:ий|ого|ому|ом)?\s+язык/iu, title: 'Английский язык', key: 'english' },
  { pattern: /английск(?:ий|ого|ому|ом)?/iu, title: 'Английский', key: 'english' },
  { pattern: /математик[аиуеы]?/iu, title: 'Математика', key: 'math' },
  { pattern: /русск(?:ий|ого|ому|ом)?\s+язык/iu, title: 'Русский язык', key: 'russian' },
  { pattern: /русск(?:ий|ого|ому|ом)?/iu, title: 'Русский', key: 'russian' },
  { pattern: /физик[аиуеы]?/iu, title: 'Физика', key: 'physics' },
  { pattern: /хими[яиюе]/iu, title: 'Химия', key: 'chemistry' },
  { pattern: /биологи[яиюе]/iu, title: 'Биология', key: 'biology' },
  { pattern: /географи[яиюе]/iu, title: 'География', key: 'geography' },
  { pattern: /истори[яиюе]/iu, title: 'История', key: 'history' },
  { pattern: /литератур[аыеу]/iu, title: 'Литература', key: 'literature' },
  { pattern: /информатик[аиуеы]?/iu, title: 'Информатика', key: 'informatics' },
  { pattern: /геометри[яиюе]/iu, title: 'Геометрия', key: 'geometry' },
  { pattern: /алгебр[аыеу]/iu, title: 'Алгебра', key: 'algebra' },
  { pattern: /обществознани[еяю]/iu, title: 'Обществознание', key: 'social' },
  { pattern: /программировани[еяю]/iu, title: 'Программирование', key: 'programming' },
  { pattern: /инженерн(?:ая|ой|ую)\s+график[аиу]/iu, title: 'Инженерная графика', key: 'engineering-drawing' },
  { pattern: /физкультур[аыеу]|физра/iu, title: 'Физкультура', key: 'pe' },
  { pattern: /черчени[еяю]/iu, title: 'Черчение', key: 'drawing' },
  { pattern: /экономик[аиуеы]?/iu, title: 'Экономика', key: 'economics' },
  { pattern: /астрономи[яиюе]/iu, title: 'Астрономия', key: 'astronomy' },
  { pattern: /технологи[яиюе]/iu, title: 'Технология', key: 'technology' },
  { pattern: /тренировк[аиуеы]?/iu, title: 'Тренировка', key: 'training' },
  { pattern: /работ[ауы]|работаю|смен[ауы]/iu, title: 'Работа', key: 'work' },
  { pattern: /уч[её]б[аыу]|учусь|школ[аыу]|универ\w*|институт\w*/iu, title: 'Учёба', key: 'study' },
  { pattern: /перерыв|обед|завтрак|ужин/iu, title: 'Перерыв', key: 'break' },
  { pattern: /встреч[аиу]/iu, title: 'Встреча', key: 'meeting', generic: true },
  { pattern: /заняти[еяю]|урок/iu, title: 'Занятие', key: 'lesson', generic: true },
]
const CLOCK = '(?:2[0-3]|[01]?\\d)(?:(?::|\\.)[0-5]\\d)?(?:\\s*(?:утра|утром|дня|дн[её]м|вечера|вечером|ночи|ночью|час(?:а|ов)?|ч|am|pm))?(?!\\d)'
const RANGE_RE = new RegExp(`(?:(?<![\\p{L}])с\\s*)?(${CLOCK})\\s*(?:[-–—]|(?<![\\p{L}])до\\s*|(?<![\\p{L}])по\\s*)\\s*(${CLOCK})`, 'giu')

function fold(value) { return String(value || '').toLowerCase().replace(/ё/g, 'е') }
function cap(value) { return value ? value.charAt(0).toUpperCase() + value.slice(1) : '' }

function prepare(text) {
  return String(text || '').replace(/\r\n?/gu, '\n').replace(/[•·‧▪●]/gu, ' • ')
    .replace(/вэтот/giu, 'в этот').replace(/надорогу/giu, 'на дорогу').replace(/уменя/giu, 'у меня').replace(/ноуже/giu, 'но уже')
    .replace(/ввоскресен/giu, 'в воскресен').replace(/вчетверг/giu, 'в четверг')
    .replace(/(у\s*меня)(?=(?:математ|физик|русск|англ))/giu, '$1 ')
    .replace(/(понедельник|вторник|среда|среду|четверг|пятница|пятницу|суббота|субботу|воскресенье)(?=(?:русск|математ|физик|англ|доп|занят|урок|свобод))/giu, '$1 ')
    .replace(/(английск(?:ий|ого)|русск(?:ий|ого)|математик[аи]?|физик[аи]?)(?=заочн|онлайн|дистанц)/giu, '$1 ')
    .replace(/(?<![\p{L}])(?:с|до)(?=\d)/giu, '$& ')
    .replace(/\)(?=[\p{L}])/gu, ') ')
    .replace(/(?:по\s+)?будн(?:им|ие|их)\s+дн(?:ям|и|ях)|по\s+будням|каждый\s+будний\s+день/giu, 'понедельник, вторник, среда, четверг, пятница')
    .replace(/каждый\s+день|ежедневно/giu, 'понедельник, вторник, среда, четверг, пятница, суббота, воскресенье')
    .replace(/по\s+выходным|в\s+выходные/giu, 'суббота, воскресенье')
    .replace(/[,;](?=[\p{L}])/gu, '$& ')
    .replace(/[ \t]+/gu, ' ').replace(/\s*\n\s*/gu, '\n').trim()
}

function insideParentheses(text, index) {
  let depth = 0
  for (let position = 0; position < index; position++) {
    if (text[position] === '(') depth++
    if (text[position] === ')' && depth) depth--
  }
  return depth > 0
}

function dayMarkers(text) {
  const markers = []
  for (const match of text.matchAll(DAY_RE)) {
    if (insideParentheses(text, match.index)) continue
    const prefix = text.slice(Math.max(0, match.index - 22), match.index)
    if (/(?:только|кроме|в отличие от)\s*(?:в|во)?\s*$/iu.test(prefix)) continue
    markers.push({ index: match.index, end: match.index + match[0].length, day: DAY_WORDS[fold(match[0])] })
  }
  return markers
}

function dayGroups(text) {
  const groups = []
  for (const marker of dayMarkers(text)) {
    const previous = groups[groups.length - 1]
    const gap = previous ? text.slice(previous.end, marker.index) : ''
    if (previous && /^[\s,;/&+–—-]*(?:(?:и|или|в|во|по)\s*)*$/iu.test(gap)) {
      if (/[-–—]/u.test(gap)) { const first = previous.days.at(-1); let day = first; for (let count = 0; count < 7 && day !== marker.day; count++) { day = (day + 1) % 7; if (!previous.days.includes(day)) previous.days.push(day) } }
      else if (!previous.days.includes(marker.day)) previous.days.push(marker.day)
      previous.end = marker.end
    } else groups.push({ index: marker.index, end: marker.end, days: [marker.day] })
  }
  return groups.map((group, index) => {
    const next = groups[index + 1]
    const body = text.slice(group.end, next?.index ?? text.length).replace(/\s+(?:в|во|по)\s*$/iu, '').trim()
    return { ...group, body }
  })
}

function boundaries(text) {
  const values = []
  for (const match of text.matchAll(/[;,.•\n]|\s+(?:ещ[её]|также|потом|а|и)\s+(?=(?:(?:с|в|во|по)\s*)?\d|(?:английск|математик|русск|физик|хими|биологи|географ|истори|литератур|информатик|геометри|алгебр|обществознани|программирован|инженерн|физкультур|черчен|экономик|астроном|технолог|трениров|встреч|занят|урок))/giu)) {
    if (insideParentheses(text, match.index)) continue
    if (match[0] === '.' && /\d/.test(text[match.index - 1] || '') && /\d/.test(text[match.index + 1] || '')) continue
    const tail = text.slice(match.index + match[0].length).trimStart()
    const hard = /[;•\n]/u.test(match[0]) || /(?:ещ[её]|также|потом|а|и)/iu.test(match[0]) || /[,\.]/u.test(match[0]) && /^(?:(?:с|в|во|по)\s*)?\d|^(?:ещ[её]|также|потом|английск|математик|русск|физик|хими|биологи|географ|истори|литератур|информатик|геометри|алгебр|обществознани|программирован|инженерн|физкультур|черчен|экономик|астроном|технолог|трениров|встреч|занят|урок)/iu.test(tail)
    values.push({ index: match.index, end: match.index + match[0].length, hard })
  }
  return values
}

function clock(raw, referencePeriod = '') {
  const match = String(raw).trim().match(/^(\d{1,2})(?::([0-5]\d)|\.([0-5]\d))?(?:\s*(утра|утром|дня|дн[её]м|вечера|вечером|ночи|ночью|час(?:а|ов)?|ч|am|pm))?$/iu)
  if (!match) return null
  let hour = Number(match[1]); const minute = Number(match[2] || match[3] || 0); let period = fold(match[4] || '')
  if (hour > 23 || (hour === 0 && !match[2] && !match[3])) return null
  if (period === 'ч' || /^час/.test(period)) period = ''
  if (period) {
    if (hour > 12 && ['am', 'pm'].includes(period)) return null
    if (['pm', 'вечера', 'вечером', 'дня', 'днем'].includes(period) && hour < 12) hour += 12
    if (['am', 'утра', 'утром', 'ночи', 'ночью'].includes(period) && hour === 12) hour = 0
  } else if (hour >= 1 && hour <= 7) {
    if (referencePeriod !== 'morning') hour += 12
  } else if (hour >= 8 && hour <= 11 && referencePeriod === 'evening') hour += 12
  return { hour, minute, period: period || '', rawHour: Number(match[1]) }
}

function periodOf(raw) {
  const value = fold(raw)
  if (/(?:утра|утром|ночи|ночью|am)/u.test(value)) return 'morning'
  if (/(?:вечера|вечером|дня|днем|pm)/u.test(value)) return 'evening'
  return ''
}

function rangeTimes(startRaw, endRaw) {
  const startPeriod = periodOf(startRaw); const endPeriod = periodOf(endRaw)
  const start = clock(startRaw, endPeriod); const end = clock(endRaw, startPeriod)
  if (!start || !end) return null
  if (end.hour * 60 + end.minute <= start.hour * 60 + start.minute && !end.period && end.rawHour >= 1 && end.rawHour <= 11) end.hour += 12
  if (end.hour * 60 + end.minute <= start.hour * 60 + start.minute) return null
  const format = (value) => `${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`
  return { start: format(start), end: format(end) }
}

function subjectIn(text, preference = 'first') {
  const matches = []
  for (const subject of SUBJECTS) {
    for (const match of text.matchAll(new RegExp(subject.pattern.source, 'giu'))) matches.push({ ...subject, index: match.index, length: match[0].length })
  }
  if (!matches.length) return null
  return matches.sort((a, b) => preference === 'last' ? b.index - a.index || b.length - a.length : a.index - b.index || b.length - a.length)[0]
}

function tutorIn(text) {
  for (const match of text.matchAll(/\(([^)]{1,65})\)/gu)) {
    for (const part of match[1].split(/[,;]/u)) {
      const value = part.trim()
      if (/^(?:доп|только|дорог|заоч|онлайн|дистанц|в |во |с |по |без |не )/iu.test(value)) continue
      if (/^[\p{L}][\p{L}\s.-]{1,35}$/u.test(value)) return cap(value)
    }
  }
  return ''
}

function genericTitle(text) {
  let value = text.replace(/\([^)]*\)/gu, '').replace(/^(?:\s*(?:у меня|ещ[её]|также|потом|в этот день|в|во|на|по|с|а|и|но уже|тот же|та же|то же)(?=\s|$)\s*)+/iu, '')
  value = value.replace(/(?:закладываем|время на дорогу|дорог[ауы]|туда|сюда|домой|заочн|онлайн|ехать не надо).*$/iu, '')
  value = value.replace(/^[\s:—–,.(•-]+|[\s:—–,.)•-]+$/gu, '').replace(/\s+(?:но уже|и|а|с|по)$/iu, '').trim()
  if (!value || /^(?:у меня|в этот день|тот же|то же|так же|доп|занятие|урок)$/iu.test(value)) return ''
  return cap(value.slice(0, 65))
}

function titleFor(before, after) {
  const left = subjectIn(before, 'last'); const right = subjectIn(after)
  const subject = left && !left.generic ? left : right || left
  const clause = subject === left ? before : right ? after : ''
  const tutor = tutorIn(clause) || tutorIn(before) || tutorIn(after)
  const extra = /(?:^|[^\p{L}])доп(?:олнительн\w*)?(?:\.|(?=[^\p{L}]|$))/iu.test(`${before} ${after}`)
  const sameSubject = /(?:тот же|та же|то же|тот самый|та самая)/iu.test(`${before} ${after}`)
  if (subject) {
    if (subject.generic) {
      const generic = genericTitle(clause)
      if (generic && generic.length > subject.title.length) return { title: generic, subject: subject.key, tutor, extra, sameSubject }
    }
    return { title: subject.title, subject: subject.key, tutor, extra, sameSubject }
  }
  const generic = genericTitle(after) || genericTitle(before)
  return { title: generic || 'Занятие', subject: generic ? fold(generic) : 'lesson', tutor, extra, sameSubject }
}

function travelIn(text) {
  const value = fold(String(text || '').replace(/\([^)]*\)/gu, ''))
  if (/(?:заочн|онлайн|дистанц|ехать не надо|не ехать|без дорог)/u.test(value)) return { online: true }
  if (!/(?:дорог|туда|сюда|домой|обратно)/u.test(value)) return null
  if (/(?:то же|так же|такое же|тот же|та же)/u.test(value)) return { same: true }
  const minutes = value.match(/(\d{1,3})\s*(?:минут(?:ы|у)?|мин)/u)
  const each = /(?:по\s*(?:\d|полчаса|полтора|час)|каждую сторону|в каждую сторону|в обе стороны|туда\s*(?:и|\/|-)\s*(?:домой|обратно|сюда))/u.test(value)
  if (minutes) return { minutes: Number(minutes[1]), each }
  if (/полчаса/u.test(value)) return { minutes: 30, each }
  if (/полтора часа/u.test(value)) return { minutes: 90, each }
  if (/(?:час|ч)\s*(?:на дорогу|туда|сюда)/u.test(value)) return { minutes: 60, each }
  return null
}

function displayTitle(event) {
  let title = event.title
  const details = []
  if (event.tutor) details.push(event.tutor)
  if (event.extra) details.push('доп.')
  if (details.length) title += ` (${details.join(', ')})`
  if (event.online) title += ' · заочно'
  else if (event.travel?.minutes) title += event.travel.each ? ` · дорога ${event.travel.minutes} мин в каждую сторону` : ` · дорога ${event.travel.minutes} мин туда/обратно`
  return title
}

function applyGlobalNotes(text, events) {
  const global = new RegExp(`(?:в|во)\\s*(${DAY_SOURCE})\\s+(?:у меня\\s+)?(английск(?:ий|ого|ому)?|математик[аиуеы]?|русск(?:ий|ого|ому)?|физик[аиуеы]?)?\\s*(заочн\\w*|онлайн|дистанц\\w*|ехать не надо|не ехать)`, 'giu')
  for (const match of text.matchAll(global)) {
    const day = DAY_WORDS[fold(match[1])]; const subject = match[2] ? subjectIn(match[2])?.key : null
    for (const event of events) if (event.weekday === day && (!subject || event.subject === subject)) { event.online = true; event.travel = null }
  }
}

export function analyzeSchedule(text) {
  const value = prepare(text)
  const events = []; const freeDays = []; const unresolved = []
  for (const group of dayGroups(value)) {
    const ranges = [...group.body.matchAll(RANGE_RE)]
    if (!ranges.length) {
      if (/(?:свободн|ничего|нет\s+(?:занятий|уроков|дел)|выходной)/iu.test(group.body) && !/(?:не|не совсем)\s+свобод/iu.test(group.body)) freeDays.push(...group.days)
      else if (subjectIn(group.body) && !/(?:заочн|онлайн|дистанц|ехать не надо|не ехать)/iu.test(group.body)) unresolved.push(...group.days)
      continue
    }
    const separators = boundaries(group.body)
    let timeFirst = false
    ranges.forEach((range, index) => {
      const times = rangeTimes(range[1], range[2]); if (!times) return
      const previous = separators.filter((separator) => separator.end <= range.index).at(-1)
      const next = separators.find((separator) => separator.index >= range.index + range[0].length)
      let before = group.body.slice(previous?.end ?? 0, range.index).trim()
      let after = group.body.slice(range.index + range[0].length, next?.index ?? group.body.length).trim()
      if (!before && !timeFirst && previous && /[•;\n]/u.test(group.body.slice(previous.index, previous.end))) {
        const prior = separators[separators.indexOf(previous) - 1]
        const candidate = group.body.slice(prior?.end ?? 0, previous.index).trim()
        if (candidate && !new RegExp(RANGE_RE.source, 'iu').test(candidate) && (subjectIn(candidate) || genericTitle(candidate))) before = candidate
      }
      if (!after && !before && next && /[•;\n]/u.test(group.body.slice(next.index, next.end))) {
        const following = separators[separators.indexOf(next) + 1]
        const candidate = group.body.slice(next.end, following?.index ?? group.body.length).trim()
        if (candidate && !new RegExp(RANGE_RE.source, 'iu').test(candidate) && (subjectIn(candidate) || genericTitle(candidate))) { after = candidate; if (index === 0) timeFirst = true }
      }
      const noteEnd = separators.find((separator) => separator.hard && separator.index >= range.index + range[0].length)?.index ?? ranges[index + 1]?.index ?? group.body.length
      const note = group.body.slice(range.index + range[0].length, noteEnd)
      const parsed = titleFor(before, after)
      const travel = travelIn(note) || travelIn(before)
      for (const day of group.days) events.push({ ...parsed, ...times, weekday: day, kind: parsed.subject === 'break' ? 'break' : 'lesson', source: 'schedule', travel: travel && !travel.online && !travel.same ? travel : null, sameTravel: Boolean(travel?.same), online: Boolean(travel?.online) })
    })
  }
  applyGlobalNotes(value, events)
  const seen = new Set()
  const unique = []
  for (const event of events) {
    if (event.title === 'Занятие' && event.subject === 'lesson' && event.sameSubject) {
      const previous = unique.findLast((item) => item.weekday !== event.weekday && item.subject !== 'lesson')
      if (previous) { event.title = previous.title; event.subject = previous.subject; event.tutor = previous.tutor; event.extra = event.extra || previous.extra }
    }
    if (event.sameTravel) {
      const previous = unique.findLast((item) => item.subject === event.subject && item.travel?.minutes)
      if (previous) event.travel = previous.travel
    }
    if (event.sameSubject && event.subject !== 'lesson' && !event.tutor) {
      const previous = unique.findLast((item) => item.subject === event.subject && item.tutor)
      if (previous) event.tutor = previous.tutor
    }
    const key = `${event.weekday}|${event.start}|${event.end}|${event.subject}|${event.tutor || ''}`
    if (seen.has(key)) continue
    seen.add(key); unique.push(event)
  }
  for (const event of unique) {
    if (event.title === 'Занятие' && event.subject === 'lesson') { if (/работаю|работа|смена/iu.test(value)) { event.title = 'Работа'; event.subject = 'work' } else if (/учусь|уч[её]ба|школа|универ|институт/iu.test(value)) { event.title = 'Учёба'; event.subject = 'study' } }
    event.title = displayTitle(event)
  }
  return { events: unique.map(({ weekday, title, start, end, kind, source }) => ({ weekday, title, start, end, kind, source })), freeDays: [...new Set(freeDays)], unresolved: [...new Set(unresolved)] }
}
