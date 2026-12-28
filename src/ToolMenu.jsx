import { useEffect, useRef } from 'react'
import { CalendarDays, ImagePlus } from 'lucide-react'
import { TOOL_ITEMS } from './composerTools.js'

export function ToolMenu({ open, disabled = false, searchEnabled, usageVisible, onToggle, onClose, onMention, onSearch, onUsage, onPhoto, onCalendar, onMemory }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const outside = (event) => {
      if (!ref.current?.contains(event.target)) onClose()
    }
    const key = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); ref.current?.querySelector('.toolsBtn')?.focus(); return }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const buttons = [...(ref.current?.querySelectorAll('.toolDrop') || [])]
      if (!buttons.length) return
      event.preventDefault()
      const current = buttons.indexOf(document.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : current < 0 ? event.key === 'ArrowUp' ? buttons.length - 1 : 0 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next]?.focus()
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
        aria-haspopup="menu"
        disabled={disabled}
        onClick={onToggle}
      >
        <img src="/tools.png" alt="" width="22" height="22" className="toolsIcon" draggable="false" />
      </button>
      <div id="tools-menu" className="toolMenu" data-open={open ? 'true' : 'false'} aria-hidden={!open} role="menu" aria-label="Инструменты">
        {TOOL_ITEMS.map((tool, index) => (
          <button
            key={tool.id}
            type="button"
            className={`toolDrop toolDrop-${tool.id}${(tool.id === 'search' && searchEnabled) || (tool.id === 'usage' && usageVisible) ? ' is-active' : ''}`}
            style={{ '--tool-index': index }}
            role="menuitem"
            aria-label={tool.label}
            aria-pressed={tool.id === 'search' ? searchEnabled : tool.id === 'usage' ? usageVisible : undefined}
            tabIndex={open && !disabled ? 0 : -1}
            disabled={disabled}
            onPointerDown={tool.id === 'mention' ? (event) => event.preventDefault() : undefined}
            onMouseDown={tool.id === 'mention' ? (event) => event.preventDefault() : undefined}
            onClick={tool.id === 'mention' ? onMention : tool.id === 'search' ? onSearch : tool.id === 'usage' ? onUsage : tool.id === 'photo' ? onPhoto : tool.id === 'memory' ? onMemory : onCalendar}
          >
            {tool.image ? <img src={tool.image} alt="" width="22" height="22" draggable="false" /> : tool.icon === 'photo' ? <ImagePlus size={21} strokeWidth={1.8} aria-hidden="true" /> : <CalendarDays size={21} strokeWidth={1.8} aria-hidden="true" />}
            <span>{tool.label}</span>
            {(tool.id === 'search' && searchEnabled || tool.id === 'usage' && usageVisible) && <i aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  )
}
