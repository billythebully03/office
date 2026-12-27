import { useEffect, useRef } from 'react'
import { CalendarDays, ImagePlus, Plus } from 'lucide-react'
import { GLASS_STYLE } from './AgentIdentity.jsx'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { TOOL_ITEMS } from './composerTools.js'

export function ToolMenu({ open, searchEnabled, usageVisible, sceneCanvasRef, onToggle, onClose, onMention, onSearch, onUsage, onPhoto, onCalendar }) {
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
        <Plus size={22} strokeWidth={1.8} className="toolsIcon" aria-hidden="true" />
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
            onClick={tool.id === 'mention' ? onMention : tool.id === 'search' ? onSearch : tool.id === 'usage' ? onUsage : tool.id === 'photo' ? onPhoto : onCalendar}
          >
            <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneCanvasRef} />
            {tool.image ? <img src={tool.image} alt="" width="20" height="20" draggable="false" /> : tool.icon === 'photo' ? <ImagePlus size={20} strokeWidth={1.8} aria-hidden="true" /> : <CalendarDays size={20} strokeWidth={1.8} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  )
}
