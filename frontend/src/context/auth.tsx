import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
export type Profile = { id: string; full_name: string; role: 'student' | 'organizer'; avatar_url?: string; college?: string; department?: string; academic_year?: number; section?: string;
  location?: string; bio?: string; github_url?: string; portfolio_url?: string; availability_hours?: number; collaboration_pref?: string; preferred_roles: string[]; onboarded: boolean };
const Ctx = createContext<{ session: Session | null; profile: Profile | null; loading: boolean; refresh: () => Promise<void> }>({ session: null, profile: null, loading: true, refresh: async () => {} });
export const useAuth = () => useContext(Ctx);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null); const [profile, setProfile] = useState<Profile | null>(null); const [loading, setLoading] = useState(true);
  const load = async (s: Session | null) => {
    if (!s) { setProfile(null); return; }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(); setProfile(data as Profile | null);
  };
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => { setSession(data.session); await load(data.session); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); setTimeout(() => load(s), 0); });
    return () => sub.subscription.unsubscribe();
  }, []);
  return <Ctx.Provider value={{ session, profile, loading, refresh: () => load(session) }}>{children}</Ctx.Provider>;
}
