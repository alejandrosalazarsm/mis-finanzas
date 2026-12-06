import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CreditCard, Scale } from 'lucide-react'
import { AdjustBalance } from './Configuracion'
import { useData } from '../state/DataContext'
import { addMonths, isoToDmy, money, monthLabel, monthOf, monthRange, pct, todayIso, validIso } from '../lib/format'
import { balances, catMap } from '../lib/analytics'
import { isInterest } from '../lib/insights'
import { Button, Card, Empty, PageHeader, Progress, Select } from '../components/ui'
import { KpiTile, TrendLine } from '../components/charts'
import { TxAmount } from './Movimientos'

function cycleDates(today: string, cutDay: number) {
  const [y, m] = today.split('-').map(Number)
  const clamp = (yy: number, mm: number) => validIso(yy, mm, Math.min(cutDay, new Date(yy, mm, 0).getDate()))!
  const thisCut = clamp(y, m)
  const prevYm = addMonths(today.slice(0, 7), -1).split('-').map(Number)
  const nextYm = addMonths(today.slice(0, 7), 1).split('-').map(Number)
  const lastCut = today > thisCut ? thisCut : clamp(prevYm[0], prevYm[1])
  const nextCut = today > thisCut ? clamp(nextYm[0], nextYm[1]) : thisCut
  return { lastCut, nextCut }
}

function nextDayOfMonth(today: string, day: number): string {
  const [y, m] = today.split('-').map(Number)
  const d = validIso(y, m, Math.min(day, new Date(y, m, 0).getDate()))!
  if (d >= today) return d
  const [ny, nm] = addMonths(today.slice(0, 7), 1).split('-').map(Number)
  return validIso(ny, nm, Math.min(day, new Date(ny, nm, 0).getDate()))!
}

export default function Tarjeta() {
  const { db } = useData()
  const cards = db.accounts.filter((a) => a.kind === 'credito')
  const [cardId, setCardId] = useState(cards[0]?.id ?? '')
  const card = cards.find((c) => c.id === cardId)
  const [adjusting, setAdjusting] = useState(false)
  const cats = useMemo(() => catMap(db.categories), [db.categories])
  const today = todayIso()

  const cardTx = useMemo(() => db.transactions.filter((t) => t.account_id === cardId), [db.transactions, cardId])
  const debt = useMemo(() => balances(db.accounts, db.transactions).get(cardId) ?? 0, [db.accounts, db.transactions, cardId])

  const cycle = card?.cut_day ? cycleDates(today, card.cut_day) : null
  const inCycle = cycle ? cardTx.filter((t) => t.date > cycle.lastCut && t.date <= cycle.nextCut) : cardTx.filter((t) => monthOf(t.date) === monthOf(today))
  const cyclePurchases = inCycle.filter((t) => t.type === 'gasto').reduce((s, t) => s + t.amount, 0)
  const cyclePayments = inCycle.filter((t) => t.type === 'pago_tarjeta').reduce((s, t) => s + t.amount, 0)

  const year = today.slice(0, 4)
  const interestYear = cardTx.filter((t) => t.type === 'gasto' && t.date.startsWith(year) && isInterest(t.concept)).reduce((s, t) => s + t.amount, 0)
  const paidYear = cardTx.filter((t) => t.type === 'pago_tarjeta' && t.date.startsWith(year)).reduce((s, t) => s + t.amount, 0)

  const debtSeries = useMemo(() => {
    if (!cardTx.length) return []
    const first = monthOf(cardTx[cardTx.length - 1].date)
    const months = monthRange(first < addMonths(monthOf(today), -11) ? addMonths(monthOf(today), -11) : first, monthOf(today))
    return months.map((m) => ({ label: monthLabel(m, true), value: balances(db.accounts, db.transactions, `${m}-31`).get(cardId) ?? 0 }))
  }, [cardTx, db.accounts, db.transactions, cardId, today])

  if (!card) return (<><PageHeader title="Tarjeta de crédito" /><Card><Empty icon={<CreditCard className="size-8" />} title="No tienes tarjetas de crédito">Créala en <Link className="text-brand underline" to="/configuracion">Configuración → Cuentas</Link>.</Empty></Card></>)

  return (
    <>
      <PageHeader title="Tarjeta de crédito" subtitle={card.name}
        actions={<>
          {cards.length > 1 && <Select className="w-56" value={cardId} onChange={(e) => setCardId(e.target.value)}>{cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
          <Button onClick={() => setAdjusting(true)}><Scale className="size-4" /> Ajustar deuda al banco</Button>
        </>} />
      <AdjustBalance account={adjusting ? card : null} onClose={() => setAdjusting(false)} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Deuda actual" value={money(debt)} />
        <KpiTile label="Cupo disponible" value={card.credit_limit ? money(card.credit_limit - debt) : '—'} hint={card.credit_limit ? `de ${money(card.credit_limit)}` : 'Configura el cupo'} />
        <KpiTile label={`Intereses pagados ${year}`} value={money(interestYear)} hint="Movimientos con «intereses» en el concepto" />
        <KpiTile label={`Pagos realizados ${year}`} value={money(paidYear)} />
      </div>

      {card.credit_limit ? (
        <Card className="mt-3">
          <div className="mb-2 flex justify-between text-sm"><span>Uso del cupo</span><span className="tabular text-ink-2">{pct(debt / card.credit_limit)}</span></div>
          <Progress value={debt / card.credit_limit} tone={debt / card.credit_limit > 0.7 ? 'neg' : debt / card.credit_limit > 0.3 ? 'warn' : 'pos'} />
          <p className="mt-2 text-xs text-muted">Usar menos del 30% del cupo ayuda a tu historial crediticio.</p>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Ciclo actual" subtitle={cycle ? `Del ${isoToDmy(cycle.lastCut)} al ${isoToDmy(cycle.nextCut)}` : 'Mes en curso (configura el día de corte para usar el ciclo real)'}>
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Compras del ciclo</dt><dd className="tabular font-medium">{money(cyclePurchases)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Pagos del ciclo</dt><dd className="tabular font-medium">{money(cyclePayments)}</dd></div>
            {card.cut_day && <div className="flex justify-between"><dt className="text-muted">Próximo corte</dt><dd className="tabular">{isoToDmy(nextDayOfMonth(today, card.cut_day))}</dd></div>}
            {card.pay_day && <div className="flex justify-between"><dt className="text-muted">Próxima fecha límite de pago</dt><dd className="tabular font-medium text-warn">{isoToDmy(nextDayOfMonth(today, card.pay_day))}</dd></div>}
            {!card.cut_day && <p className="text-xs text-muted"><Link to="/configuracion" className="text-brand underline">Configura</Link> el cupo, el día de corte y el de pago.</p>}
          </dl>
        </Card>
        <Card className="lg:col-span-2" title="Evolución de la deuda" subtitle="Deuda al cierre de cada mes">
          <TrendLine data={debtSeries} name="Deuda" color="var(--series-2)" />
        </Card>
      </div>

      <Card className="mt-6" title="Movimientos del ciclo" action={<Link to="/movimientos" className="text-sm text-brand">Ver todos</Link>}>
        {inCycle.length ? (
          <ul className="divide-y divide-line">
            {inCycle.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate">{t.concept}</p>
                  <p className="text-xs text-muted">{isoToDmy(t.date)} · {t.type === 'pago_tarjeta' ? 'Pago' : t.category_id ? cats.get(t.category_id)?.name : 'Sin categoría'}</p>
                </div>
                <TxAmount tx={t} />
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">Sin movimientos en este ciclo.</p>}
      </Card>
    </>
  )
}
