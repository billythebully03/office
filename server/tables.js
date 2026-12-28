export const TABLE_LIMITS = { columns: 12, rows: 100 }

function cell(value) {
  if (value === null || value === undefined) return '—'
  const text = Array.isArray(value) ? value.map((item) => String(item ?? '')).join(', ') : typeof value === 'object' ? '' : String(value)
  return text.replace(/\s+/gu, ' ').replace(/\|/gu, '\\|').trim().slice(0, 300) || '—'
}

export function tableMarkdown(columns = [], rows = [], title = '') {
  if (!columns.length || !rows.length) return ''
  const headers = columns.map(cell)
  const body = rows.map((row) => `| ${Array.from({ length: headers.length }, (_, index) => cell(row[index])).join(' | ')} |`)
  const table = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...body].join('\n')
  const caption = String(title || '').replace(/[\r\n]/gu, ' ').trim().slice(0, 100)
  return caption ? `## ${caption}\n\n${table}` : table
}

export function renderTableTool(args = {}) {
  const columns = Array.isArray(args.columns) ? args.columns.slice(0, TABLE_LIMITS.columns) : []
  const source = Array.isArray(args.rows) ? args.rows.slice(0, TABLE_LIMITS.rows) : []
  if (!columns.length || !source.length) return { error: 'Для таблицы нужны названия колонок и хотя бы одна строка.' }
  const rows = source.map((row) => Array.isArray(row) ? row : Array.isArray(row?.cells) ? row.cells : [])
  if (rows.some((row) => row.some((value) => value && typeof value === 'object'))) return { error: 'В каждой ячейке должно быть одно значение. Раздели записи по строкам.' }
  const padded = rows.map((row) => Array.from({ length: columns.length }, (_, index) => row[index] ?? '—'))
  const table = tableMarkdown(columns, padded, args.title)
  return { table, markdown: table, columns, rows: padded, rowCount: padded.length, columnCount: columns.length }
}

export function collectToolTables(outputs = []) {
  const tables = []
  const visit = (value) => {
    if (!value || typeof value !== 'object') return
    if (typeof value.table === 'string' && value.table.includes('|') && !tables.includes(value.table)) tables.push(value.table)
    if (Array.isArray(value.results)) value.results.forEach(visit)
    if (Array.isArray(value.outputs)) value.outputs.forEach(visit)
    if (value.result && typeof value.result === 'object') visit(value.result)
  }
  outputs.forEach(visit)
  return tables
}

export function appendToolTables(text = '', outputs = []) {
  const tables = collectToolTables(outputs)
  if (!tables.length) return String(text || '')
  const lines = String(text || '').split('\n')
  const prose = []
  let inTable = false
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/u.test(line)) { inTable = true; continue }
    if (inTable && !line.trim()) { inTable = false; continue }
    inTable = false
    prose.push(line)
  }
  const captions = tables.map((table) => table.split('\n')[0]).filter((line) => /^## /u.test(line))
  const clean = prose.filter((line) => !captions.includes(line.trim())).join('\n').trim()
  return [clean, ...tables].filter(Boolean).join('\n\n')
}
