import { eq } from 'drizzle-orm'
import { bayarRows } from '../../../database/schema'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const [existing] = await db.select().from(bayarRows).where(eq(bayarRows.id, id)).limit(1)
  if (existing?.tglBayar) await assertNotLocked(existing.tglBayar)
  await db.delete(bayarRows).where(eq(bayarRows.id, id))
  return { ok: true }
})
