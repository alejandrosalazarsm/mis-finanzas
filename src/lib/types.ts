export type AccountKind = 'debito' | 'credito'
export type CategoryKind = 'ingreso' | 'gasto'
export type TxType = 'ingreso' | 'gasto' | 'pago_tarjeta'
export type TxSource = 'manual' | 'import_excel' | 'import_banco' | 'recurrente' | 'telegram'
/** Clasificación para la regla 50/30/20 */
export type GroupClass = 'necesidad' | 'gusto' | 'ahorro' | 'ingreso'

export interface Account {
  id: string
  name: string
  kind: AccountKind
  /** Débito: saldo inicial. Crédito: deuda inicial. */
  initial_balance: number
  credit_limit: number | null
  cut_day: number | null
  pay_day: number | null
  active: boolean
}

export interface CategoryGroup {
  id: string
  name: string
  kind: CategoryKind
  class: GroupClass
  sort: number
}

export interface Category {
  id: string
  name: string
  group_id: string
  kind: CategoryKind
  color: string
  active: boolean
}

export interface Transaction {
  id: string
  /** ISO aaaa-mm-dd */
  date: string
  concept: string
  type: TxType
  category_id: string | null
  /** Ingreso/gasto: cuenta afectada. Pago tarjeta: la tarjeta de crédito que se paga. */
  account_id: string
  /** Solo pago_tarjeta: cuenta desde la que se paga (null = otra persona / externo). */
  from_account_id: string | null
  amount: number
  notes: string
  tags: string[]
  source: TxSource
  /** true cuando la categoría la sugirió la app y el usuario no la ha confirmado */
  category_suggested: boolean
  created_at: string
}

/** Concepto guardado + regla de categorización que aprende */
export interface MerchantRule {
  id: string
  /** concepto normalizado (mayúsculas, sin tildes) */
  pattern: string
  display_name: string
  category_id: string | null
  type: TxType
  account_id: string | null
  uses: number
}

export interface Budget {
  id: string
  category_id: string
  /** aaaa-mm, o null = presupuesto de todos los meses */
  month: string | null
  amount: number
}

export interface Recurring {
  id: string
  concept: string
  type: TxType
  category_id: string | null
  account_id: string
  from_account_id: string | null
  amount: number
  day_of_month: number
  active: boolean
  /** último mes generado, aaaa-mm */
  last_generated: string | null
}

export interface Goal {
  id: string
  name: string
  target: number
  saved: number
  monthly_contribution: number
  annual_rate: number
  target_date: string | null
}

export interface ImportProfile {
  id: string
  account_id: string
  mapping: BankMapping
}

export interface BankMapping {
  headerRow: number
  dateCol: number
  conceptCol: number
  /** 'single' = una columna con signo; 'split' = columnas separadas de cargos y abonos */
  amountMode: 'single' | 'split'
  amountCol: number
  debitCol: number
  creditCol: number
  dateFormat: 'dmy' | 'ymd' | 'mdy'
  /** En modo 'single': ¿los cargos (gastos) aparecen como números negativos? */
  chargesNegative: boolean
}

export interface DB {
  accounts: Account[]
  category_groups: CategoryGroup[]
  categories: Category[]
  transactions: Transaction[]
  merchant_rules: MerchantRule[]
  budgets: Budget[]
  recurring: Recurring[]
  goals: Goal[]
  import_profiles: ImportProfile[]
}

export type TableName = keyof DB
export const TABLES: TableName[] = [
  'accounts', 'category_groups', 'categories', 'transactions', 'merchant_rules',
  'budgets', 'recurring', 'goals', 'import_profiles',
]
