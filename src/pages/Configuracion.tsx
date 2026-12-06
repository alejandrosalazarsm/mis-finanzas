import { useState } from 'react'
import { Cloud, CloudOff, Download, FileSpreadsheet, LogOut, Pencil, Plus, Repeat, Scale, Trash2 } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { useAuth } from '../state/Auth'
import { isCloud } from '../lib/backend'
import { money, todayIso, uid } from '../lib/format'
import { decodeExcelDate, downloadText, readSheetRows } from '../lib/exporter'
import { balances } from '../lib/analytics'
import { parseFinanzasSheet, type ExcelImportResult } from '../lib/importExcel'
import type { Account, Recurring, TxType } from '../lib/types'
import { Badge, Button, Card, Field, IconButton, Input, Modal, PageHeader, Select } from '../components/ui'
import { CategorySelect, MoneyInput } from '../components/inputs'
import { TelegramLink } from '../components/TelegramLink'

export default function Configuracion() {
  const { email, signOut } = useAuth()
  return (
    <>
      <PageHeader title="Configuración" />
      <div className="grid gap-6">
        <Card title="Almacenamiento" subtitle={isCloud ? 'Tus datos se guardan en la nube (Supabase), protegidos con tu usuario.' : 'Modo local: los datos solo están en este navegador. Configura Supabase (ver README) para usarlos en el celular y el PC.'}
          action={isCloud ? <Badge tone="pos"><Cloud className="size-3" /> Nube</Badge> : <Badge tone="warn"><CloudOff className="size-3" /> Local</Badge>}>
          {isCloud && <div className="flex items-center justify-between gap-3 text-sm"><span className="text-ink-2">Sesión: {email}</span><Button size="sm" onClick={() => void signOut()}><LogOut className="size-4" /> Cerrar sesión</Button></div>}
        </Card>
        <Accounts />
        {isCloud && <TelegramLink />}
        <ExcelImport />
        <RecurringSection />
        <Backup />
      </div>
    </>
  )
}

/** Ajusta el saldo inicial para que el saldo de HOY sea igual al que muestra el banco. */
export function AdjustBalance({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const { db, update } = useData()
  const toast = useToast()
  const current = account ? balances(db.accounts, db.transactions).get(account.id) ?? 0 : 0
  const [target, setTarget] = useState<number | null>(null)
  return (
    <Modal open={!!account} onClose={onClose} title={`Ajustar saldo · ${account?.name ?? ''}`}>
      {account && (
        <form className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault()
          if (target == null) return
          await update('accounts', account.id, { initial_balance: Math.round((account.initial_balance + target - current) * 100) / 100 })
          toast('Saldo ajustado'); setTarget(null); onClose()
        }}>
          <p className="text-sm text-ink-2">Según la app, {account.kind === 'credito' ? 'la deuda' : 'el saldo'} hoy es <b>{money(current)}</b>. Escribe el valor real que muestra tu banco; la app corrige el {account.kind === 'credito' ? 'saldo de deuda' : 'saldo'} inicial para que cuadre, sin tocar tus movimientos.</p>
          <Field label={account.kind === 'credito' ? 'Deuda real hoy' : 'Saldo real hoy'}><MoneyInput value={target} onChange={setTarget} autoFocus /></Field>
          {target != null && <p className="text-sm text-muted">Diferencia: {money(target - current)}</p>}
          <Button type="submit" variant="primary" disabled={target == null}>Ajustar</Button>
        </form>
      )}
    </Modal>
  )
}

function Accounts() {
  const { db, insert, update } = useData()
  const toast = useToast()
  const [edit, setEdit] = useState<Account | null>(null)
  const [adjust, setAdjust] = useState<Account | null>(null)
  const bal = balances(db.accounts, db.transactions)
  async function save(a: Account) {
    if (!a.name.trim()) return
    if (db.accounts.some((x) => x.id === a.id)) { const { id, ...rest } = a; await update('accounts', id, rest) } else await insert('accounts', [a])
    toast('Cuenta guardada'); setEdit(null)
  }
  const day = (v: string) => { const n = Number(v); return n >= 1 && n <= 31 ? n : null }
  return (
    <Card title="Cuentas" subtitle="Débito: saldo inicial = dinero que había al empezar. Crédito: deuda inicial."
      action={<Button size="sm" onClick={() => setEdit({ id: uid(), name: '', kind: 'debito', initial_balance: 0, credit_limit: null, cut_day: null, pay_day: null, active: true })}><Plus className="size-4" /> Cuenta</Button>}>
      <ul className="divide-y divide-line">
        {db.accounts.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div>
              <p className="font-medium">{a.name} {!a.active && <Badge>inactiva</Badge>}</p>
              <p className="text-xs text-muted">{a.kind === 'debito' ? 'Débito' : 'Crédito'} · {a.kind === 'debito' ? 'saldo' : 'deuda'} inicial {money(a.initial_balance)}{a.credit_limit ? ` · cupo ${money(a.credit_limit)}` : ''}{a.cut_day ? ` · corte día ${a.cut_day}` : ''}{a.pay_day ? ` · pago día ${a.pay_day}` : ''}</p>
            </div>
            <div className="flex items-center gap-1">
              <span className="tabular mr-2 text-ink-2">{money(bal.get(a.id) ?? 0)}</span>
              <IconButton label="Ajustar saldo al del banco" onClick={() => setAdjust(a)}><Scale className="size-4" /></IconButton>
              <IconButton label="Editar cuenta" onClick={() => setEdit(a)}><Pencil className="size-4" /></IconButton>
            </div>
          </li>
        ))}
      </ul>
      <AdjustBalance account={adjust} onClose={() => setAdjust(null)} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Cuenta">
        {edit && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(edit) }}>
            <Field label="Nombre"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Tipo"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Account['kind'] })}><option value="debito">Débito</option><option value="credito">Tarjeta de crédito</option></Select></Field>
            <Field label={edit.kind === 'debito' ? 'Saldo inicial' : 'Deuda inicial'}><MoneyInput value={edit.initial_balance} onChange={(v) => setEdit({ ...edit, initial_balance: v ?? 0 })} /></Field>
            {edit.kind === 'credito' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Cupo total"><MoneyInput value={edit.credit_limit} onChange={(v) => setEdit({ ...edit, credit_limit: v })} /></Field>
                <Field label="Día de corte"><Input inputMode="numeric" value={edit.cut_day ?? ''} onChange={(e) => setEdit({ ...edit, cut_day: day(e.target.value) })} /></Field>
                <Field label="Día límite de pago"><Input inputMode="numeric" value={edit.pay_day ?? ''} onChange={(e) => setEdit({ ...edit, pay_day: day(e.target.value) })} /></Field>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Activa</label>
            <Button type="submit" variant="primary">Guardar</Button>
          </form>
        )}
      </Modal>
    </Card>
  )
}

function ExcelImport() {
  const { db, insert, update } = useData()
  const toast = useToast()
  const [res, setRes] = useState<ExcelImportResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [year, setYear] = useState(Number(todayIso().slice(0, 4)))
  const debit = db.accounts.find((a) => a.kind === 'debito')
  const credit = db.accounts.find((a) => a.kind === 'credito')

  async function onFile(f?: File) {
    if (!f || !debit || !credit) return
    setBusy(true)
    try {
      const { rows, sheets } = await readSheetRows(f, 'FINANZAS 2026')
      const sheet = sheets.find((s) => /finanzas/i.test(s))
      const data = sheet && sheet !== 'FINANZAS 2026' ? (await readSheetRows(f, sheet)).rows : rows
      const r = parseFinanzasSheet(data, { year, debitId: debit.id, creditId: credit.id, categories: db.categories, rules: db.merchant_rules, existing: db.transactions, makeId: uid, decodeDate: decodeExcelDate, nowIso: new Date().toISOString() })
      setRes(r)
    } catch (e) {
      toast('No se pudo leer el archivo: ' + (e instanceof Error ? e.message : String(e)), 'error')
    } finally { setBusy(false) }
  }

  async function apply() {
    if (!res || !debit || !credit) return
    setBusy(true)
    try {
      const hasPrior = db.transactions.some((t) => t.date < `${year}-01-01`)
      if (!hasPrior && res.initialDebit != null) await update('accounts', debit.id, { initial_balance: Math.round(res.initialDebit * 100) / 100 })
      if (!hasPrior && res.initialCredit != null) await update('accounts', credit.id, { initial_balance: Math.round(res.initialCredit * 100) / 100 })
      await insert('merchant_rules', res.newRules)
      await insert('transactions', res.transactions)
      toast(`${res.transactions.length} movimientos importados`)
      setRes(null)
    } finally { setBusy(false) }
  }

  return (
    <Card title="Importar Excel de finanzas" subtitle='Lee la hoja "FINANZAS 2026" de tu Excel (columnas de débito B–G y de crédito I–N). Las columnas de Karina se ignoran. El archivo se procesa en tu navegador.'>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Año a importar"><Input className="w-28" inputMode="numeric" value={year} onChange={(e) => setYear(Number(e.target.value) || year)} /></Field>
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:opacity-90">
          <FileSpreadsheet className="size-4" /> {busy ? 'Leyendo…' : 'Elegir archivo Excel'}
          <input type="file" accept=".xlsx,.xlsm,.xls" className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </div>
      <Modal open={!!res} onClose={() => setRes(null)} title="Vista previa de la importación">
        {res && (
          <div className="grid gap-4 text-sm">
            <ul className="grid grid-cols-2 gap-2">
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.transactions.length}</b><br />movimientos nuevos</li>
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.stats.gastos}</b> gastos · <b>{res.stats.ingresos}</b> ingresos<br /><b>{res.stats.pagosTarjeta}</b> pagos de tarjeta</li>
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.stats.sugeridas}</b><br />categorías sugeridas por concepto</li>
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.stats.sinCategoria}</b><br />quedan sin categoría</li>
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.stats.fechasCorregidas}</b><br />fechas con día/mes invertidos corregidas</li>
              <li className="rounded-lg bg-surface-2 p-3"><b className="tabular text-lg">{res.stats.pagosEmparejados}</b><br />pagos de tarjeta emparejados (no se duplican)</li>
            </ul>
            <p className="text-ink-2">Saldo inicial débito: <b>{res.initialDebit != null ? money(res.initialDebit) : '—'}</b> · Deuda inicial tarjeta: <b>{res.initialCredit != null ? money(res.initialCredit) : '—'}</b> (al 31/12/{year - 1}).</p>
            <p className="text-ink-2">Se crearán <b>{res.newRules.length}</b> conceptos guardados a partir de lo que ya tenías categorizado.</p>
            {res.stats.duplicadosOmitidos > 0 && <p className="text-warn">{res.stats.duplicadosOmitidos} movimientos ya existían y se omiten.</p>}
            {res.warnings.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer">{res.warnings.length} avisos</summary><ul className="mt-2 list-disc pl-5">{res.warnings.slice(0, 30).map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
            <p className="text-xs text-muted">Después de importar, revisa Movimientos → "Por categorizar".</p>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setRes(null)}>Cancelar</Button><Button variant="primary" disabled={busy || !res.transactions.length} onClick={() => void apply()}>Importar</Button></div>
          </div>
        )}
      </Modal>
    </Card>
  )
}

function RecurringSection() {
  const { db, insert, update, remove } = useData()
  const toast = useToast()
  const [edit, setEdit] = useState<Recurring | null>(null)
  const debit = db.accounts.find((a) => a.kind === 'debito')
  const cats = new Map(db.categories.map((c) => [c.id, c]))
  async function save(r: Recurring) {
    if (!r.concept.trim() || !r.amount) return toast('Completa concepto y valor', 'info')
    if (db.recurring.some((x) => x.id === r.id)) { const { id, ...rest } = r; await update('recurring', id, rest) } else await insert('recurring', [r])
    toast('Recurrente guardado. Se registrará automáticamente cada mes.'); setEdit(null)
  }
  return (
    <Card title="Movimientos recurrentes" subtitle="Pagos fijos (hipoteca, Tigo, administración…) que se registran solos cada mes, el día indicado."
      action={<Button size="sm" onClick={() => setEdit({ id: uid(), concept: '', type: 'gasto', category_id: null, account_id: debit?.id ?? '', from_account_id: null, amount: 0, day_of_month: 1, active: true, last_generated: todayIso().slice(0, 7) })}><Plus className="size-4" /> Recurrente</Button>}>
      {db.recurring.length ? (
        <ul className="divide-y divide-line">
          {db.recurring.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div>
                <p className="font-medium"><Repeat className="mr-1 inline size-3.5 text-muted" />{r.concept} {!r.active && <Badge>pausado</Badge>}</p>
                <p className="text-xs text-muted">Día {r.day_of_month} · {money(r.amount)} · {r.category_id ? cats.get(r.category_id)?.name : r.type === 'pago_tarjeta' ? 'Pago tarjeta' : 'Sin categoría'}</p>
              </div>
              <div className="flex"><IconButton label="Editar" onClick={() => setEdit(r)}><Pencil className="size-4" /></IconButton><IconButton label="Eliminar" onClick={() => void remove('recurring', [r.id])}><Trash2 className="size-4" /></IconButton></div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No hay recurrentes.</p>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Movimiento recurrente">
        {edit && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(edit) }}>
            <Field label="Concepto"><Input value={edit.concept} onChange={(e) => setEdit({ ...edit, concept: e.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo"><Select value={edit.type} onChange={(e) => { const t = e.target.value as TxType; const cc = db.accounts.find((a) => a.kind === 'credito'); setEdit({ ...edit, type: t, category_id: null, account_id: t === 'pago_tarjeta' ? cc?.id ?? edit.account_id : edit.account_id, from_account_id: t === 'pago_tarjeta' ? debit?.id ?? null : null }) }}><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option><option value="pago_tarjeta">Pago tarjeta</option></Select></Field>
              <Field label="Valor"><MoneyInput value={edit.amount || null} onChange={(v) => setEdit({ ...edit, amount: v ?? 0 })} /></Field>
              {edit.type !== 'pago_tarjeta' && <Field label="Categoría"><CategorySelect value={edit.category_id} onChange={(id) => setEdit({ ...edit, category_id: id })} kind={edit.type} categories={db.categories} groups={db.category_groups} /></Field>}
              <Field label={edit.type === 'pago_tarjeta' ? 'Tarjeta' : 'Cuenta'}><Select value={edit.account_id} onChange={(e) => setEdit({ ...edit, account_id: e.target.value })}>{db.accounts.filter((a) => edit.type !== 'pago_tarjeta' || a.kind === 'credito').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
              <Field label="Día del mes" hint="Si el mes tiene menos días, se usa el último."><Input inputMode="numeric" value={edit.day_of_month} onChange={(e) => setEdit({ ...edit, day_of_month: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Activo</label>
            <p className="text-xs text-muted">Empieza a registrarse a partir del próximo mes. Puedes editar o eliminar cada movimiento generado.</p>
            <Button type="submit" variant="primary">Guardar</Button>
          </form>
        )}
      </Modal>
    </Card>
  )
}

function Backup() {
  const { db, remove } = useData()
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  return (
    <Card title="Respaldo y datos" subtitle="Descarga una copia completa de tus datos (archivo JSON). Guárdala en un lugar privado.">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => downloadText(JSON.stringify({ version: 1, exportado: new Date().toISOString(), datos: db }, null, 2), `respaldo-finanzas-${todayIso()}.json`)}><Download className="size-4" /> Descargar respaldo</Button>
        <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 className="size-4" /> Borrar todos los movimientos</Button>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Borrar todos los movimientos">
        <p className="text-sm text-ink-2">Se borrarán los <b>{db.transactions.length}</b> movimientos. Categorías, cuentas y conceptos se conservan. Descarga un respaldo antes. No se puede deshacer.</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirm(false)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { await remove('transactions', db.transactions.map((t) => t.id)); setConfirm(false); toast('Movimientos borrados') }}>Borrar todo</Button></div>
      </Modal>
    </Card>
  )
}
