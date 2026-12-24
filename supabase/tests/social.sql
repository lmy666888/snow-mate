-- M1.3 Social policies. Runs after policies.sql in the same database and reuses its test schema.
\set a '10000000-0000-4000-8000-000000000001'
\set b '10000000-0000-4000-8000-000000000002'
\set c '10000000-0000-4000-8000-000000000003'
\set d '10000000-0000-4000-8000-000000000004'
reset role;
-- fails(): any error counts, for checks that raise something other than insufficient_privilege.
create function test.fails(statement text, expected text, label text) returns void language plpgsql as $$begin
 begin execute statement; exception when others then
  if sqlerrm like '%'||expected||'%' then raise notice 'PASS: %',label; return; end if;
  raise exception 'FAIL: % raised "%"',label,sqlerrm; end;
 raise exception 'FAIL: % was permitted',label;
end$$;
create function test.login(who uuid) returns void language sql as $$select set_config('request.jwt.claim.sub',who::text,false),set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,false)$$;
grant execute on all functions in schema test to authenticated, anon;
insert into auth.users(id) values (:'a'),(:'b'),(:'c'),(:'d');

-- profiles: only a signed-in owner writes, and only the writable columns.
set role authenticated;
select test.login(:'a');
insert into public.profiles(id,display_name,home_region) values(:'a','Ada','US-VT');
select test.denied(format('insert into public.profiles(id,display_name) values(%L,''spoof'')',:'b'),'profiles: cannot create for someone else');
select test.denied('update public.profiles set created_at = now()','profiles: cannot reset the join date');
select test.fails('update public.profiles set home_region = ''44.5,-72.7''','violates foreign key','profiles: coordinates are not a region');
select test.fails(format('update public.profiles set photo_path = %L',:'b'||'/x.jpg'),'profiles_photo_owner','profiles: photo must be in the own folder');
select test.ok((select count(*)=1 from public.profiles where id=:'a'),'profiles: owner reads own');

-- regions
select test.ok((select count(*)>10 from public.regions),'regions: signed-in rider reads the catalog');
select test.denied('insert into public.regions values(''US-XX'',''x'',''US'')','regions: client cannot write');

-- rider_private: adults only, owner only, no edits.
select test.fails(format('select * from public.discovery_deck()'),'profile_incomplete','deck: closed before an age is declared');
select test.fails(format('insert into public.rider_private(user_id,birth_date) values(%L,%L)',:'a',current_date - interval '18 years' + interval '1 day'),'adult_required','rider_private: one day under 18 refused');
select test.denied(format('insert into public.rider_private(user_id,birth_date,age_source) values(%L,''1990-01-01'',''self_declared'')',:'a'),'rider_private: client cannot state how age was checked');
select test.denied(format('insert into public.rider_private(user_id,birth_date) values(%L,''1990-01-01'')',:'b'),'rider_private: cannot declare for someone else');
insert into public.rider_private(user_id,birth_date) values(:'a',(current_date - interval '18 years')::date);
select test.ok((select count(*)=1 from public.rider_private),'rider_private: 18 today accepted, owner reads own');
select test.denied('update public.rider_private set birth_date=''1980-01-01''','rider_private: no edits');
select test.denied('delete from public.rider_private','rider_private: no re-declaring by deletion');

-- Same riding facts for B, C and D. D is far away by region choice.
insert into public.user_preferences(user_id,riding_styles,favorite_resorts,languages,available_days,active_times) values(:'a','{Freeride}','{Stowe Mountain}','{en}',array[current_date+1,current_date+2],'{morning}');
select test.fails('update public.user_preferences set languages=''{xx}''','violates check','user_preferences: unknown language refused');
reset role;
insert into public.profiles(id,display_name,home_region,level) values(:'b','Bo','US-VT','Beginner'),(:'c','Cy','US-NH','Expert'),(:'d','Di','CN-BJ','Beginner');
insert into public.rider_private(user_id,birth_date) values(:'b','1995-01-01'),(:'c','1995-01-01'),(:'d','1995-01-01');
insert into public.user_preferences(user_id,riding_styles,favorite_resorts,languages,available_days,active_times) values(:'b','{Freeride}','{Stowe Mountain}','{en}',array[current_date+1],'{morning}'),(:'c','{}','{}','{}','{}','{}'),(:'d','{}','{}','{}','{}','{}');
set role authenticated;

-- deck: hard filters, reasons, impressions.
select test.login(:'a');
select test.ok((select count(*)=0 from public.profiles where id<>:'a'),'profiles: nobody is listed before being recommended');
select test.fails(format('select public.record_swipe(%L,''like'')',:'b'),'Rider unavailable','record_swipe: rider never recommended refused');
create temp table deck as select * from public.discovery_deck();
select test.ok((select array_agg(rider_id order by rider_id)=array[:'b',:'c']::uuid[] from deck where rider_id in (:'b',:'c',:'d')),'deck: same country only');
select test.ok((select reasons @> '[{"code":"shared_resort","value":"Stowe Mountain"},{"code":"shared_days","value":"1"},{"code":"same_level"}]' from deck where rider_id=:'b'),'deck: reasons name shared facts');
select test.ok((select bool_and(jsonb_array_length(reasons)>0) from deck),'deck: every rider has a reason');
select test.ok((select count(*)=1 from public.profiles where id=:'b'),'profiles: recommended rider readable');
select test.ok((select count(*)=(select count(*) from deck) from public.recommendation_impressions),'recommendation_impressions: viewer reads own');
select test.denied(format('insert into public.recommendation_impressions values(%L,%L,''buddy'',''ranked'',''[]'')',:'a',:'d'),'recommendation_impressions: client cannot write');
select test.denied('select * from public.rider_exposure','rider_exposure: hidden from everyone');
select test.denied('insert into public.rider_exposure(rider_id) values(gen_random_uuid())','rider_exposure: client cannot write');
reset role;
select test.ok((select shown=1 from public.rider_exposure where rider_id=:'b'),'rider_exposure: counted once');
set role authenticated;
select count(*) from public.discovery_deck();
reset role;
select test.ok((select shown=1 from public.rider_exposure where rider_id=:'b'),'rider_exposure: same viewer, same day counted once');
set role authenticated;
select test.login(:'b');
select test.ok((select count(*)=0 from public.recommendation_impressions),'recommendation_impressions: others cannot see who saw them');
select test.ok((select count(*)=0 from public.rider_private where user_id<>:'b'),'rider_private: other birth dates hidden');
update public.user_preferences set max_level_gap=0;
select test.login(:'c');
update public.user_preferences set max_level_gap=0;
select test.ok((select count(*)=0 from public.discovery_deck() where rider_id in (:'a',:'b')),'deck: own level limit respected');
select test.login(:'a');
select test.ok((select count(*)=0 from public.discovery_deck() where rider_id=:'c'),'deck: the other rider''s level limit respected');
select test.login(:'c');
update public.user_preferences set max_level_gap=3;

-- dating_profiles: opt-in, owner only, never revealed.
select test.login(:'b');
select test.fails('select * from public.discovery_deck(''dating'')','profile_incomplete','dating: closed without opt-in');
select test.fails(format('insert into public.dating_profiles(user_id,gender,seeking,consent_version) values(%L,''woman'',''{man}'',''none'')',:'b'),'violates check','dating_profiles: consent version required');
select test.fails(format('insert into public.dating_profiles(user_id,gender,seeking,age_min,consent_version) values(%L,''woman'',''{man}'',17,''2026-12'')',:'b'),'violates check','dating_profiles: cannot seek under 18');
insert into public.dating_profiles(user_id,gender,seeking,consent_version) values(:'b','woman','{man}','2026-12');
select test.ok((select count(*)=1 from public.dating_profiles),'dating_profiles: owner reads own');
select test.login(:'a');
select test.ok((select count(*)=0 from public.dating_profiles),'dating_profiles: hidden from others');
select test.denied(format('insert into public.dating_profiles(user_id,gender,seeking,consent_version) values(%L,''man'',''{woman}'',''2026-12'')',:'c'),'dating_profiles: cannot opt someone else in');
select test.fails(format('select public.record_swipe(%L,''like'',''dating'')',:'b'),'Rider unavailable','dating: like cannot reveal who opted in');
insert into public.dating_profiles(user_id,gender,seeking,consent_version) values(:'a','man','{man}','2026-12');
select test.ok((select count(*)=0 from public.discovery_deck('dating')),'dating: one-sided preference is not enough');
update public.dating_profiles set seeking='{woman}';
select test.ok((select count(*)=1 from public.discovery_deck('dating') where rider_id=:'b'),'dating: compatible riders meet');
select test.ok(public.record_swipe(:'b','like','dating') is null,'dating: first like cannot match');
select test.login(:'b');
select test.ok((select count(*)=1 from public.discovery_deck('dating') where rider_id=:'a'),'dating: deck works both ways');
select count(*) from public.discovery_deck();
select test.ok(public.record_swipe(:'a','like','buddy') is null,'purposes never mix: buddy like does not answer a dating like');
select test.ok(public.undo_last_swipe()=:'a','undo: unanswered swipe removed');
select test.ok((select count(*)=0 from public.swipe_actions),'undo: nothing left');
select test.ok(public.record_swipe(:'a','like','dating') is not null,'dating: mutual like matches');
select test.ok(public.undo_last_swipe() is null,'undo: a match cannot be undone');
delete from public.dating_profiles;
select test.ok((select count(*)=0 from public.matches) and (select count(*)=0 from public.swipe_actions),'dating: turning it off removes dating likes and matches');
select test.login(:'a');
select test.ok((select count(*)=0 from public.swipe_actions where purpose='dating') and (select count(*)=0 from public.recommendation_impressions where purpose='dating'),'dating: no trace left with the other rider');
select test.ok((select count(*)=1 from public.dating_profiles),'dating: deletion touches only the own record');

-- match, first speaker, messages, reminder.
select test.ok(public.record_swipe(:'b','like') is null,'buddy: first like');
select test.login(:'b');
select public.record_swipe(:'a','like') as match_id \gset
select conversation_id as chat from public.my_matches() \gset
select test.ok((select display_name='Ada' and reminder is null from public.my_matches()),'my_matches: rider named, no early reminder');
select public.set_first_speaker(:'match_id',:'a');
select test.denied(format('insert into public.messages(conversation_id,sender_id,body) values(%L,%L,''hi'')',:'chat',:'b'),'first speaker: the other rider waits');
select test.fails(format('select public.set_first_speaker(%L,%L)',:'match_id',:'c'),'Invalid speaker','first speaker: must be in the match');
select test.login(:'c');
select test.fails(format('select public.set_first_speaker(%L,%L)',:'match_id',:'c'),'Match unavailable','first speaker: outsiders refused');
select test.ok((select count(*)=0 from public.my_matches()),'my_matches: outsiders see nothing');
reset role; update public.matches set created_at=now()-interval '25 hours' where id=:'match_id'; set role authenticated;
select test.login(:'a');
select test.ok((select reminder='start' from public.my_matches()),'reminder: first speaker told to start after 24 h');
select test.denied(format('insert into public.messages(conversation_id,sender_id,body,created_at) values(%L,%L,''hi'',now()-interval ''2 days'')',:'chat',:'a'),'messages: client cannot choose the time');
insert into public.messages(conversation_id,sender_id,body) values(:'chat',:'a','hi');
select test.fails(format('select public.set_first_speaker(%L,null)',:'match_id'),'already started','first speaker: fixed once the chat has started');
select test.login(:'b');
insert into public.messages(conversation_id,sender_id,body) values(:'chat',:'b','hello');
reset role; update public.messages set created_at=now()-interval '25 hours' where conversation_id=:'chat'; set role authenticated;
select test.login(:'a');
select test.ok((select count(*)=2 from public.messages) ,'messages: both sides can write after the first message');
select test.ok((select reminder in ('reply','waiting') from public.my_matches()),'reminder: silent chat after 24 h');

-- photos
insert into storage.objects(bucket_id,name) values('rider-photos',:'a'||'/one.jpg');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''rider-photos'',%L)',:'b'||'/one.jpg'),'photos: cannot write to another folder');
select test.login(:'b');
select test.ok((select count(*)=1 from storage.objects where bucket_id='rider-photos'),'photos: a match can see it');
select test.login(:'d');
select test.ok((select count(*)=0 from storage.objects where bucket_id='rider-photos'),'photos: strangers cannot');

-- history and personalization
select test.login(:'c');
update public.user_preferences set personalization=false;
select test.ok((select bool_and(reasons='[{"code":"not_personalized"}]') and count(*)>0 from public.discovery_deck()),'personalization off: says so and explains nothing else');
select test.login(:'a');
select public.clear_recommendation_history();
select test.ok((select count(*)=0 from public.swipe_actions) and (select count(*)=0 from public.recommendation_impressions),'history: cleared');
select test.ok((select count(*)=1 from public.matches),'history: matches stay');
reset role;
select test.ok((select count(*)=1 from public.swipe_actions where actor_id=:'b' and target_id=:'a'),'history: other riders'' data untouched');
set role authenticated;

-- discovery off, then block
select test.login(:'c');
select count(*) from public.discovery_deck();
select test.login(:'a');
update public.profiles set discovery_enabled=false where id=:'a';
select test.login(:'c');
select test.ok((select count(*)=0 from public.profiles where id=:'a'),'discovery off: hidden from riders without a match');
select test.login(:'b');
select test.ok((select count(*)=1 from public.profiles where id=:'a'),'discovery off: matches still see the rider');
insert into public.blocks(blocker_id,blocked_id) values(:'b',:'a');
select test.ok((select count(*)=0 from public.my_matches()) and (select count(*)=0 from public.profiles where id=:'a') and (select count(*)=0 from storage.objects where bucket_id='rider-photos'),'block: blocker sees no match, profile or photo');
select test.login(:'a');
update public.profiles set discovery_enabled=true where id=:'a';
select test.ok((select count(*)=0 from public.my_matches()) and (select count(*)=0 from public.profiles where id=:'b') and (select count(*)=0 from public.discovery_deck() where rider_id=:'b'),'block: blocked rider sees no match, profile or card');
select test.fails(format('select public.set_first_speaker(%L,null)',:'match_id'),'Match unavailable','block: first speaker cannot be changed');

-- anonymous and API surface
set role anon;
select test.denied('select * from public.regions','anonymous: regions denied');
select test.denied('select * from public.dating_profiles','anonymous: dating_profiles denied');
select test.denied('select * from public.rider_private','anonymous: rider_private denied');
select test.denied('select * from public.recommendation_impressions','anonymous: impressions denied');
select test.denied('select * from public.discovery_deck()','anonymous: deck denied');
select test.denied('select * from public.my_matches()','anonymous: matches denied');
reset role;
select test.ok((select array_agg(p.proname::text order by p.proname)=array['can_send_message','can_view_photo','can_view_rider'] from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and has_function_privilege('authenticated',p.oid,'execute')),'private helpers: only the three policy checks are callable');
select test.ok((select count(*)=2 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public'),'realtime: messages and matches only');
select test.ok((select pubinsert and pubupdate and not pubdelete and not pubtruncate from pg_publication where pubname='supabase_realtime'),'realtime: deletions, which skip row policies, are not published');
\ir rule_golden.sql
select 'All M1.3 Social policy checks passed.' as result;
