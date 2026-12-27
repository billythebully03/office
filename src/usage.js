function plural(value, forms) {
  const number = Math.abs(value) % 100
  if (number >= 11 && number <= 14) return forms[2]
  const last = number % 10
  if (last === 1) return forms[0]
  if (last >= 2 && last <= 4) return forms[1]
  return forms[2]
}

export function formatUsage(usage = {}) {
  const tokens = Math.max(0, Math.floor(Number(usage.tokens) || 0))
  const requests = Math.max(0, Math.floor(Number(usage.requests) || 0))
  const format = (value) => new Intl.NumberFormat('ru-RU').format(value)
  return `${format(tokens)} ${plural(tokens, ['токен', 'токена', 'токенов'])} | ${format(requests)} ${plural(requests, ['запрос', 'запроса', 'запросов'])}`
}
