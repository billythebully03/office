import { randomUUID } from 'node:crypto'
import { DEFAULT_TIMEZONE } from '../src/plannerConfig.js'

const OWNER = 'office-owner'
const initial = (env) => ({ profile: { timezone: env.OFFICE_TIMEZONE || DEFAULT_TIMEZONE }, onboarding: { step: 'name' }, pending: null, draft: [] })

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
  constructor(url, key, env = {}) { this.url = url.replace(/\/$/, ''); this.key = key; this.env = env }
  headers(prefer) { const headers = { apikey: this.key, 'Content-Type': 'application/json' }; if (this.key.startsWith('eyJ')) headers.Authorization = `Bearer ${this.key}`; if (prefer) headers.Prefer = prefer; return headers }
  async request(table, { query = '', method = 'GET', body, prefer } = {}) {
    let response
    try { response = await fetch(`${this.url}/rest/v1/${table}${query}`, { method, headers: this.headers(prefer), ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12_000) }) } catch (error) { throw new Error('Не удалось связаться с Supabase. Проверь проект и попробуй ещё раз.', { cause: error }) }
    if (response.status === 204 || response.status === 205) return null
    let raw
    try { raw = await response.text() } catch (error) { throw new Error('Не удалось прочитать ответ Supabase. Попробуй ещё раз.', { cause: error }) }
    if (!response.ok) { if (response.status === 404 || response.status === 400) throw new Error('Таблицы офиса не найдены. Выполни supabase/schema.sql в SQL Editor.', { cause: raw }); throw new Error('Supabase сейчас недоступен. Проверь ключ и не приостановлен ли проект.', { cause: raw }) }
    if (!raw.trim()) return null // PostgREST may return 201 with no body for return=minimal.
    try { return JSON.parse(raw) } catch (error) { throw new Error('Supabase вернул некорректный ответ. Проверь SUPABASE_URL и попробуй ещё раз.', { cause: error }) }
  }
  async workspace() { const rows = await this.request('office_workspace', { query: `?id=eq.${OWNER}&select=data` }); return rows?.[0]?.data || initial(this.env) }
  async saveWorkspace(data) { await this.request('office_workspace', { method: 'POST', query: '?on_conflict=id', body: { id: OWNER, data, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }) }
  async events() { return await this.request('office_events', { query: `?owner_id=eq.${OWNER}&active=eq.true&select=*&order=created_at.asc` }) || [] }
  async exceptions() { return await this.request('office_exceptions', { query: `?owner_id=eq.${OWNER}&select=*&order=date.desc&limit=150` }) || [] }
  async addEvents(events) { return await this.request('office_events', { method: 'POST', body: events.map((event) => ({ ...event, owner_id: OWNER })), prefer: 'return=representation' }) || [] }
  async updateEvent(id, patch) { const rows = await this.request('office_events', { method: 'PATCH', query: `?id=eq.${encodeURIComponent(id)}&owner_id=eq.${OWNER}`, body: patch, prefer: 'return=representation' }); return rows?.[0] }
  async addException(value) { const rows = await this.request('office_exceptions', { method: 'POST', query: '?on_conflict=owner_id,event_id,date', body: { ...value, owner_id: OWNER }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async memories() { return await this.request('office_memory', { query: `?owner_id=eq.${OWNER}&select=*&order=updated_at.desc&limit=60` }) || [] }
  async putMemory(key, content, category = 'fact') { const rows = await this.request('office_memory', { method: 'POST', query: '?on_conflict=owner_id,key', body: { owner_id: OWNER, key, content, category, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation' }); return rows?.[0] }
  async messages(limit = 8) { const rows = await this.request('office_messages', { query: `?owner_id=eq.${OWNER}&select=*&order=created_at.desc&limit=${limit}` }) || []; return rows.reverse() }
  async addMessage(message) { await this.request('office_messages', { method: 'POST', body: { owner_id: OWNER, role: message.role, text: message.text, agent: message.agent || null }, prefer: 'return=minimal' }) }
}

const temporary = new MemoryStore(process.env)
export function getStore(env = process.env) {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
  if (url && key) return new SupabaseStore(url, key, env)
  if (env.OFFICE_TIMEZONE && temporary.data.profile.timezone === DEFAULT_TIMEZONE) temporary.data.profile.timezone = env.OFFICE_TIMEZONE
  return temporary
}

export function persistent(env = process.env) { return Boolean(env.SUPABASE_URL && (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY)) }
