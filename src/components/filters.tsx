import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import { addMonths, monthLabel, monthOf, todayIso } from '../lib/format'
import type { Account, Transaction } from '../lib/types'
import { IconButton, Segmented } from './ui'

export function MonthNav({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
      <IconButton label="Mes anterior" onClick={() => onChange(addMonths(value, -1))}><ChevronLeft className="size-4" /></IconButton>
      <input type="month" aria-label="Mes" value={value} onChange={(e) => e.target.value && onChange(e.target.value)}
        className="sr-only" id="month-picker" />
      <label htmlFor="month-picker" className="min-w-32 cursor-pointer px-2 text-center text-sm font-medium"
        onClick={() => { const el = document.getElementById('month-picker') as HTMLInputElement | null; try { el?.showPicker() } catch { /* */ } }}>
        {monthLabel(value)}
      </label>
      <IconButton label="Mes siguiente" onClick={() => onChange(addMonths(value, 1))}><ChevronRight className="size-4" /></IconButton>
    </div>
  )
}

export type Scope = 'todas' | 'debito' | 'credito'
export function ScopePicker({ value, onChange }: { value: Scope; onChange: (s: Scope) => void }) {
  return <Segmented value={value} onChange={onChange} options={[{ value: 'todas', label: 'Ambas' }, { value: 'debito', label: 'Débito' }, { value: 'credito', label: 'Crédito' }]} />
}

export function scopeAccountIds(accounts: Account[], scope: Scope): string[] {
  if (scope === 'todas') return []
  return accounts.filter((a) => a.kind === scope).map((a) => a.id)
}

/** Para análisis por cuenta: solo ingresos/gastos de esas cuentas (los pagos de tarjeta no son gasto) */
export function txInScope(txs: Transaction[], accounts: Account[], scope: Scope): Transaction[] {
  if (scope === 'todas') return txs
  const ids = new Set(scopeAccountIds(accounts, scope))
  return txs.filter((t) => ids.has(t.account_id) || (t.from_account_id != null && ids.has(t.from_account_id)))
}

/** Mes por defecto: el actual si tiene movimientos, si no el último con datos */
export function useDefaultMonth(txs: Transaction[]): string {
  return useMemo(() => {
    const cur = monthOf(todayIso())
    if (!txs.length || txs.some((t) => monthOf(t.date) === cur)) return cur
    return monthOf(txs[0].date)
  }, [txs])
}
