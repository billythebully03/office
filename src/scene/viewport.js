export function getViewport(view = window) {
  const visual = view.visualViewport
  const layoutWidth = view.document?.documentElement?.clientWidth || view.innerWidth || 1
  const layoutHeight = view.innerHeight || view.document?.documentElement?.clientHeight || 1
  const unzoomed = !visual || Math.abs((visual.scale || 1) - 1) < 0.01
  const width = unzoomed && visual?.width ? Math.min(layoutWidth, visual.width) : layoutWidth
  const height = unzoomed && visual?.height ? Math.min(layoutHeight, visual.height) : layoutHeight
  const ratio = pixelRatio(view)
  const align = (value) => Math.round(Math.max(1, value) * ratio) / ratio
  return {
    width: align(width),
    height: align(height),
    top: unzoomed ? visual?.offsetTop || 0 : 0,
    left: unzoomed ? visual?.offsetLeft || 0 : 0,
  }
}

export function getLayoutViewport(view = window) {
  const width = view.document?.documentElement?.clientWidth || view.innerWidth || 1
  const height = view.innerHeight || view.document?.documentElement?.clientHeight || 1
  const ratio = pixelRatio(view)
  const align = (value) => Math.round(Math.max(1, value) * ratio) / ratio
  return { width: align(width), height: align(height) }
}

export function getKeyboardInset(view = window, layoutHeight = getLayoutViewport(view).height) {
  const visual = view.visualViewport
  if (!visual || Math.abs((visual.scale || 1) - 1) >= 0.01) return 0
  const visibleBottom = Math.min(layoutHeight, (visual.offsetTop || 0) + (visual.height || layoutHeight))
  const ratio = pixelRatio(view)
  return Math.max(0, Math.round((layoutHeight - visibleBottom) * ratio) / ratio)
}

export function pixelRatio(view = window) {
  return Math.min(view.devicePixelRatio || 1, 2)
}
