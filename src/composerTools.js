const radius = 72
const arcStart = -110
const arcStep = 20
const arcPoint = (index) => {
  const angle = (arcStart + index * arcStep) * Math.PI / 180
  return { x: Math.round(Math.cos(angle) * radius * 100) / 100, y: Math.round(Math.sin(angle) * radius * 100) / 100 }
}

export const TOOL_ITEMS = [
  { id: 'mention', label: 'Упомянуть агента', image: '/mention.png', ...arcPoint(0), delay: 0 },
  { id: 'photo', label: 'Фото расписания', icon: 'photo', ...arcPoint(1), delay: 35 },
  { id: 'calendar', label: 'Показать календарь', icon: 'calendar', ...arcPoint(2), delay: 70 },
  { id: 'search', label: 'Поиск в интернете', image: '/net.png', ...arcPoint(3), delay: 105 },
  { id: 'usage', label: 'Использование', image: '/usage.png', ...arcPoint(4), delay: 140 },
]
