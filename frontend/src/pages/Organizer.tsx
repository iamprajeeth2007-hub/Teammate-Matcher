import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, API, supabase, q } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { Area, Btn, Card, Chip, Empty, ErrorBox, Icon, Input, Page, Select, Spinner } from '../components/ui';

export function OrgDashboard() {
  const { session } = useAuth();
  const d = useQuery({ queryKey: ['orgdash'], queryFn: async () => {
    const cls = await q<any[]>(supabase.from('classrooms').select('*, classroom_members(count), matching_sessions(id,status,strategy,created_at,metrics)').eq('organizer_id', session!.user.id).order('created_at', { ascending: false }));
    return cls; } });
  if (d.isLoading) return <Spinner />; const cls = d.data || [];
  const total = cls.reduce((a, c) => a + (c.classroom_members[0]?.count || 0), 0), sessions = cls.flatMap((c) => c.matching_sessions.map((s: any) => ({ ...s, cname: c.name })));
  const scored = sessions.filter((s: any) => s.metrics?.avg_score != null);
  return <Page title="Organizer dashboard" sub="Create classrooms and form balanced teams." actions={<Link to="/org/classrooms/new"><Btn><Icon n="add" />New classroom</Btn></Link>}>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">{[['Classrooms', cls.length], ['Active', cls.filter((c) => c.status === 'active').length], ['Registered students', total], ['Avg team score', scored.length ? Math.round(scored.reduce((a: number, s: any) => a + s.metrics.avg_score, 0) / scored.length) + '%' : '–']].map(([l, v]) =>
      <Card key={l as string} className="!p-gutter-md"><p className="font-display text-headline-md tabular-nums">{v}</p><p className="text-neutral-40 text-body-sm">{l}</p></Card>)}</div>
    <h2 className="font-headline text-headline-sm">Your classrooms</h2>
    {!cls.length ? <Empty icon="school" title="No classrooms yet" hint="Create one and share the join code with your students." action={<Link to="/org/classrooms/new"><Btn>Create classroom</Btn></Link>} /> :
      <div className="grid md:grid-cols-2 gap-gutter-md">{cls.map((c) => { const n = c.classroom_members[0]?.count || 0; const pct = c.expected_students ? Math.min(100, Math.round((n / c.expected_students) * 100)) : null;
        return <Link key={c.id} to={`/org/classrooms/${c.id}`}><Card className="!p-gutter-md hover:border-primary-orange flex flex-col gap-2"><div className="flex justify-between"><p className="font-title text-title-md">{c.name}</p><Chip tone="green">{c.join_code}</Chip></div>
          <p className="text-body-sm text-neutral-40">{n}{c.expected_students ? ` / ${c.expected_students}` : ''} students joined · team size {c.default_team_size}</p>{pct !== null && <div className="h-1.5 rounded-full bg-warm-border"><div className="h-full bg-soft-green rounded-full" style={{ width: pct + '%' }} /></div>}</Card></Link>; })}</div>}
    {sessions.length > 0 && <><h2 className="font-headline text-headline-sm">Team generation history</h2>{sessions.sort((a: any, b: any) => b.created_at.localeCompare(a.created_at)).slice(0, 8).map((s: any) => <Link key={s.id} to={`/org/sessions/${s.id}`}><Card className="!p-gutter-md flex justify-between hover:border-primary-orange"><span>{s.cname} · {s.strategy} · {new Date(s.created_at).toLocaleString()}</span><span className="flex gap-2"><Chip>{s.metrics?.teams ?? 0} teams</Chip><Chip tone={s.status === 'published' ? 'green' : 'neutral'}>{s.status}</Chip></span></Card></Link>)}</>}</Page>;
}

const cs = z.object({ name: z.string().min(3, 'Name the classroom'), college: z.string().optional(), department: z.string().optional(), academic_year: z.coerce.number().min(1).max(8).optional(), section: z.string().optional(),
  expected_students: z.coerce.number().min(1).max(2000).optional(), default_team_size: z.coerce.number().min(2).max(12), description: z.string().optional() });
export function NewClassroom() {
  const nav = useNavigate(); const { session } = useAuth(); const { register, handleSubmit, formState: { errors } } = useForm<any>({ resolver: zodResolver(cs), defaultValues: { default_team_size: 5 } });
  const m = useMutation({ mutationFn: async (v: any) => { const [c] = await q<any[]>(supabase.from('classrooms').insert({ ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '' && x !== undefined && !Number.isNaN(x))), organizer_id: session!.user.id }).select()); return c; }, onSuccess: (c) => nav(`/org/classrooms/${c.id}`) });
  return <Page title="Create classroom" sub="A unique join code is generated automatically."><form onSubmit={handleSubmit((v) => m.mutate(v))}><Card className="grid md:grid-cols-2 gap-gutter-md">
    <div className="md:col-span-2"><Input label="Classroom name" error={errors.name?.message as string} {...register('name')} /></div><Input label="College" {...register('college')} /><Input label="Department" {...register('department')} />
    <Input label="Academic year" type="number" {...register('academic_year')} /><Input label="Section" {...register('section')} /><Input label="Expected students" type="number" {...register('expected_students')} /><Input label="Default team size" type="number" error={errors.default_team_size?.message as string} {...register('default_team_size')} />
    <div className="md:col-span-2"><Area label="Description" {...register('description')} /></div><div className="md:col-span-2"><ErrorBox error={m.error} /></div><Btn type="submit" disabled={m.isPending}>Create classroom</Btn></Card></form></Page>;
}

export function ClassroomDetail() {
  const { id } = useParams(); const nav = useNavigate(); const qc = useQueryClient(); const [search, setSearch] = useState('');
  const c = useQuery({ queryKey: ['class', id], queryFn: () => q<any>(supabase.from('classrooms').select('*').eq('id', id!).maybeSingle()) });
  const mem = useQuery({ queryKey: ['members', id], queryFn: () => q<any[]>(supabase.from('classroom_members').select('student_id,excluded,joined_at,profiles(full_name,college,department,onboarded,preferred_roles)').eq('classroom_id', id!).order('joined_at')) });
  const ses = useQuery({ queryKey: ['sessions', id], queryFn: () => q<any[]>(supabase.from('matching_sessions').select('*').eq('classroom_id', id!).order('created_at', { ascending: false })) });
  const [cfg, setCfg] = useState({ strategy: 'hybrid', team_size: 0, avoid_previous: false, remainder_policy: 'distribute' }); const [ann, setAnn] = useState({ t: '', b: '' }); const [info, setInfo] = useState('');
  const gen = useMutation({ mutationFn: () => api<any>(`/classrooms/${id}/generate-teams`, { method: 'POST', body: JSON.stringify({ ...cfg, team_size: cfg.team_size || c.data.default_team_size }) }), onSuccess: (r) => nav(`/org/sessions/${r.session_id}`) });
  const toggle = useMutation({ mutationFn: ({ s, ex }: any) => q(supabase.from('classroom_members').update({ excluded: ex }).eq('classroom_id', id!).eq('student_id', s)), onSuccess: () => qc.invalidateQueries({ queryKey: ['members', id] }) });
  const remove = useMutation({ mutationFn: (s: string) => q(supabase.from('classroom_members').delete().eq('classroom_id', id!).eq('student_id', s)), onSuccess: () => qc.invalidateQueries({ queryKey: ['members', id] }) });
  const announce = useMutation({ mutationFn: () => q(supabase.rpc('announce', { cid: id, ntitle: ann.t, nbody: ann.b })), onSuccess: (n) => { setInfo(`Sent to ${n} students.`); setAnn({ t: '', b: '' }); } });
  const setStatus = useMutation({ mutationFn: (s: string) => q(supabase.from('classrooms').update({ status: s }).eq('id', id!)), onSuccess: () => qc.invalidateQueries({ queryKey: ['class', id] }) });
  if (c.isLoading || mem.isLoading) return <Spinner />; if (!c.data) return <Empty title="Classroom not found" />;
  const rows = (mem.data || []).filter((m) => m.profiles.full_name.toLowerCase().includes(search.toLowerCase())); const ready = (mem.data || []).filter((m) => m.profiles.onboarded).length;
  const link = `${location.origin}/app/classrooms?code=${c.data.join_code}`;
  return <Page title={c.data.name} sub={`${c.data.college || ''} ${c.data.department || ''}`} actions={<Btn v="ghost" onClick={() => setStatus.mutate(c.data.status === 'active' ? 'closed' : 'active')}>{c.data.status === 'active' ? 'Close joining' : 'Reopen joining'}</Btn>}>
    <div className="grid md:grid-cols-3 gap-gutter-md"><Card className="!p-gutter-md"><p className="text-body-sm text-neutral-40">Join code</p><p className="font-mono text-headline-md tracking-widest">{c.data.join_code}</p><button className="text-primary-50 underline text-body-sm" onClick={() => navigator.clipboard.writeText(link)}>Copy invitation link</button></Card>
      <Card className="!p-gutter-md"><p className="text-body-sm text-neutral-40">Students joined</p><p className="font-display text-headline-md">{mem.data?.length}{c.data.expected_students ? ` / ${c.data.expected_students}` : ''}</p></Card>
      <Card className="!p-gutter-md"><p className="text-body-sm text-neutral-40">Profiles completed</p><p className="font-display text-headline-md">{ready} / {mem.data?.length}</p></Card></div>
    <Card className="flex flex-col gap-gutter-md"><h2 className="font-headline text-headline-sm">Generate teams</h2><div className="grid sm:grid-cols-4 gap-2 items-end">
      <Select label="Strategy" value={cfg.strategy} onChange={(v) => setCfg({ ...cfg, strategy: v })} options={[['balanced', 'Balanced skills'], ['interest', 'Interest-based'], ['hybrid', 'Hybrid']]} />
      <Input label="Team size" type="number" min={2} max={12} value={cfg.team_size || c.data.default_team_size} onChange={(e) => setCfg({ ...cfg, team_size: Number(e.target.value) })} />
      <Select label="If students don't divide evenly" value={cfg.remainder_policy} onChange={(v) => setCfg({ ...cfg, remainder_policy: v })} options={[['distribute', 'Spread extras across teams'], ['unassigned', 'List extras as unassigned']]} />
      <label className="flex items-center gap-2 pb-3"><input type="checkbox" checked={cfg.avoid_previous} onChange={(e) => setCfg({ ...cfg, avoid_previous: e.target.checked })} />Avoid previous teammates</label></div>
      <ErrorBox error={gen.error} /><Btn onClick={() => gen.mutate()} disabled={gen.isPending || !mem.data?.length}>{gen.isPending ? 'Optimising teams…' : `Generate teams for ${(mem.data || []).filter((m) => !m.excluded).length} students`}</Btn></Card>
    {!!ses.data?.length && <Card className="flex flex-col gap-2"><h2 className="font-headline text-headline-sm">History</h2>{ses.data.map((s) => <Link key={s.id} to={`/org/sessions/${s.id}`} className="flex justify-between p-2 rounded hover:bg-light-neutral"><span>{new Date(s.created_at).toLocaleString()} · {s.strategy} · size {s.team_size}</span><span className="flex gap-2"><Chip>{s.metrics?.avg_score ?? '–'}% avg</Chip><Chip tone={s.status === 'published' ? 'green' : 'neutral'}>{s.status}</Chip></span></Link>)}</Card>}
    <Card className="flex flex-col gap-2"><h2 className="font-headline text-headline-sm">Announcement</h2><Input label="Title" value={ann.t} onChange={(e) => setAnn({ ...ann, t: e.target.value })} /><Area label="Message" value={ann.b} onChange={(e) => setAnn({ ...ann, b: e.target.value })} /><ErrorBox error={announce.error} />{info && <p className="text-secondary-30">{info}</p>}<Btn className="self-start" disabled={!ann.t || announce.isPending} onClick={() => announce.mutate()}>Send to class</Btn></Card>
    <Card className="flex flex-col gap-2"><div className="flex justify-between items-center gap-2"><h2 className="font-headline text-headline-sm">Roster</h2><Input aria-label="Search roster" placeholder="Search students" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {!rows.length ? <Empty icon="group" title="No students yet" hint={`Share code ${c.data.join_code} with your class.`} /> : <div className="overflow-x-auto"><table className="w-full text-left text-body-md"><thead className="text-neutral-40 text-label-md"><tr><th className="py-2">Student</th><th>College</th><th>Profile</th><th>Include</th><th /></tr></thead><tbody>{rows.map((m) => <tr key={m.student_id} className="border-t border-warm-border"><td className="py-2">{m.profiles.full_name}</td><td>{m.profiles.college || '—'}</td><td><Chip tone={m.profiles.onboarded ? 'green' : 'yellow'}>{m.profiles.onboarded ? 'Complete' : 'Incomplete'}</Chip></td>
        <td><input type="checkbox" aria-label={`Include ${m.profiles.full_name}`} checked={!m.excluded} onChange={(e) => toggle.mutate({ s: m.student_id, ex: !e.target.checked })} /></td><td><button aria-label="Remove student" onClick={() => confirm('Remove this student?') && remove.mutate(m.student_id)}><Icon n="person_remove" c="text-error" /></button></td></tr>)}</tbody></table></div>}</Card></Page>;
}

export function SessionPage() {
  const { id } = useParams(); const qc = useQueryClient(); const [pick, setPick] = useState<string | null>(null); const { session } = useAuth();
  const d = useQuery({ queryKey: ['session', id], queryFn: () => api<any>(`/matching-sessions/${id}`) });
  const edit = useMutation({ mutationFn: (b: any) => api<any>(`/matching-sessions/${id}/edit`, { method: 'POST', body: JSON.stringify(b) }), onSuccess: (r) => { qc.setQueryData(['session', id], r); setPick(null); } });
  const publish = useMutation({ mutationFn: () => api(`/matching-sessions/${id}/publish`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['session', id] }) });
  const regen = useMutation({ mutationFn: async () => { const s = d.data.session; return api<any>(`/classrooms/${s.classroom_id}/generate-teams`, { method: 'POST', body: JSON.stringify({ strategy: s.strategy, team_size: s.team_size, avoid_previous: s.avoid_previous, remainder_policy: s.remainder_policy }) }); }, onSuccess: (r) => { location.href = `/org/sessions/${r.session_id}`; } });
  const csv = async () => { const { data } = await supabase.auth.getSession(); const r = await fetch(`${API}/api/matching-sessions/${id}/export.csv`, { headers: { Authorization: `Bearer ${data.session!.access_token}` } }); const u = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = u; a.download = 'teams.csv'; a.click(); };
  if (d.isLoading) return <Spinner />; if (d.error) return <ErrorBox error={d.error} />;
  const { session: s, teams, unassigned } = d.data, draft = s.status === 'draft', m = s.metrics;
  const click = (sid: string) => { if (!draft) return; if (!pick) return setPick(sid); if (pick === sid) return setPick(null); const inTeam = teams.some((t: any) => t.team_members.some((x: any) => x.student_id === pick)); const targetInTeam = teams.some((t: any) => t.team_members.some((x: any) => x.student_id === sid));
    if (inTeam && targetInTeam) edit.mutate({ student_id: pick, swap_with: sid }); else setPick(sid); };
  return <Page title="Team results" sub={`${m.teams} teams · ${s.strategy} · target size ${s.team_size}`} actions={<div className="flex gap-2 flex-wrap"><Btn v="ghost" onClick={csv}><Icon n="download" />Export CSV</Btn>{draft && <><Btn v="ghost" onClick={() => regen.mutate()} disabled={regen.isPending}>Regenerate</Btn><Btn v="green" onClick={() => publish.mutate()} disabled={publish.isPending}>Publish results</Btn></>}</div>}>
    <ErrorBox error={edit.error || publish.error || regen.error} />
    <div className="grid grid-cols-2 md:grid-cols-5 gap-gutter-md">{[['Avg score', m.avg_score + '%'], ['Lowest', m.min_score + '%'], ['Highest', m.max_score + '%'], ['Assigned', m.students_assigned], ['Unassigned', unassigned.length]].map(([l, v]) => <Card key={l as string} className="!p-gutter-md"><p className="font-display text-headline-sm tabular-nums">{v}</p><p className="text-body-sm text-neutral-40">{l}</p></Card>)}</div>
    {draft ? <p className="text-body-sm text-neutral-40">Draft: click a student, then another student to swap them (or choose a team for someone unassigned). Scores update from the real scoring model.</p> : <Chip tone="green">{s.status}</Chip>}
    <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-gutter-md">{teams.map((t: any) => <Card key={t.id} className="flex flex-col gap-2 !p-gutter-md">
      <div className="flex justify-between items-center"><p className="font-title text-title-md">{t.name}</p><Chip tone={t.score >= 70 ? 'green' : t.score >= 50 ? 'yellow' : 'orange'}>{t.score}%</Chip></div>
      {t.team_members.map((x: any) => <button key={x.student_id} onClick={() => click(x.student_id)} className={`flex justify-between items-center p-2 rounded text-left ${pick === x.student_id ? 'bg-primary-95 ring-2 ring-primary-orange' : 'bg-light-neutral'}`}><span>{x.profiles.full_name}</span><Chip>{x.role_label}</Chip></button>)}
      <details className="text-body-sm text-neutral-40"><summary className="cursor-pointer">Why this score?</summary>{Object.entries(t.breakdown?.metrics || {}).map(([k, v]: any) => <p key={k}>{k}: {Math.round(v * 100)}% (weight {t.breakdown.weights[k]})</p>)}<p>Duplication penalty: −{t.breakdown?.duplication_penalty}</p>{t.breakdown?.missing_categories?.length > 0 && <p>Missing: {t.breakdown.missing_categories.join(', ')}</p>}</details>
      {draft && pick && !t.team_members.some((x: any) => x.student_id === pick) && unassigned.some((u: any) => u.student_id === pick) && <Btn v="ghost" onClick={() => edit.mutate({ student_id: pick, to_team_id: t.id })}>Move selected here</Btn>}</Card>)}</div>
    {unassigned.length > 0 && <Card className="flex flex-col gap-2"><h2 className="font-headline text-headline-sm">Unassigned ({unassigned.length})</h2>{unassigned.map((u: any) => <button key={u.student_id} onClick={() => draft && setPick(u.student_id)} className={`flex justify-between p-2 rounded text-left ${pick === u.student_id ? 'bg-primary-95 ring-2 ring-primary-orange' : 'bg-light-neutral'}`}><span>{u.name || u.student_id}</span><span className="text-neutral-40 text-body-sm">{u.reason}</span></button>)}</Card>}</Page>;
}
