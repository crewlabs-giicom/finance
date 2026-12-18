<script setup lang="ts">
import { fmtNum, parseNum } from '~/utils/format'
import { findHeaderRow } from '~/utils/sheetImport'

const api = useApi()
const { load: loadGroups } = useGroups()
const { load: loadPics } = usePics()
const { lockYm, label: lockLabel, refresh: refreshLock, setLock } = usePeriodLock()
const { readFileRows, downloadTemplate } = useXlsx()

type Group = { id: string; nama: string; warna: string | null; urutan: number; picId: string | null }
type Account = {
  id: string; groupId: string | null; picId: string | null; bankType: string; namaRek: string; noRek: string; saldoAwal: number | null
  noBankFormatDebet: string | null; noBankFormatKredit: string | null
}
type Npwp = { id: string; noNpwp: string; namaNpwp: string; nik: string | null; alamat: string | null }
type Coa = { id: string; noCoa: string; namaCoa: string }
type Tag = { id: string; nama: string }
type PmKategori = { id: string; nama: string }
type SimpleMaster = { id: string; kind: 'tipe' | 'kategori' | 'div'; value: string }
type Pic = { id: string; nama: string; urutan: number }
type UserRow = { id: string; name: string; email: string; role: string; picId: string | null }
type Store = { id: string; groupId: string | null; nama: string; platform: string | null; saldoAwal: number }
type McAccount = {
  id: string; groupId: string | null; namaRek: string; noRek: string | null; currency: string; kursAwal: number | null; saldoAwal: number | null
  noBankFormatDebet: string | null; noBankFormatKredit: string | null
}

const groups = ref<Group[]>([])
const accounts = ref<Account[]>([])
const mcAccounts = ref<McAccount[]>([])
const npwps = ref<Npwp[]>([])
const coas = ref<Coa[]>([])
const tags = ref<Tag[]>([])
const pmKategoris = ref<PmKategori[]>([])
const asetMaster = ref<SimpleMaster[]>([])
const picList = ref<Pic[]>([])
const userList = ref<UserRow[]>([])
const stores = ref<Store[]>([])

const status = ref<{ type: 'ok' | 'err'; msg: string } | null>(null)

const newGroupNama = ref('')
const newAcc = reactive({ groupId: '', picId: '', bankType: 'BCA', namaRek: '', noRek: '', saldoAwal: '' })
const newMcAccount = reactive({ groupId: '', namaRek: '', noRek: '', currency: 'USD', kursAwal: '', saldoAwal: '' })
const newNpwp = reactive({ noNpwp: '', namaNpwp: '', nik: '', alamat: '' })
const newCoa = reactive({ noCoa: '', namaCoa: '' })
const newTag = ref('')
const newPmKategori = ref('')
const newAsetMaster = reactive({ tipe: '', kategori: '', div: '' })
const newPicNama = ref('')
const newStore = reactive({ groupId: '', nama: '', platform: '', saldoAwal: '' })
const lockInput = ref('')
const npwpFilter = ref('')

async function loadAll() {
  ;[groups.value, accounts.value, npwps.value, coas.value, tags.value, pmKategoris.value, asetMaster.value, picList.value, userList.value, stores.value, mcAccounts.value] = await Promise.all([
    api<Group[]>('/api/master/groups'),
    api<Account[]>('/api/master/accounts'),
    api<Npwp[]>('/api/master/npwp'),
    api<Coa[]>('/api/master/coa'),
    api<Tag[]>('/api/master/tags'),
    api<PmKategori[]>('/api/master/pm-kategori'),
    api<SimpleMaster[]>('/api/master/aset-simple'),
    api<Pic[]>('/api/master/pics'),
    api<UserRow[]>('/api/master/users'),
    api<Store[]>('/api/mp/stores'),
    api<McAccount[]>('/api/mc/accounts')
  ])
  await Promise.all([loadGroups(true), loadPics(true)])
}
await Promise.all([loadAll(), refreshLock()])
lockInput.value = lockYm.value || ''

/** Semua form di halaman ini polanya sama: kirim, muat ulang, tampilkan pesan. */
async function run(fn: () => Promise<unknown>, okMsg: string) {
  try {
    await fn()
    await loadAll()
    status.value = { type: 'ok', msg: okMsg }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal menyimpan.' }
  }
}

const addGroup = () => {
  if (!newGroupNama.value.trim()) return
  return run(async () => {
    await api('/api/master/groups', { method: 'POST', body: { nama: newGroupNama.value.trim() } })
    newGroupNama.value = ''
  }, 'Grup ditambahkan.')
}
const deleteGroup = (id: string) => {
  if (!confirm('Hapus grup ini? Data yang masih ikut grup ini tidak ikut terhapus, hanya jadi Tanpa Grup.')) return
  return run(() => api(`/api/master/groups/${id}`, { method: 'DELETE' }), 'Grup dihapus.')
}
const renameGroup = (g: Group, nama: string) => {
  nama = nama.trim()
  if (!nama || nama === g.nama) return
  return run(() => api(`/api/master/groups/${g.id}`, { method: 'PATCH', body: { nama } }), 'Grup diperbarui.')
}
const moveGroup = (index: number, dir: -1 | 1) => {
  const target = index + dir
  if (target < 0 || target >= groups.value.length) return
  const a = groups.value[index]!
  const b = groups.value[target]!
  return run(() => Promise.all([
    api(`/api/master/groups/${a.id}`, { method: 'PATCH', body: { urutan: b.urutan } }),
    api(`/api/master/groups/${b.id}`, { method: 'PATCH', body: { urutan: a.urutan } })
  ]), 'Urutan grup diperbarui.')
}
const setGroupPic = (g: Group, picId: string) =>
  run(() => api(`/api/master/groups/${g.id}`, { method: 'PATCH', body: { picId: picId || null } }), 'PIC grup diperbarui.')

const addPic = () => {
  if (!newPicNama.value.trim()) return
  return run(async () => {
    await api('/api/master/pics', { method: 'POST', body: { nama: newPicNama.value.trim() } })
    newPicNama.value = ''
  }, 'PIC ditambahkan.')
}
const deletePic = (id: string) => {
  if (!confirm('Hapus PIC ini? Rekening yang masih ikut PIC ini tidak ikut terhapus, hanya jadi Tanpa PIC. User yang ke-link ke PIC ini juga dilepas.')) return
  return run(() => api(`/api/master/pics/${id}`, { method: 'DELETE' }), 'PIC dihapus.')
}
const renamePic = (p: Pic, nama: string) => {
  nama = nama.trim()
  if (!nama || nama === p.nama) return
  return run(() => api(`/api/master/pics/${p.id}`, { method: 'PATCH', body: { nama } }), 'PIC diperbarui.')
}
const movePic = (index: number, dir: -1 | 1) => {
  const target = index + dir
  if (target < 0 || target >= picList.value.length) return
  const a = picList.value[index]!
  const b = picList.value[target]!
  return run(() => Promise.all([
    api(`/api/master/pics/${a.id}`, { method: 'PATCH', body: { urutan: b.urutan } }),
    api(`/api/master/pics/${b.id}`, { method: 'PATCH', body: { urutan: a.urutan } })
  ]), 'Urutan PIC diperbarui.')
}
const setUserPic = (u: UserRow, picId: string) =>
  run(() => api(`/api/master/users/${u.id}`, { method: 'PATCH', body: { picId: picId || null } }), 'PIC user diperbarui.')

const addAccount = () => {
  if (!newAcc.namaRek.trim() || !newAcc.noRek.trim()) return
  return run(async () => {
    await api('/api/master/accounts', { method: 'POST', body: { ...newAcc, groupId: newAcc.groupId || null, picId: newAcc.picId || null } })
    newAcc.namaRek = ''
    newAcc.noRek = ''
    newAcc.saldoAwal = ''
  }, 'Rekening ditambahkan.')
}
const deleteAccount = (id: string) => {
  if (!confirm('Hapus rekening ini?')) return
  return run(() => api(`/api/master/accounts/${id}`, { method: 'DELETE' }), 'Rekening dihapus.')
}
const patchAccount = (a: Account, patch: Partial<Account>) =>
  run(() => api(`/api/master/accounts/${a.id}`, { method: 'PATCH', body: patch }), 'Rekening diperbarui.')

const addMcAccount = () => {
  if (!newMcAccount.namaRek.trim() || !newMcAccount.currency.trim()) return
  return run(async () => {
    await api('/api/mc/accounts', {
      method: 'POST',
      body: {
        ...newMcAccount,
        groupId: newMcAccount.groupId || null,
        currency: newMcAccount.currency.trim().toUpperCase(),
        kursAwal: newMcAccount.kursAwal === '' ? null : parseNum(newMcAccount.kursAwal),
        saldoAwal: newMcAccount.saldoAwal === '' ? null : parseNum(newMcAccount.saldoAwal)
      }
    })
    newMcAccount.namaRek = ''
    newMcAccount.noRek = ''
    newMcAccount.kursAwal = ''
    newMcAccount.saldoAwal = ''
  }, 'Rekening Multi Currency ditambahkan.')
}
const deleteMcAccount = (id: string) => {
  if (!confirm('Hapus rekening ini? Gagal kalau masih ada transaksi di menu Multi Currency yang nempel ke rekening ini.')) return
  return run(() => api(`/api/mc/accounts/${id}`, { method: 'DELETE' }), 'Rekening Multi Currency dihapus.')
}
const patchMcAccount = (a: McAccount, patch: Partial<McAccount>) =>
  run(() => api(`/api/mc/accounts/${a.id}`, { method: 'PATCH', body: patch }), 'Rekening Multi Currency diperbarui.')

const addNpwp = () => {
  if (!newNpwp.noNpwp.trim() || !newNpwp.namaNpwp.trim()) return
  return run(async () => {
    await api('/api/master/npwp', { method: 'POST', body: { ...newNpwp } })
    Object.assign(newNpwp, { noNpwp: '', namaNpwp: '', nik: '', alamat: '' })
  }, 'NPWP ditambahkan.')
}
const patchNpwp = (n: Npwp, patch: Partial<Npwp>) =>
  run(() => api(`/api/master/npwp/${n.id}`, { method: 'PATCH', body: patch }), 'NPWP diperbarui.')
const deleteNpwp = (id: string) => {
  if (!confirm('Hapus NPWP ini?')) return
  return run(() => api(`/api/master/npwp/${id}`, { method: 'DELETE' }), 'NPWP dihapus.')
}

const NPWP_HEADERS = {
  noNpwp: ['NO. NPWP', 'NO NPWP', 'NPWP'],
  namaNpwp: ['NAMA NPWP', 'NAMA'],
  nik: ['NIK'],
  alamat: ['ALAMAT']
}
function exportNpwp() {
  downloadTemplate(
    ['No. NPWP', 'Nama NPWP', 'NIK', 'Alamat'],
    filteredNpwps.value.map(n => [n.noNpwp, n.namaNpwp, n.nik || '', n.alamat || '']),
    'Master_NPWP'
  )
}

const uploadingNpwp = ref(false)
async function onNpwpUpload(evt: Event) {
  const input = evt.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  uploadingNpwp.value = true
  try {
    const sheet = await readFileRows(file, NPWP_HEADERS, 2)
    const header = findHeaderRow(sheet, NPWP_HEADERS, 2)
    if (!header) {
      status.value = { type: 'err', msg: 'Header kolom tidak ketemu. Minimal butuh kolom No. NPWP dan Nama.' }
      return
    }

    const seen = new Set(npwps.value.map(n => n.noNpwp.trim().toUpperCase()))
    const payload: Record<string, unknown>[] = []
    let dup = 0, invalid = 0

    for (let i = header.index + 1; i < sheet.length; i++) {
      const r = sheet[i] || []
      const at = (f: string) => header.map[f] === undefined ? '' : r[header.map[f]!]
      const noNpwp = String(at('noNpwp') || '').trim()
      const namaNpwp = String(at('namaNpwp') || '').trim()
      if (!noNpwp || !namaNpwp) { invalid++; continue }
      const key = noNpwp.toUpperCase()
      if (seen.has(key)) { dup++; continue }
      seen.add(key)
      payload.push({ noNpwp, namaNpwp, nik: String(at('nik') || '').trim(), alamat: String(at('alamat') || '').trim() })
    }

    const res = await api<{ inserted: number; skipped: number }>('/api/master/npwp/bulk', { method: 'POST', body: { rows: payload } })
    await loadAll()

    let msg = `${res.inserted} NPWP diimpor, ${dup} duplikat dilewati`
    if (invalid) msg += `, ${invalid} baris tanpa No. NPWP/Nama dilewati`
    status.value = { type: res.inserted ? 'ok' : 'err', msg: msg + '.' }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || e?.message || 'Gagal baca file Excel.' }
  } finally {
    uploadingNpwp.value = false
  }
}

const addCoa = () => {
  if (!newCoa.noCoa.trim() || !newCoa.namaCoa.trim()) return
  return run(async () => {
    await api('/api/master/coa', { method: 'POST', body: { ...newCoa } })
    Object.assign(newCoa, { noCoa: '', namaCoa: '' })
  }, 'COA ditambahkan.')
}
const deleteCoa = (id: string) => {
  if (!confirm('Hapus COA ini?')) return
  return run(() => api(`/api/master/coa/${id}`, { method: 'DELETE' }), 'COA dihapus.')
}

const addTag = () => {
  if (!newTag.value.trim()) return
  return run(async () => {
    await api('/api/master/tags', { method: 'POST', body: { nama: newTag.value.trim() } })
    newTag.value = ''
  }, 'Tag ditambahkan.')
}
const deleteTag = (id: string) => run(() => api(`/api/master/tags/${id}`, { method: 'DELETE' }), 'Tag dihapus.')
const renameTag = (t: Tag, nama: string) => {
  nama = nama.trim()
  if (!nama || nama === t.nama) return
  return run(() => api(`/api/master/tags/${t.id}`, { method: 'PATCH', body: { nama } }), 'Tag diperbarui.')
}

const addPmKategori = () => {
  if (!newPmKategori.value.trim()) return
  return run(async () => {
    await api('/api/master/pm-kategori', { method: 'POST', body: { nama: newPmKategori.value.trim() } })
    newPmKategori.value = ''
  }, 'Kategori ditambahkan.')
}
const deletePmKategori = (id: string) => run(() => api(`/api/master/pm-kategori/${id}`, { method: 'DELETE' }), 'Kategori dihapus.')

const addAsetMaster = (kind: 'tipe' | 'kategori' | 'div') => {
  const value = newAsetMaster[kind].trim()
  if (!value) return
  return run(async () => {
    await api('/api/master/aset-simple', { method: 'POST', body: { kind, value } })
    newAsetMaster[kind] = ''
  }, 'Master aset ditambahkan.')
}
const deleteAsetMaster = (id: string) =>
  run(() => api(`/api/master/aset-simple/${id}`, { method: 'DELETE' }), 'Master aset dihapus.')

const addStore = () => {
  if (!newStore.nama.trim()) return
  return run(async () => {
    await api('/api/mp/stores', {
      method: 'POST',
      body: {
        groupId: newStore.groupId || null,
        nama: newStore.nama.trim(),
        platform: newStore.platform.trim(),
        saldoAwal: parseNum(newStore.saldoAwal)
      }
    })
    Object.assign(newStore, { nama: '', platform: '', saldoAwal: '' })
  }, 'Toko ditambahkan.')
}
const patchStore = (st: Store, patch: Partial<Store>) =>
  run(() => api(`/api/mp/stores/${st.id}`, { method: 'PATCH', body: patch }), 'Toko diperbarui.')
const deleteStore = (st: Store) => {
  if (!confirm(`Hapus toko "${st.nama}"? Seluruh mutasi hariannya ikut kehapus.`)) return
  return run(() => api(`/api/mp/stores/${st.id}`, { method: 'DELETE' }), 'Toko dihapus.')
}

const asetOf = (kind: 'tipe' | 'kategori' | 'div') => computed(() => asetMaster.value.filter(m => m.kind === kind))
const tipeList = asetOf('tipe')
const kategoriList = asetOf('kategori')
const divList = asetOf('div')

async function applyLock() {
  try {
    await setLock(lockInput.value || null)
    status.value = {
      type: 'ok',
      msg: lockInput.value ? `Periode dikunci sampai ${lockLabel.value}.` : 'Kunci periode dibuka.'
    }
  } catch (e: any) {
    status.value = { type: 'err', msg: e?.data?.statusMessage || 'Gagal mengubah kunci periode.' }
  }
}

function groupLabel(id: string | null) {
  return groups.value.find(g => g.id === id)?.nama || 'Tanpa Grup'
}

const filteredNpwps = computed(() => {
  const q = npwpFilter.value.trim().toLowerCase()
  if (!q) return npwps.value
  return npwps.value.filter(n => [n.noNpwp, n.namaNpwp, n.nik, n.alamat].some(v => (v || '').toLowerCase().includes(q)))
})
</script>

<template>
  <div>
    <div class="topbar">
      <div>
        <h2>Master Data</h2>
        <p>Grup PT, rekening bank, NPWP, COA, Tag, dan master Aset — dipakai bersama di seluruh menu.</p>
      </div>
    </div>

    <StatusBox :status="status" />

    <div class="panel">
      <div class="panel-head"><h3>🧾 Master NPWP</h3></div>
      <div class="toolbar">
        <input v-model="newNpwp.noNpwp" placeholder="No. NPWP" style="width:170px;" />
        <input v-model="newNpwp.namaNpwp" placeholder="Nama NPWP" style="width:190px;" />
        <input v-model="newNpwp.nik" placeholder="NIK" style="width:160px;" />
        <input v-model="newNpwp.alamat" placeholder="Alamat" style="width:220px;" @keyup.enter="addNpwp" />
        <button class="btn" @click="addNpwp">+ Tambah NPWP</button>
        <button class="btn secondary" @click="exportNpwp">📥 Export</button>
        <label class="btn secondary" style="cursor:pointer;">
          {{ uploadingNpwp ? '⏳ Memproses…' : '📤 Upload' }}
          <input type="file" accept=".xlsx,.xls" style="display:none;" :disabled="uploadingNpwp" @change="onNpwpUpload" />
        </label>
        <input v-model="npwpFilter" placeholder="🔍 Cari NPWP..." style="width:220px;margin-left:auto;" />
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th></th><th>No. NPWP</th><th>Nama</th><th>NIK</th><th>Alamat</th></tr></thead>
          <tbody>
            <tr v-if="!filteredNpwps.length"><td colspan="5" class="empty-state">Belum ada NPWP.</td></tr>
            <tr v-for="n in filteredNpwps" :key="n.id">
              <td><span class="row-del" @click="deleteNpwp(n.id)">✕</span></td>
              <td><input class="cell-input" :value="n.noNpwp" @change="patchNpwp(n, { noNpwp: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" :value="n.namaNpwp" @change="patchNpwp(n, { namaNpwp: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" :value="n.nik" @change="patchNpwp(n, { nik: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" style="min-width:220px;" :value="n.alamat" @change="patchNpwp(n, { alamat: ($event.target as HTMLInputElement).value })" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">NIK &amp; Alamat dipakai di Daftar Norminatif. Upload Excel butuh kolom No. NPWP dan Nama (NIK &amp; Alamat opsional); No. NPWP yang udah ada dilewati otomatis.</p>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>🏦 Rekening Bank</h3></div>
      <div class="toolbar">
        <select v-model="newAcc.bankType">
          <option value="BCA">BCA</option><option value="BRI">BRI</option><option value="BNI">BNI</option>
          <option value="MANDIRI">Mandiri</option><option value="OTHER">Lainnya</option>
        </select>
        <select v-model="newAcc.groupId">
          <option value="">Tanpa Grup</option>
          <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.nama }}</option>
        </select>
        <select v-model="newAcc.picId">
          <option value="">Tanpa PIC</option>
          <option v-for="p in picList" :key="p.id" :value="p.id">{{ p.nama }}</option>
        </select>
        <input v-model="newAcc.namaRek" placeholder="Nama rekening" style="width:180px;" />
        <input v-model="newAcc.noRek" placeholder="No. rekening" style="width:160px;" @keyup.enter="!newAcc.bankType.includes('BNI') && addAccount()" />
        <input
          v-if="newAcc.bankType === 'BNI'"
          v-model="newAcc.saldoAwal" placeholder="Saldo awal" style="width:130px;text-align:right;"
          title="File mutasi BNI gak nyimpen saldo, jadi diisi manual di sini"
          @keyup.enter="addAccount"
        />
        <button class="btn" @click="addAccount">+ Tambah Rekening</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th></th><th>Bank</th><th>Grup</th><th>PIC</th><th>Nama Rekening</th><th>No. Rekening</th><th class="num">Saldo Awal</th><th>Format No Bank (Debet)</th><th>Format No Bank (Kredit)</th></tr>
          </thead>
          <tbody>
            <tr v-if="!accounts.length"><td colspan="9" class="empty-state">Belum ada rekening.</td></tr>
            <tr v-for="a in accounts" :key="a.id">
              <td><span class="row-del" @click="deleteAccount(a.id)">✕</span></td>
              <td>
                <select :value="a.bankType" style="width:100px;" @change="patchAccount(a, { bankType: ($event.target as HTMLSelectElement).value })">
                  <option value="BCA">BCA</option><option value="BRI">BRI</option><option value="BNI">BNI</option>
                  <option value="MANDIRI">Mandiri</option><option value="OTHER">Lainnya</option>
                </select>
              </td>
              <td>
                <select :value="a.groupId" style="width:110px;" @change="patchAccount(a, { groupId: ($event.target as HTMLSelectElement).value || null })">
                  <option value="">Tanpa Grup</option>
                  <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.nama }}</option>
                </select>
              </td>
              <td>
                <select :value="a.picId" style="width:110px;" @change="patchAccount(a, { picId: ($event.target as HTMLSelectElement).value || null })">
                  <option value="">Tanpa PIC</option>
                  <option v-for="p in picList" :key="p.id" :value="p.id">{{ p.nama }}</option>
                </select>
              </td>
              <td><input class="cell-input" style="min-width:150px;" :value="a.namaRek" @change="patchAccount(a, { namaRek: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" style="min-width:130px;" :value="a.noRek" @change="patchAccount(a, { noRek: ($event.target as HTMLInputElement).value })" /></td>
              <td class="num">
                <input
                  class="cell-input" style="text-align:right;width:140px;"
                  :value="a.saldoAwal === null ? '' : fmtNum(a.saldoAwal)" placeholder="belum ditentukan"
                  @change="patchAccount(a, { saldoAwal: ($event.target as HTMLInputElement).value.trim() === '' ? null : parseNum(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <input
                  class="cell-input" style="min-width:110px;" placeholder="mis. BKCA/"
                  :value="a.noBankFormatDebet ?? ''" title="Contoh: isi 'BKCA/' -> No Bank otomatis jadi 'BKCA/2026/08/' waktu Debet keisi."
                  @change="patchAccount(a, { noBankFormatDebet: ($event.target as HTMLInputElement).value })"
                />
              </td>
              <td>
                <input
                  class="cell-input" style="min-width:110px;" placeholder="mis. BKCA/"
                  :value="a.noBankFormatKredit ?? ''" title="Contoh: isi 'BKCA/' -> No Bank otomatis jadi 'BKCA/2026/08/' waktu Kredit keisi."
                  @change="patchAccount(a, { noBankFormatKredit: ($event.target as HTMLInputElement).value })"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">Saldo awal jadi baseline perhitungan saldo berjalan di Rincian Bank. Kosongkan agar diisi otomatis dari file CSV saat import (BCA/BRI) — khusus BNI file mutasinya gak nyimpen saldo sama sekali, jadi wajib diisi manual.</p>
      <p class="hint">
        Format No Bank: isi mis. "BKCA/" di kolom Debet/Kredit rekening ini, nanti kolom "No Bank" di Rincian Bank otomatis
        keisi "BKCA/2026/08/" (tahun/bulan dari tanggal transaksinya) begitu sisi Debet atau Kredit-nya keisi — cuma buat
        baris yang No Bank-nya masih kosong, gak nimpa yang udah diisi manual. Kosongkan buat matiin.
      </p>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>💱 Rekening Multi Currency</h3></div>
      <div class="toolbar">
        <select v-model="newMcAccount.groupId">
          <option value="">Tanpa Grup</option>
          <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.nama }}</option>
        </select>
        <input v-model="newMcAccount.namaRek" placeholder="Nama rekening" style="width:180px;" />
        <input v-model="newMcAccount.noRek" placeholder="No. rekening" style="width:160px;" />
        <input v-model="newMcAccount.currency" placeholder="Mata uang (mis. USD)" style="width:140px;text-transform:uppercase;" />
        <input v-model="newMcAccount.kursAwal" placeholder="Kurs Awal" style="width:110px;text-align:right;" />
        <input v-model="newMcAccount.saldoAwal" placeholder="Saldo Awal" style="width:110px;text-align:right;" @keyup.enter="addMcAccount" />
        <button class="btn" @click="addMcAccount">+ Tambah Rekening</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th></th><th>Grup</th><th>Nama Rekening</th><th>No. Rekening</th><th>Mata Uang</th><th class="num">Kurs Awal</th><th class="num">Saldo Awal</th>
              <th>Format No Bank (Debet)</th><th>Format No Bank (Kredit)</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!mcAccounts.length"><td colspan="9" class="empty-state">Belum ada rekening.</td></tr>
            <tr v-for="a in mcAccounts" :key="a.id">
              <td><span class="row-del" @click="deleteMcAccount(a.id)">✕</span></td>
              <td>
                <select :value="a.groupId" style="width:110px;" @change="patchMcAccount(a, { groupId: ($event.target as HTMLSelectElement).value || null })">
                  <option value="">Tanpa Grup</option>
                  <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.nama }}</option>
                </select>
              </td>
              <td><input class="cell-input" style="min-width:150px;" :value="a.namaRek" @change="patchMcAccount(a, { namaRek: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" style="min-width:130px;" :value="a.noRek" @change="patchMcAccount(a, { noRek: ($event.target as HTMLInputElement).value })" /></td>
              <td><input class="cell-input" style="width:100px;text-transform:uppercase;" :value="a.currency" @change="patchMcAccount(a, { currency: ($event.target as HTMLInputElement).value.trim().toUpperCase() })" /></td>
              <td class="num">
                <input
                  class="cell-input" style="text-align:right;width:110px;" placeholder="belum diisi"
                  :value="a.kursAwal === null ? '' : fmtNum(a.kursAwal, false, 3)"
                  title="Kurs selalu boleh dikoreksi -- kalau lot ini udah kepake alokasi, koreksinya ikut ke-apply ke alokasi yang udah ada."
                  @change="patchMcAccount(a, { kursAwal: ($event.target as HTMLInputElement).value.trim() === '' ? null : parseNum(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td class="num">
                <input
                  class="cell-input" style="text-align:right;width:110px;" placeholder="belum diisi"
                  :value="a.saldoAwal === null ? '' : fmtNum(a.saldoAwal)"
                  title="Otomatis jadi lot FIFO pertama di menu Multi Currency. Boleh dikoreksi kapan pun, asal gak diturunin di bawah total yang udah dialokasikan dari lot ini."
                  @change="patchMcAccount(a, { saldoAwal: ($event.target as HTMLInputElement).value.trim() === '' ? null : parseNum(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <input
                  class="cell-input" style="min-width:110px;" placeholder="mis. BKIM/"
                  :value="a.noBankFormatDebet ?? ''" title="Contoh: isi 'BKIM/' -> No Bank otomatis jadi 'BKIM/2026/08/' waktu Debet keisi."
                  @change="patchMcAccount(a, { noBankFormatDebet: ($event.target as HTMLInputElement).value })"
                />
              </td>
              <td>
                <input
                  class="cell-input" style="min-width:110px;" placeholder="mis. BKIM/"
                  :value="a.noBankFormatKredit ?? ''" title="Contoh: isi 'BKIM/' -> No Bank otomatis jadi 'BKIM/2026/08/' waktu Kredit keisi."
                  @change="patchMcAccount(a, { noBankFormatKredit: ($event.target as HTMLInputElement).value })"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">Kurs Awal &amp; Saldo Awal otomatis jadi lot kredit pertama (tanggal paling lama) di menu Multi Currency, biar saldo yang udah ada sebelum mulai upload mutasi tetap bisa dipakai buat alokasi kurs. Kurs Awal selalu boleh dikoreksi (ikut ke-apply ke alokasi yang udah kepake). Saldo Awal juga boleh dikoreksi kapan pun, asal gak diturunin sampai di bawah total yang udah dialokasikan dari lot itu -- kalau mau turun di bawah itu, batalkan dulu sebagian alokasinya di menu Multi Currency.</p>
      <p class="hint">
        Format No Bank: isi mis. "BKIM/" di kolom Debet/Kredit rekening ini, nanti kolom "No Bank" di Multi Currency otomatis
        keisi "BKIM/2026/08/" (tahun/bulan dari tanggal transaksinya) waktu upload Excel baru buat baris yang sisi Debet
        atau Kredit-nya keisi. Kosongkan buat matiin.
      </p>
      <p class="hint">Rekening mata uang asing buat menu Multi Currency — tracking kurs tiap uang masuk (lot) dan alokasi FIFO waktu uang keluar.</p>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>🔗 User &amp; PIC</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>PIC</th></tr></thead>
          <tbody>
            <tr v-if="!userList.length"><td colspan="4" class="empty-state">Belum ada user.</td></tr>
            <tr v-for="u in userList" :key="u.id">
              <td>{{ u.name }}</td>
              <td>{{ u.email }}</td>
              <td><span class="pill">{{ u.role }}</span></td>
              <td>
                <select :value="u.picId" style="width:140px;" @change="setUserPic(u, ($event.target as HTMLSelectElement).value)">
                  <option value="">Semua PIC</option>
                  <option v-for="p in picList" :key="p.id" :value="p.id">{{ p.nama }}</option>
                </select>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">Kalau user punya PIC, filter PIC di Rekap Saldo otomatis ke-preset ke PIC-nya waktu dia login (tetap bisa diganti ke "Semua PIC").</p>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="panel">
        <div class="panel-head"><h3>🔒 Kunci Periode</h3></div>
        <div class="toolbar">
          <span class="gm-label">Kunci sampai bulan:</span>
          <input v-model="lockInput" type="month" />
          <button class="btn" @click="applyLock">Terapkan</button>
          <button class="btn secondary" @click="lockInput = ''; applyLock()">Buka Kunci</button>
          <span class="pill">{{ lockLabel }}</span>
        </div>
        <p class="hint">
          Data yang tanggalnya di bulan terkunci ke bawah tidak bisa ditambah, diubah, atau dihapus di seluruh menu.
          Aturan ini ditegakkan di server, jadi berlaku untuk semua pengguna.
        </p>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>🏷️ Tag Transaksi</h3></div>
        <div class="toolbar">
          <input v-model="newTag" placeholder="Nama tag (misal: PPH 23)" @keyup.enter="addTag" />
          <button class="btn" @click="addTag">+ Tambah Tag</button>
        </div>
        <div v-if="!tags.length" class="empty-state">Belum ada tag.</div>
        <div v-else class="chip-row">
          <span v-for="t in tags" :key="t.id" class="chip">
            <input type="text" class="chip-edit" :value="t.nama" size="1" @change="renameTag(t, ($event.target as HTMLInputElement).value)" />
            <span class="chip-del" @click="deleteTag(t.id)">✕</span>
          </span>
        </div>
        <p class="hint">Klik nama tag buat edit. Tag "PPH 23", "PP 23", "PPH 4", "21 BP", "Final", "PM", "Ent", "PPH 23 GU", "PP 23 GU", "FINAL GU", dan "21 BP GU" dipakai logic otomatis sistem (List Pajak/Entertainment) — gak bisa diganti nama.</p>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="panel">
        <div class="panel-head"><h3>🏢 Grup</h3></div>
        <div class="toolbar">
          <input v-model="newGroupNama" placeholder="Nama grup (misal: GIM)" @keyup.enter="addGroup" />
          <button class="btn" @click="addGroup">+ Tambah Grup</button>
        </div>
        <div v-if="!groups.length" class="empty-state">Belum ada grup.</div>
        <div v-else class="chip-row">
          <span v-for="(g, i) in groups" :key="g.id" class="chip" :style="{ background: g.warna || undefined, color: '#1e2433' }">
            <span class="chip-move-col">
              <span class="chip-move" :class="{ disabled: i === 0 }" @click="moveGroup(i, -1)">▲</span>
              <span class="chip-move" :class="{ disabled: i === groups.length - 1 }" @click="moveGroup(i, 1)">▼</span>
            </span>
            <input type="text" class="chip-edit" :value="g.nama" size="1" @change="renameGroup(g, ($event.target as HTMLInputElement).value)" />
            <select class="chip-pic" :value="g.picId" :title="'PIC penanggung jawab grup ini'" @change="setGroupPic(g, ($event.target as HTMLSelectElement).value)">
              <option value="">Tanpa PIC</option>
              <option v-for="p in picList" :key="p.id" :value="p.id">{{ p.nama }}</option>
            </select>
            <span class="chip-del" @click="deleteGroup(g.id)">✕</span>
          </span>
        </div>
        <p class="hint">PIC di tiap grup dipakai buat preset "Filter Grup" otomatis ke grup dia sendiri waktu user itu login, di semua menu.</p>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>📚 Master COA</h3></div>
        <div class="toolbar">
          <input v-model="newCoa.noCoa" placeholder="No. COA" style="width:140px;" />
          <input v-model="newCoa.namaCoa" placeholder="Nama COA" style="width:220px;" @keyup.enter="addCoa" />
          <button class="btn" @click="addCoa">+ Tambah COA</button>
        </div>
        <div v-if="!coas.length" class="empty-state">Belum ada COA. Modul Aktiva-Pasiva butuh minimal satu COA.</div>
        <div v-else class="chip-row">
          <span v-for="c in coas" :key="c.id" class="chip">{{ c.noCoa }} — {{ c.namaCoa }}<span class="chip-del" @click="deleteCoa(c.id)">✕</span></span>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>🏷️ Kategori Credited (List PM)</h3></div>
      <div class="toolbar">
        <input v-model="newPmKategori" placeholder="Nama kategori (misal: Persediaan)" @keyup.enter="addPmKategori" />
        <button class="btn" @click="addPmKategori">+ Tambah Kategori</button>
      </div>
      <div v-if="!pmKategoris.length" class="empty-state">Belum ada kategori.</div>
      <div v-else class="chip-row">
        <span v-for="k in pmKategoris" :key="k.id" class="chip">{{ k.nama }}<span class="chip-del" @click="deletePmKategori(k.id)">✕</span></span>
      </div>
      <p class="hint">Dipakai sebagai pilihan dropdown kolom "Keterangan" di List PM, khusus kalau statusnya "Credited".</p>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="panel">
        <div class="panel-head"><h3>🙋 PIC</h3></div>
        <div class="toolbar">
          <input v-model="newPicNama" placeholder="Nama PIC (misal: AND)" @keyup.enter="addPic" />
          <button class="btn" @click="addPic">+ Tambah PIC</button>
        </div>
        <div v-if="!picList.length" class="empty-state">Belum ada PIC.</div>
        <div v-else class="chip-row">
          <span v-for="(p, i) in picList" :key="p.id" class="chip">
            <span class="chip-move-col">
              <span class="chip-move" :class="{ disabled: i === 0 }" @click="movePic(i, -1)">▲</span>
              <span class="chip-move" :class="{ disabled: i === picList.length - 1 }" @click="movePic(i, 1)">▼</span>
            </span>
            <input type="text" class="chip-edit" :value="p.nama" size="1" @change="renamePic(p, ($event.target as HTMLInputElement).value)" />
            <span class="chip-del" @click="deletePic(p.id)">✕</span>
          </span>
        </div>
        <p class="hint">Dipakai buat kolom &amp; filter PIC di Rekap Saldo. Link ke user login diatur di bawah.</p>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>🏪 Toko Marketplace</h3></div>
        <div class="toolbar">
          <select v-model="newStore.groupId">
            <option value="">Tanpa Grup</option>
            <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.nama }}</option>
          </select>
          <input v-model="newStore.platform" placeholder="Platform (Shopee, Tokopedia…)" style="width:180px;" />
          <input v-model="newStore.nama" placeholder="Nama toko" style="width:180px;" />
          <input v-model="newStore.saldoAwal" placeholder="Saldo awal" style="width:130px;text-align:right;" @keyup.enter="addStore" />
          <button class="btn" @click="addStore">+ Tambah Toko</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th></th><th>Grup</th><th>Platform</th><th>Nama Toko</th><th class="num">Saldo Awal</th></tr></thead>
            <tbody>
              <tr v-if="!stores.length"><td colspan="5" class="empty-state">Belum ada toko.</td></tr>
              <tr v-for="st in stores" :key="st.id">
                <td><span class="row-del" @click="deleteStore(st)">✕</span></td>
                <td>{{ groupLabel(st.groupId) }}</td>
                <td>{{ st.platform }}</td>
                <td><input class="cell-input" :value="st.nama" @change="patchStore(st, { nama: ($event.target as HTMLInputElement).value })" /></td>
                <td class="num">
                  <input
                    class="cell-input" style="text-align:right;"
                    :value="st.saldoAwal" @change="patchStore(st, { saldoAwal: parseNum(($event.target as HTMLInputElement).value) })"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="hint">Saldo awal dipakai sebagai baseline perhitungan saldo berjalan toko di Rincian MP.</p>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>🏢 Master Aset</h3></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:18px;">
        <div>
          <div class="gm-label" style="margin-bottom:6px;">Tipe</div>
          <div class="toolbar">
            <input v-model="newAsetMaster.tipe" placeholder="Tipe baru" style="width:130px;" @keyup.enter="addAsetMaster('tipe')" />
            <button class="btn secondary" @click="addAsetMaster('tipe')">+</button>
          </div>
          <div class="chip-row">
            <span v-for="m in tipeList" :key="m.id" class="chip">{{ m.value }}<span class="chip-del" @click="deleteAsetMaster(m.id)">✕</span></span>
          </div>
        </div>
        <div>
          <div class="gm-label" style="margin-bottom:6px;">Kategori</div>
          <div class="toolbar">
            <input v-model="newAsetMaster.kategori" placeholder="Kategori baru" style="width:130px;" @keyup.enter="addAsetMaster('kategori')" />
            <button class="btn secondary" @click="addAsetMaster('kategori')">+</button>
          </div>
          <div class="chip-row">
            <span v-for="m in kategoriList" :key="m.id" class="chip">{{ m.value }}<span class="chip-del" @click="deleteAsetMaster(m.id)">✕</span></span>
          </div>
        </div>
        <div>
          <div class="gm-label" style="margin-bottom:6px;">DIV</div>
          <div class="toolbar">
            <input v-model="newAsetMaster.div" placeholder="DIV baru" style="width:130px;" @keyup.enter="addAsetMaster('div')" />
            <button class="btn secondary" @click="addAsetMaster('div')">+</button>
          </div>
          <div class="chip-row">
            <span v-for="m in divList" :key="m.id" class="chip">{{ m.value }}<span class="chip-del" @click="deleteAsetMaster(m.id)">✕</span></span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.table-wrap {
  max-height: 420px;
  overflow-y: auto;
}
</style>
