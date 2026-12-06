import { useCallback, useEffect, useState } from 'react'
import { Copy, Send } from 'lucide-react'
import { supabase } from '../lib/backend'
import { isoToDmy } from '../lib/format'
import { useAuth } from '../state/Auth'
import { useToast } from '../state/Toast'
import { Badge, Button, Card } from './ui'

interface Link { user_id: string; link_code: string | null; code_expires: string | null; chat_id: number | null; linked_at: string | null }

function newCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // sin letras confusas (0/O, 1/I)
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return [...bytes].map((b) => abc[b % abc.length]).join('')
}

/** Conecta la cuenta de Telegram con la app mediante un código temporal */
export function TelegramLink() {
  const { session } = useAuth()
  const toast = useToast()
  const [link, setLink] = useState<Link | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase.from('telegram_links').select('*').maybeSingle()
    if (error) { setMissing(true); return }
    setMissing(false)
    setLink(data as Link | null)
  }, [])

  useEffect(() => { void load() }, [load])

  const waiting = !!link?.link_code && !link.chat_id && !!link.code_expires && new Date(link.code_expires) > new Date()
  // Mientras hay un código pendiente, revisar cada pocos segundos si ya se conectó
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => void load(), 4000)
    return () => clearInterval(t)
  }, [waiting, load])

  if (!supabase) return null

  async function generate() {
    if (!supabase || !session) return
    setBusy(true)
    const code = newCode()
    const { error } = await supabase.from('telegram_links').upsert({ user_id: session.user.id, link_code: code, code_expires: new Date(Date.now() + 15 * 60_000).toISOString() }, { onConflict: 'user_id' })
    setBusy(false)
    if (error) return toast('No se pudo generar el código: ' + error.message, 'error')
    await load()
  }

  async function disconnect() {
    if (!supabase || !link) return
    const { error } = await supabase.from('telegram_links').update({ chat_id: null, linked_at: null }).eq('user_id', link.user_id)
    if (error) return toast(error.message, 'error')
    toast('Telegram desconectado')
    await load()
  }

  return (
    <Card title={<span className="flex items-center gap-2"><Send className="size-4" /> Bot de Telegram</span>}
      subtitle="Registra gastos, ingresos y pagos desde Telegram: escríbele «Hola» a tu bot y te pregunta paso a paso."
      action={link?.chat_id ? <Badge tone="pos">Conectado</Badge> : <Badge>No conectado</Badge>}>
      {missing ? (
        <p className="text-sm text-warn">Falta un paso de instalación: ejecuta el archivo <code>supabase/telegram.sql</code> en Supabase (ver la guía del bot en el README).</p>
      ) : link?.chat_id ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-ink-2">Tu Telegram está conectado{link.linked_at ? ` desde el ${isoToDmy(link.linked_at.slice(0, 10))}` : ''}. Escríbele <b>Hola</b> a tu bot para registrar algo.</span>
          <Button size="sm" variant="ghost" onClick={() => void disconnect()}>Desconectar</Button>
        </div>
      ) : waiting ? (
        <div className="grid gap-3 text-sm">
          <p className="text-ink-2">Abre tu bot en Telegram y envíale este mensaje (vence en 15 minutos):</p>
          <div className="flex items-center gap-2">
            <code className="rounded-lg bg-surface-2 px-3 py-2 text-base font-semibold tracking-wider">/start {link!.link_code}</code>
            <Button size="sm" onClick={() => { void navigator.clipboard.writeText(`/start ${link!.link_code}`); toast('Copiado') }}><Copy className="size-4" /> Copiar</Button>
          </div>
          <p className="text-xs text-muted">Esta pantalla se actualiza sola cuando el bot confirme la conexión.</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button variant="primary" disabled={busy} onClick={() => void generate()}>Conectar mi Telegram</Button>
          <span className="text-muted">Genera un código de un solo uso para vincular tu cuenta de Telegram.</span>
        </div>
      )}
    </Card>
  )
}
