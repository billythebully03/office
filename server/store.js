import { randomUUID } from 'node:crypto'
import { DEFAULT_TIMEZONE } from '../src/plannerConfig.js'

const DEFAULT_OWNER = 'office-owner'
const initial = (env) => ({ profile: { timezone: env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE }, onboarding: { step: 'name' }, pending: null, draft: [], draftFreeDays: [], freeDays: [] })

export class MemoryStore {
  constructor(env = {}) { this.data = initial(env); this._events = []; this._exceptions = []; this._memories = []; this._messages = [] }
  async workspace() { return structuredClone(this.data) }
  async saveWorkspace(data) { this.data = structuredClone(data) }
  async events() { return structuredClone(this._events) }
  async exceptions() { return structuredClone(this._exceptions) }
  async addEvents(events) { const values = events.map((event) => ({ ...event, id: event.id || randomUUID(), active: true })); this._events.push(...values); return values }
  async updateEvent(id, patch) { const event = this._events.find((entry) => entry.id === id); if (event) Object.assign(event, patch); return event }
  async addException(value) { const previous = this._exceptions.find((item) => item.event_id === value.event_id && item.date === value.date); if (previous) return previous; const item = { ...value, id: randomUUID() }; this._exceptions.push(item); return item }
  async memories() { return structuredClone(this._memories) }
  async putMemory(key, content, category = 'fact') { const previous = this._memories.find((entry) => entry.key === key); if (previous) { previous.content = content; previous.category = category; previous.updated_at = new Date().toISOString(); return previous } const item = { id: randomUUID(), key, content, category, updated_at: new Date().toISOString() }; this._memories.push(item); return item }
  async messages(limit = 8) { return structuredClone(this._messages.slice(-limit)) }
  async addMessage(message) { this._messages.push({ ...message, id: randomUUID(), created_at: new Date().toISOString() }); if (this._messages.length > 250) this._messages.splice(0, this._messages.length - 250) }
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
  async events() { return await this.request('office_events', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&active=eq.true&select=*&order=created_at.asc` }) || [] }
  async exceptions() { return await this.request('office_exceptions', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=date.desc&limit=150` }) || [] }
  async addEvents(events) { return await this.request('office_events', { method: 'POST', body: events.map((event) => ({ ...event, owner_id: this.owner })), prefer: 'return=representation' }) || [] }
  async updateEvent(id, patch) { const rows = await this.request('office_events', { method: 'PATCH', query: `?id=eq.${encodeURIComponent(id)}&owner_id=eq.${encodeURIComponent(this.owner)}`, body: patch, prefer: 'return=representation' }); return rows?.[0] }
  async addException(value) { const rows = await this.request('office_exceptions', { method: 'POST', query: '?on_conflict=owner_id,event_id,date', body: { ...value, owner_id: this.owner }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async memories() { return await this.request('office_memory', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=updated_at.desc&limit=60` }) || [] }
  async putMemory(key, content, category = 'fact') { const rows = await this.request('office_memory', { method: 'POST', query: '?on_conflict=owner_id,key', body: { owner_id: this.owner, key, content, category, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async messages(limit = 8) { const rows = await this.request('office_messages', { query: `?owner_id=eq.${encodeURIComponent(this.owner)}&select=*&order=created_at.desc&limit=${limit}` }) || []; return rows.reverse() }
  async addMessage(message) { await this.request('office_messages', { method: 'POST', body: { owner_id: this.owner, role: message.role, text: message.text, agent: message.agent || null }, prefer: 'return=minimal' }) }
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
