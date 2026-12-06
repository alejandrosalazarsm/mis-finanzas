import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { dmyToIso, isoToDmy, moneyText, typedMoney } from '../lib/format'
import { normalizeConcept } from '../lib/rules'
import type { Category, CategoryGroup, CategoryKind, MerchantRule } from '../lib/types'
import { cx, Input, Select } from './ui'

/** Fecha en formato dd/mm/aaaa, con botón de calendario. value/onChange en ISO aaaa-mm-dd. */
export function DateInput({ value, onChange, id, required }: { value: string; onChange: (iso: string) => void; id?: string; required?: boolean }) {
  const [text, setText] = useState(isoToDmy(value))
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => { setText(isoToDmy(value)) }, [value])
  const invalid = text.length > 0 && !dmyToIso(text)
  return (
    <div className="relative">
      <Input
        id={id}
        required={required}
        inputMode="numeric"
        placeholder="dd/mm/aaaa"
        value={text}
        aria-invalid={invalid}
        className={cx('pr-10', invalid && 'border-neg')}
        onChange={(e) => {
          let v = e.target.value.replace(/[^\d/]/g, '')
          // autoinsertar las barras al escribir
          if (/^\d{3}$/.test(v)) v = v.slice(0, 2) + '/' + v.slice(2)
          if (/^\d{2}\/\d{3}$/.test(v)) v = v.slice(0, 5) + '/' + v.slice(5)
          v = v.slice(0, 10)
          setText(v)
          const iso = dmyToIso(v)
          if (iso) onChange(iso)
        }}
        onBlur={() => { if (!dmyToIso(text)) setText(isoToDmy(value)) }}
      />
      <button type="button" aria-label="Abrir calendario" className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-ink"
        onClick={() => { const p = picker.current; if (p) { try { p.showPicker() } catch { p.click() } } }}>
        <CalendarDays className="size-4" />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </div>
  )
}

/** Valor en pesos con separador de miles mientras se escribe y hasta 2 decimales (con coma) */
export function MoneyInput({ value, onChange, id, autoFocus }: { value: number | null; onChange: (n: number | null) => void; id?: string; autoFocus?: boolean }) {
  const [text, setText] = useState(moneyText(value))
  // Si el valor cambia desde fuera (ej. al limpiar el formulario), actualizar el texto
  useEffect(() => {
    if (typedMoney(text).value !== value) setText(moneyText(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">$</span>
      <Input
        id={id}
        autoFocus={autoFocus}
        inputMode="decimal"
        placeholder="0"
        className="tabular pl-7 text-right"
        value={text}
        onChange={(e) => {
          const r = typedMoney(e.target.value)
          setText(r.text)
          onChange(r.value)
        }}
        onBlur={() => { if (text.endsWith(',')) setText(text.slice(0, -1)) }}
      />
    </div>
  )
}

/** Concepto con autocompletado desde el catálogo de conceptos guardados */
export function ConceptInput({ value, onChange, onPick, rules, id }: { value: string; onChange: (v: string) => void; onPick: (r: MerchantRule) => void; rules: MerchantRule[]; id?: string }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const matches = useMemo(() => {
    const q = normalizeConcept(value)
    if (!q) return []
    return rules
      .filter((r) => r.pattern.includes(q) || normalizeConcept(r.display_name).includes(q))
      .sort((a, b) => Number(b.pattern.startsWith(q)) - Number(a.pattern.startsWith(q)) || b.uses - a.uses)
      .slice(0, 8)
  }, [value, rules])
  const pick = (r: MerchantRule) => { onChange(r.display_name); onPick(r); setOpen(false) }
  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        autoComplete="off"
        placeholder="Ej: Mercado D1, Salario, Uber…"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !matches.length) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          if (e.key === 'Enter') { e.preventDefault(); pick(matches[active]) }
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && matches.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {matches.map((r, i) => (
            <li key={r.id} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(r) }}
              className={cx('cursor-pointer px-3 py-2 text-sm', i === active ? 'bg-surface-2' : 'hover:bg-surface-2')}>
              {r.display_name}
              {r.uses > 0 && <span className="ml-2 text-xs text-muted">{r.uses} usos</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Dropdown de categorías agrupadas, filtrado por tipo (ingreso/gasto) */
export function CategorySelect({ value, onChange, kind, categories, groups, id, allowEmpty = true, emptyLabel = 'Sin categoría' }: {
  value: string | null; onChange: (id: string | null) => void; kind: CategoryKind | null; categories: Category[]; groups: CategoryGroup[]; id?: string; allowEmpty?: boolean; emptyLabel?: string
}) {
  const gs = groups.filter((g) => !kind || g.kind === kind).sort((a, b) => a.sort - b.sort)
  return (
    <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {gs.map((g) => {
        const cs = categories.filter((c) => c.group_id === g.id && (c.active || c.id === value)).sort((a, b) => a.name.localeCompare(b.name, 'es'))
        if (!cs.length) return null
        return (
          <optgroup key={g.id} label={g.name}>
            {cs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
        )
      })}
      {categories.filter((c) => !groups.some((g) => g.id === c.group_id) && (!kind || c.kind === kind)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </Select>
  )
}
