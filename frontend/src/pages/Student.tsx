import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, supabase, q } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { Area, Btn, Card, Chip, Empty, ErrorBox, Icon, Input, Page, Score, Select, Spinner, TagPicker } from '../components/ui';

const CATS = ['Frontend', 'Backend', 'AI/ML', 'Data', 'Mobile', 'Design', 'DevOps', 'Embedded', 'Product'];
const useSkills = () => useQuery({ queryKey: ['skills'], staleTime: Infinity, queryFn: () => q<any[]>(supabase.from('skills').select('id,name,category').order('name')) });
const useInterests = () => useQuery({ queryKey: ['interests'], staleTime: Infinity, queryFn: () => q<any[]>(supabase.from('interests').select('id,name').order('name')) });

/* ───── Dashboard ───── */
export function Dashboard() {
  const { profile, session } = useAuth(); const uid = session!.user.id;
  const stats = useQuery({ queryKey: ['dash'], queryFn: async () => {
    const c = (t: string, f: (x: any) => any) => f(supabase.from(t).select('*', { count: 'exact', head: true })).then((r: any) => r.count ?? 0);
    const [apps, invs, teams, projects] = await Promise.all([c('project_applications', (x) => x.eq('applicant_id', uid).eq('status', 'pending')), c('collaboration_invitations', (x) => x.eq('recipient_id', uid).eq('status', 'pending')), c('team_members', (x) => x.eq('student_id', uid)), c('projects', (x) => x.eq('owner_id', uid))]);
    return { apps, invs, teams, projects }; } });
  const tiles = [['Pending applications', stats.data?.apps, 'mail', '/app/applications'], ['Invitations', stats.data?.invs, 'group_add', '/app/applications'], ['Teams', stats.data?.teams, 'diversity_3', '/app/teams'], ['My projects', stats.data?.projects, 'folder_open', '/app/projects']];
  return <Page title={`Hello, ${profile?.full_name?.split(' ')[0]}!`} sub="Ready to build something great today?">
    {!profile?.onboarded && <Card className="!bg-tertiary-95 flex items-center justify-between gap-3"><span>Finish your profile so teammates and classroom teams can match you well.</span><Link to="/app/onboarding"><Btn>Complete profile</Btn></Link></Card>}
    <div className="grid md:grid-cols-2 gap-gutter-lg">
      <div className="bg-pale-green border border-soft-green rounded-lg p-gutter-lg flex flex-col gap-3"><span className="font-label text-label-md text-secondary-30">CLASSROOM MODE</span><h2 className="font-headline text-headline-sm">Join your class and get matched</h2><Link to="/app/classrooms"><Btn v="green">Join with code</Btn></Link></div>
      <div className="bg-primary-95 border border-primary-90 rounded-lg p-gutter-lg flex flex-col gap-3"><span className="font-label text-label-md text-primary-40">OPEN DISCOVERY</span><h2 className="font-headline text-headline-sm">Explore projects or post your own</h2><div className="flex gap-2"><Link to="/app/explore"><Btn>Explore</Btn></Link><Link to="/app/projects/new"><Btn v="ghost">New project</Btn></Link></div></div></div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">{tiles.map(([l, v, i, to]: any) => <Link key={l} to={to}><Card className="!p-gutter-md hover:border-primary-orange"><Icon n={i} c="text-primary-50" /><p className="font-display text-headline-md tabular-nums">{v ?? '–'}</p><p className="text-neutral-40 text-body-sm">{l}</p></Card></Link>)}</div></Page>;
}

/* ───── Profile / onboarding ───── */
export function Profile({ onboarding = false }: { onboarding?: boolean }) {
  const { profile, profileError, session, refresh } = useAuth(); const nav = useNavigate(); const uid = session!.user.id;
  const skills = useSkills(), interests = useInterests();
  const mine = useQuery({ queryKey: ['myprofile', uid], queryFn: async () => ({
    skills: await q<any[]>(supabase.from('student_skills').select('skill_id,proficiency').eq('student_id', uid)),
    interests: await q<any[]>(supabase.from('student_interests').select('interest_id').eq('student_id', uid)),
    exp: await q<any[]>(supabase.from('student_experience').select('*').eq('student_id', uid)) }) });
  const [f, setF] = useState<any>(null); const [sk, setSk] = useState<Record<string, string>>({}); const [ints, setInts] = useState<string[]>([]); const [exp, setExp] = useState<any[]>([]);
  const [err, setErr] = useState<unknown>(null); const [saved, setSaved] = useState(false);
  useEffect(() => { if (profile && mine.data && skills.data && interests.data && !f) {
    setF({ ...profile }); const sid = Object.fromEntries(skills.data.map((s) => [s.id, s.name])); const iid = Object.fromEntries(interests.data.map((s) => [s.id, s.name]));
    setSk(Object.fromEntries(mine.data.skills.map((r) => [sid[r.skill_id], r.proficiency]))); setInts(mine.data.interests.map((r) => iid[r.interest_id])); setExp(mine.data.exp); } }, [profile, mine.data, skills.data, interests.data]);
  const save = useMutation({ mutationFn: async () => {
    const { id, role, ...rest } = f;
    const skillRows = Object.entries(sk).map(([n, p]) => ({ skill_id: skills.data!.find((s) => s.name === n)!.id, proficiency: p }));
    const ir = ints.map((n) => interests.data!.find((s) => s.name === n)!.id);
    const experienceRows = exp.filter((e) => e.title?.trim()).map((e) => ({ title: e.title.trim(), description: e.description || null, tech: e.tech || [], url: e.url || null, year: e.year ? Number(e.year) : null }));
    await q(supabase.rpc('save_student_profile', {
      p_profile: { ...rest, academic_year: rest.academic_year ? Number(rest.academic_year) : null, availability_hours: rest.availability_hours !== '' && rest.availability_hours != null ? Number(rest.availability_hours) : null },
      p_skills: skillRows,
      p_interest_ids: ir,
      p_experience: experienceRows,
    }));
  }, onSuccess: async () => { await refresh(); setSaved(true); setErr(null); if (onboarding) nav('/app'); }, onError: setErr });
  const upload = async (file: File) => { try { const path = `${uid}/avatar-${Date.now()}`; const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type }); if (error) throw error;
    setF({ ...f, avatar_url: supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl }); } catch (e) { setErr(e); } };
  if (profileError || mine.error || skills.error || interests.error) return <Page title={onboarding ? 'Set up your profile' : 'My profile'}><ErrorBox error={profileError || mine.error || skills.error || interests.error} /></Page>;
  if (!f) return <Spinner />; const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <Page title={onboarding ? 'Set up your profile' : 'My profile'} sub="This powers classroom team matching and teammate discovery." actions={<Btn onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Btn>}>
    <ErrorBox error={err} />{saved && <p className="p-3 rounded bg-pale-green text-secondary-30">Profile saved.</p>}
    <Card className="grid md:grid-cols-2 gap-gutter-md"><div className="md:col-span-2 flex items-center gap-4"><div className="w-16 h-16 rounded-full bg-primary-95 overflow-hidden inline-flex items-center justify-center">{f.avatar_url ? <img src={f.avatar_url} className="w-full h-full object-cover" alt="" /> : <Icon n="person" />}</div>
      <label className="text-primary-50 underline cursor-pointer">Upload photo<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label></div>
      <Input label="Full name" value={f.full_name || ''} onChange={set('full_name')} /><Input label="College" value={f.college || ''} onChange={set('college')} />
      <Input label="Department" value={f.department || ''} onChange={set('department')} /><Input label="Academic year" type="number" min={1} max={8} value={f.academic_year || ''} onChange={set('academic_year')} />
      <Input label="Section" value={f.section || ''} onChange={set('section')} /><Input label="Location" value={f.location || ''} onChange={set('location')} />
      <div className="md:col-span-2"><Area label="Bio" value={f.bio || ''} onChange={set('bio')} /></div>
      <Input label="GitHub URL" value={f.github_url || ''} onChange={set('github_url')} /><Input label="Portfolio URL" value={f.portfolio_url || ''} onChange={set('portfolio_url')} />
      <Input label="Availability (hours / week)" type="number" min={0} max={80} value={f.availability_hours ?? ''} onChange={set('availability_hours')} />
      <Select label="Collaboration preference" value={f.collaboration_pref || ''} onChange={(v) => setF({ ...f, collaboration_pref: v })} options={[['', 'No preference'], ['remote', 'Remote'], ['in-person', 'In-person'], ['hybrid', 'Hybrid']]} /></Card>
    <Card className="flex flex-col gap-3"><h2 className="font-headline text-headline-sm">Skills</h2>
      <TagPicker options={(skills.data || []).map((s) => s.name)} value={Object.keys(sk)} onChange={(v) => setSk(Object.fromEntries(v.map((n) => [n, sk[n] || 'intermediate'])))} placeholder="Search skills (React, Python, Figma…)" />
      {Object.entries(sk).map(([n, p]) => <div key={n} className="flex items-center justify-between gap-2"><span>{n}</span><select aria-label={`${n} proficiency`} value={p} onChange={(e) => setSk({ ...sk, [n]: e.target.value })} className="px-2 py-1 rounded border border-warm-border">{['beginner', 'intermediate', 'advanced'].map((x) => <option key={x}>{x}</option>)}</select></div>)}</Card>
    <Card className="flex flex-col gap-3"><h2 className="font-headline text-headline-sm">Interests & preferred roles</h2>
      <TagPicker options={(interests.data || []).map((s) => s.name)} value={ints} onChange={setInts} placeholder="Search interests" />
      <div className="flex flex-wrap gap-2">{CATS.map((c) => <Chip key={c} tone={f.preferred_roles?.includes(c) ? 'green' : 'neutral'} onClick={() => setF({ ...f, preferred_roles: f.preferred_roles?.includes(c) ? f.preferred_roles.filter((x: string) => x !== c) : [...(f.preferred_roles || []), c] })}>{c}</Chip>)}</div></Card>
    <Card className="flex flex-col gap-3"><h2 className="font-headline text-headline-sm">Project experience</h2>
      {exp.map((e, i) => <div key={i} className="grid md:grid-cols-3 gap-2"><Input label="Title" value={e.title || ''} onChange={(ev) => setExp(exp.map((x, j) => j === i ? { ...x, title: ev.target.value } : x))} />
        <Input label="Tech (comma separated)" value={(e.tech || []).join(', ')} onChange={(ev) => setExp(exp.map((x, j) => j === i ? { ...x, tech: ev.target.value.split(',').map((t) => t.trim()).filter(Boolean) } : x))} />
        <div className="flex items-end gap-2"><Input label="Year" type="number" value={e.year || ''} onChange={(ev) => setExp(exp.map((x, j) => j === i ? { ...x, year: ev.target.value } : x))} /><Btn v="ghost" onClick={() => setExp(exp.filter((_, j) => j !== i))} aria-label="Remove"><Icon n="delete" /></Btn></div></div>)}
      <Btn v="ghost" className="self-start" onClick={() => setExp([...exp, { title: '', tech: [] }])}><Icon n="add" />Add experience</Btn></Card></Page>;
}

/* ───── Explore (open discovery) ───── */
const PAGE = 9;
export function Explore() {
  const [fl, setFl] = useState({ q: '', skill: '', college: '', location: '', mode: '', category: '' }); const [page, setPage] = useState(0); const qc = useQueryClient(); const { session } = useAuth();
  const list = useQuery({ queryKey: ['listings', fl, page], queryFn: async () => {
    let r = supabase.from('project_public_listings').select('*, profiles:owner_id(full_name)', { count: 'exact' }).eq('is_active', true).order('published_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (fl.q) r = r.or(`title.ilike.%${fl.q}%,summary.ilike.%${fl.q}%`); if (fl.skill) r = r.contains('public_skills', [fl.skill]); if (fl.college) r = r.ilike('college', `%${fl.college}%`);
    if (fl.location) r = r.ilike('location', `%${fl.location}%`); if (fl.mode) r = r.eq('collaboration_mode', fl.mode); if (fl.category) r = r.eq('category', fl.category);
    const { data, count, error } = await r; if (error) throw new Error(error.message); return { rows: data!, count: count ?? 0 }; } });
  const saved = useQuery({ queryKey: ['saved'], queryFn: () => q<any[]>(supabase.from('saved_projects').select('project_id')) });
  const toggle = useMutation({ mutationFn: async (id: string) => { const on = saved.data?.some((s) => s.project_id === id);
    await q(on ? supabase.from('saved_projects').delete().eq('project_id', id).eq('student_id', session!.user.id) : supabase.from('saved_projects').insert({ project_id: id, student_id: session!.user.id })); }, onSuccess: () => qc.invalidateQueries({ queryKey: ['saved'] }) });
  const s = (k: string) => (e: any) => { setPage(0); setFl({ ...fl, [k]: e.target.value }); };
  return <Page title="Explore projects" sub="Public opportunities looking for teammates." actions={<Link to="/app/projects/new"><Btn><Icon n="add" />Post a project</Btn></Link>}>
    <Card className="grid sm:grid-cols-3 lg:grid-cols-6 gap-2 !p-gutter-md"><Input placeholder="Search…" aria-label="Search" value={fl.q} onChange={s('q')} /><Input placeholder="Skill (e.g. React)" aria-label="Skill" value={fl.skill} onChange={s('skill')} /><Input placeholder="College" aria-label="College" value={fl.college} onChange={s('college')} />
      <Input placeholder="Location" aria-label="Location" value={fl.location} onChange={s('location')} /><Select value={fl.mode} onChange={(v) => { setPage(0); setFl({ ...fl, mode: v }); }} options={[['', 'Any mode'], ['remote', 'Remote'], ['in-person', 'In-person'], ['hybrid', 'Hybrid']]} />
      <Input placeholder="Category" aria-label="Category" value={fl.category} onChange={s('category')} /></Card>
    <ErrorBox error={list.error} />
    {list.isLoading ? <Spinner /> : !list.data?.rows.length ? <Empty icon="search_off" title="No projects match" hint="Try clearing a filter, or post your own project." /> :
      <><div className="grid md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">{list.data.rows.map((p: any) => <Card key={p.project_id} className="flex flex-col gap-2 !p-gutter-md">
        <div className="flex justify-between"><Chip tone="orange">{p.category || 'Project'}</Chip><button aria-label="Save project" onClick={() => toggle.mutate(p.project_id)}><Icon n={saved.data?.some((x) => x.project_id === p.project_id) ? 'bookmark' : 'bookmark_border'} c="text-primary-50" /></button></div>
        <Link to={`/app/explore/${p.project_id}`} className="font-title text-title-md hover:underline">{p.title}</Link><p className="text-neutral-40 text-body-sm line-clamp-3">{p.summary}</p>
        <div className="flex flex-wrap gap-1">{p.public_skills.slice(0, 4).map((x: string) => <Chip key={x}>{x}</Chip>)}</div>
        <p className="text-label-md text-secondary-text mt-auto">{p.profiles?.full_name} · {p.collaboration_mode} · {p.open_positions} open</p></Card>)}</div>
        <div className="flex justify-between items-center"><Btn v="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Btn><span className="text-neutral-40">Page {page + 1} of {Math.max(1, Math.ceil(list.data.count / PAGE))}</span><Btn v="ghost" disabled={(page + 1) * PAGE >= list.data.count} onClick={() => setPage(page + 1)}>Next</Btn></div></>}</Page>;
}

export function ProjectDetail() {
  const { id } = useParams(); const { session } = useAuth(); const uid = session!.user.id; const qc = useQueryClient();
  const p = useQuery({ queryKey: ['listing', id], queryFn: () => q<any>(supabase.from('project_public_listings').select('*, profiles:owner_id(full_name,college)').eq('project_id', id!).maybeSingle()) });
  const mine = useQuery({ queryKey: ['myapp', id], queryFn: () => q<any>(supabase.from('project_applications').select('*').eq('project_id', id!).eq('applicant_id', uid).maybeSingle()) });
  const [msg, setMsg] = useState(''); const [link, setLink] = useState(''); const [skills, setSkills] = useState('');
  const apply = useMutation({ mutationFn: () => q(supabase.from('project_applications').insert({ project_id: id, applicant_id: uid, project_title: p.data.title, message: msg, portfolio_url: link || null, skills_shared: skills.split(',').map((s) => s.trim()).filter(Boolean) })), onSuccess: () => qc.invalidateQueries({ queryKey: ['myapp', id] }) });
  const withdraw = useMutation({ mutationFn: () => q(supabase.from('project_applications').update({ status: 'withdrawn' }).eq('id', mine.data.id)), onSuccess: () => qc.invalidateQueries({ queryKey: ['myapp', id] }) });
  if (p.isLoading) return <Spinner />; if (!p.data) return <Empty title="Project not found" hint="It may be private or no longer listed." />;
  const d = p.data, owner = d.owner_id === uid;
  return <Page title={d.title} sub={`by ${d.profiles?.full_name}${d.profiles?.college ? ' · ' + d.profiles.college : ''}`}>
    <Card className="flex flex-col gap-3"><div className="flex flex-wrap gap-2"><Chip tone="orange">{d.category}</Chip><Chip>{d.collaboration_mode}</Chip>{d.location && <Chip>{d.location}</Chip>}{d.weekly_commitment && <Chip>{d.weekly_commitment} h/week</Chip>}{d.duration && <Chip>{d.duration}</Chip>}<Chip tone="green">{d.open_positions} open</Chip></div>
      <p className="whitespace-pre-wrap">{d.summary}</p><div><p className="font-label text-label-lg mb-1">Skills needed</p><div className="flex flex-wrap gap-1">{d.public_skills.map((x: string) => <Chip key={x}>{x}</Chip>)}</div></div>
      {d.public_roles.length > 0 && <div className="flex flex-wrap gap-1">{d.public_roles.map((x: string) => <Chip key={x} tone="green">{x}</Chip>)}</div>}</Card>
    {owner ? <Link to={`/app/projects/${id}`}><Btn>Manage this project</Btn></Link> : mine.data && mine.data.status !== 'withdrawn' ? <Card className="flex items-center justify-between"><span>Your application: <Chip tone={mine.data.status === 'accepted' ? 'green' : 'yellow'}>{mine.data.status}</Chip></span>{mine.data.status === 'pending' && <Btn v="ghost" onClick={() => withdraw.mutate()}>Withdraw</Btn>}</Card> :
      <Card className="flex flex-col gap-3"><h2 className="font-headline text-headline-sm">Apply to join</h2><Area label="Introduce yourself" value={msg} onChange={(e) => setMsg(e.target.value)} /><Input label="Relevant skills (comma separated)" value={skills} onChange={(e) => setSkills(e.target.value)} /><Input label="Portfolio link" value={link} onChange={(e) => setLink(e.target.value)} />
        <ErrorBox error={apply.error} /><Btn onClick={() => apply.mutate()} disabled={apply.isPending || d.open_positions < 1 || msg.trim().length < 10}>{d.open_positions < 1 ? 'No open positions' : 'Send application'}</Btn>{msg.trim().length < 10 && <p className="text-body-sm text-secondary-text">Write at least a short intro (10+ characters).</p>}</Card>}</Page>;
}

/* ───── Teammates ───── */
export function Teammates() {
  const { session } = useAuth(); const uid = session!.user.id;
  const [fl, setFl] = useState({ q: '', skills: '', skill_mode: 'ANY', college: '', location: '', interest: '', project_id: '' }); const [applied, setApplied] = useState(fl); const [page, setPage] = useState(1); const [open, setOpen] = useState<string | null>(null);
  const projects = useQuery({ queryKey: ['ownprojects'], queryFn: () => q<any[]>(supabase.from('projects').select('id,title,open_positions').eq('owner_id', uid)) });
  const res = useQuery({ queryKey: ['discover', applied, page], queryFn: () => api<any>('/students/discover?' + new URLSearchParams(Object.fromEntries(Object.entries({ ...applied, page: String(page), page_size: '12' }).filter(([, v]) => v)) as any)) });
  const invite = useMutation({ mutationFn: (sid: string) => { const pr = projects.data!.find((x) => x.id === fl.project_id)!; return q(supabase.from('collaboration_invitations').insert({ project_id: pr.id, sender_id: uid, recipient_id: sid, project_title: pr.title, message: 'I think you would be a great fit for this project.' })); } });
  return <Page title="Find teammates" sub="Search by skills, interests and college — or pick a project to rank by fit.">
    <Card className="grid sm:grid-cols-3 lg:grid-cols-7 gap-2 !p-gutter-md items-end"><Input placeholder="Name or bio" aria-label="Name" value={fl.q} onChange={(e) => setFl({ ...fl, q: e.target.value })} /><Input placeholder="Skills: React, Python" aria-label="Skills" value={fl.skills} onChange={(e) => setFl({ ...fl, skills: e.target.value })} />
      <Select value={fl.skill_mode} onChange={(v) => setFl({ ...fl, skill_mode: v })} options={ [['ANY', 'Any skill'], ['ALL', 'All skills']] } />
      <Input placeholder="College" aria-label="College" value={fl.college} onChange={(e) => setFl({ ...fl, college: e.target.value })} /><Input placeholder="Interest" aria-label="Interest" value={fl.interest} onChange={(e) => setFl({ ...fl, interest: e.target.value })} />
      <Select value={fl.project_id} onChange={(v) => setFl({ ...fl, project_id: v })} options={[['', 'Rank for project…'], ...(projects.data || []).map((p) => [p.id, p.title] as [string, string])]} /><Btn onClick={() => { setPage(1); setApplied(fl); }}>Search</Btn></Card>
    <ErrorBox error={res.error} />{invite.isSuccess && <p className="p-3 rounded bg-pale-green text-secondary-30">Invitation sent.</p>}<ErrorBox error={invite.error} />
    {res.isLoading ? <Spinner /> : !res.data?.items.length ? <Empty icon="person_search" title="No students found" hint="Loosen your filters." /> :
      <div className="grid md:grid-cols-2 gap-gutter-md">{res.data.items.map((s: any) => <Card key={s.student_id} className="flex flex-col gap-2 !p-gutter-md">
        <div className="flex justify-between"><div><p className="font-title text-title-md">{s.name}</p><p className="text-body-sm text-neutral-40">{s.college} · {s.department}</p></div><Score v={s.match?.score} /></div>
        <div className="flex flex-wrap gap-1">{Object.entries(s.skills).slice(0, 6).map(([k, v]: any) => <Chip key={k} tone={v === 'advanced' ? 'green' : 'neutral'}>{k}</Chip>)}</div>
        {s.match && <p className="text-body-sm text-neutral-40">{s.match.explanation}</p>}
        {open === s.student_id && <div className="text-body-sm bg-light-neutral rounded p-3"><p>{s.bio || 'No bio yet.'}</p><p className="mt-1">Interests: {s.interests.join(', ') || '—'} · {s.experience_count} project(s) · {s.availability_hours ?? '?'} h/week</p>{s.match && <p className="mt-1">Suggested role: {s.match.suggested_contribution}</p>}</div>}
        <div className="flex gap-2 mt-auto"><Btn v="ghost" onClick={() => setOpen(open === s.student_id ? null : s.student_id)}>View profile</Btn><Btn disabled={!fl.project_id || invite.isPending} title={fl.project_id ? '' : 'Choose a project first'} onClick={() => invite.mutate(s.student_id)}>Invite to project</Btn></div></Card>)}</div>}
    {res.data?.total_pages > 1 && <div className="flex items-center justify-center gap-3"><Btn v="ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Btn><span>Page {res.data.page} of {res.data.total_pages} · {res.data.total} students</span><Btn v="ghost" disabled={!res.data.has_next} onClick={() => setPage((value) => value + 1)}>Next</Btn></div>}</Page>;
}

/* ───── My projects, create, manage ───── */
export function MyProjects() {
  const { session } = useAuth(); const uid = session!.user.id;
  const list = useQuery({ queryKey: ['myprojects'], queryFn: () => q<any[]>(supabase.from('projects').select('id,title,category,open_positions,owner_id,project_public_listings(is_active)').order('created_at', { ascending: false })) });
  return <Page title="My projects" actions={<Link to="/app/projects/new"><Btn><Icon n="add" />New project</Btn></Link>}>{list.isLoading ? <Spinner /> : !list.data?.length ? <Empty icon="folder_open" title="No projects yet" hint="Post an idea and find your team." action={<Link to="/app/projects/new"><Btn>Create project</Btn></Link>} /> :
    <div className="grid md:grid-cols-2 gap-gutter-md">{list.data.map((p) => <Link key={p.id} to={`/app/projects/${p.id}`}><Card className="!p-gutter-md hover:border-primary-orange flex flex-col gap-2"><p className="font-title text-title-md">{p.title}</p><div className="flex gap-2"><Chip tone={p.owner_id === uid ? 'orange' : 'green'}>{p.owner_id === uid ? 'Owner' : 'Member'}</Chip><Chip>{p.open_positions} open</Chip><Chip tone={p.project_public_listings ? 'green' : 'neutral'}>{p.project_public_listings ? 'Listed' : 'Private'}</Chip></div></Card></Link>)}</div>}</Page>;
}

const pschema = z.object({ title: z.string().min(3, 'Give it a title'), short_description: z.string().min(10, 'A short pitch (10+ chars)'), description: z.string().optional(), problem_statement: z.string().optional(),
  category: z.string().optional(), team_size: z.coerce.number().min(1).max(30), open_positions: z.coerce.number().min(0).max(29), collaboration_mode: z.enum(['remote', 'in-person', 'hybrid']),
  weekly_commitment: z.coerce.number().min(0).max(80).optional(), duration: z.string().optional(), location: z.string().optional() });
export function NewProject() {
  const nav = useNavigate(); const { session, profile } = useAuth(); const uid = session!.user.id; const skills = useSkills();
  const { register, handleSubmit, getValues, setValue, formState: { errors } } = useForm<any>({ resolver: zodResolver(pschema), defaultValues: { team_size: 4, open_positions: 3, collaboration_mode: 'remote' } });
  const [req, setReq] = useState<{ name: string; importance: number }[]>([]); const [roles, setRoles] = useState<string[]>([]); const [keywords, setKeywords] = useState<string[]>([]); const [analysis, setAnalysis] = useState<any>(null);
  const [publish, setPublish] = useState(false); const [pubSummary, setPubSummary] = useState(''); const [vis, setVis] = useState('public');
  const ai = useMutation({ mutationFn: () => api<any>('/projects/analyze', { method: 'POST', body: JSON.stringify({ text: `${getValues('title')}\n${getValues('short_description')}\n${getValues('description') || ''}\n${getValues('problem_statement') || ''}` }) }),
    onSuccess: (r) => { setAnalysis(r); setReq(r.required_skills.map((s: any) => ({ name: s.name, importance: s.importance }))); setRoles(r.recommended_roles); setKeywords(r.keywords); if (r.project_category) setValue('category', r.project_category); setValue('team_size', r.suggested_team_size); } });
  const save = useMutation({ mutationFn: async (v: any) => {
    const [p] = await q<any[]>(supabase.from('projects').insert({ ...v, owner_id: uid, required_roles: roles, keywords, ai_analysis: analysis, weekly_commitment: v.weekly_commitment || null }).select());
    const rows = req.map((r) => ({ project_id: p.id, skill_id: skills.data!.find((s) => s.name === r.name)?.id, importance: r.importance })).filter((r) => r.skill_id);
    if (rows.length) await q(supabase.from('project_requirements').insert(rows));
    if (publish) await q(supabase.from('project_public_listings').insert({ project_id: p.id, owner_id: uid, title: v.title, summary: pubSummary || v.short_description, category: v.category, public_skills: req.map((r) => r.name), public_roles: roles, college: profile?.college, location: v.location, collaboration_mode: v.collaboration_mode, weekly_commitment: v.weekly_commitment || null, duration: v.duration, open_positions: v.open_positions, visibility: vis }));
    return p; }, onSuccess: (p) => nav(`/app/projects/${p.id}`) });
  return <Page title="New project" sub="Your full description stays private. Only the listing you approve is shown publicly.">
    <form onSubmit={handleSubmit((v) => save.mutate(v))} className="flex flex-col gap-gutter-lg">
      <Card className="grid md:grid-cols-2 gap-gutter-md"><div className="md:col-span-2"><Input label="Project title" error={errors.title?.message as string} {...register('title')} /></div>
        <div className="md:col-span-2"><Input label="Short description (used for the public listing unless you write a separate one)" error={errors.short_description?.message as string} {...register('short_description')} /></div>
        <div className="md:col-span-2"><Area label="🔒 Full description (private)" {...register('description')} /></div><div className="md:col-span-2"><Area label="🔒 Problem statement (private)" {...register('problem_statement')} /></div>
        <Input label="Category" {...register('category')} /><Input label="Location" {...register('location')} /><Input label="Team size" type="number" {...register('team_size')} /><Input label="Open positions" type="number" {...register('open_positions')} />
        <Input label="Weekly commitment (hours)" type="number" {...register('weekly_commitment')} /><Input label="Duration" placeholder="e.g. 3 months" {...register('duration')} />
        <label className="flex flex-col gap-1.5 font-label text-label-lg">Collaboration mode<select {...register('collaboration_mode')} className="px-3.5 py-2.5 rounded border border-warm-border"><option value="remote">Remote</option><option value="in-person">In-person</option><option value="hybrid">Hybrid</option></select></label></Card>
      <Card className="flex flex-col gap-3"><div className="flex justify-between items-center"><h2 className="font-headline text-headline-sm">Requirements</h2><Btn type="button" v="green" disabled={ai.isPending} onClick={() => ai.mutate()}><Icon n="auto_awesome" />{ai.isPending ? 'Analysing…' : 'AI Analyse Project'}</Btn></div>
        <ErrorBox error={ai.error} />{analysis && <p className="text-body-sm text-secondary-text">Suggestions from {analysis.source}. Edit freely before saving.{analysis.unrecognised_skills?.length ? ` Not in our skill list (ignored): ${analysis.unrecognised_skills.map((s: any) => s.name).join(', ')}` : ''}</p>}
        <TagPicker options={(skills.data || []).map((s) => s.name)} value={req.map((r) => r.name)} onChange={(v) => setReq(v.map((n) => req.find((r) => r.name === n) || { name: n, importance: 0.6 }))} placeholder="Add required skills" />
        {req.map((r) => <div key={r.name} className="flex items-center gap-3"><span className="w-40">{r.name}</span><input type="range" min={0.1} max={1} step={0.1} value={r.importance} aria-label={`${r.name} importance`} onChange={(e) => setReq(req.map((x) => x.name === r.name ? { ...x, importance: Number(e.target.value) } : x))} /><span className="tabular-nums">{Math.round(r.importance * 100)}%</span></div>)}
        <p className="font-label text-label-lg">Roles needed</p><TagPicker options={['Frontend Developer', 'Backend Developer', 'ML Engineer', 'Mobile Developer', 'UI/UX Designer', 'Data Analyst', 'DevOps Engineer', 'Embedded Engineer', 'Product Manager']} value={roles} onChange={setRoles} placeholder="Add roles" /></Card>
      <Card className="flex flex-col gap-3"><label className="flex items-center gap-2"><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />Publish a public listing now</label>
        {publish && <><Area label="Public summary (only this text is shown)" value={pubSummary} onChange={(e) => setPubSummary(e.target.value)} /><Select label="Visible to" value={vis} onChange={setVis} options={[['public', 'All students'], ['college', 'My college only']]} /></>}</Card>
      <ErrorBox error={save.error} /><Btn type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Create project'}</Btn></form></Page>;
}

export function ManageProject() {
  const { id } = useParams(); const qc = useQueryClient(); const { session, profile } = useAuth(); const uid = session!.user.id; const [tab, setTab] = useState('apps'); const [m, setM] = useState('');
  const p = useQuery({ queryKey: ['proj', id], queryFn: () => q<any>(supabase.from('projects').select('*, project_public_listings(*), project_members(student_id, role, profiles(full_name))').eq('id', id!).maybeSingle()) });
  const apps = useQuery({ queryKey: ['projapps', id], enabled: p.data?.owner_id === uid, queryFn: () => q<any[]>(supabase.from('project_applications').select('*, profiles:applicant_id(full_name,college)').eq('project_id', id!).order('created_at', { ascending: false })) });
  const [recPage, setRecPage] = useState(1); const [useAiRequirements, setUseAiRequirements] = useState(false);
  const recs = useQuery({ queryKey: ['recs', id, recPage, useAiRequirements], enabled: tab === 'recs' && p.data?.owner_id === uid, queryFn: () => api<any>(`/projects/${id}/recommendations${useAiRequirements ? '/analyze' : ''}?page=${recPage}&page_size=12`, useAiRequirements ? { method: 'POST' } : {}) });
  const inv = (e: any) => { setM(e.message || ''); };
  const decide = useMutation({ mutationFn: ({ a, d }: any) => q(supabase.rpc('decide_application', { app_id: a, decision: d })), onSuccess: () => { qc.invalidateQueries({ queryKey: ['projapps', id] }); qc.invalidateQueries({ queryKey: ['proj', id] }); }, onError: inv });
  const invite = useMutation({ mutationFn: (sid: string) => q(supabase.from('collaboration_invitations').insert({ project_id: id, sender_id: uid, recipient_id: sid, project_title: p.data.title, message: 'You look like a great fit!' })), onSuccess: () => setM('Invitation sent.'), onError: inv });
  const pub = useMutation({ mutationFn: async () => { const d = p.data; const reqs = await q<any[]>(supabase.from('project_requirements').select('skills(name)').eq('project_id', id!));
    await q(supabase.from('project_public_listings').upsert({ project_id: id, owner_id: uid, title: d.title, summary: d.short_description || d.title, category: d.category, public_skills: reqs.map((r) => r.skills.name), public_roles: d.required_roles, college: profile?.college, location: d.location, collaboration_mode: d.collaboration_mode, weekly_commitment: d.weekly_commitment, duration: d.duration, open_positions: d.open_positions, is_active: true })); }, onSuccess: () => qc.invalidateQueries({ queryKey: ['proj', id] }), onError: inv });
  const unpub = useMutation({ mutationFn: () => q(supabase.from('project_public_listings').update({ is_active: false }).eq('project_id', id!)), onSuccess: () => qc.invalidateQueries({ queryKey: ['proj', id] }) });
  if (p.isLoading) return <Spinner />; if (!p.data) return <Empty title="Project not found" />; const d = p.data, owner = d.owner_id === uid, listing = d.project_public_listings;
  return <Page title={d.title} sub={owner ? 'You own this project' : 'You are a member'} actions={owner && (listing?.is_active ? <Btn v="ghost" onClick={() => unpub.mutate()}>Unpublish listing</Btn> : <Btn onClick={() => pub.mutate()}>Publish listing</Btn>)}>
    {m && <p className="p-3 rounded bg-light-neutral">{m}</p>}
    <Card className="flex flex-col gap-2"><p className="text-body-sm text-secondary-text">🔒 Private details (visible only to owner and members)</p><p className="whitespace-pre-wrap">{d.description || '—'}</p><p className="whitespace-pre-wrap text-neutral-40">{d.problem_statement}</p><Chip tone="green">{d.open_positions} open positions</Chip></Card>
    <div className="flex gap-2">{(owner ? [['apps', 'Applications'], ['recs', 'Recommended teammates'], ['team', 'Team']] : [['team', 'Team']]).map(([k, l]) => <Btn key={k} v={tab === k || (!owner && k === 'team') ? 'primary' : 'ghost'} onClick={() => setTab(k)}>{l}</Btn>)}</div>
    {(tab === 'team' || !owner) && <Card><ul className="flex flex-col gap-2">{d.project_members.map((x: any) => <li key={x.student_id} className="flex justify-between"><span>{x.profiles.full_name}</span><Chip>{x.role || 'Member'}</Chip></li>)}</ul></Card>}
    {owner && tab === 'apps' && (apps.isLoading ? <Spinner /> : !apps.data?.length ? <Empty icon="mail" title="No applications yet" hint="Publish a listing so students can find and apply." /> : <div className="flex flex-col gap-2">{apps.data.map((a) => <Card key={a.id} className="!p-gutter-md flex flex-col gap-2"><div className="flex justify-between"><b>{a.profiles.full_name}</b><Chip tone={a.status === 'accepted' ? 'green' : a.status === 'pending' ? 'yellow' : 'neutral'}>{a.status}</Chip></div><p>{a.message}</p>{a.portfolio_url && <a className="text-primary-50 underline" href={a.portfolio_url} target="_blank" rel="noreferrer">Portfolio</a>}
      {a.status === 'pending' && <div className="flex gap-2"><Btn v="green" onClick={() => decide.mutate({ a: a.id, d: 'accepted' })}>Accept</Btn><Btn v="ghost" onClick={() => decide.mutate({ a: a.id, d: 'rejected' })}>Reject</Btn></div>}</Card>)}</div>)}
    {owner && tab === 'recs' && <><div className="flex gap-2"><Btn v={useAiRequirements ? 'ghost' : 'primary'} onClick={() => { setRecPage(1); setUseAiRequirements(false); }}>Saved requirements</Btn><Btn v={useAiRequirements ? 'primary' : 'ghost'} onClick={() => { setRecPage(1); setUseAiRequirements(true); }}>Analyze description with Gemini</Btn></div>
      {recs.isLoading ? <Spinner /> : recs.error ? <ErrorBox error={recs.error} /> : !recs.data?.items.length ? <Empty title="No candidates yet" hint="Add project requirements or a description to get recommendations." /> :
        <><div className="grid md:grid-cols-2 gap-gutter-md">{recs.data.items.map((r: any) => <Card key={r.student_id} className="!p-gutter-md flex flex-col gap-2"><div className="flex justify-between"><b>{r.name}</b><Score v={r.score} /></div><p className="text-body-sm text-neutral-40">{r.explanation}</p><p className="text-body-sm">{r.suggested_contribution}</p><div className="flex flex-wrap gap-1">{r.matching_skills.map((s: string) => <Chip key={s} tone="green">{s}</Chip>)}{r.missing_skills.map((s: string) => <Chip key={s}>{s}</Chip>)}{r.matching_interests?.map((s: string) => <Chip key={s} tone="orange">{s}</Chip>)}</div><Btn onClick={() => invite.mutate(r.student_id)}>Invite</Btn></Card>)}</div>
          {recs.data.total_pages > 1 && <div className="flex items-center justify-center gap-3"><Btn v="ghost" disabled={recPage <= 1} onClick={() => setRecPage((value) => value - 1)}>Previous</Btn><span>Page {recs.data.page} of {recs.data.total_pages} · {recs.data.total} students</span><Btn v="ghost" disabled={recPage >= recs.data.total_pages} onClick={() => setRecPage((value) => value + 1)}>Next</Btn></div>}</>}</>}</Page>;
}

/* ───── Applications & invitations ───── */
export function Applications() {
  const { session } = useAuth(); const uid = session!.user.id; const qc = useQueryClient();
  const apps = useQuery({ queryKey: ['myapps'], queryFn: () => q<any[]>(supabase.from('project_applications').select('*').eq('applicant_id', uid).order('created_at', { ascending: false })) });
  const invs = useQuery({ queryKey: ['myinvs'], queryFn: () => q<any[]>(supabase.from('collaboration_invitations').select('*, profiles:sender_id(full_name)').eq('recipient_id', uid).order('created_at', { ascending: false })) });
  const sent = useQuery({ queryKey: ['sentinvs'], queryFn: () => q<any[]>(supabase.from('collaboration_invitations').select('*, profiles:recipient_id(full_name)').eq('sender_id', uid).order('created_at', { ascending: false })) });
  const re = () => { ['myapps', 'myinvs', 'sentinvs', 'dash', 'unread'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); };
  const respond = useMutation({ mutationFn: ({ id, a }: any) => q(supabase.rpc('respond_invitation', { inv_id: id, accept: a })), onSuccess: re });
  const withdraw = useMutation({ mutationFn: (id: string) => q(supabase.from('project_applications').update({ status: 'withdrawn' }).eq('id', id)), onSuccess: re });
  const tone = (s: string) => s === 'accepted' ? 'green' : s === 'pending' ? 'yellow' : 'neutral';
  return <Page title="Applications & invitations"><ErrorBox error={respond.error} />
    <h2 className="font-headline text-headline-sm">Invitations for you</h2>{!invs.data?.length ? <Empty icon="group_add" title="No invitations" /> : invs.data.map((i) => <Card key={i.id} className="!p-gutter-md flex items-center justify-between gap-2 flex-wrap"><div><b>{i.project_title}</b><p className="text-body-sm text-neutral-40">from {i.profiles?.full_name}{i.role ? ` · ${i.role}` : ''}</p></div>
      {i.status === 'pending' ? <div className="flex gap-2"><Btn v="green" onClick={() => respond.mutate({ id: i.id, a: true })}>Accept</Btn><Btn v="ghost" onClick={() => respond.mutate({ id: i.id, a: false })}>Decline</Btn></div> : <Chip tone={tone(i.status) as any}>{i.status}</Chip>}</Card>)}
    <h2 className="font-headline text-headline-sm">My applications</h2>{!apps.data?.length ? <Empty icon="mail" title="No applications yet" action={<Link to="/app/explore"><Btn>Explore projects</Btn></Link>} /> : apps.data.map((a) => <Card key={a.id} className="!p-gutter-md flex items-center justify-between"><Link to={`/app/explore/${a.project_id}`} className="font-title">{a.project_title}</Link><div className="flex gap-2 items-center"><Chip tone={tone(a.status) as any}>{a.status}</Chip>{a.status === 'pending' && <Btn v="ghost" onClick={() => withdraw.mutate(a.id)}>Withdraw</Btn>}</div></Card>)}
    <h2 className="font-headline text-headline-sm">Invitations I sent</h2>{!sent.data?.length ? <p className="text-neutral-40">None.</p> : sent.data.map((i) => <Card key={i.id} className="!p-gutter-md flex justify-between"><span>{i.profiles?.full_name} → {i.project_title}</span><Chip tone={tone(i.status) as any}>{i.status}</Chip></Card>)}</Page>;
}

/* ───── My teams + classrooms ───── */
export function MyTeams() {
  const teams = useQuery({ queryKey: ['myteams'], queryFn: () => q<any[]>(supabase.from('teams').select('*, classrooms(name), team_members(student_id, role_label, profiles(full_name))')) });
  const projs = useQuery({ queryKey: ['myprojects'], queryFn: () => q<any[]>(supabase.from('projects').select('id,title,project_members(student_id)')) });
  return <Page title="My teams">{teams.isLoading ? <Spinner /> : <>
    <h2 className="font-headline text-headline-sm">Classroom teams</h2>{!teams.data?.length ? <Empty icon="diversity_3" title="No published teams yet" hint="When your lecturer publishes results, your team appears here." /> : teams.data.map((t) => <Card key={t.id} className="flex flex-col gap-2"><div className="flex justify-between"><div><p className="font-title text-title-md">{t.name}</p><p className="text-body-sm text-neutral-40">{t.classrooms?.name}</p></div><Chip tone="green">Compatibility {Math.round(t.score)}%</Chip></div>
      <div className="grid sm:grid-cols-2 gap-2">{t.team_members.map((m: any) => <div key={m.student_id} className="flex justify-between bg-light-neutral rounded p-2.5"><span>{m.profiles.full_name}</span><Chip>{m.role_label}</Chip></div>)}</div>
      <details className="text-body-sm text-neutral-40"><summary className="cursor-pointer">How is this score calculated?</summary>{Object.entries(t.breakdown?.metrics || {}).map(([k, v]: any) => <p key={k}>{k}: {Math.round(v * 100)}% × weight {t.breakdown.weights[k]}</p>)}</details></Card>)}
    <h2 className="font-headline text-headline-sm">Project teams</h2>{!projs.data?.length ? <Empty title="No project teams" action={<Link to="/app/explore"><Btn>Find a project</Btn></Link>} /> : projs.data.map((p) => <Link key={p.id} to={`/app/projects/${p.id}`}><Card className="!p-gutter-md flex justify-between hover:border-primary-orange"><b>{p.title}</b><Chip>{p.project_members.length} members</Chip></Card></Link>)}</>}</Page>;
}

export function Classrooms() {
  const [sp] = useSearchParams(); const [code, setCode] = useState(sp.get('code') || ''); const qc = useQueryClient();
  const list = useQuery({ queryKey: ['myclasses'], queryFn: () => q<any[]>(supabase.from('classrooms').select('id,name,college,department,section,description, profiles:organizer_id(full_name)')) });
  const join = useMutation({ mutationFn: () => q(supabase.rpc('join_classroom', { code })), onSuccess: () => { setCode(''); qc.invalidateQueries({ queryKey: ['myclasses'] }); } });
  return <Page title="Classrooms" sub="Join your class with the code from your lecturer.">
    <Card className="flex flex-col sm:flex-row gap-2 sm:items-end"><div className="flex-1"><Input label="Classroom code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} placeholder="e.g. DEMO35" /></div><Btn disabled={code.length < 4 || join.isPending} onClick={() => join.mutate()}>Join classroom</Btn></Card>
    <ErrorBox error={join.error} />{join.isSuccess && <p className="p-3 rounded bg-pale-green text-secondary-30">You joined the classroom.</p>}
    {list.isLoading ? <Spinner /> : !list.data?.length ? <Empty icon="school" title="No classrooms yet" /> : <div className="grid md:grid-cols-2 gap-gutter-md">{list.data.map((c) => <Card key={c.id} className="!p-gutter-md"><p className="font-title text-title-md">{c.name}</p><p className="text-body-sm text-neutral-40">{c.profiles?.full_name} · {c.college} {c.section && `· Section ${c.section}`}</p></Card>)}</div>}</Page>;
}
