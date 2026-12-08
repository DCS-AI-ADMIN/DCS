/** 停凍預設：唔遲過離場當日嘅入場時刻（不能超時）。 */
export function cappedFreezeStop(entryDate: string, entryTime: string, sheetDate: string, exitTime: string) {
  if (entryDate >= sheetDate) return entryTime
  return exitTime && exitTime < entryTime ? exitTime : entryTime
}

/**
 * 離場對話框嘅預設停凍時間。
 * 即時停凍跟實離場時間，包括已超入場時刻；否則沿用不能超時嘅上限。
 */
export function defaultCheckoutFreezeStop(input: {
  instant: boolean
  entryDate: string
  entryTime: string
  sheetDate: string
  exitTime: string
}) {
  if (input.instant) return input.exitTime
  return cappedFreezeStop(input.entryDate, input.entryTime, input.sheetDate, input.exitTime)
}
