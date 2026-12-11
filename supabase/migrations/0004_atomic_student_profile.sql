-- Replace a student's profile and child records as one transaction.
-- SECURITY INVOKER keeps the caller's authenticated role and existing RLS policies.
create function public.save_student_profile(
  p_profile jsonb,
  p_skills jsonb,
  p_interest_ids uuid[],
  p_experience jsonb
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  updated_count int;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if jsonb_typeof(p_profile) is distinct from 'object'
     or jsonb_typeof(coalesce(p_skills, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_experience, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid profile data';
  end if;

  update public.profiles
  set full_name = coalesce(p_profile->>'full_name', full_name),
      avatar_url = case when p_profile ? 'avatar_url' then nullif(p_profile->>'avatar_url', '') else avatar_url end,
      college = case when p_profile ? 'college' then nullif(p_profile->>'college', '') else college end,
      department = case when p_profile ? 'department' then nullif(p_profile->>'department', '') else department end,
      academic_year = case when p_profile ? 'academic_year' then nullif(p_profile->>'academic_year', '')::int else academic_year end,
      section = case when p_profile ? 'section' then nullif(p_profile->>'section', '') else section end,
      location = case when p_profile ? 'location' then nullif(p_profile->>'location', '') else location end,
      bio = case when p_profile ? 'bio' then nullif(p_profile->>'bio', '') else bio end,
      github_url = case when p_profile ? 'github_url' then nullif(p_profile->>'github_url', '') else github_url end,
      portfolio_url = case when p_profile ? 'portfolio_url' then nullif(p_profile->>'portfolio_url', '') else portfolio_url end,
      availability_hours = case when p_profile ? 'availability_hours' then nullif(p_profile->>'availability_hours', '')::int else availability_hours end,
      collaboration_pref = case when p_profile ? 'collaboration_pref' then nullif(p_profile->>'collaboration_pref', '') else collaboration_pref end,
      preferred_roles = case
        when p_profile ? 'preferred_roles' then array(select jsonb_array_elements_text(coalesce(p_profile->'preferred_roles', '[]'::jsonb)))
        else preferred_roles
      end,
      onboarded = true,
      updated_at = now()
  where id = auth.uid();
  get diagnostics updated_count = row_count;
  if updated_count = 0 then
    raise exception 'profile not found';
  end if;

  delete from public.student_skills where student_id = auth.uid();
  insert into public.student_skills (student_id, skill_id, proficiency)
  select auth.uid(), item.skill_id, item.proficiency
  from jsonb_to_recordset(coalesce(p_skills, '[]'::jsonb)) as item(skill_id uuid, proficiency text);

  delete from public.student_interests where student_id = auth.uid();
  insert into public.student_interests (student_id, interest_id)
  select distinct auth.uid(), interest_id
  from unnest(coalesce(p_interest_ids, '{}'::uuid[])) as ids(interest_id);

  delete from public.student_experience where student_id = auth.uid();
  insert into public.student_experience (student_id, title, description, tech, url, year)
  select auth.uid(), item.title, item.description, coalesce(item.tech, '{}'::text[]), item.url, item.year
  from jsonb_to_recordset(coalesce(p_experience, '[]'::jsonb))
    as item(title text, description text, tech text[], url text, year int);
end;
$$;

revoke all on function public.save_student_profile(jsonb, jsonb, uuid[], jsonb) from public, anon;
grant execute on function public.save_student_profile(jsonb, jsonb, uuid[], jsonb) to authenticated;
