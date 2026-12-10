import 'dotenv/config'
import { db } from '../src/db.js'
import { hashPassword } from '../src/security.js'

const terminals = await Promise.all(['T1','T2','T3'].map((code, i) => db.terminal.upsert({ where: { code }, update: { name: `Terminal ${i + 1}` }, create: { code, name: `Terminal ${i + 1}` } })))
const loungeNames = ['Marhaba Lounge','Skyview Lounge','Pearl Lounge']
const amenities = [['Shower','Sleeping beds','VIP room','Buffet'],['Shower','Buffet','Quiet zone'],['Shower','Sleeping beds','VIP room','Buffet']]
const lounges = []
for (let i = 0; i < terminals.length; i++) {
  const slug = ['marhaba-t1','skyview-t2','pearl-t3'][i]
  const lounge = await db.lounge.upsert({ where: { slug }, update: { name: loungeNames[i], capacity: [84,56,112][i], status: 'open' }, create: { slug, name: loungeNames[i], description: 'A calm space to rest and refresh at Dubai International Airport.', capacity: [84,56,112][i], terminalId: terminals[i]!.id } })
  lounges.push(lounge)
  for (const name of amenities[i]!) await db.amenity.upsert({ where: { name_loungeId: { name, loungeId: lounge.id } }, update: {}, create: { name, loungeId: lounge.id } })
  const pkg = await db.accessPackage.findFirst({ where: { loungeId: lounge.id, name: 'Four-hour lounge access' } })
  if (!pkg) await db.accessPackage.create({ data: { loungeId: lounge.id, name: 'Four-hour lounge access', durationMinutes: 240, priceMinor: 20000, currency: 'AED' } })
}
const roleUsers = [
  { name: 'Demo Administrator', email: 'admin@marhaba.demo', role: 'Admin', loungeId: null },
  { name: 'Demo Owner', email: 'owner@marhaba.demo', role: 'Owner', loungeId: lounges[0]!.id },
  { name: 'Demo Reception', email: 'reception@marhaba.demo', role: 'Reception', loungeId: lounges[0]!.id },
  { name: 'Demo F&B', email: 'fnb@marhaba.demo', role: 'F&B', loungeId: lounges[0]!.id },
  { name: 'Amina Demo Guest', email: 'guest@marhaba.demo', role: 'Guest', loungeId: null },
]
for (const user of roleUsers) await db.user.upsert({ where: { email: user.email }, update: { name: user.name, role: user.role, loungeId: user.loungeId, verifiedAt: new Date() }, create: { ...user, mobile: '+971500000000', passwordHash: hashPassword('MarhabaDemo2026!'), verifiedAt: new Date() } })

const guest = await db.user.findUniqueOrThrow({ where: { email: 'guest@marhaba.demo' } })
const reception = await db.user.findUniqueOrThrow({ where: { email: 'reception@marhaba.demo' } })
const today = new Date(); today.setUTCHours(10,0,0,0)
const reservations = [
  { reference: 'MH-4821', guestName: 'Amina Demo Guest', email: guest.email, guests: 2, status: 'checked_in', payment: 'paid', loungeId: lounges[0]!.id, startAt: new Date(today.getTime() - 60*60_000), endAt: new Date(today.getTime() + 180*60_000), userId: guest.id },
  { reference: 'MH-4822', guestName: 'Daniel Test Guest', email: 'daniel@example.com', guests: 1, status: 'pending_approval', payment: 'paid', loungeId: lounges[2]!.id, startAt: new Date(today.getTime() + 60*60_000), endAt: new Date(today.getTime() + 300*60_000) },
  { reference: 'MH-4823', guestName: 'Sara Test Guest', email: 'sara@example.com', guests: 3, status: 'confirmed', payment: 'pending', loungeId: lounges[1]!.id, startAt: new Date(today.getTime() + 120*60_000), endAt: new Date(today.getTime() + 360*60_000) },
  { reference: 'MH-4819', guestName: 'Omar Test Guest', email: 'omar@example.com', guests: 1, status: 'completed', payment: 'paid', loungeId: lounges[0]!.id, startAt: new Date(today.getTime() - 6*60*60_000), endAt: new Date(today.getTime() - 2*60*60_000) },
]
for (const item of reservations) {
  const reservation = await db.reservation.upsert({ where: { reference: item.reference }, update: {}, create: item })
  if (item.reference === 'MH-4821' || item.reference === 'MH-4819') {
    await db.checkIn.upsert({ where: { reservationId: reservation.id }, update: {}, create: { reservationId: reservation.id, actorId: reception.id, checkedInAt: item.startAt, checkedOutAt: item.reference === 'MH-4819' ? item.endAt : null } })
  }
}
const statusByTerminal = [ ['available','reserved','available','occupied','needs_cleaning','occupied','available','maintenance','available'], ['available','occupied','reserved','available','needs_cleaning','available'], ['occupied','reserved','reserved','available','available','maintenance'] ]
for (let i=0;i<lounges.length;i++) {
  const states = statusByTerminal[i]!
  for (let n=0;n<states.length;n++) {
    const label = `${String.fromCharCode(65+Math.floor(n/3))}-${String(n%3+1).padStart(2,'0')}`
    const table = await db.loungeTable.upsert({ where: { label_loungeId: { label, loungeId: lounges[i]!.id } }, update: { status: states[n]! }, create: { label, seats: n%3===1?4:2, zone: n%3===0?'Window':n%3===1?'Family':'Quiet', status: states[n]!, loungeId: lounges[i]!.id } })
    await db.tableStatusHistory.create({ data: { tableId: table.id, status: states[n]!, actorId: reception.id } })
  }
}
for (const item of reservations) {
  const reservation = await db.reservation.findUniqueOrThrow({ where: { reference: item.reference } })
  if (item.status === 'completed') continue
  const tableLabel = item.reference === 'MH-4821' ? 'A-04' : item.reference === 'MH-4822' ? 'A-02' : 'A-03'
  const table = await db.loungeTable.findUnique({ where: { label_loungeId: { label: tableLabel, loungeId: item.loungeId } } })
  if (table) {
    const assignment = await db.tableAssignment.findFirst({ where: { reservationId: reservation.id, tableId: table.id } })
    if (!assignment) await db.tableAssignment.create({ data: { reservationId: reservation.id, tableId: table.id, startAt: item.startAt, endAt: item.endAt, active: item.status !== 'completed' } })
  }
}
const existingRequest = await db.serviceRequest.count({ where: { loungeId: lounges[0]!.id } })
if (!existingRequest) await db.serviceRequest.createMany({ data: [
  { loungeId: lounges[0]!.id, tableLabel: 'A-01', title: 'Tea & coffee', status: 'in_progress' },
  { loungeId: lounges[0]!.id, tableLabel: 'B-01', title: 'Extra towels', status: 'received' },
  { loungeId: lounges[0]!.id, tableLabel: 'B-02', title: 'Water service', status: 'received' },
] })
console.log('Seeded Dubai terminals, lounges, packages, tables, users, reservations, and service requests.')
await db.$disconnect()
