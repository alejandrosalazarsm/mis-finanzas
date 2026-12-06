import { AlertOctagon, AlertTriangle, CheckCircle2, Lightbulb } from 'lucide-react'
import type { Insight } from '../lib/insights'
import { cx } from './ui'

const META = {
  alerta: { icon: AlertOctagon, cls: 'text-neg', label: 'Alerta' },
  aviso: { icon: AlertTriangle, cls: 'text-warn', label: 'Atención' },
  info: { icon: Lightbulb, cls: 'text-brand', label: 'Dato' },
  bien: { icon: CheckCircle2, cls: 'text-pos', label: 'Bien' },
}

export function InsightList({ items, limit }: { items: Insight[]; limit?: number }) {
  const list = limit ? items.slice(0, limit) : items
  return (
    <ul className="grid gap-3">
      {list.map((it, i) => {
        const m = META[it.level]
        const Icon = m.icon
        return (
          <li key={i} className="flex gap-3 rounded-xl border border-line bg-surface-2/50 p-3">
            <Icon className={cx('mt-0.5 size-5 shrink-0', m.cls)} aria-label={m.label} />
            <div>
              <p className="text-sm font-medium">{it.title}</p>
              <p className="mt-0.5 text-sm text-ink-2">{it.detail}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
