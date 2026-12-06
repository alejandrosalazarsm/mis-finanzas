import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { addMonths, money, monthLabel, monthOf, pct, uid } from '../lib/format'
import { budgetFor } from '../lib/insights'
import { expenseDelta } from '../lib/analytics'
import { Button, Card, Field, IconButton, PageHeader, Progress, Segmented } from '../components/ui'
import { CategorySelect, MoneyInput } from '../components/inputs'
import { MonthNav, useDefaultMonth } from '../components/filters'

export default function Presupuestos() {
  const { db, insert, update, remove } = useData()
  const toast = useToast()
  const def = useDefaultMonth(db.transactions)
  const [month, setMonth] = useState(def)
  const [catId, setCatId] = useState<string | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [scope, setScope] = useState<'siempre' | 'mes'>('siempre')

  const spentBy = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of db.transactions) if (t.category_id && monthOf(t.date) === month && expenseDelta(t)) m.set(t.category_id, (m.get(t.category_id) ?? 0) + expenseDelta(t))
    return m
  }, [db.transactions, month])

  // Promedio de los últimos 3 meses, como referencia para fijar presupuestos
  const avgBy = useMemo(() => {
    const ms = [1, 2, 3].map((i) => addMonths(month, -i))
    const m = new Map<string, number>()
    for (const t of db.transactions) if (t.category_id && ms.includes(monthOf(t.date)) && expenseDelta(t)) m.set(t.category_id, (m.get(t.category_id) ?? 0) + expenseDelta(t) / 3)
    return m
  }, [db.transactions, month])

  const rows = db.categories.filter((c) => c.kind === 'gasto').map((c) => ({ c, b: budgetFor(db.budgets, c.id, month), spent: spentBy.get(c.id) ?? 0 })).filter((r) => r.b != null)
  const totalB = rows.reduce((s, r) => s + (r.b ?? 0), 0)
  const totalS = rows.reduce((s, r) => s + r.spent, 0)

  async function save() {
    if (!catId || !amount) return toast('Elige una categoría y un valor', 'info')
    const m = scope === 'mes' ? month : null
    const existing = db.budgets.find((b) => b.category_id === catId && b.month === m)
    if (existing) await update('budgets', existing.id, { amount })
    else await insert('budgets', [{ id: uid(), category_id: catId, month: m, amount }])
    toast('Presupuesto guardado')
    setCatId(null); setAmount(null)
  }

  return (
    <>
      <PageHeader title="Presupuestos" subtitle="Define cuánto quieres gastar por categoría. Te avisamos al 80% y al 100%." actions={<MonthNav value={month} onChange={setMonth} />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Agregar o cambiar presupuesto" className="h-fit">
          <div className="grid gap-4">
            <Field label="Categoría"><CategorySelect value={catId} onChange={(id) => { setCatId(id); if (id && avgBy.get(id) && !amount) setAmount(Math.round((avgBy.get(id) ?? 0) / 1000) * 1000) }} kind="gasto" categories={db.categories} groups={db.category_groups} allowEmpty emptyLabel="Elegir…" /></Field>
            <Field label="Valor mensual" hint={catId && avgBy.get(catId) ? `Tu promedio de los últimos 3 meses: ${money(avgBy.get(catId)!)}` : undefined}><MoneyInput value={amount} onChange={setAmount} /></Field>
            <Field label="Aplica a">
              <Segmented value={scope} onChange={setScope} options={[{ value: 'siempre', label: 'Todos los meses' }, { value: 'mes', label: `Solo ${monthLabel(month)}` }]} />
            </Field>
            <Button variant="primary" onClick={() => void save()}>Guardar</Button>
          </div>
        </Card>
        <Card className="lg:col-span-2" title={`${monthLabel(month)}`} subtitle={rows.length ? `${money(totalS)} gastados de ${money(totalB)} presupuestados (${pct(totalB ? totalS / totalB : 0)})` : undefined}>
          {rows.length ? (
            <ul className="grid gap-4">
              {rows.sort((a, b) => b.spent / (b.b || 1) - a.spent / (a.b || 1)).map(({ c, b, spent }) => {
                const own = db.budgets.find((x) => x.category_id === c.id && x.month === month) ?? db.budgets.find((x) => x.category_id === c.id && !x.month)
                const ratio = spent / (b || 1)
                return (
                  <li key={c.id} className="grid gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: c.color }} />{c.name}{own?.month && <span className="text-xs text-muted">(solo este mes)</span>}</span>
                      <span className="flex items-center gap-2">
                        <span className="tabular text-ink-2">{money(spent)} / {money(b!)}</span>
                        <IconButton label="Eliminar presupuesto" onClick={() => own && void remove('budgets', [own.id])}><Trash2 className="size-4" /></IconButton>
                      </span>
                    </div>
                    <Progress value={ratio} />
                    <span className={'text-xs ' + (ratio >= 1 ? 'text-neg' : ratio >= 0.8 ? 'text-warn' : 'text-muted')}>
                      {ratio >= 1 ? `Superado por ${money(spent - b!)}` : `Quedan ${money(b! - spent)} · ${pct(ratio)} usado`}
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : <p className="text-sm text-muted">Aún no hay presupuestos. Empieza por las categorías donde más gastas (Comida, Mercado, Uber).</p>}
        </Card>
      </div>
    </>
  )
}
