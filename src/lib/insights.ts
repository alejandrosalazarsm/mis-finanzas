import { expenseDelta, isExpense, isIncome } from './analytics'
import { addMonths, daysInMonth, money, monthLabel, monthOf, pct, todayIso } from './format'
import type { Budget, Category, CategoryGroup, Transaction } from './types'

export type InsightLevel = 'alerta' | 'aviso' | 'bien' | 'info'
export interface Insight { level: InsightLevel; title: string; detail: string }

export interface InsightInput {
  txs: Transaction[]
  month: string
  categories: Category[]
  groups: CategoryGroup[]
  budgets: Budget[]
  today?: string
  savingsTarget?: number
}

/** Intereses cobrados por la tarjeta (se detectan por el concepto del banco) */
export const isInterest = (concept: string) => /INTERES/i.test(concept.normalize('NFD').replace(/[̀-ͯ]/g, ''))

export function budgetFor(budgets: Budget[], categoryId: string, month: string): number | null {
  const specific = budgets.find((b) => b.category_id === categoryId && b.month === month)
  if (specific) return specific.amount
  const general = budgets.find((b) => b.category_id === categoryId && !b.month)
  return general ? general.amount : null
}

export function generateInsights(inp: InsightInput): Insight[] {
  const { txs, month, categories, groups, budgets } = inp
  const today = inp.today ?? todayIso()
  const target = inp.savingsTarget ?? 0.2
  const out: Insight[] = []
  const cat = new Map(categories.map((c) => [c.id, c]))
  const grp = new Map(groups.map((g) => [g.id, g]))

  const inMonth = (m: string) => txs.filter((t) => monthOf(t.date) === m)
  const cur = inMonth(month)
  const ingresos = cur.filter(isIncome).reduce((s, t) => s + t.amount, 0)
  const gastos = cur.reduce((s, t) => s + expenseDelta(t), 0)

  if (cur.length === 0) {
    return [{ level: 'info', title: 'Sin movimientos en ' + monthLabel(month), detail: 'Registra o importa movimientos para ver recomendaciones.' }]
  }

  // 1. Tasa de ahorro
  if (ingresos > 0) {
    const rate = (ingresos - gastos) / ingresos
    if (rate < 0) out.push({ level: 'alerta', title: `Gastaste más de lo que ganaste (${money(gastos - ingresos)} de diferencia)`, detail: `Ingresos ${money(ingresos)} vs gastos ${money(gastos)}. Revisa las categorías que más crecieron abajo.` })
    else if (rate < target) out.push({ level: 'aviso', title: `Tasa de ahorro de ${pct(rate)}, por debajo de la meta de ${pct(target)}`, detail: `Para llegar a la meta necesitarías gastar ${money(gastos - ingresos * (1 - target))} menos este mes.` })
    else out.push({ level: 'bien', title: `Buen mes: ahorraste el ${pct(rate)} de tus ingresos`, detail: `Ahorro neto de ${money(ingresos - gastos)}. Considera mover ese excedente a una meta de ahorro.` })
  } else {
    out.push({ level: 'info', title: 'No hay ingresos registrados este mes', detail: 'Sin ingresos no se puede calcular la tasa de ahorro.' })
  }

  // 2. Proyección del mes en curso
  if (monthOf(today) === month) {
    const day = +today.slice(8, 10)
    const days = daysInMonth(month)
    if (day < days && day >= 5) {
      const projected = (gastos / day) * days
      const prevGastos = inMonth(addMonths(month, -1)).reduce((s, t) => s + expenseDelta(t), 0)
      const diff = prevGastos > 0 ? projected / prevGastos - 1 : 0
      out.push({
        level: prevGastos > 0 && diff > 0.1 ? 'aviso' : 'info',
        title: `Al ritmo actual cerrarías el mes con ${money(projected)} en gastos`,
        detail: prevGastos > 0 ? `Eso es ${pct(Math.abs(diff))} ${diff >= 0 ? 'más' : 'menos'} que ${monthLabel(addMonths(month, -1))} (${money(prevGastos)}).` : `Llevas ${money(gastos)} en ${day} días.`,
      })
    }
  }

  // 3. Categorías que se dispararon vs promedio de los 3 meses anteriores
  const prevMonths = [1, 2, 3].map((i) => addMonths(month, -i))
  const perCat = (list: Transaction[]) => {
    const m = new Map<string, number>()
    for (const t of list) { const v = expenseDelta(t); if (v && t.category_id) m.set(t.category_id, (m.get(t.category_id) ?? 0) + v) }
    return m
  }
  const curCat = perCat(cur)
  const prevMaps = prevMonths.map((m) => perCat(inMonth(m)))
  const monthsWithData = prevMonths.filter((m) => inMonth(m).length > 0).length
  if (monthsWithData > 0) {
    const spikes: { name: string; now: number; avg: number }[] = []
    const drops: { name: string; now: number; avg: number }[] = []
    const allCats = new Set([...curCat.keys(), ...prevMaps.flatMap((m) => [...m.keys()])])
    for (const id of allCats) {
      const now = curCat.get(id) ?? 0
      const avg = prevMaps.reduce((s, m) => s + (m.get(id) ?? 0), 0) / monthsWithData
      const name = cat.get(id)?.name ?? '—'
      if (avg > 0 && now > avg * 1.3 && now - avg > 100_000) spikes.push({ name, now, avg })
      if (avg > 150_000 && now < avg * 0.7) drops.push({ name, now, avg })
    }
    spikes.sort((a, b) => b.now - b.avg - (a.now - a.avg)).slice(0, 3).forEach((s) =>
      out.push({ level: 'aviso', title: `${s.name} subió ${pct(s.now / s.avg - 1)} frente a tu promedio`, detail: `${money(s.now)} este mes vs ${money(s.avg)} de promedio en los meses anteriores (+${money(s.now - s.avg)}).` }),
    )
    drops.sort((a, b) => b.avg - b.now - (a.avg - a.now)).slice(0, 1).forEach((s) =>
      out.push({ level: 'bien', title: `Bajaste ${s.name} un ${pct(1 - s.now / s.avg)}`, detail: `${money(s.now)} vs ${money(s.avg)} de promedio. ¡Sigue así!` }),
    )
  }

  // 4. Regla 50/30/20
  if (ingresos > 0) {
    let need = 0, want = 0
    for (const t of cur) {
      const v = expenseDelta(t)
      if (!v) continue
      const g = t.category_id ? grp.get(cat.get(t.category_id)?.group_id ?? '') : undefined
      if (g?.class === 'necesidad') need += v
      else want += v
    }
    const n = need / ingresos, w = want / ingresos, s = 1 - n - w
    const ok = n <= 0.55 && w <= 0.35 && s >= 0.15
    out.push({
      level: ok ? 'bien' : 'info',
      title: `Regla 50/30/20: necesidades ${pct(n)} · gustos ${pct(w)} · ahorro ${pct(Math.max(s, 0))}`,
      detail: ok ? 'Tu distribución está dentro de lo recomendado.' : n > 0.55 ? 'Tus gastos fijos/necesarios superan el 50% recomendado; revisa hipoteca, carro y servicios.' : w > 0.35 ? 'Los gastos de estilo de vida superan el 30% recomendado.' : 'El ahorro está por debajo del 20% recomendado.',
    })
  }

  // 5. Gastos hormiga
  const small = cur.filter((t) => isExpense(t) && t.amount < 30_000)
  const smallTotal = small.reduce((s, t) => s + t.amount, 0)
  if (small.length >= 15 && gastos > 0 && smallTotal / gastos > 0.05) {
    out.push({ level: 'aviso', title: `${small.length} gastos hormiga suman ${money(smallTotal)}`, detail: `Compras menores a $ 30.000 representan el ${pct(smallTotal / gastos)} de tus gastos del mes. Son fáciles de recortar.` })
  }

  // 6. Intereses de tarjeta en el año
  const year = month.slice(0, 4)
  const interestYear = txs.filter((t) => t.type === 'gasto' && t.date.startsWith(year) && monthOf(t.date) <= month && isInterest(t.concept)).reduce((s, t) => s + t.amount, 0)
  if (interestYear > 0) {
    out.push({ level: 'alerta', title: `Has pagado ${money(interestYear)} en intereses de tarjeta en ${year}`, detail: 'Pagar el total de la tarjeta antes de la fecha límite evita estos intereses.' })
  }

  // 7. Suscripciones / cobros recurrentes
  const recurring = detectRecurring(txs.filter((t) => monthOf(t.date) <= month), month)
  if (recurring.length) {
    const total = recurring.reduce((s, r) => s + r.amount, 0)
    out.push({ level: 'info', title: `${recurring.length} cobros recurrentes detectados: ${money(total)} al mes`, detail: recurring.slice(0, 6).map((r) => `${r.name} (${money(r.amount)})`).join(', ') + '. ¿Los usas todos?' })
  }

  // 8. Presupuestos
  for (const c of categories) {
    const b = budgetFor(budgets, c.id, month)
    if (!b) continue
    const spent = curCat.get(c.id) ?? 0
    if (spent >= b) out.push({ level: 'alerta', title: `Presupuesto de ${c.name} superado`, detail: `${money(spent)} de ${money(b)} (${pct(spent / b)}).` })
    else if (spent >= b * 0.8) out.push({ level: 'aviso', title: `Vas en el ${pct(spent / b)} del presupuesto de ${c.name}`, detail: `Te quedan ${money(b - spent)} para el resto del mes.` })
  }

  // 9. Sin categoría
  const uncategorized = cur.filter((t) => t.type !== 'pago_tarjeta' && !t.category_id).length
  if (uncategorized > 0) out.push({ level: 'info', title: `${uncategorized} movimientos sin categoría`, detail: 'Categorízalos en Movimientos → "Por categorizar" para que el análisis sea exacto.' })

  const order: Record<InsightLevel, number> = { alerta: 0, aviso: 1, info: 2, bien: 3 }
  return out.sort((a, b) => order[a.level] - order[b.level])
}

/** Detecta conceptos que se cobran en al menos 3 meses distintos con valor parecido (±15%). */
export function detectRecurring(txs: Transaction[], uptoMonth: string): { name: string; amount: number; months: number }[] {
  const from = addMonths(uptoMonth, -5)
  const m = new Map<string, { name: string; byMonth: Map<string, number> }>()
  for (const t of txs) {
    if (!isExpense(t)) continue
    const ym = monthOf(t.date)
    if (ym < from || ym > uptoMonth) continue
    const key = t.concept.trim().toUpperCase()
    let e = m.get(key)
    if (!e) { e = { name: t.concept.trim(), byMonth: new Map() }; m.set(key, e) }
    e.byMonth.set(ym, (e.byMonth.get(ym) ?? 0) + t.amount)
  }
  const out: { name: string; amount: number; months: number }[] = []
  for (const e of m.values()) {
    const vals = [...e.byMonth.values()]
    if (vals.length < 3) continue
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length
    if (vals.every((v) => Math.abs(v - avg) <= avg * 0.15)) out.push({ name: e.name, amount: avg, months: vals.length })
  }
  return out.sort((a, b) => b.amount - a.amount)
}
