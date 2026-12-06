import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Upload } from 'lucide-react'
import { useData } from '../state/DataContext'
import { addMonths, isoToDmy, money, monthLabel, monthOf, monthRange, pct } from '../lib/format'
import { balances, byGroup, catMap, expenseDelta, monthlyTotals } from '../lib/analytics'
import { budgetFor, generateInsights } from '../lib/insights'
import { Card, Empty, PageHeader, Progress, Button } from '../components/ui'
import { MonthNav, useDefaultMonth } from '../components/filters'
import { IncomeExpenseChart, KpiTile, RankBars } from '../components/charts'
import { InsightList } from '../components/InsightList'
import { TxAmount } from './Movimientos'

export default function Dashboard() {
  const { db } = useData()
  const def = useDefaultMonth(db.transactions)
  const [month, setMonth] = useState(def)
  const cats = useMemo(() => catMap(db.categories), [db.categories])

  const [cur, prev] = useMemo(() => monthlyTotals(db.transactions, [month, addMonths(month, -1)]), [db.transactions, month])
  const last6 = useMemo(() => monthlyTotals(db.transactions, monthRange(addMonths(month, -5), month)).map((m) => ({ ...m, label: monthLabel(m.month, true) })), [db.transactions, month])
  const endOfMonth = `${month}-31`
  const bal = useMemo(() => balances(db.accounts, db.transactions, endOfMonth), [db.accounts, db.transactions, endOfMonth])
  const debit = db.accounts.filter((a) => a.kind === 'debito')
  const credit = db.accounts.filter((a) => a.kind === 'credito')
  const debitBal = debit.reduce((s, a) => s + (bal.get(a.id) ?? 0), 0)
  const creditDebt = credit.reduce((s, a) => s + (bal.get(a.id) ?? 0), 0)
  const creditLimit = credit.reduce((s, a) => s + (a.credit_limit ?? 0), 0)

  const monthTx = useMemo(() => db.transactions.filter((t) => monthOf(t.date) === month), [db.transactions, month])
  const groupSlices = useMemo(() => byGroup(monthTx, cats, db.category_groups, 'gasto'), [monthTx, cats, db.category_groups])
  const insights = useMemo(() => generateInsights({ txs: db.transactions, month, categories: db.categories, groups: db.category_groups, budgets: db.budgets }), [db, month])

  const budgetRows = useMemo(() => db.categories.map((c) => {
    const b = budgetFor(db.budgets, c.id, month)
    if (!b) return null
    const spent = monthTx.filter((t) => t.category_id === c.id).reduce((s, t) => s + expenseDelta(t), 0)
    return { c, b, spent }
  }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.spent / b.b - a.spent / a.b).slice(0, 5), [db.categories, db.budgets, monthTx, month])

  const delta = (a: number, b: number) => (b ? a / b - 1 : null)

  if (!db.transactions.length) {
    return (
      <>
        <PageHeader title="Inicio" />
        <Card>
          <Empty icon={<Upload className="size-8" />} title="Aún no tienes movimientos">
            Registra tu primer movimiento con el botón <b>Nuevo movimiento</b>, o importa tu Excel de 2026 desde{' '}
            <Link to="/configuracion" className="text-brand underline">Configuración → Importar Excel</Link>.
          </Empty>
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Inicio" subtitle={`Resumen de ${monthLabel(month).toLowerCase()}`} actions={<MonthNav value={month} onChange={setMonth} />} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Ingresos" value={money(cur.ingresos)} delta={delta(cur.ingresos, prev.ingresos)} />
        <KpiTile label="Gastos" value={money(cur.gastos)} delta={delta(cur.gastos, prev.gastos)} deltaGoodWhenUp={false} />
        <KpiTile label="Ahorro neto" value={money(cur.neto)} hint={cur.ingresos ? `${pct(cur.tasaAhorro)} de tus ingresos` : undefined} />
        <KpiTile label="Tasa de ahorro" value={cur.ingresos ? pct(cur.tasaAhorro) : '—'} hint="Meta recomendada: 20%" />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Link to="/debito" className="rounded-2xl border border-line bg-surface p-4 hover:bg-surface-2/60">
          <p className="text-sm text-muted">Saldo en débito al cierre del mes</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{money(debitBal)}</p>
        </Link>
        <Link to="/tarjeta" className="rounded-2xl border border-line bg-surface p-4 hover:bg-surface-2/60">
          <p className="text-sm text-muted">Deuda tarjeta de crédito</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{money(creditDebt)}</p>
          {creditLimit > 0 && <div className="mt-2 grid gap-1"><Progress value={creditDebt / creditLimit} /><span className="text-xs text-muted">{pct(creditDebt / creditLimit)} del cupo de {money(creditLimit)}</span></div>}
        </Link>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="Ingresos vs gastos" subtitle="Últimos 6 meses">
          <IncomeExpenseChart data={last6} />
        </Card>
        <Card className="lg:col-span-2" title="Gastos por grupo" subtitle={monthLabel(month)}>
          <RankBars data={groupSlices.map((g) => ({ name: g.name, value: g.value, count: g.count }))} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="Recomendaciones" action={<Link to="/analisis" className="flex items-center gap-1 text-sm text-brand">Ver análisis <ArrowRight className="size-4" /></Link>}>
          <InsightList items={insights} limit={5} />
        </Card>
        <div className="grid content-start gap-6 lg:col-span-2">
          <Card title="Presupuestos" action={<Link to="/presupuestos" className="text-sm text-brand">Gestionar</Link>}>
            {budgetRows.length ? (
              <ul className="grid gap-3">
                {budgetRows.map(({ c, b, spent }) => (
                  <li key={c.id} className="grid gap-1">
                    <div className="flex justify-between text-sm"><span>{c.name}</span><span className="tabular text-ink-2">{money(spent)} / {money(b)}</span></div>
                    <Progress value={spent / b} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Aún no tienes presupuestos. <Link to="/presupuestos" className="text-brand underline">Crea uno</Link>.</p>}
          </Card>
          <Card title="Últimos movimientos" action={<Link to="/movimientos"><Button size="sm" variant="ghost">Ver todos</Button></Link>}>
            <ul className="divide-y divide-line">
              {db.transactions.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate">{t.concept}</p>
                    <p className="text-xs text-muted">{isoToDmy(t.date)} · {t.category_id ? cats.get(t.category_id)?.name : t.type === 'pago_tarjeta' ? 'Pago tarjeta' : 'Sin categoría'}</p>
                  </div>
                  <TxAmount tx={t} />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  )
}
