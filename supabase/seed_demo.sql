-- DEMO DATA ONLY (not part of migrations). Run once in the Supabase SQL editor after migrations 0001-0003.
-- Creates 1 organizer + 60 students (all @demo.team35.app, password: Team35Demo!), classroom code DEMO35, and 6 open projects.
-- Remove later with:  delete from auth.users where email like '%@demo.team35.app';
do $$
declare
  cats text[] := array['Frontend','Backend','AI/ML','Data','Mobile','Design','DevOps','Embedded','Product'];
  fn text[] := array['Aarav','Diya','Rohan','Ananya','Vihaan','Isha','Kabir','Meera','Arjun','Saanvi','Reyansh','Kavya','Aditya','Nisha','Karthik','Priya','Siddharth','Tanvi','Rahul','Sneha'];
  ln text[] := array['Sharma','Reddy','Nair','Iyer','Patel','Gowda','Menon','Rao','Kulkarni','Das'];
  colleges text[] := array['Reva University','PES University','BMS College of Engineering','RV College of Engineering'];
  cities text[] := array['Bengaluru','Bengaluru','Bengaluru','Bengaluru'];
  org uuid := '00000000-0000-4000-8000-000000000001'; uid uuid; cls uuid; pid uuid;
  i int; pc text; sc text; sk_id uuid; n int; ints uuid[];
  pw text := crypt('Team35Demo!', gen_salt('bf'));
begin
  -- organizer
  insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
  values ('00000000-0000-0000-0000-000000000000',org,'authenticated','authenticated','organizer@demo.team35.app',pw,now(),'{"provider":"email","providers":["email"]}','{"full_name":"Dr. Meenakshi Rao","role":"organizer"}',now(),now(),'','','','')
  on conflict do nothing;
  insert into auth.identities (id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at)
  values (gen_random_uuid(),org,jsonb_build_object('sub',org::text,'email','organizer@demo.team35.app'),'email',org::text,now(),now(),now()) on conflict do nothing;
  update public.profiles set college='Reva University', department='Computer Science', onboarded=true where id=org;

  insert into public.classrooms (organizer_id,name,college,department,academic_year,section,expected_students,default_team_size,description,join_code)
  values (org,'CS301 Software Engineering — Section A','Reva University','Computer Science',3,'A',60,5,'Semester project teams for the SE lab.','DEMO35')
  on conflict (join_code) do nothing;
  select id into cls from public.classrooms where join_code='DEMO35';

  select array_agg(id order by name) into ints from public.interests;

  for i in 1..60 loop
    uid := ('00000000-0000-4000-8000-' || lpad(to_hex(1000+i),12,'0'))::uuid;
    insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
    values ('00000000-0000-0000-0000-000000000000',uid,'authenticated','authenticated','student'||i||'@demo.team35.app',pw,now(),'{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name',fn[1+(i%20)]||' '||ln[1+((i*3)%10)],'role','student'),now(),now(),'','','','')
    on conflict do nothing;
    insert into auth.identities (id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at)
    values (gen_random_uuid(),uid,jsonb_build_object('sub',uid::text,'email','student'||i||'@demo.team35.app'),'email',uid::text,now(),now(),now()) on conflict do nothing;

    pc := cats[1+(i%9)]; sc := cats[1+((i*5+3)%9)];
    update public.profiles set college=colleges[1+(i%4)], department='Computer Science', academic_year=2+(i%3), section='A',
      location=cities[1+(i%4)], bio='Demo student interested in '||lower(pc)||' and '||lower(sc)||'.',
      availability_hours=4+((i*7)%12), preferred_roles=case when i%4=0 then array[pc,sc] else array[pc] end,
      github_url='https://github.com/demo-student-'||i, onboarded=true where id=uid;

    select s.id into sk_id from (select id, row_number() over (order by name) rn, count(*) over () c from public.skills where category=pc) s where rn = 1+((i/9) % c);
    insert into public.student_skills values (uid,sk_id,'advanced') on conflict do nothing;
    select s.id into sk_id from (select id, row_number() over (order by name) rn, count(*) over () c from public.skills where category=sc) s where rn = 1+((i*2) % c);
    insert into public.student_skills values (uid,sk_id,'intermediate') on conflict do nothing;
    if i%3=0 then insert into public.student_skills select uid,id,'beginner' from public.skills where name='Git' on conflict do nothing; end if;
    if i%4=0 then insert into public.student_skills select uid,id,'beginner' from public.skills where name='Python' on conflict do nothing; end if;

    insert into public.student_interests values (uid, ints[1+(i%18)]),(uid, ints[1+((i*7)%18)]),(uid, ints[1+((i*5+2)%18)]) on conflict do nothing;
    if i%3<2 then insert into public.student_experience (student_id,title,description,tech,year)
      values (uid,'Mini project: '||lower(pc)||' app','Built as part of a course project.',array[pc],2025); end if;
    insert into public.classroom_members (classroom_id,student_id) values (cls,uid) on conflict do nothing;
  end loop;

  -- Open projects owned by students 1..6, each with a separate approved public listing
  declare
    t text[] := array['Campus Eats Pre-order App','Smart Irrigation Monitor','AI Study Planner','Disaster Alert Network','Portfolio Analytics Dashboard','Accessible Transit Guide'];
    d text[] := array['Skip the canteen queue with pre-orders and pickup slots.','ESP32 sensors plus a dashboard to cut water use on small farms.','An LLM-assisted planner that adapts to exam schedules.','Real-time hyperlocal alerts for floods and power cuts.','Track and visualise student investment club portfolios.','Crowd-sourced accessibility info for bus stops and metro stations.'];
    c text[] := array['Mobile App','IoT','AI Application','Social Impact','Web App','Social Impact'];
    reqs text[][] := array[array['Flutter','Firebase','UI/UX'],array['ESP32','IoT','Data Visualization'],array['LLMs','Python','React'],array['Flutter','FastAPI','PostgreSQL'],array['React','Data Visualization','TypeScript'],array['React Native','UI/UX','Node.js']];
    roles text[][] := array[array['Mobile','Design'],array['Embedded','Data'],array['AI/ML','Frontend'],array['Mobile','Backend'],array['Frontend','Data'],array['Mobile','Design']];
    j int; k int; rid uuid;
  begin
    for j in 1..6 loop
      uid := ('00000000-0000-4000-8000-' || lpad(to_hex(1000+j),12,'0'))::uuid;
      insert into public.projects (owner_id,title,short_description,description,problem_statement,category,team_size,open_positions,collaboration_mode,weekly_commitment,duration,location,required_roles,keywords)
      values (uid,t[j],d[j],'PRIVATE: detailed plan for '||t[j],'PRIVATE: problem statement for '||t[j],c[j],5,3,case when j%2=0 then 'hybrid' else 'remote' end,8,'3 months','Bengaluru',array(select unnest(roles[j:j][1:2])),string_to_array(lower(t[j]),' '))
      returning id into pid;
      for k in 1..3 loop
        insert into public.project_requirements (project_id,skill_id,importance,is_technology)
        select pid,id,(array[0.9,0.7,0.5])[k],false from public.skills where name=reqs[j][k] on conflict do nothing;
      end loop;
      insert into public.project_public_listings (project_id,owner_id,title,summary,category,public_skills,public_roles,college,location,collaboration_mode,weekly_commitment,duration,open_positions,visibility)
      select pid,uid,t[j],d[j],c[j],array(select unnest(reqs[j:j][1:3])),array(select unnest(roles[j:j][1:2])),(select college from public.profiles where id=uid),'Bengaluru',p.collaboration_mode,8,'3 months',3,'public' from public.projects p where p.id=pid;
      insert into public.project_members (project_id,student_id,role) values (pid,uid,'Owner') on conflict do nothing;
    end loop;
  end;
end $$;
