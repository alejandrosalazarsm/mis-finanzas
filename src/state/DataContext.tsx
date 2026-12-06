import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { backend, emptyDB } from '../lib/backend'
import { buildSeed } from '../lib/seed'
import { planDedupe } from '../lib/dedupe'
import { learnFrom } from '../lib/rules'
import { setExpenseCategories, setSavingCategories } from '../lib/analytics'
import { monthOf, todayIso, uid, validIso, addMonths } from '../lib/format'
import type { DB, TableName, Transaction, MerchantRule } from '../lib/types'
import { useToast } from './Toast'

type AnyRow = { id: string } & Record<string, unknown>

interface DataApi {
  db: DB
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  insert: <T extends TableName>(table: T, rows: DB[T]) => Promise<void>
  update: <T extends TableName>(table: T, id: string, patch: Partial<DB[T][number]>) => Promise<void>
  remove: (table: TableName, ids: string[]) => Promise<void>
  /** Guarda movimientos nuevos y aprende la categoría de cada concepto */
  addTransactions: (txs: Transaction[], opts?: { learn?: boolean }) => Promise<void>
  /** Edita un movimiento y aprende de la corrección */
  updateTransaction: (id: string, patch: Partial<Transaction>, opts?: { learn?: boolean }) => Promise<void>
  /** Aprende de movimientos (crea/actualiza reglas de concepto → categoría) */
  learn: (txs: Pick<Transaction, 'concept' | 'category_id' | 'type' | 'account_id'>[]) => Promise<void>
}

const Ctx = createContext<DataApi | null>(null)

/**
 * Una sola carga a la vez por usuario. Evita que dos cargas simultáneas (p. ej. el modo de desarrollo
 * de React, que monta todo dos veces) vean la cuenta vacía y creen los datos iniciales dos veces.
 */
const inflight = new Map<string, Promise<DB>>()

async function loadAll(): Promise<DB> {
  const next = emptyDB()
  const tables = Object.keys(next) as TableName[]
  const lists = await Promise.all(tables.map((t) => backend.list(t)))
  tables.forEach((t, i) => { (next as unknown as Record<string, AnyRow[]>)[t] = lists[i] })
  // Primera vez: crear cuentas, categorías y reglas iniciales
  if (next.accounts.length === 0 && next.categories.length === 0) {
    const s = buildSeed(uid)
    await backend.insert('accounts', s.accounts as unknown as AnyRow[])
    await backend.insert('category_groups', s.groups as unknown as AnyRow[])
    await backend.insert('categories', s.categories as unknown as AnyRow[])
    await backend.insert('merchant_rules', s.rules as unknown as AnyRow[])
    next.accounts = s.accounts
    next.category_groups = s.groups
    next.categories = s.categories
    next.merchant_rules = s.rules
  }
  // Reparar duplicados (cuentas, categorías o conceptos con el mismo nombre). Primero se reasignan los
  // movimientos y después se borran los sobrantes, para no perder nada.
  const plan = planDedupe(next)
  if (plan.updates.length || Object.keys(plan.deletes).length) {
    for (const u of plan.updates) await backend.update(u.table, u.id, u.patch)
    for (const t of ['merchant_rules', 'categories', 'category_groups', 'accounts'] as TableName[]) {
      const ids = plan.deletes[t]
      if (ids?.length) await backend.remove(t, ids)
    }
    Object.assign(next, plan.db)
  }
  // Movimientos recurrentes pendientes
  const generated = generateRecurring(next)
  if (generated.txs.length) {
    await backend.insert('transactions', generated.txs as unknown as AnyRow[])
    for (const r of generated.updates) await backend.update('recurring', r.id, { last_generated: r.last_generated })
    next.transactions = [...next.transactions, ...generated.txs]
    next.recurring = next.recurring.map((r) => generated.updates.find((u) => u.id === r.id) ?? r)
  }
  next.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.created_at.localeCompare(a.created_at)))
  return next
}

export function DataProvider({ children, userKey }: { children: ReactNode; userKey: string }) {
  const [db, setDb] = useState<DB>(emptyDB)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const dbRef = useRef(db)
  dbRef.current = db

  const fail = useCallback((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    toast('No se pudo guardar: ' + msg, 'error')
    throw e
  }, [toast])

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      let p = inflight.get(userKey)
      if (!p) {
        p = loadAll().finally(() => inflight.delete(userKey))
        inflight.set(userKey, p)
      }
      setDb(await p)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [userKey])

  useEffect(() => { void reload() }, [reload, userKey])

  // Al volver a la app (otra pestaña, o después de usar el bot de Telegram), traer lo nuevo
  const lastLoad = useRef(0)
  useEffect(() => { if (!loading) lastLoad.current = Date.now() }, [loading])
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 15_000) void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible) }
  }, [reload])

  const insert = useCallback<DataApi['insert']>(async (table, rows) => {
    if (!rows.length) return
    setDb((d) => ({ ...d, [table]: table === 'transactions' ? sortTx([...(rows as Transaction[]), ...d.transactions]) : [...d[table], ...rows] }))
    try { await backend.insert(table, rows as unknown as AnyRow[]) } catch (e) { await reload(); fail(e) }
  }, [fail, reload])

  const update = useCallback<DataApi['update']>(async (table, id, patch) => {
    setDb((d) => {
      const list = (d[table] as unknown as AnyRow[]).map((r) => (r.id === id ? { ...r, ...patch } : r))
      return { ...d, [table]: table === 'transactions' ? sortTx(list as unknown as Transaction[]) : list }
    })
    try { await backend.update(table, id, patch as Record<string, unknown>) } catch (e) { await reload(); fail(e) }
  }, [fail, reload])

  const remove = useCallback<DataApi['remove']>(async (table, ids) => {
    if (!ids.length) return
    const set = new Set(ids)
    setDb((d) => ({ ...d, [table]: (d[table] as unknown as AnyRow[]).filter((r) => !set.has(r.id)) }))
    try { await backend.remove(table, ids) } catch (e) { await reload(); fail(e) }
  }, [fail, reload])

  const learn = useCallback<DataApi['learn']>(async (txs) => {
    let rules: MerchantRule[] = [...dbRef.current.merchant_rules]
    const created: MerchantRule[] = []
    const changed = new Map<string, MerchantRule>()
    for (const t of txs) {
      const res = learnFrom(t, rules, uid)
      if (!res) continue
      if (res.isNew) created.push(res.rule)
      else if (!created.some((c) => c.id === res.rule.id)) changed.set(res.rule.id, res.rule)
      rules = res.isNew ? [...rules, res.rule] : rules.map((r) => (r.id === res.rule.id ? res.rule : r))
    }
    setDb((d) => ({ ...d, merchant_rules: rules }))
    try {
      if (created.length) await backend.insert('merchant_rules', created as unknown as AnyRow[])
      for (const r of changed.values()) await backend.update('merchant_rules', r.id, { category_id: r.category_id, type: r.type, account_id: r.account_id, uses: r.uses })
    } catch (e) { await reload(); fail(e) }
  }, [fail, reload])

  const addTransactions = useCallback<DataApi['addTransactions']>(async (txs, opts) => {
    await insert('transactions', txs)
    if (opts?.learn !== false) await learn(txs.filter((t) => t.category_id && !t.category_suggested))
  }, [insert, learn])

  const updateTransaction = useCallback<DataApi['updateTransaction']>(async (id, patch, opts) => {
    const before = dbRef.current.transactions.find((t) => t.id === id)
    await update('transactions', id, patch)
    if (before && opts?.learn !== false) {
      const after = { ...before, ...patch }
      if (after.category_id && !after.category_suggested && (patch.category_id !== undefined || patch.concept !== undefined || patch.category_suggested === false)) await learn([after])
    }
  }, [update, learn])

  // Categorías de "Ahorro e inversión" (no cuentan como gasto de consumo en los análisis)
  useMemo(() => {
    const groups = new Set(db.category_groups.filter((g) => g.class === 'ahorro').map((g) => g.id))
    setSavingCategories(db.categories.filter((c) => groups.has(c.group_id)).map((c) => c.id))
    setExpenseCategories(db.categories.filter((c) => c.kind === 'gasto').map((c) => c.id))
  }, [db.categories, db.category_groups])

  const value = useMemo(() => ({ db, loading, error, reload, insert, update, remove, addTransactions, updateTransaction, learn }), [db, loading, error, reload, insert, update, remove, addTransactions, updateTransaction, learn])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

function sortTx(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.created_at.localeCompare(a.created_at)))
}

/** Crea los movimientos de los recurrentes cuyo día ya llegó y no se han generado este mes */
function generateRecurring(db: DB) {
  const today = todayIso()
  const thisMonth = monthOf(today)
  const txs: Transaction[] = []
  const updates: DB['recurring'] = []
  for (const r of db.recurring) {
    if (!r.active) continue
    let m = r.last_generated ? addMonths(r.last_generated, 1) : thisMonth
    let last = r.last_generated
    while (m <= thisMonth) {
      const [y, mo] = m.split('-').map(Number)
      const lastDay = new Date(y, mo, 0).getDate()
      const date = validIso(y, mo, Math.min(r.day_of_month, lastDay))!
      if (date > today) break
      txs.push({
        id: uid(), date, concept: r.concept, type: r.type, category_id: r.category_id, account_id: r.account_id,
        from_account_id: r.from_account_id, amount: r.amount, notes: 'Generado automáticamente (recurrente)', tags: [],
        source: 'recurrente', category_suggested: false, created_at: new Date().toISOString(),
      })
      last = m
      m = addMonths(m, 1)
    }
    if (last !== r.last_generated) updates.push({ ...r, last_generated: last })
  }
  return { txs, updates }
}

export function useData(): DataApi {
  const v = useContext(Ctx)
  if (!v) throw new Error('useData fuera de DataProvider')
  return v
}
