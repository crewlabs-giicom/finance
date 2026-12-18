// Helper format yang dipakai di semua modul.
// Diport apa adanya dari aplikasi HTML lama supaya angka & tanggal tampil persis sama.

export function fmtRp(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return '-'
  const sign = n < 0 ? '-' : ''
  return sign + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID')
}

/** Angka tanpa prefix "Rp", buat kolom tabel yang sudah jelas satuannya.
 *  `maxDecimals` default 2 (nominal Rupiah dkk); kurs mata uang asing butuh
 *  presisi lebih (mis. 3 digit) jadi boleh di-override lewat parameter ini. */
export function fmtNum(n: number | null | undefined, zeroAsBlank = false, maxDecimals = 2): string {
  if (n === null || n === undefined || isNaN(n)) return ''
  if (zeroAsBlank && n === 0) return ''
  // Nilai bulat (mayoritas nominal di app ini) tampil tanpa desimal kayak dulu;
  // nilai yang beneran punya pecahan (mis. Saldo Awal) gak lagi kepotong jadi bulat.
  const hasDecimal = Math.abs(n - Math.round(n)) > 1e-9
  return n.toLocaleString('id-ID', hasDecimal ? { minimumFractionDigits: 2, maximumFractionDigits: maxDecimals } : { maximumFractionDigits: 0 })
}

/** Terima input user gaya Indonesia ("1.234.567,89") maupun angka polos. */
export function parseNum(str: unknown): number {
  const cleaned = String(str).replace(/[^0-9,.\-]/g, '').replace(/\./g, '').replace(',', '.')
  const n = parseFloat(cleaned)
  return isNaN(n) ? 0 : n
}

/** Format tanggal baku di seluruh sistem: DD-MM-YYYY. */
export function fmtTgl(iso: string | null | undefined): string {
  if (!iso) return 'belum ditentukan'
  const parts = iso.split('-')
  if (parts.length !== 3) return 'belum ditentukan'
  const [y, m, d] = parts
  return `${d}-${m}-${y}`
}

export function formatIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** ISO 'YYYY-MM-DD' -> 'DD-MM-YYYY' untuk tampilan sel tabel — format tanggal baku di seluruh sistem. */
export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return ''
  const parts = iso.split('-')
  if (parts.length !== 3) return ''
  const [y, m, d] = parts
  return `${d}-${m}-${y}`
}

/** Kebalikan formatDateShort — menerima 'DD-MM-YYYY', 'D/M/YY', dst (format lama tetap kebaca). null kalau tidak valid. */
export function parseDateShort(str: string): string | null {
  const m = str.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/)
  if (!m) return null
  let [, d, mo, y] = m as unknown as [string, string, string, string]
  if (y.length === 2) y = (parseInt(y, 10) < 70 ? '20' : '19') + y
  d = d.padStart(2, '0')
  mo = mo.padStart(2, '0')
  if (+d < 1 || +d > 31 || +mo < 1 || +mo > 12) return null
  return `${y}-${mo}-${d}`
}

/** Satu transaksi Rincian Bank boleh punya beberapa tag, disimpen comma-separated. */
export function parseTagList(raw: string | null | undefined): string[] {
  return (raw || '').split(',').map(s => s.trim()).filter(Boolean)
}

// Rumus "Bisa Dipakai" (Rekap Saldo): IF(saldo>12000000, MROUND(saldo,1000000)-12000000, 0)
// Cermin dari server/utils/bisaDipakai.ts — dipakai buat update tampilan lokal secara instan
// sebelum data dari server diambil ulang.
export function hitungBisaDipakai(saldo: number): number {
  if (!(saldo > 12_000_000)) return 0
  return Math.round(saldo / 1_000_000) * 1_000_000 - 12_000_000
}

/** Textarea sel tabel yang tumbuh otomatis sesuai isinya, biar teks panjang kelihatan tanpa terpotong. */
export function autoGrow(el: HTMLTextAreaElement | EventTarget | null) {
  const ta = el as HTMLTextAreaElement | null
  if (!ta) return
  // Defer ke frame berikutnya — di tabel table-layout:fixed dengan banyak textarea
  // yang mount bareng, scrollHeight kadang keukur sebelum lebar kolom final
  // kesettle di browser, jadi nge-lock tinggi yang kekecilan buat teks yang
  // butuh 2+ baris (baris lanjutannya ke-overflow:hidden, keliatan kepotong).
  requestAnimationFrame(() => {
    ta.style.height = 'auto'
    ta.style.height = ta.scrollHeight + 'px'
  })
}

export function sumBy<T>(arr: T[], key: keyof T): number {
  return arr.reduce((a, x) => a + (Number(x[key]) || 0), 0)
}

function hexToRgb(hex: string) {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  const n = parseInt(full, 16) || 0
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
/** Tint terang dari warna Grup — dipakai buat background baris/header yang tadinya putih polos ikut tone Grup-nya. */
export function lightenColor(hex: string | null | undefined, amount = 0.85) {
  if (!hex) return ''
  const { r, g, b } = hexToRgb(hex)
  const mix = (c: number) => Math.round(c + (255 - c) * amount)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}
/** Tint gelap dari warna Grup — dipakai buat background baris TOTAL, biar lebih menonjol dari baris data. */
export function darkenColor(hex: string | null | undefined, amount = 0.35) {
  if (!hex) return ''
  const { r, g, b } = hexToRgb(hex)
  const mix = (c: number) => Math.round(c * (1 - amount))
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

export const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]

/** Singkatan 3 huruf, dipakai di filter yang butuh dropdown bulan lebih ringkas (mis. Cek UMP). */
export const MONTH_NAMES_SHORT = MONTH_NAMES.map(m => m.slice(0, 3))

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

/** 'YYYY-MM' dari ISO date, dipakai buat filter periode & cek kunci periode. */
export function ymOf(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 7) : ''
}

/** Periode default buat filter tanggal/bulan di awal buka halaman.
 *
 *  Kalau ada periode yang udah dikunci (`lockYm`, format 'YYYY-MM'), default-nya
 *  langsung ke bulan SETELAH kunci itu — periode yang dikunci udah final/gak bisa
 *  diapa-apain lagi, jadi gak ada gunanya jadi default tampilan.
 *
 *  Kalau belum ada kunci, 10 hari pertama tiap bulan masih dianggap "bulan
 *  kemarin" — ngasih waktu buat nutup data bulan lalu dulu sebelum filter
 *  default-nya otomatis geser ke bulan baru. */
export function defaultPeriod(d: Date = new Date(), lockYm?: string | null): { year: number; month: number } {
  if (lockYm) {
    const [ly, lm] = lockYm.split('-').map(Number)
    let month = lm! + 1
    let year = ly!
    if (month > 12) { month = 1; year += 1 }
    return { year, month }
  }
  let year = d.getFullYear()
  let month = d.getMonth() + 1
  if (d.getDate() <= 10) {
    month -= 1
    if (month < 1) { month = 12; year -= 1 }
  }
  return { year, month }
}
