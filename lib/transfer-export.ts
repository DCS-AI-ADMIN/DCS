import { exportFileName } from '@/lib/export-file-name'
import { buildStoreZip } from '@/lib/zip-store'
import { exportDateFolderSegments, transferExportRootStorageKey } from '@/lib/pdf-export-paths'

export type TransferExportCustomer = {
  customerId: string | null
  customerName: string
}

/** Browser-only override of last picked folder hint; falls back to server-configured path. */
export function getRememberedExportRoot(yard: string, configuredRoot = '') {
  if (typeof window === 'undefined') return configuredRoot
  return localStorage.getItem(transferExportRootStorageKey(yard)) || configuredRoot
}

export function rememberExportRoot(yard: string, path: string) {
  const next = path.trim()
  const key = transferExportRootStorageKey(yard)
  if (!next) {
    localStorage.removeItem(key)
    return
  }
  localStorage.setItem(key, next)
}

/** Keep prior path shape, swap last folder segment for the directory the user actually picked. */
export function rememberChosenDirectory(yard: string, previousHint: string, folderName: string) {
  const name = folderName.trim()
  if (!name) {
    rememberExportRoot(yard, previousHint)
    return previousHint
  }
  const base = previousHint.trim()
  const next = base
    ? /[/\\]/.test(base)
      ? base.replace(/[/\\]+$/, '').replace(/[^/\\]+$/, name)
      : name
    : name
  rememberExportRoot(yard, next)
  return next
}

async function fetchPdfBytes(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下載失敗（${res.status}）`)
  return new Uint8Array(await res.arrayBuffer())
}

function customerPdfUrl(yard: string, date: string, customer: TransferExportCustomer) {
  const slug = customer.customerId ?? encodeURIComponent(customer.customerName)
  return `/${yard}/documents/transfers/${date}/${slug}?download&live=1`
}

function fileName(customerName: string, date: string, yard: string) {
  return exportFileName({ customer: customerName, type: '過貨資料', yard, date }, 'pdf')
}

type DirHandle = FileSystemDirectoryHandle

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

export async function exportTransfersToDirectory(
  yard: string,
  date: string,
  customers: TransferExportCustomer[],
  root: DirHandle,
) {
  const folder = exportDateFolderSegments(date)
  const dir = await ensurePath(root, folder)
  for (const customer of customers) {
    const bytes = await fetchPdfBytes(customerPdfUrl(yard, date, customer))
    await writeFile(dir, fileName(customer.customerName, date, yard), bytes)
  }
  return { count: customers.length, folder: folder.join('/') }
}

export async function exportTransfersAsZip(
  yard: string,
  date: string,
  customers: TransferExportCustomer[],
) {
  const folder = exportDateFolderSegments(date)
  const files: { path: string; data: Uint8Array }[] = []
  for (const customer of customers) {
    const bytes = await fetchPdfBytes(customerPdfUrl(yard, date, customer))
    files.push({
      path: [...folder, fileName(customer.customerName, date, yard)].join('/'),
      data: bytes,
    })
  }
  return { count: customers.length, folder: folder.join('/'), zip: buildStoreZip(files) }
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
