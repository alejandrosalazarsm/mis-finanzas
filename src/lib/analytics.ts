import { monthOf } from './format'
import type { Account, Category, CategoryGroup, Transaction } from './types'

let savingCats = new Set<string>()
/** Categorías de "Ahorro e inversión": salen de la cuenta pero NO son gasto de consumo. */
export function setSavingCategories(ids: Iterable<string>) { savingCats = new Set(ids) }
export function isSavingTx(t: Pick<Transaction, 'type' | 'category_id'>): boolean {
  return t.type === 'gasto' && !!t.category_id && savingCats.has(t.category_id)
}
/** Gasto de consumo: excluye pagos de tarjeta y ahorro/inversión */
export function isExpense(t: Pick<Transaction, 'type' | 'category_id'>): boolean {
  return t.type === 'gasto' && !isSavingTx(t)
}

let expenseCats = new Set<string>()
/** Ids de las categorías de gasto. Un INGRESO con categoría de gasto es un reembolso (ej. amigos devuelven su parte). */
export function setExpenseCategories(ids: Iterable<string>) { expenseCats = new Set(ids) }
/** Reembolso: dinero que entra pero que devuelve un gasto. Resta del gasto de esa categoría y NO es ingreso. */
export function isRefund(t: Pick<Transaction, 'type' | 'category_id'>): boolean {
  return t.type === 'ingreso' && !!t.category_id && expenseCats.has(t.category_id)
}
/** Ingreso real (excluye reembolsos) */
export function isIncome(t: Pick<Transaction, 'type' | 'category_id'>): boolean {
  return t.type === 'ingreso' && !isRefund(t)
}
/** Aporte al gasto neto: + gasto de consumo, − reembolso, 0 lo demás */
export function expenseDelta(t: Pick<Transaction, 'type' | 'category_id' | 'amount'>): number {
  return isExpense(t) ? t.amount : isRefund(t) ? -t.amount : 0
}

export interface TxFilter {
  fromMonth?: string | null
  toMonth?: string | null
  /** vacío = todas */
  accountIds?: string[]
  categoryIds?: string[]
  groupIds?: string[]
  search?: string
}

export function filterTx(txs: Transaction[], f: TxFilter, cats?: Map<string, Category>): Transaction[] {
  const q = f.search?.trim().toLowerCase()
  return txs.filter((t) => {
    const m = monthOf(t.date)
    if (f.fromMonth && m < f.fromMonth) return false
    if (f.toMonth && m > f.toMonth) return false
    if (f.accountIds?.length && !f.accountIds.includes(t.account_id) && !(t.from_account_id && f.accountIds.includes(t.from_account_id))) return false
    if (f.categoryIds?.length && !(t.category_id && f.categoryIds.includes(t.category_id))) return false
    if (f.groupIds?.length) {
      const g = t.category_id ? cats?.get(t.category_id)?.group_id : undefined
      if (!g || !f.groupIds.includes(g)) return false
    }
    if (q && !t.concept.toLowerCase().includes(q) && !t.notes.toLowerCase().includes(q)) return false
    return true
  })
}

/** Saldo de cada cuenta. Débito: dinero disponible. Crédito: deuda. */
export function balances(accounts: Account[], txs: Transaction[], upToIso?: string): Map<string, number> {
  const out = new Map<string, number>()
  const kind = new Map(accounts.map((a) => [a.id, a.kind]))
  for (const a of accounts) out.set(a.id, a.initial_balance || 0)
  for (const t of txs) {
    if (upToIso && t.date > upToIso) continue
    const k = kind.get(t.account_id)
    const add = (id: string, v: number) => out.set(id, (out.get(id) ?? 0) + v)
    if (t.type === 'pago_tarjeta') {
      if (k === 'credito') add(t.account_id, -t.amount)
      else add(t.account_id, t.amount) // caso raro: "pago" hacia una cuenta débito
      if (t.from_account_id) {
        const fk = kind.get(t.from_account_id)
        add(t.from_account_id, fk === 'credito' ? t.amount : -t.amount)
      }
    } else {
      const sign = t.type === 'ingreso' ? 1 : -1
      add(t.account_id, k === 'credito' ? -sign * t.amount : sign * t.amount)
    }
  }
  return out
}

/**
 * Cuánto cambia el saldo de una cuenta débito con un movimiento: + entra dinero, − sale.
 * (Para una cuenta crédito, el mismo cálculo con signo invertido es el cambio de la deuda.)
 */
export function debitEffect(t: Transaction, accountId: string): number {
  let v = 0
  if (t.type === 'pago_tarjeta') {
    if (t.account_id === accountId) v += t.amount
    if (t.from_account_id === accountId) v -= t.amount
  } else if (t.account_id === accountId) v = t.type === 'ingreso' ? t.amount : -t.amount
  return v
}

export interface MonthTotals { month: string; ingresos: number; gastos: number; ahorroInv: number; neto: number; tasaAhorro: number }

/**
 * Totales por mes. Los pagos de tarjeta NO cuentan como gasto (evita doble conteo) y lo que va a
 * ahorro/inversión se reporta aparte (ahorroInv). neto = ingresos − gastos de consumo.
 */
export function monthlyTotals(txs: Transaction[], months: string[]): MonthTotals[] {
  const map = new Map(months.map((m) => [m, { month: m, ingresos: 0, gastos: 0, ahorroInv: 0, neto: 0, tasaAhorro: 0 }]))
  for (const t of txs) {
    const r = map.get(monthOf(t.date))
    if (!r) continue
    if (isIncome(t)) r.ingresos += t.amount
    else if (isSavingTx(t)) r.ahorroInv += t.amount
    else r.gastos += expenseDelta(t)
  }
  for (const r of map.values()) {
    r.neto = r.ingresos - r.gastos
    r.tasaAhorro = r.ingresos > 0 ? r.neto / r.ingresos : 0
  }
  return [...map.values()]
}

export function sumBy(txs: Transaction[], type: 'ingreso' | 'gasto'): number {
  let s = 0
  for (const t of txs) s += type === 'gasto' ? expenseDelta(t) : isIncome(t) ? t.amount : 0
  return s
}

export interface Slice { id: string; name: string; value: number; color: string; count: number }

export function byCategory(txs: Transaction[], cats: Map<string, Category>, type: 'ingreso' | 'gasto'): Slice[] {
  const m = new Map<string, Slice>()
  for (const t of txs) {
    const v = type === 'gasto' ? expenseDelta(t) : isIncome(t) ? t.amount : 0
    if (!v) continue
    const id = t.category_id ?? 'sin'
    const c = t.category_id ? cats.get(t.category_id) : undefined
    let s = m.get(id)
    if (!s) { s = { id, name: c?.name ?? 'Sin categoría', value: 0, color: c?.color ?? '#9ca3af', count: 0 }; m.set(id, s) }
    s.value += v
    if (v > 0) s.count++
  }
  return [...m.values()].filter((s) => s.value > 0).sort((a, b) => b.value - a.value)
}

/** Paleta categórica validada (orden fijo, no se recicla) */
export const GROUP_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']

export function byGroup(txs: Transaction[], cats: Map<string, Category>, groups: CategoryGroup[], type: 'ingreso' | 'gasto'): Slice[] {
  const gmap = new Map(groups.map((g) => [g.id, g]))
  const m = new Map<string, Slice>()
  for (const t of txs) {
    const v = type === 'gasto' ? expenseDelta(t) : isIncome(t) ? t.amount : 0
    if (!v) continue
    const gid = (t.category_id && cats.get(t.category_id)?.group_id) || 'sin'
    const g = gmap.get(gid)
    let s = m.get(gid)
    if (!s) {
      const idx = g ? groups.indexOf(g) : groups.length
      s = { id: gid, name: g?.name ?? 'Sin categoría', value: 0, color: g ? groupColor(g, cats, idx) : '#9ca3af', count: 0 }
      m.set(gid, s)
    }
    s.value += v
    if (v > 0) s.count++
  }
  return [...m.values()].filter((s) => s.value > 0).sort((a, b) => b.value - a.value)
}

function groupColor(g: CategoryGroup, cats: Map<string, Category>, idx: number): string {
  for (const c of cats.values()) if (c.group_id === g.id) return c.color
  return GROUP_COLORS[idx % GROUP_COLORS.length]
}

/** Top conceptos (comercios) por gasto */
export function topConcepts(txs: Transaction[], n = 10): { name: string; value: number; count: number }[] {
  const m = new Map<string, { name: string; value: number; count: number }>()
  for (const t of txs) {
    if (!isExpense(t)) continue
    const key = t.concept.trim().toUpperCase()
    let e = m.get(key)
    if (!e) { e = { name: t.concept.trim(), value: 0, count: 0 }; m.set(key, e) }
    e.value += t.amount
    e.count++
  }
  return [...m.values()].sort((a, b) => b.value - a.value).slice(0, n)
}

/** Gasto acumulado día a día de un mes */
export function cumulativeByDay(txs: Transaction[], ym: string, days: number): number[] {
  const daily = new Array(days).fill(0)
  for (const t of txs) {
    const v = expenseDelta(t)
    if (!v || monthOf(t.date) !== ym) continue
    const d = +t.date.slice(8, 10)
    if (d >= 1 && d <= days) daily[d - 1] += v
  }
  for (let i = 1; i < days; i++) daily[i] += daily[i - 1]
  return daily
}

/** Gasto por día de la semana (lunes=0) */
export function byWeekday(txs: Transaction[]): { total: number; count: number }[] {
  const out = Array.from({ length: 7 }, () => ({ total: 0, count: 0 }))
  for (const t of txs) {
    if (!isExpense(t)) continue
    const [y, m, d] = t.date.split('-').map(Number)
    const wd = (new Date(y, m - 1, d).getDay() + 6) % 7
    out[wd].total += t.amount
    out[wd].count++
  }
  return out
}

export function catMap(categories: Category[]): Map<string, Category> {
  return new Map(categories.map((c) => [c.id, c]))
}
