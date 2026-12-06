import { useEffect, useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useData } from '../state/DataContext'
import { useToast } from '../state/Toast'
import { todayIso, uid } from '../lib/format'
import { matchRule } from '../lib/rules'
import type { Transaction, TxType } from '../lib/types'
import { Badge, Button, Field, Modal, Segmented, Select, Textarea } from './ui'
import { CategorySelect, ConceptInput, DateInput, MoneyInput } from './inputs'

export type FormMode = { kind: 'new'; preset?: Partial<Transaction> } | { kind: 'edit'; tx: Transaction } | { kind: 'duplicate'; tx: Transaction }

export function TransactionForm({ mode, onClose }: { mode: FormMode | null; onClose: () => void }) {
  return (
    <Modal open={!!mode} onClose={onClose} title={mode?.kind === 'edit' ? 'Editar movimiento' : 'Nuevo movimiento'}>
      {mode && <FormBody key={mode.kind + ('tx' in mode ? mode.tx.id : '')} mode={mode} onClose={onClose} />}
    </Modal>
  )
}

function FormBody({ mode, onClose }: { mode: FormMode; onClose: () => void }) {
  const { db, addTransactions, updateTransaction } = useData()
  const toast = useToast()
  const debit = db.accounts.find((a) => a.kind === 'debito' && a.active)
  const credit = db.accounts.find((a) => a.kind === 'credito' && a.active)
  const base: Partial<Transaction> = mode.kind === 'new' ? mode.preset ?? {} : mode.tx

  const [date, setDate] = useState(mode.kind === 'edit' ? mode.tx.date : base.date ?? todayIso())
  const [concept, setConcept] = useState(base.concept ?? '')
  const [type, setType] = useState<TxType>(base.type ?? 'gasto')
  const [categoryId, setCategoryId] = useState<string | null>(base.category_id ?? null)
  const [suggested, setSuggested] = useState(mode.kind === 'edit' ? mode.tx.category_suggested : false)
  const [accountId, setAccountId] = useState(base.account_id ?? debit?.id ?? db.accounts[0]?.id ?? '')
  const [fromId, setFromId] = useState<string | null>(base.from_account_id ?? debit?.id ?? null)
  const [amount, setAmount] = useState<number | null>(base.amount ?? null)
  const [notes, setNotes] = useState(base.notes ?? '')
  // Reembolso = ingreso que devuelve un gasto (ej. amigos te pagan su parte de una cena)
  const [refund, setRefund] = useState(base.type === 'ingreso' && db.categories.find((c) => c.id === base.category_id)?.kind === 'gasto')
  const [touchedCat, setTouchedCat] = useState(!!base.category_id)
  const catKind = type === 'ingreso' && refund ? 'gasto' : type === 'pago_tarjeta' ? null : type
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Al cambiar a "pago de tarjeta", la cuenta destino es la tarjeta de crédito
  useEffect(() => {
    if (type === 'pago_tarjeta') {
      const acc = db.accounts.find((a) => a.id === accountId)
      if (acc?.kind !== 'credito' && credit) setAccountId(credit.id)
      setCategoryId(null)
    } else {
      if (type !== 'ingreso') setRefund(false)
      const c = categoryId ? db.categories.find((x) => x.id === categoryId) : null
      if (c && c.kind !== catKind) { setCategoryId(null); setSuggested(false) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, refund])

  // Sugerencia automática de categoría según el concepto
  const suggestion = useMemo(() => (concept.trim().length >= 2 ? matchRule(concept, db.merchant_rules) : null), [concept, db.merchant_rules])
  useEffect(() => {
    if (touchedCat || !suggestion) return
    const r = suggestion.rule
    if (r.type === 'pago_tarjeta') { setType('pago_tarjeta'); return }
    const c = r.category_id ? db.categories.find((x) => x.id === r.category_id) : null
    if (c) {
      const isRef = r.type === 'ingreso' && c.kind === 'gasto'
      setType(isRef ? 'ingreso' : c.kind); setRefund(isRef); setCategoryId(c.id); setSuggested(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion?.rule.id, touchedCat])

  const accountOptions = type === 'pago_tarjeta' ? db.accounts.filter((a) => a.kind === 'credito') : db.accounts
  const activeAccounts = accountOptions.filter((a) => a.active || a.id === accountId)

  async function save(again: boolean) {
    setError(null)
    if (!date) return setError('Escribe una fecha válida (dd/mm/aaaa).')
    if (!concept.trim()) return setError('Escribe el concepto.')
    if (!amount || amount <= 0) return setError('Escribe un valor mayor a cero.')
    if (!accountId) return setError('Elige la cuenta.')
    const tx: Transaction = {
      id: mode.kind === 'edit' ? mode.tx.id : uid(),
      date, concept: concept.trim(), type, amount,
      category_id: type === 'pago_tarjeta' ? null : categoryId,
      account_id: accountId,
      from_account_id: type === 'pago_tarjeta' ? fromId : null,
      notes: notes.trim(),
      tags: mode.kind === 'edit' ? mode.tx.tags : [],
      source: mode.kind === 'edit' ? mode.tx.source : 'manual',
      category_suggested: false, // al guardar, el usuario confirma la categoría
      created_at: mode.kind === 'edit' ? mode.tx.created_at : new Date().toISOString(),
    }
    setSaving(true)
    try {
      if (mode.kind === 'edit') {
        const { id: _id, ...patch } = tx
        void _id
        await updateTransaction(tx.id, patch)
        toast('Movimiento actualizado')
        onClose()
      } else {
        await addTransactions([tx])
        toast('Movimiento guardado')
        if (again) {
          setConcept(''); setAmount(null); setNotes(''); setCategoryId(null); setTouchedCat(false); setSuggested(false)
          document.getElementById('tx-concept')?.focus()
        } else onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(false) }}>
      <Segmented value={type} onChange={setType} className="w-full [&>button]:flex-1"
        options={[{ value: 'gasto', label: 'Gasto' }, { value: 'ingreso', label: 'Ingreso' }, { value: 'pago_tarjeta', label: 'Pago tarjeta' }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fecha"><DateInput value={date} onChange={setDate} required /></Field>
        <Field label="Valor"><MoneyInput value={amount} onChange={setAmount} /></Field>
      </div>
      <Field label="Concepto">
        <ConceptInput id="tx-concept" value={concept} onChange={setConcept} rules={db.merchant_rules}
          onPick={(r) => {
            if (r.type === 'pago_tarjeta') setType('pago_tarjeta')
            else if (r.category_id) {
              const c = db.categories.find((x) => x.id === r.category_id)
              if (c) {
                const isRef = r.type === 'ingreso' && c.kind === 'gasto'
                setType(isRef ? 'ingreso' : c.kind); setRefund(isRef); setCategoryId(c.id); setSuggested(false); setTouchedCat(true)
              }
            }
            if (r.account_id && db.accounts.some((a) => a.id === r.account_id && a.active) && r.type !== 'pago_tarjeta') setAccountId(r.account_id)
          }} />
      </Field>
      {type !== 'pago_tarjeta' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={refund ? 'Categoría del gasto que te devuelven' : 'Categoría'}>
            <CategorySelect value={categoryId} kind={catKind} categories={db.categories} groups={db.category_groups}
              onChange={(v) => { setCategoryId(v); setTouchedCat(true); setSuggested(false) }} />
            {suggested && categoryId && <Badge tone="brand" className="mt-1 w-fit"><Sparkles className="size-3" /> Sugerida según el concepto</Badge>}
          </Field>
          <Field label="Cuenta">
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tarjeta que pagas">
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Pagada desde" hint="No cuenta como gasto: solo mueve dinero a la tarjeta.">
            <Select value={fromId ?? ''} onChange={(e) => setFromId(e.target.value || null)}>
              {db.accounts.filter((a) => a.kind === 'debito').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="">Otra cuenta / otra persona</option>
            </Select>
          </Field>
        </div>
      )}
      {type === 'ingreso' && (
        <label className="flex items-start gap-2 rounded-lg border border-line bg-surface-2/50 p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={refund} onChange={(e) => { setRefund(e.target.checked); setCategoryId(null); setSuggested(false) }} />
          <span>
            <span className="font-medium">Es un reembolso de un gasto</span>
            <span className="block text-xs text-muted">Ej.: pagaste la cena con la tarjeta y tus amigos te transfieren su parte. No cuenta como ingreso: se resta del gasto de la categoría que elijas.</span>
          </span>
        </label>
      )}
      <Field label="Notas (opcional)"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {error && <p className="text-sm text-neg" role="alert">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        {mode.kind !== 'edit' && <Button type="button" disabled={saving} onClick={() => void save(true)}>Guardar y agregar otro</Button>}
        <Button type="submit" variant="primary" disabled={saving}>Guardar</Button>
      </div>
    </form>
  )
}
