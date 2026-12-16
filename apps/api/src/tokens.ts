import { createHash, randomBytes } from 'node:crypto'

/** 32 random bytes, URL-safe: far too many possibilities to guess. */
export const newToken = () => randomBytes(32).toString('base64url')

/** We store only this hash, so a leaked database can't be used to sign in or join. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
