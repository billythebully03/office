export async function searchWeb(query, env = process.env, fetcher = fetch) {
  if (!env.TAVILY_API_KEY) return { available: false, message: 'Ральф пока не может выйти в сеть. Попробуй чуть позже — я не буду выдавать догадки за проверенные факты.' }
  try {
    const response = await fetcher('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.TAVILY_API_KEY}` }, body: JSON.stringify({ query: String(query).slice(0, 350), search_depth: 'basic', max_results: 3, include_answer: false, include_raw_content: false }), signal: AbortSignal.timeout(12_000) })
    if (!response.ok) return { available: false, message: response.status === 429 ? 'Лимит поиска закончился. Он обновится в следующем месяце.' : 'Поиск сейчас недоступен. Попробуй позже.' }
    const data = await response.json()
    return { available: true, results: (data.results || []).slice(0, 3).map((entry) => ({ title: entry.title, url: entry.url, content: String(entry.content || '').slice(0, 450) })) }
  } catch { return { available: false, message: 'Поиск сейчас не отвечает. Попробуй ещё раз чуть позже.' } }
}
