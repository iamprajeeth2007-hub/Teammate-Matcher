import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
export type Profile = { id: string; full_name: string; role: 'student' | 'organizer'; avatar_url?: string; college?: string; department?: string; academic_year?: number; section?: string;
  location?: string; bio?: string; github_url?: string; portfolio_url?: string; availability_hours?: number; collaboration_pref?: string; preferred_roles: string[]; onboarded: boolean };
const Ctx = createContext<{ session: Session | null; profile: Profile | null; loading: boolean; profileError: Error | null; refresh: () => Promise<void> }>({ session: null, profile: null, loading: true, profileError: null, refresh: async () => {} });
export const useAuth = () => useContext(Ctx);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null); const [profile, setProfile] = useState<Profile | null>(null); const [loading, setLoading] = useState(true); const [profileError, setProfileError] = useState<Error | null>(null);
  const load = async (s: Session | null) => {
    if (!s) { setProfile(null); setProfileError(null); return; }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle();
    if (error) { setProfile(null); setProfileError(new Error(`Could not load your profile: ${error.message}`)); return; }
    if (!data) { setProfile(null); setProfileError(new Error('Your account profile was not found. Please contact support.')); return; }
    setProfile(data as Profile); setProfileError(null);
  };
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) throw error;
      if (!active) return;
      setSession(data.session); await load(data.session);
    }).catch((error: unknown) => {
      if (active) setProfileError(error instanceof Error ? error : new Error('Could not read the authentication session.'));
    }).finally(() => { if (active) setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); setTimeout(() => load(s), 0); });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);
  return <Ctx.Provider value={{ session, profile, loading, profileError, refresh: () => load(session) }}>{children}</Ctx.Provider>;
}
