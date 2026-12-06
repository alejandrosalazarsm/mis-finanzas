import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money, moneyShort, pct } from '../lib/format'
import type { Slice } from '../lib/analytics'

const tooltipStyle = {
  contentStyle: { background: 'var(--c-surface)', border: '1px solid var(--c-line)', borderRadius: 10, color: 'var(--c-ink)', fontSize: 13 },
  labelStyle: { color: 'var(--c-ink-2)', fontWeight: 600, marginBottom: 4 },
  itemStyle: { color: 'var(--c-ink)', padding: 0 },
}
const axisProps = { tickLine: false, axisLine: { stroke: 'var(--axis)' }, tick: { fill: 'var(--c-muted)', fontSize: 12 } }

/** Ingresos vs gastos por mes (barras agrupadas, un solo eje) */
export function IncomeExpenseChart({ data, height = 280 }: { data: { label: string; ingresos: number; gastos: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="label" {...axisProps} />
        <YAxis tickFormatter={moneyShort} width={70} {...axisProps} axisLine={false} />
        <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 13, color: 'var(--c-ink-2)' }} />
        <Bar dataKey="ingresos" name="Ingresos" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="gastos" name="Gastos" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Dona con leyenda-tabla al lado (identidad nunca solo por color: nombre + valor + %) */
export function DonutWithTable({ data, maxSlices = 8, height = 240, onSelect }: { data: Slice[]; maxSlices?: number; height?: number; onSelect?: (id: string) => void }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  let slices = data
  if (data.length > maxSlices) {
    const rest = data.slice(maxSlices - 1)
    slices = [...data.slice(0, maxSlices - 1), { id: 'otros', name: `Otras (${rest.length})`, value: rest.reduce((s, d) => s + d.value, 0), color: '#898781', count: rest.reduce((s, d) => s + d.count, 0) }]
  }
  if (!total) return <p className="py-10 text-center text-sm text-muted">Sin datos en este período</p>
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,220px)_1fr]">
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="95%" paddingAngle={1} stroke="var(--c-surface)" strokeWidth={2}
            onClick={(d) => { const id = (d as unknown as { id?: string }).id; if (onSelect && id && id !== 'otros') onSelect(id) }} cursor={onSelect ? 'pointer' : undefined}>
            {slices.map((s) => <Cell key={s.id} fill={s.color} />)}
          </Pie>
          <Tooltip {...tooltipStyle} formatter={(v, n) => [`${money(Number(v))} · ${pct(Number(v) / total)}`, String(n)]} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="grid gap-1.5 text-sm">
        {slices.map((s) => (
          <li key={s.id}>
            <button type="button" disabled={!onSelect || s.id === 'otros'} onClick={() => onSelect?.(s.id)}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left enabled:hover:bg-surface-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="tabular text-ink-2">{money(s.value)}</span>
              <span className="tabular w-11 text-right text-muted">{pct(s.value / total)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Barras horizontales: ranking (un solo color, el valor se lee en la etiqueta) */
export function RankBars({ data, color = 'var(--series-1)' }: { data: { name: string; value: number; count?: number }[]; color?: string }) {
  const max = Math.max(...data.map((d) => d.value), 1)
  if (!data.length) return <p className="py-6 text-center text-sm text-muted">Sin datos</p>
  return (
    <ul className="grid gap-2.5">
      {data.map((d) => (
        <li key={d.name} className="grid gap-1" title={`${d.name}: ${money(d.value)}${d.count ? ` · ${d.count} mov.` : ''}`}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="truncate">{d.name}</span>
            <span className="tabular shrink-0 text-ink-2">{money(d.value)}{d.count ? <span className="text-muted"> · {d.count}</span> : null}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${(d.value / max) * 100}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  )
}

/** Línea de una sola serie a lo largo de los meses */
export function TrendLine({ data, name, color = 'var(--series-1)', height = 240 }: { data: { label: string; value: number }[]; name: string; color?: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="label" {...axisProps} />
        <YAxis tickFormatter={moneyShort} width={70} {...axisProps} axisLine={false} />
        <Tooltip {...tooltipStyle} formatter={(v) => [money(Number(v)), name]} />
        <Line type="monotone" dataKey="value" name={name} stroke={color} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: 'var(--c-surface)', fill: color }} activeDot={{ r: 6 }} />
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Gasto acumulado: mes actual vs mes anterior */
export function CumulativeChart({ data, curLabel, prevLabel, height = 240 }: { data: { day: number; actual: number | null; anterior: number }[]; curLabel: string; prevLabel: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="day" {...axisProps} />
        <YAxis tickFormatter={moneyShort} width={70} {...axisProps} axisLine={false} />
        <Tooltip {...tooltipStyle} labelFormatter={(d) => `Día ${d}`} formatter={(v, n) => [money(Number(v)), String(n)]} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 13 }} />
        <Line type="monotone" dataKey="anterior" name={prevLabel} stroke="var(--c-muted)" strokeDasharray="4 4" strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="actual" name={curLabel} stroke="var(--series-2)" strokeWidth={2} dot={false} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Barras simples verticales con una sola serie */
export function SimpleBars({ data, name, color = 'var(--series-1)', height = 220 }: { data: { label: string; value: number }[]; name: string; color?: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="label" {...axisProps} />
        <YAxis tickFormatter={moneyShort} width={70} {...axisProps} axisLine={false} />
        <Tooltip {...tooltipStyle} formatter={(v) => [money(Number(v)), name]} />
        <Bar dataKey="value" name={name} fill={color} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function KpiTile({ label, value, delta, deltaGoodWhenUp = true, hint }: { label: string; value: string; delta?: number | null; deltaGoodWhenUp?: boolean; hint?: string }) {
  const good = delta == null ? null : deltaGoodWhenUp ? delta >= 0 : delta <= 0
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <div className="mt-1 h-5 text-xs">
        {delta != null && isFinite(delta) ? (
          <span className={good ? 'text-pos' : 'text-neg'}>{delta >= 0 ? '▲' : '▼'} {pct(Math.abs(delta))} <span className="text-muted">vs mes anterior</span></span>
        ) : hint ? <span className="text-muted">{hint}</span> : null}
      </div>
    </div>
  )
}
