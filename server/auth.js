import { createHmac, timingSafeEqual } from 'node:crypto'

const COOKIE = 'office_session'
const WINDOW = 30 * 24 * 60 * 60 * 1000
const attempts = new Map()

function signature(secret, timestamp) { return createHmac('sha256', secret).update(`office:${timestamp}`).digest('hex') }
function equal(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; return timingSafeEqual(Buffer.from(a), Buffer.from(b)) }

export function authStatus(req, env = process.env) {
  const secret = env.OFFICE_ACCESS_TOKEN
  if (!secret) return { required: Boolean(env.VERCEL), authenticated: !env.VERCEL, missing: Boolean(env.VERCEL) }
  const raw = String(req.headers?.cookie || '').split(';').map((value) => value.trim()).find((value) => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const [timestamp, hash] = (raw || '').split('.')
  const valid = timestamp && Number.isFinite(Number(timestamp)) && Date.now() - Number(timestamp) < WINDOW && Date.now() >= Number(timestamp) && equal(hash || '', signature(secret, timestamp))
  return { required: true, authenticated: Boolean(valid), missing: false }
}

export function sameOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return true
  try { const host = req.headers?.['x-forwarded-host'] || req.headers?.host; return new URL(origin).host === String(host).split(',')[0].trim() } catch { return false }
}

export function login(req, res, token, env = process.env) {
  const secret = env.OFFICE_ACCESS_TOKEN
  if (!secret) return { ok: !env.VERCEL }
  const ip = String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0]
  const now = Date.now(); const previous = attempts.get(ip) || { count: 0, since: now }
  if (now - previous.since > 60_000) { previous.count = 0; previous.since = now }
  previous.count++; attempts.set(ip, previous)
  if (attempts.size > 1000) attempts.clear()
  if (previous.count > 8) return { ok: false, limited: true }
  if (!equal(String(token || ''), secret)) return { ok: false }
  const timestamp = String(now); const cookie = `${COOKIE}=${timestamp}.${signature(secret, timestamp)}`
  const secure = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0] === 'https' || env.VERCEL === '1' || String(req.headers?.host || '').endsWith('.e2b.app')
  res.setHeader('Set-Cookie', `${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${WINDOW / 1000}${secure ? '; Secure' : ''}`)
  attempts.delete(ip)
  return { ok: true }
}
