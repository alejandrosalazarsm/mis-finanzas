import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { useData } from '../state/DataContext'
import { addMonths, daysInMonth, money, monthLabel, monthOf, monthRange, pct } from '../lib/format'
import { byCategory, byGroup, byWeekday, catMap, cumulativeByDay, filterTx, monthlyTotals, topConcepts } from '../lib/analytics'
import { generateInsights } from '../lib/insights'
import { Badge, Card, PageHeader, Segmented, Select } from '../components/ui'
import { ScopePicker, txInScope, useDefaultMonth, type Scope } from '../components/filters'
import { CumulativeChart, DonutWithTable, IncomeExpenseChart, KpiTile, RankBars, SimpleBars, TrendLine } from '../components/charts'
import { InsightList } from '../components/InsightList'

type PeriodKind = 'mes' | 'trimestre' | 'anio' | 'rango'
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

export default function Analisis() {
  const { db } = useData()
  const cats = useMemo(() => catMap(db.categories), [db.categories])
  const def = useDefaultMonth(db.transactions)
  const [kind, setKind] = useState<PeriodKind>('mes')
  const [month, setMonth] = useState(def)
  const [rangeFrom, setRangeFrom] = useState(addMonths(def, -5))
  const [rangeTo, setRangeTo] = useState(def)
  const [scope, setScope] = useState<Scope>('todas')
  const [groupId, setGroupId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)

  const allMonths = useMemo(() => {
    const s = new Set(db.transactions.map((t) => monthOf(t.date)))
    s.add(def)
    return [...s].sort().reverse()
  }, [db.transactions, def])
  const years = [...new Set(allMonths.map((m) => m.slice(0, 4)))]

  const [from, to] = useMemo((): [string, string] => {
    if (kind === 'mes') return [month, month]
    if (kind === 'trimestre') {
      const [y, m] = month.split('-').map(Number)
      const q0 = Math.floor((m - 1) / 3) * 3 + 1
      return [`${y}-${String(q0).padStart(2, '0')}`, `${y}-${String(q0 + 2).padStart(2, '0')}`]
    }
    if (kind === 'anio') return [`${month.slice(0, 4)}-01`, `${month.slice(0, 4)}-12`]
    return rangeFrom <= rangeTo ? [rangeFrom, rangeTo] : [rangeTo, rangeFrom]
  }, [kind, month, rangeFrom, rangeTo])

  const scoped = useMemo(() => txInScope(db.transactions, db.accounts, scope), [db.transactions, db.accounts, scope])
  const filter = { groupIds: groupId ? [groupId] : [], categoryIds: categoryId ? [categoryId] : [] }
  const periodTx = useMemo(() => filterTx(scoped, { fromMonth: from, toMonth: to, ...filter }, cats), [scoped, from, to, groupId, categoryId, cats]) // eslint-disable-line react-hooks/exhaustive-deps
  const months = monthRange(from, to)
  // Para tendencias, mínimo 6 meses de contexto
  const trendMonths = months.length >= 6 ? months : monthRange(addMonths(to, -5), to)
  const trendTx = useMemo(() => filterTx(scoped, { fromMonth: trendMonths[0], toMonth: to, ...filter }, cats), [scoped, trendMonths[0], to, groupId, categoryId, cats]) // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => monthlyTotals(periodTx, months), [periodTx, months.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const ing = totals.reduce((s, m) => s + m.ingresos, 0)
  const gas = totals.reduce((s, m) => s + m.gastos, 0)
  const trendTotals = useMemo(() => monthlyTotals(trendTx, trendMonths).map((m) => ({ ...m, label: monthLabel(m.month, true) })), [trendTx, trendMonths.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const groupSlices = useMemo(() => byGroup(periodTx, cats, db.category_groups, 'gasto'), [periodTx, cats, db.category_groups])
  const catSlices = useMemo(() => byCategory(periodTx, cats, 'gasto'), [periodTx, cats])
  const incomeSlices = useMemo(() => byCategory(periodTx, cats, 'ingreso'), [periodTx, cats])
  const top = useMemo(() => topConcepts(periodTx, 10), [periodTx])
  const weekday = useMemo(() => byWeekday(periodTx).map((w, i) => ({ label: WEEKDAYS[i], value: w.total })), [periodTx])

  const cumData = useMemo(() => {
    const days = daysInMonth(to)
    const prev = addMonths(to, -1)
    const cur = cumulativeByDay(trendTx, to, days)
    const old = cumulativeByDay(filterTx(scoped, { fromMonth: prev, toMonth: prev, ...filter }, cats), prev, daysInMonth(prev))
    const today = new Date()
    const isCurrent = monthOf(today.toISOString()) === to
    return Array.from({ length: days }, (_, i) => ({ day: i + 1, actual: isCurrent && i + 1 > today.getDate() ? null : cur[i], anterior: old[Math.min(i, old.length - 1)] }))
  }, [trendTx, scoped, to, cats, groupId, categoryId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Tabla resumen por categoría con promedio de los 3 meses previos al período
  const summary = useMemo(() => {
    const before = filterTx(scoped, { fromMonth: addMonths(from, -3), toMonth: addMonths(from, -1), ...filter }, cats)
    const prevBy = new Map(byCategory(before, cats, 'gasto').map((s) => [s.id, s.value / 3]))
    return catSlices.map((s) => {
      const avgMonth = s.value / months.length
      const prevAvg = prevBy.get(s.id) ?? 0
      return { ...s, avgMonth, share: gas ? s.value / gas : 0, vsPrev: prevAvg ? avgMonth / prevAvg - 1 : null }
    })
  }, [catSlices, scoped, from, months.length, gas, cats]) // eslint-disable-line react-hooks/exhaustive-deps

  const insights = useMemo(() => generateInsights({ txs: scoped, month: to, categories: db.categories, groups: db.category_groups, budgets: db.budgets }), [scoped, to, db.categories, db.category_groups, db.budgets])

  const selName = categoryId ? cats.get(categoryId)?.name : groupId ? db.category_groups.find((g) => g.id === groupId)?.name : null
  const periodLabel = from === to ? monthLabel(from) : `${monthLabel(from)} – ${monthLabel(to)}`
  const trendSeries = trendTotals.map((m) => ({ label: m.label, value: m.gastos }))

  return (
    <>
      <PageHeader title="Análisis" subtitle={periodLabel} />

      <Card className="mb-6">
        <div className="flex flex-wrap items-end gap-3">
          <Segmented value={kind} onChange={setKind} options={[{ value: 'mes', label: 'Mes' }, { value: 'trimestre', label: 'Trimestre' }, { value: 'anio', label: 'Año' }, { value: 'rango', label: 'Rango' }]} />
          {kind === 'rango' ? (
            <>
              <Select className="w-44" aria-label="Desde" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)}>{allMonths.map((m) => <option key={m} value={m}>Desde {monthLabel(m)}</option>)}</Select>
              <Select className="w-44" aria-label="Hasta" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)}>{allMonths.map((m) => <option key={m} value={m}>Hasta {monthLabel(m)}</option>)}</Select>
            </>
          ) : kind === 'anio' ? (
            <Select className="w-32" aria-label="Año" value={month.slice(0, 4)} onChange={(e) => setMonth(`${e.target.value}-12`)}>{years.map((y) => <option key={y}>{y}</option>)}</Select>
          ) : (
            <Select className="w-48" aria-label="Mes" value={month} onChange={(e) => setMonth(e.target.value)}>{allMonths.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
          )}
          <ScopePicker value={scope} onChange={setScope} />
          <Select className="w-52" aria-label="Grupo" value={groupId ?? ''} onChange={(e) => { setGroupId(e.target.value || null); setCategoryId(null) }}>
            <option value="">Todos los grupos</option>
            {db.category_groups.slice().sort((a, b) => a.sort - b.sort).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
          <Select className="w-52" aria-label="Categoría" value={categoryId ?? ''} onChange={(e) => setCategoryId(e.target.value || null)}>
            <option value="">Todas las categorías</option>
            {db.categories.filter((c) => !groupId || c.group_id === groupId).sort((a, b) => a.name.localeCompare(b.name, 'es')).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        {selName && (
          <div className="mt-3"><Badge tone="brand">Filtrando: {selName} <button aria-label="Quitar filtro" onClick={() => { setGroupId(null); setCategoryId(null) }}><X className="size-3" /></button></Badge></div>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Ingresos" value={money(ing)} hint={months.length > 1 ? `${money(ing / months.length)} / mes` : undefined} />
        <KpiTile label="Gastos" value={money(gas)} hint={months.length > 1 ? `${money(gas / months.length)} / mes` : undefined} />
        <KpiTile label="Ahorro neto" value={money(ing - gas)} hint={ing ? `${pct((ing - gas) / ing)} de los ingresos` : undefined} />
        <KpiTile label="Movimientos" value={String(periodTx.filter((t) => t.type !== 'pago_tarjeta').length)} hint={periodTx.length ? `Gasto promedio ${money(gas / Math.max(1, periodTx.filter((t) => t.type === 'gasto').length))}` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Ingresos vs gastos por mes" subtitle={`${monthLabel(trendMonths[0])} – ${monthLabel(to)}`}>
          <IncomeExpenseChart data={trendTotals} />
        </Card>
        <Card title={selName ? `Tendencia de ${selName}` : 'Tendencia del gasto total'} subtitle="Gasto mensual">
          <TrendLine data={trendSeries} name="Gasto" color="var(--series-2)" />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Gastos por grupo" subtitle="Toca un grupo para filtrar">
          <DonutWithTable data={groupSlices} onSelect={(id) => { if (id !== 'sin') { setGroupId(id); setCategoryId(null) } }} />
        </Card>
        <Card title="Gastos por categoría" subtitle="Toca una categoría para ver su tendencia">
          <DonutWithTable data={catSlices} onSelect={(id) => { if (id !== 'sin') setCategoryId(id) }} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Gasto acumulado del mes" subtitle={`${monthLabel(to)} vs ${monthLabel(addMonths(to, -1))}`}>
          <CumulativeChart data={cumData} curLabel={monthLabel(to, true)} prevLabel={monthLabel(addMonths(to, -1), true)} />
        </Card>
        <Card title="Gasto por día de la semana" subtitle={periodLabel}>
          <SimpleBars data={weekday} name="Gasto" />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Top 10 conceptos / comercios" subtitle="Dónde se va más dinero (valor · número de compras)">
          <RankBars data={top} color="var(--series-2)" />
        </Card>
        <Card title="Ingresos por categoría" subtitle={periodLabel}>
          <DonutWithTable data={incomeSlices} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="Resumen por categoría" subtitle="Promedio mensual y comparación con los 3 meses anteriores al período">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-muted">
                <tr><th className="py-2 pr-2">Categoría</th><th className="px-2 py-2 text-right">Total</th><th className="px-2 py-2 text-right">Prom./mes</th><th className="px-2 py-2 text-right">% del gasto</th><th className="py-2 pl-2 text-right">vs antes</th></tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {summary.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-2">
                      <Link to={`/movimientos?categoria=${s.id}${from === to ? `&mes=${from}` : ''}`} className="inline-flex items-center gap-2 hover:underline">
                        <span className="size-2 rounded-full" style={{ background: s.color }} />{s.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-right">{money(s.value)}</td>
                    <td className="px-2 py-2 text-right text-ink-2">{money(s.avgMonth)}</td>
                    <td className="px-2 py-2 text-right text-ink-2">{pct(s.share, 1)}</td>
                    <td className={'py-2 pl-2 text-right ' + (s.vsPrev == null ? 'text-muted' : s.vsPrev > 0.1 ? 'text-neg' : s.vsPrev < -0.1 ? 'text-pos' : 'text-ink-2')}>
                      {s.vsPrev == null ? '—' : `${s.vsPrev > 0 ? '▲' : '▼'} ${pct(Math.abs(s.vsPrev))}`}
                    </td>
                  </tr>
                ))}
                {!summary.length && <tr><td colSpan={5} className="py-6 text-center text-muted">Sin gastos en este período</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Recomendaciones" subtitle={`Basadas en ${monthLabel(to)}${scope !== 'todas' ? ` · solo ${scope === 'debito' ? 'débito' : 'crédito'}` : ''}`}>
          <InsightList items={insights} />
        </Card>
      </div>
    </>
  )
}
