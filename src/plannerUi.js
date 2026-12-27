export function formHeight(form, width = 680) {
  if (!form) return 0
  if (form.kind === 'review' || form.kind === 'proposal') return 70
  if (form.kind === 'schedule') return width < 400 ? 170 : 158
  return width < 400 ? 132 : 124
}
