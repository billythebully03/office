import { Download, FileText } from 'lucide-react'
import { GLASS_STYLE } from './AgentIdentity.jsx'
import { LiquidGlass } from './glass/LiquidGlass.jsx'
import { downloadWorkspaceFile } from './workspace.js'

export function FileAttachment({ entry, onOpen, sceneCanvasRef }) {
  const { file } = entry
  return (
    <div className="filePlacement" style={{ left: entry.x, top: entry.y, width: entry.width, height: entry.height }}>
      <div className="filePlaque" data-file-id={file.id} data-message-id={entry.messageId}>
        <LiquidGlass {...GLASS_STYLE} radius={18} sceneCanvasRef={sceneCanvasRef} />
        <button
          type="button"
          className="fileOpen"
          aria-label={`Открыть файл ${file.name}`}
          aria-haspopup="dialog"
          onClick={(event) => { event.stopPropagation(); onOpen(entry, event.currentTarget) }}
        >
          <span className="fileIcon" aria-hidden="true"><FileText size={23} strokeWidth={1.65} /></span>
          <span className="fileInfo"><span className="fileTitle">{file.name}</span><span className="fileExtension">{file.extension}</span></span>
        </button>
        <button
          type="button"
          className="fileDownload"
          aria-label={`Скачать ${file.name}`}
          title="Скачать файл"
          onClick={(event) => { event.stopPropagation(); downloadWorkspaceFile(file) }}
        >
          <Download size={19} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
