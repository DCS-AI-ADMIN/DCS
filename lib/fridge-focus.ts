/** Move focus among editable fridge temperature inputs inside the sheet table. */
export function focusAdjacentTempInput(from: HTMLInputElement, dir: 1 | -1) {
  const root = from.closest('[role="table"]')
  if (!root) return false
  const nodes = Array.from(
    root.querySelectorAll<HTMLInputElement>('input.temp-input:not([readonly]):not(:disabled)'),
  )
  const index = nodes.indexOf(from)
  if (index < 0) return false
  const next = nodes[index + dir]
  if (!next) return false
  next.focus()
  next.select()
  return true
}
