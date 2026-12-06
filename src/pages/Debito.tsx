import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Landmark, Scale } from 'lucide-react'
import { AdjustBalance } from './Configuracion'
import { useData } from '../state/DataContext'
import { addMonths, isoToDmy, money, monthLabel, monthOf, monthRange, todayIso } from '../lib/format'
import { balances, catMap, debitEffect, isRefund } from '../lib/analytics'
import { Badge, Button, Card, cx, Empty, PageHeader, Select } from '../components/ui'
import { KpiTile, TrendLine } from '../components/charts'
import { MonthNav, useDefaultMonth } from '../components/filters'

export default function Debito() {
  const { db } = useData()
  const accounts = db.accounts.filter((a) => a.kind === 'debito')
  const [accId, setAccId] = useState(accounts[0]?.id ?? '')
  const acc = accounts.find((a) => a.id === accId)
  const [adjusting, setAdjusting] = useState(false)
  const cats = useMemo(() => catMap(db.categories), [db.categories])
  const today = todayIso()

  const accTx = useMemo(() => db.transactions.filter((t) => t.account_id === accId || t.from_account_id === accId), [db.transactions, accId])
  const def = useDefaultMonth(accTx)
  const [month, setMonth] = useState(def)

  const balanceNow = useMemo(() => balances(db.accounts, db.transactions, today).get(accId) ?? 0, [db.accounts, db.transactions, accId, today])
  const balanceEndPrev = useMemo(() => balances(db.accounts, db.transactions, `${addMonths(month, -1)}-31`).get(accId) ?? 0, [db.accounts, db.transactions, accId, month])

  // Movimientos del mes en orden cronológico, con el saldo después de cada uno (como la columna SALDO del Excel)
  const rows = useMemo(() => {
    const list = accTx.filter((t) => monthOf(t.date) === month).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.created_at.localeCompare(b.created_at)))
    let bal = balanceEndPrev
    return list.map((t) => { const eff = debitEffect(t, accId); bal += eff; return { t, eff, bal } })
  }, [accTx, month, balanceEndPrev, accId])

  const entradas = rows.filter((r) => r.eff > 0).reduce((s, r) => s + r.eff, 0)
  const pagosTC = rows.filter((r) => r.t.type === 'pago_tarjeta' && r.eff < 0).reduce((s, r) => s - r.eff, 0)
  const salidas = rows.filter((r) => r.eff < 0).reduce((s, r) => s - r.eff, 0)
  const balanceEnd = rows.length ? rows[rows.length - 1].bal : balanceEndPrev

  const series = useMemo(() => {
    if (!accTx.length) return []
    const first = monthOf(accTx[accTx.length - 1].date)
    const start = first < addMonths(monthOf(today), -11) ? addMonths(monthOf(today), -11) : first
    return monthRange(start, monthOf(today)).map((m) => ({
      label: monthLabel(m, true),
      value: balances(db.accounts, db.transactions, m === monthOf(today) ? today : `${m}-31`).get(accId) ?? 0,
    }))
  }, [accTx, db.accounts, db.transactions, accId, today])

  if (!acc) return (<><PageHeader title="Tarjeta débito" /><Card><Empty icon={<Landmark className="size-8" />} title="No tienes cuentas débito">Créala en <Link className="text-brand underline" to="/configuracion">Configuración → Cuentas</Link>.</Empty></Card></>)

  const accName = (id: string | null) => db.accounts.find((a) => a.id === id)?.name ?? 'otra cuenta'
  const label = (r: (typeof rows)[number]) => {
    const t = r.t
    if (t.type === 'pago_tarjeta') return r.eff < 0 ? `Pago a ${accName(t.account_id)}` : 'Transferencia recibida'
    const c = t.category_id ? cats.get(t.category_id)?.name : 'Sin categoría'
    return isRefund(t) ? `${c} · reembolso` : c
  }

  return (
    <>
      <PageHeader title="Tarjeta débito" subtitle={acc.name}
        actions={<>
          {accounts.length > 1 && <Select className="w-56" value={accId} onChange={(e) => setAccId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}
          <Button onClick={() => setAdjusting(true)}><Scale className="size-4" /> Ajustar saldo al banco</Button>
        </>} />
      <AdjustBalance account={adjusting ? acc : null} onClose={() => setAdjusting(false)} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Saldo hoy" value={money(balanceNow)} hint={`al ${isoToDmy(today)}`} />
        <KpiTile label={`Entradas · ${monthLabel(month, true)}`} value={money(entradas)} />
        <KpiTile label={`Salidas · ${monthLabel(month, true)}`} value={money(salidas)} hint={pagosTC ? `incluye ${money(pagosTC)} en pagos de tarjeta` : undefined} />
        <KpiTile label={`Saldo al cierre · ${monthLabel(month, true)}`} value={money(balanceEnd)} hint={`Empezó el mes en ${money(balanceEndPrev)}`} />
      </div>

      <Card className="mt-6" title="Evolución del saldo" subtitle="Saldo al cierre de cada mes (el mes actual, a hoy)">
        <TrendLine data={series} name="Saldo" color="var(--series-1)" />
      </Card>

      <Card className="mt-6" title="Movimientos del mes" subtitle="Con el saldo después de cada movimiento" action={<MonthNav value={month} onChange={setMonth} />}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <tr><th className="py-2 pr-2">Fecha</th><th className="px-2 py-2">Concepto</th><th className="hidden px-2 py-2 sm:table-cell">Detalle</th><th className="px-2 py-2 text-right">Entrada / salida</th><th className="py-2 pl-2 text-right">Saldo</th></tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                <tr className="text-muted"><td className="py-2 pr-2" colSpan={4}>Saldo inicial del mes</td><td className="py-2 pl-2 text-right">{money(balanceEndPrev)}</td></tr>
                {rows.map((r) => (
                  <tr key={r.t.id}>
                    <td className="whitespace-nowrap py-2 pr-2 text-ink-2">{isoToDmy(r.t.date)}</td>
                    <td className="max-w-[14rem] px-2 py-2"><span className="block truncate" title={r.t.concept}>{r.t.concept}</span></td>
                    <td className="hidden px-2 py-2 text-ink-2 sm:table-cell">{r.t.type === 'pago_tarjeta' ? <Badge>{label(r)}</Badge> : label(r)}</td>
                    <td className={cx('whitespace-nowrap px-2 py-2 text-right font-medium', r.eff > 0 ? 'text-pos' : 'text-ink')}>{r.eff > 0 ? '+' : '−'} {money(Math.abs(r.eff))}</td>
                    <td className={cx('whitespace-nowrap py-2 pl-2 text-right', r.bal < 0 ? 'text-neg' : 'text-ink-2')}>{money(r.bal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted">Sin movimientos en {monthLabel(month).toLowerCase()}.</p>}
      </Card>
    </>
  )
}
