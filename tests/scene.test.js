import assert from 'node:assert/strict'
import test from 'node:test'
import { blurRadius, MAX_BLUR, ZONE_PX } from '../src/scene/progressiveBlur.js'
import { getViewport, pixelRatio } from '../src/scene/viewport.js'

function view(overrides = {}) {
  return { innerWidth: 390, innerHeight: 844, devicePixelRatio: 2, document: { documentElement: { clientWidth: 390, clientHeight: 844 } }, ...overrides }
}

test('uses the visible iOS viewport when the layout viewport stays full height', () => {
  assert.deepEqual(getViewport(view({ visualViewport: { width: 390, height: 520, scale: 1, offsetTop: 24, offsetLeft: 0 } })), {
    width: 390, height: 520, top: 24, left: 0,
  })
})

test('tracks Android and desktop layout resizes without stretching', () => {
  assert.deepEqual(getViewport(view({ innerHeight: 520, visualViewport: { width: 390, height: 520, scale: 1 } })), {
    width: 390, height: 520, top: 0, left: 0,
  })
  assert.deepEqual(getViewport(view({ innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, document: null })), {
    width: 1280, height: 800, top: 0, left: 0,
  })
})

test('aligns the viewport with its backing pixels and caps device pixel ratio', () => {
  const viewport = getViewport(view({ devicePixelRatio: 3, visualViewport: { width: 390.2, height: 520.3, scale: 1 } }))
  assert.equal(pixelRatio(view({ devicePixelRatio: 3 })), 2)
  assert.equal(viewport.width, 390)
  assert.equal(viewport.height, 520.5)
  assert.equal(viewport.width * 2, Math.round(viewport.width * 2))
  assert.equal(viewport.height * 2, Math.round(viewport.height * 2))
})

test('does not treat pinch zoom as a keyboard resize', () => {
  assert.deepEqual(getViewport(view({ visualViewport: { width: 195, height: 422, scale: 2, offsetTop: 24 } })), {
    width: 390, height: 844, top: 0, left: 0,
  })
})

test('blur increases continuously and symmetrically from both edges', () => {
  assert.equal(blurRadius(0), MAX_BLUR)
  assert.equal(blurRadius(ZONE_PX), 0)
  assert.equal(blurRadius(ZONE_PX + 1), 0)
  assert.ok(blurRadius(75) > blurRadius(125))
  assert.ok(blurRadius(125) > 0)
  for (let distance = 0; distance < ZONE_PX; distance += 0.1) {
    const current = blurRadius(distance)
    const next = blurRadius(distance + 0.1)
    assert.ok(current >= next)
    assert.ok(current - next < 0.02)
  }
})
