import { and, eq, inArray, like } from 'drizzle-orm'
import { mcAccounts, mcTxns } from '../database/schema'

/**
 * Auto-generate kolom "No Bank" di Multi Currency dari format prefix yang diset per rekening
 * di Master Data (mis. "BKIM/" -> jadi "BKIM/2026/08/001") -- pola SAMA PERSIS
 * server/utils/noBankFormat.ts buat Rincian Bank, cuma nunjuk ke tabel mc_accounts/mc_txns.
 * Tahun/bulan diambil dari tanggal transaksi itu sendiri (bukan tanggal hari ini). Nomor urut
 * di belakangnya nerusin dari nomor TERBESAR yang udah ada di database buat kombinasi
 * rekening+prefix yang sama -- bukan mulai dari 1 lagi tiap kali.
 */

function buildPrefix(format: string, tanggal: string): string {
  const year = tanggal.slice(0, 4)
  const month = tanggal.slice(5, 7)
  return `${format}${year}/${month}/`
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function maxSeqForPrefix(accountId: string, prefix: string): Promise<{ next: number; padWidth: number }> {
  const rows = await db.select({ noBank: mcTxns.noBank })
    .from(mcTxns)
    .where(and(eq(mcTxns.accountId, accountId), like(mcTxns.noBank, `${prefix}%`)))
  const re = new RegExp(`^${escapeRegExp(prefix)}(\\d+)$`)
  let max = 0
  let width = 3
  for (const r of rows) {
    const m = (r.noBank || '').match(re)
    if (!m) continue
    const n = parseInt(m[1]!, 10)
    if (n > max) max = n
    if (m[1]!.length > width) width = m[1]!.length
  }
  return { next: max + 1, padWidth: width }
}

/** Sisi mana yang keisi di satu baris transaksi. */
export function mcNoBankSide(debet: number, kredit: number): 'debet' | 'kredit' | null {
  if (debet > 0) return 'debet'
  if (kredit > 0) return 'kredit'
  return null
}

/** Generate No Bank buat BANYAK baris sekaligus (dipakai import Excel). Satu batch bisa punya
 *  banyak baris baru dengan prefix yang sama -- gak bisa query database ulang per baris
 *  (nomornya bakal kembar semua), jadi tiap kombinasi rekening+prefix cuma di-query SEKALI
 *  buat dapet nomor awal, abis itu di-increment di memori buat tiap baris berikutnya di
 *  kelompok yang sama, ngikut urutan baris di file (yang notabene udah kronologis). */
export async function generateMcNoBankBatch(
  rows: { accountId: string; debet: number; kredit: number; tanggal: string }[]
): Promise<(string | null)[]> {
  const accountIds = [...new Set(rows.map(r => r.accountId))]
  const accs = accountIds.length ? await db.select().from(mcAccounts).where(inArray(mcAccounts.id, accountIds)) : []
  const accMap = new Map(accs.map(a => [a.id, a]))

  const prefixes = rows.map((r) => {
    const side = mcNoBankSide(r.debet, r.kredit)
    const acc = accMap.get(r.accountId)
    const format = !acc || !side ? null : (side === 'debet' ? acc.noBankFormatDebet : acc.noBankFormatKredit)
    if (!side || !acc || !format) return null
    return { accountId: r.accountId, prefix: buildPrefix(format, r.tanggal) }
  })

  const groupKeys = [...new Set(prefixes.filter((p): p is { accountId: string; prefix: string } => !!p).map(p => `${p.accountId}\u0000${p.prefix}`))]
  const counters = new Map<string, { next: number; padWidth: number }>()
  for (const key of groupKeys) {
    const [accountId, prefix] = key.split('\u0000') as [string, string]
    counters.set(key, await maxSeqForPrefix(accountId, prefix))
  }

  const result: (string | null)[] = []
  for (const p of prefixes) {
    if (!p) { result.push(null); continue }
    const key = `${p.accountId}\u0000${p.prefix}`
    const counter = counters.get(key)!
    result.push(`${p.prefix}${String(counter.next).padStart(counter.padWidth, '0')}`)
    counter.next++
  }
  return result
}
