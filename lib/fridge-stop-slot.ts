/** First reading slot strictly after the freeze-stop time. Null if stop is at or after the last slot. */
export function freezeStopLabelSlot(slotKeys: string[], stopTime: string) {
  return [...slotKeys].sort().find((key) => key > stopTime) ?? null
}

/** Match customer-sheet SQL `FMHH24:MI`：8:05停、20:45停. */
export function freezeStopLabel(stopTime: string) {
  const [hour, minute] = stopTime.split(':')
  return `${Number(hour)}:${minute}停`
}

export function isFreezeStopLabel(display: string | undefined) {
  return Boolean(display && /^\d{1,2}:\d{2}停$/.test(display))
}
