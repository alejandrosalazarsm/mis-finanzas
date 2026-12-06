import { validIso } from './format'
import { LEGACY_CATEGORY_MAP, LEGACY_INCOME_MAP } from './seed'
import { looksLikeCardPayment, matchRule, normalizeConcept, rulesFromHistory } from './rules'
import type { Category, MerchantRule, Transaction, TxType } from './types'

export type DateParts = { y: number; m: number; d: number }

const MONTH_NAMES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
const HEADER_RE = /^\s*(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|SETIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)\s+(\d{4})\s*$/i

/** Columnas de la hoja "FINANZAS 2026" (A = 0) */
const SIDES = {
  debito: { date: 1, concept: 2, cat: 3, inCol: 4, outCol: 5, balance: 6 },
  credito: { date: 8, concept: 9, cat: 10, outCol: 11, inCol: 12, balance: 13 },
} as const

export interface ExcelImportOptions {
  year: number
  debitId: string
  creditId: string
  categories: Category[]
  rules: MerchantRule[]
  existing: Transaction[]
  makeId: () => string
  decodeDate: (v: unknown) => DateParts | null
  nowIso: string
}

export interface ExcelImportResult {
  transactions: Transaction[]
  newRules: MerchantRule[]
  initialDebit: number | null
  initialCredit: number | null
  stats: {
    debito: number
    credito: number
    ingresos: number
    gastos: number
    pagosTarjeta: number
    pagosEmparejados: number
    sinCategoria: number
    sugeridas: number
    fechasCorregidas: number
    duplicadosOmitidos: number
  }
  warnings: string[]
}

const num = (v: unknown): number => {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim() && !v.trim().startsWith('=')) {
    const n = Number(v.replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.'))
    return isFinite(n) ? n : 0
  }
  return 0
}
const str = (v: unknown) => (v == null ? '' : String(v).trim())
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function headerOf(v: unknown): { month: number; year: number } | null {
  const m = str(v).match(HEADER_RE)
  if (!m) return null
  const name = m[1].toUpperCase() === 'SETIEMBRE' ? 'SEPTIEMBRE' : m[1].toUpperCase()
  return { month: MONTH_NAMES.indexOf(name) + 1, year: +m[2] }
}

export function parseFinanzasSheet(rows: unknown[][], o: ExcelImportOptions): ExcelImportResult {
  const warnings: string[] = []
  const catByName = new Map(o.categories.map((c) => [plain(c.name), c]))
  const stats: ExcelImportResult['stats'] = { debito: 0, credito: 0, ingresos: 0, gastos: 0, pagosTarjeta: 0, pagosEmparejados: 0, sinCategoria: 0, sugeridas: 0, fechasCorregidas: 0, duplicadosOmitidos: 0 }

  function resolveCategory(raw: string, kind: 'ingreso' | 'gasto'): Category | null | 'pago' {
    if (!raw) return null
    const p = plain(raw)
    if (p === 'pago t.c' || p === 'pago t.c.' || p === 'pago tc') return 'pago'
    const direct = catByName.get(p)
    if (direct && direct.kind === kind) return direct
    const mapped = kind === 'ingreso' ? LEGACY_INCOME_MAP[p] : LEGACY_CATEGORY_MAP[p]
    if (mapped) return catByName.get(plain(mapped)) ?? null
    // Una ENTRADA con categoría de gasto (ej. "Hamburguesa Alice" en Comida) es un reembolso de ese gasto
    if (direct) return kind === 'ingreso' ? direct : null
    return null
  }

  type Raw = { side: 'debito' | 'credito'; date: string; concept: string; cat: string; inAmt: number; outAmt: number }
  const raws: Raw[] = []
  const initial: Record<'debito' | 'credito', number | null> = { debito: null, credito: null }

  for (const side of ['debito', 'credito'] as const) {
    const c = SIDES[side]
    let block: { month: number; year: number } | null = null
    let lastBalanceBefore: number | null = null
    let seenTarget = false
    let lastDate: string | null = null
    for (const row of rows) {
      const h = headerOf(row?.[c.date])
      if (h) {
        block = h
        lastDate = null
        if (h.year === o.year) seenTarget = true
        continue
      }
      if (!row) continue
      if (!seenTarget || !block) {
        const b = row[c.balance]
        if (typeof b === 'number') lastBalanceBefore = b
        continue
      }
      if (block.year !== o.year) continue
      const concept = str(row[c.concept])
      const inAmt = num(row[c.inCol])
      const outAmt = num(row[c.outCol])
      if (!inAmt && !outAmt) continue
      if (/^saldo inicial/i.test(concept)) continue
      let date: string | null = null
      const parts = o.decodeDate(row[c.date])
      if (parts) {
        if (parts.m === block.month) date = validIso(block.year, parts.m, parts.d)
        else if (parts.d === block.month && parts.m <= 12) {
          date = validIso(block.year, block.month, parts.m) // día y mes invertidos
          if (date) stats.fechasCorregidas++
        } else if (Math.abs(parts.m - block.month) === 1 && parts.y === block.year) {
          date = validIso(parts.y, parts.m, parts.d) // movimiento registrado en el bloque del mes vecino
        } else {
          date = validIso(block.year, block.month, Math.min(parts.d, 28))
          warnings.push(`${side === 'debito' ? 'Débito' : 'Crédito'}: fecha fuera del mes en "${concept}" (${parts.d}/${parts.m}/${parts.y}); se dejó en ${MONTH_NAMES[block.month - 1].toLowerCase()}.`)
        }
      }
      if (!date) date = lastDate ?? validIso(block.year, block.month, 1)
      lastDate = date
      raws.push({ side, date: date!, concept: concept || '(sin concepto)', cat: str(row[c.cat]), inAmt, outAmt })
    }
    initial[side] = lastBalanceBefore
  }

  const txs: Transaction[] = []
  const mk = (r: Raw, type: TxType, amount: number, account: string, from: string | null, category: Category | null): Transaction => ({
    id: o.makeId(), date: r.date, concept: r.concept, type, category_id: category?.id ?? null, account_id: account,
    from_account_id: from, amount: Math.abs(amount), notes: '', tags: [], source: 'import_excel', category_suggested: false, created_at: o.nowIso,
  })

  // Débito
  for (const r of raws.filter((x) => x.side === 'debito')) {
    stats.debito++
    if (r.inAmt) {
      const c = resolveCategory(r.cat, 'ingreso')
      txs.push(mk(r, 'ingreso', r.inAmt, o.debitId, null, c === 'pago' ? null : c))
    }
    if (r.outAmt) {
      const c = resolveCategory(r.cat, 'gasto')
      if (c === 'pago' || looksLikeCardPayment(r.concept)) txs.push(mk(r, 'pago_tarjeta', r.outAmt, o.creditId, o.debitId, null))
      else txs.push(mk(r, r.outAmt < 0 ? 'ingreso' : 'gasto', r.outAmt, o.debitId, null, c))
    }
  }

  // Crédito: los pagos que ya están registrados desde el débito no se duplican
  const debitPayments = txs.filter((t) => t.type === 'pago_tarjeta')
  const used = new Set<string>()
  const dayDiff = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000)
  for (const r of raws.filter((x) => x.side === 'credito')) {
    stats.credito++
    if (r.outAmt) {
      const c = resolveCategory(r.cat, r.outAmt < 0 ? 'ingreso' : 'gasto')
      txs.push(mk(r, r.outAmt < 0 ? 'ingreso' : 'gasto', r.outAmt, o.creditId, null, c === 'pago' ? null : c))
    }
    if (r.inAmt) {
      const match = debitPayments.find((p) => !used.has(p.id) && Math.abs(p.amount - Math.abs(r.inAmt)) < 1 && dayDiff(p.date, r.date) <= 7)
      if (match) { used.add(match.id); stats.pagosEmparejados++; continue }
      txs.push({ ...mk(r, 'pago_tarjeta', r.inAmt, o.creditId, null, null), notes: 'Pago registrado solo en la tarjeta (otra cuenta o persona)' })
    }
  }

  // Pagos desde el débito a la tarjeta de Karina: no bajan TU deuda; son un gasto para ella.
  const karina = catByName.get('karina')
  for (const p of debitPayments) {
    if (used.has(p.id) || !/KARINA/.test(normalizeConcept(p.concept))) continue
    p.type = 'gasto'
    p.account_id = o.debitId
    p.from_account_id = null
    p.category_id = karina?.id ?? null
    p.notes = 'Pago de la tarjeta de Karina'
  }

  // Aprender reglas de lo ya categorizado y sugerir para lo que falta
  const newRules = rulesFromHistory(txs, o.rules, o.makeId)
  const allRules = [...o.rules, ...newRules]
  for (const t of txs) {
    if (t.type === 'pago_tarjeta' || t.category_id) continue
    const m = matchRule(t.concept, allRules)
    const c = m?.rule.category_id ? o.categories.find((x) => x.id === m.rule.category_id) : undefined
    if (c && c.kind === t.type) { t.category_id = c.id; t.category_suggested = true; stats.sugeridas++ }
    else stats.sinCategoria++
  }

  // Duplicados contra lo que ya existe (por si se importa dos veces)
  const key = (t: Pick<Transaction, 'date' | 'amount' | 'account_id' | 'type' | 'concept'>) => `${t.date}|${Math.round(t.amount)}|${t.account_id}|${t.type}|${normalizeConcept(t.concept)}`
  const existingKeys = new Set(o.existing.map(key))
  const final = txs.filter((t) => {
    if (existingKeys.has(key(t))) { stats.duplicadosOmitidos++; return false }
    return true
  })
  for (const t of final) {
    if (t.type === 'ingreso') stats.ingresos++
    else if (t.type === 'gasto') stats.gastos++
    else stats.pagosTarjeta++
  }
  if (!raws.length) warnings.push(`No se encontraron bloques de ${o.year} (encabezados tipo "ENERO ${o.year}" en las columnas B e I).`)

  return { transactions: final, newRules, initialDebit: initial.debito, initialCredit: initial.credito, stats, warnings }
}
