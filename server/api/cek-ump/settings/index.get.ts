import { cekUmpSettings } from '../../../database/schema'

export default defineEventHandler(async () => {
  const [row] = await db.select().from(cekUmpSettings).limit(1)
  return { saldoAwal: row?.saldoAwal ?? null }
})
