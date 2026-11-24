import { eq, or } from 'drizzle-orm'
import { mcAllocations } from '../../../database/schema'
import { crud } from '../../../utils/tables'

/** Guard sama persis [id].patch.ts -- baris yang nyangkut di alokasi gak boleh dihapus. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const used = await db.select().from(mcAllocations)
    .where(or(eq(mcAllocations.debitTxnId, id), eq(mcAllocations.creditTxnId, id)))
    .limit(1)
  if (used.length) {
    throw createError({ statusCode: 400, statusMessage: 'Baris ini udah dipakai di alokasi kurs -- batalkan alokasinya dulu sebelum dihapus.' })
  }
  return crud.mcTxns.remove(event)
})
