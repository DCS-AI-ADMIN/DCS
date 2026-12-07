import { resolveWritableDirectoryHandle, sheetDirectoryHandleKey } from '@/lib/directory-handle-store'
import { exportFileName } from '@/lib/export-file-name'
import { buildStoreZip } from '@/lib/zip-store'
import {
  exportDateFolderSegments,
  sheetBundleExportRootStorageKey,
} from '@/lib/pdf-export-paths'

export type SheetBundleCustomer = {
  id: string
  name: string
}

type DirHandle = FileSystemDirectoryHandle

async function fetchPdf(url: string, fallbackName: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下載失敗（${res.status}）：${fallbackName}`)
  const data = new Uint8Array(await res.arrayBuffer())
  return { data, name: fileNameFromResponse(res, fallbackName) }
}

function fileNameFromResponse(res: Response, fallback: string) {
  const cd = res.headers.get('Content-Disposition') || ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1])
    } catch {
      return star[1]
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(cd)
  return plain?.[1]?.trim() || fallback
}

async function ensurePath(root: DirHandle, segments: string[]) {
  let dir = root
  for (const name of segments) {
    dir = await dir.getDirectoryHandle(name, { create: true })
  }
  return dir
}

async function writeFile(dir: DirHandle, name: string, data: Uint8Array) {
  const handle = await dir.getFileHandle(name, { create: true })
  const writable = await handle.createWritable()
  await writable.write(data)
  await writable.close()
}

function pdfQuery(live: boolean) {
  return live ? '?download&live=1' : '?download'
}

export function getRememberedSheetBundleRoot(yard: string, configuredRoot = '') {
  if (typeof window === 'undefined') return configuredRoot
  return localStorage.getItem(sheetBundleExportRootStorageKey(yard)) || configuredRoot
}

export function rememberSheetBundleRoot(yard: string, path: string) {
  const next = path.trim()
  const key = sheetBundleExportRootStorageKey(yard)
  if (!next) {
    localStorage.removeItem(key)
    return
  }
  localStorage.setItem(key, next)
}

export function rememberSheetBundleChosenDirectory(yard: string, previousHint: string, folderName: string) {
  const name = folderName.trim()
  if (!name) {
    rememberSheetBundleRoot(yard, previousHint)
    return previousHint
  }
  const base = previousHint.trim()
  const next = base
    ? /[/\\]/.test(base)
      ? base.replace(/[/\\]+$/, '').replace(/[^/\\]+$/, name)
      : name
    : name
  rememberSheetBundleRoot(yard, next)
  return next
}

type BuiltFile = { folder: string[]; name: string; data: Uint8Array }

async function buildSheetBundleFiles(
  yard: string,
  date: string,
  opts: {
    live: boolean
    includeFuel: boolean
    customers: SheetBundleCustomer[]
  },
): Promise<BuiltFile[]> {
  const q = pdfQuery(opts.live)
  const folder = exportDateFolderSegments(date)
  const files: BuiltFile[] = []

  const internalName = exportFileName({ type: '雪櫃表', yard, date }, 'pdf')
  const internal = await fetchPdf(`/${yard}/documents/internal/${date}${q}`, internalName)
  files.push({ folder, name: internalName, data: internal.data })

  for (const customer of opts.customers) {
    const pdf = await fetchPdf(
      `/${yard}/documents/customer/${date}/${customer.id}${q}`,
      exportFileName({ customer: customer.name, type: '雪櫃表', yard, date }, 'pdf'),
    )
    files.push({ folder, name: pdf.name, data: pdf.data })
  }

  if (opts.includeFuel) {
    const fuelName = exportFileName({ type: '油表', yard, date }, 'pdf')
    const fuel = await fetchPdf(`/${yard}/documents/fuel/${date}${q}`, fuelName)
    files.push({ folder, name: fuelName, data: fuel.data })
  }

  return files
}

export async function exportSheetBundleToDirectory(
  yard: string,
  date: string,
  root: DirHandle,
  opts: {
    live: boolean
    includeFuel: boolean
    customers: SheetBundleCustomer[]
  },
) {
  const files = await buildSheetBundleFiles(yard, date, opts)
  for (const file of files) {
    const dir = await ensurePath(root, file.folder)
    await writeFile(dir, file.name, file.data)
  }
  return { count: files.length, folder: files[0]?.folder.join('/') ?? '' }
}

export async function exportSheetBundleAsZip(
  yard: string,
  date: string,
  opts: {
    live: boolean
    includeFuel: boolean
    customers: SheetBundleCustomer[]
  },
) {
  const files = await buildSheetBundleFiles(yard, date, opts)
  return {
    count: files.length,
    folder: files[0]?.folder.join('/') ?? '',
    zip: await buildStoreZip(
      files.map((f) => ({
        path: [...f.folder, f.name].join('/'),
        data: f.data,
      })),
    ),
  }
}

/** Write into the remembered folder when permission is already granted; otherwise download one ZIP. */
export async function saveSheetBundleLocally(
  yard: string,
  date: string,
  opts: {
    live: boolean
    includeFuel: boolean
    customers: SheetBundleCustomer[]
  },
) {
  if (canUseDirectoryPicker()) {
    const root = await resolveWritableDirectoryHandle(sheetDirectoryHandleKey(yard))
    if (root) {
      const saved = await exportSheetBundleToDirectory(yard, date, root, opts)
      return { mode: 'directory' as const, folderName: root.name, ...saved }
    }
  }
  const packed = await exportSheetBundleAsZip(yard, date, opts)
  downloadBlob(packed.zip, `雪櫃油表_${date}_${yard}.zip`)
  return { mode: 'zip' as const, count: packed.count, folder: packed.folder }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function canUseDirectoryPicker() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}
