import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { DB, TableName } from './types'

type Row = { id: string } & Record<string, unknown>

/** Capa de datos. Hay dos implementaciones: Supabase (nube) y local (navegador, para probar). */
export interface Backend {
  mode: 'nube' | 'local'
  list(table: TableName): Promise<Row[]>
  insert(table: TableName, rows: Row[]): Promise<void>
  update(table: TableName, id: string, patch: Record<string, unknown>): Promise<void>
  remove(table: TableName, ids: string[]): Promise<void>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null
export const isCloud = !!supabase

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n))
  return out
}

function cloudBackend(sb: SupabaseClient): Backend {
  return {
    mode: 'nube',
    async list(table) {
      const out: Row[] = []
      const page = 1000
      for (let from = 0; ; from += page) {
        const { data, error } = await sb.from(table).select('*').range(from, from + page - 1)
        if (error) throw new Error(error.message)
        out.push(...((data ?? []) as Row[]))
        if (!data || data.length < page) break
      }
      return out.map(stripServerCols)
    },
    async insert(table, rows) {
      for (const part of chunk(rows, 500)) {
        const { error } = await sb.from(table).insert(part)
        if (error) throw new Error(error.message)
      }
    },
    async update(table, id, patch) {
      const { error } = await sb.from(table).update(patch).eq('id', id)
      if (error) throw new Error(error.message)
    },
    async remove(table, ids) {
      for (const part of chunk(ids, 200)) {
        const { error } = await sb.from(table).delete().in('id', part)
        if (error) throw new Error(error.message)
      }
    },
  }
}

function stripServerCols(r: Row): Row {
  const { user_id: _u, ...rest } = r as Row & { user_id?: string }
  void _u
  // Postgres devuelve numeric como string en algunos casos
  for (const k of ['amount', 'initial_balance', 'credit_limit', 'target', 'saved', 'monthly_contribution', 'annual_rate']) {
    if (typeof rest[k] === 'string') rest[k] = Number(rest[k])
  }
  return rest as Row
}

const LS_KEY = 'finanzas-local-db-v2'

function localBackend(): Backend {
  const load = (): Partial<Record<TableName, Row[]>> => {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') } catch { return {} }
  }
  const save = (db: Partial<Record<TableName, Row[]>>) => localStorage.setItem(LS_KEY, JSON.stringify(db))
  return {
    mode: 'local',
    async list(table) { return load()[table] ?? [] },
    async insert(table, rows) {
      const db = load()
      db[table] = [...(db[table] ?? []), ...rows]
      save(db)
    },
    async update(table, id, patch) {
      const db = load()
      db[table] = (db[table] ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r))
      save(db)
    },
    async remove(table, ids) {
      const set = new Set(ids)
      const db = load()
      db[table] = (db[table] ?? []).filter((r) => !set.has(r.id))
      save(db)
    },
  }
}

export const backend: Backend = supabase ? cloudBackend(supabase) : localBackend()

export function emptyDB(): DB {
  return { accounts: [], category_groups: [], categories: [], transactions: [], merchant_rules: [], budgets: [], recurring: [], goals: [], import_profiles: [] }
}
