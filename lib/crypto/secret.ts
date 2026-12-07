import 'server-only'
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const PREFIX = 'v1'

function encryptionKey() {
  const raw =
    process.env.MAIL_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.GMAIL_APP_PASSWORD?.trim() ||
    ''
  if (!raw) throw new Error('未設定 MAIL_SECRET_KEY（或 SUPABASE_SERVICE_ROLE_KEY）用以加密寄件密碼')
  return createHash('sha256').update(raw).digest()
}

/** Encrypt a short secret (e.g. Gmail App Password) for DB storage. */
export function encryptSecret(plain: string) {
  const key = encryptionKey()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}.${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`
}

export function decryptSecret(payload: string) {
  const [version, ivB64, tagB64, dataB64] = payload.split('.')
  if (version !== PREFIX || !ivB64 || !tagB64 || !dataB64) {
    throw new Error('寄件密碼密文格式唔啱')
  }
  const key = encryptionKey()
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ])
  return plain.toString('utf8')
}
