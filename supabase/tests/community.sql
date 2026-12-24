-- M1.3 Community policies. Runs after social.sql in the same database and reuses its test schema.
-- Placeholder text only: no harmful wording or picture appears in any test.
\set e '20000000-0000-4000-8000-000000000001'
\set f '20000000-0000-4000-8000-000000000002'
\set g '20000000-0000-4000-8000-000000000003'
\set y '20000000-0000-4000-8000-000000000004'
\set m1 '20000000-0000-4000-8000-000000000005'
\set m2 '20000000-0000-4000-8000-000000000006'
\set p1 '30000000-0000-4000-8000-000000000001'
\set p2 '30000000-0000-4000-8000-000000000002'
\set p3 '30000000-0000-4000-8000-000000000003'
\set p4 '30000000-0000-4000-8000-000000000004'
\set p5 '30000000-0000-4000-8000-000000000005'
reset role;
grant usage on schema test to service_role;
grant execute on all functions in schema test to service_role;
insert into auth.users(id) values (:'e'),(:'f'),(:'g'),(:'y'),(:'m1'),(:'m2');
insert into public.profiles(id,display_name,home_region) values (:'e','Eve','US-VT'),(:'f','Fin','US-VT'),(:'g','Gus','US-CO'),(:'y','NoAge','US-VT'),(:'m1','ModOne','US-VT'),(:'m2','ModTwo','US-VT');
insert into public.rider_private(user_id,birth_date) values (:'e','1995-01-01'),(:'f','1995-01-01'),(:'g','1995-01-01'),(:'m1','1990-01-01'),(:'m2','1990-01-01');
-- What the moderation service does, for one subject.
create function test.check_now(subject uuid, answer jsonb) returns text language plpgsql as $$
declare c record; result text;
begin
 for c in select * from public.claim_checks(20) loop if c.subject_id = subject then result := public.finish_check(c.id, c.lease, answer); end if; end loop;
 return result;
end$$;
grant execute on function test.check_now(uuid,jsonb) to service_role;
create function test.case_of(subject uuid) returns uuid language sql security definer as $$select id from private.cases where subject_id=subject order by opened_at desc, state desc limit 1$$;
grant execute on function test.case_of(uuid) to authenticated;
\set clean '{"findings":[],"media":[]}'

-- posts: drafts, writable columns, submission.
set role authenticated;
select test.login(:'y');
select test.denied(format('insert into public.posts(author_id,body) values(%L,''x'')',:'y'),'posts: refused before an age is declared');
select test.login(:'e');
insert into public.posts(id,author_id,body,circle,tags,resort_id) select :'p1',:'e','First chair','carving','{carving}',id from public.resorts where name='Stowe Mountain';
select test.ok((select state='draft' from public.posts where id=:'p1'),'posts: author creates a draft');
select test.denied(format('insert into public.posts(author_id,body) values(%L,''x'')',:'f'),'posts: cannot write for someone else');
select test.denied(format('insert into public.posts(author_id,body,state) values(%L,''x'',''published'')',:'e'),'posts: cannot create as published');
select test.denied('update public.posts set state=''published''','posts: author cannot publish');
select test.fails(format('insert into public.posts(author_id,tags) values(%L,''{nope}'')',:'e'),'violates check','posts: unknown tag refused');
select test.fails(format('insert into public.posts(author_id,ride_card) values(%L,''{"source":"simulated","runs":3,"minutes":60,"vertical_m":900,"top_speed_kmh":40,"start":"44.5,-72.7"}'')',:'e'),'violates check','ride_card: extra facts such as a position refused');
select test.fails(format('insert into public.posts(author_id,ride_card) values(%L,''{"source":"measured","runs":3,"minutes":60,"vertical_m":900,"top_speed_kmh":40}'')',:'e'),'violates check','ride_card: cannot claim to be measured');
insert into public.posts(id,author_id,body,ride_card) values(:'p2',:'e','','{"source":"simulated","runs":3,"minutes":60,"vertical_m":900,"top_speed_kmh":40}');
select test.login(:'f');
select test.ok((select count(*)=0 from public.posts where author_id=:'e'),'posts: draft hidden from others');
select test.fails(format('select public.submit_post(%L)',:'p1'),'Post unavailable','submit_post: only the author');
select test.login(:'e');
select public.submit_post(:'p1');
select test.ok((select state='checking' from public.posts where id=:'p1'),'submit_post: waits for the check');
select test.fails(format('select public.submit_post(%L)',:'p1'),'Post unavailable','submit_post: not twice');
update public.posts set body='changed' where id=:'p1';
select test.ok((select body='First chair' from public.posts where id=:'p1'),'posts: no edits after submission');
select test.login(:'f');
select test.ok((select count(*)=0 from public.posts where id=:'p1') and (select count(*)=0 from public.community_feed('post',false,null,:'p1')),'checking: hidden from others');
select test.denied(format('insert into public.comments(post_id,author_id,body) values(%L,%L,''x'')',:'p1',:'f'),'comments: not on an unpublished post');
select test.denied(format('insert into public.post_likes(post_id,user_id) values(%L,%L)',:'p1',:'f'),'post_likes: not on a hidden post');

-- the check service
select test.denied('select * from public.claim_checks()','claim_checks: riders refused');
select test.denied('select public.finish_check(gen_random_uuid(),gen_random_uuid(),''{}'')','finish_check: riders refused');
select test.denied(format('select public.set_admin(%L,true)',:'f'),'set_admin: riders refused');
select test.denied('select * from public.claim_file_cleanup()','claim_file_cleanup: riders refused');
select test.denied('select * from public.pending_account_deletions()','pending_account_deletions: riders refused');
select test.denied('select public.finish_file_cleanup(''x'',''{}'')','finish_file_cleanup: riders refused');
select test.denied(format('select public.finish_account_deletion(%L)',:'f'),'finish_account_deletion: riders refused');
set role service_role;
select test.ok(public.finish_check(gen_random_uuid(),gen_random_uuid(),:'clean')='stale','finish_check: unknown lease changes nothing');
select test.ok(test.check_now(:'p1',:'clean')='published','check: nothing found, published');
set role authenticated;
select test.ok((select count(*)=1 from public.posts where id=:'p1'),'published: visible to a member');
select test.login(:'y');
select test.ok((select count(*)=0 from public.posts where id=:'p1'),'published: hidden without a declared age');

-- fail closed: broken answer, unknown finding, crash, silence.
select test.login(:'e');
select public.submit_post(:'p2');
insert into public.posts(id,author_id,body) values(:'p3',:'e','three'),(:'p4',:'e','four'),(:'p5',:'e','five');
select public.submit_post(:'p3'); select public.submit_post(:'p4');
set role service_role;
select test.ok(test.check_now(:'p2','{"error":"boom"}')='review','check failed: goes to review');
reset role;
update private.checks set state='queued',attempts=0,lease=null,lease_until=null where subject_id in (:'p3',:'p4');
update private.checks set created_at=now()-interval '11 minutes' where subject_id=:'p3';
update private.checks set state='running',attempts=3,lease=gen_random_uuid(),lease_until=now()-interval '1 second' where subject_id=:'p4';
select private.expire_checks();
select test.ok((select state='review' from public.posts where id=:'p3'),'check never started: goes to review');
select test.ok((select state='review' from public.posts where id=:'p4'),'check timed out three times: goes to review');
select test.ok((select count(*)=3 from private.cases where subject_id in (:'p2',:'p3',:'p4') and category='check_failed' and state='open'),'every failed check has a case');
set role authenticated;
select public.submit_post(:'p5');
set role service_role;
select test.ok(test.check_now(:'p5','{"findings":[{"category":"made_up","action":"allow","rule":"x"}],"media":[]}')='review','unknown category or action: goes to review');
set role authenticated;
select test.login(:'f');
select test.ok((select count(*)=0 from public.posts where id in (:'p2',:'p3',:'p4',:'p5')),'review: hidden from others');

-- limits, comments, self-harm help
insert into public.comments(post_id,author_id,body) values(:'p1',:'f','See you'),(:'p1',:'f','call me'),(:'p1',:'f','placeholder');
select test.denied(format('insert into public.comments(post_id,author_id,body,state) values(%L,%L,''x'',''published'')',:'p1',:'f'),'comments: cannot publish');
select test.denied(format('insert into public.comments(post_id,author_id,body) values(%L,%L,''x'')',:'p1',:'e'),'comments: cannot write for someone else');
select id as k1 from public.comments where body='See you' \gset
select id as k2 from public.comments where body='call me' \gset
select id as k3 from public.comments where body='placeholder' \gset
select test.login(:'e');
select test.ok((select count(*)=0 from public.post_comments(:'p1')),'comments: hidden while checking');
reset role;
create function test.check_three(a uuid,b uuid,c uuid) returns void language plpgsql as $$
declare x record;
begin
 for x in select * from public.claim_checks(20) loop
  perform public.finish_check(x.id,x.lease,case x.subject_id when b then '{"findings":[{"category":"contact_info","action":"limit"}],"media":[]}'::jsonb when c then '{"findings":[{"category":"scam","action":"review"},{"category":"self_harm","action":"review"}],"media":[]}' else '{"findings":[],"media":[]}' end);
 end loop;
end$$;
grant execute on function test.check_three(uuid,uuid,uuid) to service_role;
set role service_role;
select test.check_three(:'k1',:'k2',:'k3');
reset role;
select test.ok((select state='published' from public.comments where id=:'k1') and (select state='limited' from public.comments where id=:'k2') and (select state='review' from public.comments where id=:'k3'),'check: pass, limit and review');
select test.ok((select priority=0 and category='self_harm' from private.cases where subject_id=:'k3'),'check: the most urgent finding sets the priority');
set role authenticated;
select test.ok((select count(*)=2 from public.post_comments(:'p1')),'comments: published ones shown');
select test.login(:'f');
select test.ok((select count(*)=1 from public.notices where type='help' and category='self_harm'),'self-harm: the author gets help information at once');
select test.ok((select count(*)=1 from public.notices where type='decision' and decision='limit'),'limit: the author is told');
select test.login(:'e');
select test.ok((select count(*)=0 from public.notices where user_id<>:'e'),'notices: private to their owner');
select test.denied(format('insert into public.notices(user_id,type,kind) values(%L,''help'',''post'')',:'e'),'notices: client cannot write');

-- likes, saves, hides, follows, circles
select test.login(:'f');
insert into public.post_likes(post_id,user_id) values(:'p1',:'f');
insert into public.post_saves(post_id,user_id) values(:'p1',:'f');
insert into public.follows(follower_id,followee_id) values(:'f',:'e');
insert into public.circle_members(circle,user_id) values('carving',:'f');
select test.denied(format('insert into public.post_likes(post_id,user_id) values(%L,%L)',:'p1',:'g'),'post_likes: not for someone else');
select test.denied(format('insert into public.post_saves(post_id,user_id) values(%L,%L)',:'p1',:'g'),'post_saves: not for someone else');
select test.denied(format('insert into public.hidden_posts(post_id,user_id) values(%L,%L)',:'p1',:'g'),'hidden_posts: not for someone else');
select test.denied(format('insert into public.follows(follower_id,followee_id) values(%L,%L)',:'g',:'e'),'follows: not for someone else');
select test.denied(format('insert into public.follows(follower_id,followee_id) values(%L,%L)',:'f',:'y'),'follows: only members');
select test.denied(format('insert into public.circle_members(circle,user_id) values(''gear'',%L)',:'g'),'circle_members: not for someone else');
select test.denied('insert into public.circles values(''x'',9)','circles: client cannot write');
select test.ok((select count(*)=5 from public.circles),'circles: five to choose from');
select test.ok((select likes=1 and comments=2 and liked and saved and following and reasons @> '[{"code":"circle","value":"carving"},{"code":"following"},{"code":"region"}]' from public.community_feed() where id=:'p1'),'feed: counts, own marks and reasons');
select test.ok((select count(*)=1 from public.community_feed('following') where id=:'p1') and (select count(*)=1 from public.community_feed('nearby') where id=:'p1') and (select count(*)=1 from public.community_feed('circle',false,'carving') where id=:'p1') and (select count(*)=0 from public.community_feed('circle',false,'gear') where id=:'p1') and (select count(*)=1 from public.community_feed('saved') where id=:'p1'),'feed: following, nearby, circle and saved');
insert into public.user_preferences(user_id,personalization) values(:'f',false);
select test.ok((select reasons='[{"code":"not_personalized"}]' from public.community_feed() where id=:'p1'),'feed: personalization off is respected');
select test.login(:'g');
select test.ok((select count(*)=0 from public.community_feed('nearby') where id=:'p1'),'feed: nearby uses the chosen region only');
select test.ok((select count(*)=0 from public.follows) and (select count(*)=0 from public.post_likes) and (select count(*)=0 from public.post_saves) and (select count(*)=0 from public.circle_members),'likes, saves, follows, circles: others'' rows hidden');
insert into public.hidden_posts(post_id,user_id) values(:'p1',:'g');
select test.ok((select count(*)=0 from public.community_feed() where id=:'p1'),'hidden_posts: gone from the feed');
select test.login(:'f');
select test.ok((select count(*)=0 from public.hidden_posts) and (select count(*)=1 from public.community_feed() where id=:'p1'),'hidden_posts: private, and only for the one who hid it');

-- pictures
select test.login(:'e');
insert into public.posts(id,author_id,body) values('30000000-0000-4000-8000-000000000006',:'e','photo');
\set p6 '30000000-0000-4000-8000-000000000006'
\set upload :e/:p6/0.jpg
insert into public.post_media(post_id,position,upload_path) values(:'p6',0,:'upload');
insert into storage.objects(bucket_id,name) values('post-uploads',:'upload');
select test.denied(format('insert into public.post_media(post_id,position,upload_path,clean_path) values(%L,1,%L,''x'')',:'p6',:'e'||'/'||:'p6'||'/1.jpg'),'post_media: author cannot mark a picture as clean');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''post-media'',%L)',:'upload'),'post-media: only the server writes');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''post-uploads'',%L)',:'e'||'/loose.jpg'),'post-uploads: only for an own draft');
select test.login(:'f');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''post-uploads'',%L)',:'upload'),'post-uploads: not in someone else''s folder');
select test.ok((select count(*)=0 from storage.objects where bucket_id='post-uploads'),'post-uploads: hidden from others');
select test.login(:'e');
select public.submit_post(:'p6');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''post-uploads'',%L)',:'e'||'/'||:'p6'||'/2.jpg'),'post-uploads: closed after submission');
set role service_role;
select test.ok(test.check_now(:'p6',:'clean')='review','picture without a clean copy: goes to review even if nothing was found');
reset role;
update public.post_media set clean_path='c/clean.jpg',width=10,height=10 where post_id=:'p6';
insert into storage.objects(bucket_id,name) values('post-media','c/clean.jpg');
set role authenticated;
select test.login(:'f');
select test.ok((select count(*)=0 from storage.objects where name='c/clean.jpg'),'post-media: hidden during review');
select test.ok((select count(*)=0 from public.post_media where post_id=:'p6'),'post_media: hidden during review');

-- reports: identity protected, two categories hide at once
select test.fails(format('select public.file_report(''post'',%L,''scam'')',:'p6'),'Report unavailable','file_report: only visible content');
select public.file_report('post',:'p1','scam','placeholder note');
select public.file_report('post',:'p1','scam');
select test.ok((select count(*)=1 from public.reports where subject_id=:'p1'),'file_report: repeated report counted once');
select test.denied(format('insert into public.reports(reporter_id,target_id,reason,kind) values(%L,%L,''x'',''post'')',:'f',:'e'),'reports: content reports only through the checked function');
select test.ok((select state='published' from public.posts where id=:'p1'),'report: an ordinary category leaves the post up until review');
select test.login(:'g');
select public.file_report('post',:'p1','nonconsensual');
select test.login(:'e');
select test.fails(format('select public.file_report(''post'',%L,''scam'')',:'p1'),'Report unavailable','file_report: not about oneself');
select test.ok((select state='review' from public.posts where id=:'p1'),'report: private imagery hides the post until a person has looked');
select test.ok((select count(*)=0 from public.reports) and (select count(*)=0 from public.notices where kind='post' and subject_id=:'p1'),'report: the author cannot see that a report exists');

-- administration
select test.denied('select * from public.admin_queue()','admin_queue: riders refused');
select test.denied(format('select public.admin_open_case(%L)',test.case_of(:'p1')),'admin_open_case: riders refused');
select test.denied(format('select public.admin_decide(%L,''keep'',''other'')',test.case_of(:'p1')),'admin_decide: riders refused');
select test.denied('select public.admin_log()','admin_log: riders refused');
select test.denied('select * from private.audit_log','audit_log: not readable directly');
select test.denied('insert into private.admins(user_id) values(gen_random_uuid())','admins: riders cannot add themselves');
set role service_role;
select public.set_admin(:'m1',true); select public.set_admin(:'m2',true); select public.set_admin(:'f',true);
set role authenticated;
select test.login(:'m1');
select test.ok(public.am_admin(),'set_admin: granted by the server');
select test.ok((select category='nonconsensual' and priority=0 and reports=2 from public.admin_queue() where id=test.case_of(:'p1')),'admin_queue: most urgent category wins, reports counted');
select test.ok((select count(*)=0 from storage.objects where name='c/clean.jpg'),'pictures: closed to an administrator before opening the case');
select test.fails(format('select public.admin_decide(%L,''keep'',''other'')',test.case_of(:'p1')),'open_case_first','admin_decide: not without looking');
select public.admin_open_case(test.case_of(:'p6'));
select test.ok((select count(*)=1 from storage.objects where name='c/clean.jpg'),'pictures: open to the administrator who opened the case');
create temp table opened as select public.admin_open_case(test.case_of(:'p1')) as j;
select test.ok((select j->'content'->>'body'='First chair' and jsonb_array_length(j->'reports')=2 and j::text not like '%'||:'f'||'%' and j::text not like '%'||:'g'||'%' and j::text not like '%Fin%' and j::text not like '%Gus%' from opened),'admin_open_case: content shown, reporters never named');
select test.fails(format('select public.admin_decide(%L,''nope'',''other'')',test.case_of(:'p1')),'Invalid decision','admin_decide: unknown decision refused');
select public.admin_decide(test.case_of(:'p1'),'remove','nonconsensual','placeholder');
select test.fails(format('select public.admin_decide(%L,''keep'',''other'')',test.case_of(:'p1')),'Case unavailable','admin_decide: a closed case stays closed');
select test.login(:'f');
select test.ok((select count(*)=0 from public.posts where id=:'p1'),'removed: hidden from others');
select test.ok((select decision='action' and subject_id is null from public.notices where type='report_result'),'result: the reporter is told');
select test.login(:'e');
select test.ok((select decision='remove' and category='nonconsensual' from public.notices where type='decision' and subject_id=:'p1'),'result: the author is told');
select test.ok((select to_jsonb(n)::text not like '%report%' and to_jsonb(n)::text not like '%'||:'f'||'%' from public.notices n where subject_id=:'p1'),'result: nothing in it points to a reporter');

-- appeal
select test.login(:'f');
select test.fails(format('select public.appeal_decision(%L,''x'')',test.case_of(:'p1')),'Appeal unavailable','appeal: only the author');
select test.login(:'e');
select case_id as case1 from public.notices where subject_id=:'p1' \gset
select public.appeal_decision(:'case1','Please look again');
select test.fails(format('select public.appeal_decision(%L,''again'')',:'case1'),'Appeal unavailable','appeal: once per decision');
select test.ok((select count(*)=1 from public.appeals),'appeals: author reads own');
select test.denied(format('insert into public.appeals(user_id,case_id,body) values(%L,gen_random_uuid(),''x'')',:'e'),'appeals: only through the checked function');
select test.login(:'f');
select test.ok((select count(*)=0 from public.appeals),'appeals: hidden from others');
select test.login(:'m1');
select public.admin_open_case(test.case_of(:'p1'));
select test.fails(format('select public.admin_decide(%L,''keep'',''other'')',test.case_of(:'p1')),'conflict_of_interest','appeal: not decided by the same administrator');
select test.login(:'m2');
select test.ok((select public.admin_open_case(test.case_of(:'p1'))->>'appeal'='Please look again'),'appeal: the explanation is shown');
select public.admin_decide(test.case_of(:'p1'),'keep','other');
select test.login(:'e');
select test.ok((select state='published' from public.posts where id=:'p1') and (select result='reversed' from public.appeals) and (select count(*)=1 from public.notices where type='appeal_result' and decision='keep'),'appeal: reversed, restored and told');
select test.login(:'g');
select public.file_report('post',:'p1','nonconsensual');
select test.ok((select state='published' from public.posts where id=:'p1'),'report: cannot hide again what a person has already kept');
-- An administrator who reported something does not decide it. Fin is one.
select test.login(:'f');
select public.file_report('comment',id,'scam') from public.comments where false;
select public.file_report('post',:'p1','scam');
select public.admin_open_case(test.case_of(:'p1'));
select test.fails(format('select public.admin_decide(%L,''remove'',''scam'')',test.case_of(:'p1')),'conflict_of_interest','admin_decide: not by someone who reported it');

-- self-harm kept up shows help instead of only a deletion
select test.login(:'m1');
select public.admin_open_case(test.case_of(:'k3'));
select public.admin_decide(test.case_of(:'k3'),'limit','self_harm');
select test.login(:'g');
select test.ok((select show_help and state='limited' from public.post_comments(:'p1') where id=:'k3'),'self-harm: readers see help information');

-- suspension
select test.login(:'g');
insert into public.reports(reporter_id,target_id,reason) values(:'g',:'e','placeholder');
select test.login(:'m1');
select public.admin_open_case(test.case_of(:'e'));
select test.fails(format('select public.admin_decide(%L,''remove'',''other'')',test.case_of(:'e')),'Invalid decision','admin_decide: a rider is kept or suspended');
select public.admin_decide(test.case_of(:'e'),'suspend','harassment');
select test.login(:'e');
select test.denied(format('insert into public.posts(author_id,body) values(%L,''x'')',:'e'),'suspended: cannot post');
select test.denied(format('insert into public.comments(post_id,author_id,body) values(%L,%L,''x'')',:'p1',:'e'),'suspended: cannot comment');
select test.fails('select * from public.discovery_deck()','profile_incomplete','suspended: cannot use matching');
select test.ok((select count(*)>0 from public.notices where decision='suspend') and (select public.export_my_data()->'posts' is not null),'suspended: can still read notices and export');
select test.login(:'g');
select test.ok((select count(*)=0 from public.posts where author_id=:'e'),'suspended: posts hidden from others');
select test.login(:'e');
select public.appeal_decision(case_id,'Please') from public.notices where decision='suspend';
select test.login(:'m2');
select public.admin_open_case(test.case_of(:'e'));
select public.admin_decide(test.case_of(:'e'),'keep','other');
select test.login(:'g');
select test.ok((select count(*)>0 from public.posts where author_id=:'e'),'suspension lifted on appeal: posts back');

-- blocks
select test.login(:'f');
select id as f_follow from public.posts where id=:'p1' \gset
select test.login(:'e');
insert into public.blocks(blocker_id,blocked_id) values(:'e',:'f');
select test.ok((select count(*)=0 from public.post_comments(:'p1') where author_id=:'f') and (select comments=0 from public.community_feed('post',false,null,:'p1')),'block: comments of the blocked rider gone, also from the count');
select test.login(:'f');
select test.ok((select count(*)=0 from public.posts where author_id=:'e') and (select count(*)=0 from public.community_feed() where author_id=:'e') and (select count(*)=0 from public.community_feed('saved')) and (select count(*)=0 from public.post_comments(:'p1')),'block: the blocked rider sees no post, feed or comments');
select test.ok((select count(*)=0 from public.follows),'block: ends the follow');
select test.denied(format('insert into public.follows(follower_id,followee_id) values(%L,%L)',:'f',:'e'),'block: no new follow');
select test.denied(format('insert into public.comments(post_id,author_id,body) values(%L,%L,''x'')',:'p1',:'f'),'block: no new comment');
select test.fails(format('select public.file_report(''post'',%L,''scam'')',:'p1'),'Report unavailable','block: post cannot be probed');

-- append-only log
select test.login(:'m2');
select test.ok((select public.admin_log(500)->'broken_at'='null'),'audit_log: chain intact');
reset role;
select test.ok((select count(*)>0 from private.audit_log where action='case_decided' and actor=:'m1') and (select count(*)>0 from private.audit_log where action='case_viewed' and actor=:'m2') and (select count(*)>0 from private.audit_log where action='queue_viewed') and (select count(*)=3 from private.audit_log where action='admin_granted' and subject_id in (:'m1',:'m2',:'f')),'audit_log: views, decisions and grants recorded');
select test.ok((select count(*)=0 from private.audit_log where detail::text like '%placeholder%' or detail::text like '%First chair%'),'audit_log: no content');
select test.fails('update private.audit_log set action=''x''','append-only','audit_log: no update, even for the owner');
select test.fails('delete from private.audit_log','append-only','audit_log: no deletion, even for the owner');
select test.fails('truncate private.audit_log','append-only','audit_log: no truncation, even for the owner');
alter table private.audit_log disable trigger audit_rows;
update private.audit_log set detail='{"decision":"keep"}' where id=(select max(id)-2 from private.audit_log);
select test.ok((select private.audit_break()=(select max(id)-2 from private.audit_log)),'audit_log: tampering by a database owner is detected');
alter table private.audit_log enable trigger audit_rows;

-- deletion
set role authenticated;
select test.login(:'e');
delete from public.posts where id=:'p2';
reset role;
select test.ok((select state='closed' and decision='gone' from private.cases where subject_id=:'p2'),'own deletion: closes the case');
insert into storage.objects(bucket_id,name) values('rider-photos',:'e'||'/me.jpg');
set role authenticated;
select test.fails('select public.delete_my_account(''yes'')','not_confirmed','delete_my_account: needs the exact word');
select public.delete_my_account('DELETE');
select test.fails(format('insert into public.profiles(id,display_name) values(%L,''back'')',:'e'),'account_deleted','delete_my_account: no new profile with the old sign-in');
select test.denied(format('insert into storage.objects(bucket_id,name) values(''rider-photos'',%L)',:'e'||'/new.jpg'),'delete_my_account: no new files');
reset role;
do $$declare t record; n bigint; begin
 for t in select c.conrelid::regclass as tab, a.attname as col from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.contype='f' and c.confrelid='public.profiles'::regclass loop
  execute format('select count(*) from %s where %I = %L',t.tab,t.col,'20000000-0000-4000-8000-000000000001') into n;
  if n>0 then raise exception 'FAIL: deleted account still in %.%',t.tab,t.col; end if;
 end loop;
 raise notice 'PASS: delete_my_account: no row in any table points to the account';
end$$;
select test.ok((select count(*)=0 from public.posts where author_id=:'e') and (select count(*)=2 from private.file_cleanup where path in (:'upload','c/clean.jpg')),'delete_my_account: picture files queued for removal');
set role service_role;
select test.ok((select count(*)=1 from public.pending_account_deletions() where user_id=:'e'),'pending_account_deletions: the server sees the request');
select test.fails(format('select public.finish_account_deletion(%L)',:'e'),'sign-in still exists','finish_account_deletion: not before the sign-in is gone');
reset role;
delete from auth.users where id=:'e';
set role service_role;
select public.finish_account_deletion(:'e');
select test.ok((select count(*)=0 from public.pending_account_deletions() where user_id=:'e'),'finish_account_deletion: request removed');

-- anonymous and API surface
set role anon;
select test.denied('select * from public.posts','anonymous: posts denied');
select test.denied('select * from public.post_media','anonymous: post_media denied');
select test.denied('select * from public.comments','anonymous: comments denied');
select test.denied('select * from public.circles','anonymous: circles denied');
select test.denied('select * from public.notices','anonymous: notices denied');
select test.denied('select * from public.community_feed()','anonymous: feed denied');
select test.denied('select public.export_my_data()','anonymous: export denied');
select test.denied('select public.admin_queue()','anonymous: administration denied');
reset role;
select test.ok((select bool_and(relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relkind='r'),'every public table has row level security');
select test.ok((select array_agg(p.proname::text order by p.proname)=array['can_review_media','can_send_message','can_upload','can_view_media','can_view_photo','can_view_post','can_view_rider','is_member','valid_ride_card'] from pg_proc p where p.pronamespace='private'::regnamespace and has_function_privilege('authenticated',p.oid,'execute')),'private helpers: only the policy checks are callable');
select test.ok((select count(*)=0 from pg_class where relnamespace='private'::regnamespace and relkind='r' and has_table_privilege('authenticated',oid,'select,insert,update,delete')),'private tables: no rider access');
select 'All M1.3 Community policy checks passed.' as result;
