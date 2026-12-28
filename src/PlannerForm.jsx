import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ImagePlus } from 'lucide-react'
import { GLASS_STYLE } from './AgentIdentity.jsx'
import { LiquidGlass } from './glass/LiquidGlass.jsx'

export function PlannerForm({ entry, busy, sceneCanvasRef, onSubmit, onPhoto }) {
  const { form } = entry
  const [value, setValue] = useState('')
  const input = useRef(null)
  useEffect(() => { setValue('') }, [form.kind, form.step])
  useEffect(() => { if (['name', 'about'].includes(form.kind) && window.matchMedia('(any-pointer: fine)').matches) input.current?.focus({ preventScroll: true }) }, [form.kind])
  const submit = (event) => { event?.preventDefault(); if (busy || !value.trim()) return; onSubmit(value.trim(), form.kind); setValue('') }
  if (form.kind === 'review' || form.kind === 'proposal') return <div className="plannerForm plannerForm-actions" style={{ left: entry.x, top: entry.y, width: entry.width, height: entry.height }}>
    <LiquidGlass {...GLASS_STYLE} radius={22} sceneCanvasRef={sceneCanvasRef} />
    <div className="plannerFormActions"><button type="button" className="plannerPrimary" disabled={busy} onClick={() => onSubmit('', form.kind, 'confirm', form.jobId)}>{form.button || 'Всё верно'}<ArrowRight size={16} aria-hidden="true" /></button><button type="button" className="plannerSecondary" disabled={busy} onClick={() => onSubmit('', form.kind, 'edit', form.jobId)}>{form.edit || 'Поправить'}</button></div>
  </div>
  return <form className={`plannerForm plannerForm-${form.kind}`} style={{ left: entry.x, top: entry.y, width: entry.width, height: entry.height }} onSubmit={submit}>
    <LiquidGlass {...GLASS_STYLE} radius={22} sceneCanvasRef={sceneCanvasRef} />
    <label htmlFor={`planner-${form.kind}`}>{form.label}</label>
    <div className="plannerFormRow"><input ref={input} id={`planner-${form.kind}`} value={value} onChange={(event) => setValue(event.target.value)} placeholder={form.placeholder} autoComplete={form.kind === 'name' ? 'given-name' : 'off'} disabled={busy} /><button type="submit" className="plannerPrimary" disabled={busy || !value.trim()}>{form.button || 'Продолжить'}<ArrowRight size={16} aria-hidden="true" /></button></div>
    {(form.photo || form.skip) && <div className="plannerFormExtra">{form.photo && <button type="button" className="plannerPhoto" onClick={() => onPhoto(true)} disabled={busy}><ImagePlus size={16} aria-hidden="true" />{form.photo}</button>}{form.skip && <button type="button" className="plannerSkip" onClick={() => onSubmit('Пока пропустить', form.kind)} disabled={busy}>{form.skip}</button>}</div>}
  </form>
}
