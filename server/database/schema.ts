import { sql } from 'drizzle-orm'
import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core'

// ---------- Auth ----------
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('staff'), // 'admin' | 'staff'
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
  // PIC yang dipakai buat preset filter PIC di Rekap Saldo waktu user ini login. Opsional.
  picId: text('pic_id').references(() => pics.id)
})

// ---------- Master Data: PIC (dipakai buat filter Rekap Saldo, opsional terhubung ke user login) ----------
export const pics = sqliteTable('pics', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  urutan: integer('urutan').notNull().default(0)
})

// ---------- Master Data: Grup PT/Rekening (dipakai bareng banyak menu) ----------
export const bankGroups = sqliteTable('bank_groups', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  warna: text('warna').default('#6C5CE7'),
  urutan: integer('urutan').notNull().default(0),
  // PIC penanggung jawab grup ini. Dipakai buat preset "Filter Grup" ke grup user itu waktu dia login.
  picId: text('pic_id').references(() => pics.id)
})

export const bankAccounts = sqliteTable('bank_accounts', {
  id: text('id').primaryKey(),
  groupId: text('group_id').references(() => bankGroups.id),
  picId: text('pic_id').references(() => pics.id),
  bankType: text('bank_type').notNull(), // 'BCA' | 'BRI' | ...
  namaRek: text('nama_rek').notNull(),
  noRek: text('no_rek').notNull(),
  // null = baseline belum ditentukan; diisi dari header "Saldo Awal" file CSV
  // waktu import, atau diturunkan dari transaksi tertua yang sudah punya saldo.
  saldoAwal: real('saldo_awal'),
  // Prefix format buat auto-generate kolom "No Bank" di Rincian Bank, mis. "BKCA/" ->
  // jadi "BKCA/2026/08/". Null/kosong = auto-generate dimatikan buat sisi itu.
  noBankFormatDebet: text('no_bank_format_debet'),
  noBankFormatKredit: text('no_bank_format_kredit')
}, (t) => ({
  groupIdx: index('bank_accounts_group_idx').on(t.groupId),
  picIdx: index('bank_accounts_pic_idx').on(t.picId)
}))

// ---------- Rekap Saldo: Saldo Rekening Bank (mirrors original app's `bank[]` array) ----------
export const bankBalances = sqliteTable('bank_balances', {
  id: text('id').primaryKey(),
  pic: text('pic').references(() => pics.id), // FK to pics.id (nullable = "Tanpa PIC")
  rek: text('rek').notNull().default(''),
  saldo: real('saldo').notNull().default(0),
  bisaDipakai: real('bisa_dipakai'),
  ket: text('ket').default(''),
  grup: text('grup').references(() => bankGroups.id), // FK to bank_groups.id (nullable = "Tanpa Grup")
  // Gembok per baris — kalau true, kolom Saldo baris ini gak bisa diedit (termasuk lewat Nol-in Semua Saldo).
  locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
  // Kapan Saldo baris ini terakhir di-update manual (ISO datetime) — bukan ke-update pas
  // "Nol-in Semua Saldo" (itu aksi reset, bukan update beneran dari manusia).
  updatedAt: text('updated_at')
})

// ---------- Rincian Bank ----------
export const bankTxns = sqliteTable('bank_txns', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => bankAccounts.id),
  tanggal: text('tanggal').notNull(), // ISO YYYY-MM-DD
  transaksi: text('transaksi').notNull(),
  cabang: text('cabang').default(''),
  debet: real('debet').notNull().default(0),
  kredit: real('kredit').notNull().default(0),
  saldo: real('saldo').notNull().default(0),
  bankType: text('bank_type').default(''),
  noBankManual: text('no_bank_manual').default(''),
  ketTransaksiManual: text('ket_transaksi_manual'),
  tag: text('tag').default(''),
  noteManual: text('note_manual'),
  checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
  manual: integer('manual', { mode: 'boolean' }).notNull().default(false),
  // Referensi internal buat dedup import (mis. Journal No. BNI) — bukan field yang
  // ditampilkan/diisi user, beda dari noBankManual (kolom "No Bank" yang keliatan di UI).
  importRef: text('import_ref'),
  // Tie-breaker urutan tampilan buat transaksi yang tanggalnya sama — baris baru
  // (manual/import) selalu dapet nilai paling besar (nongol paling bawah di
  // tanggal itu), baris hasil Duplicate disisipin di antara urutan sumber dan
  // baris berikutnya (fractional indexing) biar nongol PERSIS di bawahnya.
  urutan: real('urutan')
}, (t) => ({
  // Kombinasi ini persis yang dipakai recomputeAccountSaldo() (WHERE account_id
  // ORDER BY tanggal, urutan) dan filter per-rekening di Rincian Bank — tanpa index
  // ini jadi full table scan begitu bank_txns numpuk ribuan/jutaan baris.
  accountTanggalIdx: index('bank_txns_account_tanggal_idx').on(t.accountId, t.tanggal, t.urutan)
}))

// ---------- Rincian MP (marketplace toko per grup) ----------
export const mpStores = sqliteTable('mp_stores', {
  id: text('id').primaryKey(),
  groupId: text('group_id').references(() => bankGroups.id),
  nama: text('nama').notNull(),
  platform: text('platform').default(''),
  saldoAwal: real('saldo_awal').notNull().default(0)
})

// One row per (store, tanggal) — mirrors the original app's mpRows[].vals[storeId] = {d, k}
export const mpEntries = sqliteTable('mp_entries', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull().references(() => mpStores.id),
  tanggal: text('tanggal').notNull(),
  debet: real('debet').notNull().default(0),
  kredit: real('kredit').notNull().default(0)
}, (t) => ({
  storeDateIdx: uniqueIndex('mp_entries_store_date_idx').on(t.storeId, t.tanggal),
  tanggalIdx: index('mp_entries_tanggal_idx').on(t.tanggal)
}))

// ---------- List Pajak ----------
export const npwpMaster = sqliteTable('npwp_master', {
  id: text('id').primaryKey(),
  noNpwp: text('no_npwp').notNull(),
  namaNpwp: text('nama_npwp').notNull(),
  nik: text('nik').default(''),
  alamat: text('alamat').default('')
})

export const ppnRows = sqliteTable('ppn_rows', {
  id: text('id').primaryKey(),
  sourceTxnId: text('source_txn_id').references(() => bankTxns.id),
  groupId: text('group_id').references(() => bankGroups.id),
  tanggal: text('tanggal').notNull(),
  code: text('code').default(''),
  store: text('store').default(''),
  description: text('description'),
  tags: text('tags').default(''),
  debet: real('debet').notNull().default(0),
  kredit: real('kredit').notNull().default(0),
  note: text('note'),
  npwpId: text('npwp_id').references(() => npwpMaster.id),
  noInvoice: text('no_invoice').default(''),
  netDibayarkan: real('net_dibayarkan'),
  ppn: real('ppn'),
  dpp: real('dpp'),
  pph23: real('pph23'),
  pph23_4a2: real('pph23_4a2'),
  pph21bp: real('pph21bp'),
  lampiranFakturPajak: text('lampiran_faktur_pajak').default(''),
  masaKredit: text('masa_kredit').default(''), // 'YYYY-MM'
  bentukJenisBiaya: text('bentuk_jenis_biaya').default(''),
  tanggalFp: text('tanggal_fp'), // dipakai List PM (tag "PM") sebagai tanggal Faktur Pajak, beda dari `tanggal` (tanggal transaksi bank)
  // Dropdown "Keterangan" khusus List PM — sengaja BUKAN `note` (field itu dipakai List
  // Pajak sebagai "Catatan" bebas, gak boleh kepaksa cuma 2 pilihan).
  ketStatus: text('ket_status'), // 'Uncredited' | 'Credited'
  ketKategori: text('ket_kategori'), // nama dari pm_kategori_master, cuma keisi kalau ketStatus = 'Credited'
  // Tie-breaker urutan tampilan List Pajak/List PM (pola sama kayak bankTxns.urutan) — baris
  // baru (tambah manual / auto-sync dari Rincian Bank) selalu paling besar; baris hasil
  // Duplicate disisipin di antara urutan sumber dan baris berikutnya (lihat ppnOrder.ts),
  // biar posisinya gak "mencar" begitu di-refetch. Dipakai di ORDER BY GET /api/ppn.
  urutan: real('urutan').notNull().default(0)
}, (t) => ({
  groupIdx: index('ppn_rows_group_idx').on(t.groupId),
  sourceTxnIdx: index('ppn_rows_source_txn_idx').on(t.sourceTxnId),
  tanggalIdx: index('ppn_rows_tanggal_idx').on(t.tanggal)
}))

// ---------- Entertainment ----------
export const entRows = sqliteTable('ent_rows', {
  id: text('id').primaryKey(),
  sourceTxnId: text('source_txn_id').references(() => bankTxns.id),
  groupId: text('group_id').references(() => bankGroups.id),
  tanggal: text('tanggal').notNull(),
  place: text('place').default(''),
  alamat: text('alamat').default(''),
  description: text('description'),
  jenis: text('jenis').default(''),
  amount: real('amount').notNull().default(0),
  clientName: text('client_name').default(''),
  posisi: text('posisi').default(''),
  company: text('company').default(''),
  jenisUsaha: text('jenis_usaha').default(''),
  note: text('note')
}, (t) => ({
  groupIdx: index('ent_rows_group_idx').on(t.groupId),
  sourceTxnIdx: index('ent_rows_source_txn_idx').on(t.sourceTxnId),
  tanggalIdx: index('ent_rows_tanggal_idx').on(t.tanggal)
}))

// ---------- Aktiva - Pasiva ----------
export const coaMaster = sqliteTable('coa_master', {
  id: text('id').primaryKey(),
  noCoa: text('no_coa').notNull(),
  namaCoa: text('nama_coa').notNull()
})

export const avpRows = sqliteTable('avp_rows', {
  id: text('id').primaryKey(),
  coaId: text('coa_id').references(() => coaMaster.id),
  groupId: text('group_id').references(() => bankGroups.id),
  tanggal: text('tanggal').notNull(),
  code: text('code').default(''),
  store: text('store').default(''),
  description: text('description'),
  tags: text('tags').default(''),
  debet: real('debet').notNull().default(0),
  kredit: real('kredit').notNull().default(0)
}, (t) => ({
  groupIdx: index('avp_rows_group_idx').on(t.groupId),
  coaIdx: index('avp_rows_coa_idx').on(t.coaId),
  tanggalIdx: index('avp_rows_tanggal_idx').on(t.tanggal)
}))

export const avpLawan = sqliteTable('avp_lawan', {
  id: text('id').primaryKey(),
  rowId: text('row_id').notNull().references(() => avpRows.id),
  partnerId: text('partner_id').notNull().references(() => avpRows.id)
})

// ---------- Tagihan Ekspedisi ----------
export const teGudangRows = sqliteTable('te_gudang_rows', {
  id: text('id').primaryKey(),
  tanggal: text('tanggal'),
  namaPengirim: text('nama_pengirim').default(''),
  namaPenerima: text('nama_penerima').default(''),
  invGii: text('inv_gii').default(''),
  noWaybill: text('no_waybill').notNull(),
  biaya: real('biaya').notNull().default(0),
  keperluan: text('keperluan').default('')
})

export const teFinanceRows = sqliteTable('te_finance_rows', {
  id: text('id').primaryKey(),
  tanggal: text('tanggal'),
  noWaybill: text('no_waybill').notNull(),
  biaya: real('biaya').notNull().default(0),
  namaPenerima: text('nama_penerima').default(''),
  keterangan: text('keterangan').default('')
})

// ---------- Aset ----------
export const asetSimpleMaster = sqliteTable('aset_simple_master', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(), // 'tipe' | 'kategori' | 'div'
  value: text('value').notNull()
})

export const asetRows = sqliteTable('aset_rows', {
  id: text('id').primaryKey(),
  tipe: text('tipe').default(''),
  kategori: text('kategori').default(''),
  grupId: text('grup_id').references(() => bankGroups.id),
  div: text('div').default(''),
  nama: text('nama').notNull(),
  deposit: real('deposit').notNull().default(0),
  bankAccountId: text('bank_account_id').references(() => bankAccounts.id),
  tglMulai: text('tgl_mulai'),
  noAset: text('no_aset').default(''),
  keterangan: text('keterangan').default(''),
  umurEkonomis: real('umur_ekonomis').notNull().default(0),
  hargaPerolehan: real('harga_perolehan').notNull().default(0)
})

export const asetDepresiasiLog = sqliteTable('aset_depresiasi_log', {
  id: text('id').primaryKey(),
  asetId: text('aset_id').notNull().references(() => asetRows.id),
  periode: text('periode').notNull(), // 'YYYY-MM'
  tanggal: text('tanggal').notNull()
})

// ---------- Daftar Norminatif (stub, dilengkapi di fase berikutnya) ----------
export const dnRows = sqliteTable('dn_rows', {
  id: text('id').primaryKey(),
  tanggal: text('tanggal'),
  description: text('description'),
  amount: real('amount').notNull().default(0),
  npwpId: text('npwp_id').references(() => npwpMaster.id)
})

// ---------- Tag master (Rincian Bank <-> List Pajak/Entertainment) ----------
export const tagMaster = sqliteTable('tag_master', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull().unique()
})

// ---------- Kategori Credited (List PM) ----------
export const pmKategoriMaster = sqliteTable('pm_kategori_master', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull().unique()
})

// ---------- Row colors (klik kanan warnain baris) ----------
export const rowColors = sqliteTable('row_colors', {
  id: text('id').primaryKey(),
  entityKind: text('entity_kind').notNull(), // 'bank' | 'deposito' | 'hutang' | 'bayar' | 'rbtxn' | 'ppn' | 'ent' | 'avp'
  entityId: text('entity_id').notNull(),
  color: text('color').notNull()
}, (t) => ({
  uniqEntity: uniqueIndex('row_colors_entity_unique').on(t.entityKind, t.entityId)
}))

// ---------- Period Lock (single row config) ----------
export const periodLock = sqliteTable('period_lock', {
  id: integer('id').primaryKey().default(1),
  lockYm: text('lock_ym') // 'YYYY-MM' | null
})

// ---------- Rekap Saldo: Deposito / Hutang / Bayar panels ----------
export const depositoRows = sqliteTable('deposito_rows', {
  id: text('id').primaryKey(),
  nama: text('nama').default(''),
  nominal: real('nominal').notNull().default(0),
  tglMasuk: text('tgl_masuk'),
  rate: text('rate').default(''),
  jatuhTempo: text('jatuh_tempo'),
  ket: text('ket').default(''),
  groupId: text('group_id').references(() => bankGroups.id)
})

export const hutangRows = sqliteTable('hutang_rows', {
  id: text('id').primaryKey(),
  peminjam: text('peminjam').default(''),
  kreditur: text('kreditur').default(''),
  nominal: real('nominal').notNull().default(0),
  rate: text('rate').default(''),
  tglPinjam: text('tgl_pinjam'),
  jatuhTempo: text('jatuh_tempo'),
  ket: text('ket').default(''),
  groupId: text('group_id').references(() => bankGroups.id)
})

export const bayarRows = sqliteTable('bayar_rows', {
  id: text('id').primaryKey(),
  pt: text('pt').default(''),
  groupId: text('group_id').references(() => bankGroups.id),
  nominal: real('nominal').notNull().default(0),
  tglBayar: text('tgl_bayar'),
  tglPesan: text('tgl_pesan'),
  noCtr: text('no_ctr').default(''),
  payIam: text('pay_iam').default(''),
  payEkspds: text('pay_ekspds').default(''),
  ket: text('ket').default('')
})

// ---------- Cek UMP ----------
export const cekUmpRows = sqliteTable('cek_ump_rows', {
  id: text('id').primaryKey(),
  tanggal: text('tanggal').notNull(),
  transaksi: text('transaksi').default(''), // kolom "Transaction" (SALE RETURN/BA ACC/RECEIPT INV/...)
  code: text('code').default(''),
  description: text('description'),
  coaId: text('coa_id').references(() => coaMaster.id),
  debet: real('debet').notNull().default(0),
  kredit: real('kredit').notNull().default(0),
  pt: text('pt').default(''), // kode grup dari Excel (mis. "GIM") -- sumber derivasi groupId/picId
  store: text('store').default(''), // apa adanya dari Excel -- cuma informational
  // groupId & picId DIDERIVE dari `pt` saat import (dicocokkan ke nama Grup Master Data,
  // lihat onUpload di app/pages/cek-ump.vue) -- snapshot waktu itu, bukan live-join.
  // Mapping Grup berubah belakangan TIDAK bikin baris lama ikut berubah (konsisten dgn
  // pola groupId di tabel lain).
  groupId: text('group_id').references(() => bankGroups.id),
  picId: text('pic_id').references(() => pics.id),
  tag: text('tag').default(''), // teks bebas, BUKAN terhubung ke tag_master -- gak ditampilkan di UI
  matchNo: integer('match_no'), // null = belum match; angka = anggota grup match ke-N
  // Catatan bebas per baris, diisi manual di UI (gak ada di Excel import). Beda dari field
  // lain, field ini TETAP BISA diedit walau baris udah matched (lihat [id].patch.ts) --
  // dianggap metadata review, bukan data transaksional yang mempengaruhi validitas match.
  keterangan: text('keterangan').default('')
}, (t) => ({
  coaIdx: index('cek_ump_rows_coa_idx').on(t.coaId),
  picIdx: index('cek_ump_rows_pic_idx').on(t.picId),
  tanggalIdx: index('cek_ump_rows_tanggal_idx').on(t.tanggal),
  matchNoIdx: index('cek_ump_rows_match_no_idx').on(t.matchNo)
}))

// Satu baris aja (id=1), pola sama persis period_lock -- "Saldo Awal" diisi sekali
// di awal, jadi baseline kolom "Saldo" berjalan di Cek UMP (saldoAwal + akumulasi
// Kredit-Debet berurut tanggal, DIHITUNG DI CLIENT, bukan disimpen per baris, biar
// otomatis ke-update begitu Debet/Kredit baris mana pun diedit tanpa perlu recompute job).
export const cekUmpSettings = sqliteTable('cek_ump_settings', {
  id: integer('id').primaryKey().default(1),
  saldoAwal: real('saldo_awal')
})

// ---------- Multi Currency (kartu stok FIFO buat rekening mata uang asing) ----------
export const mcAccounts = sqliteTable('mc_accounts', {
  id: text('id').primaryKey(),
  groupId: text('group_id').references(() => bankGroups.id),
  namaRek: text('nama_rek').notNull(),
  noRek: text('no_rek').default(''),
  currency: text('currency').notNull(), // 'USD' | 'EUR' | 'SGD' | ...
  // Saldo & kurs rekening ini SEBELUM mulai dipakai di sistem (mis. rekening udah
  // ada isi duluan sebelum upload mutasi pertama). Disimpan di sini sebagai
  // "sumber kebenaran" buat ditampilkan di Master Data, TAPI juga otomatis
  // di-sinkronin jadi satu baris mc_txns ber-isOpening=true (lihat
  // server/api/mc/accounts/[id].patch.ts) -- biar saldo awal ini ikut bisa
  // dipakai sebagai lot FIFO pertama waktu alokasi debit, tanpa perlu logic
  // khusus terpisah di eligibleLots()/remainingOfLot().
  kursAwal: real('kurs_awal'),
  saldoAwal: real('saldo_awal'),
  // Prefix format buat auto-generate kolom "No Bank" di Multi Currency, pola sama persis
  // bankAccounts.noBankFormatDebet/Kredit di atas (mis. "BKIM/" -> jadi "BKIM/2026/08/001").
  // Null/kosong = auto-generate dimatikan buat sisi itu.
  noBankFormatDebet: text('no_bank_format_debet'),
  noBankFormatKredit: text('no_bank_format_kredit'),
  urutan: integer('urutan').notNull().default(0)
}, (t) => ({
  groupIdx: index('mc_accounts_group_idx').on(t.groupId)
}))

export const mcTxns = sqliteTable('mc_txns', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => mcAccounts.id),
  tanggal: text('tanggal').notNull(),
  description: text('description').default(''),
  teller: text('teller').default(''),
  noBank: text('no_bank').default(''), // referensi manual bebas, pola sama "No Bank" di Rincian Bank
  keterangan: text('keterangan').default(''), // catatan bebas manual, pola sama "Catatan" di Rincian Bank
  debet: real('debet').notNull().default(0), // uang keluar, dalam mata uang asing
  kredit: real('kredit').notNull().default(0), // uang masuk, dalam mata uang asing -> jadi "lot" FIFO
  saldo: real('saldo').notNull().default(0), // saldo berjalan dari file bank -- informatif aja, gak dihitung ulang
  kurs: real('kurs'), // kurs konversi ke Rupiah -- cuma relevan/keisi di baris kredit (lot)
  // Tie-breaker urutan tampilan buat baris tanggal sama (pola sama persis bankTxns.urutan) --
  // juga nentuin urutan FIFO antar lot kredit di tanggal yang sama waktu alokasi.
  urutan: real('urutan'),
  // true = baris ini auto-generated dari mcAccounts.saldoAwal/kursAwal (bukan hasil
  // upload/tambah manual) -- cuma boleh diedit lewat Master Data, gak lewat
  // PATCH/DELETE biasa (lihat guard di server/api/mc/txns/[id].patch.ts & .delete.ts).
  isOpening: integer('is_opening', { mode: 'boolean' }).notNull().default(false)
}, (t) => ({
  accountTanggalIdx: index('mc_txns_account_tanggal_idx').on(t.accountId, t.tanggal, t.urutan)
}))

/** Catatan "debit X ambil sejumlah Y dari lot kredit Z" -- sengaja gak ada kolom "sisa lot"
 *  didenormalisasi di mcTxns, dihitung live dari sini (kredit - SUM(jumlahFx)) di client,
 *  biar gak ada 2 sumber kebenaran yang bisa drift. */
export const mcAllocations = sqliteTable('mc_allocations', {
  id: text('id').primaryKey(),
  debitTxnId: text('debit_txn_id').notNull().references(() => mcTxns.id),
  creditTxnId: text('credit_txn_id').notNull().references(() => mcTxns.id),
  jumlahFx: real('jumlah_fx').notNull(), // berapa dari lot (creditTxnId) ini kepake debit ini
  // SNAPSHOT kurs lot waktu alokasi dibuat -- kalau kurs lot itu diedit belakangan (sebelum
  // dipakai alokasi lain), alokasi lama yang udah ada di sini TIDAK ikut berubah.
  kurs: real('kurs').notNull()
}, (t) => ({
  debitIdx: index('mc_allocations_debit_idx').on(t.debitTxnId),
  creditIdx: index('mc_allocations_credit_idx').on(t.creditTxnId)
}))
