import { eq } from 'drizzle-orm'
import { hutangRows } from '../../../database/schema'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const [existing] = await db.select().from(hutangRows).where(eq(hutangRows.id, id)).limit(1)
  if (existing?.tglPinjam) await assertNotLocked(existing.tglPinjam)
  await db.delete(hutangRows).where(eq(hutangRows.id, id))
  return { ok: true }
})
