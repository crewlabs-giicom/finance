import { and, eq } from 'drizzle-orm'
import { mcAllocations, mcTxns } from '../database/schema'

/** Tanggal sentinel buat baris "Saldo Awal" -- sengaja jauh di masa lalu biar
 *  selalu kebaca paling lama di urutan FIFO, apa pun tanggal transaksi pertama
 *  yang beneran di-upload. */
const OPENING_DATE = '1970-01-01'

/**
 * Sinkronkan mcAccounts.saldoAwal/kursAwal ke satu baris mc_txns ber-isOpening=true
 * (dibikin/diupdate/dihapus di sini) -- biar saldo awal rekening otomatis ikut jadi
 * lot FIFO pertama tanpa perlu logic khusus terpisah di eligibleLots()/alokasi.
 * Ditolak kalau baris saldo awal yang LAMA udah kepake alokasi dan nilainya mau diubah
 * (harus batalkan alokasinya dulu lewat menu Multi Currency, sama kayak lot manapun).
 */
export async function syncOpeningLot(accountId: string, saldoAwal: number | null, kursAwal: number | null) {
  const [existing] = await db.select().from(mcTxns)
    .where(and(eq(mcTxns.accountId, accountId), eq(mcTxns.isOpening, true))).limit(1)

  const wantsLot = saldoAwal !== null && saldoAwal > 0

  if (existing) {
    const changed = existing.kredit !== (saldoAwal || 0) || existing.kurs !== kursAwal
    if (changed) {
      const used = await db.select().from(mcAllocations).where(eq(mcAllocations.creditTxnId, existing.id)).limit(1)
      if (used.length) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Saldo Awal rekening ini udah kepake buat alokasi debit -- batalkan dulu alokasinya di menu Multi Currency sebelum ubah Saldo Awal/Kurs Awal.'
        })
      }
    }
    if (!wantsLot) {
      await db.delete(mcTxns).where(eq(mcTxns.id, existing.id))
    } else if (changed) {
      // "Saldo" baris ini = saldo FX rekening PERSIS SETELAH baris Saldo Awal --
      // berhubung ini baris pertama (tanggal sentinel paling lama), itu ya saldoAwal
      // itu sendiri (sama kayak kredit-nya), bukan 0 -- 0 cuma bener kalau rekeningnya
      // belum pernah ada isi apa pun.
      await db.update(mcTxns).set({ kredit: saldoAwal || 0, kurs: kursAwal, saldo: saldoAwal || 0 }).where(eq(mcTxns.id, existing.id))
    }
    return
  }

  if (wantsLot) {
    await db.insert(mcTxns).values({
      id: genId('mct'),
      accountId,
      tanggal: OPENING_DATE,
      description: 'Saldo Awal',
      teller: '',
      noBank: '',
      debet: 0,
      kredit: saldoAwal || 0,
      saldo: saldoAwal || 0,
      kurs: kursAwal,
      urutan: 0,
      isOpening: true
    })
  }
}
