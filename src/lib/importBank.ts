import { parseAmount, validIso } from './format'
import { looksLikeCardPayment, matchRule, normalizeConcept } from './rules'
import type { Account, BankMapping, Category, MerchantRule, Transaction, TxType } from './types'
import type { DateParts } from './importExcel'

export interface BankRow {
  key: number
  date: string
  concept: string
  amount: number
  type: TxType
  /** ingreso que devuelve un gasto (la categoría es de gasto) */
  refund: boolean
  category_id: string | null
  suggested: boolean
  duplicate: boolean
  include: boolean
}

/** Intenta adivinar la fila de encabezados y las columnas de un extracto */
export function guessMapping(rows: unknown[][]): BankMapping {
  let headerRow = 0
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const filled = (rows[i] ?? []).filter((c) => c != null && String(c).trim() !== '').length
    const text = (rows[i] ?? []).map((c) => String(c ?? '').toLowerCase()).join(' ')
    if (filled >= 3 && /fecha|date/.test(text)) { headerRow = i; break }
  }
  const header = (rows[headerRow] ?? []).map((c) => normalizeConcept(String(c ?? '')))
  const find = (re: RegExp) => header.findIndex((h) => re.test(h))
  const dateCol = Math.max(0, find(/FECHA|DATE/))
  const conceptCol = Math.max(0, find(/DESCRIP|CONCEPTO|DETALLE|REFERENCIA|COMERCIO|MOVIMIENTO/))
  const debitCol = find(/^(DEBITO|DEBITOS|CARGO|CARGOS|RETIRO|RETIROS|SALIDA)/)
  const creditCol = find(/^(CREDITO|CREDITOS|ABONO|ABONOS|DEPOSITO|ENTRADA)/)
  const amountCol = find(/VALOR|MONTO|IMPORTE|AMOUNT/)
  const split = debitCol >= 0 && creditCol >= 0 && amountCol < 0
  return {
    headerRow,
    dateCol,
    conceptCol,
    amountMode: split ? 'split' : 'single',
    amountCol: amountCol >= 0 ? amountCol : Math.max(0, header.length - 1),
    debitCol: Math.max(debitCol, 0),
    creditCol: Math.max(creditCol, 0),
    dateFormat: 'dmy',
    chargesNegative: true,
  }
}

/** Convierte un valor de celda en fecha según el formato elegido */
export function parseBankDate(v: unknown, fmt: BankMapping['dateFormat'], decode: (v: unknown) => DateParts | null): string | null {
  if (typeof v === 'number' || v instanceof Date) {
    const p = decode(v)
    return p ? validIso(p.y, p.m, p.d) : null
  }
  const s = String(v ?? '').trim()
  const m = s.match(/(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/)
  if (!m) return null
  let [a, b, c] = [+m[1], +m[2], +m[3]]
  if (m[1].length === 4) return validIso(a, b, c)
  if (c < 100) c += 2000
  if (fmt === 'mdy') [a, b] = [b, a]
  if (fmt === 'ymd') return validIso(a < 100 ? a + 2000 : a, b, c)
  return validIso(c, b, a)
}

export function buildBankRows(
  rows: unknown[][],
  map: BankMapping,
  account: Account,
  ctx: { categories: Category[]; rules: MerchantRule[]; existing: Transaction[]; decode: (v: unknown) => DateParts | null },
): BankRow[] {
  const out: BankRow[] = []
  const cats = new Map(ctx.categories.map((c) => [c.id, c]))
  for (let i = map.headerRow + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    const date = parseBankDate(r[map.dateCol], map.dateFormat, ctx.decode)
    if (!date) continue
    const concept = String(r[map.conceptCol] ?? '').trim()
    let signed: number | null
    if (map.amountMode === 'split') {
      const deb = Math.abs(parseAmount(r[map.debitCol]) ?? 0)
      const cre = Math.abs(parseAmount(r[map.creditCol]) ?? 0)
      signed = cre - deb // positivo = entra dinero / abono
    } else {
      const v = parseAmount(r[map.amountCol])
      signed = v == null ? null : map.chargesNegative ? v : -v
    }
    if (!signed) continue
    const isCharge = signed < 0
    let type: TxType
    if (account.kind === 'credito') {
      // En la tarjeta, un abono es un pago, salvo devoluciones de compras (cuentan como ingreso/reembolso)
      const refund = /DEVOL|REVERS|REEMBOLSO/.test(normalizeConcept(concept))
      type = isCharge ? 'gasto' : refund ? 'ingreso' : 'pago_tarjeta'
    } else {
      type = isCharge ? (looksLikeCardPayment(concept) ? 'pago_tarjeta' : 'gasto') : 'ingreso'
    }
    let category_id: string | null = null
    let suggested = false
    let refund = false
    if (type !== 'pago_tarjeta') {
      const m = matchRule(concept, ctx.rules)
      const c = m?.rule.category_id ? cats.get(m.rule.category_id) : undefined
      if (c && c.kind === type) { category_id = c.id; suggested = true }
      else if (c && type === 'ingreso' && m!.rule.type === 'ingreso' && c.kind === 'gasto') { category_id = c.id; suggested = true; refund = true }
    }
    out.push({ key: i, date, concept: concept || '(sin concepto)', amount: Math.abs(signed), type, refund, category_id, suggested, duplicate: false, include: true })
  }
  // Duplicados: misma cuenta, ±1 día, mismo valor y concepto parecido
  const sameAcc = ctx.existing.filter((t) => t.account_id === account.id || t.from_account_id === account.id)
  for (const b of out) {
    const nb = normalizeConcept(b.concept)
    const dup = sameAcc.some((t) => {
      if (Math.abs(t.amount - b.amount) >= 1) return false
      const days = Math.abs(Date.parse(t.date) - Date.parse(b.date)) / 86_400_000
      // Un pago de tarjeta suele tener conceptos distintos en cada extracto y tarda unos días en aplicarse
      if (b.type === 'pago_tarjeta' && t.type === 'pago_tarjeta') return days <= 4
      if (days > 1.01) return false
      return similar(normalizeConcept(t.concept), nb)
    })
    if (dup) { b.duplicate = true; b.include = false }
  }
  return out
}

/** Conceptos "parecidos": iguales, uno contiene al otro, o comparten la primera palabra significativa */
export function similar(a: string, b: string): boolean {
  if (!a || !b) return true
  if (a === b || a.includes(b) || b.includes(a)) return true
  const wa = a.split(' ').filter((w) => w.length >= 3)
  const wb = new Set(b.split(' ').filter((w) => w.length >= 3))
  const common = wa.filter((w) => wb.has(w)).length
  return common >= 1 && common / Math.max(wa.length, wb.size) >= 0.5
}
