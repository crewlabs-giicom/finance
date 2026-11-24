import { eq, inArray } from 'drizzle-orm'
import { mcAllocations, mcTxns } from '../../../../database/schema'

// Toleransi floating point jumlah FX -- lebih ketat dari Cek UMP (TOLERANCE=0.5
// buat Rupiah di server/api/cek-ump/match.post.ts) karena satuan di sini mata
// uang asing (mis. USD), nilainya jauh lebih kecil per unit.
const TOLERANCE = 0.01

/**
 * Alokasikan 1 baris debit (uang keluar) ke satu atau beberapa lot kredit (uang
 * masuk yang udah dikasih kurs) -- gaya kartu stok FIFO: tiap lot kredit boleh
 * "diambil" sebagian, debit boleh kepecah ke beberapa lot kalau 1 lot gak cukup.
 * Body: { allocations: [{ creditTxnId, jumlahFx }, ...] }.
 *
 * Semua validasi dihitung ulang di server (bukan percaya begitu aja ke angka
 * dari client) -- sisa lot dihitung live dari mc_allocations yang udah ada,
 * sama logika yang dipakai client buat nampilin "Sisa Lot".
 */
export default defineEventHandler(async (event) => {
  const debitId = getRouterParam(event, 'id')!
  const body = await readBody(event) || {}
  const allocs = Array.isArray(body.allocations) ? body.allocations : []
  if (!allocs.length) throw createError({ statusCode: 400, statusMessage: 'Pilih minimal 1 lot kredit.' })

  const [debitTxn] = await db.select().from(mcTxns).where(eq(mcTxns.id, debitId)).limit(1)
  if (!debitTxn) throw createError({ statusCode: 404, statusMessage: 'Transaksi debit gak ketemu.' })
  if (!(debitTxn.debet > 0)) throw createError({ statusCode: 400, statusMessage: 'Baris ini bukan transaksi debit (uang keluar).' })

  const existingForDebit = await db.select().from(mcAllocations).where(eq(mcAllocations.debitTxnId, debitId)).limit(1)
  if (existingForDebit.length) {
    throw createError({ statusCode: 400, statusMessage: 'Baris ini udah punya alokasi -- batalkan dulu sebelum alokasi ulang.' })
  }

  const creditIds = [...new Set(allocs.map((a: any) => String(a.creditTxnId)))]
  const creditTxns = await db.select().from(mcTxns).where(inArray(mcTxns.id, creditIds))
  if (creditTxns.length !== creditIds.length) {
    throw createError({ statusCode: 404, statusMessage: 'Sebagian lot kredit yang dipilih gak ketemu.' })
  }

  const existingAllocs = creditIds.length
    ? await db.select().from(mcAllocations).where(inArray(mcAllocations.creditTxnId, creditIds))
    : []
  const usedByLot = new Map<string, number>()
  for (const a of existingAllocs) usedByLot.set(a.creditTxnId, (usedByLot.get(a.creditTxnId) || 0) + a.jumlahFx)

  let totalFx = 0
  const toInsert: { creditTxnId: string; jumlahFx: number; kurs: number }[] = []
  for (const a of allocs) {
    const creditTxnId = String(a.creditTxnId)
    const jumlahFx = Number(a.jumlahFx) || 0
    if (jumlahFx <= 0) continue
    const lot = creditTxns.find(c => c.id === creditTxnId)!
    if (lot.accountId !== debitTxn.accountId) {
      throw createError({ statusCode: 400, statusMessage: 'Lot kredit harus dari rekening yang sama dengan transaksi debit.' })
    }
    if (lot.kurs === null || lot.kurs === undefined) {
      throw createError({ statusCode: 400, statusMessage: `Lot tanggal ${lot.tanggal} belum diisi kurs-nya.` })
    }
    if (lot.tanggal > debitTxn.tanggal) {
      throw createError({ statusCode: 400, statusMessage: `Lot tanggal ${lot.tanggal} belum terjadi waktu debit ini (${debitTxn.tanggal}).` })
    }
    const remaining = lot.kredit - (usedByLot.get(creditTxnId) || 0)
    if (jumlahFx > remaining + TOLERANCE) {
      throw createError({ statusCode: 400, statusMessage: `Jumlah yang diambil dari lot tanggal ${lot.tanggal} (${jumlahFx}) melebihi sisanya (${remaining}).` })
    }
    totalFx += jumlahFx
    toInsert.push({ creditTxnId, jumlahFx, kurs: lot.kurs })
  }

  if (!toInsert.length) throw createError({ statusCode: 400, statusMessage: 'Gak ada alokasi valid yang dikirim.' })
  if (Math.abs(totalFx - debitTxn.debet) > TOLERANCE) {
    throw createError({
      statusCode: 400,
      statusMessage: `Total yang dialokasikan (${totalFx}) belum sama dengan jumlah debit (${debitTxn.debet}).`
    })
  }

  await assertNotLocked(debitTxn.tanggal)

  await db.insert(mcAllocations).values(
    toInsert.map(a => ({ id: genId('mcal'), debitTxnId: debitId, creditTxnId: a.creditTxnId, jumlahFx: a.jumlahFx, kurs: a.kurs }))
  )
  return { ok: true, count: toInsert.length }
})
