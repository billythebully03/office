export const DEMO_FILE = {
  id: 'plan-27-december',
  name: 'План на 27 декабря',
  extension: 'txt',
  mimeType: 'text/plain;charset=utf-8',
  downloadFilename: 'plan-27-december.txt',
  content: '# План на 27 декабря\n\nпункт один\nпункт два\nпункт три',
  downloadContent: 'План на 27 декабря\n\nпункт один\nпункт два\nпункт три',
}

export const WORKSPACE_FILES = { [DEMO_FILE.id]: DEMO_FILE }
export const DESKTOP_WORKSPACE_QUERY = '(min-width: 900px) and (any-pointer: fine)'

export function workspacePanelWidth(width) {
  return Math.min(560, Math.max(340, width / 3))
}

export function workspaceFilename(file) {
  if (file?.downloadFilename) return String(file.downloadFilename).replace(/[\\/]/g, '-').trim() || 'file'
  let name = String(file?.name || 'Файл').replace(/[\\/]/g, '-').trim() || 'Файл'
  if (/[^\x00-\x7F]/.test(name) && /^[A-Za-z0-9._-]+$/.test(file?.id || '')) name = file.id
  const extension = String(file?.extension || '').replace(/^\./, '').trim()
  return extension && !name.toLowerCase().endsWith(`.${extension.toLowerCase()}`) ? `${name}.${extension}` : name
}

export function resolveWorkspaceFile(block, files = {}) {
  if (!block?.id) return null
  const provided = Array.isArray(files) ? files.find((file) => file?.id === block.id) : files?.[block.id]
  const known = WORKSPACE_FILES[block.id]
  const file = provided || known
  return { ...(known || {}), ...(provided || {}), id: block.id, name: String(block.name || file?.name || block.id), extension: String(block.extension || file?.extension || 'txt').replace(/^\./, ''), content: file?.content ?? '', mimeType: file?.mimeType || 'text/plain;charset=utf-8' }
}

export function downloadWorkspaceFile(file) {
  if (!file || typeof document === 'undefined') return false
  const blob = new Blob([file.downloadContent ?? file.content ?? ''], { type: file.mimeType || 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = workspaceFilename(file)
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  setTimeout(() => { link.remove(); URL.revokeObjectURL(url) }, 1000)
  return true
}
