import { describe, expect, it } from 'vitest'
import { planDedupe } from '../dedupe'
import { buildSeed } from '../seed'
import type { DB, Transaction } from '../types'

let n = 0
const id = () => `id-${++n}`

describe('unificar duplicados', () => {
  // Simula los datos iniciales creados dos veces
  const a = buildSeed(id)
  const b = buildSeed(id)
  const comidaA = a.categories.find((c) => c.name === 'Comida')!
  const comidaB = b.categories.find((c) => c.name === 'Comida')!
  const tx = (p: Partial<Transaction>): Transaction => ({
    id: id(), date: '2026-11-01', concept: 'x', type: 'gasto', category_id: null, account_id: '', from_account_id: null,
    amount: 1000, notes: '', tags: [], source: 'manual', category_suggested: false, created_at: '', ...p,
  })
  const db: DB = {
    accounts: [...a.accounts, ...b.accounts.map((x) => ({ ...x, credit_limit: x.kind === 'credito' ? 10_000_000 : null }))],
    category_groups: [...a.groups, ...b.groups],
    categories: [...a.categories, ...b.categories],
    merchant_rules: [...a.rules, ...b.rules],
    transactions: [
      tx({ account_id: a.accounts[1].id, category_id: comidaA.id }),
      tx({ account_id: b.accounts[1].id, category_id: comidaB.id }),
      tx({ type: 'pago_tarjeta', account_id: b.accounts[1].id, from_account_id: b.accounts[0].id }),
      tx({ account_id: a.accounts[1].id, category_id: comidaA.id }),
    ],
    budgets: [{ id: id(), category_id: comidaB.id, month: null, amount: 500_000 }],
    recurring: [], goals: [], import_profiles: [],
  }
  const plan = planDedupe(db)

  it('deja una sola cuenta de cada una', () => {
    expect(plan.db.accounts.map((x) => x.name).sort()).toEqual(['Tarjeta Débito', 'Tarjeta de Crédito'].sort())
    expect(plan.merged.cuentas).toBe(2)
  })
  it('conserva todos los movimientos y los pasa a lo que queda', () => {
    expect(plan.db.transactions).toHaveLength(4)
    const accIds = new Set(plan.db.accounts.map((x) => x.id))
    const catIds = new Set(plan.db.categories.map((x) => x.id))
    for (const t of plan.db.transactions) {
      expect(accIds.has(t.account_id)).toBe(true)
      if (t.from_account_id) expect(accIds.has(t.from_account_id)).toBe(true)
      if (t.category_id) expect(catIds.has(t.category_id)).toBe(true)
    }
    expect(catIds.has(plan.db.budgets[0].category_id)).toBe(true)
  })
  it('no deja categorías, grupos ni conceptos repetidos', () => {
    expect(plan.db.categories).toHaveLength(a.categories.length)
    expect(plan.db.category_groups).toHaveLength(a.groups.length)
    expect(plan.db.merchant_rules).toHaveLength(a.rules.length)
    for (const c of plan.db.categories) expect(plan.db.category_groups.some((g) => g.id === c.group_id)).toBe(true)
  })
  it('conserva la configuración que solo tenía el duplicado (cupo)', () => {
    expect(plan.db.accounts.find((x) => x.kind === 'credito')?.credit_limit).toBe(10_000_000)
  })
  it('no hace nada si no hay duplicados', () => {
    const clean = planDedupe(plan.db)
    expect(clean.updates).toHaveLength(0)
    expect(Object.keys(clean.deletes)).toHaveLength(0)
  })
})
