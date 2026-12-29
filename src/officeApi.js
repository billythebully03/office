export async function officeRequest(body = {}, options = {}) {
  const timeout = AbortSignal.timeout(85_000)
  const signal = options.signal ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([options.signal, timeout]) : options.signal) : timeout
  const response = await fetch('/api/office', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body), signal })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.error || 'Офис сейчас не отвечает. Попробуй ещё раз.'), { status: response.status })
  return data
}

export async function officeStatus() {
  try { const response = await fetch('/api/office', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8_000) }); if (!response.ok) return null; return await response.json() } catch { return null }
}
