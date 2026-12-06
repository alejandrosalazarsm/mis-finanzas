import { describe, expect, it } from 'vitest'
import { createBot, parseMoney, parseDmy, todayCo, type Button, type Db, type Session } from '../../../supabase/functions/telegram-bot/index.ts'
import { buildSeed } from '../seed'

const NOW = Date.parse('2026-12-06T15:00:00Z') // 10:00 a. m. en Colombia
const CHAT = 111
const STRANGER = 999

function setup() {
  let n = 0
  const seed = buildSeed(() => `id-${++n}`)
  const user = 'user-1'
  const state = {
    links: new Map<number, string>([[CHAT, user]]),
    codes: new Map<string, string>([['ABC123', user]]),
    sessions: new Map<number, Session>(),
    accounts: seed.accounts.map((a) => ({ ...a, initial_balance: a.kind === 'debito' ? 1_000_000 : 0 })),
    groups: seed.groups,
    categories: seed.categories,
    rules: seed.rules.map((r) => ({ ...r })),
    txs: [] as Record<string, unknown>[],
  }
  const db: Db = {
    userForChat: async (c) => state.links.get(c) ?? null,
    linkWithCode: async (code, c) => { const u = state.codes.get(code); if (!u) return false; state.links.set(c, u); state.codes.delete(code); return true },
    getSession: async (c) => structuredClone(state.sessions.get(c) ?? null),
    saveSession: async (c, s) => { if (s) state.sessions.set(c, structuredClone(s)); else state.sessions.delete(c) },
    accounts: async () => state.accounts,
    groups: async () => state.groups,
    categories: async () => state.categories,
    rules: async () => state.rules,
    transactions: async () => state.txs as never,
    insertTx: async (tx) => { state.txs.push(tx as unknown as Record<string, unknown>) },
    insertRule: async (r) => { state.rules.push(r) },
    updateRule: async (id, p) => { Object.assign(state.rules.find((r) => r.id === id)!, p) },
  }
  const sent: { chat: number; text: string; kb?: Button[][]; id: number }[] = []
  let msgId = 0
  const tg = {
    send: async (chat: number, text: string, kb?: Button[][]) => { sent.push({ chat, text, kb, id: ++msgId }) },
    edit: async () => {},
    answer: async () => {},
  }
  const bot = createBot(db, tg, () => NOW)
  const last = () => sent[sent.length - 1]
  const say = (text: string, chat = CHAT) => bot.handle({ message: { chat: { id: chat }, text } })
  /** Pulsa el botón cuyo texto contiene `label` en el último mensaje */
  const press = async (label: string) => {
    const m = last()
    const b = m.kb?.flat().find((x) => x.text.includes(label))
    if (!b) throw new Error(`No hay botón "${label}" en: ${m.text}\n${JSON.stringify(m.kb)}`)
    await bot.handle({ callback_query: { id: 'cb', data: b.data, message: { chat: { id: m.chat }, message_id: m.id, text: m.text, reply_markup: { inline_keyboard: m.kb!.map((r) => r.map((x) => ({ text: x.text, callback_data: x.data }))) } } } })
  }
  const cat = (name: string) => seed.categories.find((c) => c.name === name)!.id
  return { state, sent, last, say, press, cat, seed, user }
}

describe('bot de Telegram', () => {
  it('registra un gasto paso a paso con categoría sugerida', async () => {
    const t = setup()
    await t.say('Hola')
    expect(t.last().text).toContain('¿Qué quieres registrar?')
    await t.press('Gasto')
    expect(t.last().text).toContain('fecha')
    await t.press('Hoy')
    expect(t.last().text).toContain('concepto')
    await t.say('D1 Amsterdam')
    expect(t.last().text).toContain('Mercado') // sugerida por las reglas
    await t.press('Usar Mercado')
    expect(t.last().text).toContain('¿Salió de la tarjeta débito o de la de crédito?')
    await t.press('Tarjeta de Crédito')
    expect(t.last().text).toContain('valor')
    await t.say('45.000,50')
    await t.press('Sin notas')
    expect(t.last().text).toContain('$ 45.000,50')
    expect(t.last().text).toContain('06/12/2026')
    await t.press('Guardar')
    expect(t.last().text).toContain('Guardado')
    expect(t.state.txs).toHaveLength(1)
    expect(t.state.txs[0]).toMatchObject({ type: 'gasto', amount: 45000.5, date: '2026-12-06', category_id: t.cat('Mercado'), account_id: t.seed.accounts[1].id, user_id: t.user, source: 'telegram' })
    // aprendió el concepto exacto
    expect(t.state.rules.some((r) => r.pattern === 'D1 AMSTERDAM' && r.category_id === t.cat('Mercado'))).toBe(true)
  })

  it('elige la categoría con dos niveles (grupo y categoría) y fecha escrita', async () => {
    const t = setup()
    await t.say('hola')
    await t.press('Gasto')
    await t.press('Otra fecha')
    await t.say('31/02/2026') // inválida
    expect(t.last().text).toContain('No entendí la fecha')
    await t.say('03/12/2026')
    await t.say('Cine con amigos')
    expect(t.last().text).toContain('grupo')
    await t.press('Personal')
    await t.press('Ocio')
    await t.press('Tarjeta Débito')
    await t.say('abc')
    expect(t.last().text).toContain('No entendí el valor')
    await t.say('38000')
    await t.say('Película')
    await t.press('Guardar')
    expect(t.state.txs[0]).toMatchObject({ date: '2026-12-03', category_id: t.cat('Ocio'), amount: 38000, notes: 'Película' })
  })

  it('registra un pago de tarjeta (no pide categoría)', async () => {
    const t = setup()
    await t.say('Hola')
    await t.press('Pago tarjeta')
    await t.press('Ayer')
    await t.say('Pago T.C.')
    // solo hay una tarjeta de crédito: se elige sola
    expect(t.last().text).toContain('¿Desde dónde')
    await t.press('Tarjeta Débito')
    await t.say('2000000')
    await t.press('Sin notas')
    await t.press('Guardar')
    expect(t.state.txs[0]).toMatchObject({ type: 'pago_tarjeta', date: '2026-12-05', category_id: null, account_id: t.seed.accounts[1].id, from_account_id: t.seed.accounts[0].id, amount: 2000000 })
    expect(t.last().text).toContain('$ 2.000.000') // deuda tarjeta = -2.000.000 → se muestra el saldo
  })

  it('registra un reembolso como ingreso con categoría de gasto', async () => {
    const t = setup()
    await t.say('Hola')
    await t.press('Reembolso')
    await t.press('Hoy')
    await t.say('Alice me devuelve la cena')
    expect(t.last().text).toContain('¿Qué gasto te están devolviendo?')
    await t.press('Alimentación')
    await t.press('Comida')
    expect(t.last().text).toContain('¿A qué cuenta llegó el dinero?')
    await t.press('Tarjeta Débito')
    await t.say('60000')
    await t.press('Sin notas')
    expect(t.last().text).toContain('(reembolso)')
    await t.press('Guardar')
    expect(t.state.txs[0]).toMatchObject({ type: 'ingreso', category_id: t.cat('Comida'), amount: 60000 })
  })

  it('permite corregir un dato antes de guardar', async () => {
    const t = setup()
    await t.say('Hola')
    await t.press('Gasto')
    await t.press('Hoy')
    await t.say('Uber')
    await t.press('Usar Uber')
    await t.press('Tarjeta de Crédito')
    await t.say('15000')
    await t.press('Sin notas')
    await t.press('Corregir')
    await t.press('Valor')
    await t.say('18.500')
    expect(t.last().text).toContain('$ 18.500') // vuelve directo al resumen
    await t.press('Guardar')
    expect(t.state.txs[0]).toMatchObject({ amount: 18500, category_id: t.cat('Uber') })
  })

  it('ignora a desconocidos y conecta con el código de la app', async () => {
    const t = setup()
    await t.say('Hola', STRANGER)
    expect(t.last().text).toContain('privado')
    await t.say('/start NOEXISTE', STRANGER)
    expect(t.last().text).toContain('no es válido')
    await t.say('/start abc123', STRANGER)
    expect(t.state.links.get(STRANGER)).toBe(t.user)
    expect(t.last().text).toContain('¿Qué quieres registrar?')
  })

  it('cancela y muestra saldos y resumen', async () => {
    const t = setup()
    await t.say('Hola')
    await t.press('Gasto')
    await t.press('Cancelar')
    expect(t.last().text).toContain('Cancelado')
    expect(t.state.txs).toHaveLength(0)
    await t.say('Hola')
    await t.press('Ver saldos')
    expect(t.last().text).toContain('$ 1.000.000')
    await t.press('Menú')
    await t.press('Resumen')
    expect(t.last().text).toContain('Resumen de diciembre')
  })

  it('siempre pregunta la cuenta aunque el concepto frecuente se haya usado con crédito', async () => {
    const t = setup()
    const r = t.state.rules.find((x) => x.pattern === 'D1')!
    Object.assign(r, { uses: 5, account_id: t.seed.accounts[1].id }) // la última vez fue con crédito
    await t.say('Hola')
    await t.press('Gasto')
    await t.press('Hoy')
    await t.press('D1') // concepto frecuente
    await t.press('Usar Mercado')
    expect(t.last().text).toContain('¿Salió de la tarjeta débito o de la de crédito?')
    expect(t.last().kb![0][0].text).toBe('Tarjeta de Crédito (la última vez)')
    await t.press('Tarjeta Débito')
    await t.say('20000')
    await t.press('Sin notas')
    await t.press('Guardar')
    expect(t.state.txs[0]).toMatchObject({ account_id: t.seed.accounts[0].id, category_id: t.cat('Mercado') })
  })

  it('entiende valores y fechas', () => {
    expect(parseMoney('45.000')).toBe(45000)
    expect(parseMoney('45000,5')).toBe(45000.5)
    expect(parseMoney('45000.50')).toBe(45000.5)
    expect(parseMoney('$ 1.234.567')).toBe(1234567)
    expect(parseMoney('cero')).toBeNull()
    expect(parseDmy('3/12/26')).toBe('2026-12-03')
    expect(todayCo(Date.parse('2026-12-07T03:00:00Z'))).toBe('2026-12-06') // 10 p. m. en Colombia
  })
})
