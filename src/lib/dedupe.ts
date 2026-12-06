import type { DB, TableName } from './types'

export interface DedupePlan {
  /** Base de datos ya corregida */
  db: DB
  updates: { table: TableName; id: string; patch: Record<string, unknown> }[]
  deletes: Partial<Record<TableName, string[]>>
  /** Resumen legible: cuántos duplicados se unificaron por tipo */
  merged: { cuentas: number; grupos: number; categorias: number; conceptos: number }
}

const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

/**
 * Encuentra cuentas, grupos, categorías y conceptos duplicados (mismo nombre y tipo) y los unifica:
 * los movimientos y referencias pasan al que se conserva; no se pierde ningún movimiento.
 */
export function planDedupe(input: DB): DedupePlan {
  const db: DB = structuredClone(input)
  const updates: DedupePlan['updates'] = []
  const deletes: DedupePlan['deletes'] = {}
  const merged = { cuentas: 0, grupos: 0, categorias: 0, conceptos: 0 }
  const del = (t: TableName, id: string) => { (deletes[t] ??= []).push(id) }

  function patchRow<T extends TableName>(table: T, row: DB[T][number], patch: Record<string, unknown>) {
    Object.assign(row, patch)
    const existing = updates.find((u) => u.table === table && u.id === row.id)
    if (existing) Object.assign(existing.patch, patch)
    else updates.push({ table, id: row.id, patch: { ...patch } })
  }

  /** Agrupa por clave y devuelve, para cada grupo con duplicados, el que se conserva y los que sobran */
  function groupsOf<R extends { id: string }>(rows: R[], k: (r: R) => string, score: (r: R) => number) {
    const by = new Map<string, R[]>()
    for (const r of rows) { const kk = k(r); by.set(kk, [...(by.get(kk) ?? []), r]) }
    const out: { keep: R; drop: R[] }[] = []
    for (const list of by.values()) {
      if (list.length < 2) continue
      const sorted = [...list].sort((a, b) => score(b) - score(a))
      out.push({ keep: sorted[0], drop: sorted.slice(1) })
    }
    return out
  }

  // 1. Cuentas
  const txCountAcc = (id: string) => db.transactions.filter((t) => t.account_id === id || t.from_account_id === id).length
  const accMap = new Map<string, string>()
  for (const { keep, drop } of groupsOf(db.accounts, (a) => `${a.kind}|${key(a.name)}`, (a) => txCountAcc(a.id) * 10 + (a.initial_balance ? 1 : 0))) {
    for (const d of drop) {
      accMap.set(d.id, keep.id)
      // conserva la configuración que solo tenga el duplicado
      const p: Record<string, unknown> = {}
      if (!keep.initial_balance && d.initial_balance) p.initial_balance = d.initial_balance
      if (keep.credit_limit == null && d.credit_limit != null) p.credit_limit = d.credit_limit
      if (keep.cut_day == null && d.cut_day != null) p.cut_day = d.cut_day
      if (keep.pay_day == null && d.pay_day != null) p.pay_day = d.pay_day
      if (Object.keys(p).length) patchRow('accounts', keep, p)
      del('accounts', d.id)
      merged.cuentas++
    }
  }

  // 2. Grupos de categorías
  const grpMap = new Map<string, string>()
  const catCountGrp = (id: string) => db.categories.filter((c) => c.group_id === id).length
  for (const { keep, drop } of groupsOf(db.category_groups, (g) => `${g.kind}|${key(g.name)}`, (g) => catCountGrp(g.id) * 1000 - g.sort)) {
    for (const d of drop) { grpMap.set(d.id, keep.id); del('category_groups', d.id); merged.grupos++ }
  }
  for (const c of db.categories) if (grpMap.has(c.group_id)) patchRow('categories', c, { group_id: grpMap.get(c.group_id) })

  // 3. Categorías
  const catMap = new Map<string, string>()
  const txCountCat = (id: string) => db.transactions.filter((t) => t.category_id === id).length
  const dropCats = new Set<string>()
  for (const { keep, drop } of groupsOf(db.categories, (c) => `${c.kind}|${key(c.name)}`, (c) => txCountCat(c.id) * 10 + (c.active ? 1 : 0))) {
    for (const d of drop) { catMap.set(d.id, keep.id); dropCats.add(d.id); merged.categorias++ }
  }

  // 4. Reasignar referencias
  const ra = (id: string | null) => (id && accMap.get(id)) || id
  const rc = (id: string | null) => (id && catMap.get(id)) || id
  for (const t of db.transactions) {
    const p: Record<string, unknown> = {}
    if (accMap.has(t.account_id)) p.account_id = ra(t.account_id)
    if (t.from_account_id && accMap.has(t.from_account_id)) p.from_account_id = ra(t.from_account_id)
    if (t.category_id && catMap.has(t.category_id)) p.category_id = rc(t.category_id)
    if (Object.keys(p).length) patchRow('transactions', t, p)
  }
  for (const r of db.merchant_rules) {
    const p: Record<string, unknown> = {}
    if (r.account_id && accMap.has(r.account_id)) p.account_id = ra(r.account_id)
    if (r.category_id && catMap.has(r.category_id)) p.category_id = rc(r.category_id)
    if (Object.keys(p).length) patchRow('merchant_rules', r, p)
  }
  for (const r of db.recurring) {
    const p: Record<string, unknown> = {}
    if (accMap.has(r.account_id)) p.account_id = ra(r.account_id)
    if (r.from_account_id && accMap.has(r.from_account_id)) p.from_account_id = ra(r.from_account_id)
    if (r.category_id && catMap.has(r.category_id)) p.category_id = rc(r.category_id)
    if (Object.keys(p).length) patchRow('recurring', r, p)
  }
  for (const b of db.budgets) if (catMap.has(b.category_id)) patchRow('budgets', b, { category_id: rc(b.category_id) })
  for (const ip of db.import_profiles) if (accMap.has(ip.account_id)) patchRow('import_profiles', ip, { account_id: ra(ip.account_id) })
  for (const id of dropCats) del('categories', id)

  // 5. Conceptos (reglas) con el mismo patrón: se queda el más usado y suma los usos
  for (const { keep, drop } of groupsOf(db.merchant_rules, (r) => r.pattern, (r) => r.uses + (r.category_id ? 0.5 : 0))) {
    patchRow('merchant_rules', keep, { uses: keep.uses + drop.reduce((s, d) => s + d.uses, 0) })
    for (const d of drop) { del('merchant_rules', d.id); merged.conceptos++ }
  }

  // Quitar de la copia lo eliminado
  for (const [t, ids] of Object.entries(deletes) as [TableName, string[]][]) {
    const set = new Set(ids)
    ;(db as unknown as Record<string, { id: string }[]>)[t] = (db[t] as { id: string }[]).filter((r) => !set.has(r.id))
  }
  // Las actualizaciones de filas eliminadas no hacen falta
  const deleted = new Set(Object.values(deletes).flat())
  return { db, updates: updates.filter((u) => !deleted.has(u.id)), deletes, merged }
}
