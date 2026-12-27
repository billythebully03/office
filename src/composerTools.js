const radius = 72
const arcStart = -100
const arcStep = 37.5
const arcPoint = (index) => {
  const angle = (arcStart + index * arcStep) * Math.PI / 180
  return { x: Math.round(Math.cos(angle) * radius * 100) / 100, y: Math.round(Math.sin(angle) * radius * 100) / 100 }
}

export const TOOL_ITEMS = [
  { id: 'mention', label: 'Упомянуть агента', image: '/mention.png', ...arcPoint(0), delay: 0 },
  { id: 'search', label: 'Поиск в интернете', image: '/net.png', ...arcPoint(1), delay: 45 },
  { id: 'usage', label: 'Использование', image: '/usage.png', ...arcPoint(2), delay: 90 },
]
