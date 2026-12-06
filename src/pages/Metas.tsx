import { useMemo, useState } from 'react'
import { PiggyBank, Pencil, Trash2 } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { addMonths, isoToDmy, money, monthLabel, monthOf, pct, todayIso, uid } from '../lib/format'
import type { Goal } from '../lib/types'
import { Button, Card, Empty, Field, IconButton, Input, Modal, PageHeader, Progress } from '../components/ui'
import { DateInput, MoneyInput } from '../components/inputs'
import { TrendLine } from '../components/charts'

/** Proyección mes a mes con interés compuesto mensual equivalente a la tasa anual */
export function projectGoal(g: Pick<Goal, 'saved' | 'monthly_contribution' | 'annual_rate' | 'target'>, maxMonths = 600) {
  const r = Math.pow(1 + (g.annual_rate || 0) / 100, 1 / 12) - 1
  let bal = g.saved
  const series = [bal]
  let months: number | null = bal >= g.target ? 0 : null
  for (let i = 1; i <= maxMonths; i++) {
    bal = bal * (1 + r) + (g.monthly_contribution || 0)
    if (series.length <= 120) series.push(bal)
    if (months == null && bal >= g.target) { months = i; if (i > 120) break }
    if (months != null && series.length > Math.min(months + 3, 120)) break
  }
  return { months, series, monthlyRate: r }
}

export default function Metas() {
  const { db, insert, update, remove } = useData()
  const toast = useToast()
  const [edit, setEdit] = useState<Goal | null>(null)

  return (
    <>
      <PageHeader title="Metas de ahorro" subtitle="Proyección con interés compuesto (como tu hoja de 13% anual con ahorro mensual)."
        actions={<Button variant="primary" onClick={() => setEdit({ id: '', name: '', target: 0, saved: 0, monthly_contribution: 1_000_000, annual_rate: 13, target_date: null })}><PiggyBank className="size-4" /> Nueva meta</Button>} />
      {db.goals.length === 0 ? (
        <Card><Empty icon={<PiggyBank className="size-8" />} title="Aún no tienes metas">Crea una meta (fondo de emergencia, viaje, cuota inicial…) y mira cuándo la alcanzas.</Empty></Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">{db.goals.map((g) => <GoalCard key={g.id} g={g} onEdit={() => setEdit(g)} onDelete={async () => { await remove('goals', [g.id]); toast('Meta eliminada') }} />)}</div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar meta' : 'Nueva meta'}>
        {edit && <GoalForm g={edit} onSave={async (g) => {
          if (g.id) { const { id, ...rest } = g; await update('goals', id, rest) } else await insert('goals', [{ ...g, id: uid() }])
          toast('Meta guardada'); setEdit(null)
        }} />}
      </Modal>
    </>
  )
}

function GoalCard({ g, onEdit, onDelete }: { g: Goal; onEdit: () => void; onDelete: () => void }) {
  const p = useMemo(() => projectGoal(g), [g])
  const now = monthOf(todayIso())
  const reach = p.months != null ? addMonths(now, p.months) : null
  const data = p.series.map((v, i) => ({ label: monthLabel(addMonths(now, i), true), value: v }))
  let needed: number | null = null
  if (g.target_date) {
    const n = Math.max(1, (Number(g.target_date.slice(0, 4)) - Number(now.slice(0, 4))) * 12 + Number(g.target_date.slice(5, 7)) - Number(now.slice(5, 7)))
    const r = p.monthlyRate
    const fvSaved = g.saved * Math.pow(1 + r, n)
    needed = Math.max(0, r ? ((g.target - fvSaved) * r) / (Math.pow(1 + r, n) - 1) : (g.target - g.saved) / n)
  }
  return (
    <Card title={g.name} subtitle={`${money(g.saved)} de ${money(g.target)}`} action={<div className="flex"><IconButton label="Editar" onClick={onEdit}><Pencil className="size-4" /></IconButton><IconButton label="Eliminar" onClick={onDelete}><Trash2 className="size-4" /></IconButton></div>}>
      <Progress value={g.target ? g.saved / g.target : 0} tone="pos" />
      <p className="mt-1 text-xs text-muted">{pct(g.target ? g.saved / g.target : 0)} completado</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-muted">Aporte mensual</dt><dd className="tabular font-medium">{money(g.monthly_contribution)}</dd></div>
        <div><dt className="text-muted">Rentabilidad</dt><dd className="tabular font-medium">{g.annual_rate}% anual</dd></div>
        <div><dt className="text-muted">La alcanzas en</dt><dd className="font-medium">{reach ? `${monthLabel(reach)} (${p.months} meses)` : 'Más de 50 años'}</dd></div>
        {g.target_date && <div><dt className="text-muted">Para llegar al {isoToDmy(g.target_date)}</dt><dd className="tabular font-medium">{money(needed ?? 0)} / mes</dd></div>}
      </dl>
      <div className="mt-4"><TrendLine data={data} name="Saldo proyectado" color="var(--series-3)" height={200} /></div>
    </Card>
  )
}

function GoalForm({ g, onSave }: { g: Goal; onSave: (g: Goal) => Promise<void> }) {
  const [f, setF] = useState(g)
  const set = (p: Partial<Goal>) => setF({ ...f, ...p })
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (f.name.trim() && f.target > 0) void onSave(f) }}>
      <Field label="Nombre"><Input required value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Fondo de emergencia" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Meta"><MoneyInput value={f.target || null} onChange={(v) => set({ target: v ?? 0 })} /></Field>
        <Field label="Ya ahorrado"><MoneyInput value={f.saved || null} onChange={(v) => set({ saved: v ?? 0 })} /></Field>
        <Field label="Aporte mensual"><MoneyInput value={f.monthly_contribution || null} onChange={(v) => set({ monthly_contribution: v ?? 0 })} /></Field>
        <Field label="Rentabilidad anual (%)"><Input inputMode="decimal" value={String(f.annual_rate).replace('.', ',')} onChange={(e) => set({ annual_rate: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
      </div>
      <Field label="Fecha objetivo (opcional)" hint="Calculamos cuánto debes ahorrar al mes para llegar.">
        <DateInput value={f.target_date ?? ''} onChange={(v) => set({ target_date: v })} />
      </Field>
      <Button type="submit" variant="primary">Guardar</Button>
    </form>
  )
}
