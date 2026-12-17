<script setup lang="ts">
import { autoGrow, defaultPeriod, fmtRp, formatDateShort, parseTagList, lightenColor } from '~/utils/format'

const api = useApi()
const { groups, load: loadGroups } = useGroups()
const { isLocked, lockYm, label: lockLabel, refresh: refreshLock } = usePeriodLock()
type Account = { id: string; groupId: string | null; picId: string | null; bankType: string; namaRek: string; noRek: string; saldoAwal: number | null }
type Txn = {
  id: string; accountId: string; tanggal: string; transaksi: string; cabang: string | null;
  debet: number; kredit: number; saldo: number; bankType: string | null;
  noBankManual: string | null; ketTransaksiManual: string | null; tag: string | null;
  noteManual: string | null; checked: boolean; manual: boolean; urutan: number | null
}
type Tag = { id: string; nama: string }
type RowColor = { id: string; entityKind: string; entityId: string; color: string }

const accounts = ref<Account[]>([])
const txns = ref<Txn[]>([])
const tags = ref<Tag[]>([])
const rowColors = ref<RowColor[]>([])

const today = new Date()
function pad2(n: number) { return String(n).padStart(2, '0') }
function firstOfMonth(y: number, m: number) { return `${y}-${pad2(m)}-01` }
function lastOfMonth(y: number, m: number) { return `${y}-${pad2(m)}-${pad2(new Date(y, m, 0).getDate())}` }

await refreshLock()
const { year: defYear, month: defMonth } = defaultPeriod(today, lockYm.value)
const filterDateFrom = ref(firstOfMonth(defYear, defMonth))
const filterDateTo = ref(lastOfMonth(defYear, defMonth))
const filterBank = ref('') // '' = semua bank
const filterAccount = ref('') // '' = belum pilih rekening — datanya sengaja gak ditampilin dulu
const filterSearch = ref('')
const filterTags = ref<string[]>([]) // kosong = semua tag
const tagOptions = computed(() => tags.value.map(t => ({ value: t.nama, label: t.nama })))

/** Endpoint /api/bank-txns di-scope ke satu rekening + rentang tanggal (lihat
 *  komentar di server/api/bank-txns/index.get.ts) — jangan di-fetch kalau
 *  belum ada rekening yang dipilih, biar gak nge-download satu rekening pun
 *  sia-sia sebelum user milih. */
async function loadTxns() {
  txns.value = filterAccount.value
    ? await api('/api/bank-txns', { query: { accountId: filterAccount.value, from: filterDateFrom.value, to: filterDateTo.value } })
    : []
}
async function loadAll() {
  ;[accounts.value, tags.value, rowColors.value] = await Promise.all([
    api('/api/master/accounts'),
    api('/api/master/tags'),
    api('/api/row-colors')
  ])
  await loadTxns()
}
await Promise.all([loadAll(), loadGroups()])

const visibleAccounts = computed(() =>
  accounts.value.filter(a => (!filterBank.value || a.bankType === filterBank.value))
)

// Kalau rekening yang lagi dipilih jadi gak cocok lagi sama filter PIC/Bank (atau ke-hapus), reset pilihannya.
watch(visibleAccounts, (list) => {
  if (filterAccount.value && !list.some(a => a.id === filterAccount.value)) filterAccount.value = ''
})

const selectedAccount = computed(() => accounts.value.find(a => a.id === filterAccount.value) || null)

// -- combobox "Rekening": bisa pilih dari daftar atau ketik buat nyari --
function accountLabel(acc: Account) { return `${acc.bankType} · ${acc.namaRek} (${acc.noRek})` }
const accountQuery = ref('')
const accountDropdownOpen = ref(false)
watch(selectedAccount, (acc) => { accountQuery.value = acc ? accountLabel(acc) : '' }, { immediate: true })
const accountOptions = computed(() => {
  const q = accountQuery.value.trim().toLowerCase()
  if (!q || (selectedAccount.value && accountLabel(selectedAccount.value).toLowerCase() === q)) return visibleAccounts.value
  return visibleAccounts.value.filter(a => accountLabel(a).toLowerCase().includes(q))
})
function onAccountInput(value: string) {
  accountQuery.value = value
  accountDropdownOpen.value = true
  if (!value.trim()) filterAccount.value = ''
}
function pickAccount(acc: Account) {
  filterAccount.value = acc.id
  accountQuery.value = accountLabel(acc)
  accountDropdownOpen.value = false
}
function onAccountEnter() {
  if (accountOptions.value.length === 1) pickAccount(accountOptions.value[0]!)
}
function closeAccountDropdown() {
  accountDropdownOpen.value = false
  accountQuery.value = selectedAccount.value ? accountLabel(selectedAccount.value) : ''
}
/** Warna Grup rekening yang lagi dipilih — null kalau rekeningnya gak masuk grup manapun,
 *  biar header tabel balik ke warna default (bukan dipaksa abu-abu). */
const selectedAccountWarna = computed(() => groups.value.find(g => g.id === selectedAccount.value?.groupId)?.warna || null)

function txnsForAccount(accId: string) {
  const q = filterSearch.value.trim().toLowerCase()
  // Angka di query (titik/koma dibuang) dicocokkan ke nominal Debet/Kredit juga — biar
  // ngetik "220.000" atau "220000" sama-sama ketemu transaksi dengan nominal segitu.
  const qDigits = q.replace(/[^0-9]/g, '')
  function matchesSearch(t: Txn) {
    if (!q) return true
    if ([t.transaksi, t.cabang, t.noBankManual, t.ketTransaksiManual, t.tag, t.noteManual]
      .some(v => (v || '').toLowerCase().includes(q))) return true
    if (qDigits && ((t.debet && String(Math.round(t.debet)).includes(qDigits)) || (t.kredit && String(Math.round(t.kredit)).includes(qDigits)))) return true
    return false
  }
  function matchesTagFilter(t: Txn) {
    if (!filterTags.value.length) return true
    const list = parseTagList(t.tag)
    return filterTags.value.some(tag => list.includes(tag))
  }
  return txns.value
    .filter(t => t.accountId === accId && t.tanggal >= filterDateFrom.value && t.tanggal <= filterDateTo.value)
    .filter(matchesSearch)
    .filter(matchesTagFilter)
    .sort((a, b) => (a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : (a.urutan ?? 0) - (b.urutan ?? 0)))
}

// -- pagination tabel transaksi --
const PAGE_SIZE = 50
const currentPage = ref(1)
watch([filterAccount, filterDateFrom, filterDateTo], () => { currentPage.value = 1; loadTxns() })
watch(filterSearch, () => { currentPage.value = 1 })
watch(filterTags, () => { currentPage.value = 1 })

const allTxnsForSelected = computed(() => selectedAccount.value ? txnsForAccount(selectedAccount.value.id) : [])
const totalPages = computed(() => Math.max(1, Math.ceil(allTxnsForSelected.value.length / PAGE_SIZE)))
const pagedTxns = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE
  return allTxnsForSelected.value.slice(start, start + PAGE_SIZE)
})
function goToPage(p: number) {
  currentPage.value = Math.min(Math.max(1, p), totalPages.value)
}

// -- export: pas lagi export, tabel dipaksa render semua baris yang ke-filter
// (bukan cuma halaman yang lagi kelihatan) --
const exporting = ref(false)
const rowsInTable = computed(() => exporting.value ? allTxnsForSelected.value : pagedTxns.value)

function rowColor(id: string) {
  return rowColors.value.find(c => c.entityKind === 'rbtxn' && c.entityId === id)?.color || ''
}

/** Warna otomatis (merah Debet / hijau Kredit) cuma di cell "No Bank" — sisa baris
 * dibiarin putih. Warna manual (klik kanan) cuma di cell "Ket Transaksi". */
function autoCellStyle(t: Txn) {
  if (t.debet > 0) return 'background:#e39688'
  if (t.kredit > 0) return 'background:#88e39a'
  return ''
}
function manualCellStyle(t: Txn) {
  const manual = rowColor(t.id)
  return manual ? `background:${manual}` : ''
}

// -- popup tambah transaksi manual (satu form, target-nya selalu selectedAccount) --
const showAddModal = ref(false)
const addModalForm = reactive({ tanggal: '', transaksi: '', cabang: '', debet: '', kredit: '' })
function openAddModal() {
  if (!selectedAccount.value) return
  Object.assign(addModalForm, { tanggal: '', transaksi: '', cabang: '', debet: '', kredit: '' })
  showAddModal.value = true
}
function closeAddModal() { showAddModal.value = false }
async function submitAddModal() {
  if (!selectedAccount.value) return
  if (!addModalForm.tanggal) { alert('Isi tanggal transaksi dulu.'); return }
  try {
    await api('/api/bank-txns', {
      method: 'POST',
      body: {
        accountId: selectedAccount.value.id, tanggal: addModalForm.tanggal, transaksi: addModalForm.transaksi,
        cabang: addModalForm.cabang, debet: Number(addModalForm.debet) || 0, kredit: Number(addModalForm.kredit) || 0
      }
    })
    showAddModal.value = false
    await loadAll()
  } catch (e: any) {
    alert(e?.data?.statusMessage || 'Gagal nambah transaksi.')
  }
}

async function deleteTxn(id: string) {
  if (!confirm('Hapus transaksi ini?')) return
  try {
    await api(`/api/bank-txns/${id}`, { method: 'DELETE' })
    await loadAll()
  } catch (e: any) {
    alert(e?.data?.statusMessage || 'Gagal hapus transaksi.')
  }
}

/** Total Debet/Kredit SELURUH transaksi di periode+filter yang lagi aktif (bukan
 *  cuma 1 halaman) -- selalu nongol, beda dari selectedSummary di bawah yang cuma
 *  nongol pas ada baris dicentang. */
const totalSummary = computed(() => {
  let debet = 0, kredit = 0
  for (const t of allTxnsForSelected.value) { debet += t.debet || 0; kredit += t.kredit || 0 }
  return { debet, kredit }
})

const multi = useMultiSelect()
const selectedIds = multi.selectedIds
/** Sum Debet/Kredit baris yang lagi dicentang — discan dari allTxnsForSelected (bukan
 *  cuma pagedTxns) biar tetap bener kalau centangannya nyebar lintas halaman. */
const selectedSummary = computed(() => {
  if (!selectedIds.size) return null
  let debet = 0, kredit = 0
  for (const t of allTxnsForSelected.value) {
    if (selectedIds.has(t.id)) { debet += t.debet || 0; kredit += t.kredit || 0 }
  }
  return { debet, kredit }
})
async function deleteSelected() {
  const ids = [...selectedIds]
  if (!ids.length) return
  if (!confirm(`Hapus ${ids.length} transaksi terpilih?`)) return
  let ok = 0, fail = 0
  for (const id of ids) {
    try {
      await api(`/api/bank-txns/${id}`, { method: 'DELETE' })
      selectedIds.delete(id)
      ok++
    } catch {
      fail++
    }
  }
  await loadAll()
  if (fail) alert(`${ok} transaksi dihapus, ${fail} gagal (kemungkinan periode terkunci).`)
}

async function patchTxn(t: Txn, field: string, value: any) {
  try {
    await api(`/api/bank-txns/${t.id}`, { method: 'PATCH', body: { [field]: value } })
    ;(t as any)[field] = value
  } catch (e: any) {
    alert(e?.data?.statusMessage || 'Gagal update.')
    await loadAll()
  }
}

async function duplicateTxn(id: string) {
  try {
    await api(`/api/bank-txns/${id}/duplicate`, { method: 'POST' })
    await loadAll()
  } catch (e: any) {
    alert(e?.data?.statusMessage || 'Gagal duplicate.')
  }
  closeColorMenu()
}

/** Posisi popup di-clamp biar gak kepotong tepi bawah/kanan viewport — dia position:fixed,
 * jadi kalau kepotong, scroll halaman gak nolongin nampilin sisanya. */
function clampMenuPos(evt: MouseEvent, menuWidth: number, menuHeight: number) {
  const x = Math.min(evt.clientX, window.innerWidth - menuWidth - 8)
  const y = Math.min(evt.clientY, window.innerHeight - menuHeight - 8)
  return { x: Math.max(8, x), y: Math.max(8, y) }
}

// -- right click color menu --
const colorMenu = reactive({ visible: false, x: 0, y: 0, targetId: '' as string })
const COLORS = ['#FFF3B0', '#B7F0AD', '#AEE3F5', '#F5B7B1', '#D7BDE2', '']
function openColorMenu(evt: MouseEvent, id: string) {
  evt.preventDefault()
  const pos = clampMenuPos(evt, 180, 130)
  colorMenu.visible = true
  colorMenu.x = pos.x
  colorMenu.y = pos.y
  colorMenu.targetId = id
}
function closeColorMenu() { colorMenu.visible = false }
async function pickColor(color: string) {
  if (!color) {
    await api(`/api/row-colors?entityKind=rbtxn&entityId=${colorMenu.targetId}`, { method: 'DELETE' })
  } else {
    await api('/api/row-colors', { method: 'PUT', body: { entityKind: 'rbtxn', entityId: colorMenu.targetId, color } })
  }
  await loadAll()
  closeColorMenu()
}

// -- klik buat pilih tag, bisa lebih dari satu (disimpen comma-separated) --
const tagMenu = reactive({ visible: false, x: 0, y: 0, targetId: '' as string })
function openTagMenu(evt: MouseEvent, id: string) {
  evt.preventDefault()
  evt.stopPropagation()
  closeColorMenu()
  const pos = clampMenuPos(evt, 170, Math.min(260, 40 + tags.value.length * 27))
  tagMenu.visible = true
  tagMenu.x = pos.x
  tagMenu.y = pos.y
  tagMenu.targetId = id
}
function closeTagMenu() { tagMenu.visible = false }
function closeMenus() { closeColorMenu(); closeTagMenu() }
const tagMenuSelected = computed(() => parseTagList(txns.value.find(x => x.id === tagMenu.targetId)?.tag))
async function toggleTag(tagName: string) {
  const t = txns.value.find(x => x.id === tagMenu.targetId)
  if (!t) return
  const list = parseTagList(t.tag)
  const i = list.indexOf(tagName)
  if (i >= 0) list.splice(i, 1)
  else list.push(tagName)
  await patchTxn(t, 'tag', list.join(','))
}

// -- import CSV mutasi bank --
// Parsing & dedup dikerjakan di server (server/api/bank-txns/import-csv.post.ts),
// halaman ini cuma mengirim isi file mentahnya.
const { exportTablesColored } = useXlsx()
const importing = ref(false)
const importStatus = ref<{ type: 'ok' | 'err'; msg: string } | null>(null)

async function onCsvUpload(evt: Event) {
  const input = evt.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  importing.value = true
  importStatus.value = null
  try {
    const csv = await file.text()
    const res = await api<{
      format: string; rekening: string; imported: number; duplikat: number
      terkunci: number; rekeningTidakTerdaftar: number; rekeningTidakTerdaftarNoRek: string[]
      tanggalTerbaru: string | null
    }>('/api/bank-txns/import-csv', { method: 'POST', body: { csv, filename: file.name } })

    await loadAll()

    // Lompat ke bulan data terbaru supaya hasil import langsung kelihatan.
    if (res.tanggalTerbaru) {
      const y = +res.tanggalTerbaru.slice(0, 4)
      const m = +res.tanggalTerbaru.slice(5, 7)
      filterDateFrom.value = firstOfMonth(y, m)
      filterDateTo.value = lastOfMonth(y, m)
    }

    let msg = `${res.format.toUpperCase()} · ${res.rekening}: ${res.imported} transaksi baru, ${res.duplikat} duplikat dilewati`
    if (res.terkunci) msg += `, ${res.terkunci} dilewati karena periode terkunci`
    if (res.rekeningTidakTerdaftar) {
      msg += `, ${res.rekeningTidakTerdaftar} baris rekeningnya belum terdaftar (No. Rek: ${res.rekeningTidakTerdaftarNoRek.join(', ')})`
    }
    importStatus.value = { type: res.imported ? 'ok' : 'err', msg: msg + '.' }
  } catch (e: any) {
    importStatus.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal import CSV.' }
  } finally {
    importing.value = false
  }
}

// Kolom Debet/Kredit/Saldo di tabel (index setelah kolom .no-export dibuang).
const COL_DEBET = 4
const COL_KREDIT = 5
const COL_SALDO = 6

const root = ref<HTMLElement | null>(null)
async function onExport() {
  exporting.value = true
  await nextTick()
  try {
    const tables = Array.from(root.value?.querySelectorAll<HTMLTableElement>('table[data-sheet]') || [])
    if (!tables.length) return
    await exportTablesColored(tables.map(t => ({
      table: t,
      sheetName: t.dataset.sheet || 'Sheet',
      numericCell: (rowIdx: number, colIdx: number) => {
        const txn = rowsInTable.value[rowIdx]
        if (!txn) return null
        if (colIdx === COL_DEBET) return txn.debet || null
        if (colIdx === COL_KREDIT) return txn.kredit || null
        if (colIdx === COL_SALDO) return txn.saldo
        return null
      }
    })), 'Rincian_Bank')
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <div ref="root" @click="closeMenus">
    <div class="topbar">
      <div>
        <h2>Rincian Bank</h2>
      </div>
    </div>

    <div class="panel no-export">
      <div class="upload-box">
        <span class="gm-label">Import mutasi bank:</span>
        <label class="btn" style="cursor:pointer;">
          {{ importing ? '⏳ Memproses…' : '📤 Upload' }}
          <input type="file" accept=".csv,text/csv" style="display:none;" :disabled="importing" @change="onCsvUpload" />
        </label>
        <button class="btn secondary" @click="onExport">📥 Export</button>
        <div v-if="lockYm" class="lock-banner no-export" style="margin:0 0 0 auto;">
          🔒 Periode terkunci sampai <strong>{{ lockLabel }}</strong>.
        </div>
      </div>
      <StatusBox :status="importStatus" />
    </div>

    <div class="toolbar">
      <span class="gm-label">Tampilkan:</span>
      <input type="date" v-model="filterDateFrom" />
      <span class="gm-label">s/d</span>
      <input type="date" v-model="filterDateTo" />
      <span class="gm-label" style="margin-left:10px;">Tag:</span>
      <MultiSelectFilter v-model="filterTags" :options="tagOptions" placeholder="Semua Tag" />
      <span class="gm-label" style="margin-left:10px;">Bank:</span>
      <select v-model="filterBank">
        <option value="">Semua Bank</option>
        <option value="BCA">BCA</option><option value="BRI">BRI</option><option value="BNI">BNI</option>
        <option value="MANDIRI">Mandiri</option><option value="OTHER">Lainnya</option>
      </select>
      <span class="gm-label" style="margin-left:10px;">Rekening:</span>
      <div class="account-combobox" @click.stop>
        <input
          type="text"
          placeholder="— pilih / ketik cari rekening —"
          style="width:230px;"
          :value="accountQuery"
          @input="onAccountInput(($event.target as HTMLInputElement).value)"
          @focus="accountDropdownOpen = true"
          @keydown.enter.prevent="onAccountEnter"
          @keydown.esc="closeAccountDropdown"
          @blur="closeAccountDropdown"
        />
        <ul v-if="accountDropdownOpen" class="account-combobox-list">
          <li v-if="!accountOptions.length" class="account-combobox-empty">Gak ada rekening yang cocok.</li>
          <li
            v-for="acc in accountOptions" :key="acc.id"
            :class="{ active: acc.id === filterAccount }"
            @mousedown.prevent="pickAccount(acc)"
          >{{ accountLabel(acc) }}</li>
        </ul>
      </div>
      <span class="gm-label" style="margin-left:10px;">Cari:</span>
      <input
        type="text"
        v-model="filterSearch"
        placeholder="Cari transaksi, cabang, no bank, catatan, nominal..."
        style="width:220px;"
      />
    </div>

    <div v-if="!accounts.length" class="empty-state">Belum ada rekening bank. Tambahkan dulu lewat menu "Master Data".</div>
    <div v-else-if="!visibleAccounts.length" class="empty-state">Gak ada rekening yang cocok sama filter Bank ini.</div>
    <div v-else-if="!selectedAccount" class="empty-state">Pilih rekening dulu di filter "Rekening" di atas buat lihat datanya.</div>

    <div v-else class="panel">
      <div class="panel-head">
        <h3><span class="pill">{{ selectedAccount.bankType }}</span> {{ selectedAccount.namaRek }} <span style="color:var(--muted);font-weight:400;">({{ selectedAccount.noRek }})</span></h3>
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="status-box no-export" style="margin:0;padding:6px 10px;display:flex;gap:14px;background:var(--accent-light);color:var(--accent);">
            <span>Total Debet: <b>{{ fmtRp(totalSummary.debet) }}</b></span>
            <span>Total Kredit: <b>{{ fmtRp(totalSummary.kredit) }}</b></span>
          </span>
          <span v-if="selectedSummary" class="status-box status-ok no-export" style="margin:0;padding:6px 10px;display:flex;gap:14px;">
            <span>Debet: <b>{{ fmtRp(selectedSummary.debet) }}</b></span>
            <span>Kredit: <b>{{ fmtRp(selectedSummary.kredit) }}</b></span>
          </span>
          <button v-if="selectedIds.size" class="btn danger no-export" @click="deleteSelected">🗑 Hapus {{ selectedIds.size }} Terpilih</button>
          <button class="btn no-export" @click="openAddModal">+ Tambah Manual</button>
        </div>
      </div>

      <div class="table-wrap">
        <table :data-sheet="selectedAccount.namaRek">
          <thead :style="selectedAccountWarna ? { '--group-thead-bg': lightenColor(selectedAccountWarna) } : {}">
            <tr>
              <th class="no-export">
                <input
                  type="checkbox"
                  :checked="pagedTxns.length > 0 && pagedTxns.every(t => selectedIds.has(t.id))"
                  @change="multi.toggleAll(pagedTxns.map(t => t.id))"
                  title="Pilih semua di halaman ini"
                />
              </th>
              <th>Nomor</th><th>Tanggal</th><th>Transaksi</th><th>Cabang</th>
              <th class="num">Debet</th><th class="num">Kredit</th><th class="num">Saldo</th>
              <th>No Bank</th><th>Ket Transaksi</th><th>Tag</th><th>Catatan</th>
              <th class="no-export"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!allTxnsForSelected.length"><td colspan="13" class="empty-state">Belum ada transaksi di periode ini.</td></tr>
            <tr
              v-for="(t, i) in rowsInTable"
              :key="t.id"
              @contextmenu="openColorMenu($event, t.id)"
              title="Klik kanan buat warnain / duplicate baris"
            >
              <td class="no-export"><input type="checkbox" :checked="selectedIds.has(t.id)" @change="multi.toggle(t.id)" /></td>
              <td>{{ exporting ? i + 1 : (currentPage - 1) * PAGE_SIZE + i + 1 }}</td>
              <td>{{ formatDateShort(t.tanggal) }}</td>
              <td style="min-width:220px;white-space:normal;word-break:break-word;">{{ t.transaksi }}</td>
              <td>
                <input type="text" :value="t.cabang" class="cell-edit" style="width:60px;" :disabled="isLocked(t.tanggal)" @change="patchTxn(t, 'cabang', ($event.target as HTMLInputElement).value)" />
              </td>
              <td class="num">{{ t.debet ? t.debet.toLocaleString('id-ID') : '' }}</td>
              <td class="num">{{ t.kredit ? t.kredit.toLocaleString('id-ID') : '' }}</td>
              <td class="num">{{ t.saldo.toLocaleString('id-ID') }}</td>
              <td :style="autoCellStyle(t)"><input type="text" :value="t.noBankManual" class="cell-edit" style="width:150px;" :disabled="isLocked(t.tanggal)" @change="patchTxn(t, 'noBankManual', ($event.target as HTMLInputElement).value)" /></td>
              <td style="min-width:160px;" :style="manualCellStyle(t)">
                <textarea
                  :ref="(el) => autoGrow(el)" class="wrap-textarea" rows="1"
                  :value="t.ketTransaksiManual" :disabled="isLocked(t.tanggal)" @input="autoGrow($event.target)"
                  @change="patchTxn(t, 'ketTransaksiManual', ($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </td>
              <td style="white-space:normal;">
                <span
                  class="tag-cell" style="width:90px;white-space:normal;word-break:break-word;"
                  :style="isLocked(t.tanggal) ? 'opacity:.5;pointer-events:none;' : ''"
                  :title="isLocked(t.tanggal) ? 'Periode terkunci' : 'Klik buat pilih tag (bisa lebih dari satu)'"
                  @click="openTagMenu($event, t.id)"
                >
                  {{ t.tag ? t.tag.split(',').join(', ') : '-' }}
                </span>
              </td>
              <td><input type="text" :value="t.noteManual" class="cell-edit" style="width:140px;" :disabled="isLocked(t.tanggal)" @change="patchTxn(t, 'noteManual', ($event.target as HTMLInputElement).value)" /></td>
              <td class="no-export"><span class="row-del" :style="isLocked(t.tanggal) ? 'opacity:.3;pointer-events:none;' : ''" @click="deleteTxn(t.id)">✕</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="allTxnsForSelected.length" class="pagination no-export">
        <button class="btn secondary" :disabled="currentPage === 1" @click="goToPage(currentPage - 1)">‹ Sebelumnya</button>
        <span class="gm-label">Halaman {{ currentPage }} dari {{ totalPages }} ({{ allTxnsForSelected.length }} transaksi)</span>
        <button class="btn secondary" :disabled="currentPage === totalPages" @click="goToPage(currentPage + 1)">Selanjutnya ›</button>
      </div>
    </div>

    <div
      v-if="colorMenu.visible"
      class="panel"
      style="position:fixed;z-index:50;padding:8px;width:180px;box-shadow:0 8px 24px rgba(0,0,0,.18);"
      :style="{ top: colorMenu.y + 'px', left: colorMenu.x + 'px' }"
      @click.stop
    >
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <span
          v-for="c in COLORS.filter(Boolean)"
          :key="c"
          style="width:22px;height:22px;border-radius:5px;cursor:pointer;border:1px solid var(--border);"
          :style="{ background: c }"
          @click="pickColor(c)"
        />
        <span
          style="width:22px;height:22px;border-radius:5px;cursor:pointer;border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:11px;"
          title="Hapus warna"
          @click="pickColor('')"
        >✕</span>
      </div>
      <button class="btn secondary" style="width:100%;font-size:12px;" @click="duplicateTxn(colorMenu.targetId)">🔁 Duplicate baris</button>
    </div>

    <div
      v-if="tagMenu.visible"
      class="panel tag-picker-menu"
      style="position:fixed;z-index:50;padding:8px;width:170px;max-height:260px;overflow-y:auto;box-shadow:0 8px 24px rgba(0,0,0,.18);"
      :style="{ top: tagMenu.y + 'px', left: tagMenu.x + 'px' }"
      @click.stop
      @mouseleave="closeTagMenu"
    >
      <div v-if="!tags.length" class="hint">Belum ada tag. Tambahin dulu di Master Data.</div>
      <label v-for="tg in tags" :key="tg.id" style="display:flex;align-items:center;gap:6px;padding:4px 2px;font-size:12.5px;cursor:pointer;">
        <input type="checkbox" :checked="tagMenuSelected.includes(tg.nama)" @change="toggleTag(tg.nama)" />
        {{ tg.nama }}
      </label>
    </div>

    <div v-if="showAddModal" class="modal-backdrop" @click.self="closeAddModal" @keydown.esc="closeAddModal">
      <div class="panel modal-box">
        <h3 style="margin:0 0 12px;">+ Tambah Transaksi Manual</h3>
        <div class="toolbar" style="margin-bottom:14px;">
          <input type="date" v-model="addModalForm.tanggal" />
          <input type="text" v-model="addModalForm.transaksi" placeholder="Transaksi..." style="width:100%;" />
          <input type="text" v-model="addModalForm.cabang" placeholder="Cabang" />
          <input type="number" v-model="addModalForm.debet" placeholder="Debet" />
          <input type="number" v-model="addModalForm.kredit" placeholder="Kredit" />
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button class="btn secondary" @click="closeAddModal">Batal</button>
          <button class="btn" @click="submitAddModal">+ Tambah</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.account-combobox {
  position: relative;
  display: inline-block;
}
.account-combobox-list {
  position: absolute;
  z-index: 30;
  top: calc(100% + 2px);
  left: 0;
  min-width: 100%;
  max-height: 240px;
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
}
.account-combobox-list li {
  padding: 6px 8px;
  font-size: 12.5px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
}
.account-combobox-list li:hover,
.account-combobox-list li.active {
  background: var(--accent-light);
}
.account-combobox-empty {
  color: var(--muted);
  cursor: default !important;
}
.account-combobox-empty:hover {
  background: transparent !important;
}

.table-wrap {
  max-height: 520px;
  overflow-y: auto;
}

.panel.no-export {
  padding: 6px 10px;
  margin-bottom: 8px;
}
.panel.no-export .upload-box {
  padding: 4px 8px;
  gap: 6px;
  margin-bottom: 4px;
}
.panel.no-export .btn {
  padding: 4px 9px;
  font-size: 11px;
}
.panel.no-export .gm-label {
  font-size: 11px;
}
.panel.no-export .lock-banner {
  padding: 4px 8px;
  font-size: 11px;
}

/* Header tabel ikut tone warna Grup rekening yang lagi dipilih (custom property di
   <thead>, sticky per-<th> tetap normal). Tabel di sini gak pakai class .dense. */
.table-wrap table thead th {
  background: var(--group-thead-bg, var(--accent-light));
}
</style>
