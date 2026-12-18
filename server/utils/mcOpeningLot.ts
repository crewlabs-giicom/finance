import { and, eq, sql } from 'drizzle-orm'
import { mcAllocations, mcTxns } from '../database/schema'

/** Tanggal sentinel buat baris "Saldo Awal" -- sengaja jauh di masa lalu biar
 *  selalu kebaca paling lama di urutan FIFO, apa pun tanggal transaksi pertama
 *  yang beneran di-upload. */
const OPENING_DATE = '1970-01-01'

/**
 * Sinkronkan mcAccounts.saldoAwal/kursAwal ke satu baris mc_txns ber-isOpening=true
 * (dibikin/diupdate/dihapus di sini) -- biar saldo awal rekening otomatis ikut jadi
 * lot FIFO pertama tanpa perlu logic khusus terpisah di eligibleLots()/alokasi.
 *
 * Jumlah (saldoAwal/kredit) boleh dikoreksi kapan pun, termasuk sesudah lot-nya
 * kepake alokasi -- ASAL gak diturunin sampai di bawah total yang udah dialokasikan
 * dari lot ini (kalau diturunin di bawah itu, lot-nya jadi "minus"/overdrawn,
 * gak sinkron sama alokasi yang udah ada). Naikin jumlah selalu aman.
 * Kurs Awal beda cerita: satu lot cuma pernah punya SATU kurs sepanjang hidupnya (gak
 * pernah "campuran"), jadi tiap alokasi yang nempel di situ pasti nyalin kurs yang
 * sama persis waktu dibikin -- koreksi kurs lot ini sesudahnya aman dicascade ke
 * semua snapshot kurs alokasi yang udah ada, gak bikin angka Rupiah yang lama jadi
 * nyasar/gak sinkron.
 */
export async function syncOpeningLot(accountId: string, saldoAwal: number | null, kursAwal: number | null) {
  const [existing] = await db.select().from(mcTxns)
    .where(and(eq(mcTxns.accountId, accountId), eq(mcTxns.isOpening, true))).limit(1)

  const wantsLot = saldoAwal !== null && saldoAwal > 0

  if (existing) {
    const newKredit = saldoAwal || 0
    const kreditChanged = existing.kredit !== newKredit
    const kursChanged = existing.kurs !== kursAwal

    if (kreditChanged) {
      const [row] = await db.select({ total: sql<number>`coalesce(sum(${mcAllocations.jumlahFx}), 0)` })
        .from(mcAllocations).where(eq(mcAllocations.creditTxnId, existing.id))
      const allocated = row?.total || 0
      if (newKredit < allocated - 0.001) {
        throw createError({
          statusCode: 400,
          statusMessage: `Jumlah Saldo Awal gak bisa diturunin sampai segini -- lot ini udah kepake ${Math.round(allocated * 100) / 100} buat alokasi debit di menu Multi Currency. Batalkan dulu sebagian alokasinya kalau mau turun di bawah itu.`
        })
      }
    }
    if (kursChanged && kursAwal === null) {
      const used = await db.select().from(mcAllocations).where(eq(mcAllocations.creditTxnId, existing.id)).limit(1)
      if (used.length) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Kurs Awal gak bisa dikosongkan -- lot ini udah kepake alokasi yang butuh kurs.'
        })
      }
    }

    if (!wantsLot) {
      await db.delete(mcTxns).where(eq(mcTxns.id, existing.id))
    } else if (kreditChanged || kursChanged) {
      // "Saldo" baris ini = saldo FX rekening PERSIS SETELAH baris Saldo Awal --
      // berhubung ini baris pertama (tanggal sentinel paling lama), itu ya saldoAwal
      // itu sendiri (sama kayak kredit-nya), bukan 0 -- 0 cuma bener kalau rekeningnya
      // belum pernah ada isi apa pun.
      await db.update(mcTxns).set({ kredit: newKredit, kurs: kursAwal, saldo: newKredit }).where(eq(mcTxns.id, existing.id))
      if (kursChanged) {
        await db.update(mcAllocations).set({ kurs: kursAwal! }).where(eq(mcAllocations.creditTxnId, existing.id))
      }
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
