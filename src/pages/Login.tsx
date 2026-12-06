import { useState } from 'react'
import { supabase } from '../lib/backend'
import { Button, Field, Input } from '../components/ui'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'entrar' | 'crear' | 'olvido'>('entrar')
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'crear') {
        const { data, error } = await supabase.auth.signUp({ email, password })
        if (error) throw error
        if (!data.session) setMsg({ ok: true, text: 'Cuenta creada. Revisa tu correo y confirma la cuenta; luego entra aquí.' })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })
        if (error) throw error
        setMsg({ ok: true, text: 'Te enviamos un correo para cambiar la contraseña.' })
      }
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err)
      setMsg({ ok: false, text: m.includes('Invalid login') ? 'Correo o contraseña incorrectos.' : m })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-2">
          <img src="./favicon.svg" alt="" className="size-9" />
          <div>
            <h1 className="text-lg font-semibold">Mis Finanzas</h1>
            <p className="text-sm text-muted">{mode === 'entrar' ? 'Inicia sesión' : mode === 'crear' ? 'Crea tu cuenta' : 'Recuperar contraseña'}</p>
          </div>
        </div>
        <div className="grid gap-4">
          <Field label="Correo"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {mode !== 'olvido' && (
            <Field label="Contraseña" hint={mode === 'crear' ? 'Mínimo 8 caracteres.' : undefined}>
              <Input type="password" required minLength={mode === 'crear' ? 8 : undefined} autoComplete={mode === 'crear' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
          {msg && <p className={msg.ok ? 'text-sm text-pos' : 'text-sm text-neg'} role="alert">{msg.text}</p>}
          <Button type="submit" variant="primary" disabled={busy}>{mode === 'entrar' ? 'Entrar' : mode === 'crear' ? 'Crear cuenta' : 'Enviar correo'}</Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-brand hover:underline" onClick={() => { setMode(mode === 'crear' ? 'entrar' : 'crear'); setMsg(null) }}>
              {mode === 'crear' ? 'Ya tengo cuenta' : 'Crear cuenta'}
            </button>
            {mode === 'entrar' && <button type="button" className="text-muted hover:underline" onClick={() => setMode('olvido')}>¿Olvidaste la contraseña?</button>}
            {mode === 'olvido' && <button type="button" className="text-muted hover:underline" onClick={() => setMode('entrar')}>Volver</button>}
          </div>
        </div>
      </form>
    </div>
  )
}
