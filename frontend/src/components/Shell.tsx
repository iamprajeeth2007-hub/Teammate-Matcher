import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/auth';
import { supabase } from '../lib/supabase';
import { Icon } from './ui';
const student = [['/app', 'dashboard', 'Dashboard'], ['/app/explore', 'explore', 'Explore Projects'], ['/app/teammates', 'person_search', 'Find Teammates'], ['/app/teams', 'diversity_3', 'My Teams'],
  ['/app/classrooms', 'school', 'Classroom'], ['/app/projects', 'folder_open', 'My Projects'], ['/app/applications', 'mail', 'Applications'], ['/app/notifications', 'notifications', 'Notifications'], ['/app/profile', 'account_circle', 'My Profile']];
const organizer = [['/org', 'dashboard', 'Dashboard'], ['/org/classrooms/new', 'add_circle', 'New Classroom'], ['/org/notifications', 'notifications', 'Notifications']];
export default function Shell({ kind }: { kind: 'student' | 'org' }) {
  const { profile } = useAuth(); const nav = useNavigate(); const links = kind === 'student' ? student : organizer;
  const unread = useQuery({ queryKey: ['unread'], refetchInterval: 30000, queryFn: async () => (await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)).count ?? 0 });
  const item = ([to, icon, label]: string[]) => <NavLink key={to} to={to} end={to === '/app' || to === '/org'} className={({ isActive }) => `flex items-center gap-3 px-3 py-2.5 rounded font-label text-label-lg ${isActive ? 'bg-primary-orange text-primary-text' : 'text-neutral-40 hover:bg-light-neutral'}`}>
    <Icon n={icon} /><span className="flex-1">{label}</span>{label === 'Notifications' && !!unread.data && <span className="min-w-6 h-6 px-1.5 rounded-full bg-primary-orange text-label-md inline-flex items-center justify-center">{unread.data}</span>}</NavLink>;
  return <div className="min-h-screen flex flex-col lg:flex-row">
    <aside className="hidden lg:flex w-[256px] shrink-0 bg-surface-card border-r border-warm-border flex-col justify-between p-gutter-md sticky top-0 h-screen">
      <div className="flex flex-col gap-gutter-lg"><a href="/" className="flex items-center gap-2.5 px-2 pt-1"><span className="w-9 h-9 rounded-md bg-primary-orange inline-flex items-center justify-center font-display font-extrabold">35</span><span className="font-display text-headline-sm">TEAM 35</span></a>
        <nav className="flex flex-col gap-1" aria-label="Main">{links.map(item)}</nav></div>
      <button className="flex items-center gap-3 px-3 py-2.5 text-neutral-40 hover:bg-light-neutral rounded" onClick={async () => { await supabase.auth.signOut(); nav('/'); }}><Icon n="logout" />Sign out</button></aside>
    <div className="flex-1 min-w-0 flex flex-col">
      <header className="sticky top-0 z-20 h-[72px] bg-light-surface border-b border-warm-border px-gutter-lg flex items-center justify-between">
        <span className="lg:hidden w-8 h-8 rounded-md bg-primary-orange inline-flex items-center justify-center font-display font-extrabold">35</span>
        <span className="hidden lg:block text-neutral-40 font-label">{kind === 'org' ? 'Organizer workspace' : 'Student workspace'}</span>
        <div className="flex items-center gap-3"><span className="font-label text-label-lg">{profile?.full_name}</span>
          <div className="w-8 h-8 rounded-full bg-primary-95 overflow-hidden inline-flex items-center justify-center font-display">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" /> : profile?.full_name?.[0]}</div></div></header>
      <main className="flex-1 p-gutter-md md:p-gutter-lg max-w-[1160px] w-full mx-auto pb-28 lg:pb-gutter-xl"><Outlet /></main>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-surface-card border-t border-warm-border flex justify-around py-2 z-30" aria-label="Mobile">
        {links.slice(0, 5).map(([to, icon, label]) => <NavLink key={to} to={to} end className={({ isActive }) => `flex flex-col items-center text-label-sm px-2 ${isActive ? 'text-primary-50' : 'text-neutral-40'}`}><Icon n={icon} />{label.split(' ')[0]}</NavLink>)}
        <button className="flex flex-col items-center text-label-sm px-2 text-neutral-40" onClick={async () => { await supabase.auth.signOut(); nav('/'); }}><Icon n="logout" />Out</button></nav></div></div>;
}
