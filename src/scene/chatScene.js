// Отрисовка чата на canvas. Стекло берёт из него фон и преломляет текст и пузыри.
// Прокрутку делает приложение (scrollY), поэтому canvas и контент всегда синхронны.
import { ProgressiveBlur } from './progressiveBlur.js'
import { activeActivity, activityOpacity, callingShimmer } from '../agents.js'

export { ZONE_PX } from './progressiveBlur.js'

const BG = '#1c1c1e'
const FONT = '16px system-ui, -apple-system, "SF Pro Text", sans-serif'
const LH_USER = 22.4
const LH_AGENT = 24
const GAP = 18
const PAD_TOP = 150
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

// Разбивает слова на строки по ширине. Возвращает строки с x-смещением каждого слова.
function wrap(ctx, items, maxW) {
  const space = ctx.measureText(' ').width
  const lines = []
  let cur = { items: [], width: 0 }
  for (const it of items) {
    const iw = ctx.measureText(it.w).width
    let add = cur.items.length ? space : 0
    if (cur.items.length && cur.width + add + iw > maxW) {
      lines.push(cur)
      cur = { items: [], width: 0 }
      add = 0
    }
    cur.items.push({ ...it, x: cur.width + add })
    cur.width += add + iw
  }
  if (cur.items.length) lines.push(cur)
  return lines
}

const easeOut = (p) => 1 - Math.pow(1 - Math.min(Math.max(p, 0), 1), 3)

export class ChatScene {
  constructor(canvas) {
    this.scene = canvas
    this.sctx = canvas.getContext('2d')
    this.content = document.createElement('canvas')
    this.content.width = canvas.width
    this.content.height = canvas.height
    this.cctx = this.content.getContext('2d')
    this.hitboxes = []
    this.contentH = 0
    this.icons = {} // {like, copy, share}: Image из public/*.png (могут не загрузиться)
    this.statusImage = null
    this.statusImages = {}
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
    const size = 17
    const image = this.statusImages[activity.kind] || (activity.kind === 'calling' ? this.statusImage : null)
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

  // messages: [{id, role:'user', text}] | [{id, role:'agent', words:[{w,t}], liked, calling, activities}]
  paint({ now, scrollTop, messages, width, height, dpr = 1, topBlurEdge = 0, bottomBlurStart, bottomBlurEnd }) {
    this.resize(width, height, dpr)
    const { content, cctx, scene, sctx } = this
    const signature = messages.map((m) => m.role === 'user' ? m.text : `${m.words.length}:${m.liked ? 1 : 0}:${m.calling?.text || ''}:${m.calling?.startedAt || ''}:${m.activities?.map((activity) => `${activity.kind}:${activity.text}:${activity.startedAt}:${activity.duration}`).join(',') || ''}`).join('|')
    const animating = messages.some((m) => {
      if (m.role !== 'agent') return false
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

    for (const m of messages) {
      if (m.role === 'user') {
        const words = m.text.split(/\s+/).filter(Boolean).map((w) => ({ w }))
        const lines = wrap(cctx, words, tw * 0.8 - 32)
        const bw = Math.max(0, ...lines.map((l) => l.width)) + 32
        const bh = lines.length * LH_USER + 20
        const bx = xR - bw
        cctx.fillStyle = '#2c2c2e'
        cctx.beginPath()
        // порядок углов: верхний-левый, верхний-правый, нижний-правый, нижний-левый
        cctx.roundRect(bx, y, bw, bh, [22, 22, 0, 22])
        cctx.fill()
        cctx.fillStyle = '#ffffff'
        lines.forEach((l, i) => {
          const ly = y + 10 + LH_USER * i + LH_USER / 2
          for (const it of l.items) cctx.fillText(it.w, bx + 16 + it.x, ly)
        })
        y += bh + GAP
      } else {
        const lines = wrap(cctx, m.words, tw)
        const activity = activeActivity(m, now)
        const statusOpacity = this.drawActivity(cctx, activity, now, x0, y)
        lines.forEach((l, i) => {
          const ly = y + LH_AGENT * i + LH_AGENT / 2
          for (const it of l.items) {
            cctx.globalAlpha = easeOut((now - it.t) / FADE_MS)
            cctx.fillStyle = '#ffffff'
            cctx.fillText(it.w, x0 + it.x, ly)
          }
        })
        cctx.globalAlpha = 1
        y += Math.max(lines.length, statusOpacity || ((activity || m.calling || m.activities?.length) && !m.words.length) ? 1 : 0) * LH_AGENT

        if (m.words.length) {
          y += 8
          ;['like', 'copy', 'share'].forEach((kind, idx) => {
            const bx = x0 + idx * (ACTION + ACTION_GAP)
            const liked = kind === 'like' && m.liked
            this.hitboxes.push({ id: m.id, kind, x: bx, y, w: ACTION, h: ACTION })
            this.drawIcon(cctx, kind, bx + ACTION / 2, y + ACTION / 2, liked ? '#ffffff' : '#8e8e93', liked)
          })
          y += ACTION
        }
        y += GAP
      }
    }

    this.contentH = y + PAD_BOTTOM

    // В центре остаётся исходная чёткость; к краям Gaussian blur нарастает непрерывно.
    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.globalAlpha = 1
    sctx.drawImage(content, 0, 0)
    this.blur.apply(sctx, dpr, { topEdge: topBlurEdge, bottomStart: bottomBlurStart, bottomEnd: bottomBlurEnd })
    scene.sceneVersion++

    return this.contentH
  }
}
