import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/backend'

interface AuthApi { session: Session | null; ready: boolean; email: string | null; signOut: () => Promise<void> }
const Ctx = createContext<AuthApi>({ session: null, ready: false, email: null, signOut: async () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(!supabase)
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const signOut = async () => { await supabase?.auth.signOut() }
  return <Ctx.Provider value={{ session, ready, email: session?.user.email ?? null, signOut }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
