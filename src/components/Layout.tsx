import { createContext, Suspense, useContext, useState, type ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { BarChart3, CreditCard, Home, Landmark, List, Menu, Moon, PiggyBank, Plus, Settings, Sun, Tags, Target, X, CloudOff } from 'lucide-react'
import { TransactionForm, type FormMode } from './TransactionForm'
import { cx } from './ui'
import { isCloud } from '../lib/backend'
import { useAuth } from '../state/Auth'

const NAV: { to: string; label: string; icon: typeof Home; end?: boolean; short?: string }[] = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/movimientos', label: 'Movimientos', icon: List },
  { to: '/analisis', label: 'Análisis', icon: BarChart3 },
  { to: '/debito', label: 'Tarjeta débito', icon: Landmark, short: 'Débito' },
  { to: '/tarjeta', label: 'Tarjeta de crédito', icon: CreditCard, short: 'Crédito' },
  { to: '/presupuestos', label: 'Presupuestos', icon: Target },
  { to: '/metas', label: 'Metas de ahorro', icon: PiggyBank },
  { to: '/categorias', label: 'Categorías y conceptos', icon: Tags },
  { to: '/configuracion', label: 'Configuración', icon: Settings },
]
const MOBILE = [NAV[0], NAV[1], NAV[2], NAV[3], NAV[4]]

const FormCtx = createContext<(m: FormMode) => void>(() => {})
export const useTxForm = () => useContext(FormCtx)

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const toggle = () => {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('tema', next ? 'oscuro' : 'claro')
    setDark(next)
  }
  return { dark, toggle }
}

function NavItem({ to, label, icon: Icon, end, onClick }: { to: string; label: string; icon: typeof Home; end?: boolean; onClick?: () => void }) {
  return (
    <NavLink to={to} end={end} onClick={onClick}
      className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
      <Icon className="size-[18px]" />
      {label}
    </NavLink>
  )
}

export function Layout() {
  const [form, setForm] = useState<FormMode | null>(null)
  const [menu, setMenu] = useState(false)
  const theme = useTheme()
  const { email } = useAuth()

  const sidebar = (onClick?: () => void): ReactNode => (
    <>
      <div className="mb-6 flex items-center gap-2 px-3">
        <img src="./favicon.svg" alt="" className="size-8" />
        <span className="text-lg font-semibold tracking-tight">Mis Finanzas</span>
      </div>
      <nav className="flex flex-1 flex-col gap-1">{NAV.map((n) => <NavItem key={n.to} {...n} onClick={onClick} />)}</nav>
      <div className="mt-4 border-t border-line pt-4">
        <button onClick={theme.toggle} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-surface-2">
          {theme.dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />} {theme.dark ? 'Modo claro' : 'Modo oscuro'}
        </button>
        {email && <p className="truncate px-3 pt-2 text-xs text-muted">{email}</p>}
        {!isCloud && <p className="flex items-center gap-1.5 px-3 pt-2 text-xs text-warn"><CloudOff className="size-3.5" /> Modo local (sin nube)</p>}
      </div>
    </>
  )

  return (
    <FormCtx.Provider value={setForm}>
      <div className="min-h-screen md:pl-64">
        <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-line bg-surface p-4 md:flex">{sidebar()}</aside>

        {menu && (
          <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setMenu(false)}>
            <aside className="flex h-full w-72 flex-col bg-surface p-4" onClick={(e) => e.stopPropagation()}>
              <button className="mb-2 self-end p-1 text-muted" aria-label="Cerrar menú" onClick={() => setMenu(false)}><X className="size-5" /></button>
              {sidebar(() => setMenu(false))}
            </aside>
          </div>
        )}

        <main className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 md:pb-10 lg:px-8">
          <Suspense fallback={<div className="py-20 text-center text-sm text-muted">Cargando…</div>}><Outlet /></Suspense>
        </main>

        <button onClick={() => setForm({ kind: 'new' })} aria-label="Nuevo movimiento"
          className="fixed bottom-20 right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-brand px-5 font-semibold text-brand-ink shadow-lg hover:opacity-90 md:bottom-8 md:right-8">
          <Plus className="size-5" /> <span className="hidden sm:inline">Nuevo movimiento</span>
        </button>

        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
          {MOBILE.map(({ to, label, short, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'text-brand' : 'text-muted')}>
              <Icon className="size-5" /> {short ?? label.split(' ')[0]}
            </NavLink>
          ))}
          <button onClick={() => setMenu(true)} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted"><Menu className="size-5" /> Más</button>
        </nav>

        <TransactionForm mode={form} onClose={() => setForm(null)} />
      </div>
    </FormCtx.Provider>
  )
}
