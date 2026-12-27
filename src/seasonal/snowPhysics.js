export const SNOWBALL_MIN_RADIUS = 6
export const SNOWBALL_MAX_RADIUS = 28
export const SNOWBALL_GROWTH = 0.15
export const SNOW_CLEAR_DISTANCE = 72
export const SNOW_CLEAR_COOLDOWN = 2
export const GRAVITY = 820
export const PHYSICS_STEP = 1 / 120
export const THROW_SPEED = 140
export const STACK_IMPACT_SPEED = 390
export const STACK_MAX_DROP = 125

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function createSnowball(id, x, y, radius = SNOWBALL_MIN_RADIUS, random = Math.random) {
  return { id, x, y, r: radius, seed: random() * Math.PI * 2, parent: null, vx: 0, vy: 0, rotation: 0, held: false, grounded: false, falling: false, settling: false, dropOriginY: null, lookX: 0, lookY: 0 }
}

export function ballAt(balls, x, y) {
  let match = null
  let nearest = Infinity
  for (const ball of balls) {
    const distance = Math.hypot(x - ball.x, y - ball.y)
    if (distance <= ball.r + 5 && (distance < nearest || (distance === nearest && ball.y < match?.y))) {
      match = ball
      nearest = distance
    }
  }
  return match
}

export function groupRoot(ball, balls) {
  let current = ball
  const visited = new Set()
  while (current && current.parent !== null && !visited.has(current.id)) {
    visited.add(current.id)
    const parent = balls.find((item) => item.id === current.parent)
    if (!parent) break
    current = parent
  }
  return current || ball
}

export function descendants(ball, balls) {
  const group = [ball]
  const visited = new Set([ball.id])
  for (let i = 0; i < group.length; i++) {
    for (const other of balls) {
      if (other.parent === group[i].id && !visited.has(other.id)) {
        visited.add(other.id)
        group.push(other)
      }
    }
  }
  return group
}

export function connected(ball, balls) {
  const root = groupRoot(ball, balls)
  return descendants(root, balls)
}

export function stackFor(ball, balls) {
  const stack = []
  let current = ball
  const visited = new Set()
  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    stack.unshift(current)
    current = balls.find((item) => item.id === current.parent)
  }
  let top = ball
  while (top) {
    const next = balls.filter((item) => item.parent === top.id && !visited.has(item.id)).sort((a, b) => a.y - b.y)[0]
    if (!next) break
    visited.add(next.id)
    stack.push(next)
    top = next
  }
  return stack
}

export function snowmen(balls) {
  const result = []
  const seen = new Set()
  for (const ball of balls) {
    if (ball.collapsing || seen.has(ball.id)) continue
    const stack = stackFor(ball, balls)
    stack.forEach((item) => seen.add(item.id))
    if (stack.length >= 2) result.push(stack)
  }
  return result
}

export function onBar(x, bar, margin = 8) {
  return Boolean(bar && x >= bar.left + margin && x <= bar.right - margin)
}

export function inDriftStrip(x, y, bar) {
  return Boolean(bar && onBar(x, bar) && y >= bar.top - 13 && y <= bar.top + 8)
}

export function growSnowball(ball, distance, available = Infinity) {
  if (!ball) return 0
  const amount = available === Infinity ? 1 : available <= 0.2 ? 0 : clamp(available / 2, 0.25, 1)
  ball.r += Math.max(0, distance) * SNOWBALL_GROWTH * amount
  return ball.r
}

export function canStack(upper, lower) {
  return upper.r <= lower.r + 0.01
}

export function findSupport(ball, balls, excluded = new Set([ball.id])) {
  let best = null
  let score = Infinity
  for (const other of balls) {
    if (excluded.has(other.id) || other.falling || other.settling || other.held) continue
    const dx = Math.abs(ball.x - other.x)
    const expectedY = other.y - other.r - ball.r + 2
    const dy = Math.abs(ball.y - expectedY)
    if (dx > Math.max(12, Math.min(ball.r, other.r) * 0.85)) continue
    if (ball.y > other.y - other.r * 0.3 || dy > Math.max(25, (ball.r + other.r) * 0.7)) continue
    const candidateScore = dx + dy * 0.65
    if (candidateScore < score) {
      score = candidateScore
      best = other
    }
  }
  return best
}

export function placeOn(ball, support, balls = []) {
  if (!canStack(ball, support)) return false
  const oldX = ball.x
  const oldY = ball.y
  ball.parent = support.id
  ball.x = support.x
  ball.y = support.y - support.r - ball.r + 2
  ball.vx = 0
  ball.vy = 0
  ball.held = false
  ball.grounded = false
  ball.falling = false
  ball.settling = false
  ball.dropOriginY = null
  if (balls.length) moveGroup(descendants(ball, balls).filter((item) => item !== ball), ball.x - oldX, ball.y - oldY)
  return true
}

export function moveGroup(group, dx, dy) {
  for (const ball of group) {
    ball.x += dx
    ball.y += dy
  }
}

export function setGroupVelocity(group, vx, vy) {
  for (const ball of group) {
    ball.vx = vx
    ball.vy = vy
  }
}

export function landOnBar(ball, x, y) {
  ball.x = x
  ball.y = y
  ball.parent = null
  ball.vx = 0
  ball.vy = 0
  ball.held = false
  ball.grounded = true
  ball.falling = false
  ball.settling = false
  ball.dropOriginY = null
}

export function releaseVelocity(samples, now = performance.now()) {
  if (!samples?.length) return { vx: 0, vy: 0, speed: 0 }
  const last = samples[samples.length - 1]
  if (now - last.t > 110) return { vx: 0, vy: 0, speed: 0 }
  const recent = samples.filter((sample) => now - sample.t <= 110)
  if (recent.length < 2) return { vx: 0, vy: 0, speed: 0 }
  const first = recent[0]
  const dt = Math.max(0.008, (last.t - first.t) / 1000)
  const vx = clamp((last.x - first.x) / dt, -950, 950)
  const vy = clamp((last.y - first.y) / dt, -950, 950)
  return { vx, vy, speed: Math.hypot(vx, vy) }
}

function mass(group) {
  return group.reduce((sum, ball) => sum + ball.r * ball.r, 0)
}

function supported(ball, balls) {
  const root = groupRoot(ball, balls)
  return root.grounded || root.held
}

function resolveBar(root, group, bar, surfaceY, dt) {
  if (!bar || root.held || root.collapsing) return
  if (!onBar(root.x, bar, 3)) {
    root.grounded = false
    root.falling = true
    return
  }
  const surface = surfaceY(root.x, bar)
  const target = surface - root.r + 1
  const wasGrounded = root.grounded
  const crossesTop = root.y + root.r >= surface && root.y <= surface + root.r * 0.75 && root.vy >= 0
  if (wasGrounded || crossesTop) {
    const impact = root.vy
    moveGroup(group, 0, target - root.y)
    root.grounded = true
    root.falling = false
    root.settling = false
    root.dropOriginY = null
    if (impact > 210 && !wasGrounded) {
      root.vy = -impact * 0.11
      root.grounded = false
      root.falling = true
    } else root.vy = 0
    root.vx *= Math.exp(-6 * dt)
    if (Math.abs(root.vx) < 2) root.vx = 0
  } else {
    root.grounded = false
    root.falling = true
  }
}

function collision(a, b, balls, events) {
  if (a.collapsing || b.collapsing) return
  const rootA = groupRoot(a, balls)
  const rootB = groupRoot(b, balls)
  if (rootA.id === rootB.id) return
  const dx = b.x - a.x
  const dy = b.y - a.y
  const distance = Math.hypot(dx, dy)
  const minimum = a.r + b.r - 1.5
  if (distance >= minimum) return
  const nx = distance > 0.001 ? dx / distance : 1
  const ny = distance > 0.001 ? dy / distance : 0
  const groupA = descendants(rootA, balls)
  const groupB = descendants(rootB, balls)
  const upper = a.y < b.y ? a : b
  const lower = upper === a ? b : a
  const alignment = Math.abs(upper.x - lower.x) <= Math.max(8, Math.min(upper.r, lower.r) * 0.72)
  const fromAbove = upper.y < lower.y - Math.min(upper.r, lower.r) * 0.3
  const relative = (rootB.vx - rootA.vx) * nx + (rootB.vy - rootA.vy) * ny
  const impact = Math.abs(relative)
  const drop = upper.dropOriginY === null ? 0 : Math.max(0, lower.y - upper.dropOriginY)

  if (fromAbove && alignment && upper.parent === null && !upper.held && supported(lower, balls) && (upper.falling || upper.settling || upper.vy > 0)) {
    if (!canStack(upper, lower)) {
      const group = [...new Set([...connected(upper, balls), ...connected(lower, balls)])]
      group.forEach((ball) => { ball.collapsing = true })
      events.push({ type: 'collapse', balls: group })
      return
    }
    if (impact <= STACK_IMPACT_SPEED && drop <= STACK_MAX_DROP) {
      placeOn(upper, lower, balls)
      events.push({ type: 'stack', upper: upper.id, lower: lower.id })
      return
    }
  }

  let inverseA = rootA.held ? 0 : 1 / mass(groupA)
  let inverseB = rootB.held ? 0 : 1 / mass(groupB)
  if (rootA.held && rootB.grounded && Math.abs(ny) > 0.25) {
    inverseA = 1 / mass(groupA)
    inverseB = 0
  } else if (rootB.held && rootA.grounded && Math.abs(ny) > 0.25) {
    inverseA = 0
    inverseB = 1 / mass(groupB)
  } else {
    if (rootA.grounded && !rootB.grounded && Math.abs(ny) > 0.25) inverseA *= 0.08
    if (rootB.grounded && !rootA.grounded && Math.abs(ny) > 0.25) inverseB *= 0.08
  }
  const inverse = inverseA + inverseB
  if (!inverse) return
  const overlap = minimum - distance
  moveGroup(groupA, -nx * overlap * inverseA / inverse, -ny * overlap * inverseA / inverse)
  moveGroup(groupB, nx * overlap * inverseB / inverse, ny * overlap * inverseB / inverse)

  if (relative < 0) {
    const restitution = rootA.grounded || rootB.grounded ? 0.15 : 0.22
    const impulse = -(1 + restitution) * relative / inverse
    if (inverseA) {
      rootA.vx -= impulse * nx * inverseA
      rootA.vy -= impulse * ny * inverseA
    }
    if (inverseB) {
      rootB.vx += impulse * nx * inverseB
      rootB.vy += impulse * ny * inverseB
    }
  }
}

export function stepSnowPhysics(balls, dt, { bar = null, surfaceY = () => Infinity, heldId = null } = {}) {
  const events = []
  const steps = Math.max(1, Math.ceil(dt / PHYSICS_STEP))
  const step = dt / steps
  for (let iteration = 0; iteration < steps; iteration++) {
    for (const ball of balls) if (ball.parent !== null && !balls.some((item) => item.id === ball.parent)) ball.parent = null
    const roots = balls.filter((ball) => ball.parent === null && !ball.collapsing)
    for (const root of roots) {
      if (root.id === heldId || root.held) continue
      const group = descendants(root, balls)
      if (!root.grounded) root.vy += GRAVITY * step
      root.vx *= Math.exp(-(root.grounded ? 5.5 : 0.18) * step)
      if (Math.abs(root.vx) < 0.8) root.vx = 0
      root.rotation += root.vx * step / Math.max(6, root.r)
      moveGroup(group, root.vx * step, root.vy * step)
      resolveBar(root, group, bar, surfaceY, step)
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let a = 0; a < balls.length; a++) {
        for (let b = a + 1; b < balls.length; b++) collision(balls[a], balls[b], balls, events)
      }
    }
    for (const root of roots) if (root.parent === null && !root.held && !root.collapsing) resolveBar(root, descendants(root, balls), bar, surfaceY, step)
  }
  return events
}

export function lookAt(ball, x, y, dt) {
  const targetX = clamp((x - ball.x) / 140, -1, 1)
  const targetY = clamp((y - ball.y) / 140, -1, 1)
  const ease = 1 - Math.exp(-dt * 8)
  ball.lookX += (targetX - ball.lookX) * ease
  ball.lookY += (targetY - ball.lookY) * ease
}
