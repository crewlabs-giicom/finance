import { eq, sql } from 'drizzle-orm'
import { mcTxns } from '../../../database/schema'
import { generateMcNoBankBatch } from '../../../utils/mcNoBankFormat'

/**
 * Insert banyak baris sekaligus (importer Excel) -- mirip bulkCreate generik di
 * server/utils/crud.ts (skip baris di periode terkunci, gak gagalin seluruh
 * import), TAPI beda satu hal penting: bulkCreate generik gak isi `orderField`
 * buat insert massal (cuma buat create satu baris). Di modul lain `urutan` cuma
 * tie-breaker kosmetik, tapi di sini dia nentuin lot mana yang "lebih lama" kalau
 * 2 baris kredit tanggalnya sama persis -- gak boleh dibiarin null/berantakan,
 * jadi urutan tiap baris diisi manual di sini sesuai urutan baris di file.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event) || {}
  const input = Array.isArray(body.rows) ? body.rows : null
  if (!input) throw createError({ statusCode: 400, statusMessage: 'Body harus berbentuk { rows: [...] }.' })
  if (!input.length) return { inserted: 0, skipped: 0 }

  // Baseline urutan per rekening (biasanya 1 upload cuma nyasar 1 rekening, tapi
  // dihitung per accountId biar aman kalau suatu saat ada lebih dari 1).
  const baselines = new Map<string, number>()
  async function nextUrutan(accountId: string): Promise<number> {
    if (!baselines.has(accountId)) {
      const [row] = await db.select({ max: sql<number>`coalesce(max(${mcTxns.urutan}), 0)` })
        .from(mcTxns).where(eq(mcTxns.accountId, accountId))
      baselines.set(accountId, row?.max || 0)
    }
    const next = baselines.get(accountId)! + 1
    baselines.set(accountId, next)
    return next
  }

  const lockYm = await getPeriodLockYm()
  const values: Record<string, unknown>[] = []
  let skipped = 0
  for (const item of input) {
    if (!item?.accountId || !item?.tanggal) { skipped++; continue }
    if (lockYm && String(item.tanggal).slice(0, 7) <= lockYm) { skipped++; continue }
    values.push({
      id: genId('mct'),
      accountId: String(item.accountId),
      tanggal: String(item.tanggal),
      description: String(item.description ?? ''),
      teller: String(item.teller ?? ''),
      debet: Number(item.debet) || 0,
      kredit: Number(item.kredit) || 0,
      saldo: Number(item.saldo) || 0,
      kurs: item.kurs === '' || item.kurs === null || item.kurs === undefined ? null : (Number(item.kurs) || 0),
      urutan: await nextUrutan(String(item.accountId))
    })
  }

  // Auto-generate "No Bank" buat baris yang rekeningnya punya format diset di Master Data --
  // baris baru dari import selalu belum punya No Bank (diisi manual belakangan di UI kalau
  // formatnya dimatikan), jadi aman langsung timpa tanpa perlu cek kosong dulu.
  const autoNoBank = await generateMcNoBankBatch(values.map(v => ({
    accountId: v.accountId as string, debet: v.debet as number, kredit: v.kredit as number, tanggal: v.tanggal as string
  })))
  values.forEach((v, i) => { if (autoNoBank[i]) v.noBank = autoNoBank[i] })

  // Dipotong per 500 baris supaya jumlah bound parameter tetap jauh di bawah
  // SQLITE_MAX_VARIABLE_NUMBER (32766 di build better-sqlite3).
  for (let i = 0; i < values.length; i += 500) {
    await db.insert(mcTxns).values(values.slice(i, i + 500) as any)
  }
  return { inserted: values.length, skipped }
})
