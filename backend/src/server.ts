import 'dotenv/config'
import express, { type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'
import { randomInt } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { db } from './db.js'
import { hashOtp, hashPassword, verifyPassword } from './security.js'

const app = express()
const port = Number(process.env.PORT ?? 4000)
const jwtSecret = process.env.JWT_SECRET ?? 'local-demo-secret-change-before-production'
app.use(cors({ origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173' }))
app.use(express.json({ limit: '100kb' }))

type Claims = { sub: string; role: string; loungeId?: string | null }
type AuthedRequest = Request & { actor?: Claims }
function auth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  if (!token) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } })
  try { req.actor = jwt.verify(token, jwtSecret) as Claims; next() }
  catch { return res.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Your session has expired.' } }) }
}
function allow(...roles: string[]) { return (req: AuthedRequest, res: Response, next: NextFunction) => { if (!req.actor || !roles.includes(req.actor.role)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not have access to this operation.' } }); next() } }
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } })
const routeParam = (req: Request, key: string) => { const value = req.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? '' }
const activeStatuses = ['pending_payment', 'pending_approval', 'confirmed', 'checked_in']

app.get('/health', (_req, res) => res.json({ data: { status: 'ok', service: 'marhaba-api' } }))
app.post('/api/v1/auth/login', async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Enter a valid email and password.')
  const user = await db.user.findUnique({ where: { email: body.data.email.toLowerCase() } })
  if (!user || !verifyPassword(body.data.password, user.passwordHash)) return fail(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  const token = jwt.sign({ sub: user.id, role: user.role, loungeId: user.loungeId }, jwtSecret, { expiresIn: '8h' })
  return res.json({ data: { token, expiresIn: 28800, user: { id: user.id, name: user.name, email: user.email, role: user.role } } })
})
app.post('/api/v1/guest/register', async (req, res) => {
  const body = z.object({ name: z.string().min(2).max(120), email: z.string().email(), mobile: z.string().min(7).max(24), password: z.string().min(8) }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Check your name, email, mobile number, and password (8 characters minimum).')
  const email = body.data.email.toLowerCase()
  const existing = await db.user.findUnique({ where: { email } })
  if (existing) return fail(res, 409, 'EMAIL_IN_USE', 'An account already exists for this email.')
  const recentCodes = await db.contactVerification.count({ where: { email, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } })
  if (recentCodes >= 3) return fail(res, 429, 'OTP_RATE_LIMIT', 'Too many codes requested. Try again later.')
  const user = await db.user.create({ data: { name: body.data.name, email, mobile: body.data.mobile, passwordHash: hashPassword(body.data.password), role: 'Guest' } })
  const otp = String(randomInt(100000, 999999))
  await db.contactVerification.create({ data: { email, codeHash: hashOtp(otp), expiresAt: new Date(Date.now() + 10 * 60_000) } })
  const delivery = process.env.MOCK_DELIVERY === 'true'
  return res.status(201).json({ data: { userId: user.id, verificationRequired: true, ...(delivery ? { developmentOtp: otp } : {}) } })
})
app.post('/api/v1/guest/verify', async (req, res) => {
  const body = z.object({ email: z.string().email(), code: z.string().length(6) }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Enter your email and six-digit code.')
  const v = await db.contactVerification.findFirst({ where: { email: body.data.email.toLowerCase(), usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } })
  if (!v) return fail(res, 400, 'INVALID_OTP', 'That code is invalid or expired.')
  if (v.attempts >= 5) return fail(res, 429, 'OTP_RATE_LIMIT', 'Too many attempts. Request a new code later.')
  if (v.codeHash !== hashOtp(body.data.code)) { await db.contactVerification.update({ where: { id: v.id }, data: { attempts: { increment: 1 } } }); return fail(res, 400, 'INVALID_OTP', 'That code is invalid or expired.') }
  await db.$transaction([db.contactVerification.update({ where: { id: v.id }, data: { usedAt: new Date() } }), db.user.update({ where: { email: v.email }, data: { verifiedAt: new Date() } })])
  return res.json({ data: { verified: true } })
})
app.get('/api/v1/lounges', async (_req, res) => {
  const lounges = await db.lounge.findMany({ where: { status: 'open' }, include: { terminal: true, amenities: true, packages: true }, orderBy: { terminal: { code: 'asc' } } })
  res.json({ data: lounges })
})
app.get('/api/v1/availability', async (req, res) => {
  const q = z.object({ loungeId: z.string(), startAt: z.string().datetime(), guests: z.coerce.number().int().min(1).max(20) }).safeParse(req.query)
  if (!q.success) return fail(res, 400, 'VALIDATION_ERROR', 'Provide loungeId, ISO startAt, and guests.')
  const lounge = await db.lounge.findUnique({ where: { id: q.data.loungeId }, include: { tables: true, packages: true } })
  if (!lounge || lounge.status !== 'open') return fail(res, 404, 'LOUNGE_UNAVAILABLE', 'This lounge is unavailable.')
  const duration = lounge.packages[0]?.durationMinutes ?? 240
  const start = new Date(q.data.startAt), end = new Date(start.getTime() + duration * 60_000)
  const overlapping = await db.reservation.findMany({ where: { loungeId: lounge.id, status: { in: activeStatuses }, startAt: { lt: end }, endAt: { gt: start } }, include: { assignments: { where: { active: true } } } })
  const assigned = new Set(overlapping.flatMap(r => r.assignments.map(a => a.tableId)))
  const available = lounge.tables.filter(t => t.status === 'available' && t.seats >= q.data.guests && !assigned.has(t.id))
  res.json({ data: { loungeId: lounge.id, startAt: start, endAt: end, availableTables: available.length, tables: available.map(({ id, label, seats, zone, accessible }) => ({ id, label, seats, zone, accessible })) } })
})
app.post('/api/v1/reservations', async (req, res) => {
  const body = z.object({ loungeId: z.string(), guests: z.number().int().min(1).max(20), startAt: z.string().datetime(), guestName: z.string().min(2), email: z.string().email() }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Check the reservation details and try again.')
  const guest = await db.user.findUnique({ where: { email: body.data.email.toLowerCase() } })
  if (!guest?.verifiedAt) return fail(res, 403, 'VERIFICATION_REQUIRED', 'Verify your email before requesting a reservation.')
  const lounge = await db.lounge.findUnique({ where: { id: body.data.loungeId }, include: { packages: true, tables: true } })
  if (!lounge || lounge.status !== 'open') return fail(res, 404, 'LOUNGE_UNAVAILABLE', 'This lounge is unavailable.')
  const startAt = new Date(body.data.startAt), endAt = new Date(startAt.getTime() + (lounge.packages[0]?.durationMinutes ?? 240) * 60_000)
  const reservation = await db.reservation.create({ data: { reference: `MH-${randomInt(10000, 99999)}`, guestName: body.data.guestName, email: body.data.email.toLowerCase(), guests: body.data.guests, startAt, endAt, status: 'pending_payment', payment: 'pending', loungeId: lounge.id, userId: guest.id } })
  res.status(201).json({ data: reservation })
})
app.post('/api/v1/reservations/:id/pay', auth, allow('Guest','Admin','Owner','Reception'), async (req: AuthedRequest, res) => {
  const reservation = await db.reservation.findUnique({ where: { id: routeParam(req, 'id') } })
  if (!reservation) return fail(res, 404, 'NOT_FOUND', 'Reservation not found.')
  if (req.actor?.role === 'Guest' && req.actor.sub !== reservation.userId) return fail(res, 403, 'FORBIDDEN', 'This booking is not assigned to your account.')
  const amountMinor = 20000 * reservation.guests
  const result = await db.$transaction(async tx => {
    const p = await tx.payment.create({ data: { reservationId: reservation.id, amountMinor, status: 'paid', method: 'mock_sandbox', providerRef: `MOCK-${reservation.reference}` } })
    const r = await tx.reservation.update({ where: { id: reservation.id }, data: { payment: 'paid', status: 'pending_approval' } })
    await tx.auditLog.create({ data: { action: 'payment.mock_confirmed', entity: 'Reservation', entityId: r.id, details: JSON.stringify({ paymentId: p.id, amountMinor }) } })
    return r
  })
  res.json({ data: result })
})
app.get('/api/v1/reservations', auth, allow('Admin','Owner','Reception'), async (req: AuthedRequest, res) => {
  const where = req.actor?.role === 'Owner' && req.actor.loungeId ? { loungeId: req.actor.loungeId } : {}
  const rows = await db.reservation.findMany({ where, include: { lounge: { include: { terminal: true } }, assignments: { include: { table: true } } }, orderBy: { startAt: 'asc' } })
  res.json({ data: rows })
})
app.get('/api/v1/reservations/mine', auth, allow('Guest'), async (req: AuthedRequest, res) => {
  res.json({ data: await db.reservation.findMany({ where: { userId: req.actor!.sub }, include: { lounge: { include: { terminal: true } } }, orderBy: { startAt: 'desc' } }) })
})
app.post('/api/v1/reservations/:id/approve', auth, allow('Admin','Owner','Reception'), async (req: AuthedRequest, res) => {
  const current = await db.reservation.findUnique({ where: { id: routeParam(req, 'id') }, include: { lounge: true } })
  if (!current) return fail(res, 404, 'NOT_FOUND', 'Reservation not found.')
  if (req.actor?.role === 'Owner' && req.actor.loungeId !== current.loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  if (current.status !== 'pending_approval' || current.payment !== 'paid') return fail(res, 409, 'INVALID_TRANSITION', 'Only paid requests can be approved.')
  const updated = await db.reservation.update({ where: { id: current.id }, data: { status: 'confirmed' } })
  await db.auditLog.create({ data: { actorId: req.actor?.sub, action: 'reservation.approved', entity: 'Reservation', entityId: current.id } })
  res.json({ data: updated })
})
app.post('/api/v1/reservations/:id/assign-table', auth, allow('Admin','Owner','Reception'), async (req: AuthedRequest, res) => {
  const body = z.object({ tableId: z.string() }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Choose a table to assign.')
  const reservation = await db.reservation.findUnique({ where: { id: routeParam(req, 'id') } })
  const table = await db.loungeTable.findUnique({ where: { id: body.data.tableId } })
  if (!reservation || !table) return fail(res, 404, 'NOT_FOUND', 'Reservation or table not found.')
  if (req.actor?.role === 'Owner' && req.actor.loungeId !== reservation.loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  if (reservation.loungeId !== table.loungeId || !['confirmed','checked_in'].includes(reservation.status) || table.seats < reservation.guests) return fail(res, 409, 'INVALID_ASSIGNMENT', 'The table does not fit this confirmed reservation.')
  if (['needs_cleaning','cleaning','maintenance'].includes(table.status)) return fail(res, 409, 'TABLE_UNAVAILABLE', 'The table is not ready for guests.')
  let assignment
  try {
    assignment = await db.$transaction(async tx => {
      const conflict = await tx.tableAssignment.findFirst({ where: { tableId: table.id, active: true, reservationId: { not: reservation.id }, startAt: { lt: reservation.endAt }, endAt: { gt: reservation.startAt } } })
      if (conflict) throw new Error('TABLE_CONFLICT')
      await tx.tableAssignment.updateMany({ where: { reservationId: reservation.id, active: true }, data: { active: false } })
      const row = await tx.tableAssignment.create({ data: { reservationId: reservation.id, tableId: table.id, startAt: reservation.startAt, endAt: reservation.endAt } })
      const status = reservation.status === 'checked_in' ? 'occupied' : 'reserved'
      await tx.loungeTable.update({ where: { id: table.id }, data: { status } })
      await tx.tableStatusHistory.create({ data: { tableId: table.id, status, actorId: req.actor?.sub } })
      await tx.auditLog.create({ data: { actorId: req.actor?.sub, action: 'reservation.table_assigned', entity: 'Reservation', entityId: reservation.id, details: JSON.stringify({ tableId: table.id }) } })
      return row
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'TABLE_CONFLICT') return fail(res, 409, 'TABLE_CONFLICT', 'That table already has an overlapping reservation.')
    throw error
  }
  res.json({ data: assignment })
})
app.post('/api/v1/reservations/:id/check-in', auth, allow('Admin','Owner','Reception'), async (req, res) => transitionVisit(req, res, 'checked_in'))
app.post('/api/v1/reservations/:id/check-out', auth, allow('Admin','Owner','Reception'), async (req, res) => transitionVisit(req, res, 'completed'))
async function transitionVisit(req: AuthedRequest, res: Response, to: 'checked_in' | 'completed') {
  const current = await db.reservation.findUnique({ where: { id: routeParam(req, 'id') }, include: { lounge: true } })
  if (!current) return fail(res, 404, 'NOT_FOUND', 'Reservation not found.')
  if (req.actor?.role === 'Owner' && req.actor.loungeId !== current.loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  const allowed = to === 'checked_in' ? ['confirmed'] : ['checked_in']
  if (!allowed.includes(current.status)) return fail(res, 409, 'INVALID_TRANSITION', 'This reservation cannot make that transition.')
  const updated = await db.$transaction(async tx => {
    const r = await tx.reservation.update({ where: { id: current.id }, data: { status: to } })
    if (to === 'checked_in') await tx.checkIn.upsert({ where: { reservationId: r.id }, create: { reservationId: r.id, actorId: req.actor?.sub }, update: { checkedInAt: new Date(), checkedOutAt: null } })
    else { await tx.checkIn.update({ where: { reservationId: r.id }, data: { checkedOutAt: new Date() } }); await tx.loungeTable.updateMany({ where: { assignments: { some: { reservationId: r.id, active: true } } }, data: { status: 'needs_cleaning' } }) }
    await tx.auditLog.create({ data: { actorId: req.actor?.sub, action: `reservation.${to}`, entity: 'Reservation', entityId: r.id } })
    return r
  })
  res.json({ data: updated })
}
app.post('/api/v1/tables/:id/status', auth, allow('Admin','Owner','Reception','F&B'), async (req: AuthedRequest, res) => {
  const body = z.object({ status: z.enum(['available','reserved','occupied','needs_cleaning','cleaning','maintenance']) }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Select a valid table status.')
  const table = await db.loungeTable.findUnique({ where: { id: routeParam(req, 'id') }, include: { lounge: true } })
  if (!table) return fail(res, 404, 'NOT_FOUND', 'Table not found.')
  if (req.actor?.role === 'F&B' && req.actor.loungeId !== table.loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  const updated = await db.$transaction(async tx => { const t = await tx.loungeTable.update({ where: { id: table.id }, data: { status: body.data.status } }); await tx.tableStatusHistory.create({ data: { tableId: t.id, status: t.status, actorId: req.actor?.sub } }); return t })
  res.json({ data: updated })
})
app.get('/api/v1/tables', auth, allow('Admin','Owner','Reception','F&B'), async (req: AuthedRequest, res) => {
  const loungeId = typeof req.query.loungeId === 'string' ? req.query.loungeId : req.actor?.loungeId
  if (req.actor?.role !== 'Admin' && req.actor?.loungeId && loungeId && req.actor.loungeId !== loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  res.json({ data: await db.loungeTable.findMany({ where: loungeId ? { loungeId } : {}, include: { lounge: { include: { terminal: true } } }, orderBy: [{ loungeId: 'asc' },{ label: 'asc' }] }) })
})
app.get('/api/v1/service-requests', auth, allow('Admin','Owner','F&B'), async (req: AuthedRequest, res) => {
  const loungeId = req.actor?.role === 'Admin' ? (typeof req.query.loungeId === 'string' ? req.query.loungeId : undefined) : req.actor?.loungeId ?? undefined
  res.json({ data: await db.serviceRequest.findMany({ where: loungeId ? { loungeId } : {}, orderBy: { createdAt: 'desc' } }) })
})
app.post('/api/v1/service-requests/:id/status', auth, allow('Admin','Owner','F&B'), async (req: AuthedRequest, res) => {
  const body = z.object({ status: z.enum(['received','in_progress','served','cancelled']) }).safeParse(req.body)
  if (!body.success) return fail(res, 400, 'VALIDATION_ERROR', 'Select a valid service status.')
  const item = await db.serviceRequest.findUnique({ where: { id: routeParam(req, 'id') } })
  if (!item) return fail(res, 404, 'NOT_FOUND', 'Service request not found.')
  if (req.actor?.role === 'F&B' && req.actor.loungeId !== item.loungeId) return fail(res, 403, 'FORBIDDEN', 'This lounge is outside your assignment.')
  res.json({ data: await db.serviceRequest.update({ where: { id: item.id }, data: { status: body.data.status } }) })
})
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => { console.error('API request failed:', err instanceof Error ? err.message : 'unknown error'); res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }) })
app.listen(port, () => console.log(`Marhaba API listening on http://localhost:${port}`))
