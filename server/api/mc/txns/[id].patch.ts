import { eq, or } from 'drizzle-orm'
import { mcAllocations } from '../../../database/schema'
import { crud } from '../../../utils/tables'

/** Baris yang udah nyangkut di alokasi (sebagai debit yang udah dialokasiin ATAU
 *  sebagai lot kredit yang udah kepake) gak boleh diedit -- ubah debet/kredit/kurs/
 *  tanggal baris itu bakal bikin angka alokasi yang udah ada jadi gak nyambung lagi
 *  sama sisa lot/nilai Rupiah yang udah dihitung. Batalkan alokasinya dulu lewat
 *  unallocate.post.ts baru baris ini bisa diedit lagi. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const used = await db.select().from(mcAllocations)
    .where(or(eq(mcAllocations.debitTxnId, id), eq(mcAllocations.creditTxnId, id)))
    .limit(1)
  if (used.length) {
    throw createError({ statusCode: 400, statusMessage: 'Baris ini udah dipakai di alokasi kurs -- batalkan alokasinya dulu sebelum diedit.' })
  }
  return crud.mcTxns.patch(event)
})
