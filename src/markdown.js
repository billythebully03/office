// Локальный Markdown: **жирный**, //курсив//, # заголовки, pipe-таблицы и [file:id].
// parseMarkdown возвращает блоки, которые можно менять независимо от рендерера.
import { resolveWorkspaceFile } from './workspace.js'

const MARKERS = new Set(['*', '/', '|', '\\'])

function appendRun(runs, text, bold, italic) {
  if (!text) return
  const last = runs[runs.length - 1]
  if (last && last.bold === bold && last.italic === italic) last.text += text
  else runs.push({ text, bold, italic })
}

export function parseInline(value = '') {
  const text = String(value)
  const runs = []
  let bold = false
  let italic = false
  let buffer = ''
  const flush = () => { appendRun(runs, buffer, bold, italic); buffer = '' }

  for (let index = 0; index < text.length;) {
    const character = text[index]
    if (character === '\\' && MARKERS.has(text[index + 1])) {
      buffer += text[index + 1]
      index += 2
      continue
    }
    if (character === '*' && text[index + 1] === '*') {
      flush()
      bold = !bold
      index += text.startsWith('****', index) ? 4 : 2
      continue
    }
    if (character === '/' && text[index + 1] === '/' && text[index - 1] !== ':' && (italic || index === 0 || !/[\p{L}\p{N}_]/u.test(text[index - 1]))) {
      flush()
      italic = !italic
      index += text.startsWith('////', index) ? 4 : 2
      continue
    }
    buffer += character
    index++
  }
  flush()
  return runs
}

export function plainInline(value = '') {
  return parseInline(value).map((run) => run.text).join('')
}

export function splitTableRow(line) {
  const value = String(line).trim()
  const cells = []
  let current = ''
  let escaped = false
  for (const character of value) {
    if (character === '|' && !escaped) {
      cells.push(current.trim())
      current = ''
    } else current += character
    if (character === '\\' && !escaped) escaped = true
    else escaped = false
  }
  cells.push(current.trim())
  if (value.startsWith('|')) cells.shift()
  if (value.endsWith('|') && !value.endsWith('\\|')) cells.pop()
  return cells
}

function separator(line) {
  const cells = splitTableRow(line)
  if (cells.length < 2 || !cells.every((cell) => /^:?-{3,}:?$/.test(cell))) return null
  return cells.map((cell) => cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left')
}

function tableAt(lines, start) {
  const header = splitTableRow(lines[start] || '')
  if (header.length < 2 || !String(lines[start]).includes('|')) return null
  const alignment = separator(lines[start + 1] || '')
  let end = start + 1
  if (alignment) end++
  else if (!String(lines[start + 1] || '').includes('|') || splitTableRow(lines[start + 1]).length !== header.length) return null
  while (end < lines.length && String(lines[end]).trim() && String(lines[end]).includes('|')) end++
  if (!alignment && end < start + 2) return null
  const rawRows = lines.slice(start + (alignment ? 2 : 1), end).map(splitTableRow)
  const columns = Math.max(header.length, alignment?.length || 0, ...rawRows.map((row) => row.length))
  const normalize = (row) => Array.from({ length: columns }, (_, index) => row[index] || '')
  return {
    end,
    block: {
      type: 'table',
      align: Array.from({ length: columns }, (_, index) => alignment?.[index] || 'left'),
      header: normalize(header).map((text) => ({ text, runs: parseInline(text) })),
      rows: rawRows.map((row) => normalize(row).map((text) => ({ text, runs: parseInline(text) }))),
    },
  }
}

export function fileAt(line) {
  const match = String(line).trim().match(/^(?:!?\[file:([^\]]+)\]|\{\{file:([^}]+)\}\})$/i)
  if (!match) return null
  const parts = (match[1] || match[2]).split('|').map((part) => part.trim())
  const id = parts.shift()
  if (!id) return null
  const block = { type: 'file', id }
  if (parts[0]) block.name = parts[0]
  if (parts[1]) block.extension = parts[1].replace(/^\./, '')
  return block
}

function unfinishedFile(line) {
  return /^\s*(?:!?\[file:|\{\{file:)/i.test(line) && !line.includes(']') && !line.includes('}')
}

function commentAt(lines, start) {
  const line = lines[start]
  if (/^\s*>/.test(line)) {
    let end = start
    const parts = []
    while (end < lines.length && /^\s*>/.test(lines[end])) parts.push(lines[end++].replace(/^\s*>\s?/, ''))
    return { end, block: { type: 'comment', text: parts.join('\n'), runs: parseInline(parts.join('\n')) } }
  }
  if (/^\s*<!--/.test(line)) {
    let end = start
    const parts = []
    let closed = false
    while (end < lines.length) {
      const value = lines[end++].replace(/^\s*<!--\s?/, '').replace(/\s*-->\s*$/, '')
      parts.push(value)
      if (/-->/.test(lines[end - 1])) { closed = true; break }
    }
    if (!closed) return null
    return { end, block: { type: 'comment', text: parts.join('\n'), runs: parseInline(parts.join('\n')) } }
  }
  return null
}

function fileText(block, files) {
  return resolveWorkspaceFile(block, files)?.name || block.name || block.id
}

export function parseMarkdown(value = '', { comments = false } = {}) {
  const lines = String(value).replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let paragraph = []
  const flush = () => {
    if (!paragraph.length) return
    const text = paragraph.join('\n')
    blocks.push({ type: 'paragraph', text, runs: parseInline(text) })
    paragraph = []
  }

  for (let index = 0; index < lines.length;) {
    const line = lines[index]
    if (!line.trim()) { flush(); index++; continue }
    const file = fileAt(line)
    if (file) { flush(); blocks.push(file); index++; continue }
    if (unfinishedFile(line)) { flush(); index++; continue }
    if (comments) {
      const comment = commentAt(lines, index)
      if (comment) { flush(); blocks.push(comment.block); index = comment.end; continue }
    }
    const table = tableAt(lines, index)
    if (table) { flush(); blocks.push(table.block); index = table.end; continue }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/u)
    if (heading) {
      flush()
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2], runs: parseInline(heading[2]) })
      index++
      continue
    }
    paragraph.push(line)
    index++
  }
  flush()
  return blocks
}

export function markdownText(value = '', files = {}) {
  const blocks = typeof value === 'string' ? parseMarkdown(value) : value
  return blocks.map((block) => {
    if (block.type === 'file') return fileText(block, files)
    if (block.type === 'table') return [block.header, ...block.rows].map((row) => row.map((cell) => cell.runs.map((run) => run.text).join('')).join(' | ')).join('\n')
    return block.runs.map((run) => run.text).join('')
  }).join('\n\n')
}

export function markdownWords(value = '', files = {}) {
  const blocks = typeof value === 'string' ? parseMarkdown(value) : value
  return blocks.flatMap((block) => {
    if (block.type === 'file') return fileText(block, files).match(/\S+/gu) || []
    if (block.type === 'table') return [block.header, ...block.rows].flatMap((row) => row.flatMap((cell) => (cell.runs.map((run) => run.text).join('').match(/\S+/gu) || [])))
    return block.runs.map((run) => run.text).join('').match(/\S+/gu) || []
  })
}

function splitWords(text, count) {
  const chunks = []
  let current = ''
  let words = 0
  for (const token of text.match(/\s+|\S+/gu) || []) {
    if (/\S/u.test(token)) {
      if (words >= count) { chunks.push(current); current = ''; words = 0 }
      words++
    }
    current += token
  }
  if (current) chunks.push(current)
  return chunks
}

export function streamMarkdown(value = '', wordsPerTick = 2) {
  const lines = String(value).replace(/\r\n?/g, '\n').split('\n')
  const chunks = []
  let pending = ''
  const flush = () => { if (pending) chunks.push(...splitWords(pending, wordsPerTick)); pending = '' }
  for (let index = 0; index < lines.length;) {
    if (fileAt(lines[index])) {
      flush()
      chunks.push(lines[index] + (index < lines.length - 1 ? '\n' : ''))
      index++
      continue
    }
    const table = tableAt(lines, index)
    if (table) {
      flush()
      chunks.push(lines.slice(index, table.end).join('\n') + (table.end < lines.length ? '\n' : ''))
      index = table.end
      continue
    }
    if (/^\s{0,3}#{1,6}\s+/.test(lines[index])) {
      flush()
      chunks.push(lines[index] + (index < lines.length - 1 ? '\n' : ''))
      index++
      continue
    }
    pending += lines[index] + (index < lines.length - 1 ? '\n' : '')
    index++
  }
  flush()
  return chunks
}
