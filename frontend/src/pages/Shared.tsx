import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase, q } from '../lib/supabase';
import { Btn, Card, Empty, Icon, Page, Spinner } from '../components/ui';
export function Notifications() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['notifications'], queryFn: () => q<any[]>(supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)) });
  const read = useMutation({ mutationFn: async (id?: string) => { let r = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); if (id) r = r.eq('id', id); await q(r); }, onSuccess: () => { qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['unread'] }); } });
  const icon: Record<string, string> = { application: 'mail', invitation: 'group_add', team: 'diversity_3', classroom: 'school', announcement: 'campaign' };
  return <Page title="Notifications" actions={<Btn v="ghost" onClick={() => read.mutate(undefined)}>Mark all read</Btn>}>
    {list.isLoading ? <Spinner /> : !list.data?.length ? <Empty icon="notifications" title="You're all caught up" hint="Application updates, invitations and team assignments appear here." /> :
      <div className="flex flex-col gap-2">{list.data.map((n) => <Card key={n.id} className={`!p-gutter-md flex gap-3 items-start ${n.read_at ? '' : 'border-primary-orange'}`}>
        <Icon n={icon[n.type] || 'notifications'} c="text-primary-50" /><div className="flex-1"><p className="font-title text-title-md">{n.title}</p><p className="text-neutral-40">{n.body}</p>
          <p className="text-label-sm text-secondary-text">{new Date(n.created_at).toLocaleString()}</p></div>
        {n.link && <Link to={n.link} onClick={() => read.mutate(n.id)} className="text-primary-50 underline text-label-lg">Open</Link>}</Card>)}</div>}</Page>;
}
