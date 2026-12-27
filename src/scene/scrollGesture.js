export function gestureAxis(dx, dy) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return null
  return Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y'
}
