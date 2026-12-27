export function formHeight(form, width = 680) {
  if (!form) return 0
  if (form.kind === 'review' || form.kind === 'proposal') return 62
  if (form.kind === 'schedule') return 118
  return 84
}
