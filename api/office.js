import { sameOrigin, sessionOwner } from '../server/auth.js'
import { handleOffice } from '../server/office.js'
import { getStore } from '../server/store.js'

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
  const owner = sessionOwner(req, res)
  const store = getStore(process.env, owner)
  try {
    if (req.method === 'GET') return json(res, 200, { public: true, ...await handleOffice({ action: 'status' }, process.env, store) })
    const body = await readBody(req)
    const result = await handleOffice(body, process.env, store)
    return json(res, 200, result)
  } catch (error) { if (!error.status) console.error('Office request failed'); return json(res, error.status || 503, { error: error.status && error.status < 500 ? error.message : 'Офис сейчас не отвечает. Попробуй ещё раз чуть позже.' }) }
}
