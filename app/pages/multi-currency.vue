<script setup lang="ts">
import { fmtNum, parseNum } from '~/utils/format'
import { findHeaderRow, parseSheetDate, parseSheetNumber } from '~/utils/sheetImport'

/**
 * Multi Currency — kartu stok FIFO buat rekening mata uang asing. Baris kredit
 * (uang masuk) adalah "lot" yang dikasih kurs sendiri-sendiri; baris debit (uang
 * keluar) harus dialokasikan manual ke satu/beberapa lot (daftarnya ditawarin
 * FIFO, paling lama duluan) sebelum nilai Rupiah-nya kehitung. Berdiri sendiri —
 * gak nulis/nyambung ke Rincian Bank atau List Pajak.
 */

const api = useApi()
const { sections, load: loadGroups } = useGroups()
const { isLocked, refresh: refreshLock, label: lockLabel, lockYm } = usePeriodLock()
const { readFileRows } = useXlsx()

type McAccount = { id: string; groupId: string | null; namaRek: string; noRek: string | null; currency: string }
type McTxn = {
  id: string; accountId: string; tanggal: string; description: string | null; teller: string | null
  noBank: string | null; keterangan: string | null; debet: number; kredit: number; saldo: number; kurs: number | null
  urutan: number | null; isOpening: boolean
}
type McAllocation = { id: string; debitTxnId: string; creditTxnId: string; jumlahFx: number; kurs: number }

const accounts = ref<McAccount[]>([])
const txns = ref<McTxn[]>([])
const allocations = ref<McAllocation[]>([])
const filterGroup = ref('')
const selectedAccountId = ref('')
const filterDateFrom = ref('') // kosong = gak dibatesin (tetap nampilin seluruh histori kayak sebelumnya)
const filterDateTo = ref('')
const status = ref<{ type: 'ok' | 'err'; msg: string } | null>(null)
const root = ref<HTMLElement | null>(null)

async function loadAccounts() {
  accounts.value = await api<McAccount[]>('/api/mc/accounts')
  if (!selectedAccountId.value && accounts.value.length) selectedAccountId.value = accounts.value[0]!.id
}
await Promise.all([loadGroups(), refreshLock(), loadAccounts()])

const visibleAccounts = computed(() =>
  accounts.value.filter(a => !filterGroup.value || (a.groupId || '') === filterGroup.value)
)

async function loadTxns() {
  if (!selectedAccountId.value) { txns.value = []; allocations.value = []; return }
  ;[txns.value, allocations.value] = await Promise.all([
    api<McTxn[]>('/api/mc/txns', { query: { accountId: selectedAccountId.value } }),
    api<McAllocation[]>('/api/mc/allocations')
  ])
}
watch(selectedAccountId, loadTxns, { immediate: true })

/** Dipaksa ganti abis alokasi/batalkan -- dipasang sebagai :key di <table> biar Vue
 *  nge-remount SELURUH tabel dari nol (bukan coba diff per-cell) setelah data lot
 *  (Sisa Lot/Saldo Rupiah) berubah gara-gara alokasi baru/dibatalkan. Gak dipasang
 *  di loadTxns() generik (dipanggil juga pas ganti rekening/filter) biar refresh
 *  rutin tetap ringan, cuma dipicu khusus di 2 aksi yang dikeluhkan. */
const tableKey = ref(0)

/** Urutan tampil = FIFO beneran: tanggal dulu, `urutan` (tie-breaker dari
 *  urutan baris di file upload) buat baris tanggal sama persis -- sort JS
 *  stabil (ES2019+) jadi baris yang urutan-nya kebetulan sama tetap jaga
 *  urutan balikan server (udah ke-ORDER BY urutan ASC dari situ). */
const sortedTxns = computed(() =>
  [...txns.value].sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? -1 : 1
    return (a.urutan ?? 0) - (b.urutan ?? 0)
  })
)

/** Filter tanggal cuma mbatesin TAMPILAN tabel -- perhitungan FIFO (usedOfLot/
 *  remainingOfLot/saldoRupiahOf) tetap jalan dari sortedTxns PENUH (gak ikut
 *  difilter), soalnya saldo berjalan & sisa lot harus akumulasi dari histori
 *  lengkap, bukan cuma potongan tanggal yang lagi dilihat. */
const visibleTxns = computed(() =>
  sortedTxns.value.filter(r =>
    (!filterDateFrom.value || r.tanggal >= filterDateFrom.value) &&
    (!filterDateTo.value || r.tanggal <= filterDateTo.value)
  )
)

function allocationsFor(debitTxnId: string) {
  return allocations.value.filter(a => a.debitTxnId === debitTxnId)
}
function usedOfLot(creditTxnId: string) {
  return allocations.value.filter(a => a.creditTxnId === creditTxnId).reduce((s, a) => s + a.jumlahFx, 0)
}
function remainingOfLot(r: McTxn) {
  return r.kredit - usedOfLot(r.id)
}
/** Kredit: kredit*kurs langsung. Debit: sum alokasi (jumlahFx*kurs tiap lot yang
 *  kepake) -- null kalau belum dialokasikan sama sekali (bukan 0, biar beda jelas
 *  sama "nilainya memang nol"). */
function rupiahValue(r: McTxn): number | null {
  if (r.kredit > 0 && r.kurs != null) return r.kredit * r.kurs
  if (r.debet > 0) {
    const allocs = allocationsFor(r.id)
    if (!allocs.length) return null
    return allocs.reduce((s, a) => s + a.jumlahFx * a.kurs, 0)
  }
  return null
}

async function patchKurs(r: McTxn, value: string) {
  const kurs = value.trim() === '' ? null : parseNum(value)
  try {
    await api(`/api/mc/txns/${r.id}`, { method: 'PATCH', body: { kurs } })
    r.kurs = kurs
    status.value = null
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal update kurs.' }
    await loadTxns()
  }
}

/** Rupiah 2 angka di belakang koma (fmtRp biasa bulatin ke Rupiah penuh) --
 *  dipakai khusus buat Nilai Rupiah & Saldo Rupiah di modul ini biar kurs yang
 *  gak bulat (mis. 17.893,76) gak kehilangan presisi di nilai konversinya. */
function fmtRp2(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return ''
  return 'Rp ' + n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Daftar kurs UNIK yang kepake buat 1 debit -- bisa lebih dari 1 kalau alokasinya
 *  kepecah ke beberapa lot beda kurs (ditampilin satu-satu, bukan dirata-ratain,
 *  biar kelihatan jelas dari lot mana aja debit ini "narik"). Urut sesuai urutan
 *  baris alokasi di database (openAllocate ngisi FIFO dari lot paling lama duluan,
 *  jadi urutannya udah natural). Kredit: cuma 1 angka (kurs lot itu sendiri). */
function kursList(r: McTxn): number[] {
  if (r.kredit > 0) return r.kurs !== null ? [r.kurs] : []
  if (r.debet > 0) {
    const seen = new Set<number>()
    const list: number[] = []
    for (const a of allocationsFor(r.id)) {
      if (!seen.has(a.kurs)) { seen.add(a.kurs); list.push(a.kurs) }
    }
    return list
  }
  return []
}

/** "Saldo Rupiah" = saldo portofolio KUMULATIF dalam Rupiah berjalan dari baris
 *  paling awal -- mirror kolom "Saldo" (saldo FX mentah dari rekening) tapi
 *  dikonversi Rupiah, BUKAN nilai transaksi baris itu sendiri (itu udah ada di
 *  kolom "Nilai Rupiah"). Makanya selalu keisi di SEMUA baris, termasuk debit:
 *  kredit nambah (kredit*kurs), debit ngurangin SEBESAR nilai yang BENERAN udah
 *  dialokasikan (rupiahValue) -- debit yang belum dialokasikan belum ngurangin
 *  apa-apa (nilainya belum ketahuan), nanti ke-update begitu dialokasikan.
 *  Dihitung dari sortedTxns PENUH (bukan visibleTxns) biar gak kepotong filter tanggal. */
const saldoRupiahById = computed(() => {
  const map = new Map<string, number>()
  let cum = 0
  for (const r of sortedTxns.value) {
    if (r.kredit > 0 && r.kurs != null) cum += r.kredit * r.kurs
    else if (r.debet > 0) {
      const v = rupiahValue(r)
      if (v !== null) cum -= v
    }
    map.set(r.id, cum)
  }
  return map
})
function saldoRupiahOf(id: string): number {
  return saldoRupiahById.value.get(id) ?? 0
}

/** Warna cell No Bank -- pola sama persis Rincian Bank: merah kalau debit (uang
 *  keluar), hijau kalau kredit (uang masuk). */
function noBankCellStyle(r: McTxn) {
  if (r.debet > 0) return 'background:#e39688'
  if (r.kredit > 0) return 'background:#88e39a'
  return ''
}

async function patchNoBank(r: McTxn, value: string) {
  try {
    await api(`/api/mc/txns/${r.id}`, { method: 'PATCH', body: { noBank: value } })
    r.noBank = value
    status.value = null
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal update No Bank.' }
    await loadTxns()
  }
}

async function patchKeterangan(r: McTxn, value: string) {
  try {
    await api(`/api/mc/txns/${r.id}`, { method: 'PATCH', body: { keterangan: value } })
    r.keterangan = value
    status.value = null
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal update Keterangan.' }
    await loadTxns()
  }
}

// -- centang buat hapus banyak transaksi sekaligus --
// Baris yang gak boleh dicentang/dihapus: Saldo Awal (isOpening), baris yang udah
// kepake di alokasi (sebagai debit maupun lot kredit), atau periode terkunci --
// mirror guard yang sama di server/api/mc/txns/[id].delete.ts, biar gak nyentang
// baris yang pasti bakal ditolak servernya.
const multi = useMultiSelect()
const selectedIds = multi.selectedIds
function isUsedInAllocation(id: string) {
  return allocations.value.some(a => a.debitTxnId === id || a.creditTxnId === id)
}
function canDelete(r: McTxn) {
  return !r.isOpening && !isUsedInAllocation(r.id) && !isLocked(r.tanggal)
}
const deletableVisibleIds = computed(() => visibleTxns.value.filter(canDelete).map(r => r.id))

async function deleteSelected() {
  const ids = [...selectedIds]
  if (!ids.length) return
  if (!confirm(`Hapus ${ids.length} transaksi terpilih?`)) return
  let ok = 0, fail = 0
  for (const id of ids) {
    try {
      await api(`/api/mc/txns/${id}`, { method: 'DELETE' })
      selectedIds.delete(id)
      ok++
    } catch {
      fail++
    }
  }
  await loadTxns()
  tableKey.value++
  status.value = fail
    ? { type: 'err', msg: `${ok} transaksi dihapus, ${fail} gagal (kemungkinan udah dipakai alokasi / periode terkunci).` }
    : { type: 'ok', msg: `${ok} transaksi dihapus.` }
}

// -- alokasi FIFO --
const expandedDebitId = ref<string | null>(null)
const allocDraft = reactive<Record<string, string>>({})

/** Lot yang elig buat 1 debit: rekening sama, kurs udah keisi, tanggal lot <=
 *  tanggal debit (gak boleh "pinjam" dari kredit yang belum terjadi), sisanya
 *  masih ada. Dari sortedTxns -> udah FIFO (tanggal lalu urutan ASC). */
function eligibleLots(debitTxn: McTxn) {
  return sortedTxns.value.filter(r =>
    r.kredit > 0 && r.kurs != null && r.tanggal <= debitTxn.tanggal && remainingOfLot(r) > 0.001
  )
}

function openAllocate(debitTxn: McTxn) {
  expandedDebitId.value = debitTxn.id
  Object.keys(allocDraft).forEach(k => delete allocDraft[k])
  // Auto-prefill FIFO greedy: ambil dari lot paling lama sampai pas kebutuhan,
  // sisanya tetap bisa diedit manual user kalau mau pakai lot lain.
  let need = debitTxn.debet
  for (const lot of eligibleLots(debitTxn)) {
    if (need <= 0.001) break
    const take = Math.min(remainingOfLot(lot), need)
    // fmtNum (format Indonesia, koma desimal) -- BUKAN String(take) (format JS,
    // titik desimal) -- soalnya input ini di-parse balik pakai parseNum(), yang
    // mengasumsikan semua titik adalah pemisah ribuan (konvensi Indonesia). Kalau
    // dipaksa String(take) kayak sebelumnya, "37693.2" kebaca parseNum jadi
    // 3.769.320 (titik-nya ketelen jadi pemisah ribuan) -- totalnya meleset jauh.
    allocDraft[lot.id] = take > 0 ? fmtNum(take) : ''
    need -= take
  }
}
function closeAllocate() {
  expandedDebitId.value = null
}
function draftTotal(): number {
  return Object.values(allocDraft).reduce((s, v) => s + (parseNum(v) || 0), 0)
}

async function submitAllocate(debitTxn: McTxn) {
  const payload = Object.entries(allocDraft)
    .map(([creditTxnId, v]) => ({ creditTxnId, jumlahFx: parseNum(v) || 0 }))
    .filter(a => a.jumlahFx > 0)
  if (!payload.length) { status.value = { type: 'err', msg: 'Isi jumlah dari minimal 1 lot.' }; return }
  try {
    await api(`/api/mc/txns/${debitTxn.id}/allocate`, { method: 'POST', body: { allocations: payload } })
    closeAllocate()
    await loadTxns()
    tableKey.value++
    status.value = { type: 'ok', msg: 'Alokasi kurs disimpan.' }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal simpan alokasi.' }
  }
}

async function cancelAllocate(debitTxn: McTxn) {
  if (!confirm('Batalkan alokasi kurs baris ini? Sisa lot yang kepake bakal kebuka lagi.')) return
  try {
    await api(`/api/mc/txns/${debitTxn.id}/unallocate`, { method: 'POST' })
    await loadTxns()
    tableKey.value++
    status.value = { type: 'ok', msg: 'Alokasi dibatalkan.' }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal batalkan alokasi.' }
  }
}

// -- import Excel --
const HEADERS = {
  tanggal: ['TANGGAL TRANSAKSI', 'TANGGAL', 'DATE'],
  description: ['URAIAN TRANSAKSI', 'URAIAN', 'KETERANGAN', 'DESKRIPSI'],
  teller: ['TELLER'],
  debet: ['DEBET', 'DEBIT'],
  kredit: ['KREDIT', 'CREDIT'],
  saldo: ['SALDO', 'BALANCE']
}

/** Kunci dedup: komposit tanggal+uraian+debet+kredit+saldo -- kolom Saldo di
 *  laporan bank resmi hampir kayak checksum (saldo berjalan beda walau transaksi
 *  lain kebetulan sama), jadi false-positive duplikat ke baris yang BENERAN beda
 *  praktis gak mungkin. Gak ada konsep periode filter di modul ini (tabel selalu
 *  nampilin SELURUH histori 1 rekening), jadi dedup dibandingkan ke `txns.value`
 *  langsung -- gak ada gap kayak yang pernah kejadian di List PM. */
function dupKey(o: { tanggal: string; description: string; debet: number; kredit: number; saldo: number }) {
  return [o.tanggal, o.description.trim().toLowerCase(), o.debet, o.kredit, o.saldo].join('|')
}

const uploading = ref(false)
async function onUpload(evt: Event) {
  const input = evt.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!selectedAccountId.value) { status.value = { type: 'err', msg: 'Pilih rekening dulu sebelum upload.' }; return }

  uploading.value = true
  try {
    const sheet = await readFileRows(file, HEADERS, 3)
    const header = findHeaderRow(sheet, HEADERS, 3)
    if (!header) {
      status.value = { type: 'err', msg: 'Header kolom tidak ketemu. File butuh minimal kolom Tanggal, Debet, Kredit.' }
      return
    }

    const existingKeys = new Set(
      txns.value.map(r => dupKey({ tanggal: r.tanggal, description: r.description || '', debet: r.debet, kredit: r.kredit, saldo: r.saldo }))
    )

    const payload: Record<string, unknown>[] = []
    let invalid = 0, duplicate = 0
    for (let i = header.index + 1; i < sheet.length; i++) {
      const r = sheet[i] || []
      const at = (f: string) => header.map[f] === undefined ? '' : r[header.map[f]!]
      const tanggal = parseSheetDate(at('tanggal'))
      if (!tanggal) { invalid++; continue }
      const description = String(at('description') || '').trim()
      const teller = String(at('teller') || '').trim()
      const debet = parseSheetNumber(at('debet'))
      const kredit = parseSheetNumber(at('kredit'))
      const saldo = parseSheetNumber(at('saldo'))

      const key = dupKey({ tanggal, description, debet, kredit, saldo })
      if (existingKeys.has(key)) { duplicate++; continue }
      existingKeys.add(key)

      payload.push({ accountId: selectedAccountId.value, tanggal, description, teller, debet, kredit, saldo })
    }

    if (!payload.length) {
      status.value = { type: 'err', msg: `Tidak ada baris yang bisa diimpor${duplicate ? ` (${duplicate} baris duplikat dilewati)` : ''}.` }
      return
    }

    const lockedCount = payload.filter(p => isLocked(p.tanggal as string)).length
    if (lockedCount > 0) {
      const proceed = confirm(
        `${lockedCount} dari ${payload.length} baris ada di periode terkunci (sampai ${lockLabel.value}) dan TIDAK akan diimpor.\n\nLanjut import ${payload.length - lockedCount} baris sisanya?`
      )
      if (!proceed) { status.value = { type: 'err', msg: 'Import dibatalkan.' }; return }
    }

    const res = await api<{ inserted: number; skipped: number }>('/api/mc/txns/bulk', { method: 'POST', body: { rows: payload } })
    await loadTxns()

    let msg = `${res.inserted} baris diimpor`
    if (duplicate) msg += `, ${duplicate} baris duplikat dilewati`
    if (invalid) msg += `, ${invalid} baris tanpa tanggal valid dilewati`
    if (res.skipped) msg += `, ${res.skipped} baris ditolak server (periode terkunci / data kurang)`
    status.value = { type: res.inserted ? 'ok' : 'err', msg: msg + '.' }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || e?.message || 'Gagal baca file Excel.' }
  } finally {
    uploading.value = false
  }
}
</script>

<template>
  <div ref="root">
    <div class="topbar">
      <div><h2>Multi Currency</h2></div>
    </div>

    <StatusBox :status="status" />

    <div class="panel no-export">
      <div class="upload-box">
        <span class="gm-label">Grup:</span>
        <select v-model="filterGroup">
          <option value="">Semua grup</option>
          <option v-for="s in sections" :key="s.id || 'none'" :value="s.id || ''">{{ s.nama }}</option>
        </select>
        <span class="gm-label">Rekening:</span>
        <select v-model="selectedAccountId" style="min-width:220px;">
          <option value="">- Pilih rekening -</option>
          <option v-for="a in visibleAccounts" :key="a.id" :value="a.id">{{ a.namaRek }} ({{ a.currency }}){{ a.noRek ? ' - ' + a.noRek : '' }}</option>
        </select>
        <label class="btn" :class="{ disabled: uploading || !selectedAccountId }" style="cursor:pointer;">
          {{ uploading ? '⏳ Memproses…' : '📤 Upload Excel' }}
          <input type="file" accept=".xlsx,.xls" style="display:none;" :disabled="uploading || !selectedAccountId" @change="onUpload" />
        </label>
        <span class="gm-label" style="margin-left:10px;">Tampilkan:</span>
        <input type="date" v-model="filterDateFrom" />
        <span class="gm-label">s/d</span>
        <input type="date" v-model="filterDateTo" />
        <button v-if="selectedIds.size" class="btn danger" style="margin-left:10px;" @click="deleteSelected">🗑 Hapus {{ selectedIds.size }} Terpilih</button>
        <div v-if="lockYm" class="lock-banner no-export" style="margin:0 0 0 auto;">
          🔒 Periode terkunci sampai <strong>{{ lockLabel }}</strong>.
        </div>
      </div>
    </div>

    <div v-if="!accounts.length" class="empty-state">
      Belum ada rekening Multi Currency. Tambah dulu lewat menu Master Data (panel "💱 Rekening Multi Currency").
    </div>
    <div v-else-if="!selectedAccountId" class="empty-state">
      Pilih rekening dulu di atas.
    </div>
    <div v-else-if="!sortedTxns.length" class="empty-state">
      Belum ada transaksi di rekening ini. Upload file mutasi bank lewat tombol di atas.
    </div>
    <div v-else-if="!visibleTxns.length" class="empty-state">
      Gak ada transaksi yang cocok sama filter tanggal ini.
    </div>

    <div v-else class="panel">
      <div class="table-wrap">
        <table class="dense" :key="tableKey">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  :checked="deletableVisibleIds.length > 0 && deletableVisibleIds.every(id => selectedIds.has(id))"
                  @change="multi.toggleAll(deletableVisibleIds)"
                />
              </th>
              <th>Tanggal</th><th class="col-uraian">Uraian</th>
              <th class="num">Debet</th><th class="num">Kredit</th><th class="num">Saldo</th>
              <th class="num">Kurs</th><th class="num">Nilai Rupiah</th><th class="num">Sisa Lot</th><th class="num">Saldo Rupiah</th>
              <th>No Bank</th><th>Keterangan</th><th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="r in visibleTxns" :key="r.id">
              <tr>
                <td>
                  <input
                    type="checkbox" :checked="selectedIds.has(r.id)" :disabled="!canDelete(r)"
                    :title="r.isOpening ? 'Baris Saldo Awal gak bisa dihapus' : (isUsedInAllocation(r.id) ? 'Udah dipakai di alokasi -- batalkan dulu' : (isLocked(r.tanggal) ? 'Periode terkunci' : ''))"
                    @change="multi.toggle(r.id)"
                  />
                </td>
                <td>{{ r.tanggal }}</td>
                <td class="col-uraian">{{ r.description }}</td>
                <td class="num">{{ r.debet ? fmtNum(r.debet) : '' }}</td>
                <td class="num">{{ r.kredit ? fmtNum(r.kredit) : '' }}</td>
                <td class="num">{{ fmtNum(r.isOpening ? r.kredit : r.saldo) }}</td>
                <td class="num">
                  <input
                    v-if="r.kredit > 0" class="cell-input" style="text-align:right;width:100px;"
                    :value="r.kurs === null ? '' : fmtNum(r.kurs, false, 3)" placeholder="isi kurs"
                    :disabled="isLocked(r.tanggal) || usedOfLot(r.id) > 0.001 || r.isOpening"
                    :title="r.isOpening ? 'Saldo Awal -- ubah lewat Master Data' : (usedOfLot(r.id) > 0.001 ? 'Lot ini udah kepake alokasi -- batalkan dulu buat ubah kurs' : '')"
                    @change="patchKurs(r, ($event.target as HTMLInputElement).value)"
                  />
                  <span v-else-if="r.debet > 0 && kursList(r).length > 1">
                    <span v-for="(k, ki) in kursList(r)" :key="ki" style="display:block;font-size:10px;line-height:1.3;color:var(--muted);">{{ fmtNum(k, false, 3) }}</span>
                  </span>
                  <span v-else-if="r.debet > 0 && kursList(r).length === 1">{{ fmtNum(kursList(r)[0], false, 3) }}</span>
                </td>
                <td class="num">
                  <span v-if="rupiahValue(r) !== null">{{ fmtRp2(rupiahValue(r)) }}</span>
                  <span v-else-if="r.debet > 0" style="color:#999;font-style:italic;">Belum dialokasikan</span>
                </td>
                <td class="num">{{ r.kredit > 0 ? fmtNum(remainingOfLot(r)) : '' }}</td>
                <td class="num">{{ fmtRp2(saldoRupiahOf(r.id)) }}</td>
                <td :style="noBankCellStyle(r)">
                  <input
                    class="cell-input" :value="r.noBank" style="width:120px;"
                    :disabled="isLocked(r.tanggal) || r.isOpening"
                    @change="patchNoBank(r, ($event.target as HTMLInputElement).value)"
                  />
                </td>
                <td>
                  <input
                    class="cell-input" :value="r.keterangan" style="width:140px;"
                    :disabled="isLocked(r.tanggal) || r.isOpening"
                    @change="patchKeterangan(r, ($event.target as HTMLInputElement).value)"
                  />
                </td>
                <td>
                  <template v-if="r.debet > 0">
                    <button v-if="!allocationsFor(r.id).length" class="btn secondary" style="padding:3px 8px;font-size:11px;" title="Alokasikan" @click="openAllocate(r)">🔗</button>
                    <button v-else class="btn danger" style="padding:3px 8px;font-size:11px;" @click="cancelAllocate(r)">Batalkan</button>
                  </template>
                </td>
              </tr>
              <tr v-if="expandedDebitId === r.id" class="alloc-panel-row">
                <td colspan="13">
                  <div class="alloc-panel">
                    <strong>Pilih lot kredit buat debit {{ fmtNum(r.debet) }} (tanggal {{ r.tanggal }}):</strong>
                    <table class="dense alloc-lot-table">
                      <thead><tr><th>Tanggal Lot</th><th class="num">Sisa</th><th class="num">Kurs</th><th class="num">Jumlah Dipakai</th></tr></thead>
                      <tbody>
                        <tr v-if="!eligibleLots(r).length"><td colspan="4" class="empty-state">Gak ada lot kredit yang elig (kurs udah diisi &amp; tanggal &lt;= debit ini).</td></tr>
                        <tr v-for="lot in eligibleLots(r)" :key="lot.id">
                          <td>{{ lot.tanggal }}</td>
                          <td class="num">{{ fmtNum(remainingOfLot(lot)) }}</td>
                          <td class="num">{{ fmtNum(lot.kurs, false, 3) }}</td>
                          <td class="num"><input class="cell-input" style="text-align:right;width:100px;" v-model="allocDraft[lot.id]" placeholder="0" /></td>
                        </tr>
                      </tbody>
                    </table>
                    <div class="alloc-panel-footer">
                      <span :style="{ color: Math.abs(draftTotal() - r.debet) < 0.01 ? 'var(--accent)' : '#c0392b' }">
                        Total dialokasikan: {{ fmtNum(draftTotal()) }} / {{ fmtNum(r.debet) }}
                      </span>
                      <button class="btn" :disabled="Math.abs(draftTotal() - r.debet) >= 0.01" @click="submitAllocate(r)">Simpan Alokasi</button>
                      <button class="btn secondary" @click="closeAllocate">Batal</button>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.table-wrap {
  max-height: 600px;
  overflow-y: auto;
}
/* Uraian transaksi bank sering panjang banget kalau dibiarin 1 baris (nowrap
   bawaan main.css) -- dibatasin lebar-nya & dibolehin wrap biar ngirit ruang
   horizontal buat kolom Kurs/Nilai Rupiah/Saldo Rupiah yang baru. */
.col-uraian {
  max-width: 200px;
  white-space: normal;
  word-break: break-word;
}
.alloc-panel-row td {
  background: #f7f8fc;
  padding: 12px 16px;
}
.alloc-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.alloc-lot-table {
  width: auto;
  min-width: 420px;
}
.alloc-panel-footer {
  display: flex;
  align-items: center;
  gap: 12px;
}
</style>
