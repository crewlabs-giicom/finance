import { mcAllocations } from '../../../database/schema'

/** Polos, semua baris alokasi -- client yang hitung sisa lot & nilai Rupiah per
 *  debit (sama pola List PM fetch semua ppn_rows buat dedup). */
export default defineEventHandler(async () => db.select().from(mcAllocations))
