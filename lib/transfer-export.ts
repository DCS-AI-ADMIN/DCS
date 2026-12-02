import { buildStoreZip } from '@/lib/zip-store'

export const TRANSFER_EXPORT_ROOT_KEY = 'dcs.transfer.export_root'
export const DEFAULT_TRANSFER_EXPORT_ROOT = String.raw`C:\Users\k\OneDrive\過貨總檔`

export type TransferExportCustomer = {
  customerId: string | null
  customerName: string
}

export function getRememberedExportRoot() {
  if (typeof window === 'undefined') return DEFAULT_TRANSFER_EXPORT_ROOT
  return localStorage.getItem(TRANSFER_EXPORT_ROOT_KEY) || DEFAULT_TRANSFER_EXPORT_ROOT
}

export function rememberExportRoot(path: string) {
  localStorage.setItem(TRANSFER_EXPORT_ROOT_KEY, path.trim() || DEFAULT_TRANSFER_EXPORT_ROOT)
}

/** Keep prior path shape, swap last folder segment for the directory the user actually picked. */
export function rememberChosenDirectory(previousHint: string, folderName: string) {
  const name = folderName.trim()
  if (!name) {
    rememberExportRoot(previousHint)
    return previousHint
  }
  const base = previousHint.trim() || DEFAULT_TRANSFER_EXPORT_ROOT
  const next = /[/\\]/.test(base) ? base.replace(/[/\\]+$/, '').replace(/[^/\\]+$/, name) : name
  rememberExportRoot(next)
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
  return `${customerName}過貨資料 ${date} ${yard}.pdf`
}

type DirHandle = FileSystemDirectoryHandle

async function ensureDir(parent: DirHandle, name: string) {
  return parent.getDirectoryHandle(name, { create: true })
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
  for (const customer of customers) {
    const bytes = await fetchPdfBytes(customerPdfUrl(yard, date, customer))
    const customerDir = await ensureDir(root, customer.customerName)
    const dateDir = await ensureDir(customerDir, date)
    await writeFile(dateDir, fileName(customer.customerName, date, yard), bytes)
  }
}

export async function exportTransfersAsZip(
  yard: string,
  date: string,
  customers: TransferExportCustomer[],
) {
  const files: { path: string; data: Uint8Array }[] = []
  for (const customer of customers) {
    const bytes = await fetchPdfBytes(customerPdfUrl(yard, date, customer))
    files.push({
      path: `${customer.customerName}/${date}/${fileName(customer.customerName, date, yard)}`,
      data: bytes,
    })
  }
  return buildStoreZip(files)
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
