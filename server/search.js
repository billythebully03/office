import { cleanSearchQuery } from './intent.js'

const unavailable = (message) => ({ available: false, message })

function source(entry) {
  if (!entry || typeof entry !== 'object') return null
  const url = String(entry.url || '').trim()
  try { const parsed = new URL(url); if (!['http:', 'https:'].includes(parsed.protocol)) return null } catch { return null }
  const title = String(entry.title || new URL(url).hostname).trim().slice(0, 180)
  const content = String(entry.content || entry.snippet || '').replace(/\s+/gu, ' ').trim().slice(0, 900)
  return { title, url, content }
}

function simplify(query) {
  return query.replace(/(?<![\p{L}])(?:пожалуйста|информацию|информация|сведения|подробно|сейчас|актуальн[\p{L}]*|последние|свежие|новости|что|где|когда|сколько|можно|мне|найди|найти|поищи|погугли|загугли)(?![\p{L}])/giu, ' ').replace(/^\s*(?:про|о|об|по)\s+/iu, '').replace(/\s+/gu, ' ').trim()
}

export function searchSummary(result) {
  const sources = (result?.results || []).filter((entry) => entry?.url)
  if (!sources.length) return ''
  const answer = String(result?.answer || '').replace(/\s+/gu, ' ').trim().slice(0, 900)
  return `${answer || 'Вот что я нашёл:'}\n\n${sources.map((entry) => `${entry.title}\n${entry.content ? `${entry.content.slice(0, 240)}\n` : ''}${entry.url}`).join('\n\n')}`
}

export async function searchWeb(query, env = process.env, fetcher = fetch) {
  if (!env.TAVILY_API_KEY) return unavailable('Пока я не могу выйти в сеть. Попробуй чуть позже — не буду выдавать догадки за проверенные факты.')
  const original = cleanSearchQuery(query).slice(0, 350)
  if (!original) return unavailable('Уточни, что именно искать.')
  const news = /новост|сегодня|сейчас|последни|актуальн|свеж/iu.test(original)
  const request = async (value) => {
    const response = await fetcher('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.TAVILY_API_KEY}` }, body: JSON.stringify({ query: value, search_depth: 'basic', max_results: 5, include_answer: true, include_raw_content: false, ...(news ? { topic: 'news' } : {}) }), signal: AbortSignal.timeout(12_000) })
    if (!response.ok) return { status: response.status, results: [] }
    const data = await response.json()
    const seen = new Set()
    const results = (data.results || []).map(source).filter((entry) => { if (!entry || seen.has(entry.url)) return false; seen.add(entry.url); return true }).slice(0, 5)
    return { status: response.status, answer: typeof data.answer === 'string' ? data.answer.trim().slice(0, 1200) : '', results }
  }
  try {
    let result = await request(original)
    if (result.status === 429) return unavailable('Лимит поиска закончился. Он обновится в следующем месяце.')
    if (result.status >= 500) result = await request(original)
    if (result.status >= 400) return unavailable('Поиск сейчас недоступен. Попробуй позже.')
    if (!result.results.length) { const shorter = simplify(original); if (shorter && shorter !== original && shorter.length >= 4) result = await request(shorter) }
    if (result.status >= 400) return unavailable(result.status === 429 ? 'Лимит поиска закончился. Он обновится в следующем месяце.' : 'Поиск сейчас недоступен. Попробуй позже.')
    return { available: true, query: original, answer: result.answer || '', results: result.results }
  } catch { return unavailable('Поиск сейчас не отвечает. Попробуй ещё раз чуть позже.') }
}
