import { randomUUID } from 'node:crypto'

const COOKIE = 'office_guest'
const WINDOW = 365 * 24 * 60 * 60
const OWNER = /^guest-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function sessionOwner(req, res) {
  const raw = String(req.headers?.cookie || '').split(';').map((value) => value.trim()).find((value) => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (raw && OWNER.test(raw)) return raw
  const owner = `guest-${randomUUID()}`
  const secure = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || String(req.headers?.host || '').split(':')[0].endsWith('.e2b.app')
  res.setHeader('Set-Cookie', `${COOKIE}=${owner}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${WINDOW}${secure ? '; Secure' : ''}`)
  return owner
}

export function sameOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return true
  try { const hosts = [req.headers?.['x-forwarded-host'], req.headers?.host].filter(Boolean).flatMap((value) => String(value).split(',')).map((value) => value.trim()); return hosts.includes(new URL(origin).host) } catch { return false }
}
