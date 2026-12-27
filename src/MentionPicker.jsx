import { ALL_AGENTS } from './agents.js'

export function MentionPicker({ open, agents, highlighted, onHighlight, onSelect, pickerRef }) {
  const visible = agents.length ? agents : ALL_AGENTS
  return (
    <div ref={pickerRef} id="mention-picker" className="mentionPicker" role="listbox" aria-label="Агенты" aria-hidden={!open} data-open={open ? 'true' : 'false'}>
      {visible.map((agent, index) => (
        <button
          key={agent.id}
          id={`mention-${agent.id}`}
          type="button"
          role="option"
          className="mentionOption"
          aria-label={`${agent.name} @${agent.id}`}
          aria-selected={index === highlighted}
          data-highlighted={index === highlighted ? 'true' : 'false'}
          style={{ '--mention-index': index }}
          tabIndex={open ? 0 : -1}
          onMouseDown={(event) => event.preventDefault()}
          onPointerEnter={() => onHighlight(index)}
          onClick={() => onSelect(agent)}
        >
          <img src={agent.image} alt="" width="30" height="30" draggable="false" />
          <span className="mentionLabel"><span className="mentionName">{agent.name}</span><span className="mentionHandle">@{agent.id}</span></span>
        </button>
      ))}
    </div>
  )
}
