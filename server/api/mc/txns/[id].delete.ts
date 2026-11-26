import { eq, or } from 'drizzle-orm'
import { mcAllocations, mcTxns } from '../../../database/schema'
import { crud } from '../../../utils/tables'

/** Guard sama persis [id].patch.ts -- baris yang nyangkut di alokasi gak boleh dihapus,
 *  baris "Saldo Awal" (isOpening) gak boleh dihapus langsung (set Saldo Awal ke 0 di
 *  Master Data buat ngilanginnya -- itu yang beneran ngehapus baris ini). */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const [existing] = await db.select().from(mcTxns).where(eq(mcTxns.id, id)).limit(1)
  if (existing?.isOpening) {
    throw createError({ statusCode: 400, statusMessage: 'Baris Saldo Awal cuma bisa dihapus dengan nge-nolin Saldo Awal di Master Data.' })
  }
  const used = await db.select().from(mcAllocations)
    .where(or(eq(mcAllocations.debitTxnId, id), eq(mcAllocations.creditTxnId, id)))
    .limit(1)
  if (used.length) {
    throw createError({ statusCode: 400, statusMessage: 'Baris ini udah dipakai di alokasi kurs -- batalkan alokasinya dulu sebelum dihapus.' })
  }
  return crud.mcTxns.remove(event)
})
