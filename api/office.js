import { authStatus, login, sameOrigin } from '../server/auth.js'
import { handleOffice } from '../server/office.js'
import { persistent } from '../server/store.js'

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  let size = 0; const chunks = []
  for await (const chunk of req) { size += chunk.length; if (size > 3_000_000) throw Object.assign(new Error('Слишком большое изображение. Выбери файл до 2 МБ.'), { status: 413 }); chunks.push(chunk) }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw Object.assign(new Error('Не удалось прочитать запрос.'), { status: 400 }) }
}

function json(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)) }

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end() }
  if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Метод не поддерживается.' })
  if (req.method === 'POST' && !sameOrigin(req)) return json(res, 403, { error: 'Запрос с другого сайта запрещён.' })
  const auth = authStatus(req)
  try {
    if (req.method === 'GET') return json(res, 200, { ...auth, ...await handleOffice({ action: 'status' }) })
    const body = await readBody(req)
    if (body.action === 'login') {
      const result = login(req, res, body.token)
      if (result.limited) return json(res, 429, { error: 'Слишком много попыток. Подожди минуту.' })
      if (!result.ok) return json(res, 401, { error: 'Неверный код доступа.' })
      return json(res, 200, { authenticated: true })
    }
    if (!auth.authenticated) return json(res, auth.missing ? 503 : 401, { error: auth.missing ? 'Для запуска на Vercel задай OFFICE_ACCESS_TOKEN.' : 'Введи код доступа.', auth: true, setup: auth.missing })
    if (process.env.VERCEL_ENV === 'production' && !persistent(process.env)) return json(res, 503, { error: 'Добавь SUPABASE_URL и SUPABASE_SECRET_KEY в Vercel: личные данные должны сохраняться.', setup: true })
    const result = await handleOffice(body)
    return json(res, 200, result)
  } catch (error) { return json(res, error.status || 503, { error: error.message || 'Офис пока недоступен. Попробуй ещё раз.' }) }
}
