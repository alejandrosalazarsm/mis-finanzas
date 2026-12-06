import { useMemo, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { decodeExcelDate, readSheetRows } from '../lib/exporter'
import { buildBankRows, guessMapping, type BankRow } from '../lib/importBank'
import { isoToDmy, money, uid } from '../lib/format'
import type { BankMapping, Transaction, TxType } from '../lib/types'
import { Badge, Button, cx, Field, Modal, Select } from './ui'
import { CategorySelect } from './inputs'

type Step = 'archivo' | 'columnas' | 'revisar'

export function BankImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Importar extracto bancario" wide>
      {open && <Wizard onClose={onClose} />}
    </Modal>
  )
}

function Wizard({ onClose }: { onClose: () => void }) {
  const { db, insert, update, addTransactions, learn } = useData()
  const toast = useToast()
  const [step, setStep] = useState<Step>('archivo')
  const [accountId, setAccountId] = useState(db.accounts.find((a) => a.active)?.id ?? '')
  const [rows, setRows] = useState<unknown[][]>([])
  const [fileName, setFileName] = useState('')
  const [map, setMap] = useState<BankMapping | null>(null)
  const [items, setItems] = useState<BankRow[]>([])
  const [busy, setBusy] = useState(false)
  const account = db.accounts.find((a) => a.id === accountId)
  const profile = db.import_profiles.find((p) => p.account_id === accountId)
  const credit = db.accounts.find((a) => a.kind === 'credito' && a.active)

  async function onFile(f: File | undefined) {
    if (!f) return
    try {
      const { rows } = await readSheetRows(f)
      setRows(rows)
      setFileName(f.name)
      setMap(profile?.mapping ?? guessMapping(rows))
      setStep('columnas')
    } catch (e) {
      toast('No se pudo leer el archivo: ' + (e instanceof Error ? e.message : String(e)), 'error')
    }
  }

  const ncols = useMemo(() => Math.max(0, ...rows.slice(0, 40).map((r) => r?.length ?? 0)), [rows])
  const colOpts = Array.from({ length: ncols }, (_, i) => {
    const h = map ? rows[map.headerRow]?.[i] : null
    return { value: i, label: `${String.fromCharCode(65 + (i % 26))}${h ? ` · ${String(h).slice(0, 24)}` : ''}` }
  })

  function toReview() {
    if (!map || !account) return
    const built = buildBankRows(rows, map, account, { categories: db.categories, rules: db.merchant_rules, existing: db.transactions, decode: decodeExcelDate })
    if (!built.length) return toast('No se encontraron movimientos con esas columnas. Revisa la fila de encabezados y las columnas.', 'error')
    setItems(built)
    setStep('revisar')
  }

  const setItem = (key: number, patch: Partial<BankRow>) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  const chosen = items.filter((i) => i.include)

  async function save() {
    if (!account || !map) return
    setBusy(true)
    try {
      const now = new Date().toISOString()
      const txs: Transaction[] = chosen.map((i) => {
        const isPay = i.type === 'pago_tarjeta'
        const toCard = isPay && account.kind === 'debito'
        return {
          id: uid(), date: i.date, concept: i.concept, type: i.type, amount: i.amount,
          category_id: isPay ? null : i.category_id,
          account_id: toCard ? credit?.id ?? account.id : account.id,
          from_account_id: isPay ? (account.kind === 'debito' ? account.id : null) : null,
          notes: '', tags: [], source: 'import_banco', category_suggested: !isPay && i.suggested && !!i.category_id, created_at: now,
        }
      })
      await addTransactions(txs, { learn: false })
      await learn(txs.filter((t) => t.category_id && !t.category_suggested))
      if (profile) await update('import_profiles', profile.id, { mapping: map })
      else await insert('import_profiles', [{ id: uid(), account_id: account.id, mapping: map }])
      toast(`${txs.length} movimientos importados en ${account.name}`)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  if (step === 'archivo') {
    return (
      <div className="grid gap-5">
        <p className="text-sm text-ink-2">Descarga el extracto de tu banco en Excel o CSV y súbelo aquí. La primera vez te pedimos indicar las columnas; la app lo recuerda para la próxima. El archivo se lee en tu navegador.</p>
        <Field label="¿De qué cuenta es el extracto?">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {db.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line p-8 text-center hover:bg-surface-2">
          <FileSpreadsheet className="size-8 text-muted" />
          <span className="font-medium">Elegir archivo (.xlsx, .xls o .csv)</span>
          {profile && <span className="text-xs text-muted">Se usará el formato guardado para esta cuenta.</span>}
          <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
      </div>
    )
  }

  if (step === 'columnas' && map) {
    const set = (p: Partial<BankMapping>) => setMap({ ...map, ...p })
    const sel = (label: string, key: 'dateCol' | 'conceptCol' | 'amountCol' | 'debitCol' | 'creditCol') => (
      <Field label={label}>
        <Select value={map[key]} onChange={(e) => set({ [key]: Number(e.target.value) })}>
          {colOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </Field>
    )
    return (
      <div className="grid gap-5">
        <p className="text-sm text-ink-2">Archivo: <b>{fileName}</b>. Indica qué columna es cada dato. Abajo ves las primeras filas.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Fila de encabezados">
            <Select value={map.headerRow} onChange={(e) => set({ headerRow: Number(e.target.value) })}>
              {rows.slice(0, 30).map((r, i) => <option key={i} value={i}>Fila {i + 1}: {(r ?? []).filter((c) => c != null).slice(0, 3).join(' | ').slice(0, 40)}</option>)}
            </Select>
          </Field>
          {sel('Columna de fecha', 'dateCol')}
          <Field label="Formato de fecha">
            <Select value={map.dateFormat} onChange={(e) => set({ dateFormat: e.target.value as BankMapping['dateFormat'] })}>
              <option value="dmy">dd/mm/aaaa</option>
              <option value="ymd">aaaa/mm/dd</option>
              <option value="mdy">mm/dd/aaaa</option>
            </Select>
          </Field>
          {sel('Columna de concepto', 'conceptCol')}
          <Field label="¿Cómo vienen los valores?">
            <Select value={map.amountMode} onChange={(e) => set({ amountMode: e.target.value as BankMapping['amountMode'] })}>
              <option value="single">Una columna de valor</option>
              <option value="split">Dos columnas (cargos y abonos)</option>
            </Select>
          </Field>
          {map.amountMode === 'single' ? (
            <>
              {sel('Columna de valor', 'amountCol')}
              <Field label="Los gastos/cargos aparecen como">
                <Select value={map.chargesNegative ? 'neg' : 'pos'} onChange={(e) => set({ chargesNegative: e.target.value === 'neg' })}>
                  <option value="neg">Números negativos (−45.000)</option>
                  <option value="pos">Números positivos (45.000)</option>
                </Select>
              </Field>
            </>
          ) : (
            <>
              {sel('Columna de cargos (salidas)', 'debitCol')}
              {sel('Columna de abonos (entradas)', 'creditCol')}
            </>
          )}
        </div>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-xs">
            <tbody>
              {rows.slice(map.headerRow, map.headerRow + 8).map((r, i) => (
                <tr key={i} className={cx('border-b border-line', i === 0 && 'bg-surface-2 font-semibold')}>
                  {Array.from({ length: ncols }, (_, c) => (
                    <td key={c} className={cx('max-w-48 truncate px-2 py-1.5', [map.dateCol, map.conceptCol, ...(map.amountMode === 'single' ? [map.amountCol] : [map.debitCol, map.creditCol])].includes(c) && 'bg-brand-soft/60')}>{r?.[c] == null ? '' : String(r[c])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between">
          <Button variant="ghost" onClick={() => setStep('archivo')}>Atrás</Button>
          <Button variant="primary" onClick={toReview}>Continuar</Button>
        </div>
      </div>
    )
  }

  const dups = items.filter((i) => i.duplicate).length
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge tone="brand">{chosen.length} a importar</Badge>
        {dups > 0 && <Badge tone="warn">{dups} posibles duplicados (desmarcados)</Badge>}
        <Badge>{items.filter((i) => i.suggested).length} con categoría sugerida</Badge>
      </div>
      <div className="max-h-[55vh] overflow-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-2 text-left text-xs uppercase text-muted">
            <tr><th className="w-10 px-3 py-2"><input type="checkbox" aria-label="Todos" checked={items.every((i) => i.include)} onChange={(e) => setItems((l) => l.map((x) => ({ ...x, include: e.target.checked })))} /></th><th className="px-2 py-2">Fecha</th><th className="px-2 py-2">Concepto</th><th className="px-2 py-2">Tipo</th><th className="px-2 py-2">Categoría</th><th className="px-2 py-2 text-right">Valor</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.map((i) => (
              <tr key={i.key} className={cx(!i.include && 'opacity-50')}>
                <td className="px-3 py-1.5"><input type="checkbox" aria-label="Incluir" checked={i.include} onChange={(e) => setItem(i.key, { include: e.target.checked })} /></td>
                <td className="tabular whitespace-nowrap px-2 py-1.5">{isoToDmy(i.date)}</td>
                <td className="max-w-64 px-2 py-1.5"><span className="block truncate" title={i.concept}>{i.concept}</span>{i.duplicate && <Badge tone="warn">ya existe</Badge>}</td>
                <td className="px-2 py-1.5">
                  <Select className="h-8 w-36" value={i.refund ? 'reembolso' : i.type} onChange={(e) => { const v = e.target.value; setItem(i.key, { type: v === 'reembolso' ? 'ingreso' : (v as TxType), refund: v === 'reembolso', category_id: null, suggested: false }) }}>
                    <option value="gasto">Gasto</option><option value="ingreso">Ingreso</option><option value="reembolso">Reembolso</option><option value="pago_tarjeta">Pago tarjeta</option>
                  </Select>
                </td>
                <td className="min-w-48 px-2 py-1.5">
                  {i.type === 'pago_tarjeta' ? <span className="text-muted">—</span> : (
                    <div className="flex items-center gap-1">
                      <CategorySelect value={i.category_id} kind={i.refund ? 'gasto' : i.type} categories={db.categories} groups={db.category_groups} onChange={(id) => setItem(i.key, { category_id: id, suggested: false })} />
                      {i.suggested && <Badge tone="brand">sugerida</Badge>}
                    </div>
                  )}
                </td>
                <td className="tabular whitespace-nowrap px-2 py-1.5 text-right">{money(i.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-between">
        <Button variant="ghost" onClick={() => setStep('columnas')}>Atrás</Button>
        <Button variant="primary" disabled={busy || !chosen.length} onClick={() => void save()}>Importar {chosen.length} movimientos</Button>
      </div>
    </div>
  )
}
