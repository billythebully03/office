import { useEffect, useRef } from 'react'
import { GLASS_STYLE } from './AgentIdentity.jsx'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { TOOL_ITEMS } from './composerTools.js'

export function ToolMenu({ open, searchEnabled, usageVisible, sceneCanvasRef, onToggle, onClose, onMention, onSearch, onUsage }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const outside = (event) => {
      if (!ref.current?.contains(event.target)) onClose()
    }
    const key = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open, onClose])

  return (
    <div className="toolsWrap" ref={ref}>
      <button
        type="button"
        className={`toolsBtn${searchEnabled ? ' is-search-active' : ''}`}
        aria-label="Инструменты"
        aria-expanded={open}
        aria-controls="tools-menu"
        onClick={onToggle}
      >
        <img src="/tools.png" alt="" width="22" height="22" className="toolsIcon" draggable="false" />
      </button>
      <div id="tools-menu" className="toolMenu" data-open={open ? 'true' : 'false'} aria-hidden={!open}>
        {TOOL_ITEMS.map((tool, index) => (
          <button
            key={tool.id}
            type="button"
            className={`toolDrop toolDrop-${tool.id}${(tool.id === 'search' && searchEnabled) || (tool.id === 'usage' && usageVisible) ? ' is-active' : ''}`}
            style={{ '--tool-x': `${tool.x}px`, '--tool-y': `${tool.y}px`, '--tool-delay': `${tool.delay}ms`, '--tool-close-delay': `${(TOOL_ITEMS.length - index - 1) * 35}ms` }}
            aria-label={tool.label}
            aria-pressed={tool.id === 'search' ? searchEnabled : tool.id === 'usage' ? usageVisible : undefined}
            tabIndex={open ? 0 : -1}
            onPointerDown={tool.id === 'mention' ? (event) => event.preventDefault() : undefined}
            onMouseDown={tool.id === 'mention' ? (event) => event.preventDefault() : undefined}
            onClick={tool.id === 'mention' ? onMention : tool.id === 'search' ? onSearch : onUsage}
          >
            <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneCanvasRef} />
            <img src={tool.image} alt="" width="20" height="20" draggable="false" />
          </button>
        ))}
      </div>
    </div>
  )
}
