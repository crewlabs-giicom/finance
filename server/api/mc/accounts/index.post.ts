import { crud } from '../../../utils/tables'
import { syncOpeningLot } from '../../../utils/mcOpeningLot'

export default defineEventHandler(async (event) => {
  const created: any = await crud.mcAccounts.create(event)
  await syncOpeningLot(created.id, created.saldoAwal ?? null, created.kursAwal ?? null)
  return created
})
