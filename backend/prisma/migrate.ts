import 'dotenv/config'
import Database from 'better-sqlite3'
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const databaseUrl = process.env.DATABASE_URL ?? 'file:./dev.db'
if (!databaseUrl.startsWith('file:')) throw new Error('The local migration helper expects a SQLite file: DATABASE_URL.')
const databasePath = resolve(process.cwd(), databaseUrl.slice('file:'.length))
const database = new Database(databasePath)
database.pragma('foreign_keys = ON')
database.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "checksum" TEXT NOT NULL,
  "finished_at" DATETIME,
  "migration_name" TEXT NOT NULL,
  "logs" TEXT,
  "rolled_back_at" DATETIME,
  "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`)

const folder = resolve(process.cwd(), 'prisma/migrations')
const migrations = readdirSync(folder, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name).sort()
for (const name of migrations) {
  const sql = readFileSync(resolve(folder, name, 'migration.sql'), 'utf8')
  const exists = database.prepare('SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = ? AND "rolled_back_at" IS NULL').get(name)
  if (exists) continue
  const apply = database.transaction(() => {
    database.exec(sql)
    database.prepare('INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "applied_steps_count") VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1)')
      .run(randomUUID(), createHash('sha256').update(sql).digest('hex'), name)
  })
  apply.immediate()
  console.log(`Applied ${name}`)
}
database.close()
