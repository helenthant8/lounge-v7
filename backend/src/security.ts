import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'

export const hashOtp = (value: string) => createHash('sha256').update(value).digest('hex')
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const digest = scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${digest}`
}
export function verifyPassword(password: string, encoded: string) {
  const [scheme, salt, expectedHex] = encoded.split(':')
  if (scheme !== 'scrypt' || !salt || !expectedHex) return false
  const expected = Buffer.from(expectedHex, 'hex')
  const actual = scryptSync(password, salt, expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
