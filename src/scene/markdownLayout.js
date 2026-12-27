export const FONT_FAMILY = 'system-ui, -apple-system, "SF Pro Text", sans-serif'
export const TABLE_PADDING = 10
export const TABLE_LINE_HEIGHT = 20

export function isStripedTableRow(rowIndex) {
  return rowIndex > 0 && rowIndex % 2 === 1
}

export function fontFor({ bold = false, italic = false, size = 16 } = {}) {
  return `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${size}px ${FONT_FAMILY}`
}

function measure(ctx, text, style) {
  if (!text) return 0
  ctx.save()
  ctx.font = fontFor(style)
  const width = ctx.measureText(text).width
  ctx.restore()
  return width
}

function tokenise(runs) {
  const tokens = []
  let word = null
  const flush = () => { if (word) { tokens.push(word); word = null } }
  for (const run of runs) {
    for (const match of run.text.matchAll(/\s+|\S+/gu)) {
      const text = match[0]
      if (/\s/u.test(text)) {
        flush()
        if (text.includes('\n')) tokens.push({ type: 'break' })
        else tokens.push({ type: 'space' })
      } else {
        if (!word) word = { type: 'word', parts: [], text: '' }
        const last = word.parts[word.parts.length - 1]
        if (last && last.bold === run.bold && last.italic === run.italic) last.text += text
        else word.parts.push({ text, bold: run.bold, italic: run.italic })
        word.text += text
      }
    }
  }
  flush()
  return tokens
}

function wordWidth(ctx, word, size) {
  return word.parts.reduce((sum, part) => sum + measure(ctx, part.text, { ...part, size }), 0)
}

function splitWord(ctx, word, maxWidth, size) {
  const chunks = []
  let parts = []
  let width = 0
  const push = () => { if (parts.length) { chunks.push({ type: 'word', parts, text: parts.map((part) => part.text).join(''), index: word.index }); parts = []; width = 0 } }
  for (const part of word.parts) {
    for (const character of part.text) {
      const charWidth = measure(ctx, character, { ...part, size })
      if (width + charWidth > maxWidth && parts.length) push()
      const last = parts[parts.length - 1]
      if (last && last.bold === part.bold && last.italic === part.italic) last.text += character
      else parts.push({ text: character, bold: part.bold, italic: part.italic })
      width += charWidth
    }
  }
  push()
  return chunks
}

export function layoutInline(ctx, runs, maxWidth, options = {}) {
  const { size = 16, lineHeight = 24, bold = false, align = 'left', counter = { value: 0 } } = options
  const widthLimit = Math.max(1, maxWidth)
  const lines = []
  let line = { text: '', parts: [], width: 0 }
  let pendingSpace = false
  const space = measure(ctx, ' ', { size })
  const flush = () => {
    if (!line.parts.length) return
    line.x = align === 'right' ? widthLimit - line.width : align === 'center' ? (widthLimit - line.width) / 2 : 0
    line.height = lineHeight
    line.fontSize = size
    lines.push(line)
    line = { text: '', parts: [], width: 0 }
  }
  const add = (word) => {
    const width = wordWidth(ctx, word, size)
    if (line.parts.length && line.width + space + width > widthLimit) { flush(); pendingSpace = false }
    if (pendingSpace && line.parts.length) {
      line.parts.push({ text: ' ', x: line.width, width: space, bold: false, italic: false, index: null })
      line.text += ' '
      line.width += space
    }
    pendingSpace = false
    for (const part of word.parts) {
      const partWidth = measure(ctx, part.text, { ...part, size, bold: bold || part.bold })
      line.parts.push({ ...part, bold: bold || part.bold, x: line.width, width: partWidth, index: word.index })
      line.text += part.text
      line.width += partWidth
    }
  }

  for (const token of tokenise(runs)) {
    if (token.type === 'break') { flush(); pendingSpace = false; continue }
    if (token.type === 'space') { if (line.parts.length) pendingSpace = true; continue }
    token.index = counter.value++
    if (bold) token.parts = token.parts.map((part) => ({ ...part, bold: true }))
    if (wordWidth(ctx, token, size) > widthLimit) {
      if (line.parts.length) flush()
      const chunks = splitWord(ctx, token, widthLimit, size)
      for (const chunk of chunks) { add(chunk); if (chunk !== chunks[chunks.length - 1]) flush() }
    } else add(token)
  }
  flush()
  return lines
}

export function layoutTable(ctx, block, width, counter = { value: 0 }) {
  const columns = block.header.length
  const available = Math.max(1, width)
  const headers = block.header.map((cell) => cell.runs.map((run) => run.text).join('').toLowerCase())
  const dayMinimum = Math.max(124, Math.ceil(measure(ctx, 'Воскресенье', { size: 14 }) + TABLE_PADDING * 2))
  const timeMinimum = Math.max(124, Math.ceil(measure(ctx, '00:00–00:00', { size: 14 }) + TABLE_PADDING * 2))
  const minimum = headers.map((header, index) => {
    if (/день.*время|дата.*время/u.test(header)) return 160
    if (/день|дата|date|day/u.test(header)) return dayMinimum
    if (/время|час|time/u.test(header)) return timeMinimum
    if (/занят|событ|предмет|описан|event|subject/u.test(header)) return 200
    if (/примеч|репет|преподав|формат|дорог|note/u.test(header)) return 145
    const cells = [block.header[index], ...block.rows.map((row) => row[index])]
    const longest = Math.max(0, ...cells.flatMap((cell) => (cell?.runs || []).flatMap((run) => (run.text.match(/\S+/gu) || []).map((word) => measure(ctx, word, { ...run, size: 14, bold: cell === block.header[index] || run.bold })))))
    return Math.max(110, Math.ceil(longest + TABLE_PADDING * 2))
  })
  const caps = headers.map((header) => /день.*время|дата.*время/u.test(header) ? 205 : /день|дата|date|day/u.test(header) ? 165 : /время|час|time/u.test(header) ? 125 : /занят|событ|предмет|описан|event|subject/u.test(header) ? 340 : /примеч|репет|преподав|формат|дорог|note/u.test(header) ? 260 : 280)
  const preferred = Array.from({ length: columns }, (_, index) => {
    const cells = [block.header[index], ...block.rows.map((row) => row[index])]
    const natural = Math.max(minimum[index], ...cells.map((cell) => cell.runs.reduce((sum, run) => sum + measure(ctx, run.text, { ...run, size: 14, bold: cell === block.header[index] || run.bold }), 0) + TABLE_PADDING * 2))
    return Math.min(caps[index], natural)
  })
  const desired = preferred.reduce((sum, value) => sum + value, 0)
  const minimumTotal = minimum.reduce((sum, value) => sum + value, 0)
  let widths
  if (minimumTotal > available) widths = minimum
  else if (desired <= available) {
    const flexible = headers.findIndex((header) => /занят|событ|предмет|описан|event|subject/u.test(header))
    const extra = available - desired
    widths = preferred.map((value, index) => value + (flexible >= 0 ? (index === flexible ? extra : 0) : extra / columns))
  } else {
    const flexible = preferred.map((value, index) => value - minimum[index])
    const total = flexible.reduce((sum, value) => sum + value, 0)
    const excess = desired - available
    widths = preferred.map((value, index) => value - (total ? flexible[index] / total * excess : excess / columns))
  }
  const contentWidth = widths.reduce((sum, value) => sum + value, 0)
  const rows = []
  let y = 0
  const sourceRows = [block.header, ...block.rows]
  for (let rowIndex = 0; rowIndex < sourceRows.length; rowIndex++) {
    let x = 0
    const cells = sourceRows[rowIndex].map((cell, columnIndex) => {
      const columnWidth = widths[columnIndex]
      const lines = layoutInline(ctx, cell.runs, Math.max(1, columnWidth - TABLE_PADDING * 2), { size: 14, lineHeight: TABLE_LINE_HEIGHT, bold: rowIndex === 0, align: block.align[columnIndex] || 'left', counter })
      const result = { x, width: columnWidth, lines, header: rowIndex === 0 }
      x += columnWidth
      return result
    })
    const height = Math.max(rowIndex === 0 ? 36 : 34, ...cells.map((cell) => cell.lines.length * TABLE_LINE_HEIGHT + 12))
    rows.push({ y, height, cells })
    y += height
  }
  return { width: contentWidth, viewportWidth: available, scrollable: contentWidth > available + 1, height: y, columns: widths, rows }
}
