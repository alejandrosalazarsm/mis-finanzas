const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const copCompact = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 })
const num = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })

/** $ 1.234.567 */
export function money(n: number): string {
  return cop.format(Math.round(n || 0)).replace(/ /g, ' ')
}

/** $ 1,2 M — para ejes de gráficos */
export function moneyShort(n: number): string {
  return '$ ' + copCompact.format(n || 0).replace(/ /g, ' ')
}

export function plainNumber(n: number): string {
  return num.format(Math.round(n || 0))
}

export function pct(n: number, digits = 0): string {
  if (!isFinite(n)) return '—'
  return `${(n * 100).toFixed(digits).replace('.', ',')}%`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** aaaa-mm-dd → dd/mm/aaaa */
export function isoToDmy(iso: string): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

/** dd/mm/aaaa (también d/m/aa) → aaaa-mm-dd, o null si no es una fecha válida */
export function dmyToIso(dmy: string): string | null {
  const m = dmy.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/)
  if (!m) return null
  const d = +m[1]
  const mo = +m[2]
  let y = +m[3]
  if (y < 100) y += 2000
  return validIso(y, mo, d)
}

export function validIso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1) return null
  const last = new Date(y, m, 0).getDate()
  if (d > last) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

export function todayIso(): string {
  const t = new Date()
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}

/** aaaa-mm del iso */
export const monthOf = (iso: string) => iso.slice(0, 7)

export const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** "2026-10" → "Octubre 2026" */
export function monthLabel(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number)
  const name = MONTHS[m - 1] ?? ''
  const cap = name.charAt(0).toUpperCase() + name.slice(1)
  return short ? `${cap.slice(0, 3)} ${String(y).slice(2)}` : `${cap} ${y}`
}

export function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const t = new Date(y, m - 1 + delta, 1)
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** Lista de meses aaaa-mm entre a y b inclusive */
export function monthRange(a: string, b: string): string[] {
  const out: string[] = []
  let cur = a
  while (cur <= b && out.length < 600) {
    out.push(cur)
    cur = addMonths(cur, 1)
  }
  return out
}

/**
 * Convierte texto de dinero a número. Soporta formatos colombianos y de bancos:
 * "1.234.567", "$ 1.234.567,50", "-45000.00", "1,234.00", "(12.000)".
 */
export function parseAmount(input: unknown): number | null {
  if (typeof input === 'number') return isFinite(input) ? input : null
  if (input == null) return null
  let s = String(input).trim()
  if (!s) return null
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  s = s.replace(/[^\d.,-]/g, '')
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1) }
  s = s.replace(/-/g, '')
  if (!s) return null
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ','
    const thou = dec === '.' ? ',' : '.'
    s = s.split(thou).join('').replace(dec, '.')
  } else if (lastComma >= 0) {
    const parts = s.split(',')
    if (parts.length === 2 && parts[1].length !== 3) s = parts.join('.')
    else s = parts.join('')
  } else if (lastDot >= 0) {
    const parts = s.split('.')
    if (parts.length === 2 && parts[1].length !== 3) { /* decimal */ } else s = parts.join('')
  }
  const n = Number(s)
  if (!isFinite(n)) return null
  return neg ? -n : n
}

export const uid = () => crypto.randomUUID()
