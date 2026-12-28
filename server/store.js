import { randomUUID } from 'node:crypto'
import { DEFAULT_TIMEZONE } from '../src/plannerConfig.js'

const DEFAULT_OWNER = 'office-owner'
const initial = (env) => ({ profile: { timezone: env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE }, onboarding: { step: 'name' }, pending: null, draft: [], draftFreeDays: [], freeDays: [] })

export class MemoryStore {
  constructor(env = {}) { this.data = initial(env); this._events = []; this._exceptions = []; this._memories = []; this._messages = []; this._jobs = new Map(); this._activeJob = null }
  async workspace() { return structuredClone(this.data) }
  async saveWorkspace(data) { this.data = structuredClone(data) }
  async job(id = null) { return structuredClone(id ? this._jobs.get(id) || null : this._activeJob ? this._jobs.get(this._activeJob) || null : null) }
  async saveJob(job, activate = false) { this._jobs.set(job.id, structuredClone(job)); if (activate || !this._activeJob) this._activeJob = job.id; if (this._jobs.size > 12) this._jobs.delete(this._jobs.keys().next().value); return job }
  async claimJob(id, token, until) { const job = this._jobs.get(id); if (!job || job.leaseAt && job.leaseAt > Date.now()) return false; job.leaseAt = until; job.leaseToken = token; return true }
  async events() { return structuredClone(this._events) }
  async exceptions() { return structuredClone(this._exceptions) }
  async addEvents(events) { const values = events.map((event) => ({ ...event, id: event.id || randomUUID(), active: true })); this._events.push(...values); return values }
  async updateEvent(id, patch) { const event = this._events.find((entry) => entry.id === id); if (event) Object.assign(event, patch); return event }
  async addException(value) { const previous = this._exceptions.find((item) => item.event_id === value.event_id && item.date === value.date); if (previous) return previous; const item = { ...value, id: randomUUID() }; this._exceptions.push(item); return item }
  async memories() { return structuredClone(this._memories) }
  async putMemory(key, content, category = 'fact') { const previous = this._memories.find((entry) => entry.key === key); if (previous) { previous.content = content; previous.category = category; previous.updated_at = new Date().toISOString(); return previous } const item = { id: randomUUID(), key, content, category, updated_at: new Date().toISOString() }; this._memories.push(item); return item }
  async messages(limit = 8) { return structuredClone(this._messages.slice(-limit)) }
  async addMessage(message) { if (message.id && this._messages.some((entry) => entry.id === message.id)) return; const last = this._messages.at(-1)?.created_at; const at = Math.max(Date.now(), last ? new Date(last).getTime() + 1 : 0); this._messages.push({ ...message, id: message.id || randomUUID(), created_at: new Date(at).toISOString() }); if (this._messages.length > 250) this._messages.splice(0, this._messages.length - 250) }
}

export class SupabaseStore {
  constructor(url, key, env = {}, owner = DEFAULT_OWNER) { this.url = url.replace(/\/$/, ''); this.key = key; this.env = env; this.owner = owner }
  headers(prefer) { const headers = { apikey: this.key, 'Content-Type': 'application/json' }; if (this.key.startsWith('eyJ')) headers.Authorization = `Bearer ${this.key}`; if (prefer) headers.Prefer = prefer; return headers }
  async request(table, { query = '', method = 'GET', body, prefer } = {}) {
    let response
    try { response = await fetch(`${this.url}/rest/v1/${table}${query}`, { method, headers: this.headers(prefer), ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12_000) }) } catch (error) { throw new Error('Пока не удаётся открыть офис. Попробуй ещё раз чуть позже.', { cause: error }) }
    if (response.status === 204 || response.status === 205) return null
    let raw
    try { raw = await response.text() } catch (error) { throw new Error('Пока не удалось сохранить изменения. Попробуй ещё раз.', { cause: error }) }
    if (!response.ok) throw new Error('Пока не удалось сохранить или загрузить данные. Попробуй ещё раз чуть позже.', { cause: raw })
    if (!raw.trim()) return null // PostgREST may return 201 with no body for return=minimal.
    try { return JSON.parse(raw) } catch (error) { throw new Error('Пока не удалось загрузить данные. Попробуй ещё раз чуть позже.', { cause: error }) }
  }
  async workspace() { const rows = await this.request('office_workspace', { query: `?id=eq.${encodeURIComponent(this.owner)}&select=data` }); return rows?.[0]?.data || initial(this.env) }
  async saveWorkspace(data) { await this.request('office_workspace', { method: 'POST', query: '?on_conflict=id', body: { id: this.owner, data, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }) }
  async job(id = null) { const key = id ? `office-job:${this.owner}:${id}` : `office-active:${this.owner}`; const rows = await this.request('office_workspace', { query: `?id=eq.${encodeURIComponent(key)}&select=data` }); if (id) return rows?.[0]?.data || null; const active = rows?.[0]?.data?.id; return active ? this.job(active) : null }
  async saveJob(job, activate = false) { const data = { id: `office-job:${this.owner}:${job.id}`, data: job, updated_at: new Date().toISOString() }; await this.request('office_workspace', { method: 'POST', query: '?on_conflict=id', body: data, prefer: 'resolution=merge-duplicates,return=minimal' }); if (activate) await this.request('office_workspace', { method: 'POST', query: '?on_conflict=id', body: { id: `office-active:${this.owner}`, data: { id: job.id }, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }); return job }
  async claimJob(id, token, until) { const job = await this.job(id); if (!job) return false; const key = `office-job:${this.owner}:${id}`; const condition = `(data->>leaseAt.is.null,data->>leaseAt.lte.${Date.now()})`; try { const rows = await this.request('office_workspace', { method: 'PATCH', query: `?id=eq.${encodeURIComponent(key)}&or=${encodeURIComponent(condition)}`, body: { data: { ...job, leaseAt: until, leaseToken: token }, updated_at: new Date().toISOString() }, prefer: 'return=representation' }); return Boolean(rows?.length) } catch { const latest = await this.job(id); if (!latest || latest.leaseAt && latest.leaseAt > Date.now()) return false; await this.saveJob({ ...latest, leaseAt: until, leaseToken: token }); return true } }
  async events() { return await this.request('office_events', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&active=eq.true&select=*&order=created_at.asc` }) || [] }
  async exceptions() { return await this.request('office_exceptions', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=date.desc&limit=1000` }) || [] }
  async addEvents(events) { return await this.request('office_events', { method: 'POST', body: events.map(({ id, title, date, weekday, start, end, kind, source, active }) => ({ ...(id ? { id } : {}), owner_id: this.owner, title, date: date || null, weekday: date ? null : weekday, start, end, kind: kind || 'event', source: source || 'manual', active: active !== false })), prefer: 'return=representation' }) || [] }
  async updateEvent(id, patch) { const rows = await this.request('office_events', { method: 'PATCH', query: `?id=eq.${encodeURIComponent(id)}&owner_id=eq.${encodeURIComponent(this.owner)}`, body: patch, prefer: 'return=representation' }); return rows?.[0] }
  async addException(value) { const rows = await this.request('office_exceptions', { method: 'POST', query: '?on_conflict=owner_id,event_id,date', body: { ...value, owner_id: this.owner }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async memories() { return await this.request('office_memory', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=updated_at.desc&limit=60` }) || [] }
  async putMemory(key, content, category = 'fact') { const rows = await this.request('office_memory', { method: 'POST', query: '?on_conflict=owner_id,key', body: { owner_id: this.owner, key, content, category, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async messages(limit = 8) {
    const rows = await this.request('office_messages', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=created_at.desc&limit=${limit}` }) || []
    if (rows.some((entry) => entry.role === 'agent' && !Number.isFinite(entry.duration_ms) && !Number.isFinite(entry.durationMs))) {
      try {
        const prefix = `office-duration:${this.owner}:`; const values = await this.request('office_workspace', { query: `?id=like.${encodeURIComponent(`${prefix}%`)}&select=id,data&limit=250` }) || []
        for (const entry of rows) { const value = values.find((item) => item.id === `${prefix}${entry.id}`)?.data?.durationMs; if (Number.isFinite(value)) entry.duration_ms = value }
      } catch {}
    }
    return rows.reverse()
  }
  async addMessage(message) {
    const messageId = message.id || randomUUID(); const body = { id: messageId, owner_id: this.owner, role: message.role, text: message.text, agent: message.agent || null, ...(Number.isFinite(message.durationMs) ? { duration_ms: Math.max(0, Math.round(message.durationMs)) } : {}) }
    const options = { method: 'POST', query: '?on_conflict=id', body, prefer: 'resolution=ignore-duplicates,return=minimal' }
    try { await this.request('office_messages', options) } catch (error) {
      if (!('duration_ms' in body) || !/duration_ms|PGRST204/iu.test(String(error.cause || error.message))) throw error
      const duration = body.duration_ms; delete body.duration_ms; await this.request('office_messages', options)
      try { await this.request('office_workspace', { method: 'POST', query: '?on_conflict=id', body: { id: `office-duration:${this.owner}:${messageId}`, data: { durationMs: duration }, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }) } catch {}
    }
  }
}

const temporary = new Map()
export function getStore(env = process.env, owner = DEFAULT_OWNER) {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
  if (url && key) return new SupabaseStore(url, key, env, owner)
  if (!temporary.has(owner)) {
    if (temporary.size > 500) temporary.delete(temporary.keys().next().value)
    temporary.set(owner, new MemoryStore(env))
  }
  return temporary.get(owner)
}

export function persistent(env = process.env) { return Boolean((env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL) && (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY)) }
