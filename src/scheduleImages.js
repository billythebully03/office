const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function dataUrl(blob) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob) }) }

export async function scheduleImage(file) {
  if (!TYPES.has(file.type)) throw new Error('Подойдут PNG, JPEG или WebP.')
  if (file.size > 12 * 1024 * 1024) throw new Error('Фото слишком большое. Выбери до 12 МБ.')
  const source = await dataUrl(file)
  const image = new Image(); image.src = source
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('Не удалось открыть фото. Попробуй другое.')) })
  const ratio = Math.min(1, 1400 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * ratio)); canvas.height = Math.max(1, Math.round(image.height * ratio))
  const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, canvas.width, canvas.height)
  let output = canvas.toDataURL('image/jpeg', 0.86)
  if (file.type === 'image/png' && file.size < 900_000 && ratio === 1) output = source
  if (output.length > 2_000_000) output = canvas.toDataURL('image/jpeg', 0.7)
  const [header, data] = output.split(','); const mimeType = header.match(/data:([^;]+)/)?.[1] || 'image/jpeg'
  return { id: globalThis.crypto?.randomUUID?.() || String(Date.now()), name: file.name, data, mimeType, preview: output }
}
