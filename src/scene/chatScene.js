// Отрисовка чата на canvas. Стекло берёт из него фон и преломляет текст и пузыри.
// Прокрутку делает приложение (scrollY), поэтому canvas и контент всегда синхронны.
import { ProgressiveBlur } from './progressiveBlur.js'
import { ALL_AGENTS, USER_BUBBLE_COLOR, activeActivity, activityOpacity, callingShimmer } from '../agents.js'
import { findLinks, findMentions } from '../mentions.js'
import { parseInline, parseMarkdown } from '../markdown.js'
import { formatResponseTime } from '../responseTime.js'
import { formatUsage } from '../usage.js'
import { fontFor, isStripedTableRow, layoutInline, layoutTable, TABLE_LINE_HEIGHT, TABLE_PADDING } from './markdownLayout.js'
import { syncSelectableText } from './selectableText.js'
import { formHeight } from '../plannerUi.js'

export { ZONE_PX } from './progressiveBlur.js'

const BG = '#1c1c1e'
const FONT = '16px system-ui, -apple-system, "SF Pro Text", sans-serif'
const TIME_FONT = '12px system-ui, -apple-system, "SF Pro Text", sans-serif'
const USAGE_FONT = '11px system-ui, -apple-system, "SF Pro Text", sans-serif'
const LH_TIME = 16
const TABLE_BG = '#252528'
const TABLE_HEADER = '#3a3a40'
const TABLE_BORDER = '#45454c'
const TABLE_STRIPE = 'rgba(0,0,0,0.13)'
const TABLE_TEXT = '#d8d8dd'
const TABLE_HEADER_TEXT = '#ededf0'
const LH_USER = 22.4
const LH_AGENT = 24
const GAP = 16
const PAD_TOP = 126
const PAD_BOTTOM = 150
const MAX_W = 680
const FADE_MS = 450
const ACTION = 32 // зона нажатия
const ICON = 16 // размер иконки (чуть мельче прежнего 18)
const ACTION_GAP = 4

// Запасные векторные иконки Lucide (ThumbsUp, Copy, SquareArrowUp), viewBox 24.
// Используются, пока в public/ нет соответствующих PNG.
const ICONS = {
  like: [
    { path: 'M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88' },
    { path: 'M7 10v12' },
  ],
  copy: [
    { rect: [8, 8, 14, 14, 2] },
    { path: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' },
  ],
  share: [
    { rect: [3, 3, 18, 18, 2] },
    { path: 'm16 12-4-4-4 4' },
    { path: 'M12 16V8' },
  ],
}

const path2dCache = new Map()
function getPath(d) {
  if (!path2dCache.has(d)) path2dCache.set(d, new Path2D(d))
  return path2dCache.get(d)
}

function drawVectorIcon(ctx, name, cx, cy, color, filled) {
  ctx.save()
  const k = ICON / 24
  ctx.translate(cx - ICON / 2, cy - ICON / 2)
  ctx.scale(k, k)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 1.8
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of ICONS[name]) {
    if (s.rect) {
      const [x, y, w, h, r] = s.rect
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, r)
      if (filled) ctx.fill()
      ctx.stroke()
    } else {
      const p = getPath(s.path)
      if (filled) ctx.fill(p)
      ctx.stroke(p)
    }
  }
  ctx.restore()
}

const easeOut = (p) => 1 - Math.pow(1 - Math.min(Math.max(p, 0), 1), 3)

function drawMentions(ctx, line, x, y, now, times = [], fade = false) {
  for (const mention of [...findMentions(line.text), ...findLinks(line.text)]) {
    let offset = 0
    for (const part of line.parts || []) {
      const start = Math.max(mention.start, offset)
      const end = Math.min(mention.end, offset + part.text.length)
      if (end > start) {
        ctx.save()
        ctx.font = fontFor({ ...part, size: line.fontSize || 16 })
        if (fade && part.index !== null && part.index !== undefined && times[part.index] !== undefined) ctx.globalAlpha *= easeOut((now - times[part.index]) / FADE_MS)
        const from = x + (line.x || 0) + part.x + ctx.measureText(part.text.slice(0, start - offset)).width
        const width = ctx.measureText(part.text.slice(start - offset, end - offset)).width
        ctx.strokeStyle = 'rgba(255,255,255,0.68)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(from, y + (line.fontSize || 16) * 0.5)
        ctx.lineTo(from + width, y + (line.fontSize || 16) * 0.5)
        ctx.stroke()
        ctx.restore()
      }
      offset += part.text.length
    }
  }
}

function drawLine(ctx, line, x, y, now, times = [], color = '#ffffff', fade = true) {
  const baseline = y + line.height / 2
  for (const part of line.parts || []) {
    ctx.save()
    ctx.font = fontFor({ ...part, size: line.fontSize || 16 })
    ctx.fillStyle = color
    if (fade && part.index !== null && part.index !== undefined && times[part.index] !== undefined) ctx.globalAlpha *= easeOut((now - times[part.index]) / FADE_MS)
    ctx.fillText(part.text, x + (line.x || 0) + part.x, baseline)
    ctx.restore()
  }
  drawMentions(ctx, line, x, baseline, now, times, fade)
}

function drawTable(ctx, table, x, y, now, times, firstWord, scrollLeft = 0) {
  const opacity = times[firstWord] === undefined ? 1 : easeOut((now - times[firstWord]) / FADE_MS)
  const viewport = table.viewportWidth ?? table.width
  const maxScroll = Math.max(0, table.width - viewport)
  const offset = Math.min(Math.max(scrollLeft, 0), maxScroll)
  ctx.save()
  ctx.globalAlpha *= opacity
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, viewport, table.height); ctx.clip(); ctx.translate(-offset, 0)
  ctx.beginPath()
  ctx.roundRect(x, y, table.width, table.height, 10)
  ctx.fillStyle = TABLE_BG
  ctx.fill()
  ctx.save()
  ctx.clip()
  for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex++) {
    const row = table.rows[rowIndex]
    if (rowIndex === 0 || isStripedTableRow(rowIndex)) {
      ctx.fillStyle = rowIndex === 0 ? TABLE_HEADER : TABLE_STRIPE
      ctx.fillRect(x, y + row.y, table.width, row.height)
    }
  }
  ctx.restore()
  ctx.strokeStyle = TABLE_BORDER
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x + 0.5, y + 0.5, table.width - 1, table.height - 1, 9.5)
  ctx.stroke()
  for (let index = 1; index < table.columns.length; index++) {
    const columnX = table.columns.slice(0, index).reduce((sum, value) => sum + value, 0)
    ctx.beginPath(); ctx.moveTo(x + columnX, y); ctx.lineTo(x + columnX, y + table.height); ctx.stroke()
  }
  for (let index = 1; index < table.rows.length; index++) {
    const rowY = table.rows[index].y
    ctx.beginPath(); ctx.moveTo(x, y + rowY); ctx.lineTo(x + table.width, y + rowY); ctx.stroke()
  }
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const offsetY = (row.height - cell.lines.length * TABLE_LINE_HEIGHT) / 2
      for (let index = 0; index < cell.lines.length; index++) drawLine(ctx, cell.lines[index], x + cell.x + TABLE_PADDING, y + row.y + offsetY + index * TABLE_LINE_HEIGHT, now, [], cell.header ? TABLE_HEADER_TEXT : TABLE_TEXT, false)
    }
  }
  ctx.restore()
  if (maxScroll && offset < maxScroll - 1) {
    const fade = ctx.createLinearGradient(x + viewport - 18, 0, x + viewport, 0)
    fade.addColorStop(0, 'rgba(28,28,30,0)'); fade.addColorStop(1, 'rgba(28,28,30,0.72)')
    ctx.fillStyle = fade; ctx.fillRect(x + viewport - 18, y + 1, 18, table.height - 2)
  }
  ctx.restore()
}

export class ChatScene {
  constructor(canvas) {
    this.scene = canvas
    this.sctx = canvas.getContext('2d')
    this.content = document.createElement('canvas')
    this.content.width = canvas.width
    this.content.height = canvas.height
    this.cctx = this.content.getContext('2d')
    this.hitboxes = []
    this.markdownCache = new Map()
    this.contentH = 0
    this.icons = {} // {like, copy, share}: Image из public/*.png (могут не загрузиться)
    this.statusImage = null
    this.statusImages = {}
    this.textEntries = []
    this.formEntries = []
    this.formSignature = '[]'
    this.tableScroll = new Map()
    this.onTableScroll = (id, left) => { if (this.tableScroll.get(id) !== left) { this.tableScroll.set(id, left); this.invalidate() } }
    this.motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    this.tintCache = new Map()
    this.blur = new ProgressiveBlur(this.content)
    this.dirty = true
    this.wasAnimating = false
    this.lastScroll = null
    this.lastMessages = null
    this.lastSignature = null
    this.scene.sceneVersion = 0
  }

  invalidate() {
    this.dirty = true
  }

  resize(width, height, dpr) {
    const w = Math.max(1, Math.round(width * dpr))
    const h = Math.max(1, Math.round(height * dpr))
    if (this.scene.width !== w || this.scene.height !== h) {
      this.scene.width = this.content.width = w
      this.scene.height = this.content.height = h
      this.dirty = true
    }
    this.blur.resize(w, h)
  }

  dispose() {
    this.blur.dispose()
  }

  // PNG-иконка перекрашивается в нужный цвет (source-in), кэш по имени и цвету
  tinted(kind, img, color) {
    const key = `${kind}|${color}`
    if (!this.tintCache.has(key)) {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const x = c.getContext('2d')
      x.drawImage(img, 0, 0)
      x.globalCompositeOperation = 'source-in'
      x.fillStyle = color
      x.fillRect(0, 0, c.width, c.height)
      this.tintCache.set(key, c)
    }
    return this.tintCache.get(key)
  }

  drawIcon(ctx, kind, cx, cy, color, filled) {
    const img = this.icons[kind]
    if (img && img.naturalWidth > 0) {
      const ratio = img.naturalWidth / img.naturalHeight
      const width = Math.min(ICON, ICON * ratio)
      const height = width / ratio
      ctx.drawImage(this.tinted(kind, img, color), cx - width / 2, cy - height / 2, width, height)
    } else {
      drawVectorIcon(ctx, kind, cx, cy, color, filled)
    }
  }

  drawActivity(cctx, activity, now, x, y) {
    if (!activity) return 0
    const elapsed = now - activity.startedAt
    const opacity = activityOpacity(elapsed, activity.duration, activity.fade, this.motion?.matches)
    if (!opacity) return 0
    const size = 20
    const image = this.statusImages[activity.image] || this.statusImages[activity.kind] || (activity.kind === 'calling' ? this.statusImage : null)
    if (image?.naturalWidth > 0) {
      const ratio = image.naturalWidth / image.naturalHeight
      const width = Math.min(size, size * ratio)
      const height = width / ratio
      cctx.globalAlpha = opacity * 0.78
      cctx.drawImage(image, x, y + LH_AGENT / 2 - height / 2, width, height)
    }
    const textX = x + size + 6
    const textWidth = cctx.measureText(activity.text).width
    const gradient = cctx.createLinearGradient(textX, 0, textX + textWidth, 0)
    const base = 'rgba(255,255,255,0.43)'
    const shine = 'rgba(255,255,255,0.78)'
    gradient.addColorStop(0, base)
    if (!this.motion?.matches) {
      const center = -0.3 + callingShimmer(elapsed) * 1.6
      const left = Math.max(0, center - 0.25)
      const right = Math.min(1, center + 0.25)
      if (left < right) {
        if (left > 0) gradient.addColorStop(left, base)
        const peak = Math.max(left, Math.min(right, center))
        if (peak > left && peak < right) gradient.addColorStop(peak, shine)
        if (right < 1) gradient.addColorStop(right, base)
      }
    }
    gradient.addColorStop(1, base)
    cctx.globalAlpha = opacity
    cctx.fillStyle = gradient
    cctx.fillText(activity.text, textX, y + LH_AGENT / 2)
    cctx.globalAlpha = 1
    return opacity
  }

  drawAuthor(ctx, agentId, x, y) {
    const agent = ALL_AGENTS.find((entry) => entry.id === agentId)
    if (!agent) return null
    const image = this.statusImages[agent.image]
    if (image?.naturalWidth) { const ratio = image.naturalWidth / image.naturalHeight; const width = Math.min(20, 20 * ratio); const height = width / ratio; ctx.drawImage(image, x, y + (22 - height) / 2, width, height) }
    ctx.save(); ctx.font = '12px system-ui, -apple-system, "SF Pro Text", sans-serif'; ctx.fillStyle = '#a1a1a6'; ctx.fillText(agent.name, x + 26, y + 11); ctx.restore()
    return { text: agent.name, x: x + 26, y, width: ctx.measureText(agent.name).width + 8, height: 22, fontSize: 12 }
  }

  syncText(layer, scrollTop) {
    syncSelectableText(layer, this.textEntries, scrollTop, this.onTableScroll)
  }

  blocks(message) {
    const raw = message.markdown || message.text || message.words?.map((word) => word.w).join(' ') || ''
    if (!this.markdownCache.has(raw)) {
      if (this.markdownCache.size > 100) this.markdownCache.clear()
      this.markdownCache.set(raw, parseMarkdown(raw))
    }
    return this.markdownCache.get(raw)
  }

  // messages: [{id, role:'user', text}] | [{id, role:'agent', words:[{w,t}], liked, calling, activities}]
  paint({ now, scrollTop, messages, width, height, dpr = 1, topBlurEdge = 0, bottomBlurStart, bottomBlurEnd, usageVisible = false, dim = false }) {
    this.resize(width, height, dpr)
    const { content, cctx, scene, sctx } = this
    const signature = `${usageVisible ? 1 : 0}:${dim ? 1 : 0}:` + messages.map((m) => m.role === 'user' ? `${m.text}` : `${m.agent || ''}:${m.markdown || ''}:${m.words.length}:${m.liked ? 1 : 0}:${m.showActions === false ? 0 : 1}:${m.durationMs ?? ''}:${m.usage?.tokens ?? ''}:${m.usage?.requests ?? ''}:${m.calling?.text || ''}:${m.calling?.startedAt || ''}:${m.activities?.map((activity) => `${activity.kind}:${activity.text}:${activity.image}:${activity.startedAt}:${activity.duration}`).join(',') || ''}:${JSON.stringify(m.form || null)}`).join('|')
    const animating = messages.some((m) => {
      if (m.role === 'user') return false
      const last = m.words[m.words.length - 1]
      return (last && now - last.t < FADE_MS) || Boolean(activeActivity(m, now))
    })
    if (!this.dirty && width === this.lastWidth && height === this.lastHeight && dpr === this.lastDpr && topBlurEdge === this.lastTopBlurEdge && bottomBlurStart === this.lastBottomBlurStart && bottomBlurEnd === this.lastBottomBlurEnd && scrollTop === this.lastScroll && messages === this.lastMessages && signature === this.lastSignature && !animating && !this.wasAnimating) {
      return this.contentH
    }
    this.lastWidth = width
    this.lastHeight = height
    this.lastDpr = dpr
    this.lastTopBlurEdge = topBlurEdge
    this.lastBottomBlurStart = bottomBlurStart
    this.lastBottomBlurEnd = bottomBlurEnd
    this.dirty = false
    this.lastScroll = scrollTop
    this.lastMessages = messages
    this.lastSignature = signature
    this.wasAnimating = animating

    cctx.setTransform(1, 0, 0, 1, 0, 0)
    cctx.fillStyle = BG
    cctx.fillRect(0, 0, content.width, content.height)
    cctx.setTransform(dpr, 0, 0, dpr, 0, -scrollTop * dpr)
    cctx.font = FONT
    cctx.textBaseline = 'middle'
    cctx.textAlign = 'left'

    const cw = Math.min(MAX_W, width)
    const x0 = (width - cw) / 2 + 16
    const tw = cw - 32
    const xR = x0 + tw

    let y = PAD_TOP
    this.hitboxes = []
    this.textEntries = []
    this.formEntries = []

    for (const m of messages) {
      if (m.role === 'user') {
        const lines = layoutInline(cctx, parseInline(m.text), tw * 0.8 - 32, { size: 16, lineHeight: LH_USER })
        const bw = Math.max(0, ...lines.map((line) => line.width)) + 32
        const bh = Math.max(1, lines.length) * LH_USER + 20
        const bx = xR - bw
        cctx.fillStyle = USER_BUBBLE_COLOR
        cctx.beginPath()
        // порядок углов: верхний-левый, верхний-правый, нижний-правый, нижний-левый
        cctx.roundRect(bx, y, bw, bh, [22, 22, 0, 22])
        cctx.fill()
        this.textEntries.push({ id: m.id, role: 'user', lines: lines.map((line, index) => ({ ...line, x: bx + 16 + line.x, y: y + 10 + LH_USER * index })) })
        lines.forEach((line, index) => drawLine(cctx, line, bx + 16, y + 10 + LH_USER * index, now, [], '#ffffff', false))
        y += bh + GAP
      } else {
        const activity = activeActivity(m, now)
        const statusOpacity = this.drawActivity(cctx, activity, now, x0, y)
        if (activity && statusOpacity) this.textEntries.push({ id: `${m.id}-status`, role: 'status', lines: [{ text: activity.text, x: x0 + 26, y, width: cctx.measureText(activity.text).width, height: LH_AGENT }] })
        if (!activity && m.agent && (m.markdown || m.text)) { const author = this.drawAuthor(cctx, m.agent, x0, y); if (author) { this.textEntries.push({ id: `${m.id}-author`, role: 'author', agent: m.agent, lines: [author] }); y += 28 } }
        const blocks = this.blocks(m)
        const times = m.words.map((word) => word.t)
        const counter = { value: 0 }
        let blockIndex = 0
        for (const block of blocks) {
          if (block.type === 'table') {
            if (blockIndex) y += 10
            const firstWord = counter.value
            const table = layoutTable(cctx, block, tw, counter)
            const tableId = `${m.id}-table-${blockIndex}`
            const maxScroll = Math.max(0, table.width - table.viewportWidth)
            const scrollLeft = Math.min(this.tableScroll.get(tableId) || 0, maxScroll)
            if (scrollLeft !== (this.tableScroll.get(tableId) || 0)) this.tableScroll.set(tableId, scrollLeft)
            drawTable(cctx, table, x0, y, now, times, firstWord, scrollLeft)
            this.textEntries.push({ id: tableId, messageId: m.id, role: 'table', x: x0, y, width: table.viewportWidth, contentWidth: table.width, scrollable: table.scrollable, height: table.height, columns: table.columns, rows: table.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, lines: cell.lines.map((line, index) => ({ ...line, x: TABLE_PADDING + line.x, y: (row.height - cell.lines.length * TABLE_LINE_HEIGHT) / 2 + index * TABLE_LINE_HEIGHT })) })) })) })
            y += table.height
          } else {
            if (blockIndex) y += block.type === 'heading' ? 10 : 12
            const heading = block.type === 'heading'
            const size = heading ? (block.level === 1 ? 18 : block.level === 2 ? 17 : 16) : 16
            const lineHeight = heading ? size + 8 : LH_AGENT
            const lines = layoutInline(cctx, block.runs, tw, { size, lineHeight, bold: heading, counter })
            const entryId = blockIndex === 0 ? m.id : `${m.id}-block-${blockIndex}`
            if (lines.length) this.textEntries.push({ id: entryId, messageId: m.id, role: 'agent', lines: lines.map((line, index) => ({ ...line, headingLevel: heading ? block.level : undefined, x: x0 + line.x, y: y + lineHeight * index })) })
            lines.forEach((line, index) => drawLine(cctx, line, x0, y + lineHeight * index, now, times, '#ffffff', true))
            y += lines.length * lineHeight
          }
          blockIndex++
        }
        if (!blocks.length && (statusOpacity || activity || m.calling || m.activities?.length)) y += LH_AGENT

        if (m.form) {
          const height = formHeight(m.form, tw)
          y += 12
          this.formEntries.push({ id: `${m.id}-form`, messageId: m.id, form: m.form, x: x0, y, width: tw, height })
          y += height
        }
        if (m.words.length && m.showActions !== false) {
          y += 8
          const actions = ['like', 'copy', 'share'].map((kind, idx) => ({ kind, x: idx * (ACTION + ACTION_GAP), width: ACTION, height: ACTION }))
          this.textEntries.push({ id: `${m.id}-actions`, messageId: m.id, role: 'actions', x: x0, y, width: actions.length * ACTION + (actions.length - 1) * ACTION_GAP, height: ACTION, actions, liked: Boolean(m.liked) })
          actions.forEach((action) => {
            const bx = x0 + action.x
            const liked = action.kind === 'like' && m.liked
            this.hitboxes.push({ id: m.id, kind: action.kind, x: bx, y, w: ACTION, h: ACTION })
            this.drawIcon(cctx, action.kind, bx + ACTION / 2, y + ACTION / 2, liked ? '#ffffff' : '#8e8e93', liked)
          })
          if (m.durationMs !== undefined) {
            const text = formatResponseTime(m.durationMs)
            cctx.save()
            cctx.font = TIME_FONT
            cctx.textAlign = 'right'
            cctx.fillStyle = '#8e8e93'
            const width = cctx.measureText(text).width
            cctx.fillText(text, xR, y + ACTION / 2)
            cctx.restore()
            this.textEntries.push({ id: `${m.id}-duration`, messageId: m.id, role: 'duration', lines: [{ text, x: xR - width, y: y + (ACTION - LH_TIME) / 2, width, height: LH_TIME, fontSize: 12 }] })
            if (usageVisible) {
              const usage = formatUsage(m.usage)
              cctx.save()
              cctx.font = USAGE_FONT
              cctx.textAlign = 'right'
              cctx.fillStyle = '#8e8e93'
              const usageWidth = cctx.measureText(usage).width
              const usageX = xR - width - 10
              cctx.fillText(usage, usageX, y + ACTION / 2)
              cctx.restore()
              this.textEntries.push({ id: `${m.id}-usage`, messageId: m.id, role: 'usage', lines: [{ text: usage, x: usageX - usageWidth, y: y + (ACTION - LH_TIME) / 2, width: usageWidth, height: LH_TIME, fontSize: 11 }] })
            }
          }
          y += ACTION
        }
        y += GAP
      }
    }

    this.contentH = y + PAD_BOTTOM
    this.formSignature = JSON.stringify(this.formEntries)

    // В центре остаётся исходная чёткость; к краям Gaussian blur нарастает непрерывно.
    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.globalAlpha = 1
    sctx.drawImage(content, 0, 0)
    if (dim) { sctx.fillStyle = 'rgba(0,0,0,0.82)'; sctx.fillRect(0, 0, content.width, content.height) }
    this.blur.apply(sctx, dpr, { topEdge: topBlurEdge, bottomStart: bottomBlurStart, bottomEnd: bottomBlurEnd })
    scene.sceneVersion++

    return this.contentH
  }
}
