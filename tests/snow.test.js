import assert from 'node:assert/strict'
import test from 'node:test'
import { barSurfaceY, consumeSnow, driftAt, isSnowSeason, resolveSnowMode, snowCount, SNOW_BASE_DEPTH, SNOW_BINS, SNOW_MAX_DEPTH, SNOW_NATURAL_DEPTH } from '../src/seasonal/snow.js'

const date = (month, day) => new Date(2026, month - 1, day, 12)

test('snow season includes December 25 through January 5', () => {
  assert.equal(isSnowSeason(date(12, 24)), false)
  assert.equal(isSnowSeason(date(12, 25)), true)
  assert.equal(isSnowSeason(date(12, 31)), true)
  assert.equal(isSnowSeason(date(1, 1)), true)
  assert.equal(isSnowSeason(date(1, 5)), true)
  assert.equal(isSnowSeason(date(1, 6)), false)
  assert.equal(isSnowSeason(date(7, 1)), false)
})

test('snow can be previewed or disabled without changing the seasonal default', () => {
  assert.equal(resolveSnowMode('?snow=1', 'auto', date(7, 1)), true)
  assert.equal(resolveSnowMode('?snow', 'auto', date(7, 1)), true)
  assert.equal(resolveSnowMode('?snow=0', 'on', date(12, 25)), false)
  assert.equal(resolveSnowMode('', 'on', date(7, 1)), true)
  assert.equal(resolveSnowMode('', 'off', date(12, 25)), false)
  assert.equal(resolveSnowMode('', 'auto', date(12, 25)), true)
})

test('snow density stays subtle and the drift follows the rounded bar', () => {
  assert.equal(snowCount(390, 844), 21)
  assert.equal(snowCount(1280, 800), 40)
  const bar = { left: 16, right: 374, top: 780, width: 358, height: 52 }
  assert.equal(barSurfaceY(195, bar), 780)
  assert.ok(barSurfaceY(20, bar) > 780)
  const levels = Array(SNOW_BINS).fill(2)
  assert.equal(driftAt(16, bar, levels, 2), 0)
  assert.ok(driftAt(195, bar, levels, 2) > 2)
  assert.ok(SNOW_NATURAL_DEPTH > 12 && SNOW_MAX_DEPTH > SNOW_NATURAL_DEPTH)
})

test('rolling consumes snow locally and leaves a trench that can refill', () => {
  const bar = { left: 16, right: 374, top: 780, width: 358, height: 52 }
  const levels = Array(SNOW_BINS).fill(3)
  const targets = Array(SNOW_BINS).fill(3)
  const cuts = Array(SNOW_BINS).fill(0)
  const before = driftAt(195, bar, levels, SNOW_BASE_DEPTH, cuts)
  assert.ok(consumeSnow(195, bar, levels, targets, cuts, SNOW_BASE_DEPTH, 4) > 0)
  assert.ok(driftAt(195, bar, levels, SNOW_BASE_DEPTH, cuts) < before)
  assert.equal(levels[0], 3)
  assert.equal(targets[0], 3)
})
