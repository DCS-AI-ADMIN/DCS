/** Focus the next enabled field matching `selector` inside `root`, or return false. */
export function focusNextField(from: HTMLElement, selector: string, root?: ParentNode | null) {
  const scope = root ?? from.closest('form') ?? document
  const nodes = Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      return !el.disabled && !el.readOnly
    }
    if (el instanceof HTMLSelectElement) return !el.disabled
    return true
  })
  const index = nodes.indexOf(from)
  if (index < 0) return false
  const next = nodes[index + 1]
  if (!next) return false
  next.focus()
  if (next instanceof HTMLInputElement) next.select()
  return true
}
