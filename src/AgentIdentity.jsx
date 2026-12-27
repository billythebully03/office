import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'

export const GLASS_STYLE = { isPill: true, radius: 999, glow: 0, shadow: 0, contour: 0.8 }

export function AgentIdentity({ agent, sceneCanvasRef }) {
  const [displayed, setDisplayed] = useState({ current: agent, previous: null, key: 0 })
  const [width, setWidth] = useState(74)
  const nameRef = useRef(null)

  useLayoutEffect(() => {
    if (nameRef.current) setWidth(Math.ceil(nameRef.current.getBoundingClientRect().width) + 32)
  }, [agent.id])

  useLayoutEffect(() => {
    if (displayed.current.id === agent.id) return
    setDisplayed((previous) => ({ current: agent, previous: previous.current, key: previous.key + 1 }))
  }, [agent, displayed.current.id])

  useEffect(() => {
    if (!displayed.previous) return
    const timer = setTimeout(() => setDisplayed((value) => ({ ...value, previous: null })), 360)
    return () => clearTimeout(timer)
  }, [displayed.key, displayed.previous])

  return (
    <div className="identity" data-agent={agent.id}>
      <div className="avatarFrame">
        {displayed.previous && <img key={`old-${displayed.key}`} src={displayed.previous.image} alt="" aria-hidden="true" className="avatar avatar-out" draggable="false" />}
        <img key={`new-${displayed.key}`} src={displayed.current.image} alt={displayed.current.name} className={`avatar${displayed.previous ? ' avatar-in' : ''}`} draggable="false" />
      </div>
      <div className="nameBadge" style={width ? { width } : undefined}>
        <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneCanvasRef} />
        <span ref={nameRef} className="nameSizer" aria-hidden="true">{agent.name}</span>
        {displayed.previous && <span key={`old-name-${displayed.key}`} className="nameText nameText-out" aria-hidden="true">{displayed.previous.name}</span>}
        <span key={`name-${displayed.key}`} className={`nameText${displayed.previous ? ' nameText-in' : ''}`} aria-hidden="true">{displayed.current.name}</span>
      </div>
    </div>
  )
}
