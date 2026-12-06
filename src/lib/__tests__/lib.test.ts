import { describe, expect, it } from 'vitest'
import { dmyToIso, isoToDmy, money, moneyText, parseAmount, typedMoney } from '../format'
import { learnFrom, looksLikeCardPayment, matchRule, normalizeConcept } from '../rules'
import { buildSeed } from '../seed'
import { parseFinanzasSheet } from '../importExcel'
import { buildBankRows, similar } from '../importBank'
import { balances, byCategory, catMap, debitEffect, monthlyTotals, setExpenseCategories } from '../analytics'
import { detectRecurring, generateInsights } from '../insights'
import type { Account, BankMapping, Transaction } from '../types'

let n = 0
const id = () => `id-${++n}`
const seed = buildSeed(id)
const cat = (name: string) => seed.categories.find((c) => c.name === name)!.id
const debit = seed.accounts[0]
const credit = seed.accounts[1]
const tx = (p: Partial<Transaction>): Transaction => ({
  id: id(), date: '2026-10-01', concept: 'x', type: 'gasto', category_id: null, account_id: debit.id, from_account_id: null,
  amount: 1000, notes: '', tags: [], source: 'manual', category_suggested: false, created_at: '', ...p,
})
const decode = (v: unknown) => {
  if (typeof v !== 'string') return null
  const [y, m, d] = v.split('-').map(Number)
  return { y, m, d }
}

describe('format', () => {
  it('convierte fechas dd/mm/aaaa', () => {
    expect(dmyToIso('05/11/2026')).toBe('2026-11-05')
    expect(dmyToIso('31/02/2026')).toBeNull()
    expect(dmyToIso('5/1/26')).toBe('2026-01-05')
    expect(isoToDmy('2026-11-05')).toBe('05/11/2026')
  })
  it('lee montos en formatos colombianos y de bancos', () => {
    expect(parseAmount('1.234.567')).toBe(1234567)
    expect(parseAmount('$ 1.234.567,50')).toBe(1234567.5)
    expect(parseAmount('-45000.00')).toBe(-45000)
    expect(parseAmount('1,234.00')).toBe(1234)
    expect(parseAmount('(12.000)')).toBe(-12000)
    expect(parseAmount('45.000')).toBe(45000)
    expect(parseAmount('')).toBeNull()
  })
  it('formatea pesos', () => {
    expect(money(1234567)).toMatch(/1\.234\.567$/)
    expect(money(1234567.5)).toMatch(/1\.234\.567,50$/)
  })
  it('acepta decimales al escribir valores', () => {
    expect(typedMoney('45000')).toEqual({ text: '45.000', value: 45000 })
    expect(typedMoney('45.000,')).toEqual({ text: '45.000,', value: 45000 })
    expect(typedMoney('45.000,5')).toEqual({ text: '45.000,5', value: 45000.5 })
    expect(typedMoney('45.000,505')).toEqual({ text: '45.000,50', value: 45000.5 })
    expect(typedMoney('45000.')).toEqual({ text: '45.000,', value: 45000 })
    expect(typedMoney('45000.25')).toEqual({ text: '45.000,25', value: 45000.25 })
    expect(typedMoney('1.234.5678')).toEqual({ text: '12.345.678', value: 12345678 }) // puntos de miles, no decimales
    expect(typedMoney(',5')).toEqual({ text: '0,5', value: 0.5 })
    expect(typedMoney('')).toEqual({ text: '', value: null })
    expect(moneyText(3609.5)).toBe('3.609,5')
    expect(moneyText(1095271)).toBe('1.095.271')
  })
})

describe('reglas de categorización', () => {
  it('normaliza conceptos', () => {
    expect(normalizeConcept('Éxito  Wow del Este #1234')).toBe('EXITO WOW DEL ESTE')
  })
  it('coincide por palabra completa, no por fragmento', () => {
    expect(matchRule('D1 Amsterdam', seed.rules)?.rule.category_id).toBe(cat('Mercado'))
    expect(matchRule('Paraguas', seed.rules)).toBeNull() // "ARA" no debe coincidir dentro de PARAGUAS
    expect(matchRule('PAGO ELECTRONICO FLYPASS', seed.rules)?.rule.category_id).toBe(cat('Peaje'))
  })
  it('detecta pagos de tarjeta', () => {
    expect(looksLikeCardPayment('Abono T.C.')).toBe(true)
    expect(looksLikeCardPayment('Pago T.C.')).toBe(true)
    expect(looksLikeCardPayment('ABONO SUCURSAL VIRTUAL')).toBe(true)
    expect(looksLikeCardPayment('Pago crédito carro')).toBe(false)
  })
  it('aprende de una corrección y la aplica al siguiente movimiento', () => {
    const t = tx({ concept: 'Percimon del Este', category_id: cat('Ocio') })
    const res = learnFrom(t, seed.rules, id)!
    expect(res.isNew).toBe(true)
    const rules = [...seed.rules, res.rule]
    expect(matchRule('PERCIMON DEL ESTE', rules)?.rule.category_id).toBe(cat('Ocio'))
  })
})

describe('importador del Excel', () => {
  const rows: unknown[][] = []
  const r = (cells: Record<number, unknown>) => { const a: unknown[] = []; for (const [k, v] of Object.entries(cells)) a[+k] = v; rows.push(a) }
  r({ 1: 'DICIEMBRE 2025', 8: 'DICIEMBRE 2025' })
  r({ 1: '2025-12-20', 2: 'Algo', 5: 100, 6: 500000, 8: '2025-12-20', 9: 'Algo', 11: 100, 13: 2000000 })
  r({ 1: 'OCTUBRE 2026', 8: 'OCTUBRE 2026' })
  r({ 1: '2026-10-05', 2: 'Salario', 3: 'Salario', 4: 4776817, 8: '2026-02-10', 9: 'SURAMERICANA SEGUROS', 11: 1095271 }) // fecha T.C. invertida
  r({ 1: '2026-10-05', 2: 'Pago T.C.', 5: 2509775, 8: '2026-10-05', 9: 'ABONO SUCURSAL VIRTUAL', 12: 2509775 })
  r({ 1: '2026-10-06', 2: 'Guardería Polo', 3: 'Polo', 5: 171000, 8: '2026-10-07', 9: 'Abono de Karina', 12: 772000 })
  r({ 1: '2026-10-08', 2: 'D1 Amsterdam', 5: 13990, 8: '2026-10-08', 9: 'EXITO WOW', 10: 'Comida - Otros gastos', 11: 53187 })

  const res = parseFinanzasSheet(rows, { year: 2026, debitId: debit.id, creditId: credit.id, categories: seed.categories, rules: seed.rules, existing: [], makeId: id, decodeDate: decode, nowIso: '' })

  it('toma saldos iniciales del bloque anterior', () => {
    expect(res.initialDebit).toBe(500000)
    expect(res.initialCredit).toBe(2000000)
  })
  it('corrige fechas con día y mes invertidos', () => {
    expect(res.transactions.find((t) => t.concept.startsWith('SURAMERICANA'))?.date).toBe('2026-10-02')
    expect(res.stats.fechasCorregidas).toBe(1)
  })
  it('convierte pagos de tarjeta y no los duplica', () => {
    const pays = res.transactions.filter((t) => t.type === 'pago_tarjeta')
    expect(pays).toHaveLength(2) // el del débito + el abono de otra persona
    expect(pays.find((p) => p.from_account_id === debit.id)?.account_id).toBe(credit.id)
    expect(pays.find((p) => p.from_account_id === null)?.amount).toBe(772000)
    expect(res.stats.pagosEmparejados).toBe(1)
  })
  it('mapea categorías antiguas y sugiere las faltantes', () => {
    expect(res.transactions.find((t) => t.concept === 'EXITO WOW')?.category_id).toBe(cat('Comida'))
    const d1 = res.transactions.find((t) => t.concept === 'D1 Amsterdam')!
    expect(d1.category_id).toBe(cat('Mercado'))
    expect(d1.category_suggested).toBe(true)
  })
  it('calcula saldos sin contar el pago como gasto', () => {
    const accs: Account[] = [{ ...debit, initial_balance: 500000 }, { ...credit, initial_balance: 2000000 }]
    const b = balances(accs, res.transactions)
    expect(b.get(debit.id)).toBe(500000 + 4776817 - 2509775 - 171000 - 13990)
    expect(b.get(credit.id)).toBe(2000000 + 1095271 + 53187 - 2509775 - 772000)
    const [m] = monthlyTotals(res.transactions, ['2026-10'])
    expect(m.gastos).toBe(171000 + 13990 + 1095271 + 53187)
  })
  it('el saldo fila a fila del débito llega al mismo saldo final', () => {
    const accs: Account[] = [{ ...debit, initial_balance: 500000 }, { ...credit, initial_balance: 2000000 }]
    const running = res.transactions.reduce((b, t) => b + debitEffect(t, debit.id), 500000)
    expect(running).toBe(balances(accs, res.transactions).get(debit.id))
  })
  it('no reimporta lo que ya existe', () => {
    const again = parseFinanzasSheet(rows, { year: 2026, debitId: debit.id, creditId: credit.id, categories: seed.categories, rules: seed.rules, existing: res.transactions, makeId: id, decodeDate: decode, nowIso: '' })
    expect(again.transactions).toHaveLength(0)
  })
})

describe('importador de extractos', () => {
  const map: BankMapping = { headerRow: 0, dateCol: 0, conceptCol: 1, amountMode: 'single', amountCol: 2, debitCol: 0, creditCol: 0, dateFormat: 'dmy', chargesNegative: true }
  const rows = [['Fecha', 'Descripción', 'Valor'], ['03/11/2026', 'COMPRA D1 AMSTERDAM', '-24.640'], ['04/11/2026', 'PAGO NOMINA', '4.787.666,16'], ['05/11/2026', 'ABONO T.C.', '-600000']]
  it('arma filas, tipos y categorías', () => {
    const out = buildBankRows(rows, map, debit, { categories: seed.categories, rules: seed.rules, existing: [], decode })
    expect(out.map((o) => o.type)).toEqual(['gasto', 'ingreso', 'pago_tarjeta'])
    expect(out[0].category_id).toBe(cat('Mercado'))
    expect(out[1].amount).toBeCloseTo(4787666.16)
  })
  it('marca duplicados al importar dos veces', () => {
    const existing = [tx({ date: '2026-11-03', concept: 'COMPRA D1 AMSTERDAM', amount: 24640 }), tx({ date: '2026-11-04', concept: 'Abono', type: 'pago_tarjeta', account_id: credit.id, from_account_id: debit.id, amount: 600000 })]
    const out = buildBankRows(rows, map, debit, { categories: seed.categories, rules: seed.rules, existing, decode })
    expect(out.map((o) => o.duplicate)).toEqual([true, false, true])
  })
  it('compara conceptos parecidos', () => {
    expect(similar('D1 AMSTERDAM', 'COMPRA D1 AMSTERDAM')).toBe(true)
    expect(similar('SPOTIFY', 'NETFLIX')).toBe(false)
  })
})

describe('reembolsos', () => {
  setExpenseCategories(seed.categories.filter((c) => c.kind === 'gasto').map((c) => c.id))
  const cena = tx({ date: '2026-11-10', concept: 'Cena amigos', amount: 300_000, category_id: cat('Comida'), account_id: credit.id })
  const devuelven = tx({ date: '2026-11-11', concept: 'Transferencia amigos', type: 'ingreso', amount: 200_000, category_id: cat('Comida'), account_id: debit.id })
  const salario = tx({ date: '2026-11-01', type: 'ingreso', amount: 5_000_000, category_id: cat('Salario') })
  it('resta del gasto de la categoría y no cuenta como ingreso', () => {
    const [m] = monthlyTotals([cena, devuelven, salario], ['2026-11'])
    expect(m.gastos).toBe(100_000)
    expect(m.ingresos).toBe(5_000_000)
    expect(byCategory([cena, devuelven], catMap(seed.categories), 'gasto')[0].value).toBe(100_000)
    expect(byCategory([cena, devuelven, salario], catMap(seed.categories), 'ingreso').map((s) => s.name)).toEqual(['Salario'])
  })
  it('mueve el dinero como en el banco', () => {
    const b = balances([debit, credit], [cena, devuelven])
    expect(b.get(credit.id)).toBe(300_000) // la tarjeta debe la cena completa
    expect(b.get(debit.id)).toBe(200_000) // el débito recibe la transferencia
  })
})

describe('recomendaciones', () => {
  const txs: Transaction[] = []
  for (const m of ['07', '08', '09', '10']) {
    txs.push(tx({ date: `2026-${m}-01`, type: 'ingreso', amount: 5_000_000, category_id: cat('Salario') }))
    txs.push(tx({ date: `2026-${m}-02`, concept: 'Spotify', amount: 10_100, category_id: cat('Suscripciones') }))
    txs.push(tx({ date: `2026-${m}-03`, concept: 'Uber', amount: m === '10' ? 900_000 : 300_000, category_id: cat('Uber') }))
  }
  it('detecta cobros recurrentes', () => {
    expect(detectRecurring(txs, '2026-10').map((r) => r.name)).toContain('Spotify')
  })
  it('avisa cuando una categoría se dispara', () => {
    const ins = generateInsights({ txs, month: '2026-10', categories: seed.categories, groups: seed.groups, budgets: [], today: '2026-12-01' })
    expect(ins.some((i) => i.title.startsWith('Uber subió'))).toBe(true)
    expect(ins.some((i) => i.level === 'bien' && i.title.includes('ahorraste'))).toBe(true)
  })
})
