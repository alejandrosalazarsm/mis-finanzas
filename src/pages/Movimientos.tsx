import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Copy, Download, Pencil, Search, Sparkles, Trash2, Upload, Inbox } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { addMonths, isoToDmy, money, monthLabel, monthOf, todayIso } from '../lib/format'
import { catMap, expenseDelta, filterTx, isIncome, isRefund } from '../lib/analytics'
import { downloadCsv, downloadXlsx, txRows } from '../lib/exporter'
import type { Transaction, TxType } from '../lib/types'
import { Badge, Button, Card, cx, Empty, IconButton, Input, Modal, PageHeader, Segmented, Select } from '../components/ui'
import { CategorySelect } from '../components/inputs'
import { useTxForm } from '../components/Layout'
import { BankImport } from '../components/BankImport'

export function TxAmount({ tx, className }: { tx: Transaction; className?: string }) {
  const refund = isRefund(tx)
  const cls = refund ? 'text-ink-2' : tx.type === 'ingreso' ? 'text-pos' : tx.type === 'pago_tarjeta' ? 'text-ink-2' : 'text-ink'
  const sign = tx.type === 'ingreso' ? '+' : tx.type === 'gasto' ? '−' : '↔'
  return <span className={cx('tabular shrink-0 font-medium', cls, className)} title={refund ? 'Reembolso: se resta del gasto de su categoría' : undefined}>{sign} {money(tx.amount)}</span>
}

type View = 'todos' | 'pendientes'
const PAGE = 100

export default function Movimientos() {
  const { db, remove, updateTransaction, learn } = useData()
  const toast = useToast()
  const openForm = useTxForm()
  const cats = useMemo(() => catMap(db.categories), [db.categories])
  const [params] = useSearchParams()

  const [view, setView] = useState<View>(params.get('vista') === 'pendientes' ? 'pendientes' : 'todos')
  const [period, setPeriod] = useState<string>(params.get('mes') ?? 'todo') // 'todo' | aaaa-mm | aaaa
  const [search, setSearch] = useState('')
  const [account, setAccount] = useState('')
  const [type, setType] = useState<'' | TxType | 'reembolso'>('')
  const [category, setCategory] = useState<string | null>(params.get('categoria'))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [bulkCat, setBulkCat] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState<string[] | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const months = useMemo(() => {
    const set = new Set(db.transactions.map((t) => monthOf(t.date)))
    set.add(monthOf(todayIso()))
    return [...set].sort().reverse()
  }, [db.transactions])
  const years = useMemo(() => [...new Set(months.map((m) => m.slice(0, 4)))], [months])

  const filtered = useMemo(() => {
    let from: string | null = null, to: string | null = null
    if (/^\d{4}-\d{2}$/.test(period)) from = to = period
    else if (/^\d{4}$/.test(period)) { from = `${period}-01`; to = `${period}-12` }
    let list = filterTx(db.transactions, { fromMonth: from, toMonth: to, accountIds: account ? [account] : [], search, categoryIds: category && category !== 'sin' ? [category] : [] }, cats)
    if (type === 'reembolso') list = list.filter(isRefund)
    else if (type) list = list.filter((t) => t.type === type && !(type === 'ingreso' && isRefund(t)))
    if (category === 'sin') list = list.filter((t) => !t.category_id && t.type !== 'pago_tarjeta')
    if (view === 'pendientes') list = list.filter((t) => t.type !== 'pago_tarjeta' && (!t.category_id || t.category_suggested))
    return list
  }, [db.transactions, period, account, search, category, type, view, cats])

  const pendingCount = useMemo(() => db.transactions.filter((t) => t.type !== 'pago_tarjeta' && (!t.category_id || t.category_suggested)).length, [db.transactions])
  const totals = useMemo(() => {
    let inc = 0, exp = 0
    for (const t of filtered) { if (isIncome(t)) inc += t.amount; else exp += expenseDelta(t) }
    return { inc, exp }
  }, [filtered])

  const accName = (id: string | null) => db.accounts.find((a) => a.id === id)?.name ?? ''
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const visible = filtered.slice(0, limit)
  const allSelected = visible.length > 0 && visible.every((t) => selected.has(t.id))

  async function setCategoryFor(t: Transaction, id: string | null) {
    await updateTransaction(t.id, { category_id: id, category_suggested: false })
  }
  async function confirmSuggested(ids: string[]) {
    const list = db.transactions.filter((t) => ids.includes(t.id) && t.category_suggested && t.category_id)
    for (const t of list) await updateTransaction(t.id, { category_suggested: false }, { learn: false })
    await learn(list)
    toast(`${list.length} categorías confirmadas`)
  }
  async function applyBulkCategory() {
    if (!bulkCat) return
    const cat = cats.get(bulkCat)
    const list = db.transactions.filter((t) => selected.has(t.id) && t.type === cat?.kind)
    for (const t of list) await updateTransaction(t.id, { category_id: bulkCat, category_suggested: false }, { learn: false })
    await learn(list.map((t) => ({ ...t, category_id: bulkCat })))
    toast(`Categoría asignada a ${list.length} movimientos` + (list.length < selected.size ? ` (${selected.size - list.length} omitidos por ser de otro tipo)` : ''))
    setSelected(new Set())
    setBulkCat(null)
  }
  function exportData(kind: 'xlsx' | 'csv') {
    const rows = txRows(filtered, cats, db.accounts)
    if (!rows.length) return toast('No hay movimientos para exportar', 'info')
    const name = `movimientos-${period}`
    if (kind === 'xlsx') downloadXlsx(rows, 'Movimientos', name + '.xlsx')
    else downloadCsv(rows, name + '.csv')
  }

  return (
    <>
      <PageHeader title="Movimientos" subtitle={`${filtered.length} movimientos · ingresos ${money(totals.inc)} · gastos ${money(totals.exp)}`}
        actions={<>
          <Button onClick={() => setImportOpen(true)}><Upload className="size-4" /> Importar extracto</Button>
          <Button onClick={() => exportData('xlsx')}><Download className="size-4" /> Excel</Button>
          <Button onClick={() => exportData('csv')}><Download className="size-4" /> CSV</Button>
        </>} />

      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Segmented value={view} onChange={(v) => { setView(v); setSelected(new Set()) }} options={[{ value: 'todos', label: 'Todos' }, { value: 'pendientes', label: `Por categorizar (${pendingCount})` }]} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input className="pl-9" placeholder="Buscar concepto…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={period} onChange={(e) => { setPeriod(e.target.value); setLimit(PAGE) }} aria-label="Período">
            <option value="todo">Todo el historial</option>
            {years.map((y) => <option key={y} value={y}>Año {y}</option>)}
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </Select>
          <Select value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Cuenta">
            <option value="">Todas las cuentas</option>
            {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Select value={type} onChange={(e) => setType(e.target.value as TxType | 'reembolso' | '')} aria-label="Tipo">
            <option value="">Todos los tipos</option>
            <option value="gasto">Gastos</option>
            <option value="ingreso">Ingresos</option>
            <option value="pago_tarjeta">Pagos de tarjeta</option>
            <option value="reembolso">Reembolsos</option>
          </Select>
          <Select value={category ?? ''} onChange={(e) => setCategory(e.target.value || null)} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            <option value="sin">Sin categoría</option>
            {db.category_groups.slice().sort((a, b) => a.sort - b.sort).map((g) => (
              <optgroup key={g.id} label={g.name}>
                {db.categories.filter((c) => c.group_id === g.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            ))}
          </Select>
        </div>
        {period !== 'todo' && /^\d{4}-\d{2}$/.test(period) && (
          <div className="mt-3 flex gap-2 text-sm">
            <button className="text-brand hover:underline" onClick={() => setPeriod(addMonths(period, -1))}>← {monthLabel(addMonths(period, -1))}</button>
            <span className="text-muted">·</span>
            <button className="text-brand hover:underline" onClick={() => setPeriod(addMonths(period, 1))}>{monthLabel(addMonths(period, 1))} →</button>
          </div>
        )}
      </Card>

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm">
          <span className="font-medium">{selected.size} seleccionados</span>
          <div className="w-56"><CategorySelect value={bulkCat} onChange={setBulkCat} kind={null} categories={db.categories} groups={db.category_groups} emptyLabel="Elegir categoría…" /></div>
          <Button size="sm" variant="primary" disabled={!bulkCat} onClick={() => void applyBulkCategory()}>Asignar categoría</Button>
          <Button size="sm" onClick={() => void confirmSuggested([...selected])}><Check className="size-4" /> Confirmar sugeridas</Button>
          <Button size="sm" variant="danger" onClick={() => setConfirmDel([...selected])}><Trash2 className="size-4" /> Eliminar</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Quitar selección</Button>
        </div>
      )}

      <Card className="p-0 sm:p-0">
        {filtered.length === 0 ? (
          <Empty icon={<Inbox className="size-8" />} title={view === 'pendientes' ? '¡Todo categorizado!' : 'No hay movimientos con estos filtros'} />
        ) : (
          <>
            {view === 'pendientes' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4 text-sm text-ink-2">
                <span><Sparkles className="mr-1 inline size-4 text-brand" />Las categorías marcadas como <b>sugerida</b> las propuso la app. Confírmalas o cámbialas; la app aprende de cada corrección.</span>
                <Button size="sm" variant="primary" onClick={() => void confirmSuggested(filtered.filter((t) => t.category_suggested).map((t) => t.id))}>Confirmar todas las sugeridas</Button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Seleccionar todos" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((t) => t.id)))} /></th>
                    <th className="px-2 py-3">Fecha</th>
                    <th className="px-2 py-3">Concepto</th>
                    <th className="px-2 py-3">Categoría</th>
                    <th className="hidden px-2 py-3 md:table-cell">Cuenta</th>
                    <th className="px-2 py-3 text-right">Valor</th>
                    <th className="w-28 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((t) => (
                    <tr key={t.id} className={cx('hover:bg-surface-2/50', selected.has(t.id) && 'bg-brand-soft/40')}>
                      <td className="px-4 py-2"><input type="checkbox" aria-label="Seleccionar" checked={selected.has(t.id)} onChange={() => toggle(t.id)} /></td>
                      <td className="tabular whitespace-nowrap px-2 py-2 text-ink-2">{isoToDmy(t.date)}</td>
                      <td className="max-w-[16rem] px-2 py-2">
                        <p className="truncate" title={t.concept}>{t.concept}</p>
                        {t.notes && <p className="truncate text-xs text-muted" title={t.notes}>{t.notes}</p>}
                      </td>
                      <td className="min-w-44 px-2 py-2">
                        {t.type === 'pago_tarjeta' ? (
                          <Badge>Pago tarjeta{t.from_account_id ? ` · desde ${accName(t.from_account_id)}` : ''}</Badge>
                        ) : view === 'pendientes' ? (
                          <div className="flex items-center gap-1">
                            <CategorySelect value={t.category_id} kind={isRefund(t) ? 'gasto' : t.type} categories={db.categories} groups={db.category_groups} onChange={(id) => void setCategoryFor(t, id)} />
                            {t.category_suggested && <IconButton label="Confirmar sugerencia" onClick={() => void confirmSuggested([t.id])}><Check className="size-4 text-pos" /></IconButton>}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            {t.category_id ? <><span className="size-2 rounded-full" style={{ background: cats.get(t.category_id)?.color }} />{cats.get(t.category_id)?.name}</> : <span className="text-muted">Sin categoría</span>}
                            {t.category_suggested && <Badge tone="brand">sugerida</Badge>}
                            {isRefund(t) && <Badge>reembolso</Badge>}
                          </span>
                        )}
                      </td>
                      <td className="hidden px-2 py-2 text-ink-2 md:table-cell">{accName(t.account_id)}</td>
                      <td className="px-2 py-2 text-right"><TxAmount tx={t} /></td>
                      <td className="px-4 py-2">
                        <div className="flex justify-end">
                          <IconButton label="Editar" onClick={() => openForm({ kind: 'edit', tx: t })}><Pencil className="size-4" /></IconButton>
                          <IconButton label="Duplicar" onClick={() => openForm({ kind: 'duplicate', tx: { ...t, date: todayIso() } })}><Copy className="size-4" /></IconButton>
                          <IconButton label="Eliminar" onClick={() => setConfirmDel([t.id])}><Trash2 className="size-4" /></IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filtered.length > limit && (
              <div className="border-t border-line p-3 text-center">
                <Button variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>Ver más ({filtered.length - limit} restantes)</Button>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal open={!!confirmDel} onClose={() => setConfirmDel(null)} title="Eliminar movimientos">
        <p className="text-sm text-ink-2">¿Seguro que quieres eliminar {confirmDel?.length === 1 ? 'este movimiento' : `${confirmDel?.length} movimientos`}? No se puede deshacer.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmDel(null)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { const ids = confirmDel ?? []; setConfirmDel(null); await remove('transactions', ids); setSelected(new Set()); toast(`${ids.length} eliminado(s)`) }}>Eliminar</Button>
        </div>
      </Modal>

      <BankImport open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  )
}
