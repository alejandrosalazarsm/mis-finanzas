import * as XLSX from 'xlsx'
import { isoToDmy } from './format'
import type { Account, Category, Transaction } from './types'
import { isRefund } from './analytics'

const TYPE_LABEL = { ingreso: 'Ingreso', gasto: 'Gasto', pago_tarjeta: 'Pago tarjeta' } as const

export function txRows(txs: Transaction[], cats: Map<string, Category>, accounts: Account[]) {
  const acc = new Map(accounts.map((a) => [a.id, a.name]))
  return txs.map((t) => ({
    Fecha: isoToDmy(t.date),
    Concepto: t.concept,
    Tipo: isRefund(t) ? 'Reembolso' : TYPE_LABEL[t.type],
    Categoría: t.category_id ? cats.get(t.category_id)?.name ?? '' : '',
    Cuenta: acc.get(t.account_id) ?? '',
    'Pagada desde': t.from_account_id ? acc.get(t.from_account_id) ?? '' : '',
    Valor: t.type === 'ingreso' ? t.amount : -t.amount,
    Notas: t.notes,
  }))
}

export function downloadXlsx(rows: Record<string, unknown>[], sheet: string, filename: string) {
  const ws = XLSX.utils.json_to_sheet(rows)
  ws['!cols'] = Object.keys(rows[0] ?? {}).map((k) => ({ wch: k === 'Concepto' || k === 'Notas' ? 40 : 16 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheet)
  XLSX.writeFile(wb, filename)
}

export function downloadCsv(rows: Record<string, unknown>[], filename: string) {
  const ws = XLSX.utils.json_to_sheet(rows)
  const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' })
  downloadText('﻿' + csv, filename, 'text/csv;charset=utf-8')
}

export function downloadText(text: string, filename: string, type = 'application/json') {
  const blob = new Blob([text], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Lee un archivo Excel/CSV del navegador como filas (matriz) */
export async function readSheetRows(file: File, sheetName?: string): Promise<{ rows: unknown[][]; sheets: string[] }> {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: false, dense: true })
  const name = sheetName && wb.SheetNames.includes(sheetName) ? sheetName : wb.SheetNames[0]
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true })
  return { rows, sheets: wb.SheetNames }
}

/** Número de serie de Excel (o Date) → partes de fecha, sin problemas de zona horaria */
export function decodeExcelDate(v: unknown): { y: number; m: number; d: number } | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const p = XLSX.SSF.parse_date_code(v)
    return p ? { y: p.y, m: p.m, d: p.d } : null
  }
  if (v instanceof Date && !isNaN(+v)) return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() }
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})\b/)
    if (m) return { y: m[3].length === 2 ? 2000 + +m[3] : +m[3], m: +m[2], d: +m[1] }
    const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return { y: +iso[1], m: +iso[2], d: +iso[3] }
  }
  return null
}
