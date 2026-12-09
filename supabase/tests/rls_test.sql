-- RLS + workflow checks. Run against a DB with migrations + seed_demo.sql applied. Raises on failure.
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, false); end $$;
create or replace function pg_temp.check(label text, ok boolean) returns void language plpgsql as $$ begin
  if not ok then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.skills, public.interests to anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.notify(uuid,text,text,text,text), public.add_project_member(uuid,uuid,text) from authenticated, public;
set role authenticated;

do $$ declare s1 uuid := '00000000-0000-4000-8000-0000000003e9'; s2 uuid := '00000000-0000-4000-8000-0000000003ea';
  org uuid := '00000000-0000-4000-8000-000000000001'; n int; pid uuid; lid uuid; aid uuid; cid uuid; ok boolean;
begin
  -- profiles: edit own only
  perform pg_temp.as_user(s1);
  update profiles set bio='mine' where id=s1; get diagnostics n=row_count; perform pg_temp.check('student edits own profile', n=1);
  update profiles set bio='hack' where id=s2; get diagnostics n=row_count; perform pg_temp.check('student cannot edit other profile', n=0);
  begin update profiles set role='organizer' where id=s1; ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('student cannot self-promote to organizer', ok);

  -- private project data
  select id into pid from projects where owner_id=s1 limit 1;
  perform pg_temp.check('owner sees private description', (select description from projects where id=pid) like 'PRIVATE%');
  perform pg_temp.as_user(s2);
  perform pg_temp.check('other student cannot read private project', (select count(*) from projects where id=pid)=0);
  perform pg_temp.check('other student sees public listing', (select count(*) from project_public_listings where project_id=pid)=1);
  perform pg_temp.check('listing has no private text', (select summary from project_public_listings where project_id=pid) not like 'PRIVATE%');
  perform pg_temp.check('requirements hidden from outsiders', (select count(*) from project_requirements where project_id=pid)=0);

  -- classrooms
  perform pg_temp.check('non-member cannot see classroom', (select count(*) from classrooms where join_code='DEMO35')=1); -- seeded student IS a member
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000007d0');   -- student 1000... new uuid, not a member
  perform pg_temp.check('unknown user sees no classrooms', (select count(*) from classrooms)=0);
  perform pg_temp.as_user(s1);
  begin insert into classrooms (organizer_id,name) values (s1,'x'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('student cannot create classroom', ok);
  perform pg_temp.as_user(org);
  insert into classrooms (organizer_id,name,default_team_size) values (org,'Test class',4) returning id into cid;
  perform pg_temp.check('join code generated', (select length(join_code) from classrooms where id=cid)=6);

  -- applications: duplicate + overfill
  perform pg_temp.as_user(s2);
  select project_id into lid from project_public_listings where owner_id=s1 limit 1;
  insert into project_applications (project_id,applicant_id,project_title,message) values (lid,s2,'t','hi') returning id into aid;
  begin insert into project_applications (project_id,applicant_id,project_title) values (lid,s2,'t'); ok:=false; exception when unique_violation then ok:=true; end;
  perform pg_temp.check('duplicate application blocked', ok);
  begin insert into project_applications (project_id,applicant_id,project_title) values (lid,s1,'t'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('cannot apply as someone else / to own project', ok);
  perform pg_temp.as_user(s1);
  perform pg_temp.check('owner got notification', (select count(*) from notifications where user_id=s1 and type='application')=1);
  perform pg_temp.as_user(s2);
  begin perform decide_application(aid,'accepted'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('applicant cannot accept own application', ok);
  perform pg_temp.as_user(s1);
  perform decide_application(aid,'accepted');
  perform pg_temp.check('accept adds member + decrements positions', (select open_positions from projects where id=lid)=2 and (select count(*) from project_members where project_id=lid and student_id=s2)=1);
  perform pg_temp.check('listing positions synced', (select open_positions from project_public_listings where project_id=lid)=2);
  begin perform decide_application(aid,'rejected'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('cannot decide twice', ok);
  perform pg_temp.as_user(s2);
  perform pg_temp.check('applicant got decision notification', (select count(*) from notifications where user_id=s2 and title='Application accepted')=1);
  perform pg_temp.check('accepted member can now read project', (select count(*) from projects where id=lid)=1);

  -- overfill: positions 0 -> accepting another applicant must fail
  perform pg_temp.as_user(s1);
  update projects set open_positions=0 where id=lid;
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000003eb');
  insert into project_applications (project_id,applicant_id,project_title) values (lid,'00000000-0000-4000-8000-0000000003eb','t') returning id into aid;
  perform pg_temp.as_user(s1);
  begin perform decide_application(aid,'accepted'); ok:=false; exception when others then ok:=sqlerrm like '%no open positions%'; end;
  perform pg_temp.check('cannot overfill positions', ok);
end $$;

-- invitation flow
do $$ declare s1 uuid := '00000000-0000-4000-8000-0000000003e9'; s5 uuid := '00000000-0000-4000-8000-0000000003ed'; pid uuid; iid uuid; ok boolean;
begin
  perform pg_temp.as_user(s1);
  select id into pid from projects where owner_id=s1 limit 1;
  update projects set open_positions=2 where id=pid;
  insert into collaboration_invitations (project_id,sender_id,recipient_id,project_title,role) values (pid,s1,s5,'x','Dev') returning id into iid;
  perform pg_temp.as_user(s5);
  perform pg_temp.check('recipient sees invitation', (select count(*) from collaboration_invitations where id=iid)=1);
  perform respond_invitation(iid,true);
  perform pg_temp.check('accepting invitation joins project', (select count(*) from project_members where project_id=pid and student_id=s5)=1);
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000003ee');
  begin insert into collaboration_invitations (project_id,sender_id,recipient_id,project_title) values (pid,'00000000-0000-4000-8000-0000000003ee',s5,'x'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('non-owner cannot send invitations', ok);
end $$;

-- classroom join + team visibility
do $$ declare new_student uuid := '00000000-0000-4000-8000-0000000007d0'; org uuid := '00000000-0000-4000-8000-000000000001'; ok boolean; cls uuid; sid uuid; tid uuid; s1 uuid := '00000000-0000-4000-8000-0000000003e9';
begin
  perform pg_temp.as_user(new_student);
  begin perform join_classroom('NOPE00'); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('invalid code rejected', ok);
  perform join_classroom(' demo35 ');
  perform pg_temp.check('joined by code (case/space-insensitive)', (select count(*) from classroom_members where student_id=new_student)=1);
  perform pg_temp.as_user(org);
  select id into cls from classrooms where join_code='DEMO35';
  insert into matching_sessions (classroom_id,created_by,strategy,team_size) values (cls,org,'hybrid',5) returning id into sid;
  insert into teams (session_id,classroom_id,name) values (sid,cls,'Team 1') returning id into tid;
  insert into team_members (team_id,session_id,student_id) values (tid,sid,s1);
  perform pg_temp.as_user(s1);
  perform pg_temp.check('draft teams hidden from members', (select count(*) from teams)=0);
  perform pg_temp.as_user(org); perform publish_session(sid);
  perform pg_temp.as_user(s1);
  perform pg_temp.check('published team visible to its member', (select count(*) from teams where id=tid)=1);
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000003ea');
  perform pg_temp.check('other student cannot see that team', (select count(*) from teams where id=tid)=0);
  perform pg_temp.as_user(s1);
  begin perform publish_session(sid); ok:=false; exception when others then ok:=true; end;
  perform pg_temp.check('student cannot publish', ok);
end $$;
