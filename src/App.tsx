import { lazy, Suspense } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Layout } from './components/Layout'
import { AuthProvider, useAuth } from './state/Auth'
import { DataProvider, useData } from './state/DataContext'
import { ToastProvider } from './state/Toast'
import { isCloud } from './lib/backend'
import { Button } from './components/ui'
import Login from './pages/Login'
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Movimientos = lazy(() => import('./pages/Movimientos'))
const Analisis = lazy(() => import('./pages/Analisis'))
const Tarjeta = lazy(() => import('./pages/Tarjeta'))
const Debito = lazy(() => import('./pages/Debito'))
const Presupuestos = lazy(() => import('./pages/Presupuestos'))
const Metas = lazy(() => import('./pages/Metas'))
const Categorias = lazy(() => import('./pages/Categorias'))
const Configuracion = lazy(() => import('./pages/Configuracion'))

function Gate() {
  const { session, ready } = useAuth()
  if (!ready) return <Splash />
  if (isCloud && !session) return <Login />
  return (
    <DataProvider userKey={session?.user.id ?? 'local'}>
      <Loaded />
    </DataProvider>
  )
}

function Loaded() {
  const { loading, error, reload, db } = useData()
  if (loading && !db.accounts.length) return <Splash />
  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-semibold">No se pudieron cargar tus datos</p>
        <p className="max-w-md text-sm text-muted">{error}</p>
        <p className="max-w-md text-sm text-muted">Si es la primera vez, revisa que hayas ejecutado <code>supabase/schema.sql</code> (ver README).</p>
        <Button variant="primary" onClick={() => void reload()}>Reintentar</Button>
      </div>
    )
  }
  return (
    <HashRouter>
      <Suspense fallback={<Splash />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="movimientos" element={<Movimientos />} />
          <Route path="analisis" element={<Analisis />} />
          <Route path="debito" element={<Debito />} />
          <Route path="tarjeta" element={<Tarjeta />} />
          <Route path="presupuestos" element={<Presupuestos />} />
          <Route path="metas" element={<Metas />} />
          <Route path="categorias" element={<Categorias />} />
          <Route path="configuracion" element={<Configuracion />} />
          <Route path="*" element={<Dashboard />} />
        </Route>
      </Routes>
      </Suspense>
    </HashRouter>
  )
}

function Splash() {
  return <div className="flex min-h-screen items-center justify-center text-muted"><Loader2 className="size-6 animate-spin" /></div>
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ToastProvider>
  )
}
