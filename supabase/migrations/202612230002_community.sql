-- M1.3 Community: posts, comments, circles, moderation, appeals, audit log, export and deletion.
-- Local stack only. Never apply to a hosted project without owner approval.
begin;

-- ---------- places ----------
alter table public.resorts add column region_code text references public.regions(code);
insert into public.resorts(name, region, country_code, region_code) values
 ('Stowe Mountain','Vermont','US','US-VT'),('Sugarbush','Vermont','US','US-VT'),('Breckenridge','Colorado','US','US-CO'),
 ('Whistler Blackcomb','British Columbia','CA','CA-BC'),('Mont Tremblant','Quebec','CA','CA-QC'),('Blue Mountain','Ontario','CA','CA-ON'),
 ('Chongli','Hebei','CN','CN-HE'),('Yabuli','Heilongjiang','CN','CN-HL'),('Xiling Snow Mountain','Sichuan','CN','CN-SC')
 on conflict (name, region, country_code) do update set region_code = excluded.region_code;

-- ---------- content ----------
create table public.circles (slug text primary key, position smallint not null unique);
insert into public.circles values ('beginners',1),('carving',2),('park',3),('carpool',4),('gear',5);
create table public.circle_members (
 circle text not null references public.circles, user_id uuid not null references public.profiles on delete cascade,
 joined_at timestamptz not null default now(), primary key (user_id, circle)
);
create type public.content_state as enum ('draft','checking','review','limited','published','removed');

-- Numbers only. No start point, track, time of day or resort. Only generated sessions exist so far.
create function private.valid_ride_card(card jsonb) returns boolean language sql immutable set search_path = '' as $$
 select case when jsonb_typeof(card) <> 'object' then false else
  (select count(*) = 5 from jsonb_object_keys(card) k where k in ('source','runs','minutes','vertical_m','top_speed_kmh'))
  and (select count(*) = 5 from jsonb_object_keys(card))
  and card->>'source' = 'simulated'
  and jsonb_typeof(card->'runs') = 'number' and jsonb_typeof(card->'minutes') = 'number'
  and jsonb_typeof(card->'vertical_m') = 'number' and jsonb_typeof(card->'top_speed_kmh') = 'number'
  and (card->>'runs')::numeric between 1 and 200 and (card->>'minutes')::numeric between 1 and 1440
  and (card->>'vertical_m')::numeric between 0 and 30000 and (card->>'top_speed_kmh')::numeric between 0 and 200 end;
$$;
create table public.posts (
 id uuid primary key default gen_random_uuid(), author_id uuid not null references public.profiles on delete cascade,
 body text not null default '' check (char_length(body) <= 2000),
 resort_id uuid references public.resorts on delete set null, circle text references public.circles,
 tags text[] not null default '{}' check (cardinality(tags) <= 5 and tags <@ array['first_turns','carving','switch','butter','ollie','spin','box','rail','powder','trees']),
 ride_card jsonb check (ride_card is null or private.valid_ride_card(ride_card)),
 state public.content_state not null default 'draft', show_help boolean not null default false,
 created_at timestamptz not null default now(), submitted_at timestamptz, published_at timestamptz
);
comment on column public.posts.state is 'Changed only by the server. limited: followers and direct links only, behind a cover.';
create index posts_time on public.posts(published_at desc, id) where state in ('published','limited');
create index posts_author on public.posts(author_id, created_at desc);
create table public.post_media (
 id uuid primary key default gen_random_uuid(), post_id uuid not null references public.posts on delete cascade,
 position smallint not null check (position between 0 and 3), alt text not null default '' check (char_length(alt) <= 200),
 upload_path text not null unique, clean_path text unique, width integer, height integer,
 unique (post_id, position)
);
comment on column public.post_media.clean_path is 'Set by the server after re-encoding. Without it, only the author can see the picture.';
create table public.comments (
 id uuid primary key default gen_random_uuid(), post_id uuid not null references public.posts on delete cascade,
 author_id uuid not null references public.profiles on delete cascade, body text not null check (char_length(body) between 1 and 1000),
 state public.content_state not null default 'checking' check (state <> 'draft'), show_help boolean not null default false,
 created_at timestamptz not null default now(), published_at timestamptz
);
create index comments_post on public.comments(post_id, created_at);
create index comments_author on public.comments(author_id, created_at);
create table public.post_likes (
 post_id uuid not null references public.posts on delete cascade, user_id uuid not null references public.profiles on delete cascade,
 created_at timestamptz not null default now(), primary key (post_id, user_id)
);
create table public.post_saves (like public.post_likes including defaults, primary key (post_id, user_id),
 foreign key (post_id) references public.posts on delete cascade, foreign key (user_id) references public.profiles on delete cascade);
create table public.hidden_posts (like public.post_likes including defaults, primary key (post_id, user_id),
 foreign key (post_id) references public.posts on delete cascade, foreign key (user_id) references public.profiles on delete cascade);
create table public.follows (
 follower_id uuid not null references public.profiles on delete cascade, followee_id uuid not null references public.profiles on delete cascade,
 created_at timestamptz not null default now(), primary key (follower_id, followee_id), check (follower_id <> followee_id)
);
create index follows_reverse on public.follows(followee_id);

-- ---------- moderation ----------
-- Hours are Snowmate's own targets, not a statement about any law.
create table private.categories (code text primary key, priority smallint not null, hours integer not null);
insert into private.categories values
 ('child_safety',0,1),('self_harm',0,1),('nonconsensual',0,24),('violence',1,12),('sexual',1,24),('hate',1,24),('harassment',1,24),
 ('dangerous_riding',2,24),('scam',2,24),('unchecked_image',2,24),('check_failed',2,24),('contact_info',3,48),('other',3,72);
create table private.admins (user_id uuid primary key references auth.users on delete cascade, granted_at timestamptz not null default now());
create table private.suspensions (user_id uuid primary key references public.profiles on delete cascade, case_id uuid, created_at timestamptz not null default now());
create table private.checks (
 id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('post','comment')), subject_id uuid not null,
 state text not null default 'queued' check (state in ('queued','running','done','failed')), attempts smallint not null default 0,
 lease uuid, lease_until timestamptz, created_at timestamptz not null default now()
);
create unique index checks_open on private.checks(kind, subject_id) where state in ('queued','running');
create table private.cases (
 id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('post','comment','rider','message')), subject_id uuid not null,
 author_id uuid references public.profiles on delete set null, category text not null references private.categories,
 priority smallint not null, due_at timestamptz not null, source text not null check (source in ('check','report','appeal')),
 state text not null default 'open' check (state in ('open','closed')), assigned_to uuid, opened_at timestamptz not null default now(),
 decision text check (decision in ('keep','limit','remove','suspend','gone')), decided_by uuid, decided_at timestamptz,
 note text not null default '' check (char_length(note) <= 1000), appeal_of uuid references private.cases on delete set null
);
create unique index cases_open on private.cases(kind, subject_id) where state = 'open';
create index cases_queue on private.cases(priority, due_at) where state = 'open';
create table private.review_access (
 case_id uuid not null references private.cases on delete cascade, admin_id uuid not null, until timestamptz not null, primary key (case_id, admin_id)
);
-- Files that the server must delete. SQL alone cannot remove stored bytes.
create table private.file_cleanup (bucket text not null, path text not null, created_at timestamptz not null default now(), primary key (bucket, path));
create table private.account_deletions (user_id uuid primary key, requested_at timestamptz not null default now());

create table public.appeals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade,
 case_id uuid not null unique, body text not null check (char_length(body) between 1 and 1000),
 created_at timestamptz not null default now(), result text check (result in ('upheld','reversed'))
);
create table public.notices (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade,
 type text not null check (type in ('decision','report_result','appeal_result','help')), kind text not null, subject_id uuid,
 case_id uuid, category text, decision text, created_at timestamptz not null default now(), read_at timestamptz
);
comment on table public.notices is 'Never says who reported, or that a report was made, to the person whose content was reviewed.';
create index notices_user on public.notices(user_id, created_at desc);

-- A report outlives the account that made it, without the name of the reporter.
alter table public.reports alter column reporter_id drop not null, drop constraint reports_reporter_id_fkey,
 add constraint reports_reporter_id_fkey foreign key (reporter_id) references public.profiles on delete set null,
 add column kind text not null default 'rider' check (kind in ('post','comment','rider','message')), add column subject_id uuid,
 add column category text not null default 'other' check (category in ('child_safety','self_harm','nonconsensual','violence','sexual','hate','harassment','dangerous_riding','scam','contact_info','other')),
 add column state text not null default 'open' check (state in ('open','closed'));
create index reports_subject on public.reports(kind, subject_id) where state = 'open';

-- ---------- append-only log ----------
create table private.audit_log (
 id bigint primary key, at timestamptz not null, actor uuid, actor_kind text not null check (actor_kind in ('admin','system','server')),
 action text not null, kind text, subject_id uuid, case_id uuid, detail jsonb not null, previous text not null, hash text not null unique
);
comment on table private.audit_log is 'Pseudonymous ids and outcomes, never content. Each row holds the hash of the row before it.';
create function private.audit_hash(e private.audit_log) returns text language sql stable set search_path = '' as $$
 select encode(sha256(convert_to(jsonb_build_array(e.id, extract(epoch from e.at), e.actor, e.actor_kind, e.action, e.kind, e.subject_id, e.case_id, e.detail, e.previous)::text, 'UTF8')), 'hex');
$$;
create function private.log(actor_kind text, action text, kind text, subject uuid, case_id uuid, detail jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare e private.audit_log; last private.audit_log;
begin
 perform pg_advisory_xact_lock(hashtextextended('snowmate_audit', 0));
 select * into last from private.audit_log order by id desc limit 1;
 e := row(coalesce(last.id, 0) + 1, clock_timestamp(), case when actor_kind = 'admin' then auth.uid() end, actor_kind, action, kind, subject, case_id,
  coalesce(detail, '{}'), coalesce(last.hash, ''), '');
 e.hash := private.audit_hash(e);
 insert into private.audit_log select e.*;
end$$;
create function private.no_change() returns trigger language plpgsql set search_path = '' as $$begin raise exception 'audit_log is append-only'; end$$;
create trigger audit_rows before update or delete on private.audit_log for each row execute function private.no_change();
create trigger audit_all before truncate on private.audit_log for each statement execute function private.no_change();
-- The first row that does not fit its hash or its predecessor. Null: intact.
create function private.audit_break() returns bigint language sql stable security definer set search_path = '' as $$
 select min(id) from (select l.id, l.hash = private.audit_hash(l) and l.previous = coalesce(lag(l.hash) over (order by l.id), '')
  and l.id = row_number() over (order by l.id) as fine from private.audit_log l) x where not fine;
$$;

-- ---------- helpers ----------
create function private.is_member(rider uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce(private.age_of(rider) >= 18, false) and not exists(select 1 from private.suspensions where user_id = rider);
$$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from private.admins where user_id = auth.uid());
$$;
create function private.can_view_post(target uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.posts p where p.id = target and (p.author_id = auth.uid() or
  (p.state in ('published','limited') and private.is_member(auth.uid()) and private.is_member(p.author_id) and not public.is_blocked(p.author_id))));
$$;
create function private.can_view_media(path text) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.post_media m where m.clean_path = path and private.can_view_post(m.post_id));
$$;
create function private.can_review_media(path text) returns boolean language sql stable security definer set search_path = '' as $$
 select private.is_admin() and exists(select 1 from private.review_access a join private.cases c on c.id = a.case_id
  join public.post_media m on c.kind = 'post' and m.post_id = c.subject_id
  where a.admin_id = auth.uid() and a.until > now() and c.state = 'open' and path in (m.clean_path, m.upload_path));
$$;
create function private.can_upload(path text) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.posts p where p.author_id = auth.uid() and p.state = 'draft'
  and path in (select p.author_id || '/' || p.id || '/' || n || '.jpg' from generate_series(0, 3) n));
$$;
-- Suspended riders also leave matching and chat.
create or replace function private.purpose_open(rider uuid, wanted public.match_purpose) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id = rider and discovery_enabled)
 and private.is_member(rider)
 and case wanted when 'dating' then exists(select 1 from public.dating_profiles where user_id = rider)
  else not exists(select 1 from public.user_preferences where user_id = rider and not buddy_enabled) end;
$$;
create or replace function private.can_send_message(conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.can_access_conversation(conversation) and not exists(select 1 from private.suspensions where user_id = auth.uid()) and (
  exists(select 1 from public.messages m where m.conversation_id = conversation)
  or exists(select 1 from public.conversations c join public.matches m on m.id = c.match_id
   where c.id = conversation and (m.first_speaker_id is null or m.first_speaker_id = auth.uid())));
$$;

-- ---------- cases ----------
create function private.open_case(subject_kind text, subject uuid, author uuid, reason text, origin text, appealed uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rule private.categories; found_case private.cases; result uuid;
begin
 select * into rule from private.categories where code = reason;
 if rule.code is null then select * into rule from private.categories where code = 'other'; end if;
 perform pg_advisory_xact_lock(hashtextextended(subject_kind || subject::text, 1));
 select * into found_case from private.cases where kind = subject_kind and subject_id = subject and state = 'open' for update;
 if found_case.id is not null then
  -- More reports can only make a case more urgent.
  update private.cases set category = case when rule.priority < priority then rule.code else category end,
   priority = least(priority, rule.priority), due_at = least(due_at, now() + make_interval(hours => rule.hours)) where id = found_case.id;
  return found_case.id;
 end if;
 insert into private.cases(kind, subject_id, author_id, category, priority, due_at, source, appeal_of)
 values (subject_kind, subject, author, rule.code, rule.priority, now() + make_interval(hours => rule.hours), origin, appealed) returning id into result;
 perform private.log('system', 'case_opened', subject_kind, subject, result, jsonb_build_object('category', rule.code, 'source', origin));
 return result;
end$$;
create function private.set_state(subject_kind text, subject uuid, wanted public.content_state, help boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if subject_kind = 'post' then
  update public.posts set state = wanted, show_help = help, published_at = case when wanted in ('published','limited') then coalesce(published_at, now()) else published_at end where id = subject;
 elsif subject_kind = 'comment' then
  update public.comments set state = wanted, show_help = help, published_at = case when wanted in ('published','limited') then coalesce(published_at, now()) else published_at end where id = subject;
 end if;
end$$;
create function private.close_reports(subject_kind text, subject uuid, outcome text) returns void language plpgsql security definer set search_path = '' as $$
begin
 with closed as (update public.reports set state = 'closed' where kind = subject_kind and subject_id = subject and state = 'open' returning reporter_id, category)
 insert into public.notices(user_id, type, kind, category, decision)
 select distinct on (reporter_id) reporter_id, 'report_result', subject_kind, category, case when outcome = 'keep' then 'no_action' when outcome = 'gone' then 'gone' else 'action' end
 from closed where reporter_id is not null;
end$$;

-- ---------- automatic check ----------
create function private.queue_check() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if tg_table_name = 'comments' and (select count(*) from public.comments where author_id = new.author_id and created_at > now() - interval '1 hour') > 30 then
  raise exception 'rate_limited';
 end if;
 insert into private.checks(kind, subject_id) values (case tg_table_name when 'comments' then 'comment' else 'post' end, new.id);
 return null;
end$$;
create trigger comment_checked after insert on public.comments for each row execute function private.queue_check();
create trigger post_checked after update of state on public.posts for each row when (old.state = 'draft' and new.state = 'checking') execute function private.queue_check();

create function public.submit_post(target uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
 select * into p from public.posts where id = target and author_id = auth.uid() for update;
 if p.id is null or p.state <> 'draft' then raise exception 'Post unavailable'; end if;
 if not private.is_member(auth.uid()) then raise exception 'not_allowed'; end if;
 if btrim(p.body) = '' and p.ride_card is null and not exists(select 1 from public.post_media where post_id = p.id) then raise exception 'empty_post'; end if;
 if (select count(*) from public.posts where author_id = p.author_id and submitted_at > now() - interval '1 hour') >= 10 then raise exception 'rate_limited'; end if;
 update public.posts set state = 'checking', submitted_at = now() where id = p.id;
end$$;
create function private.hold(subject_kind text, subject uuid, reason text) returns void language plpgsql security definer set search_path = '' as $$
declare author uuid; result uuid;
begin
 if subject_kind = 'post' then select author_id into author from public.posts where id = subject and state in ('checking','published','limited');
 else select author_id into author from public.comments where id = subject and state in ('checking','published','limited'); end if;
 if author is null then return; end if;
 perform private.set_state(subject_kind, subject, 'review', false);
 perform private.open_case(subject_kind, subject, author, reason, 'check');
 if reason = 'self_harm' then
  insert into public.notices(user_id, type, kind, subject_id, category) values (author, 'help', subject_kind, subject, reason);
 end if;
end$$;
-- No answer in time means a person decides. Nothing is ever published because a check did not finish.
create function private.expire_checks() returns integer language plpgsql security definer set search_path = '' as $$
declare c private.checks; n integer := 0;
begin
 update private.checks set state = 'queued', lease = null, lease_until = null where state = 'running' and lease_until < now() and attempts < 3;
 for c in update private.checks set state = 'failed', lease = null
  where (state = 'running' and lease_until < now()) or (state = 'queued' and created_at < now() - interval '10 minutes') returning * loop
  perform private.hold(c.kind, c.subject_id, 'check_failed'); n := n + 1;
 end loop;
 return n;
end$$;
create function public.claim_checks(batch integer default 5) returns table(id uuid, lease uuid, kind text, subject_id uuid, author_id uuid, body text, media jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
 perform private.expire_checks();
 return query
 with taken as (
  update private.checks set state = 'running', attempts = attempts + 1, lease = gen_random_uuid(), lease_until = now() + interval '60 seconds'
  where id in (select c.id from private.checks c where c.state = 'queued' order by c.created_at limit greatest(1, least(batch, 20)) for update skip locked) returning *)
 select t.id, t.lease, t.kind, t.subject_id, coalesce(p.author_id, k.author_id),
  coalesce(p.body, k.body), coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'path', m.upload_path, 'alt', m.alt) order by m.position) from public.post_media m where t.kind = 'post' and m.post_id = p.id), '[]')
 from taken t left join public.posts p on t.kind = 'post' and p.id = t.subject_id left join public.comments k on t.kind = 'comment' and k.id = t.subject_id;
end$$;
-- result: {"findings":[{"category","action","rule"}],"media":[{"id","path","width","height"}]}. Anything unclear goes to review.
create function public.finish_check(target uuid, held_lease uuid, result jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare c private.checks; f jsonb; m jsonb; worst text; outcome text := 'published'; rank smallint; author uuid;
begin
 select * into c from private.checks where id = target and state = 'running' and lease = held_lease for update;
 if c.id is null then return 'stale'; end if;
 update private.checks set state = 'done', lease = null where id = c.id;
 if jsonb_typeof(result) is distinct from 'object' or jsonb_typeof(result->'findings') is distinct from 'array' or jsonb_typeof(result->'media') is distinct from 'array' then
  result := '{"findings":[{"category":"check_failed","action":"review"}],"media":[]}';
 end if;
 if c.kind = 'post' then
  for m in select * from jsonb_array_elements(result->'media') loop
   update public.post_media set clean_path = m->>'path', width = (m->>'width')::integer, height = (m->>'height')::integer
   where id = (m->>'id')::uuid and post_id = c.subject_id and clean_path is null;
  end loop;
  -- The original may hold a position. It is not kept once a clean copy exists.
  insert into private.file_cleanup(bucket, path) select 'post-uploads', upload_path from public.post_media where post_id = c.subject_id and clean_path is not null on conflict do nothing;
  if exists(select 1 from public.post_media where post_id = c.subject_id and clean_path is null) then
   outcome := 'review'; worst := 'check_failed'; rank := 2;
  end if;
 end if;
 for f in select * from jsonb_array_elements(result->'findings') loop
  if f->>'action' is distinct from 'limit' or not exists(select 1 from private.categories where code = f->>'category') then
   if rank is null or outcome <> 'review' or coalesce((select priority from private.categories where code = f->>'category'), 2) < rank then
    worst := coalesce((select code from private.categories where code = f->>'category'), 'check_failed');
    rank := coalesce((select priority from private.categories where code = f->>'category'), 2);
   end if;
   outcome := 'review';
  elsif outcome = 'published' then outcome := 'limited'; worst := f->>'category';
  end if;
 end loop;
 if outcome = 'review' then perform private.hold(c.kind, c.subject_id, worst); return outcome; end if;
 if c.kind = 'post' then select author_id into author from public.posts where id = c.subject_id and state = 'checking';
 else select author_id into author from public.comments where id = c.subject_id and state = 'checking'; end if;
 if author is null then return 'gone'; end if;
 perform private.set_state(c.kind, c.subject_id, outcome::public.content_state, false);
 perform private.log('system', 'check_' || outcome, c.kind, c.subject_id, null, jsonb_build_object('category', worst));
 if outcome = 'limited' then
  -- A closed case, so that the author can appeal an automatic limit too.
  with made as (insert into private.cases(kind, subject_id, author_id, category, priority, due_at, source, state, decision, decided_at)
   select c.kind, c.subject_id, author, code, priority, now(), 'check', 'closed', 'limit', now() from private.categories where code = worst returning id)
  insert into public.notices(user_id, type, kind, subject_id, case_id, category, decision) select author, 'decision', c.kind, c.subject_id, id, worst, 'limit' from made;
 end if;
 return outcome;
end$$;

-- ---------- reports, appeals ----------
create function private.prepare_report() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.kind = 'rider' then new.subject_id := new.target_id; end if;
 if new.subject_id is null then raise exception 'Invalid report'; end if;
 -- A repeated report adds nothing and gets no error.
 if exists(select 1 from public.reports where reporter_id = new.reporter_id and kind = new.kind and subject_id = new.subject_id and state = 'open') then return null; end if;
 if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 30 then raise exception 'rate_limited'; end if;
 return new;
end$$;
create trigger report_prepared before insert on public.reports for each row execute function private.prepare_report();
create function private.report_opens_case() returns trigger language plpgsql security definer set search_path = '' as $$
declare reviewed boolean;
begin
 perform private.open_case(new.kind, new.subject_id, new.target_id, new.category, 'report');
 -- Hidden first and reviewed after, for the two categories where waiting does the most harm. Not twice: a person already looked.
 reviewed := exists(select 1 from private.cases where kind = new.kind and subject_id = new.subject_id and decision in ('keep','limit') and decided_by is not null);
 if new.category in ('child_safety','nonconsensual') and new.kind in ('post','comment') and not reviewed then
  perform private.set_state(new.kind, new.subject_id, 'review', false);
 end if;
 return null;
end$$;
create trigger report_opened after insert on public.reports for each row execute function private.report_opens_case();
create function public.file_report(subject_kind text, subject uuid, reason_category text, note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare author uuid; me uuid := auth.uid();
begin
 if me is null then raise exception 'Authentication required'; end if;
 if subject_kind = 'post' then select author_id into author from public.posts where id = subject and state in ('published','limited') and private.can_view_post(id);
 elsif subject_kind = 'comment' then select author_id into author from public.comments k where id = subject and state in ('published','limited') and private.can_view_post(post_id) and not public.is_blocked(author_id);
 elsif subject_kind = 'message' then select sender_id into author from public.messages where id = subject and public.can_access_conversation(conversation_id);
 end if;
 if author is null or author = me then raise exception 'Report unavailable'; end if;
 insert into public.reports(reporter_id, target_id, reason, kind, subject_id, category)
 values (me, author, coalesce(nullif(btrim(note), ''), reason_category), subject_kind, subject, reason_category);
end$$;
create function public.appeal_decision(target_case uuid, explanation text) returns void language plpgsql security definer set search_path = '' as $$
declare c private.cases;
begin
 select * into c from private.cases where id = target_case and author_id = auth.uid() and state = 'closed' and decision in ('limit','remove','suspend') and source <> 'appeal' for update;
 if c.id is null or c.decided_at < now() - interval '180 days' or exists(select 1 from public.appeals where case_id = c.id)
  or (c.kind = 'message') then raise exception 'Appeal unavailable'; end if;
 insert into public.appeals(user_id, case_id, body) values (auth.uid(), c.id, explanation);
 perform private.open_case(c.kind, c.subject_id, c.author_id, c.category, 'appeal', c.id);
 -- An open report on the same subject keeps its case; it now carries the appeal as well.
 update private.cases set appeal_of = c.id, source = 'appeal' where kind = c.kind and subject_id = c.subject_id and state = 'open';
end$$;

-- ---------- administration ----------
create function public.am_admin() returns boolean language sql stable security definer set search_path = '' as $$select private.is_admin()$$;
create function private.require_admin() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not private.is_admin() then raise exception 'not_allowed' using errcode = 'insufficient_privilege'; end if; end$$;
create function public.admin_queue() returns table(id uuid, kind text, category text, priority smallint, source text, opened_at timestamptz, due_at timestamptz, overdue boolean, reports bigint, mine boolean, taken boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
 perform private.require_admin(); perform private.expire_checks();
 perform private.log('admin', 'queue_viewed', null, null, null);
 return query select c.id, c.kind, c.category, c.priority, c.source, c.opened_at, c.due_at, c.due_at < now(),
  (select count(*) from public.reports r where r.kind = c.kind and r.subject_id = c.subject_id and r.state = 'open'), coalesce(c.assigned_to = auth.uid(), false), c.assigned_to is not null
 from private.cases c where c.state = 'open' order by c.priority, c.due_at, c.id limit 200;
end$$;
-- Shows what is needed to decide. The reporter is never named.
create function public.admin_open_case(target uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c private.cases; content jsonb;
begin
 perform private.require_admin();
 select * into c from private.cases where id = target and state = 'open' for update;
 if c.id is null then raise exception 'Case unavailable'; end if;
 update private.cases set assigned_to = auth.uid() where id = c.id;
 insert into private.review_access values (c.id, auth.uid(), now() + interval '1 hour') on conflict (case_id, admin_id) do update set until = excluded.until;
 perform private.log('admin', 'case_viewed', c.kind, c.subject_id, c.id);
 content := case c.kind
  when 'post' then (select jsonb_build_object('body', body, 'state', state, 'tags', tags, 'ride_card', ride_card, 'media', coalesce((select jsonb_agg(jsonb_build_object('bucket', case when clean_path is null then 'post-uploads' else 'post-media' end, 'path', coalesce(clean_path, upload_path), 'clean', clean_path is not null, 'alt', alt) order by position) from public.post_media where post_id = p.id), '[]')) from public.posts p where id = c.subject_id)
  when 'comment' then (select jsonb_build_object('body', body, 'state', state) from public.comments where id = c.subject_id)
  when 'message' then (select jsonb_build_object('body', body) from public.messages where id = c.subject_id)
  else (select jsonb_build_object('body', display_name || E'\n' || bio, 'suspended', exists(select 1 from private.suspensions where user_id = c.subject_id)) from public.profiles where id = c.subject_id) end;
 return jsonb_build_object('id', c.id, 'kind', c.kind, 'category', c.category, 'priority', c.priority, 'source', c.source, 'due_at', c.due_at, 'content', content,
  'appeal', (select body from public.appeals where case_id = c.appeal_of),
  'reports', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'reason', reason)) from public.reports where kind = c.kind and subject_id = c.subject_id and state = 'open'), '[]'),
  'history', coalesce((select jsonb_agg(jsonb_build_object('decision', decision, 'category', category, 'at', decided_at) order by decided_at) from private.cases where author_id = c.author_id and state = 'closed' and decision not in ('keep','gone')), '[]'));
end$$;
create function public.admin_decide(target uuid, outcome text, reason text, internal_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare c private.cases; me uuid := auth.uid(); appealed private.cases;
begin
 perform private.require_admin();
 select * into c from private.cases where id = target and state = 'open' for update;
 if c.id is null then raise exception 'Case unavailable'; end if;
 if not exists(select 1 from private.review_access where case_id = c.id and admin_id = me and until > now()) then raise exception 'open_case_first'; end if;
 if not exists(select 1 from private.categories where code = reason) then raise exception 'Invalid category'; end if;
 if outcome is null or not (outcome = any(case c.kind when 'rider' then array['keep','suspend'] when 'message' then array['keep','remove','suspend'] else array['keep','limit','remove','suspend'] end)) then raise exception 'Invalid decision'; end if;
 select * into appealed from private.cases where id = c.appeal_of;
 -- Nobody decides about themselves, a report they made, or an appeal against their own decision.
 if c.author_id = me or appealed.decided_by = me or exists(select 1 from public.reports where kind = c.kind and subject_id = c.subject_id and reporter_id = me) then raise exception 'conflict_of_interest'; end if;
 update private.cases set state = 'closed', decision = outcome, category = reason, decided_by = me, decided_at = now(), note = coalesce(internal_note, '') where id = c.id;
 if c.kind = 'message' and outcome <> 'keep' then delete from public.messages where id = c.subject_id; end if;
 perform private.set_state(c.kind, c.subject_id, (case outcome when 'keep' then 'published' when 'limit' then 'limited' else 'removed' end)::public.content_state, reason = 'self_harm' and outcome in ('keep','limit'));
 if outcome = 'suspend' and c.author_id is not null then
  insert into private.suspensions(user_id, case_id) values (c.author_id, c.id) on conflict (user_id) do nothing;
 elsif c.appeal_of is not null and appealed.decision = 'suspend' then
  delete from private.suspensions where user_id = c.author_id and case_id = appealed.id;
 end if;
 if c.author_id is not null then
  if c.appeal_of is not null then
   update public.appeals set result = case when outcome = 'keep' then 'reversed' else 'upheld' end where case_id = c.appeal_of;
  end if;
  insert into public.notices(user_id, type, kind, subject_id, case_id, category, decision)
  values (c.author_id, case when c.appeal_of is null then 'decision' else 'appeal_result' end, c.kind, case when c.kind in ('post','comment') then c.subject_id end, c.id, reason, outcome);
 end if;
 perform private.close_reports(c.kind, c.subject_id, outcome);
 perform private.log('admin', 'case_decided', c.kind, c.subject_id, c.id, jsonb_build_object('decision', outcome, 'category', reason, 'before', c.category, 'overdue', c.due_at < now()));
end$$;
create function public.admin_log(batch integer default 100) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
 perform private.require_admin(); perform private.log('admin', 'log_viewed', null, null, null);
 return jsonb_build_object('broken_at', private.audit_break(), 'entries', (select jsonb_agg(to_jsonb(x) - 'previous' order by x.id desc) from (select * from private.audit_log order by id desc limit greatest(1, least(batch, 500))) x));
end$$;
create function public.set_admin(target uuid, granted boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
 if granted then insert into private.admins(user_id) values (target) on conflict do nothing; else delete from private.admins where user_id = target; end if;
 perform private.log('server', case when granted then 'admin_granted' else 'admin_revoked' end, 'rider', target, null);
end$$;

-- ---------- clean-up when content goes away ----------
create function private.content_gone() returns trigger language plpgsql security definer set search_path = '' as $$
declare subject_kind text := tg_argv[0]; c private.cases;
begin
 delete from private.checks where kind = subject_kind and subject_id = old.id;
 for c in update private.cases set state = 'closed', decision = 'gone', decided_at = now() where kind = subject_kind and subject_id = old.id and state = 'open' returning * loop
  perform private.log('system', 'case_closed_content_gone', c.kind, c.subject_id, c.id, jsonb_build_object('category', c.category));
 end loop;
 perform private.close_reports(subject_kind, old.id, 'gone');
 return null;
end$$;
create trigger post_gone after delete on public.posts for each row execute function private.content_gone('post');
create trigger comment_gone after delete on public.comments for each row execute function private.content_gone('comment');
create trigger rider_gone after delete on public.profiles for each row execute function private.content_gone('rider');
create trigger message_gone after delete on public.messages for each row execute function private.content_gone('message');
create function private.media_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into private.file_cleanup(bucket, path) values ('post-uploads', old.upload_path) on conflict do nothing;
 if old.clean_path is not null then insert into private.file_cleanup(bucket, path) values ('post-media', old.clean_path) on conflict do nothing; end if;
 return null;
end$$;
create trigger media_files_gone after delete on public.post_media for each row execute function private.media_gone();
create function private.block_unfollows() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 delete from public.follows where (follower_id = new.blocker_id and followee_id = new.blocked_id) or (follower_id = new.blocked_id and followee_id = new.blocker_id);
 return null;
end$$;
create trigger block_ends_follow after insert on public.blocks for each row execute function private.block_unfollows();

create function public.claim_file_cleanup(batch integer default 100) returns table(bucket text, path text) language sql stable security definer set search_path = '' as $$
 select bucket, path from private.file_cleanup order by created_at limit batch;
$$;
create function public.finish_file_cleanup(done_bucket text, done_paths text[]) returns void language sql security definer set search_path = '' as $$
 delete from private.file_cleanup where bucket = done_bucket and path = any(done_paths);
$$;

-- ---------- account: export and deletion ----------
create function public.delete_my_account(confirmation text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'Authentication required'; end if;
 if confirmation is distinct from 'DELETE' then raise exception 'not_confirmed'; end if;
 insert into private.account_deletions(user_id) values (me) on conflict do nothing;
 -- Gone for everyone at once. The server then removes the files and the sign-in.
 delete from public.profiles where id = me;
 delete from private.admins where user_id = me;
 perform private.log('system', 'account_deletion_requested', 'rider', me, null);
end$$;
create function private.no_return() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if exists(select 1 from private.account_deletions where user_id = new.id) then raise exception 'account_deleted'; end if;
 return new;
end$$;
create trigger profile_not_deleted before insert on public.profiles for each row execute function private.no_return();
create function public.pending_account_deletions() returns table(user_id uuid) language sql stable security definer set search_path = '' as $$
 select user_id from private.account_deletions order by requested_at limit 20;
$$;
create function public.finish_account_deletion(target uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
 if exists(select 1 from auth.users where id = target) then raise exception 'sign-in still exists'; end if;
 delete from private.account_deletions where user_id = target;
 perform private.log('system', 'account_deleted', 'rider', target, null);
end$$;
create function public.export_my_data() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'Authentication required'; end if;
 return jsonb_build_object('format', 'snowmate.export.v1', 'created_at', now(),
  'profile', (select to_jsonb(x) from public.profiles x where id = me),
  'private', (select to_jsonb(x) from public.rider_private x where user_id = me),
  'preferences', (select to_jsonb(x) from public.user_preferences x where user_id = me),
  'dating', (select to_jsonb(x) from public.dating_profiles x where user_id = me),
  'swipes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.swipe_actions x where actor_id = me),
  'recommendations_shown', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.recommendation_impressions x where viewer_id = me),
  'matches', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.matches x where me in (user_a, user_b)),
  'messages_sent', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.messages x where sender_id = me),
  'blocks', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.blocks x where blocker_id = me),
  'reports_made', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'category', category, 'reason', reason, 'state', state, 'created_at', created_at)), '[]') from public.reports where reporter_id = me),
  'posts', (select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('media', (select coalesce(jsonb_agg(jsonb_build_object('path', coalesce(clean_path, upload_path), 'bucket', case when clean_path is null then 'post-uploads' else 'post-media' end, 'alt', alt)), '[]') from public.post_media where post_id = x.id))), '[]') from public.posts x where author_id = me),
  'comments', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.comments x where author_id = me),
  'likes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.post_likes x where user_id = me),
  'saved', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.post_saves x where user_id = me),
  'hidden', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.hidden_posts x where user_id = me),
  'following', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.follows x where follower_id = me),
  'circles', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.circle_members x where user_id = me),
  'motion_sessions', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.motion_sessions x where owner_id = me),
  'appeals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.appeals x where user_id = me),
  'notices', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.notices x where user_id = me));
end$$;

-- ---------- feeds ----------
-- Ranking uses declared interests and age of the post. Like counts are shown but never ranked by.
create function public.community_feed(feed text default 'recommended', latest boolean default false, only_circle text default null, only_post uuid default null, skip integer default 0, batch integer default 20)
returns table(id uuid, author_id uuid, author_name text, author_level public.riding_level, body text, circle text, resort text, region_code text, tags text[], ride_card jsonb,
 state public.content_state, show_help boolean, created_at timestamptz, published_at timestamptz, media jsonb, likes bigint, comments bigint, liked boolean, saved boolean, following boolean, reasons jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := auth.uid(); home text; near text[]; favorites text[]; personal boolean; mine text[];
begin
 if me is null then raise exception 'Authentication required'; end if;
 if feed is null or feed not in ('recommended','nearby','following','circle','saved','mine','post') then raise exception 'Invalid feed'; end if;
 select p.home_region, coalesce(u.search_regions, '{}') || p.home_region, coalesce(u.favorite_resorts, '{}'), coalesce(u.personalization, true)
  into home, near, favorites, personal from public.profiles p left join public.user_preferences u on u.user_id = p.id where p.id = me;
 mine := array(select m.circle from public.circle_members m where m.user_id = me);
 return query
 with pool as (
  select p.*, r.name resort, r.region_code region_code, a.display_name, a.level,
   exists(select 1 from public.follows f where f.follower_id = me and f.followee_id = p.author_id) following,
   (select count(*) from public.posts o where o.author_id = p.author_id and o.state = 'published') < 3 as new_author
  from public.posts p join public.profiles a on a.id = p.author_id left join public.resorts r on r.id = p.resort_id
  where case feed when 'mine' then p.author_id = me when 'post' then p.id = only_post and private.can_view_post(p.id)
   else p.state in ('published','limited') and private.can_view_post(p.id) and not exists(select 1 from public.hidden_posts h where h.user_id = me and h.post_id = p.id) end
  and case feed when 'recommended' then p.state = 'published' and p.author_id <> me and p.published_at > now() - interval '30 days'
   when 'nearby' then p.state = 'published' and r.region_code = any(near)
   when 'following' then exists(select 1 from public.follows f where f.follower_id = me and f.followee_id = p.author_id)
   when 'circle' then p.state = 'published' and p.circle = only_circle
   when 'saved' then exists(select 1 from public.post_saves s where s.user_id = me and s.post_id = p.id) else true end
 ), scored as (
  select pool.*, coalesce(0.25 * (circle = any(mine))::integer, 0) + 0.2 * following::integer + coalesce(0.15 * (resort = any(favorites))::integer, 0)
   + coalesce(0.1 * (region_code = home)::integer, 0) + 0.1 * new_author::integer + 0.2 * exp(-extract(epoch from now() - published_at) / 259200.0) as score from pool
 ), spread as (
  -- Several posts by one author make room for others.
  select scored.*, score - 0.12 * (row_number() over (partition by author_id order by score desc, published_at desc) - 1) as place from scored
 ), page as (
  select * from spread order by case when latest or not personal or feed not in ('recommended','nearby','following','circle') then 0 else place end desc, coalesce(published_at, created_at) desc, id
  offset greatest(0, skip) limit greatest(1, least(batch, 50))
 )
 select p.id, p.author_id, p.display_name, p.level, p.body, p.circle, p.resort, p.region_code, p.tags, p.ride_card, p.state, p.show_help, p.created_at, p.published_at,
  coalesce((select jsonb_agg(jsonb_build_object('path', m.clean_path, 'width', m.width, 'height', m.height, 'alt', m.alt) order by m.position) from public.post_media m where m.post_id = p.id and m.clean_path is not null), '[]'),
  (select count(*) from public.post_likes l where l.post_id = p.id),
  (select count(*) from public.comments k where k.post_id = p.id and k.state in ('published','limited') and private.is_member(k.author_id) and not public.is_blocked(k.author_id)),
  exists(select 1 from public.post_likes l where l.post_id = p.id and l.user_id = me), exists(select 1 from public.post_saves s where s.post_id = p.id and s.user_id = me), p.following,
  case when feed <> 'recommended' then '[]'::jsonb when latest then '[{"code":"latest"}]' when not personal then '[{"code":"not_personalized"}]' else
   (case when p.circle = any(mine) then jsonb_build_array(jsonb_build_object('code','circle','value',p.circle)) else '[]' end)
   || (case when p.following then '[{"code":"following"}]'::jsonb else '[]' end)
   || (case when p.resort = any(favorites) then jsonb_build_array(jsonb_build_object('code','resort','value',p.resort)) when p.region_code = home then '[{"code":"region"}]' else '[]' end)
   || (case when p.new_author then '[{"code":"new_author"}]'::jsonb else '[]' end) || '[{"code":"recent"}]' end
 from page p order by case when latest or not personal or feed not in ('recommended','nearby','following','circle') then 0 else p.place end desc, coalesce(p.published_at, p.created_at) desc, p.id;
end$$;
create function public.post_comments(target uuid) returns table(id uuid, author_id uuid, author_name text, body text, state public.content_state, show_help boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select k.id, k.author_id, p.display_name, k.body, k.state, k.show_help, k.created_at from public.comments k join public.profiles p on p.id = k.author_id
 where k.post_id = target and private.can_view_post(target) and (k.author_id = auth.uid() or
  (k.state in ('published','limited') and private.is_member(k.author_id) and not public.is_blocked(k.author_id))) order by k.created_at, k.id limit 200;
$$;

-- ---------- RLS ----------
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_saves enable row level security;
alter table public.hidden_posts enable row level security;
alter table public.follows enable row level security;
alter table public.appeals enable row level security;
alter table public.notices enable row level security;
create policy circle_read on public.circles for select to authenticated using (true);
create policy circle_member_owner on public.circle_members for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy post_read on public.posts for select to authenticated using (author_id = auth.uid() or private.can_view_post(id));
create policy post_create on public.posts for insert to authenticated with check (author_id = auth.uid() and private.is_member(auth.uid()));
create policy post_edit_draft on public.posts for update to authenticated using (author_id = auth.uid() and state = 'draft') with check (author_id = auth.uid() and state = 'draft');
create policy post_delete on public.posts for delete to authenticated using (author_id = auth.uid());
create policy media_read on public.post_media for select to authenticated using (exists(select 1 from public.posts p where p.id = post_id and (p.author_id = auth.uid() or clean_path is not null)));
create policy media_add on public.post_media for insert to authenticated with check (private.can_upload(upload_path) and upload_path = auth.uid() || '/' || post_id || '/' || position || '.jpg');
create policy media_delete on public.post_media for delete to authenticated using (private.can_upload(upload_path));
create policy comment_read on public.comments for select to authenticated using (author_id = auth.uid() or (state in ('published','limited') and private.can_view_post(post_id) and private.is_member(author_id) and not public.is_blocked(author_id)));
create policy comment_create on public.comments for insert to authenticated with check (author_id = auth.uid() and private.is_member(auth.uid()) and private.can_view_post(post_id)
 and exists(select 1 from public.posts p where p.id = post_id and p.state in ('published','limited')));
create policy comment_delete on public.comments for delete to authenticated using (author_id = auth.uid());
create policy like_read on public.post_likes for select to authenticated using (user_id = auth.uid());
create policy like_add on public.post_likes for insert to authenticated with check (user_id = auth.uid() and private.is_member(auth.uid()) and private.can_view_post(post_id));
create policy like_remove on public.post_likes for delete to authenticated using (user_id = auth.uid());
create policy save_read on public.post_saves for select to authenticated using (user_id = auth.uid());
create policy save_add on public.post_saves for insert to authenticated with check (user_id = auth.uid() and private.can_view_post(post_id));
create policy save_remove on public.post_saves for delete to authenticated using (user_id = auth.uid());
create policy hide_read on public.hidden_posts for select to authenticated using (user_id = auth.uid());
create policy hide_add on public.hidden_posts for insert to authenticated with check (user_id = auth.uid() and private.can_view_post(post_id));
create policy hide_remove on public.hidden_posts for delete to authenticated using (user_id = auth.uid());
create policy follow_read on public.follows for select to authenticated using (follower_id = auth.uid());
create policy follow_add on public.follows for insert to authenticated with check (follower_id = auth.uid() and private.is_member(auth.uid()) and private.is_member(followee_id) and not public.is_blocked(followee_id));
create policy follow_remove on public.follows for delete to authenticated using (follower_id = auth.uid());
create policy appeal_read on public.appeals for select to authenticated using (user_id = auth.uid());
create policy notice_read on public.notices for select to authenticated using (user_id = auth.uid());
create policy notice_mark on public.notices for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.circles, public.circle_members, public.posts, public.post_media, public.comments, public.post_likes, public.post_saves, public.hidden_posts,
 public.follows, public.appeals, public.notices from public, anon, authenticated;
grant select on public.circles, public.circle_members, public.posts, public.post_media, public.comments, public.post_likes, public.post_saves, public.hidden_posts,
 public.follows, public.appeals, public.notices to authenticated;
grant delete on public.circle_members, public.posts, public.post_media, public.comments, public.post_likes, public.post_saves, public.hidden_posts, public.follows to authenticated;
grant insert (circle, user_id) on public.circle_members to authenticated;
grant insert (id, author_id, body, resort_id, circle, tags, ride_card), update (body, resort_id, circle, tags, ride_card) on public.posts to authenticated;
grant insert (post_id, position, alt, upload_path) on public.post_media to authenticated;
grant insert (post_id, author_id, body) on public.comments to authenticated;
grant insert (post_id, user_id) on public.post_likes, public.post_saves, public.hidden_posts to authenticated;
grant insert (follower_id, followee_id) on public.follows to authenticated;
grant update (read_at) on public.notices to authenticated;
grant insert (category) on public.reports to authenticated;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_view_rider(uuid), private.can_view_photo(text), private.can_send_message(uuid), private.is_member(uuid), private.can_view_post(uuid),
 private.can_view_media(text), private.can_review_media(text), private.can_upload(text), private.valid_ride_card(jsonb) to authenticated;
grant usage on schema private to service_role;
grant execute on function private.valid_ride_card(jsonb) to service_role;
revoke all on function public.submit_post(uuid), public.file_report(text, uuid, text, text), public.appeal_decision(uuid, text), public.am_admin(), public.admin_queue(), public.admin_open_case(uuid),
 public.admin_decide(uuid, text, text, text), public.admin_log(integer), public.delete_my_account(text), public.export_my_data(), public.community_feed(text, boolean, text, uuid, integer, integer), public.post_comments(uuid),
 public.claim_checks(integer), public.finish_check(uuid, uuid, jsonb), public.set_admin(uuid, boolean), public.claim_file_cleanup(integer), public.finish_file_cleanup(text, text[]),
 public.pending_account_deletions(), public.finish_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.submit_post(uuid), public.file_report(text, uuid, text, text), public.appeal_decision(uuid, text), public.am_admin(), public.admin_queue(), public.admin_open_case(uuid),
 public.admin_decide(uuid, text, text, text), public.admin_log(integer), public.delete_my_account(text), public.export_my_data(), public.community_feed(text, boolean, text, uuid, integer, integer), public.post_comments(uuid) to authenticated;
-- The moderation service only. Its key never leaves the server.
grant execute on function public.claim_checks(integer), public.finish_check(uuid, uuid, jsonb), public.set_admin(uuid, boolean), public.claim_file_cleanup(integer), public.finish_file_cleanup(text, text[]),
 public.pending_account_deletions(), public.finish_account_deletion(uuid) to service_role;

-- ---------- files ----------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
 ('post-uploads', 'post-uploads', false, 8388608, array['image/jpeg']), ('post-media', 'post-media', false, 8388608, array['image/jpeg']) on conflict (id) do nothing;
create policy post_upload_read on storage.objects for select to authenticated using (bucket_id = 'post-uploads' and ((storage.foldername(name))[1] = auth.uid()::text or private.can_review_media(name)));
create policy post_upload_add on storage.objects for insert to authenticated with check (bucket_id = 'post-uploads' and private.can_upload(name));
create policy post_media_read on storage.objects for select to authenticated using (bucket_id = 'post-media' and (private.can_view_media(name) or private.can_review_media(name)));
drop policy rider_photo_add on storage.objects;
create policy rider_photo_add on storage.objects for insert to authenticated
 with check (bucket_id = 'rider-photos' and (storage.foldername(name))[1] = auth.uid()::text and exists(select 1 from public.profiles where id = auth.uid()));
commit;
