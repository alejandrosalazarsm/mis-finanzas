// =====================================================================
//  Mis Finanzas · Bot de Telegram (Supabase Edge Function "telegram-bot")
//
//  Escríbele "Hola" al bot y te pregunta paso a paso, con botones, lo mismo
//  que el formulario de la app: tipo, fecha, concepto, categoría, cuenta,
//  valor y notas. Al confirmar, el movimiento se guarda en tu base de datos.
//
//  Secreto necesario (Supabase → Edge Functions → Secrets):
//    TELEGRAM_BOT_TOKEN = el token que te dio @BotFather
//  SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase automáticamente.
//
//  Activación (una sola vez): abre en el navegador
//    https://<tu-proyecto>.supabase.co/functions/v1/telegram-bot?setup=1
// =====================================================================

// ---------- Tipos ----------
type TxType = 'ingreso' | 'gasto' | 'pago_tarjeta'
type Kind = 'reembolso' | TxType
interface Account { id: string; name: string; kind: 'debito' | 'credito'; initial_balance: number; active: boolean }
interface Group { id: string; name: string; kind: 'ingreso' | 'gasto'; class: string; sort: number }
interface Category { id: string; name: string; group_id: string; kind: 'ingreso' | 'gasto'; active: boolean }
interface Rule { id: string; pattern: string; display_name: string; category_id: string | null; type: TxType; account_id: string | null; uses: number }
interface TxLite { type: TxType; amount: number; account_id: string; from_account_id: string | null; category_id: string | null; date: string }
interface NewTx {
  id: string; user_id: string; date: string; concept: string; type: TxType; category_id: string | null; account_id: string
  from_account_id: string | null; amount: number; notes: string; tags: string[]; source: string; category_suggested: boolean
}

type Step = 'type' | 'date' | 'date_text' | 'concept' | 'cat_suggest' | 'group' | 'category' | 'account' | 'card' | 'from' | 'amount' | 'notes' | 'confirm' | 'fix' | 'done'
interface Draft { kind?: Kind; date?: string; concept?: string; category_id?: string | null; suggested_id?: string | null; last_account_id?: string | null; account_id?: string; from_account_id?: string | null; amount?: number; notes?: string }
export interface Session { step: Step; draft: Draft; editing?: boolean; groupId?: string }

export interface Db {
  userForChat(chatId: number): Promise<string | null>
  linkWithCode(code: string, chatId: number): Promise<boolean>
  getSession(chatId: number): Promise<Session | null>
  saveSession(chatId: number, s: Session | null): Promise<void>
  accounts(userId: string): Promise<Account[]>
  groups(userId: string): Promise<Group[]>
  categories(userId: string): Promise<Category[]>
  rules(userId: string): Promise<Rule[]>
  transactions(userId: string, fromDate?: string): Promise<TxLite[]>
  insertTx(tx: NewTx): Promise<void>
  insertRule(r: Rule & { user_id: string }): Promise<void>
  updateRule(id: string, patch: Partial<Rule>): Promise<void>
}
export type Button = { text: string; data: string }
export interface Tg {
  send(chatId: number, html: string, keyboard?: Button[][]): Promise<void>
  edit(chatId: number, messageId: number, text: string): Promise<void>
  answer(callbackId: string, text?: string): Promise<void>
}

// ---------- Utilidades ----------
const fmt0 = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const fmt2 = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function money(n: number): string {
  const v = Math.round((n || 0) * 100) / 100
  return (Number.isInteger(v) ? fmt0 : fmt2).format(v).replace(/ /g, ' ')
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const pad = (n: number) => String(n).padStart(2, '0')
/** Fecha de hoy en Colombia (UTC−5), aaaa-mm-dd */
export function todayCo(now = Date.now()): string { return new Date(now - 5 * 3600_000).toISOString().slice(0, 10) }
function addDays(iso: string, d: number): string { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
export const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
export function parseDmy(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/)
  if (!m) return null
  const d = +m[1], mo = +m[2]; let y = +m[3]; if (y < 100) y += 2000
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return null
  return `${y}-${pad(mo)}-${pad(d)}`
}
/** "45.000" → 45000 · "45.000,50" → 45000.5 · "45000.5" → 45000.5 · "$ 1.234.567" → 1234567 */
export function parseMoney(s: string): number | null {
  let t = s.replace(/[^\d.,]/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{1,2}$/.test(t) && (t.match(/\./g) ?? []).length === 1) { /* punto decimal */ } else t = t.replace(/\./g, '')
  const n = Number(t)
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}
export function normalizeConcept(s: string): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[*#]\s*\d+/g, ' ').replace(/\b\d{4,}\b/g, ' ').replace(/[^A-Z0-9Ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
}
/** Igual que en la app: coincidencia exacta y luego por palabras completas (la más larga gana) */
export function matchRule(concept: string, rules: Rule[]): Rule | null {
  const n = normalizeConcept(concept)
  if (!n) return null
  const usable = rules.filter((r) => r.category_id || r.type === 'pago_tarjeta')
  const exact = usable.filter((r) => r.pattern === n).sort((a, b) => b.uses - a.uses)[0]
  if (exact) return exact
  let best: Rule | null = null
  for (const r of usable) {
    if (r.pattern.length < 2) continue
    if (` ${n} `.includes(` ${r.pattern} `) || (r.pattern.length >= 5 && n.startsWith(r.pattern))) {
      if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.uses > best.uses)) best = r
    }
  }
  return best
}
const KIND_LABEL: Record<Kind, string> = { gasto: '💸 Gasto', ingreso: '💰 Ingreso', pago_tarjeta: '💳 Pago de tarjeta', reembolso: '↩️ Reembolso' }
const catKindFor = (k: Kind): 'ingreso' | 'gasto' => (k === 'ingreso' ? 'ingreso' : 'gasto')
function rows(buttons: Button[], perRow = 2): Button[][] {
  const out: Button[][] = []
  for (let i = 0; i < buttons.length; i += perRow) out.push(buttons.slice(i, i + perRow))
  return out
}

// ---------- El bot ----------
export function createBot(db: Db, tg: Tg, now: () => number = Date.now) {
  const MENU: Button[][] = [
    [{ text: '💸 Gasto', data: 'k:gasto' }, { text: '💰 Ingreso', data: 'k:ingreso' }],
    [{ text: '💳 Pago tarjeta', data: 'k:pago_tarjeta' }, { text: '↩️ Reembolso', data: 'k:reembolso' }],
    [{ text: '🏦 Ver saldos', data: 'saldos' }, { text: '📊 Resumen del mes', data: 'resumen' }],
  ]
  const CANCEL: Button = { text: '❌ Cancelar', data: 'x' }

  async function menu(chatId: number, greeting = true) {
    await db.saveSession(chatId, { step: 'type', draft: {} })
    await tg.send(chatId, (greeting ? '¡Hola! 👋 ' : '') + '¿Qué quieres registrar?', MENU)
  }

  // ----- Preguntas -----
  async function ask(chatId: number, userId: string, s: Session) {
    const d = s.draft
    switch (s.step) {
      case 'date': {
        const t = todayCo(now())
        return tg.send(chatId, '📅 <b>¿Cuál es la fecha?</b>', [
          [{ text: `Hoy (${dmy(t)})`, data: 'd:hoy' }, { text: `Ayer (${dmy(addDays(t, -1))})`, data: 'd:ayer' }],
          [{ text: '📆 Otra fecha', data: 'd:otra' }, CANCEL],
        ])
      }
      case 'date_text':
        return tg.send(chatId, '📆 Escribe la fecha en formato <b>dd/mm/aaaa</b> (ej: 03/12/2026).')
      case 'concept': {
        const type: TxType = d.kind === 'reembolso' ? 'ingreso' : (d.kind as TxType)
        const rules = (await db.rules(userId)).filter((r) => r.type === type && r.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 6)
        const kb = rows(rules.map((r) => ({ text: r.display_name.slice(0, 30), data: `q:${r.id}` })))
        kb.push([CANCEL])
        return tg.send(chatId, '✏️ <b>Escribe el concepto</b> (la descripción)' + (rules.length ? ', o elige uno de tus frecuentes:' : '.'), kb)
      }
      case 'cat_suggest': {
        const c = (await db.categories(userId)).find((x) => x.id === d.suggested_id)
        return tg.send(chatId, `🏷️ <b>Categoría</b>\nSegún el concepto, te sugiero: <b>${esc(c?.name ?? '')}</b>`, [
          [{ text: `✅ Usar ${c?.name ?? ''}`.slice(0, 40), data: 'cs:ok' }, { text: '📂 Elegir otra', data: 'cs:otra' }],
        ])
      }
      case 'group': {
        const kind = catKindFor(d.kind!)
        const cats = (await db.categories(userId)).filter((c) => c.active && c.kind === kind)
        const gs = (await db.groups(userId)).filter((g) => g.kind === kind && cats.some((c) => c.group_id === g.id)).sort((a, b) => a.sort - b.sort)
        const kb = rows(gs.map((g) => ({ text: g.name, data: `g:${g.id}` })))
        kb.push([{ text: '— Sin categoría —', data: 'c:none' }, CANCEL])
        const title = d.kind === 'reembolso' ? '🏷️ <b>¿Qué gasto te están devolviendo?</b> Elige el grupo:' : '🏷️ <b>Elige el grupo de la categoría:</b>'
        return tg.send(chatId, title, kb)
      }
      case 'category': {
        const cats = (await db.categories(userId)).filter((c) => c.active && c.group_id === s.groupId).sort((a, b) => a.name.localeCompare(b.name, 'es'))
        const g = (await db.groups(userId)).find((x) => x.id === s.groupId)
        const kb = rows(cats.map((c) => ({ text: c.name, data: `c:${c.id}` })))
        kb.push([{ text: '⬅️ Volver a grupos', data: 'gb' }])
        return tg.send(chatId, `🏷️ <b>${esc(g?.name ?? 'Categoría')}</b>: elige la categoría`, kb)
      }
      case 'account': {
        const accs = (await db.accounts(userId)).filter((a) => a.active)
          .sort((a, b) => Number(b.id === d.last_account_id) - Number(a.id === d.last_account_id))
        const q = d.kind === 'gasto' ? '¿Salió de la tarjeta débito o de la de crédito?' : '¿A qué cuenta llegó el dinero?'
        const btn = (a: Account) => ({ text: a.id === d.last_account_id ? `${a.name} (la última vez)` : a.name, data: `a:${a.id}` })
        return tg.send(chatId, `🏦 <b>${q}</b>`, [...rows(accs.map(btn), 1), [CANCEL]])
      }
      case 'card': {
        const cards = (await db.accounts(userId)).filter((a) => a.active && a.kind === 'credito')
        return tg.send(chatId, '💳 <b>¿Qué tarjeta pagas?</b>', [...rows(cards.map((a) => ({ text: a.name, data: `a:${a.id}` }))), [CANCEL]])
      }
      case 'from': {
        const debits = (await db.accounts(userId)).filter((a) => a.active && a.kind === 'debito')
        return tg.send(chatId, '🏦 <b>¿Desde dónde la pagaste?</b>', [
          ...rows(debits.map((a) => ({ text: a.name, data: `f:${a.id}` }))),
          [{ text: 'Otra cuenta / otra persona', data: 'f:none' }],
        ])
      }
      case 'amount':
        return tg.send(chatId, '💲 <b>Escribe el valor</b>\nEj: <code>45000</code>, <code>45.000</code> o con centavos <code>45.000,50</code>')
      case 'notes':
        return tg.send(chatId, '📝 <b>¿Alguna nota?</b> Escríbela, o pulsa el botón.', [[{ text: 'Sin notas', data: 'n:none' }]])
      case 'confirm':
        return tg.send(chatId, await summary(userId, d) + '\n\n¿Lo guardo?', [
          [{ text: '✅ Guardar', data: 'ok' }, { text: '✏️ Corregir algo', data: 'fix' }],
          [CANCEL],
        ])
      case 'fix': {
        const fields: Button[] = [
          { text: '📅 Fecha', data: 'e:date' }, { text: '✏️ Concepto', data: 'e:concept' },
          ...(d.kind === 'pago_tarjeta' ? [{ text: '💳 Tarjeta', data: 'e:card' }, { text: '🏦 Desde', data: 'e:from' }] : [{ text: '🏷️ Categoría', data: 'e:category' }, { text: '🏦 Cuenta', data: 'e:account' }]),
          { text: '💲 Valor', data: 'e:amount' }, { text: '📝 Notas', data: 'e:notes' },
        ]
        return tg.send(chatId, '✏️ <b>¿Qué quieres corregir?</b>', [...rows(fields), [{ text: '⬅️ Volver', data: 'back' }]])
      }
    }
  }

  async function summary(userId: string, d: Draft): Promise<string> {
    const accs = await db.accounts(userId)
    const cats = await db.categories(userId)
    const acc = (id?: string | null) => accs.find((a) => a.id === id)?.name ?? 'Otra cuenta / otra persona'
    const lines = [
      `<b>${KIND_LABEL[d.kind!]}</b>`,
      `📅 Fecha: ${dmy(d.date!)}`,
      `✏️ Concepto: ${esc(d.concept ?? '')}`,
    ]
    if (d.kind === 'pago_tarjeta') {
      lines.push(`💳 Tarjeta: ${esc(acc(d.account_id))}`, `🏦 Desde: ${esc(acc(d.from_account_id))}`)
    } else {
      const c = cats.find((x) => x.id === d.category_id)
      lines.push(`🏷️ Categoría: ${c ? esc(c.name) : 'Sin categoría'}${d.kind === 'reembolso' ? ' (reembolso)' : ''}`, `🏦 Cuenta: ${esc(acc(d.account_id))}`)
    }
    lines.push(`💲 Valor: <b>${money(d.amount ?? 0)}</b>`)
    if (d.notes) lines.push(`📝 Notas: ${esc(d.notes)}`)
    return lines.join('\n')
  }

  /** Pasa al siguiente paso que falte (o vuelve al resumen si estaba corrigiendo) */
  async function next(chatId: number, userId: string, s: Session) {
    const d = s.draft
    const accs = (await db.accounts(userId)).filter((a) => a.active)
    let step: Step
    if (s.editing) step = 'confirm'
    else if (!d.date) step = 'date'
    else if (d.concept == null) step = 'concept'
    else if (d.kind !== 'pago_tarjeta' && d.category_id === undefined) step = d.suggested_id ? 'cat_suggest' : 'group'
    else if (d.account_id == null) {
      if (d.kind === 'pago_tarjeta') {
        const cards = accs.filter((a) => a.kind === 'credito')
        if (cards.length === 1) { d.account_id = cards[0].id; return next(chatId, userId, s) }
        step = 'card'
      } else step = 'account' // siempre se pregunta, aunque haya una sola cuenta
    } else if (d.kind === 'pago_tarjeta' && d.from_account_id === undefined) step = 'from'
    else if (d.amount == null) step = 'amount'
    else if (d.notes == null) step = 'notes'
    else step = 'confirm'
    s.step = step
    if (step === 'confirm') s.editing = false
    await db.saveSession(chatId, s)
    await ask(chatId, userId, s)
  }

  async function setConcept(chatId: number, userId: string, s: Session, concept: string, rule?: Rule) {
    const d = s.draft
    d.concept = concept.trim().slice(0, 200)
    if (d.kind !== 'pago_tarjeta') {
      const r = rule ?? matchRule(d.concept, await db.rules(userId))
      const cats = await db.categories(userId)
      const c = r?.category_id ? cats.find((x) => x.id === r.category_id && x.active) : undefined
      d.suggested_id = c && c.kind === catKindFor(d.kind!) ? c.id : null
      if (s.editing) delete d.category_id // al cambiar el concepto, volver a confirmar la categoría
      if (s.editing) s.editing = false
      // Recordar con qué cuenta se usó este concepto, solo para mostrarla primero (no se elige sola)
      d.last_account_id = r?.account_id ?? null
    }
    await next(chatId, userId, s)
  }

  async function save(chatId: number, userId: string, d: Draft) {
    const type: TxType = d.kind === 'reembolso' ? 'ingreso' : (d.kind as TxType)
    const tx: NewTx = {
      id: crypto.randomUUID(), user_id: userId, date: d.date!, concept: d.concept!, type,
      category_id: d.kind === 'pago_tarjeta' ? null : d.category_id ?? null,
      account_id: d.account_id!, from_account_id: d.kind === 'pago_tarjeta' ? d.from_account_id ?? null : null,
      amount: d.amount!, notes: d.notes ?? '', tags: [], source: 'telegram', category_suggested: false,
    }
    await db.insertTx(tx)
    // Aprender el concepto (igual que la app)
    if (tx.category_id || type === 'pago_tarjeta') {
      const pattern = normalizeConcept(tx.concept)
      if (pattern) {
        const existing = (await db.rules(userId)).find((r) => r.pattern === pattern)
        if (existing) await db.updateRule(existing.id, { category_id: tx.category_id, type, account_id: tx.account_id, uses: existing.uses + 1 })
        else await db.insertRule({ id: crypto.randomUUID(), user_id: userId, pattern, display_name: tx.concept, category_id: tx.category_id, type, account_id: tx.account_id, uses: 1 })
      }
    }
    await db.saveSession(chatId, { step: 'done', draft: {} })
    const bal = await balancesText(userId)
    await tg.send(chatId, `✅ <b>¡Guardado!</b> Ya aparece en tu app.\n\n${bal}`, [
      [{ text: '➕ Registrar otro', data: 'again' }, { text: '🏠 Menú', data: 'menu' }],
    ])
  }

  async function balancesText(userId: string): Promise<string> {
    const accs = await db.accounts(userId)
    const txs = await db.transactions(userId)
    const bal = new Map(accs.map((a) => [a.id, a.initial_balance || 0]))
    const kind = new Map(accs.map((a) => [a.id, a.kind]))
    const add = (id: string, v: number) => bal.has(id) && bal.set(id, bal.get(id)! + v)
    for (const t of txs) {
      if (t.type === 'pago_tarjeta') {
        add(t.account_id, kind.get(t.account_id) === 'credito' ? -t.amount : t.amount)
        if (t.from_account_id) add(t.from_account_id, kind.get(t.from_account_id) === 'credito' ? t.amount : -t.amount)
      } else {
        const sign = t.type === 'ingreso' ? 1 : -1
        add(t.account_id, kind.get(t.account_id) === 'credito' ? -sign * t.amount : sign * t.amount)
      }
    }
    return accs.filter((a) => a.active).map((a) => `${a.kind === 'credito' ? '💳' : '🏦'} ${esc(a.name)}: <b>${money(bal.get(a.id) ?? 0)}</b>${a.kind === 'credito' ? ' (deuda)' : ''}`).join('\n')
  }

  async function monthSummary(userId: string): Promise<string> {
    const t = todayCo(now())
    const ym = t.slice(0, 7)
    const [cats, groups, txs] = await Promise.all([db.categories(userId), db.groups(userId), db.transactions(userId, `${ym}-01`)])
    const catById = new Map(cats.map((c) => [c.id, c]))
    const savingGroups = new Set(groups.filter((g) => g.class === 'ahorro').map((g) => g.id))
    let ingresos = 0
    const per = new Map<string, number>()
    for (const x of txs) {
      if (!x.date.startsWith(ym)) continue
      const c = x.category_id ? catById.get(x.category_id) : undefined
      if (c && savingGroups.has(c.group_id)) continue
      if (x.type === 'ingreso' && c?.kind !== 'gasto') ingresos += x.amount
      else if (x.type === 'gasto' || (x.type === 'ingreso' && c?.kind === 'gasto')) {
        const v = x.type === 'gasto' ? x.amount : -x.amount
        const k = c?.name ?? 'Sin categoría'
        per.set(k, (per.get(k) ?? 0) + v)
      }
    }
    const gastos = [...per.values()].reduce((s, v) => s + v, 0)
    const top = [...per.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 10)
    const mes = new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    return [
      `📊 <b>Resumen de ${mes}</b>`,
      `💰 Ingresos: <b>${money(ingresos)}</b>`,
      `💸 Gastos: <b>${money(gastos)}</b>`,
      `🐷 Ahorro: <b>${money(ingresos - gastos)}</b>`,
      '',
      top.length ? '<b>Gastos por categoría:</b>' : 'Aún no hay gastos este mes.',
      ...top.map(([k, v]) => `• ${esc(k)}: ${money(v)}`),
    ].join('\n')
  }

  // ----- Entrada: mensaje de texto -----
  async function onMessage(chatId: number, textRaw: string) {
    const text = textRaw.trim()
    const start = text.match(/^\/start(?:\s+(\S+))?/i)
    if (start?.[1]) {
      const ok = await db.linkWithCode(start[1].toUpperCase(), chatId)
      if (!ok) return tg.send(chatId, '⚠️ Ese código no es válido o ya venció. Genera uno nuevo en tu app: <b>Configuración → Bot de Telegram</b>.')
      await tg.send(chatId, '🔗 <b>¡Listo! Tu Telegram quedó conectado a Mis Finanzas.</b>\nCuando quieras registrar algo, escríbeme <b>Hola</b>.')
      return menu(chatId, false)
    }
    const userId = await db.userForChat(chatId)
    if (!userId) return tg.send(chatId, '🔒 Este bot es privado.\nPara conectarlo, abre tu app → <b>Configuración → Bot de Telegram</b> y sigue las instrucciones.')
    if (/^(\/start|\/menu|\/inicio|hola|holi|buenas|buenos|buen dia|buen día|menu|menú|inicio|hey|hi)\b/i.test(text)) return menu(chatId)
    if (/^\/?cancelar$/i.test(text)) { await db.saveSession(chatId, null); return tg.send(chatId, 'Cancelado. Escribe <b>Hola</b> cuando quieras registrar algo.') }
    if (/^\/?saldos?$/i.test(text)) return tg.send(chatId, await balancesText(userId))
    if (/^\/?resumen$/i.test(text)) return tg.send(chatId, await monthSummary(userId))

    const s = await db.getSession(chatId)
    if (!s || s.step === 'done') return menu(chatId)
    const d = s.draft
    switch (s.step) {
      case 'date_text': {
        const iso = parseDmy(text)
        if (!iso) return tg.send(chatId, '⚠️ No entendí la fecha. Escríbela así: <b>dd/mm/aaaa</b> (ej: 03/12/2026).')
        d.date = iso
        return next(chatId, userId, s)
      }
      case 'concept':
        if (!text) return
        return setConcept(chatId, userId, s, text)
      case 'amount': {
        const v = parseMoney(text)
        if (!v) return tg.send(chatId, '⚠️ No entendí el valor. Escribe solo el número, ej: <code>45000</code> o <code>45.000,50</code>.')
        d.amount = v
        return next(chatId, userId, s)
      }
      case 'notes':
        d.notes = text.slice(0, 500)
        return next(chatId, userId, s)
      default:
        return tg.send(chatId, '👆 Usa los botones del mensaje anterior, o escribe <b>Hola</b> para empezar de nuevo.')
    }
  }

  // ----- Entrada: botón pulsado -----
  async function onButton(chatId: number, messageId: number, messageText: string, label: string, data: string) {
    const userId = await db.userForChat(chatId)
    if (!userId) return
    // Deja marcada la opción elegida en el mensaje y quita los botones
    const mark = () => tg.edit(chatId, messageId, `${messageText}\n➜ ${label}`)

    if (data === 'menu' || data === 'again') { await mark(); return menu(chatId, false) }
    if (data === 'saldos') { await mark(); return tg.send(chatId, await balancesText(userId), [[{ text: '🏠 Menú', data: 'menu' }]]) }
    if (data === 'resumen') { await mark(); return tg.send(chatId, await monthSummary(userId), [[{ text: '🏠 Menú', data: 'menu' }]]) }
    if (data === 'x') { await mark(); await db.saveSession(chatId, null); return tg.send(chatId, 'Cancelado. Escribe <b>Hola</b> cuando quieras registrar algo.') }

    const s = await db.getSession(chatId)
    if (!s) return
    const d = s.draft
    const [key, val] = [data.split(':')[0], data.slice(data.indexOf(':') + 1)]
    const expect: Record<string, Step[]> = {
      k: ['type'], d: ['date'], q: ['concept'], cs: ['cat_suggest'], g: ['group'], gb: ['category'], c: ['group', 'category'],
      a: ['account', 'card'], f: ['from'], n: ['notes'], ok: ['confirm'], fix: ['confirm'], e: ['fix'], back: ['fix'],
    }
    if (!expect[key]?.includes(s.step)) return // botón de un mensaje viejo
    await mark()

    switch (key) {
      case 'k':
        s.draft = { kind: val as Kind }
        return next(chatId, userId, s)
      case 'd':
        if (val === 'otra') { s.step = 'date_text'; await db.saveSession(chatId, s); return ask(chatId, userId, s) }
        d.date = val === 'ayer' ? addDays(todayCo(now()), -1) : todayCo(now())
        return next(chatId, userId, s)
      case 'q': {
        const r = (await db.rules(userId)).find((x) => x.id === val)
        return setConcept(chatId, userId, s, r?.display_name ?? label, r)
      }
      case 'cs':
        if (val === 'ok') { d.category_id = d.suggested_id ?? null; return next(chatId, userId, s) }
        s.step = 'group'; await db.saveSession(chatId, s); return ask(chatId, userId, s)
      case 'g':
        s.step = 'category'; s.groupId = val; await db.saveSession(chatId, s); return ask(chatId, userId, s)
      case 'gb':
        s.step = 'group'; await db.saveSession(chatId, s); return ask(chatId, userId, s)
      case 'c':
        d.category_id = val === 'none' ? null : val
        return next(chatId, userId, s)
      case 'a':
        d.account_id = val
        return next(chatId, userId, s)
      case 'f':
        d.from_account_id = val === 'none' ? null : val
        return next(chatId, userId, s)
      case 'n':
        d.notes = ''
        return next(chatId, userId, s)
      case 'ok':
        return save(chatId, userId, d)
      case 'fix':
        s.step = 'fix'; await db.saveSession(chatId, s); return ask(chatId, userId, s)
      case 'back':
        s.step = 'confirm'; await db.saveSession(chatId, s); return ask(chatId, userId, s)
      case 'e': {
        s.editing = true
        const map: Record<string, Step> = { date: 'date', concept: 'concept', category: 'group', account: 'account', card: 'card', from: 'from', amount: 'amount', notes: 'notes' }
        s.step = map[val] ?? 'confirm'
        if (val === 'concept') s.editing = true
        await db.saveSession(chatId, s)
        return ask(chatId, userId, s)
      }
    }
  }

  return {
    async handle(update: Record<string, any>) {
      if (update.message?.chat?.id && typeof update.message.text === 'string') {
        return onMessage(update.message.chat.id, update.message.text)
      }
      const cq = update.callback_query
      if (cq?.message?.chat?.id) {
        await tg.answer(cq.id)
        const label = (cq.message.reply_markup?.inline_keyboard ?? []).flat().find((b: { callback_data?: string }) => b.callback_data === cq.data)?.text ?? ''
        return onButton(cq.message.chat.id, cq.message.message_id, cq.message.text ?? '', label, cq.data ?? '')
      }
    },
  }
}

// ---------- Conexión real con Supabase y Telegram ----------
function restDb(url: string, key: string): Db {
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' }
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`
  async function req(path: string, init: RequestInit = {}) {
    const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> ?? {}) } })
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
    const txt = await r.text()
    return txt ? JSON.parse(txt) : null
  }
  async function all<T>(path: string): Promise<T[]> {
    const out: T[] = []
    for (let off = 0; ; off += 1000) {
      const page = await req(`${path}${path.includes('?') ? '&' : '?'}limit=1000&offset=${off}`) as T[]
      out.push(...page)
      if (page.length < 1000) return out
    }
  }
  const cache = new Map<string, Promise<unknown>>()
  const cached = <T>(k: string, f: () => Promise<T>) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as Promise<T> }
  const num = <T extends Record<string, unknown>>(r: T, ks: string[]) => { for (const k of ks) if (typeof r[k] === 'string') (r as Record<string, unknown>)[k] = Number(r[k]); return r }
  return {
    async userForChat(chatId) {
      const r = await cached(`link:${chatId}`, () => req(`telegram_links?select=user_id&chat_id=eq.${chatId}`)) as { user_id: string }[]
      return r[0]?.user_id ?? null
    },
    async linkWithCode(code, chatId) {
      const now = new Date().toISOString()
      const r = await req(`telegram_links?select=user_id&link_code=eq.${encodeURIComponent(code)}&code_expires=gt.${now}`) as { user_id: string }[]
      if (!r[0]) return false
      await req(`telegram_links?chat_id=eq.${chatId}`, { method: 'PATCH', body: JSON.stringify({ chat_id: null }) })
      await req(`telegram_links?user_id=eq.${r[0].user_id}`, { method: 'PATCH', body: JSON.stringify({ chat_id: chatId, linked_at: now, link_code: null, code_expires: null }) })
      cache.delete(`link:${chatId}`)
      return true
    },
    async getSession(chatId) {
      const r = await req(`telegram_sessions?select=state&chat_id=eq.${chatId}`) as { state: Session }[]
      return r[0]?.state && r[0].state.step ? r[0].state : null
    },
    async saveSession(chatId, s) {
      if (!s) { await req(`telegram_sessions?chat_id=eq.${chatId}`, { method: 'DELETE' }); return }
      await req('telegram_sessions', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ chat_id: chatId, state: s, updated_at: new Date().toISOString() }) })
    },
    accounts: (u) => cached(`acc:${u}`, async () => (await all<Account>(`accounts?select=id,name,kind,initial_balance,active&user_id=eq.${u}&order=name`)).map((a) => num(a as unknown as Record<string, unknown>, ['initial_balance']) as unknown as Account)),
    groups: (u) => cached(`grp:${u}`, () => all<Group>(`category_groups?select=id,name,kind,class,sort&user_id=eq.${u}`)),
    categories: (u) => cached(`cat:${u}`, () => all<Category>(`categories?select=id,name,group_id,kind,active&user_id=eq.${u}`)),
    rules: (u) => cached(`rules:${u}`, () => all<Rule>(`merchant_rules?select=id,pattern,display_name,category_id,type,account_id,uses&user_id=eq.${u}`)),
    async transactions(u, fromDate) {
      const rows = await all<TxLite>(`transactions?select=type,amount,account_id,from_account_id,category_id,date&user_id=eq.${u}${fromDate ? `&date=gte.${fromDate}` : ''}`)
      return rows.map((t) => num(t as unknown as Record<string, unknown>, ['amount']) as unknown as TxLite)
    },
    async insertTx(tx) { await req('transactions', { method: 'POST', body: JSON.stringify(tx) }) },
    async insertRule(r) { await req('merchant_rules', { method: 'POST', body: JSON.stringify(r) }); cache.delete(`rules:${r.user_id}`) },
    async updateRule(id, patch) { await req(`merchant_rules?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) }) },
  }
}

function telegram(token: string): Tg {
  const call = async (method: string, body: unknown) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) console.error(method, r.status, await r.text())
  }
  return {
    send: (chat_id, text, keyboard) => call('sendMessage', {
      chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) } } : {}),
    }),
    edit: (chat_id, message_id, text) => call('editMessageText', { chat_id, message_id, text: text.slice(0, 4000) }),
    answer: (callback_query_id, text) => call('answerCallbackQuery', { callback_query_id, ...(text ? { text } : {}) }),
  }
}

async function webhookSecret(token: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mis-finanzas:' + token))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48)
}

async function serve(req: Request): Promise<Response> {
  const env = (k: string) => (globalThis as unknown as { Deno: { env: { get(k: string): string | undefined } } }).Deno.env.get(k) ?? ''
  const token = env('TELEGRAM_BOT_TOKEN')
  if (!token) return new Response('Falta el secreto TELEGRAM_BOT_TOKEN en Supabase → Edge Functions → Secrets.', { status: 500 })
  const secret = await webhookSecret(token)
  const url = new URL(req.url)

  // Activación: conecta Telegram con esta función (abrir una vez en el navegador).
  // Supabase muestra las respuestas de las funciones como texto plano, así que la respuesta es texto.
  if (req.method === 'GET' && url.searchParams.has('setup')) {
    const self = `${env('SUPABASE_URL')}/functions/v1/telegram-bot`
    const text = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    const me = await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json().catch(() => null)
    if (!me?.ok) return text('NO SE PUDO ACTIVAR: el token de TELEGRAM_BOT_TOKEN no es valido. Revisalo en Supabase > Edge Functions > Secrets.', 400)
    // Si ya está activado con esta misma dirección, no hace falta repetirlo
    const info = await (await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`)).json().catch(() => null)
    if (info?.result?.url === self) return text(`BOT ACTIVADO. Tu bot @${me.result.username} ya estaba conectado. Vuelve a la app: Configuracion > Bot de Telegram.`)
    let last = ''
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: self, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }),
      })
      const j = await r.json().catch(() => ({}))
      if (j.ok) return text(`BOT ACTIVADO. Tu bot @${me.result.username} ya esta conectado. Vuelve a la app: Configuracion > Bot de Telegram.`)
      last = JSON.stringify(j)
      const wait = j?.parameters?.retry_after
      if (!wait) break
      await new Promise((res) => setTimeout(res, (wait + 1) * 1000)) // Telegram pidió esperar
    }
    return text(`NO SE PUDO ACTIVAR. Espera unos segundos y recarga esta pagina una sola vez.

Detalle: ${last}`, 502)
  }

  if (req.method !== 'POST') return new Response('ok')
  if (req.headers.get('x-telegram-bot-api-secret-token') !== secret) return new Response('forbidden', { status: 403 })
  const key = env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SECRET_KEY')
  const bot = createBot(restDb(env('SUPABASE_URL'), key), telegram(token))
  let upd: Record<string, any> | null = null
  try {
    upd = JSON.parse(await req.text())
    await bot.handle(upd!)
  } catch (e) {
    console.error(e)
    try {
      const chat = upd?.message?.chat?.id ?? upd?.callback_query?.message?.chat?.id
      if (chat) await telegram(token).send(chat, '⚠️ Hubo un error guardando. Intenta de nuevo escribiendo <b>Hola</b>.')
    } catch { /* nada */ }
  }
  // Siempre 200: si no, Telegram reintenta el mismo mensaje una y otra vez
  return new Response('ok')
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno
if (D?.serve) D.serve(serve)
