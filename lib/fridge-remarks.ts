export type RemarkNote = {
  fridge_log_id: string
  business_date: string
  remark: string | null
}

/**
 * Latest note on or before the day, one index lookup per container.
 * Reading every historical note blocks the route list for minutes once the yard has a long remark history.
 */
export async function loadLatestRemarks(
  logIds: string[],
  loadLatest: (logId: string) => PromiseLike<{ data: RemarkNote[] | null; error: { message: string } | null }>,
) {
  const notes: RemarkNote[] = []
  const batchSize = 20
  for (let i = 0; i < logIds.length; i += batchSize) {
    const batch = logIds.slice(i, i + batchSize)
    const pages = await Promise.all(
      batch.map(async (logId) => {
        const { data, error } = await loadLatest(logId)
        if (error) throw new Error(error.message)
        return data?.[0] ?? null
      }),
    )
    for (const row of pages) if (row) notes.push(row)
  }
  return notes
}

/** Page through notes so a long history is not cut off at the API row cap. */
export async function loadRemarkNotes(
  loadPage: (from: number, to: number) => PromiseLike<{ data: RemarkNote[] | null; error: { message: string } | null }>,
) {
  const notes: RemarkNote[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await loadPage(from, from + 999)
    if (error) throw new Error(error.message)
    notes.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return notes
}

/** Latest remark on or before `date`. An empty remark stops an older one from carrying forward. */
export function remarkAsOf(notes: RemarkNote[], date: string) {
  const best = new Map<string, { business_date: string; remark: string }>()
  for (const note of notes) {
    const day = note.business_date.slice(0, 10)
    if (day > date) continue
    const prev = best.get(note.fridge_log_id)
    if (!prev || day > prev.business_date) {
      best.set(note.fridge_log_id, { business_date: day, remark: (note.remark ?? '').trim() })
    }
  }
  const out = new Map<string, string>()
  for (const [id, row] of best) out.set(id, row.remark)
  return out
}
