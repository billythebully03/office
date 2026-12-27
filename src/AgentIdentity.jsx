import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { agentTeam, teamLabel } from './agents.js'

export const GLASS_STYLE = { isPill: true, radius: 999, glow: 0, shadow: 0, contour: 0.8 }

export function AgentIdentity({ agent, agents, sceneCanvasRef }) {
  const team = agentTeam(agents?.length ? agents : [agent])
  const signature = team.map((item) => item.id).join(',')
  const label = teamLabel(team)
  const [displayed, setDisplayed] = useState({ current: team, previous: null, key: 0 })
  const [width, setWidth] = useState(74)
  const nameRef = useRef(null)
  const currentSignature = displayed.current.map((item) => item.id).join(',')

  useLayoutEffect(() => {
    if (nameRef.current) setWidth(Math.ceil(nameRef.current.getBoundingClientRect().width) + 32)
  }, [label])

  useLayoutEffect(() => {
    if (currentSignature === signature) return
    setDisplayed((previous) => ({ current: team, previous: previous.current, key: previous.key + 1 }))
  }, [signature, currentSignature])

  useEffect(() => {
    if (!displayed.previous) return
    const timer = setTimeout(() => setDisplayed((value) => ({ ...value, previous: null })), 360)
    return () => clearTimeout(timer)
  }, [displayed.key, displayed.previous])

  const avatars = (items, outgoing = false) => items.slice(0, 3).map((item, index) => <img key={`${outgoing ? 'old' : 'new'}-${displayed.key}-${item.id}`} src={item.image} alt={outgoing ? '' : item.name} aria-hidden={outgoing || undefined} className={`avatar${items.length > 1 ? ` avatar-team avatar-team-${index}` : ''}${outgoing ? ' avatar-out' : displayed.previous ? ' avatar-in' : ''}`} draggable="false" />)
  const count = Math.min(displayed.current.length, 3)

  return (
    <div className={`identity${count > 1 ? ' identity-team' : ''}`} data-agent={team[0].id} data-agents={signature} aria-label={label}>
      <div className={`avatarFrame${count > 1 ? ` avatarFrame-team team-count-${count}` : ''}`}>
        {displayed.previous && avatars(displayed.previous, true)}
        {avatars(displayed.current)}
      </div>
      <div className="nameBadge" style={width ? { width } : undefined}>
        <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneCanvasRef} />
        <span ref={nameRef} className="nameSizer" aria-hidden="true">{label}</span>
        {displayed.previous && <span key={`old-name-${displayed.key}`} className="nameText nameText-out" aria-hidden="true">{teamLabel(displayed.previous)}</span>}
        <span key={`name-${displayed.key}`} className={`nameText${displayed.previous ? ' nameText-in' : ''}`} aria-hidden="true">{teamLabel(displayed.current)}</span>
      </div>
    </div>
  )
}
