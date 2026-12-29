export function formatResponseTime(milliseconds) {
  const seconds = Math.max(0, Math.floor((Number.isFinite(milliseconds) ? milliseconds : 0) / 1000))
  if (Number.isFinite(milliseconds) && milliseconds < 1000) return '<1с'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  if (hours) return `${hours}ч ${minutes}м ${remainder}с`
  if (minutes) return `${minutes}м ${remainder}с`
  return `${remainder}с`
}
