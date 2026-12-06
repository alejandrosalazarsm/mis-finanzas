import type { MerchantRule, Transaction, TxType } from './types'

/** "Éxito  Wow del Este #1234" → "EXITO WOW DEL ESTE" */
export function normalizeConcept(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[*#]\s*\d+/g, ' ') // referencias tipo *1234 o #1234
    .replace(/\b\d{4,}\b/g, ' ') // números largos (referencias, comprobantes)
    .replace(/[^A-Z0-9Ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false
  const h = ` ${haystack} `
  return h.includes(` ${needle} `)
}

export interface RuleMatch {
  rule: MerchantRule
  exact: boolean
}

/**
 * Busca la mejor regla para un concepto: primero coincidencia exacta,
 * luego la regla cuyo patrón aparezca como palabra(s) completas en el concepto (la más larga gana).
 */
export function matchRule(concept: string, rules: MerchantRule[]): RuleMatch | null {
  const n = normalizeConcept(concept)
  if (!n) return null
  let best: MerchantRule | null = null
  for (const r of rules) {
    if (!r.category_id && r.type !== 'pago_tarjeta') continue
    if (r.pattern === n) {
      if (!best || best.pattern !== n || r.uses > best.uses) best = r
    }
  }
  if (best) return { rule: best, exact: true }
  for (const r of rules) {
    if (!r.category_id && r.type !== 'pago_tarjeta') continue
    if (r.pattern.length < 2) continue
    if (containsWord(n, r.pattern) || (r.pattern.length >= 5 && n.startsWith(r.pattern))) {
      if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.uses > best.uses)) best = r
    }
  }
  return best ? { rule: best, exact: false } : null
}

// Ojo: "PAGO CREDITO CARRO" o "CREDITO HIPOTECARIO" NO son pagos de tarjeta.
const CARD_PAYMENT = /\b(PAGO|ABONO)\b.*\b(T ?C|TARJETA|TDC)\b|\bABONO SUCURSAL VIRTUAL\b|\bPAGO TARJETA\b/

/** ¿El concepto parece un pago/abono a la tarjeta de crédito? */
export function looksLikeCardPayment(concept: string): boolean {
  return CARD_PAYMENT.test(normalizeConcept(concept))
}

/**
 * Aprende de un movimiento guardado: crea o actualiza la regla del concepto exacto.
 * Devuelve la regla nueva/actualizada, o null si no hay nada que aprender.
 */
export function learnFrom(
  tx: Pick<Transaction, 'concept' | 'category_id' | 'type' | 'account_id'>,
  rules: MerchantRule[],
  makeId: () => string,
): { rule: MerchantRule; isNew: boolean } | null {
  const pattern = normalizeConcept(tx.concept)
  if (!pattern) return null
  if (!tx.category_id && tx.type !== 'pago_tarjeta') return null
  const existing = rules.find((r) => r.pattern === pattern)
  if (existing) {
    return {
      rule: { ...existing, category_id: tx.category_id, type: tx.type, account_id: tx.account_id, uses: existing.uses + 1 },
      isNew: false,
    }
  }
  return {
    rule: {
      id: makeId(),
      pattern,
      display_name: tx.concept.trim(),
      category_id: tx.category_id,
      type: tx.type,
      account_id: tx.account_id,
      uses: 1,
    },
    isNew: true,
  }
}

/** Construye reglas a partir de movimientos ya categorizados (la categoría más frecuente por concepto gana). */
export function rulesFromHistory(
  txs: Pick<Transaction, 'concept' | 'category_id' | 'type' | 'account_id'>[],
  existing: MerchantRule[],
  makeId: () => string,
): MerchantRule[] {
  const counts = new Map<string, { display: string; type: TxType; account: string; cats: Map<string, number> }>()
  for (const t of txs) {
    if (!t.category_id) continue
    const p = normalizeConcept(t.concept)
    if (!p) continue
    let e = counts.get(p)
    if (!e) {
      e = { display: t.concept.trim(), type: t.type, account: t.account_id, cats: new Map() }
      counts.set(p, e)
    }
    e.cats.set(t.category_id, (e.cats.get(t.category_id) ?? 0) + 1)
  }
  const have = new Set(existing.map((r) => r.pattern))
  const out: MerchantRule[] = []
  for (const [pattern, e] of counts) {
    if (have.has(pattern)) continue
    let bestCat = ''
    let bestN = 0
    let total = 0
    for (const [c, n] of e.cats) {
      total += n
      if (n > bestN) { bestN = n; bestCat = c }
    }
    out.push({ id: makeId(), pattern, display_name: e.display, category_id: bestCat, type: e.type, account_id: e.account, uses: total })
  }
  return out
}
