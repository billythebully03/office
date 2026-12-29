export function readLike(id, storage) { try { const target = storage || globalThis.localStorage; return Boolean(id && target?.getItem(`office-like:${id}`) === '1') } catch { return false } }

export function saveLike(id, liked, storage) { try { const target = storage || globalThis.localStorage; if (!id || !target) return; if (liked) target.setItem(`office-like:${id}`, '1'); else target.removeItem(`office-like:${id}`) } catch {} }

export async function copyMessage(text, navigatorObject = globalThis.navigator, documentObject = globalThis.document) {
  if (navigatorObject?.clipboard?.writeText) {
    try { await navigatorObject.clipboard.writeText(text); return true } catch {}
  }
  if (!documentObject?.body) return false
  const field = documentObject.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  field.style.pointerEvents = 'none'
  documentObject.body.append(field)
  const active = documentObject.activeElement
  field.select()
  let copied = false
  try { copied = Boolean(documentObject.execCommand?.('copy')) } catch {}
  field.remove()
  active?.focus?.({ preventScroll: true })
  return copied
}

export async function forwardMessage(text, navigatorObject = globalThis.navigator, documentObject = globalThis.document) {
  if (navigatorObject?.share) {
    try { await navigatorObject.share({ text }); return 'shared' } catch (error) { if (error?.name === 'AbortError') return 'cancelled' }
  }
  return await copyMessage(text, navigatorObject, documentObject) ? 'copied' : 'failed'
}
