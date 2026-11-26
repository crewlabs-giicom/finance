import { eq } from 'drizzle-orm'
import { depositoRows } from '../../../database/schema'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const [existing] = await db.select().from(depositoRows).where(eq(depositoRows.id, id)).limit(1)
  if (existing?.tglMasuk) await assertNotLocked(existing.tglMasuk)
  await db.delete(depositoRows).where(eq(depositoRows.id, id))
  return { ok: true }
})
