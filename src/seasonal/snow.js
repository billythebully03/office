export const SNOW_MAX_DEPTH = 24
export const SNOW_NATURAL_DEPTH = 20
export const SNOW_BASE_DEPTH = 9
export const SNOW_BINS = 28

export function isSnowSeason(date = new Date()) {
  const month = date.getMonth()
  const day = date.getDate()
  return (month === 11 && day >= 25) || (month === 0 && day <= 5)
}

// URL-параметр удобен для предпросмотра; VITE_SNOW_MODE задаёт дефолт сборки.
export function resolveSnowMode(search = '', setting = 'auto', date = new Date()) {
  const query = new URLSearchParams(search).get('snow')
  const value = (query ?? setting ?? 'auto').toString().trim().toLowerCase()
  if (['1', 'true', 'on', 'yes', 'preview'].includes(value)) return true
  if (['0', 'false', 'off', 'no'].includes(value)) return false
  if (query === '') return true
  return isSnowSeason(date)
}

export function snowCount(width, height) {
  return Math.min(40, Math.max(12, Math.round(width * height / 16000)))
}

export function createFlake(width, height, random = Math.random, initial = true) {
  const size = 0.65 + random() * 1.35
  return {
    x: random() * width,
    y: initial ? random() * height : -8 - random() * 28,
    speed: 7 + random() * 11,
    sway: 3 + random() * 9,
    phase: random() * Math.PI * 2,
    size,
    alpha: 0.2 + random() * 0.28,
    star: random() < 0.2,
    rotation: random() * Math.PI,
  }
}

export function barSurfaceY(x, bar) {
  if (!bar) return Infinity
  const radius = Math.min(26, bar.height / 2)
  if (x < bar.left + radius) {
    const dx = Math.max(0, bar.left + radius - x)
    return bar.top + radius - Math.sqrt(Math.max(0, radius * radius - dx * dx))
  }
  if (x > bar.right - radius) {
    const dx = Math.max(0, x - (bar.right - radius))
    return bar.top + radius - Math.sqrt(Math.max(0, radius * radius - dx * dx))
  }
  return bar.top
}

function interpolate(levels, position) {
  if (!levels?.length) return 0
  const index = Math.min(Math.max(0, levels.length - 2), Math.floor(position))
  const mix = position - index
  return levels.length > 1 ? levels[index] * (1 - mix) + levels[index + 1] * mix : levels[0]
}

export function snowBin(x, bar, count = SNOW_BINS) {
  if (!bar || bar.width <= 0) return 0
  return Math.min(count - 1, Math.max(0, Math.round((x - bar.left) / bar.width * (count - 1))))
}

export function driftAt(x, bar, levels, base = 0, cuts = []) {
  if (!bar || bar.width <= 0) return 0
  const t = Math.min(1, Math.max(0, (x - bar.left) / bar.width))
  const edge = Math.min(t * bar.width / 24, (1 - t) * bar.width / 24, 1)
  const fade = edge * edge * (3 - 2 * edge)
  const position = t * Math.max(0, levels.length - 1)
  const local = interpolate(levels, position)
  const removed = interpolate(cuts, position)
  const wave = 0.75 + 0.25 * Math.cos((t - 0.5) * Math.PI * 2)
  return Math.max(0, base + local - removed) * fade * wave
}

export function consumeSnow(x, bar, levels, targets, cuts, base, amount) {
  if (!bar || !levels.length || amount <= 0) return 0
  const center = snowBin(x, bar, levels.length)
  let consumed = 0
  for (let offset = -2; offset <= 2; offset++) {
    const index = center + offset
    if (index < 0 || index >= levels.length) continue
    const weight = [0.16, 0.34, 1, 0.34, 0.16][offset + 2]
    const available = Math.max(0, base + (levels[index] || 0) - (cuts[index] || 0))
    const take = Math.min(available, amount * weight)
    const local = Math.min(levels[index] || 0, take)
    levels[index] = Math.max(0, (levels[index] || 0) - local)
    targets[index] = Math.max(0, (targets[index] || 0) - local)
    cuts[index] = (cuts[index] || 0) + take - local
    consumed += take
  }
  return consumed
}
