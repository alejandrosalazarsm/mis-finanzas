/**
 * Prueba opcional con tu Excel real (no se sube a GitHub; el archivo nunca está en el repo).
 * Ejecutar:  EXCEL_PATH="C:/ruta/TODO.xlsx" npx vitest run realExcel
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { decodeExcelDate } from '../exporter'
import { parseFinanzasSheet } from '../importExcel'
import { buildSeed } from '../seed'
import { balances, monthlyTotals, setSavingCategories } from '../analytics'
import { monthRange } from '../format'

const path = process.env.EXCEL_PATH

describe.skipIf(!path)('Excel real', () => {
  it('importa 2026 y cuadra con el Excel', () => {
    const wb = XLSX.read(readFileSync(path!), { type: 'buffer', dense: true })
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['FINANZAS 2026'], { header: 1, raw: true, defval: null, blankrows: true })
    let n = 0
    const s = buildSeed(() => `id-${++n}`)
    const [debit, credit] = s.accounts
    const sg = new Set(s.groups.filter((g) => g.class === 'ahorro').map((g) => g.id))
    setSavingCategories(s.categories.filter((c) => sg.has(c.group_id)).map((c) => c.id))
    const res = parseFinanzasSheet(rows, { year: 2026, debitId: debit.id, creditId: credit.id, categories: s.categories, rules: s.rules, existing: [], makeId: () => `t-${++n}`, decodeDate: decodeExcelDate, nowIso: '' })
    const accs = [{ ...debit, initial_balance: res.initialDebit ?? 0 }, { ...credit, initial_balance: res.initialCredit ?? 0 }]
    const b = balances(accs, res.transactions)
    const outside = res.transactions.filter((t) => !t.date.startsWith('2026'))
    console.log({ stats: res.stats, initialDebit: res.initialDebit, initialCredit: res.initialCredit, saldoDebito: b.get(debit.id), deudaTC: b.get(credit.id), fueraDe2026: outside.length, avisos: res.warnings.length, reglasNuevas: res.newRules.length })
    console.table(monthlyTotals(res.transactions, monthRange('2026-01', '2026-12')).map((m) => ({ mes: m.month, ingresos: Math.round(m.ingresos), gastos: Math.round(m.gastos), ahorroInv: Math.round(m.ahorroInv) })))
    console.log(res.warnings.slice(0, 15))
    expect(res.transactions.length).toBeGreaterThan(1000)
    expect(outside).toHaveLength(0)
    // Opcional: EXPECTED_DEBIT = último SALDO del débito en tu Excel; debe cuadrar exacto
    if (process.env.EXPECTED_DEBIT) expect(Math.abs((b.get(debit.id) ?? 0) - Number(process.env.EXPECTED_DEBIT))).toBeLessThan(1)
    const big = res.transactions.filter((t) => t.amount > 8e6).map((t) => `${t.date} ${t.type} ${t.concept} ${t.amount} cat=${s.categories.find((c) => c.id === t.category_id)?.name}`)
    console.log(big)
    console.log(res.transactions.filter((t) => t.notes.includes('Karina')).map((t) => `${t.date} ${t.concept} ${t.amount}`))
  })
})
