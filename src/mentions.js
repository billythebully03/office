import { ALL_AGENTS } from './agents.js'

const tokenCharacter = /[\p{L}\p{N}_-]/u
const boundary = /[\s([{:;,!?]/u
const aliases = { bill: ['билл'], todd: ['тод'], patrick: ['patrik', 'патрик'], josy: ['jozy', 'джози'], ralph: ['ральф'] }

const normalize = (value) => value.toLocaleLowerCase('ru').normalize('NFC')

function keys(agent) {
  return [agent.id, agent.name, agent.called, ...(aliases[agent.id] || [])].filter(Boolean).map(normalize)
}

export function agentForMention(value) {
  const key = normalize(value.replace(/^@/, ''))
  return ALL_AGENTS.find((agent) => keys(agent).includes(key)) || null
}

export function filterMentionAgents(query = '') {
  const key = normalize(query.replace(/^@/, ''))
  if (!key) return ALL_AGENTS
  return ALL_AGENTS.filter((agent) => keys(agent).some((item) => item.includes(key)))
}

export function getMentionAtCaret(text, caret = text.length) {
  const position = Math.max(0, Math.min(text.length, caret))
  const before = text.slice(0, position)
  const start = before.lastIndexOf('@')
  if (start < 0 || (start > 0 && !boundary.test(text[start - 1]))) return null
  const query = before.slice(start + 1)
  if ([...query].some((character) => !tokenCharacter.test(character))) return null
  let end = position
  while (end < text.length && tokenCharacter.test(text[end])) end++
  return { start, end, query }
}

export function insertMentionTrigger(text, start = text.length, end = start) {
  const current = getMentionAtCaret(text, start)
  if (current && start === end && !agentForMention(current.query)) return { text, caret: start }
  return insertAtCaret(text, '@', start, end)
}

function insertAtCaret(text, handle, start, end) {
  const before = text.slice(0, start)
  const after = text.slice(end)
  const previous = before.at(-1) || ''
  const next = after[0] || ''
  const leading = previous && !/[\s([{:;,!?]/u.test(previous) ? ' ' : ''
  const trailing = next && !/[\s)\]}:;,!?]/u.test(next) ? ' ' : ''
  return { text: before + leading + handle + trailing + after, caret: start + leading.length + handle.length }
}

export function insertMessageMention(text, handle, start = text.length, end = start) {
  const current = getMentionAtCaret(text, start)
  if (current && start === end) return { text: text.slice(0, current.start) + handle + text.slice(current.end), caret: current.start + handle.length }
  return insertAtCaret(text, handle, start, end)
}

export function findMentions(text) {
  const expression = /@([\p{L}\p{N}_-]+)/gu
  return Array.from(text.matchAll(expression), (match) => ({ start: match.index, end: match.index + match[0].length, text: match[0], name: match[1] }))
    .filter((mention) => mention.start === 0 || boundary.test(text[mention.start - 1]))
}

export function findLinks(text) {
  return Array.from(String(text).matchAll(/https?:\/\/[^\s<>]+/gu), (match) => {
    let value = match[0].replace(/[.,!?;:]+$/u, '')
    for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0, -1)
    try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol)) return null } catch { return null }
    return { start: match.index, end: match.index + value.length, text: value, url: value }
  }).filter(Boolean)
}

export function replaceMention(text, mention, agent) {
  if (!mention) return { text, caret: text.length }
  const inserted = `@${agent.id}`
  return { text: text.slice(0, mention.start) + inserted + text.slice(mention.end), caret: mention.start + inserted.length }
}

export function agentAddresses(text) {
  const values = []
  for (const match of String(text || '').matchAll(/@([\p{L}\p{N}_-]+)/gu)) {
    if (match.index > 0 && !boundary.test(text[match.index - 1])) continue
    const agent = agentForMention(match[1]); if (agent) values.push({ index: match.index, end: match.index + match[0].length, agent: agent.id })
  }
  for (const match of String(text || '').matchAll(/(?:^|[.!?;,\n]\s*|\s+и\s+)(Билл|Тод|Патрик|Джози|Ральф)(?=\s*[,!:—–-]|\s+(?:найди|поищи|проверь|посмотри|добавь|запиши|вспомни|запомни|разбери|помоги|сделай|ответь))/giu)) {
    const start = match.index + match[0].length - match[1].length; const agent = agentForMention(match[1]); if (agent && !values.some((item) => item.agent === agent.id)) values.push({ index: start, end: start + match[1].length, agent: agent.id })
  }
  return values.sort((a, b) => a.index - b.index)
}

export function resolveMentionAgents(text) {
  const found = []
  for (const address of agentAddresses(text)) { const agent = ALL_AGENTS.find((item) => item.id === address.agent); if (agent && !found.some((item) => item.id === agent.id)) found.push(agent) }
  return found
}

export function resolveMentionAgent(text) { return resolveMentionAgents(text)[0] || null }
