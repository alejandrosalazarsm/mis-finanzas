import { useMemo, useState } from 'react'
import { Combine, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { uid } from '../lib/format'
import { normalizeConcept } from '../lib/rules'
import type { Category, CategoryGroup, CategoryKind, GroupClass, MerchantRule, TxType } from '../lib/types'
import { Badge, Button, Card, Field, IconButton, Input, Modal, PageHeader, Segmented, Select } from '../components/ui'
import { CategorySelect } from '../components/inputs'

export default function Categorias() {
  const [tab, setTab] = useState<'categorias' | 'conceptos'>('categorias')
  return (
    <>
      <PageHeader title="Categorías y conceptos" subtitle="Todo es editable. Los cambios se reflejan en los análisis al instante." />
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'categorias', label: 'Categorías' }, { value: 'conceptos', label: 'Conceptos guardados' }]} />
      {tab === 'categorias' ? <CategoriesTab /> : <ConceptsTab />}
    </>
  )
}

const CLASS_LABEL: Record<GroupClass, string> = { necesidad: 'Necesidad', gusto: 'Gusto / estilo de vida', ahorro: 'Ahorro / inversión', ingreso: 'Ingreso' }

function CategoriesTab() {
  const { db, insert, update, remove, updateTransaction } = useData()
  const toast = useToast()
  const [editCat, setEditCat] = useState<Category | null>(null)
  const [editGroup, setEditGroup] = useState<CategoryGroup | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [moveTo, setMoveTo] = useState<string | null>(null)

  const usage = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of db.transactions) if (t.category_id) m.set(t.category_id, (m.get(t.category_id) ?? 0) + 1)
    return m
  }, [db.transactions])

  const groups = db.category_groups.slice().sort((a, b) => a.sort - b.sort)

  async function saveCat(c: Category) {
    if (!c.name.trim()) return toast('Escribe un nombre', 'info')
    const dup = db.categories.find((x) => x.id !== c.id && x.name.trim().toLowerCase() === c.name.trim().toLowerCase())
    if (dup) return toast('Ya existe una categoría con ese nombre', 'error')
    const g = db.category_groups.find((x) => x.id === c.group_id)
    const fixed = { ...c, name: c.name.trim(), kind: g?.kind ?? c.kind }
    if (db.categories.some((x) => x.id === c.id)) { const { id, ...rest } = fixed; await update('categories', id, rest) }
    else await insert('categories', [fixed])
    toast('Categoría guardada')
    setEditCat(null)
  }

  async function saveGroup(g: CategoryGroup) {
    if (!g.name.trim()) return
    if (db.category_groups.some((x) => x.id === g.id)) {
      const { id, ...rest } = g
      await update('category_groups', id, rest)
      // si cambió el tipo, las categorías del grupo lo heredan
      for (const c of db.categories.filter((c) => c.group_id === g.id && c.kind !== g.kind)) await update('categories', c.id, { kind: g.kind })
    } else await insert('category_groups', [g])
    toast('Grupo guardado')
    setEditGroup(null)
  }

  async function deleteGroup(g: CategoryGroup) {
    if (db.categories.some((c) => c.group_id === g.id)) return toast('Primero mueve o elimina las categorías de este grupo', 'info')
    await remove('category_groups', [g.id])
  }

  async function confirmDelete() {
    if (!deleting) return
    const affected = db.transactions.filter((t) => t.category_id === deleting.id)
    for (const t of affected) await updateTransaction(t.id, { category_id: moveTo, category_suggested: false }, { learn: false })
    for (const r of db.merchant_rules.filter((r) => r.category_id === deleting.id)) await update('merchant_rules', r.id, { category_id: moveTo })
    await remove('budgets', db.budgets.filter((b) => b.category_id === deleting.id).map((b) => b.id))
    for (const r of db.recurring.filter((r) => r.category_id === deleting.id)) await update('recurring', r.id, { category_id: moveTo })
    await remove('categories', [deleting.id])
    toast(`Categoría eliminada${affected.length ? `; ${affected.length} movimientos movidos` : ''}`)
    setDeleting(null)
    setMoveTo(null)
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setEditCat({ id: uid(), name: '', group_id: groups.find((g) => g.kind === 'gasto')?.id ?? '', kind: 'gasto', color: '#2a78d6', active: true })}><Plus className="size-4" /> Nueva categoría</Button>
        <Button onClick={() => setEditGroup({ id: uid(), name: '', kind: 'gasto', class: 'necesidad', sort: groups.length })}><Plus className="size-4" /> Nuevo grupo</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((g) => {
          const cs = db.categories.filter((c) => c.group_id === g.id).sort((a, b) => a.name.localeCompare(b.name, 'es'))
          return (
            <Card key={g.id} title={<span className="flex items-center gap-2">{g.name} <Badge tone={g.kind === 'ingreso' ? 'pos' : 'neutral'}>{g.kind === 'ingreso' ? 'Ingreso' : 'Gasto'}</Badge></span>}
              subtitle={g.kind === 'gasto' ? CLASS_LABEL[g.class] + ' (regla 50/30/20)' : undefined}
              action={<div className="flex"><IconButton label="Editar grupo" onClick={() => setEditGroup(g)}><Pencil className="size-4" /></IconButton><IconButton label="Eliminar grupo" onClick={() => void deleteGroup(g)}><Trash2 className="size-4" /></IconButton></div>}>
              <ul className="divide-y divide-line">
                {cs.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span className={'flex items-center gap-2 ' + (c.active ? '' : 'text-muted line-through')}>
                      <span className="size-3 rounded-full" style={{ background: c.color }} />{c.name}
                      <span className="text-xs text-muted">{usage.get(c.id) ?? 0} mov.</span>
                    </span>
                    <span className="flex">
                      <IconButton label="Editar" onClick={() => setEditCat(c)}><Pencil className="size-4" /></IconButton>
                      <IconButton label="Eliminar" onClick={() => { setDeleting(c); setMoveTo(null) }}><Trash2 className="size-4" /></IconButton>
                    </span>
                  </li>
                ))}
                {!cs.length && <li className="py-2 text-sm text-muted">Sin categorías</li>}
              </ul>
            </Card>
          )
        })}
      </div>

      <Modal open={!!editCat} onClose={() => setEditCat(null)} title={editCat && db.categories.some((c) => c.id === editCat.id) ? 'Editar categoría' : 'Nueva categoría'}>
        {editCat && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void saveCat(editCat) }}>
            <Field label="Nombre"><Input autoFocus value={editCat.name} onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} /></Field>
            <Field label="Grupo" hint="El tipo (ingreso o gasto) lo define el grupo.">
              <Select value={editCat.group_id} onChange={(e) => setEditCat({ ...editCat, group_id: e.target.value })}>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.kind})</option>)}
              </Select>
            </Field>
            <Field label="Color"><input type="color" className="h-10 w-20 cursor-pointer rounded-lg border border-line bg-surface" value={editCat.color} onChange={(e) => setEditCat({ ...editCat, color: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editCat.active} onChange={(e) => setEditCat({ ...editCat, active: e.target.checked })} /> Activa (si la desactivas, no aparece al registrar, pero se conservan sus movimientos)</label>
            <Button type="submit" variant="primary">Guardar</Button>
          </form>
        )}
      </Modal>

      <Modal open={!!editGroup} onClose={() => setEditGroup(null)} title="Grupo de categorías">
        {editGroup && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void saveGroup(editGroup) }}>
            <Field label="Nombre"><Input autoFocus value={editGroup.name} onChange={(e) => setEditGroup({ ...editGroup, name: e.target.value })} /></Field>
            <Field label="Tipo">
              <Select value={editGroup.kind} onChange={(e) => { const k = e.target.value as CategoryKind; setEditGroup({ ...editGroup, kind: k, class: k === 'ingreso' ? 'ingreso' : editGroup.class === 'ingreso' ? 'necesidad' : editGroup.class }) }}>
                <option value="gasto">Gasto</option><option value="ingreso">Ingreso</option>
              </Select>
            </Field>
            {editGroup.kind === 'gasto' && (
              <Field label="Clasificación (regla 50/30/20)">
                <Select value={editGroup.class} onChange={(e) => setEditGroup({ ...editGroup, class: e.target.value as GroupClass })}>
                  <option value="necesidad">Necesidad</option><option value="gusto">Gusto / estilo de vida</option><option value="ahorro">Ahorro / inversión</option>
                </Select>
              </Field>
            )}
            <Field label="Orden"><Input type="number" value={editGroup.sort} onChange={(e) => setEditGroup({ ...editGroup, sort: Number(e.target.value) })} /></Field>
            <Button type="submit" variant="primary">Guardar</Button>
          </form>
        )}
      </Modal>

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title={`Eliminar "${deleting?.name}"`}>
        {deleting && (
          <div className="grid gap-4">
            {(usage.get(deleting.id) ?? 0) > 0 ? (
              <>
                <p className="text-sm text-ink-2">Esta categoría tiene <b>{usage.get(deleting.id)}</b> movimientos. ¿A qué categoría los pasamos?</p>
                <CategorySelect value={moveTo} onChange={setMoveTo} kind={deleting.kind} categories={db.categories.filter((c) => c.id !== deleting.id)} groups={db.category_groups} emptyLabel="Dejarlos sin categoría" />
              </>
            ) : <p className="text-sm text-ink-2">Esta categoría no tiene movimientos.</p>}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDeleting(null)}>Cancelar</Button><Button variant="danger" onClick={() => void confirmDelete()}>Eliminar</Button></div>
          </div>
        )}
      </Modal>
    </>
  )
}

function ConceptsTab() {
  const { db, insert, update, remove, updateTransaction } = useData()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<MerchantRule | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [merging, setMerging] = useState(false)
  const [mergeTarget, setMergeTarget] = useState('')
  const cats = new Map(db.categories.map((c) => [c.id, c]))

  const list = useMemo(() => {
    const n = normalizeConcept(q)
    return db.merchant_rules.filter((r) => !n || r.pattern.includes(n) || normalizeConcept(r.display_name).includes(n)).sort((a, b) => b.uses - a.uses || a.display_name.localeCompare(b.display_name, 'es'))
  }, [db.merchant_rules, q])

  async function save(r: MerchantRule) {
    const pattern = normalizeConcept(r.display_name)
    if (!pattern) return toast('Escribe el concepto', 'info')
    if (db.merchant_rules.some((x) => x.id !== r.id && x.pattern === pattern)) return toast('Ese concepto ya existe; usa "Combinar"', 'error')
    const fixed = { ...r, pattern }
    if (db.merchant_rules.some((x) => x.id === r.id)) { const { id, ...rest } = fixed; await update('merchant_rules', id, rest) }
    else await insert('merchant_rules', [fixed])
    toast('Concepto guardado')
    setEdit(null)
  }

  async function merge() {
    const target = db.merchant_rules.find((r) => r.id === mergeTarget)
    if (!target) return
    const sources = db.merchant_rules.filter((r) => selected.has(r.id) && r.id !== target.id)
    const patterns = new Set(sources.map((s) => s.pattern))
    const txs = db.transactions.filter((t) => patterns.has(normalizeConcept(t.concept)))
    for (const t of txs) await updateTransaction(t.id, { concept: target.display_name, ...(target.category_id && t.type === target.type ? { category_id: target.category_id } : {}) }, { learn: false })
    await update('merchant_rules', target.id, { uses: target.uses + sources.reduce((s, r) => s + r.uses, 0) })
    await remove('merchant_rules', sources.map((s) => s.id))
    toast(`${sources.length + 1} conceptos combinados en "${target.display_name}"; ${txs.length} movimientos renombrados`)
    setSelected(new Set()); setMerging(false)
  }

  const typeLabel = (t: TxType) => (t === 'ingreso' ? 'Ingreso' : t === 'gasto' ? 'Gasto' : 'Pago tarjeta')

  return (
    <>
      <Card>
        <p className="mb-4 text-sm text-ink-2">Estos conceptos aparecen como sugerencia al escribir un movimiento y la app los usa para categorizar sola. Se crean automáticamente cada vez que guardas o corriges un movimiento.</p>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input className="pl-9" placeholder="Buscar concepto…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Button variant="primary" onClick={() => setEdit({ id: uid(), pattern: '', display_name: '', category_id: null, type: 'gasto', account_id: null, uses: 0 })}><Plus className="size-4" /> Nuevo concepto</Button>
          <Button disabled={selected.size < 2} onClick={() => { setMergeTarget([...selected][0]); setMerging(true) }}><Combine className="size-4" /> Combinar ({selected.size})</Button>
          {selected.size > 0 && <Button variant="danger" onClick={async () => { await remove('merchant_rules', [...selected]); setSelected(new Set()); toast('Conceptos eliminados') }}><Trash2 className="size-4" /> Eliminar</Button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-muted"><tr><th className="w-8 py-2" /><th className="py-2">Concepto</th><th className="px-2 py-2">Tipo</th><th className="px-2 py-2">Categoría</th><th className="px-2 py-2 text-right">Usos</th><th className="w-20" /></tr></thead>
            <tbody className="divide-y divide-line">
              {list.slice(0, 300).map((r) => (
                <tr key={r.id}>
                  <td className="py-1.5"><input type="checkbox" aria-label="Seleccionar" checked={selected.has(r.id)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })} /></td>
                  <td className="py-1.5">{r.display_name}</td>
                  <td className="px-2 py-1.5 text-ink-2">{typeLabel(r.type)}</td>
                  <td className="px-2 py-1.5">{r.category_id ? <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: cats.get(r.category_id)?.color }} />{cats.get(r.category_id)?.name}</span> : <span className="text-muted">—</span>}</td>
                  <td className="tabular px-2 py-1.5 text-right text-ink-2">{r.uses}</td>
                  <td className="py-1.5"><div className="flex justify-end"><IconButton label="Editar" onClick={() => setEdit(r)}><Pencil className="size-4" /></IconButton><IconButton label="Eliminar" onClick={() => void remove('merchant_rules', [r.id])}><Trash2 className="size-4" /></IconButton></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length > 300 && <p className="pt-3 text-center text-xs text-muted">Mostrando 300 de {list.length}. Usa la búsqueda.</p>}
        </div>
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Concepto guardado">
        {edit && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(edit) }}>
            <Field label="Concepto" hint="Si un movimiento contiene este texto, se le sugiere la categoría."><Input autoFocus value={edit.display_name} onChange={(e) => setEdit({ ...edit, display_name: e.target.value })} /></Field>
            <Field label="Tipo">
              <Select value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as TxType, category_id: null })}>
                <option value="gasto">Gasto</option><option value="ingreso">Ingreso</option><option value="pago_tarjeta">Pago tarjeta</option>
              </Select>
            </Field>
            {edit.type !== 'pago_tarjeta' && <Field label="Categoría por defecto"><CategorySelect value={edit.category_id} onChange={(id) => setEdit({ ...edit, category_id: id })} kind={edit.type} categories={db.categories} groups={db.category_groups} /></Field>}
            <Field label="Cuenta por defecto">
              <Select value={edit.account_id ?? ''} onChange={(e) => setEdit({ ...edit, account_id: e.target.value || null })}>
                <option value="">Ninguna</option>{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </Field>
            <Button type="submit" variant="primary">Guardar</Button>
          </form>
        )}
      </Modal>

      <Modal open={merging} onClose={() => setMerging(false)} title="Combinar conceptos">
        <div className="grid gap-4">
          <p className="text-sm text-ink-2">Elige el concepto que se queda. Los demás se eliminan y sus movimientos pasan a llamarse igual.</p>
          <Select value={mergeTarget} onChange={(e) => setMergeTarget(e.target.value)}>
            {db.merchant_rules.filter((r) => selected.has(r.id)).map((r) => <option key={r.id} value={r.id}>{r.display_name}</option>)}
          </Select>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setMerging(false)}>Cancelar</Button><Button variant="primary" onClick={() => void merge()}>Combinar</Button></div>
        </div>
      </Modal>
    </>
  )
}
