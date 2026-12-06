import { normalizeConcept } from './rules'
import type { Account, Category, CategoryGroup, GroupClass, CategoryKind, MerchantRule, TxType } from './types'

interface GroupSeed { name: string; kind: CategoryKind; class: GroupClass; color: string; cats: string[] }

export const GROUP_SEED: GroupSeed[] = [
  { name: 'Ingresos', kind: 'ingreso', class: 'ingreso', color: '#1baf7a', cats: ['Salario', 'Bono', 'Préstamo', 'Regalo', 'Otros Ingresos'] },
  {
    name: 'Vivienda', kind: 'gasto', class: 'necesidad', color: '#2a78d6',
    cats: [
      'Hipoteca', 'Administración Gibraltar', 'Administración Acrópolis', 'Administración Avignon',
      'Predial Gibraltar', 'Predial Acrópolis', 'Predial Montoya PH', 'Predial Avignon',
      'Reparaciones Gibraltar', 'Reparaciones Acrópolis', 'Reparaciones Montoya PH', 'Reparaciones Avignon',
      'Compras Avignon', 'EPM', 'Tigo',
    ],
  },
  { name: 'Transporte', kind: 'gasto', class: 'necesidad', color: '#eb6834', cats: ['Gasolina', 'Mantenimiento Carro', 'Seguro Carro', 'Impuestos Carro', 'Parqueaderos', 'Peaje', 'Uber'] },
  { name: 'Alimentación', kind: 'gasto', class: 'necesidad', color: '#1baf7a', cats: ['Mercado', 'Comida'] },
  { name: 'Salud', kind: 'gasto', class: 'necesidad', color: '#eda100', cats: ['Seguridad Social', 'Medicina Prepagada', 'Citas Médicas', 'Medicamentos'] },
  { name: 'Personal y estilo de vida', kind: 'gasto', class: 'gusto', color: '#e87ba4', cats: ['Alejandro', 'Educación', 'Ropa', 'Tecnología', 'Barbería', 'Ocio', 'Vacaciones', 'Suscripciones'] },
  { name: 'Familia y mascotas', kind: 'gasto', class: 'gusto', color: '#008300', cats: ['Polo', 'Karina'] },
  { name: 'Financieros', kind: 'gasto', class: 'necesidad', color: '#6250d6', cats: ['Gastos Bancarios'] },
  { name: 'Otros', kind: 'gasto', class: 'gusto', color: '#898781', cats: ['Otros Gastos', 'No Identificado'] },
]

/** Variaciones de color dentro de un grupo para que cada categoría se distinga */
function shade(hex: string, i: number, n: number): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
  const t = n <= 1 ? 0 : (i / (n - 1)) * 0.55 - 0.15 // de un poco más oscuro a más claro
  const f = (c: number) => Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t))
  return '#' + [f(r), f(g), f(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** Reglas semilla: concepto → categoría */
const RULE_SEED: [string, string, TxType?][] = [
  ['D1', 'Mercado'], ['EXITO', 'Mercado'], ['ARA', 'Mercado'], ['CARULLA', 'Mercado'], ['OLIMPICA', 'Mercado'], ['JUMBO', 'Mercado'],
  ['UBER', 'Uber'], ['DIDI', 'Uber'], ['CABIFY', 'Uber'],
  ['FLYPASS', 'Peaje'], ['PEAJE', 'Peaje'],
  ['SPOTIFY', 'Suscripciones'], ['NETFLIX', 'Suscripciones'], ['DISNEY', 'Suscripciones'], ['YOUTUBE', 'Suscripciones'], ['APPLE COM BILL', 'Suscripciones'],
  ['FARMATODO', 'Medicamentos'], ['DROGUERIA', 'Medicamentos'], ['CRUZ VERDE', 'Medicamentos'],
  ['INTERESES CORRIENTES', 'Gastos Bancarios'],
  ['C MANEJO', 'Gastos Bancarios'], ['CUOTA DE MANEJO', 'Gastos Bancarios'], ['CUOTA MANEJO', 'Gastos Bancarios'], ['4X1000', 'Gastos Bancarios'], ['GMF', 'Gastos Bancarios'],
  ['EPM', 'EPM'], ['TIGO', 'Tigo'], ['UNE', 'Tigo'],
  ['PRESTAMO', 'Préstamo'], ['SALARIO', 'Salario'], ['NOMINA', 'Salario'], ['PAGO NOMINA', 'Salario'],
  ['SURAMERICANA', 'Medicina Prepagada'], ['POLIZA SURA', 'Medicina Prepagada'],
  ['PARQUEADERO', 'Parqueaderos'], ['PARKING', 'Parqueaderos'],
  ['RAPPI', 'Comida'], ['CREPES', 'Comida'], ['PERCIMON', 'Comida'],
  ['GUARDERIA POLO', 'Polo'],
  ['PAGO T C', '', 'pago_tarjeta'], ['ABONO T C', '', 'pago_tarjeta'], ['ABONO SUCURSAL VIRTUAL', '', 'pago_tarjeta'],
]

export function buildSeed(makeId: () => string) {
  const accounts: Account[] = [
    { id: makeId(), name: 'Tarjeta Débito', kind: 'debito', initial_balance: 0, credit_limit: null, cut_day: null, pay_day: null, active: true },
    { id: makeId(), name: 'Tarjeta de Crédito', kind: 'credito', initial_balance: 0, credit_limit: null, cut_day: null, pay_day: null, active: true },
  ]
  const groups: CategoryGroup[] = []
  const categories: Category[] = []
  GROUP_SEED.forEach((g, gi) => {
    const group: CategoryGroup = { id: makeId(), name: g.name, kind: g.kind, class: g.class, sort: gi }
    groups.push(group)
    g.cats.forEach((c, ci) => {
      categories.push({ id: makeId(), name: c, group_id: group.id, kind: g.kind, color: shade(g.color, ci, g.cats.length), active: true })
    })
  })
  const byName = new Map(categories.map((c) => [c.name, c.id]))
  const rules: MerchantRule[] = RULE_SEED.map(([p, cat, type]) => ({
    id: makeId(),
    pattern: normalizeConcept(p),
    display_name: p.charAt(0) + p.slice(1).toLowerCase(),
    category_id: cat ? byName.get(cat) ?? null : null,
    type: type ?? (categories.find((c) => c.name === cat)?.kind === 'ingreso' ? 'ingreso' : 'gasto'),
    account_id: null,
    uses: 0,
  }))
  return { accounts, groups, categories, rules }
}

/** Categorías antiguas del Excel → categorías nuevas */
export const LEGACY_CATEGORY_MAP: Record<string, string> = {
  'carro - gasolina - seguro': 'Gasolina',
  'gibraltar': 'Administración Gibraltar',
  'acropolis': 'Administración Acrópolis',
  'credito hipotecario': 'Hipoteca',
  'poliza - salud': 'Medicina Prepagada',
  'comida - otros gastos': 'Comida',
  'gastos alejandro': 'Alejandro',
  'gastos karina': 'Karina',
  'carro': 'Mantenimiento Carro',
  'transporte': 'Uber',
  'servicios': 'EPM',
  'montoya ph': 'Predial Montoya PH',
  'administracion': 'Administración Gibraltar',
  'otros': 'Otros Gastos',
  'ahorro': 'Otros Gastos',
}
/** Igual que arriba pero cuando el movimiento es un ingreso */
export const LEGACY_INCOME_MAP: Record<string, string> = {
  'otros': 'Otros Ingresos',
  'karina': 'Otros Ingresos',
  'alejandro': 'Otros Ingresos',
  'otros gastos': 'Otros Ingresos',
}
