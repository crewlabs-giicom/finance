import { cekUmpSettings } from '../../../database/schema'

/** Tabel ini cuma punya satu baris (id = 1) -- pola sama persis period-lock/index.put.ts. */
export default defineEventHandler(async (event) => {
  const body = await readBody(event) || {}
  const raw = body.saldoAwal
  const saldoAwal: number | null = raw === null || raw === undefined || raw === '' ? null : Number(raw) || 0

  await db.insert(cekUmpSettings).values({ id: 1, saldoAwal })
    .onConflictDoUpdate({ target: cekUmpSettings.id, set: { saldoAwal } })

  return { saldoAwal }
})
