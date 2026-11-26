<script setup lang="ts">
import { fmtNum, fmtRp, parseNum } from '~/utils/format'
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
  debet: number; kredit: number; saldo: number; kurs: number | null; urutan: number | null
}
type McAllocation = { id: string; debitTxnId: string; creditTxnId: string; jumlahFx: number; kurs: number }

const accounts = ref<McAccount[]>([])
const txns = ref<McTxn[]>([])
const allocations = ref<McAllocation[]>([])
const filterGroup = ref('')
const selectedAccountId = ref('')
const status = ref<{ type: 'ok' | 'err'; msg: string } | null>(null)
const root = ref<HTMLElement | null>(null)

async function loadAccounts() {
  accounts.value = await api<McAccount[]>('/api/mc/accounts')
  if (!selectedAccountId.value && accounts.value.length) selectedAccountId.value = accounts.value[0]!.id
}
await Promise.all([loadGroups(), refreshLock(), loadAccounts()])

// -- tambah rekening langsung di halaman ini -- biar gak perlu bolak-balik ke
// Master Data cuma buat bikin rekening pertama sebelum bisa upload.
const newAccount = reactive({ groupId: '', namaRek: '', noRek: '', currency: 'USD' })
async function addAccount() {
  if (!newAccount.namaRek.trim() || !newAccount.currency.trim()) {
    status.value = { type: 'err', msg: 'Nama Rekening dan Mata Uang wajib diisi.' }
    return
  }
  try {
    const created = await api<McAccount>('/api/mc/accounts', {
      method: 'POST',
      body: { ...newAccount, groupId: newAccount.groupId || null, currency: newAccount.currency.trim().toUpperCase() }
    })
    accounts.value.push(created)
    selectedAccountId.value = created.id
    newAccount.namaRek = ''
    newAccount.noRek = ''
    status.value = { type: 'ok', msg: 'Rekening ditambahkan.' }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal tambah rekening.' }
  }
}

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
    allocDraft[lot.id] = take > 0 ? String(take) : ''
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
        <div v-if="lockYm" class="lock-banner no-export" style="margin:0 0 0 auto;">
          🔒 Periode terkunci sampai <strong>{{ lockLabel }}</strong>.
        </div>
      </div>
      <div class="upload-box" style="margin-top:6px;">
        <span class="gm-label">+ Tambah Rekening:</span>
        <select v-model="newAccount.groupId" style="width:130px;">
          <option value="">Tanpa Grup</option>
          <option v-for="s in sections.filter(x => x.id)" :key="s.id!" :value="s.id!">{{ s.nama }}</option>
        </select>
        <input v-model="newAccount.namaRek" placeholder="Nama Rekening" style="width:160px;" />
        <input v-model="newAccount.noRek" placeholder="No. Rekening" style="width:150px;" />
        <input v-model="newAccount.currency" placeholder="Mata Uang (mis. USD)" style="width:140px;text-transform:uppercase;" @keyup.enter="addAccount" />
        <button class="btn secondary" @click="addAccount">+ Tambah</button>
      </div>
    </div>

    <div v-if="!accounts.length" class="empty-state">
      Belum ada rekening Multi Currency. Tambah dulu lewat form "+ Tambah Rekening" di atas (atau menu Master Data, panel "💱 Rekening Multi Currency").
    </div>
    <div v-else-if="!selectedAccountId" class="empty-state">
      Pilih rekening dulu di atas.
    </div>
    <div v-else-if="!sortedTxns.length" class="empty-state">
      Belum ada transaksi di rekening ini. Upload file mutasi bank lewat tombol di atas.
    </div>

    <div v-else class="panel">
      <div class="table-wrap">
        <table class="dense">
          <thead>
            <tr>
              <th>Tanggal</th><th>Uraian</th><th>Teller</th>
              <th class="num">Debet</th><th class="num">Kredit</th><th class="num">Saldo</th>
              <th class="num">Kurs</th><th class="num">Nilai Rupiah</th><th class="num">Sisa Lot</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="r in sortedTxns" :key="r.id">
              <tr>
                <td>{{ r.tanggal }}</td>
                <td style="min-width:220px;">{{ r.description }}</td>
                <td>{{ r.teller }}</td>
                <td class="num">{{ r.debet ? fmtNum(r.debet) : '' }}</td>
                <td class="num">{{ r.kredit ? fmtNum(r.kredit) : '' }}</td>
                <td class="num">{{ fmtNum(r.saldo) }}</td>
                <td class="num">
                  <input
                    v-if="r.kredit > 0" class="cell-input" style="text-align:right;width:100px;"
                    :value="r.kurs === null ? '' : fmtNum(r.kurs)" placeholder="isi kurs"
                    :disabled="isLocked(r.tanggal) || usedOfLot(r.id) > 0.001"
                    :title="usedOfLot(r.id) > 0.001 ? 'Lot ini udah kepake alokasi -- batalkan dulu buat ubah kurs' : ''"
                    @change="patchKurs(r, ($event.target as HTMLInputElement).value)"
                  />
                </td>
                <td class="num">
                  <span v-if="rupiahValue(r) !== null">{{ fmtRp(rupiahValue(r)!) }}</span>
                  <span v-else-if="r.debet > 0" style="color:#999;font-style:italic;">Belum dialokasikan</span>
                </td>
                <td class="num">{{ r.kredit > 0 ? fmtNum(remainingOfLot(r)) : '' }}</td>
                <td>
                  <template v-if="r.debet > 0">
                    <button v-if="!allocationsFor(r.id).length" class="btn secondary" style="padding:3px 8px;font-size:11px;" @click="openAllocate(r)">Alokasikan</button>
                    <button v-else class="btn danger" style="padding:3px 8px;font-size:11px;" @click="cancelAllocate(r)">Batalkan</button>
                  </template>
                </td>
              </tr>
              <tr v-if="expandedDebitId === r.id" class="alloc-panel-row">
                <td colspan="10">
                  <div class="alloc-panel">
                    <strong>Pilih lot kredit buat debit {{ fmtNum(r.debet) }} (tanggal {{ r.tanggal }}):</strong>
                    <table class="dense alloc-lot-table">
                      <thead><tr><th>Tanggal Lot</th><th class="num">Sisa</th><th class="num">Kurs</th><th class="num">Jumlah Dipakai</th></tr></thead>
                      <tbody>
                        <tr v-if="!eligibleLots(r).length"><td colspan="4" class="empty-state">Gak ada lot kredit yang elig (kurs udah diisi &amp; tanggal &lt;= debit ini).</td></tr>
                        <tr v-for="lot in eligibleLots(r)" :key="lot.id">
                          <td>{{ lot.tanggal }}</td>
                          <td class="num">{{ fmtNum(remainingOfLot(lot)) }}</td>
                          <td class="num">{{ fmtNum(lot.kurs) }}</td>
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
