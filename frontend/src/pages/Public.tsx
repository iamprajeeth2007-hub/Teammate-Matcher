import { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase, configured } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { Btn, Card, Input, Icon, ErrorBox } from '../components/ui';

export function Landing() {
  const { profile } = useAuth();
  return <div className="min-h-screen bg-light-surface">
    <header className="max-w-[1240px] mx-auto flex items-center justify-between p-gutter-lg"><div className="flex items-center gap-2.5"><span className="w-9 h-9 rounded-md bg-primary-orange inline-flex items-center justify-center font-display font-extrabold">35</span><span className="font-display text-headline-sm">TEAM 35</span></div>
      <div className="flex gap-2">{profile ? <Link to={profile.role === 'organizer' ? '/org' : '/app'}><Btn>Open app</Btn></Link> : <><Link to="/auth"><Btn v="ghost">Sign in</Btn></Link><Link to="/auth?mode=signup"><Btn>Get started</Btn></Link></>}</div></header>
    <section className="max-w-[1240px] mx-auto px-gutter-lg py-section-sm text-center flex flex-col items-center gap-gutter-md">
      <span className="px-3 py-1.5 rounded-sm bg-pale-green text-secondary-30 font-label text-label-md">AI-powered student collaboration</span>
      <h1 className="font-display text-display-lg-mobile md:text-display-lg max-w-3xl">Find Your People. Build Something Great.</h1>
      <p className="text-body-lg text-neutral-40 max-w-2xl">Split a whole classroom into balanced teams in one click, or discover open projects and teammates across colleges.</p>
      <Link to="/auth?mode=signup"><Btn className="!px-6 !py-3">Create your free account</Btn></Link></section>
    <section className="max-w-[1240px] mx-auto px-gutter-lg pb-section-lg grid md:grid-cols-2 gap-gutter-lg">
      <div className="bg-pale-green border border-soft-green rounded-lg p-gutter-lg flex flex-col gap-2"><Icon n="school" c="text-secondary-30" /><h2 className="font-headline text-headline-md">Classroom Mode</h2>
        <p className="text-neutral-40">Lecturers create a classroom, students join with a code, and an optimiser builds balanced teams across the whole class — with an explainable score for every team.</p></div>
      <div className="bg-primary-95 border border-primary-90 rounded-lg p-gutter-lg flex flex-col gap-2"><Icon n="explore" c="text-primary-50" /><h2 className="font-headline text-headline-md">Open Discovery</h2>
        <p className="text-neutral-40">Post a project, let Gemini break down the skills you need, find matching students, and manage applications and invitations — your private idea stays private.</p></div></section></div>;
}

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(8, 'At least 8 characters'), full_name: z.string().optional() });
type F = z.infer<typeof schema>;
export function Auth() {
  const { session, profile } = useAuth(); const nav = useNavigate();
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>(new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'signin');
  const [role, setRole] = useState<'student' | 'organizer'>('student'); const [err, setErr] = useState<unknown>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<F>({ resolver: zodResolver(mode === 'reset' ? schema.partial({ password: true }) : schema) });
  if (session && profile) return <Navigate to={profile.role === 'organizer' ? '/org' : profile.onboarded ? '/app' : '/app/onboarding'} replace />;
  const submit = handleSubmit(async (v) => {
    setErr(null); setMsg(''); setBusy(true);
    try {
      if (mode === 'signup') {
        if (!v.full_name?.trim()) throw new Error('Enter your full name');
        const { data, error } = await supabase.auth.signUp({ email: v.email, password: v.password, options: { data: { full_name: v.full_name, role }, emailRedirectTo: location.origin } });
        if (error) throw error; if (!data.session) setMsg('Check your inbox to verify your email, then sign in.');
      } else if (mode === 'signin') { const { error } = await supabase.auth.signInWithPassword({ email: v.email, password: v.password }); if (error) throw error; nav('/app'); }
      else { const { error } = await supabase.auth.resetPasswordForEmail(v.email, { redirectTo: location.origin + '/auth' }); if (error) throw error; setMsg('Password reset email sent.'); }
    } catch (e) { setErr(e); } finally { setBusy(false); }
  });
  return <div className="min-h-screen flex items-center justify-center p-gutter-md bg-light-surface"><Card className="w-full max-w-md flex flex-col gap-gutter-md">
    <div className="flex items-center gap-2.5"><span className="w-9 h-9 rounded-md bg-primary-orange inline-flex items-center justify-center font-display font-extrabold">35</span><h1 className="font-headline text-headline-md">{mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}</h1></div>
    {!configured && <ErrorBox error={new Error('Supabase is not configured (set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY).')} />}
    {mode === 'signup' && <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account type">{(['student', 'organizer'] as const).map((r) => <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)}
      className={`p-3 rounded border text-left ${role === r ? 'border-primary-orange bg-primary-95' : 'border-warm-border'}`}><Icon n={r === 'student' ? 'person' : 'school'} /><div className="font-label text-label-lg capitalize">{r === 'organizer' ? 'Lecturer / Organizer' : 'Student'}</div></button>)}</div>}
    <form onSubmit={submit} className="flex flex-col gap-gutter-md">
      {mode === 'signup' && <Input label="Full name" {...register('full_name')} />}
      <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      {mode !== 'reset' && <Input label="Password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} error={errors.password?.message} {...register('password')} />}
      <ErrorBox error={err} />{msg && <p className="p-3 rounded bg-pale-green text-secondary-30">{msg}</p>}
      <Btn type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</Btn></form>
    {mode !== 'reset' && <Btn v="ghost" onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } })}>Continue with Google</Btn>}
    <div className="flex justify-between text-body-sm text-neutral-40">
      <button onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')} className="underline">{mode === 'signup' ? 'Have an account? Sign in' : 'New here? Create account'}</button>
      {mode === 'signin' && <button onClick={() => setMode('reset')} className="underline">Forgot password?</button>}</div></Card></div>;
}
