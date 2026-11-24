import { eq } from 'drizzle-orm'
import { mcAllocations, mcTxns } from '../../../../database/schema'

/** Batalkan semua alokasi 1 baris debit -- otomatis "ngebukain" lagi sisa lot
 *  kredit yang kepake (sisa dihitung live dari mc_allocations, bukan kolom
 *  terpisah, jadi hapus baris di sini aja udah cukup). */
export default defineEventHandler(async (event) => {
  const debitId = getRouterParam(event, 'id')!
  const [debitTxn] = await db.select().from(mcTxns).where(eq(mcTxns.id, debitId)).limit(1)
  if (!debitTxn) throw createError({ statusCode: 404, statusMessage: 'Transaksi gak ketemu.' })
  await assertNotLocked(debitTxn.tanggal)
  const removed = await db.delete(mcAllocations).where(eq(mcAllocations.debitTxnId, debitId)).returning({ id: mcAllocations.id })
  return { ok: true, removed: removed.length }
})
