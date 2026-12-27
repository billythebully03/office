import { useEffect, useRef } from 'react'
import { barSurfaceY, consumeSnow, createFlake, driftAt, snowBin, snowCount, SNOW_BASE_DEPTH, SNOW_BINS, SNOW_MAX_DEPTH, SNOW_NATURAL_DEPTH } from './snow.js'
import { ballAt, connected, createSnowball, descendants, findSupport, growSnowball, inDriftStrip, landOnBar, lookAt, moveGroup, onBar, placeOn, releaseVelocity, setGroupVelocity, snowmen, stepSnowPhysics, SNOWBALL_MAX_RADIUS, SNOW_CLEAR_COOLDOWN, SNOW_CLEAR_DISTANCE, THROW_SPEED } from './snowPhysics.js'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

function drawFlake(ctx, flake, time) {
  ctx.save()
  ctx.globalAlpha = flake.alpha
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.translate(flake.x, flake.y)
  if (flake.star) {
    ctx.rotate(flake.rotation + time * 0.08)
    ctx.lineWidth = 0.65
    ctx.beginPath()
    for (let i = 0; i < 3; i++) {
      const angle = i * Math.PI / 3
      const x = Math.cos(angle) * flake.size
      const y = Math.sin(angle) * flake.size
      ctx.moveTo(-x, -y)
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.arc(0, 0, flake.size * 0.65, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawDrift(ctx, bar, levels, base, cuts) {
  if (!bar || bar.width <= 48) return
  const left = bar.left + 8
  const right = bar.right - 8
  const samples = 64
  const points = []
  for (let i = 0; i <= samples; i++) {
    const x = left + (right - left) * i / samples
    points.push([x, barSurfaceY(x, bar) - driftAt(x, bar, levels, base, cuts)])
  }
  if (points.every(([, y], i) => y >= barSurfaceY(points[i][0], bar) - 0.15)) return

  const gradient = ctx.createLinearGradient(0, bar.top - SNOW_MAX_DEPTH, 0, bar.top + 4)
  gradient.addColorStop(0, 'rgba(245,249,255,0.76)')
  gradient.addColorStop(0.65, 'rgba(223,236,250,0.52)')
  gradient.addColorStop(1, 'rgba(190,213,235,0.16)')
  ctx.beginPath()
  ctx.moveTo(left, barSurfaceY(left, bar) + 1)
  for (const [x, y] of points) ctx.lineTo(x, y)
  ctx.lineTo(right, barSurfaceY(right, bar) + 1)
  ctx.closePath()
  ctx.fillStyle = gradient
  ctx.fill()

  ctx.beginPath()
  points.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))
  ctx.lineWidth = 0.7
  ctx.strokeStyle = 'rgba(255,255,255,0.29)'
  ctx.stroke()
}

function ballPath(ctx, ball) {
  const steps = 32
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const angle = i / steps * Math.PI * 2 + (ball.rotation || 0)
    const wave = 1 + 0.037 * Math.sin(angle * 3 + ball.seed) + 0.024 * Math.sin(angle * 5 - ball.seed * 2) + 0.012 * Math.sin(angle * 9 + ball.seed)
    const x = ball.x + Math.cos(angle) * ball.r * wave
    const y = ball.y + Math.sin(angle) * ball.r * wave
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

function drawBall(ctx, ball) {
  ctx.save()
  const gradient = ctx.createRadialGradient(ball.x - ball.r * 0.35, ball.y - ball.r * 0.45, ball.r * 0.12, ball.x + ball.r * 0.12, ball.y + ball.r * 0.15, ball.r * 1.18)
  gradient.addColorStop(0, '#f9fcff')
  gradient.addColorStop(0.43, '#e9f2fa')
  gradient.addColorStop(0.78, '#c9dcea')
  gradient.addColorStop(1, '#8faec6')
  ballPath(ctx, ball)
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.58)'
  ctx.lineWidth = 0.65
  ctx.stroke()
  ctx.clip()
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.39996 + ball.seed + (ball.rotation || 0)
    const distance = (0.24 + ((i * 17) % 11) / 16) * ball.r
    const x = ball.x + Math.cos(angle) * distance
    const y = ball.y + Math.sin(angle) * distance
    ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.3)' : 'rgba(80,118,147,0.2)'
    ctx.beginPath()
    ctx.arc(x, y, 0.35 + (i % 3) * 0.18, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawFace(ctx, ball) {
  const r = ball.r
  const eyeY = ball.y - r * 0.1
  const eyeGap = r * 0.25
  const eyeRadius = Math.max(1.05, r * 0.072)
  const lookX = ball.lookX * Math.min(1.4, r * 0.13)
  const lookY = ball.lookY * Math.min(1.1, r * 0.1)
  ctx.save()
  ctx.fillStyle = '#263640'
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(ball.x + side * eyeGap + lookX, eyeY + lookY, eyeRadius, 0, Math.PI * 2)
    ctx.fill()
  }
  const nx = ball.x + lookX * 0.6
  const ny = ball.y + r * 0.13 + lookY * 0.5
  const length = Math.max(3, r * 0.31)
  const direction = ball.lookX < -0.35 ? -1 : 1
  ctx.fillStyle = '#ec8551'
  ctx.beginPath()
  ctx.moveTo(nx - direction * 1.3, ny - 1.1)
  ctx.lineTo(nx + direction * length, ny + 0.4)
  ctx.lineTo(nx - direction * 0.7, ny + 1.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawScarf(ctx, stack) {
  const top = stack[stack.length - 1]
  const middle = stack[stack.length - 2]
  const y = (top.y + top.r + middle.y - middle.r) / 2 + 1
  const reach = middle.r * 0.58
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(3.2, top.r * 0.3)
  ctx.strokeStyle = '#cc666e'
  ctx.beginPath()
  ctx.moveTo(middle.x - reach, y - 0.8)
  ctx.quadraticCurveTo(middle.x, y + 2, middle.x + reach, y - 0.7)
  ctx.stroke()
  ctx.lineWidth *= 0.72
  ctx.beginPath()
  ctx.moveTo(middle.x + reach * 0.7, y)
  ctx.quadraticCurveTo(middle.x + reach * 0.88, y + 4, middle.x + reach * 0.68, y + Math.max(5, middle.r * 0.37))
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,209,207,0.58)'
  ctx.lineWidth = 0.7
  ctx.beginPath()
  ctx.moveTo(middle.x - reach * 0.65, y - 0.1)
  ctx.quadraticCurveTo(middle.x, y + 1, middle.x + reach * 0.6, y - 0.1)
  ctx.stroke()
  ctx.restore()
}

function drawParticles(ctx, particles) {
  for (const particle of particles) {
    ctx.globalAlpha = (particle.life / particle.max) * 0.7
    ctx.fillStyle = '#f5f9ff'
    ctx.beginPath()
    ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

export function Snowfall({ barRef }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    let width = 0
    let height = 0
    let dpr = 1
    let frame
    let last = 0
    let elapsed = 0
    let flakes = []
    let base = 2
    let recovery = 0
    let nextId = 0
    let balls = []
    let particles = []
    let drag = null
    let lastTap = null
    let ignoreClickUntil = 0
    let clears = 0
    let collapses = 0
    const pointer = { x: -1000, y: -1000 }
    const levels = Array(SNOW_BINS).fill(0)
    const targets = Array(SNOW_BINS).fill(0)
    const cuts = Array(SNOW_BINS).fill(0)
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let reduced = motion?.matches || false

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
      const nextWidth = Math.max(1, rect.width)
      const nextHeight = Math.max(1, rect.height)
      if (nextWidth === width && nextHeight === height && nextDpr === dpr) return
      const oldWidth = width
      width = nextWidth
      height = nextHeight
      dpr = nextDpr
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      flakes = Array.from({ length: snowCount(width, height) }, () => createFlake(width, height))
      if (oldWidth) for (const ball of balls) ball.x *= width / oldWidth
    }

    const getBar = () => {
      const bar = barRef.current?.getBoundingClientRect()
      const scene = canvas.getBoundingClientRect()
      if (!bar) return null
      return { left: bar.left - scene.left, right: bar.right - scene.left, top: bar.top - scene.top, width: bar.width, height: bar.height }
    }

    const coordinates = (event) => {
      const rect = canvas.getBoundingClientRect()
      return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }

    const surface = (x, bar) => barSurfaceY(x, bar) - driftAt(x, bar, levels, base, cuts)
    const ballSurface = (x, bar, r) => surface(x, bar) - r + 1
    const bin = (x, bar) => snowBin(x, bar)

    const deposit = (x, bar, amount) => {
      if (!bar || !onBar(x, bar, 0)) return
      const index = bin(x, bar)
      targets[index] = Math.min(SNOW_MAX_DEPTH - SNOW_BASE_DEPTH, targets[index] + amount)
      if (index > 0) targets[index - 1] = Math.min(SNOW_MAX_DEPTH - SNOW_BASE_DEPTH, targets[index - 1] + amount * 0.4)
      if (index < SNOW_BINS - 1) targets[index + 1] = Math.min(SNOW_MAX_DEPTH - SNOW_BASE_DEPTH, targets[index + 1] + amount * 0.4)
    }

    const burst = (x, y, amount = 10, strength = 1) => {
      for (let i = 0; i < amount; i++) {
        const angle = Math.random() * Math.PI * 2
        const speed = (14 + Math.random() * 35) * strength
        const life = 0.35 + Math.random() * 0.35
        particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 12, r: 0.55 + Math.random() * 1.3, life, max: life })
      }
      if (particles.length > 120) particles.splice(0, particles.length - 120)
    }

    const remove = (group) => {
      const ids = new Set(group.map((item) => item.id))
      balls = balls.filter((item) => !ids.has(item.id))
    }

    const collapse = (group, bar) => {
      if (!group.length) return
      collapses++
      for (const ball of group) {
        if (bar && onBar(ball.x, bar, 0)) deposit(ball.x, bar, ball.r * 0.5)
        burst(ball.x, ball.y, Math.min(16, 6 + Math.round(ball.r / 3)))
      }
      remove(group)
    }

    const moveHeld = (group, dx, dy, bar) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5))
      for (let i = 0; i < steps; i++) {
        moveGroup(group, dx / steps, dy / steps)
        const events = stepSnowPhysics(balls, 0, { bar, surfaceY: surface, heldId: group[0]?.id })
        for (const event of events) if (event.type === 'collapse') collapse(event.balls, bar)
        if (!balls.includes(group[0])) return
      }
    }

    const clear = (bar) => {
      clears++
      base = 0
      levels.fill(0)
      targets.fill(0)
      cuts.fill(0)
      recovery = SNOW_CLEAR_COOLDOWN
      if (bar) for (let i = 0; i < 12; i++) burst(bar.left + bar.width * (i + 0.5) / 12, bar.top - 2, 2, 0.65)
      for (const ball of balls) {
        if (bar && onBar(ball.x, bar)) burst(ball.x, ball.y, 5)
      }
      balls = []
    }

    const flag = (active) => {
      canvas.dataset.dragging = active ? 'true' : 'false'
      if (canvas.parentElement) canvas.parentElement.dataset.snowDragging = active ? 'true' : 'false'
    }

    const capture = (event) => {
      try { canvas.setPointerCapture(event.pointerId) } catch { /* Pointer already released. */ }
      flag(true)
      event.preventDefault()
      event.stopPropagation()
    }

    const releaseCapture = (pointerId) => {
      try { if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId) } catch { /* Not captured. */ }
      flag(false)
    }

    const onDown = (event) => {
      if (event.target?.closest?.('button, input, .mentionPicker, .selectableLine')) return
      if (drag || (event.pointerType === 'mouse' && event.button !== 0)) return
      const bar = getBar()
      if (!bar) return
      const point = coordinates(event)
      const hit = ballAt(balls, point.x, point.y)
      if (!hit && !inDriftStrip(point.x, point.y, bar)) return
      const now = performance.now()
      if (!hit && lastTap && now - lastTap.t < 340 && Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < 20) {
        clear(bar)
        lastTap = null
        capture(event)
        drag = { pointerId: event.pointerId, cleared: true }
        return
      }
      let ball = hit
      let group = []
      if (hit) {
        group = descendants(hit, balls)
        hit.parent = null
        hit.grounded = false
        hit.falling = false
        hit.vx = 0
        hit.vy = 0
      } else {
        ball = createSnowball(++nextId, point.x, ballSurface(point.x, bar, 6))
        balls.push(ball)
        group = [ball]
      }
      ball.held = true
      drag = {
        pointerId: event.pointerId, ball, group, kind: hit ? 'drag' : 'roll', lifted: Boolean(hit), broken: false,
        startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, lastT: now,
        offsetX: point.x - ball.x, offsetY: point.y - ball.y, travel: 0, horizontal: 0, vx: 0, vy: 0,
        samples: [{ x: point.x, y: point.y, t: now }],
      }
      capture(event)
    }

    const onMove = (event) => {
      const point = coordinates(event)
      pointer.x = point.x
      pointer.y = point.y
      if (!drag || drag.pointerId !== event.pointerId || drag.cleared) return
      const bar = getBar()
      if (!bar) return
      const dx = point.x - drag.lastX
      const dy = point.y - drag.lastY
      const dt = Math.max(0.008, (performance.now() - drag.lastT) / 1000)
      drag.travel += Math.hypot(dx, dy)
      drag.horizontal += Math.abs(dx)
      drag.vx = clamp(dx / dt, -650, 650)
      drag.vy = clamp(dy / dt, -650, 650)
      drag.lastX = point.x
      drag.lastY = point.y
      drag.lastT = performance.now()
      drag.samples.push({ x: point.x, y: point.y, t: drag.lastT })
      if (drag.samples.length > 12) drag.samples.shift()
      if (drag.broken) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const ball = drag.ball
      if (drag.kind === 'roll' && !drag.lifted && point.y < bar.top - 16) drag.lifted = true
      if (drag.kind === 'roll' && !drag.lifted && onBar(point.x, bar, 5) && point.y <= bar.top + 13) {
        const available = driftAt(ball.x, bar, levels, base, cuts)
        if (growSnowball(ball, Math.hypot(dx, dy), available) > SNOWBALL_MAX_RADIUS) {
          collapse([ball], bar)
          drag.broken = true
          return
        }
        const targetX = clamp(point.x, bar.left + 8, bar.right - 8)
        const targetY = ballSurface(targetX, bar, ball.r)
        moveHeld(drag.group, targetX - ball.x, targetY - ball.y, bar)
        ball.rotation += dx / Math.max(6, ball.r)
        drag.offsetX = point.x - ball.x
        drag.offsetY = point.y - ball.y
        consumeSnow(ball.x, bar, levels, targets, cuts, base, Math.abs(dx) * 0.07)
      } else {
        if (drag.kind === 'roll') drag.lifted = true
        moveHeld(drag.group, point.x - drag.offsetX - ball.x, point.y - drag.offsetY - ball.y, bar)
      }
      event.preventDefault()
      event.stopPropagation()
    }

    const onUp = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return
      const bar = getBar()
      const point = coordinates(event)
      const current = drag
      drag = null
      releaseCapture(event.pointerId)
      if (current.cleared || !bar) return
      if (current.travel > 5) ignoreClickUntil = performance.now() + 350
      if (current.broken) {
        if (current.kind === 'roll' && current.horizontal >= SNOW_CLEAR_DISTANCE && !onBar(point.x, bar, 3) && point.y <= bar.top + 20) clear(bar)
        return
      }
      if (current.kind === 'roll' && current.travel < 4) {
        remove([current.ball])
        lastTap = { x: point.x, y: point.y, t: performance.now() }
        return
      }
      lastTap = null
      if (current.kind === 'roll' && current.horizontal >= SNOW_CLEAR_DISTANCE && !onBar(point.x, bar, 3) && point.y <= bar.top + 20) {
        clear(bar)
        return
      }
      const ball = current.ball
      ball.held = false
      const velocity = releaseVelocity(current.samples, performance.now())
      const excluded = new Set(current.group.map((item) => item.id))
      const support = findSupport(ball, balls, excluded)
      const throwing = (velocity.speed > THROW_SPEED && !support) || !onBar(ball.x, bar, 4) || point.y > bar.top + 28
      if (throwing) {
        ball.parent = null
        ball.grounded = false
        ball.falling = true
        ball.settling = false
        ball.dropOriginY = ball.y
        setGroupVelocity(current.group, velocity.vx * 0.9, velocity.vy * 0.9)
        for (const item of current.group) item.held = false
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (support) {
        if (!placeOn(ball, support, balls)) {
          collapse([...current.group, ...connected(support, balls)], bar)
          return
        }
        return
      }
      ball.parent = null
      ball.vx = velocity.vx * 0.35
      ball.vy = 0
      if (point.y >= bar.top - 18 && point.y <= bar.top + 18) {
        const oldY = ball.y
        const oldVx = ball.vx
        landOnBar(ball, ball.x, ballSurface(ball.x, bar, ball.r))
        ball.vx = oldVx
        moveGroup(current.group.filter((item) => item !== ball), 0, ball.y - oldY)
      } else {
        ball.grounded = false
        ball.falling = true
        ball.settling = true
        ball.dropOriginY = ball.y
      }
      event.preventDefault()
      event.stopPropagation()
    }

    const onCancel = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return
      if (drag.kind === 'roll' && drag.travel < 4) remove([drag.ball])
      else if (drag.ball) {
        drag.ball.held = false
        drag.ball.falling = true
        drag.ball.grounded = false
      }
      drag = null
      releaseCapture(event.pointerId)
    }

    const onClick = (event) => {
      if (performance.now() > ignoreClickUntil) return
      event.preventDefault()
      event.stopPropagation()
      ignoreClickUntil = 0
    }

    const onTouch = (event) => {
      if (!drag) return
      event.preventDefault()
      event.stopPropagation()
    }

    const draw = (dt) => {
      resize()
      const bar = getBar()
      ctx.clearRect(0, 0, width, height)
      if (!reduced) elapsed += dt
      if (recovery > 0) recovery = Math.max(0, recovery - dt)
      if (!reduced && recovery === 0) base = Math.min(SNOW_BASE_DEPTH, base + dt)
      for (let i = 0; i < levels.length; i++) {
        levels[i] += (targets[i] - levels[i]) * (1 - Math.exp(-dt * 1.8))
        if (!reduced && recovery === 0) cuts[i] *= Math.exp(-dt * 1.1)
      }

      for (let i = 0; i < flakes.length; i++) {
        const flake = flakes[i]
        if (!reduced) {
          flake.y += flake.speed * dt
          flake.x += Math.sin(elapsed * 0.32 + flake.phase) * flake.sway * dt * 0.28
          if (flake.x < -8) flake.x = width + 8
          if (flake.x > width + 8) flake.x = -8
        }
        if (bar && flake.x > bar.left + 8 && flake.x < bar.right - 8 && flake.y >= surface(flake.x, bar)) {
          if (!reduced) {
            if (recovery === 0) {
              const index = bin(flake.x, bar)
              const cap = SNOW_NATURAL_DEPTH - SNOW_BASE_DEPTH
              if (targets[index] < cap) targets[index] = Math.min(cap, targets[index] + 0.8)
              if (index > 0 && targets[index - 1] < cap) targets[index - 1] = Math.min(cap, targets[index - 1] + 0.25)
              if (index < SNOW_BINS - 1 && targets[index + 1] < cap) targets[index + 1] = Math.min(cap, targets[index + 1] + 0.25)
            }
            flakes[i] = createFlake(width, height, Math.random, false)
          } else flake.y = surface(flake.x, bar) - 1
        }
        if (flake.y > height + 8) flakes[i] = createFlake(width, height, Math.random, false)
        drawFlake(ctx, flakes[i], elapsed)
      }

      drawDrift(ctx, bar, levels, base, cuts)
      const events = stepSnowPhysics(balls, dt, { bar, surfaceY: surface, heldId: drag?.ball?.id })
      for (const event of events) if (event.type === 'collapse') collapse(event.balls, bar)
      balls = balls.filter((ball) => ball.y - ball.r < height + 50 && ball.x > -120 && ball.x < width + 120)
      for (const ball of balls) if (ball.parent !== null && !balls.some((item) => item.id === ball.parent)) ball.parent = null
      for (const ball of balls) drawBall(ctx, ball)
      const stacks = snowmen(balls)
      for (const stack of stacks) {
        const top = stack[stack.length - 1]
        if (pointer.x > -900) lookAt(top, pointer.x, pointer.y, dt)
        if (stack.length >= 3) drawScarf(ctx, stack)
        drawFace(ctx, top)
      }
      for (const particle of particles) {
        particle.life -= dt
        particle.x += particle.vx * dt
        particle.y += particle.vy * dt
        particle.vy += 95 * dt
      }
      particles = particles.filter((particle) => particle.life > 0)
      drawParticles(ctx, particles)
      canvas.dataset.balls = String(balls.filter((ball) => !ball.falling).length)
      canvas.dataset.total = String(balls.length)
      canvas.dataset.falling = String(balls.filter((ball) => ball.falling).length)
      canvas.dataset.snowmen = String(stacks.length)
      canvas.dataset.scarves = String(stacks.filter((stack) => stack.length >= 3).length)
      canvas.dataset.clears = String(clears)
      canvas.dataset.collapses = String(collapses)
      canvas.dataset.drift = String(base + Math.max(...levels) > 0.2)
      canvas.dataset.depth = String(Math.round(Math.max(0, ...levels.map((_, index) => driftAt(bar ? bar.left + bar.width * index / (SNOW_BINS - 1) : 0, bar, levels, base, cuts))) * 10) / 10)
      canvas.dataset.cut = String(Math.round(Math.max(...cuts) * 10) / 10)
      const state = JSON.stringify(balls.map(({ id, x, y, r, parent, lookX, lookY, vx, vy, falling, grounded, held }) => ({ id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, r: Math.round(r * 10) / 10, parent, lookX: Math.round(lookX * 100) / 100, lookY: Math.round(lookY * 100) / 100, vx: Math.round(vx), vy: Math.round(vy), falling, grounded, held })))
      if (canvas.dataset.state !== state) canvas.dataset.state = state
    }

    const tick = (now) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0
      last = now
      if (!document.hidden) draw(dt)
      frame = requestAnimationFrame(tick)
    }

    const onMotionChange = (event) => {
      reduced = event.matches
      last = 0
      draw(0)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(canvas)
    window.addEventListener('resize', resize)
    window.addEventListener('pointerdown', onDown, { capture: true, passive: false })
    window.addEventListener('pointermove', onMove, { capture: true, passive: false })
    window.addEventListener('pointerup', onUp, { capture: true, passive: false })
    window.addEventListener('pointercancel', onCancel, { capture: true })
    window.addEventListener('click', onClick, { capture: true })
    window.addEventListener('touchstart', onTouch, { capture: true, passive: false })
    window.addEventListener('touchmove', onTouch, { capture: true, passive: false })
    motion?.addEventListener?.('change', onMotionChange)
    resize()
    draw(0)
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('touchstart', onTouch, true)
      window.removeEventListener('touchmove', onTouch, true)
      motion?.removeEventListener?.('change', onMotionChange)
      flag(false)
    }
  }, [barRef])

  return <canvas ref={canvasRef} className="snowfall" aria-hidden="true" />
}
