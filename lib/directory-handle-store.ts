/** Persist File System Access directory handles in IndexedDB so exports can reuse the same folder. */

const DB_NAME = 'dcs-local-export'
const STORE = 'directory-handles'
const DB_VERSION = 1

type DirHandle = FileSystemDirectoryHandle

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

export async function getStoredDirectoryHandle(key: string): Promise<DirHandle | null> {
  if (typeof indexedDB === 'undefined') return null
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(key)
      req.onsuccess = () => resolve((req.result as DirHandle | undefined) ?? null)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'))
    })
  } finally {
    db.close()
  }
}

export async function setStoredDirectoryHandle(key: string, handle: DirHandle) {
  if (typeof indexedDB === 'undefined') return
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(handle, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB put failed'))
    })
  } finally {
    db.close()
  }
}

export async function clearStoredDirectoryHandle(key: string) {
  if (typeof indexedDB === 'undefined') return
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'))
    })
  } finally {
    db.close()
  }
}

async function permissionState(handle: DirHandle): Promise<PermissionState | 'unsupported'> {
  const anyHandle = handle as FileSystemDirectoryHandle & {
    queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>
    requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>
  }
  if (typeof anyHandle.queryPermission !== 'function') return 'unsupported'
  try {
    return await anyHandle.queryPermission({ mode: 'readwrite' })
  } catch {
    return 'prompt'
  }
}

/** Reuse a stored handle if permission is still available; otherwise return null. */
export async function resolveWritableDirectoryHandle(key: string): Promise<DirHandle | null> {
  const handle = await getStoredDirectoryHandle(key)
  if (!handle) return null

  const state = await permissionState(handle)
  if (state === 'granted' || state === 'unsupported') return handle

  const anyHandle = handle as FileSystemDirectoryHandle & {
    requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>
  }
  if (state === 'prompt' && typeof anyHandle.requestPermission === 'function') {
    try {
      const next = await anyHandle.requestPermission({ mode: 'readwrite' })
      if (next === 'granted') return handle
    } catch {
      // fall through
    }
  }

  return null
}

export function sheetDirectoryHandleKey(yard: string) {
  return `sheets:${yard}`
}

export function transferDirectoryHandleKey(yard: string) {
  return `transfer:${yard}`
}
