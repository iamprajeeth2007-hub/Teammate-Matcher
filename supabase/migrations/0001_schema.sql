-- TEAM 35 core schema, RLS, and workflow functions
create extension if not exists pgcrypto;

-- ───────── Tables ─────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  avatar_url text,
  role text not null default 'student' check (role in ('student','organizer')),
  college text, department text, academic_year int check (academic_year between 1 and 8), section text,
  location text, bio text,
  github_url text, portfolio_url text,
  availability_hours int check (availability_hours between 0 and 80),
  collaboration_pref text,
  preferred_roles text[] not null default '{}',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.skills (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, slug text not null unique,
  category text not null, aliases text[] not null default '{}'
);
create table public.interests (id uuid primary key default gen_random_uuid(), name text not null unique);
create table public.student_skills (
  student_id uuid not null references public.profiles(id) on delete cascade,
  skill_id uuid not null references public.skills(id) on delete cascade,
  proficiency text not null check (proficiency in ('beginner','intermediate','advanced')),
  primary key (student_id, skill_id)
);
create table public.student_interests (
  student_id uuid not null references public.profiles(id) on delete cascade,
  interest_id uuid not null references public.interests(id) on delete cascade,
  primary key (student_id, interest_id)
);
create table public.student_experience (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, description text, tech text[] not null default '{}', url text, year int,
  created_at timestamptz not null default now()
);

create table public.classrooms (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  name text not null, college text, department text, academic_year int, section text,
  expected_students int check (expected_students > 0),
  default_team_size int not null default 5 check (default_team_size between 2 and 12),
  description text,
  join_code text not null unique default '',
  status text not null default 'active' check (status in ('active','closed')),
  created_at timestamptz not null default now()
);
create function public.gen_join_code() returns text language plpgsql as $$
declare c text; a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin loop c := ''; for i in 1..6 loop c := c || substr(a, 1 + floor(random()*32)::int, 1); end loop;
  exit when not exists (select 1 from public.classrooms where join_code = c); end loop; return c; end $$;
alter table public.classrooms alter column join_code set default public.gen_join_code();

create table public.classroom_members (
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  excluded boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (classroom_id, student_id)
);
create table public.matching_sessions (
  id uuid primary key default gen_random_uuid(),
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  strategy text not null check (strategy in ('balanced','interest','hybrid')),
  team_size int not null, avoid_previous boolean not null default false,
  remainder_policy text not null default 'distribute' check (remainder_policy in ('distribute','unassigned')),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  metrics jsonb not null default '{}', unassigned jsonb not null default '[]',
  created_at timestamptz not null default now(), published_at timestamptz
);
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.matching_sessions(id) on delete cascade,
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  name text not null, position int not null default 0,
  score numeric(5,1), breakdown jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  session_id uuid not null references public.matching_sessions(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  role_label text,
  primary key (team_id, student_id),
  unique (session_id, student_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, short_description text,
  description text, problem_statement text,            -- PRIVATE
  category text, team_size int not null default 4 check (team_size between 1 and 30),
  open_positions int not null default 1 check (open_positions >= 0),
  collaboration_mode text not null default 'remote' check (collaboration_mode in ('remote','in-person','hybrid')),
  weekly_commitment int, duration text, location text,
  required_roles text[] not null default '{}', keywords text[] not null default '{}',
  ai_analysis jsonb,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.project_requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  skill_id uuid not null references public.skills(id),
  importance numeric(3,2) not null default 0.5 check (importance between 0 and 1),
  is_technology boolean not null default false,
  unique (project_id, skill_id)
);
create table public.project_public_listings (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, summary text not null,            -- only what the owner approved
  category text, public_skills text[] not null default '{}', public_roles text[] not null default '{}',
  college text, location text, collaboration_mode text, weekly_commitment int, duration text,
  open_positions int not null default 1,
  visibility text not null default 'public' check (visibility in ('public','college')),
  is_active boolean not null default true,
  published_at timestamptz not null default now()
);
create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  role text, joined_at timestamptz not null default now(),
  primary key (project_id, student_id)
);
create table public.project_applications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  applicant_id uuid not null references public.profiles(id) on delete cascade,
  project_title text not null,
  message text, skills_shared text[] not null default '{}', portfolio_url text,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','withdrawn')),
  created_at timestamptz not null default now(), decided_at timestamptz,
  unique (project_id, applicant_id)
);
create table public.collaboration_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  project_title text not null, role text, message text,
  status text not null default 'pending' check (status in ('pending','accepted','declined','withdrawn')),
  created_at timestamptz not null default now(), responded_at timestamptz,
  unique (project_id, recipient_id)
);
create table public.saved_projects (
  student_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.project_public_listings(project_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, project_id)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null, title text not null, body text, link text,
  read_at timestamptz, created_at timestamptz not null default now()
);

-- ───────── Indexes ─────────
create index on public.student_skills (skill_id);
create index on public.student_interests (interest_id);
create index on public.student_experience (student_id);
create index on public.classrooms (organizer_id);
create index on public.classroom_members (student_id);
create index on public.matching_sessions (classroom_id, created_at desc);
create index on public.teams (session_id);
create index on public.team_members (student_id);
create index on public.projects (owner_id);
create index on public.project_requirements (project_id);
create index listings_skills_gin on public.project_public_listings using gin (public_skills);
create index on public.project_public_listings (is_active, published_at desc);
create index on public.project_applications (applicant_id);
create index on public.collaboration_invitations (recipient_id);
create index on public.notifications (user_id, created_at desc);
create index on public.profiles (college);

-- ───────── Generic triggers ─────────
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger t_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger t_projects_touch before update on public.projects for each row execute function public.touch_updated_at();

create function public.lock_profile_role() returns trigger language plpgsql as $$
begin if new.role <> old.role and auth.uid() is not null then raise exception 'role cannot be changed'; end if; return new; end $$;
create trigger t_profiles_role before update on public.profiles for each row execute function public.lock_profile_role();

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, avatar_url, role)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(new.email,'@',1)),
          new.raw_user_meta_data->>'avatar_url',
          case when new.raw_user_meta_data->>'role' = 'organizer' then 'organizer' else 'student' end)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create function public.trg_owner_member() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into project_members (project_id, student_id, role) values (new.id, new.owner_id, 'Owner') on conflict do nothing; return new; end $$;
create trigger t_project_owner after insert on public.projects for each row execute function public.trg_owner_member();

-- ───────── Security-definer helpers (avoid RLS recursion) ─────────
create function public.is_org_of(cid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from classrooms where id = cid and organizer_id = auth.uid()) $$;
create function public.is_member_of(cid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from classroom_members where classroom_id = cid and student_id = auth.uid()) $$;
create function public.is_proj_owner(pid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from projects where id = pid and owner_id = auth.uid()) $$;
create function public.is_proj_member(pid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from project_members where project_id = pid and student_id = auth.uid()) $$;
create function public.my_college() returns text language sql stable security definer set search_path = public as
$$ select college from profiles where id = auth.uid() $$;
create function public.is_organizer() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'organizer') $$;
-- 'org' for the classroom organizer, 'member' for a member of a PUBLISHED team, else null
create function public.team_access(tid uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when c.organizer_id = auth.uid() then 'org'
    when s.status = 'published' and exists (select 1 from team_members tm where tm.team_id = t.id and tm.student_id = auth.uid()) then 'member'
  end
  from teams t join matching_sessions s on s.id = t.session_id join classrooms c on c.id = t.classroom_id where t.id = tid $$;

-- ───────── RLS ─────────
do $$ declare t text; begin
  foreach t in array array['profiles','skills','interests','student_skills','student_interests','student_experience','classrooms',
   'classroom_members','matching_sessions','teams','team_members','projects','project_requirements','project_public_listings',
   'project_members','project_applications','collaboration_invitations','saved_projects','notifications']
  loop execute format('alter table public.%I enable row level security', t); end loop; end $$;

create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_ins on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_upd on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy skills_read on public.skills for select to anon, authenticated using (true);
create policy interests_read on public.interests for select to anon, authenticated using (true);

create policy ss_read on public.student_skills for select to authenticated using (true);
create policy ss_write on public.student_skills for all to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
create policy si_read on public.student_interests for select to authenticated using (true);
create policy si_write on public.student_interests for all to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
create policy se_read on public.student_experience for select to authenticated using (true);
create policy se_write on public.student_experience for all to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());

create policy cls_read on public.classrooms for select to authenticated using (organizer_id = auth.uid() or public.is_member_of(id));
create policy cls_ins on public.classrooms for insert to authenticated with check (organizer_id = auth.uid() and public.is_organizer());
create policy cls_upd on public.classrooms for update to authenticated using (organizer_id = auth.uid()) with check (organizer_id = auth.uid());
create policy cls_del on public.classrooms for delete to authenticated using (organizer_id = auth.uid());

create policy cm_read on public.classroom_members for select to authenticated using (public.is_org_of(classroom_id) or public.is_member_of(classroom_id));
create policy cm_add on public.classroom_members for insert to authenticated with check (public.is_org_of(classroom_id));
create policy cm_upd on public.classroom_members for update to authenticated using (public.is_org_of(classroom_id)) with check (public.is_org_of(classroom_id));
create policy cm_del on public.classroom_members for delete to authenticated using (public.is_org_of(classroom_id) or student_id = auth.uid());

create policy ms_read on public.matching_sessions for select to authenticated
  using (public.is_org_of(classroom_id) or (status = 'published' and public.is_member_of(classroom_id)));
create policy ms_write on public.matching_sessions for all to authenticated
  using (public.is_org_of(classroom_id)) with check (public.is_org_of(classroom_id) and created_by = auth.uid());

create policy teams_read on public.teams for select to authenticated using (public.team_access(id) is not null);
create policy teams_write on public.teams for all to authenticated using (public.is_org_of(classroom_id)) with check (public.is_org_of(classroom_id));
create policy tm_read on public.team_members for select to authenticated using (public.team_access(team_id) = 'org' or public.team_access(team_id) = 'member');
create policy tm_write on public.team_members for all to authenticated using (public.team_access(team_id) = 'org') with check (public.team_access(team_id) = 'org');

-- Private project data: owner and accepted members only
create policy proj_read on public.projects for select to authenticated using (owner_id = auth.uid() or public.is_proj_member(id));
create policy proj_ins on public.projects for insert to authenticated with check (owner_id = auth.uid());
create policy proj_upd on public.projects for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy proj_del on public.projects for delete to authenticated using (owner_id = auth.uid());
create policy req_read on public.project_requirements for select to authenticated using (public.is_proj_owner(project_id) or public.is_proj_member(project_id));
create policy req_write on public.project_requirements for all to authenticated using (public.is_proj_owner(project_id)) with check (public.is_proj_owner(project_id));

create policy lst_read on public.project_public_listings for select to authenticated using (
  owner_id = auth.uid() or (is_active and (visibility = 'public' or (visibility = 'college' and college is not null and college = public.my_college()))));
create policy lst_write on public.project_public_listings for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_proj_owner(project_id));

create policy pm_read on public.project_members for select to authenticated using (student_id = auth.uid() or public.is_proj_owner(project_id) or public.is_proj_member(project_id));

create policy app_read on public.project_applications for select to authenticated using (applicant_id = auth.uid() or public.is_proj_owner(project_id));
create policy app_ins on public.project_applications for insert to authenticated with check (
  applicant_id = auth.uid() and status = 'pending' and not public.is_proj_owner(project_id)
  and exists (select 1 from project_public_listings l where l.project_id = project_applications.project_id and l.is_active and l.open_positions > 0));
create policy app_withdraw on public.project_applications for update to authenticated
  using (applicant_id = auth.uid() and status = 'pending') with check (applicant_id = auth.uid() and status = 'withdrawn');

create policy inv_read on public.collaboration_invitations for select to authenticated using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy inv_ins on public.collaboration_invitations for insert to authenticated with check (
  sender_id = auth.uid() and status = 'pending' and recipient_id <> auth.uid() and public.is_proj_owner(project_id));
create policy inv_withdraw on public.collaboration_invitations for update to authenticated
  using (sender_id = auth.uid() and status = 'pending') with check (sender_id = auth.uid() and status = 'withdrawn');

create policy sp_all on public.saved_projects for all to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
create policy nt_read on public.notifications for select to authenticated using (user_id = auth.uid());
create policy nt_upd on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy nt_del on public.notifications for delete to authenticated using (user_id = auth.uid());

-- ───────── Workflow functions (atomic, authorised) ─────────
create function public.notify(uid uuid, ntype text, ntitle text, nbody text, nlink text) returns void
language sql security definer set search_path = public as
$$ insert into notifications (user_id, type, title, body, link) values (uid, ntype, ntitle, nbody, nlink) $$;
revoke execute on function public.notify(uuid, text, text, text, text) from public, anon, authenticated;

create function public.add_project_member(pid uuid, uid uuid, prole text) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into project_members (project_id, student_id, role) values (pid, uid, prole) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    update projects set open_positions = open_positions - 1 where id = pid;   -- CHECK (>= 0) blocks overfilling
    update project_public_listings set open_positions = (select open_positions from projects where id = pid) where project_id = pid;
  end if;
end $$;
revoke execute on function public.add_project_member(uuid, uuid, text) from public, anon, authenticated;

create function public.join_classroom(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c classrooms;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into c from classrooms where join_code = upper(trim(code));
  if not found then raise exception 'Invalid classroom code'; end if;
  if c.status <> 'active' then raise exception 'This classroom is closed'; end if;
  insert into classroom_members (classroom_id, student_id) values (c.id, auth.uid()) on conflict do nothing;
  perform notify(c.organizer_id, 'classroom', 'New student joined', (select full_name from profiles where id = auth.uid()) || ' joined ' || c.name, '/org/classrooms/' || c.id);
  return c.id;
end $$;

create function public.decide_application(app_id uuid, decision text) returns void
language plpgsql security definer set search_path = public as $$
declare a project_applications; p projects;
begin
  if decision not in ('accepted','rejected') then raise exception 'invalid decision'; end if;
  select * into a from project_applications where id = app_id for update;
  if not found then raise exception 'application not found'; end if;
  select * into p from projects where id = a.project_id for update;
  if p.owner_id <> auth.uid() then raise exception 'forbidden'; end if;
  if a.status <> 'pending' then raise exception 'application already %', a.status; end if;
  if decision = 'accepted' then
    if p.open_positions <= 0 then raise exception 'no open positions left'; end if;
    perform add_project_member(p.id, a.applicant_id, null);
  end if;
  update project_applications set status = decision, decided_at = now() where id = app_id;
end $$;

create function public.respond_invitation(inv_id uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i collaboration_invitations; p projects;
begin
  select * into i from collaboration_invitations where id = inv_id for update;
  if not found or i.recipient_id <> auth.uid() then raise exception 'invitation not found'; end if;
  if i.status <> 'pending' then raise exception 'invitation already %', i.status; end if;
  select * into p from projects where id = i.project_id for update;
  if accept then
    if p.open_positions <= 0 then raise exception 'no open positions left'; end if;
    perform add_project_member(p.id, auth.uid(), i.role);
  end if;
  update collaboration_invitations set status = case when accept then 'accepted' else 'declined' end, responded_at = now() where id = inv_id;
end $$;

create function public.publish_session(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s matching_sessions; cname text;
begin
  select * into s from matching_sessions where id = sid for update;
  if not found or not is_org_of(s.classroom_id) then raise exception 'forbidden'; end if;
  update matching_sessions set status = 'archived' where classroom_id = s.classroom_id and status = 'published' and id <> sid;
  update matching_sessions set status = 'published', published_at = now() where id = sid;
  select name into cname from classrooms where id = s.classroom_id;
  insert into notifications (user_id, type, title, body, link)
  select tm.student_id, 'team', 'Your team is ready', 'You were placed in ' || t.name || ' for ' || cname, '/app/teams'
  from team_members tm join teams t on t.id = tm.team_id where tm.session_id = sid;
end $$;

create function public.announce(cid uuid, ntitle text, nbody text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_org_of(cid) then raise exception 'forbidden'; end if;
  insert into notifications (user_id, type, title, body, link)
  select student_id, 'announcement', ntitle, nbody, '/app/classrooms' from classroom_members where classroom_id = cid;
  get diagnostics n = row_count; return n;
end $$;

-- ───────── Notification triggers (real DB-backed records) ─────────
create function public.trg_application_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify((select owner_id from projects where id = new.project_id), 'application', 'New application',
      (select full_name from profiles where id = new.applicant_id) || ' applied to ' || new.project_title, '/app/projects/' || new.project_id);
  elsif new.status <> old.status and new.status in ('accepted','rejected') then
    perform notify(new.applicant_id, 'application', 'Application ' || new.status, 'Your application to ' || new.project_title || ' was ' || new.status, '/app/applications');
  end if;
  return new;
end $$;
create trigger t_app_notify after insert or update on public.project_applications for each row execute function public.trg_application_notify();

create function public.trg_invitation_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(new.recipient_id, 'invitation', 'Collaboration invitation',
      (select full_name from profiles where id = new.sender_id) || ' invited you to ' || new.project_title, '/app/applications');
  elsif new.status <> old.status and new.status in ('accepted','declined') then
    perform notify(new.sender_id, 'invitation', 'Invitation ' || new.status,
      (select full_name from profiles where id = new.recipient_id) || ' ' || new.status || ' your invitation to ' || new.project_title, '/app/projects/' || new.project_id);
  end if;
  return new;
end $$;
create trigger t_inv_notify after insert or update on public.collaboration_invitations for each row execute function public.trg_invitation_notify();

grant execute on function public.join_classroom(text), public.decide_application(uuid, text), public.respond_invitation(uuid, boolean),
  public.publish_session(uuid), public.announce(uuid, text, text) to authenticated;
