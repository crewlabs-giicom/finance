import { eq } from 'drizzle-orm'
import { mcAccounts } from '../../../database/schema'
import { crud } from '../../../utils/tables'
import { syncOpeningLot } from '../../../utils/mcOpeningLot'

/** Kalau body nyentuh saldoAwal/kursAwal, sinkronkan dulu ke baris lot "Saldo
 *  Awal" (mc_txns ber-isOpening=true) SEBELUM nulis ke mcAccounts -- kalau lot
 *  itu udah kepake alokasi dan nilainya mau diubah, syncOpeningLot() nge-throw
 *  duluan, jadi mcAccounts-nya juga gak ikut keupdate (tetap konsisten). */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const body = await readBody(event) || {}

  if (body.saldoAwal !== undefined || body.kursAwal !== undefined) {
    const [existing] = await db.select().from(mcAccounts).where(eq(mcAccounts.id, id)).limit(1)
    if (!existing) throw createError({ statusCode: 404, statusMessage: 'Rekening gak ketemu.' })
    const saldoAwal = body.saldoAwal !== undefined
      ? (body.saldoAwal === '' || body.saldoAwal === null ? null : Number(body.saldoAwal))
      : existing.saldoAwal
    const kursAwal = body.kursAwal !== undefined
      ? (body.kursAwal === '' || body.kursAwal === null ? null : Number(body.kursAwal))
      : existing.kursAwal
    await syncOpeningLot(id, saldoAwal, kursAwal)
  }

  return crud.mcAccounts.patch(event)
})
