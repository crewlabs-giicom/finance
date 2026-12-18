// Reset password satu user langsung di database, buat kasus kepepet "lupa password / gak bisa
// login" dan gak ada fitur reset-password di aplikasi. Jalanin di server produksi lewat cPanel
// Terminal (sama persis cara jalanin deploy.sh), BUKAN dari browser/API -- biar gak perlu bikin
// endpoint baru yang jadi lubang keamanan permanen.
//
// Pakai hashing yang SAMA PERSIS kayak yang dipakai app (nuxt-auth-utils -> @adonisjs/hash +
// Scrypt, opsi default karena nuxt.config.ts gak nyetel `hash.scrypt` custom) -- jadi hash yang
// dihasilkan di sini pasti valid buat login.post.ts (pakai verifyPassword()).
//
// Cara pakai (dari folder root app, sejajar sama package.json):
//   node scripts/reset-password.mjs email@contoh.com passwordBaruMinimal6Karakter

import { Hash } from '@adonisjs/hash'
import { Scrypt } from '@adonisjs/hash/drivers/scrypt'
import Database from 'better-sqlite3'

const [, , email, newPassword] = process.argv
if (!email || !newPassword) {
  console.error('Pakai: node scripts/reset-password.mjs <email> <password-baru>')
  process.exit(1)
}
if (newPassword.length < 6) {
  console.error('Password minimal 6 karakter.')
  process.exit(1)
}

const dbPath = process.env.DATABASE_PATH || './data/finance.db'
const db = new Database(dbPath)
const normalizedEmail = email.trim().toLowerCase()
const user = db.prepare('select id, name, email from users where email = ?').get(normalizedEmail)
if (!user) {
  console.error(`Gak ketemu user dengan email ${normalizedEmail}`)
  db.close()
  process.exit(1)
}

const hash = new Hash(new Scrypt({}))
const passwordHash = await hash.make(newPassword)
db.prepare('update users set password_hash = ? where id = ?').run(passwordHash, user.id)
db.close()

console.log(`Password buat "${user.name}" (${user.email}) berhasil direset.`)
