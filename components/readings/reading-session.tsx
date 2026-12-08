'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { saveReading } from '@/app/(app)/[yard]/fridge/actions'
import { ReadingFocus } from '@/components/readings/reading-focus'
import { ReadingList, type ReadingItem, type ReadingLive } from '@/components/readings/reading-list'
import type { ReadingStatus } from '@/lib/fridge-types'
import {
  firstPendingIndex,
  initialSaveKey,
  isReadingDone,
  nextPendingIndex,
  parseReadingInput,
  readingSaveKey,
  type ReadingDraft,
} from '@/lib/reading-walk'

function seedDraft(item: ReadingItem): ReadingDraft {
  return {
    text: item.initial?.value != null ? item.initial.value.toFixed(1) : '',
    status: item.initial?.status ?? 'normal',
    setPoint: item.setPoint,
    recordedAt: item.initial?.recordedAt ?? null,
    save: 'idle',
  }
}

export function ReadingSession({
  date,
  slot,
  items,
  editable,
  canEditSetPoint = false,
  initialView = 'focus',
  renderActions,
}: {
  date: string
  slot: string
  items: ReadingItem[]
  editable: boolean
  canEditSetPoint?: boolean
  initialView?: 'focus' | 'list'
  renderActions?: (item: ReadingItem) => ReactNode
}) {
  const router = useRouter()
  const [view, setView] = useState<'focus' | 'list'>(initialView)
  const [index, setIndex] = useState(() =>
    firstPendingIndex(
      new Set(items.filter((item) => isReadingDone(item.initial)).map((item) => item.id)),
      items.map((item) => item.id),
    ),
  )
  const [drafts, setDrafts] = useState(() => Object.fromEntries(items.map((item) => [item.id, seedDraft(item)])))
  const [done, setDone] = useState(
    () => new Set(items.filter((item) => isReadingDone(item.initial)).map((item) => item.id)),
  )

  const draftsRef = useRef(drafts)
  const doneRef = useRef(done)
  const itemsRef = useRef(items)
  const indexRef = useRef(index)
  const viewRef = useRef(view)
  const savedKey = useRef(new Map<string, string>())
  const inflightKey = useRef(new Map<string, string>())
  const generation = useRef(new Map<string, number>())
  const mutationIds = useRef(new Map<string, string>())
  const liveRef = useRef(new Map<string, ReadingLive>())
  const skipBlurRef = useRef(false)
  const savedInit = useRef(false)

  if (!savedInit.current) {
    savedInit.current = true
    for (const item of items) {
      const key = initialSaveKey(item.initial)
      if (key) savedKey.current.set(item.id, key)
    }
  }

  draftsRef.current = drafts
  itemsRef.current = items
  indexRef.current = index
  viewRef.current = view

  useEffect(() => {
    if (view === 'focus') skipBlurRef.current = false
  }, [view])

  useEffect(() => {
    if (index > items.length - 1) setIndex(Math.max(0, items.length - 1))
  }, [index, items.length])

  useEffect(() => {
    let changed = false
    const next = { ...draftsRef.current }
    for (const item of items) {
      const serverAt = item.initial?.recordedAt ?? null
      const local = next[item.id]
      if (!local) {
        next[item.id] = seedDraft(item)
        const key = initialSaveKey(item.initial)
        if (key) savedKey.current.set(item.id, key)
        markDone(item.id, isReadingDone(item.initial))
        changed = true
        continue
      }
      if (local.save === 'saving') continue
      if (serverAt && serverAt !== local.recordedAt) {
        next[item.id] = seedDraft(item)
        const key = initialSaveKey(item.initial)
        if (key) savedKey.current.set(item.id, key)
        else savedKey.current.delete(item.id)
        markDone(item.id, isReadingDone(item.initial))
        changed = true
      }
    }
    if (changed) {
      draftsRef.current = next
      setDrafts(next)
    }
    // markDone is stable for the life of the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  function markDone(id: string, value: boolean) {
    if (doneRef.current.has(id) === value) return
    const next = new Set(doneRef.current)
    if (value) next.add(id)
    else next.delete(id)
    doneRef.current = next
    setDone(next)
  }

  function patch(id: string, partial: Partial<ReadingDraft>) {
    const current = draftsRef.current[id]
    if (!current) return
    draftsRef.current = { ...draftsRef.current, [id]: { ...current, ...partial } }
    setDrafts(draftsRef.current)
  }

  function mutationId(id: string) {
    let idv = mutationIds.current.get(id)
    if (!idv) {
      idv = crypto.randomUUID()
      mutationIds.current.set(id, idv)
    }
    return idv
  }

  async function persist(
    item: ReadingItem,
    snap: { text: string; status: ReadingStatus },
    force = false,
  ): Promise<boolean> {
    const parsed = parseReadingInput(snap.text)
    if (!parsed.ok) return false
    const key = readingSaveKey(parsed.display, snap.status)
    if (!force && inflightKey.current.get(item.id) === key) return true
    if (!force && savedKey.current.get(item.id) === key) {
      markDone(item.id, parsed.value !== null || snap.status !== 'normal')
      return true
    }

    const gen = (generation.current.get(item.id) ?? 0) + 1
    generation.current.set(item.id, gen)
    inflightKey.current.set(item.id, key)
    const recordedAt = draftsRef.current[item.id]?.recordedAt ?? item.initial?.recordedAt ?? null
    markDone(item.id, parsed.value !== null || snap.status !== 'normal')
    patch(item.id, { text: parsed.display, status: snap.status, save: 'saving', error: undefined })

    const res = await saveReading({
      logId: item.id,
      date,
      slot,
      value: parsed.value,
      status: snap.status,
      mutationId: mutationId(item.id),
      expectedRecordedAt: recordedAt,
      force,
    })

    if (generation.current.get(item.id) !== gen) return true
    inflightKey.current.delete(item.id)

    const current = draftsRef.current[item.id]
    const same =
      !current ||
      (current.status === snap.status &&
        (current.text.trim() === snap.text.trim() || current.text === parsed.display))

    if (res.error) {
      const previous = savedKey.current.get(item.id)
      if (previous) {
        const [display, status] = previous.split('|') as [string, ReadingStatus]
        markDone(item.id, display !== '' || status !== 'normal' || isReadingDone(item.initial))
      } else {
        markDone(item.id, isReadingDone(item.initial))
      }
      if (same) patch(item.id, { save: 'error', error: res.error })
      const at = itemsRef.current.findIndex((row) => row.id === item.id)
      if (at >= 0) setIndex(at)
      setView('focus')
      toast.error(`${item.containerNo}：${res.error}`, {
        duration: res.conflict ? 8000 : undefined,
        action: res.conflict
          ? { label: '強制覆寫', onClick: () => void persist(item, snap, true) }
          : undefined,
        cancel: res.conflict ? { label: '重載', onClick: () => router.refresh() } : undefined,
      })
      return false
    }

    savedKey.current.set(item.id, key)
    mutationIds.current.set(item.id, crypto.randomUUID())
    patch(item.id, {
      save: 'idle',
      recordedAt: res.recordedAt ?? recordedAt,
      error: undefined,
      ...(same ? { text: parsed.display, status: snap.status } : {}),
    })
    return true
  }

  function commitCurrent(options?: { toast?: boolean }): 'invalid' | 'ok' {
    if (!editable) return 'ok'
    const item = itemsRef.current[indexRef.current]
    const draft = item ? draftsRef.current[item.id] : undefined
    if (!item || !draft) return 'ok'
    const parsed = parseReadingInput(draft.text)
    if (!parsed.ok) {
      patch(item.id, { save: 'error', error: parsed.error })
      if (options?.toast) toast.error(`${item.containerNo}：${parsed.error}`)
      return 'invalid'
    }
    const key = readingSaveKey(parsed.display, draft.status)
    const previous = savedKey.current.get(item.id)
    const hasEntry = parsed.value !== null || draft.status !== 'normal'
    if (previous === key) {
      if (draft.text !== parsed.display) patch(item.id, { text: parsed.display, error: undefined, save: 'idle' })
      if (hasEntry) markDone(item.id, true)
      return 'ok'
    }
    if (!hasEntry && previous == null) return 'ok'
    void persist(item, { text: draft.text, status: draft.status })
    return 'ok'
  }

  function goNext() {
    if (commitCurrent({ toast: true }) === 'invalid') return
    const rows = itemsRef.current
    const from = indexRef.current
    if (!editable) {
      if (from < rows.length - 1) setIndex(from + 1)
      return
    }
    const pending = nextPendingIndex(doneRef.current, rows.map((row) => row.id), from)
    if (pending != null) {
      setIndex(pending)
      return
    }
    const current = rows[from]
    if (current && !doneRef.current.has(current.id)) toast.info(`${current.containerNo} 未抄溫度`)
  }

  function goPrev() {
    if (indexRef.current <= 0) return
    if (commitCurrent({ toast: true }) === 'invalid') return
    setIndex(indexRef.current - 1)
  }

  function flushLive() {
    for (const [id, snap] of liveRef.current) {
      patch(id, {
        text: snap.text,
        status: snap.status,
        setPoint: snap.setPoint,
        recordedAt: snap.recordedAt,
      })
    }
    liveRef.current.clear()
  }

  function openFocus(id?: string) {
    flushLive()
    if (id) {
      const at = itemsRef.current.findIndex((item) => item.id === id)
      if (at >= 0) setIndex(at)
    }
    setView('focus')
  }

  function showList() {
    if (commitCurrent({ toast: true }) === 'invalid') return
    liveRef.current.clear()
    setView('list')
  }

  function onLive(id: string, snap: ReadingLive) {
    if (viewRef.current === 'focus') {
      if (id === itemsRef.current[indexRef.current]?.id) return
      const parsed = parseReadingInput(snap.text)
      if (parsed.ok) savedKey.current.set(id, readingSaveKey(parsed.display, snap.status))
      patch(id, {
        text: snap.text,
        status: snap.status,
        setPoint: snap.setPoint,
        recordedAt: snap.recordedAt,
        save: 'idle',
      })
      return
    }
    liveRef.current.set(id, snap)
  }

  function onItemDone(id: string, value: boolean) {
    markDone(id, value)
    const snap = liveRef.current.get(id)
    if (!snap) return
    const parsed = parseReadingInput(snap.text)
    if (!parsed.ok) return
    savedKey.current.set(id, readingSaveKey(parsed.display, snap.status))
    patch(id, {
      text: parsed.display,
      status: snap.status,
      setPoint: snap.setPoint,
      recordedAt: snap.recordedAt,
      save: 'idle',
      error: undefined,
    })
  }

  const current = items[index] ?? items[0]
  const draft = current ? drafts[current.id] : undefined
  if (!current || !draft) return null

  if (view === 'list') {
    const shown = items.map((item) => {
      const row = drafts[item.id]
      if (!row) return item
      const parsed = parseReadingInput(row.text)
      return {
        ...item,
        setPoint: row.setPoint,
        seedText: row.text,
        initial: {
          value: parsed.ok ? parsed.value : (item.initial?.value ?? null),
          status: row.status,
          confirmed: item.initial?.confirmed,
          isEstimated: item.initial?.isEstimated,
          recordedAt: row.recordedAt,
        },
      }
    })
    return (
      <ReadingList
        date={date}
        slot={slot}
        items={shown}
        editable={editable}
        canEditSetPoint={canEditSetPoint}
        done={done}
        onDoneChange={onItemDone}
        onLiveChange={onLive}
        onOpenFocus={openFocus}
        skipBlurRef={skipBlurRef}
        toolbar={
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault()
              skipBlurRef.current = true
            }}
            onClick={() => openFocus()}
            className="h-9 shrink-0 rounded-md border bg-card px-3 text-sm font-medium"
          >
            逐隻
          </button>
        }
        renderActions={renderActions}
      />
    )
  }

  return (
    <ReadingFocus
      index={Math.min(index, items.length - 1)}
      count={items.length}
      doneCount={done.size}
      item={current}
      draft={draft}
      done={done.has(current.id)}
      editable={editable}
      canEditSetPoint={canEditSetPoint}
      actions={renderActions?.(current)}
      onText={(text) => {
        patch(current.id, {
          text,
          error: undefined,
          save: draftsRef.current[current.id]?.save === 'saving' ? 'saving' : 'idle',
        })
      }}
      onToggleSign={() => {
        const row = draftsRef.current[current.id]
        if (!row) return
        const text = row.text.startsWith('-') ? row.text.slice(1) : `-${row.text}`
        patch(current.id, { text, error: undefined })
        const parsed = parseReadingInput(text)
        if (!parsed.ok) return
        if (parsed.value !== null || savedKey.current.has(current.id)) {
          void persist(current, { text, status: row.status })
        }
      }}
      onStatus={(status) => {
        const row = draftsRef.current[current.id]
        if (!row) return
        const next = status === row.status ? 'normal' : status
        patch(current.id, { status: next })
        void persist(current, { text: row.text, status: next })
      }}
      onSetPoint={(value) => patch(current.id, { setPoint: value })}
      onBlurCommit={() => commitCurrent()}
      onPrev={goPrev}
      onNext={goNext}
      onShowList={showList}
    />
  )
}
