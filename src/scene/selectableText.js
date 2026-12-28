import { findMentions } from '../mentions.js'
import { isStripedTableRow } from './markdownLayout.js'

const caches = new WeakMap()

function styleWrapper(part, parent) {
  let node = parent
  if (part.bold) {
    const strong = document.createElement('strong')
    strong.className = 'markdownBold'
    node.append(strong)
    node = strong
  }
  if (part.italic) {
    const em = document.createElement('em')
    em.className = 'markdownItalic'
    node.append(em)
    node = em
  }
  return node
}

function renderLine(element, line) {
  const text = line.text
  const parts = line.parts || [{ text, bold: false, italic: false }]
  const signature = JSON.stringify(parts.map(({ text, bold, italic }) => [text, Boolean(bold), Boolean(italic)]))
  if (element.dataset.text === text && element.dataset.parts === signature) return
  const mentions = findMentions(text)
  const fragment = document.createDocumentFragment()
  let offset = 0
  for (const part of parts) {
    const wrapper = styleWrapper(part, fragment)
    let cursor = 0
    while (cursor < part.text.length) {
      const absolute = offset + cursor
      const mention = mentions.find((item) => absolute >= item.start && absolute < item.end)
      if (!mention) {
        const next = mentions.find((item) => item.start >= absolute)
        const end = next ? Math.min(part.text.length, next.start - offset) : part.text.length
        wrapper.append(document.createTextNode(part.text.slice(cursor, end)))
        cursor = end
      } else {
        const end = Math.min(part.text.length, mention.end - offset)
        const link = document.createElement('a')
        link.className = 'messageMention'
        link.href = '#'
        link.draggable = false
        link.dataset.mention = mention.text
        link.textContent = part.text.slice(cursor, end)
        wrapper.append(link)
        cursor = end
      }
    }
    offset += part.text.length
  }
  element.replaceChildren(fragment)
  element.dataset.text = text
  element.dataset.parts = signature
}

function positionLine(element, line) {
  renderLine(element, line)
  element.style.left = `${line.x}px`
  element.style.top = `${line.y}px`
  element.style.width = `${line.width}px`
  element.style.height = `${line.height}px`
  element.style.lineHeight = `${line.height}px`
  element.style.fontSize = line.fontSize ? `${line.fontSize}px` : ''
  if (line.headingLevel) { element.dataset.heading = String(line.headingLevel); element.classList.add('markdownHeading') }
  else { delete element.dataset.heading; element.classList.remove('markdownHeading') }
}

function createLine(parent, index) {
  let element = parent.children[index]
  if (!element) {
    element = document.createElement('span')
    element.className = 'selectableLine'
    parent.append(element)
  }
  return element
}

function renderTable(node, entry, onScroll) {
  node.classList.add('markdownTableText')
  node.setAttribute('role', 'table')
  node.setAttribute('aria-label', entry.scrollable ? 'Таблица, можно прокручивать по горизонтали' : 'Таблица')
  node.setAttribute('aria-colcount', String(entry.columns.length))
  node.setAttribute('aria-rowcount', String(entry.rows.length))
  node.dataset.scrollable = String(Boolean(entry.scrollable))
  node.tabIndex = entry.scrollable ? 0 : -1
  node.style.left = `${entry.x}px`
  node.style.top = `${entry.y}px`
  node.style.width = `${entry.width}px`
  node.style.height = `${entry.height + (entry.scrollable ? 6 : 0)}px`
  node._officeScrollCallback = onScroll
  if (!node._officeScrollListener) {
    node._officeScrollListener = () => node._officeScrollCallback?.(entry.id, node.scrollLeft)
    node.addEventListener('scroll', node._officeScrollListener, { passive: true })
  }
  for (let rowIndex = 0; rowIndex < entry.rows.length; rowIndex++) {
    const row = entry.rows[rowIndex]
    let rowNode = node.children[rowIndex]
    if (!rowNode) { rowNode = document.createElement('div'); rowNode.className = 'markdownTableRow'; rowNode.setAttribute('role', 'row'); node.append(rowNode) }
    rowNode.style.top = `${row.y}px`
    rowNode.style.width = `${entry.contentWidth || entry.width}px`
    rowNode.style.height = `${row.height}px`
    rowNode.dataset.striped = String(isStripedTableRow(rowIndex))
    for (let columnIndex = 0; columnIndex < row.cells.length; columnIndex++) {
      const cell = row.cells[columnIndex]
      let cellNode = rowNode.children[columnIndex]
      if (!cellNode) { cellNode = document.createElement('div'); cellNode.className = 'markdownTableCell'; rowNode.append(cellNode) }
      cellNode.setAttribute('role', cell.header ? 'columnheader' : 'cell')
      cellNode.setAttribute('aria-label', cell.lines.map((line) => line.text).join(' '))
      cellNode.dataset.row = String(rowIndex)
      cellNode.dataset.column = String(columnIndex)
      cellNode.style.left = `${cell.x}px`
      cellNode.style.width = `${cell.width}px`
      cellNode.style.height = `${row.height}px`
      for (let lineIndex = 0; lineIndex < cell.lines.length; lineIndex++) positionLine(createLine(cellNode, lineIndex), cell.lines[lineIndex])
      while (cellNode.children.length > cell.lines.length) cellNode.lastElementChild.remove()
    }
    while (rowNode.children.length > row.cells.length) rowNode.lastElementChild.remove()
  }
  while (node.children.length > entry.rows.length) node.lastElementChild.remove()
}

export function syncSelectableText(layer, entries, scrollTop, onTableScroll) {
  if (!layer) return
  layer.style.transform = `translateY(${-scrollTop}px)`
  const signature = JSON.stringify(entries)
  let cache = caches.get(layer)
  if (!cache) {
    cache = { signature: '', nodes: new Map() }
    caches.set(layer, cache)
  }
  if (signature === cache.signature) return
  cache.signature = signature
  const current = new Set()
  for (const [position, entry] of entries.entries()) {
    current.add(entry.id)
    let node = cache.nodes.get(entry.id)
    if (!node) {
      node = document.createElement('div')
      node.className = 'selectableMessage'
      node.dataset.messageId = entry.id
      node.dataset.role = entry.role
      cache.nodes.set(entry.id, node)
    }
    if (layer.children[position] !== node) layer.insertBefore(node, layer.children[position] || null)
    if (node.dataset.role !== entry.role) node.dataset.role = entry.role
    if (entry.messageId) node.dataset.messageId = entry.messageId
    if (entry.agent) node.dataset.agent = entry.agent
    if (entry.role === 'status') node.setAttribute('aria-hidden', 'true')
    else node.removeAttribute('aria-hidden')
    if (entry.role === 'duration') node.setAttribute('aria-label', `Время ответа: ${entry.lines[0]?.text || ''}`)
    else if (entry.role === 'usage') node.setAttribute('aria-label', `Использование: ${entry.lines[0]?.text || ''}`)
    else node.removeAttribute('aria-label')
    if (entry.role === 'table') {
      renderTable(node, entry, onTableScroll)
      continue
    }
    node.classList.remove('markdownTableText')
    node.removeAttribute('role')
    node.removeAttribute('aria-colcount')
    node.removeAttribute('aria-rowcount')
    const lines = node.children
    for (let index = 0; index < entry.lines.length; index++) positionLine(createLine(node, index), entry.lines[index])
    while (lines.length > entry.lines.length) lines[lines.length - 1].remove()
  }
  for (const [id, node] of cache.nodes) {
    if (!current.has(id)) {
      node.remove()
      cache.nodes.delete(id)
    }
  }
}
