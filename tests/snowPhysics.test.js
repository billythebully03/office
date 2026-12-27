import assert from 'node:assert/strict'
import test from 'node:test'
import { ballAt, canStack, connected, createSnowball, descendants, findSupport, growSnowball, inDriftStrip, moveGroup, onBar, placeOn, releaseVelocity, snowmen, stepSnowPhysics, SNOWBALL_MAX_RADIUS } from '../src/seasonal/snowPhysics.js'

const bar = { left: 16, right: 374, top: 780, width: 358, height: 52 }
const ball = (id, x, y, r, parent = null) => ({ ...createSnowball(id, x, y, r, () => 0.4), parent })

test('snow can be rolled only on the top of the bar and grows with travel', () => {
  assert.equal(inDriftStrip(100, 778, bar), true)
  assert.equal(inDriftStrip(100, 810, bar), false)
  assert.equal(inDriftStrip(5, 778, bar), false)
  assert.equal(onBar(10, bar), false)
  const item = ball(1, 100, 770, 6)
  growSnowball(item, 60)
  assert.equal(item.r, 15)
  growSnowball(item, 120)
  assert.ok(item.r > SNOWBALL_MAX_RADIUS)
})

test('balls can be selected and moved as groups without moving their former support', () => {
  const base = ball(1, 100, 755, 24)
  const middle = ball(2, 100, 715, 18, 1)
  const top = ball(3, 100, 686, 12, 2)
  const items = [base, middle, top]
  assert.equal(ballAt(items, 100, 686), top)
  assert.deepEqual(descendants(middle, items).map((item) => item.id), [2, 3])
  assert.deepEqual(connected(middle, items).map((item) => item.id), [1, 2, 3])
  moveGroup(descendants(middle, items), 15, -10)
  assert.equal(base.x, 100)
  assert.equal(middle.x, 115)
  assert.equal(top.y, 676)
})

test('a snowman needs non-increasing floors and gets a scarf at three', () => {
  const base = ball(1, 100, 755, 24)
  const middle = ball(2, 100, 715, 18)
  const top = ball(3, 100, 685, 12)
  const items = [base, middle, top]
  assert.equal(canStack(middle, base), true)
  assert.equal(canStack(base, middle), false)
  assert.equal(canStack({ r: 24 }, base), true)
  assert.equal(canStack({ r: 24.1 }, base), false)
  assert.equal(findSupport(middle, items, new Set([middle.id])), base)
  assert.equal(placeOn(middle, base), true)
  assert.equal(placeOn(top, middle), true)
  assert.deepEqual(snowmen(items).map((stack) => stack.map((item) => item.id)), [[1, 2, 3]])
  assert.equal(middle.y, 715)
  assert.equal(top.y, 687)
})

test('an oversized upper ball is rejected for collapse rather than stacking', () => {
  const base = ball(1, 100, 755, 10)
  const upper = ball(2, 100, 730, 20)
  assert.equal(placeOn(upper, base), false)
  assert.equal(upper.parent, null)
  assert.equal(snowmen([base, upper]).length, 0)
})

test('release velocity preserves a throw and ignores a stale gesture', () => {
  assert.deepEqual(releaseVelocity([{ x: 0, y: 0, t: 100 }, { x: 50, y: -20, t: 150 }], 160), { vx: 950, vy: -400, speed: Math.hypot(950, 400) })
  assert.deepEqual(releaseVelocity([{ x: 0, y: 0, t: 100 }, { x: 50, y: -20, t: 150 }], 400), { vx: 0, vy: 0, speed: 0 })
})

test('a thrown ball follows gravity and collides instead of passing through a snowman', () => {
  const base = ball(1, 160, 756, 24)
  base.grounded = true
  const head = ball(2, 160, 700, 14)
  head.falling = true
  head.vy = 80
  head.dropOriginY = 680
  const items = [base, head]
  let events = []
  for (let i = 0; i < 50; i++) events.push(...stepSnowPhysics(items, 1 / 60, { bar, surfaceY: () => 780 }))
  assert.equal(head.parent, base.id)
  assert.ok(events.some((event) => event.type === 'stack'))
  assert.ok(Math.hypot(head.x - base.x, head.y - base.y) >= head.r + base.r - 2)
})

test('fast or oversized impacts do not tunnel through another ball', () => {
  const base = ball(1, 160, 756, 24)
  base.grounded = true
  const incoming = ball(2, 160, 690, 14)
  incoming.falling = true
  incoming.vy = 700
  incoming.dropOriginY = 500
  const items = [base, incoming]
  for (let i = 0; i < 20; i++) stepSnowPhysics(items, 1 / 60, { bar, surfaceY: () => 780 })
  assert.equal(incoming.parent, null)
  assert.ok(Math.hypot(incoming.x - base.x, incoming.y - base.y) >= incoming.r + base.r - 2)
})

test('a held ball also collides instead of passing through a grounded snowman', () => {
  const base = ball(1, 160, 756, 24)
  base.grounded = true
  const held = ball(2, 160, 730, 14)
  held.held = true
  const items = [base, held]
  stepSnowPhysics(items, 0, { bar, surfaceY: () => 780, heldId: held.id })
  assert.ok(Math.hypot(held.x - base.x, held.y - base.y) >= held.r + base.r - 2)
})
