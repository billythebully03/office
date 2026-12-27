import { useEffect, useRef, useState } from 'react'
import { GLASS_STYLE } from './AgentIdentity.jsx'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { parseMarkdown } from './markdown.js'
import { isStripedTableRow } from './scene/markdownLayout.js'
import { DESKTOP_WORKSPACE_QUERY } from './workspace.js'

function inline(runs) {
  return runs.map((run, index) => {
    let content = run.text
    if (run.italic) content = <em>{content}</em>
    if (run.bold) content = <strong>{content}</strong>
    return <span key={index}>{content}</span>
  })
}

function DocumentContent({ content }) {
  const blocks = parseMarkdown(content, { comments: true })
  return blocks.map((block, index) => {
    if (block.type === 'heading') {
      const Heading = `h${block.level}`
      return <Heading key={index} className="documentHeading">{inline(block.runs)}</Heading>
    }
    if (block.type === 'comment') return <aside key={index} className="documentComment" aria-label="Комментарий">{inline(block.runs)}</aside>
    if (block.type === 'table') return (
      <div className="documentTableWrap" key={index}>
        <table className="documentTable">
          <thead><tr>{block.header.map((cell, column) => <th key={column} scope="col" style={{ textAlign: block.align[column] }}>{inline(cell.runs)}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex} data-striped={isStripedTableRow(rowIndex + 1)}>{row.map((cell, column) => <td key={column} style={{ textAlign: block.align[column] }}>{inline(cell.runs)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    )
    if (block.type === 'file') return null
    return <p key={index} className="documentParagraph">{inline(block.runs)}</p>
  })
}

export function DocumentWorkspace({ file, open, sceneCanvasRef, onClose }) {
  const [entered, setEntered] = useState(false)
  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_WORKSPACE_QUERY).matches)
  const windowRef = useRef(null)
  const closeRef = useRef(null)
  const dragRef = useRef(null)

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_WORKSPACE_QUERY)
    const update = () => setDesktop(media.matches)
    update()
    if (media.addEventListener) media.addEventListener('change', update)
    else media.addListener?.(update)
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', update)
      else media.removeListener?.(update)
    }
  }, [])

  useEffect(() => {
    if (!open) { setEntered(false); return }
    windowRef.current?.style.setProperty('--document-drag', '0px')
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setEntered(true)) })
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    const timer = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
      if (event.key === 'Tab' && !desktop) {
        event.preventDefault()
        closeRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => { cancelAnimationFrame(timer); document.removeEventListener('keydown', onKey, true) }
  }, [open, onClose, desktop])

  function dragStart(event) {
    if (!open || desktop || (event.pointerType === 'mouse' && event.button !== 0)) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { id: event.pointerId, y: event.clientY, offset: 0 }
    windowRef.current?.setAttribute('data-dragging', 'true')
  }

  function dragMove(event) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    drag.offset = Math.max(0, event.clientY - drag.y)
    windowRef.current?.style.setProperty('--document-drag', `${drag.offset}px`)
  }

  function dragEnd(event) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    dragRef.current = null
    windowRef.current?.removeAttribute('data-dragging')
    if (event.type !== 'pointercancel' && drag.offset > 75) onClose()
    else windowRef.current?.style.setProperty('--document-drag', '0px')
  }

  const active = open && entered
  return (
    <div className="documentLayer" data-open={active ? 'true' : 'false'}>
      <div className="documentBackdrop" onClick={onClose} aria-hidden="true" />
      <section ref={windowRef} className="documentWindow" data-open={active ? 'true' : 'false'} role="dialog" aria-modal={!desktop} aria-label={file.name}>
        <LiquidGlass {...GLASS_STYLE} radius={28} sceneCanvasRef={sceneCanvasRef} />
        <div className="documentHandleArea" onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} aria-hidden="true"><span className="documentHandle" /></div>
        <button ref={closeRef} type="button" className="snowToggle documentClose" aria-label="Закрыть документ" tabIndex={open ? 0 : -1} onClick={onClose}>
          <LiquidGlass {...GLASS_STYLE} sceneCanvasRef={sceneCanvasRef} />
          <img className="snowIcon documentCloseIcon" src="/cross.png" alt="" width="26" height="26" draggable="false" />
        </button>
        <div className="documentScroll"><article className="documentContent"><DocumentContent content={file.content} /></article></div>
      </section>
    </div>
  )
}
