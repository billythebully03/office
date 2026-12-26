// Отрисовка чата на canvas каждый кадр. Этот canvas — «сцена» для стекла:
// шейдер берёт из него фон и преломляет текст и пузыри в реальном времени.
// Прокрутку тоже делает приложение (scrollY), поэтому canvas и контент всегда синхронны.

export const ZONE_PX = 150 // высота зон размытия сверху и снизу (CSS px)
// Размытие делается уменьшением и увеличением изображения: работает везде, в том числе в Safari.
// Чем меньше масштаб, тем сильнее размытие. Слои идут от слабого (у середины) к сильному (у края).
export const BLUR_SCALE = [0.6, 0.45, 0.32, 0.22, 0.14, 0.08]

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
    this.tintCache = new Map()
    this.scratch = []
  }

  // Промежуточный canvas для уменьшенной копии (переиспользуется между кадрами)
  scratchFor(i, w, h) {
    let c = this.scratch[i]
    if (!c || c.width !== w || c.height !== h) {
      c = document.createElement('canvas')
      c.width = w
      c.height = h
      this.scratch[i] = c
    }
    return c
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
      ctx.drawImage(this.tinted(kind, img, color), cx - ICON / 2, cy - ICON / 2, ICON, ICON)
    } else {
      drawVectorIcon(ctx, kind, cx, cy, color, filled)
    }
  }

  // messages: [{id, role:'user', text}] | [{id, role:'agent', words:[{w,t}], liked}]
  paint({ now, scrollTop, messages, width, height }) {
    const { content, cctx, scene, sctx } = this
    const sx = content.width / width
    const sy = content.height / height

    cctx.setTransform(1, 0, 0, 1, 0, 0)
    cctx.fillStyle = BG
    cctx.fillRect(0, 0, content.width, content.height)
    cctx.setTransform(sx, 0, 0, sy, 0, -scrollTop * sy)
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
        lines.forEach((l, i) => {
          const ly = y + LH_AGENT * i + LH_AGENT / 2
          for (const it of l.items) {
            cctx.globalAlpha = easeOut((now - it.t) / FADE_MS)
            cctx.fillStyle = '#ffffff'
            cctx.fillText(it.w, x0 + it.x, ly)
          }
        })
        cctx.globalAlpha = 1
        y += lines.length * LH_AGENT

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

    // Композиция на видимый canvas + размытие у краёв (полосы разного масштаба)
    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.globalAlpha = 1
    sctx.drawImage(content, 0, 0)
    const W = scene.width
    const H = scene.height
    const zone = ZONE_PX * sy
    const n = BLUR_SCALE.length
    for (let i = 0; i < n; i++) {
      const f = BLUR_SCALE[i]
      const sw = Math.max(1, Math.round(W * f))
      const sh = Math.max(1, Math.round(H * f))
      const small = this.scratchFor(i, sw, sh)
      const kx = small.getContext('2d')
      kx.imageSmoothingEnabled = true
      kx.imageSmoothingQuality = 'high'
      kx.drawImage(content, 0, 0, sw, sh)

      const reach = zone * ((n - i) / n)
      for (const [by, bh] of [
        [0, reach],
        [H - reach, reach],
      ]) {
        sctx.save()
        sctx.beginPath()
        sctx.rect(0, by, W, bh)
        sctx.clip()
        sctx.imageSmoothingEnabled = true
        sctx.imageSmoothingQuality = 'high'
        sctx.drawImage(small, 0, 0, sw, sh, 0, 0, W, H)
        sctx.restore()
      }
    }

    return this.contentH
  }
}
