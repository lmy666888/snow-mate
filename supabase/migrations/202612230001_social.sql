-- M1.3 Social: two purposes, adult gate, coarse regions, recommendations, first speaker, photos, realtime.
-- Local stack only. Never apply to a hosted project without owner approval.
begin;
-- Helpers that take another rider's id live outside the schemas served by the API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.match_purpose as enum ('buddy', 'dating');

create table public.regions (
 code text primary key check (code ~ '^[A-Z]{2}-[A-Z]{2,3}$'),
 name text not null, country_code char(2) not null
);
comment on table public.regions is 'The finest location Snowmate stores: a state or province. No coordinates, city or distance.';
insert into public.regions(code, name, country_code) values
 ('US-VT','Vermont','US'),('US-NH','New Hampshire','US'),('US-NY','New York','US'),('US-CO','Colorado','US'),
 ('US-UT','Utah','US'),('US-CA','California','US'),('US-WA','Washington','US'),
 ('CA-BC','British Columbia','CA'),('CA-AB','Alberta','CA'),('CA-ON','Ontario','CA'),('CA-QC','Quebec','CA'),
 ('CN-BJ','Beijing','CN'),('CN-HE','Hebei','CN'),('CN-JL','Jilin','CN'),('CN-HL','Heilongjiang','CN'),
 ('CN-XJ','Xinjiang','CN'),('CN-SC','Sichuan','CN');

alter table public.profiles
 add constraint profiles_home_region_fkey foreign key (home_region) references public.regions(code),
 add column photo_path text,
 add constraint profiles_photo_owner check (photo_path is null or photo_path like id::text || '/%');

-- Birth date is self-declared. It is not age verification.
create table public.rider_private (
 user_id uuid primary key references public.profiles on delete cascade,
 birth_date date not null,
 age_source text not null default 'self_declared' check (age_source = 'self_declared'),
 declared_at timestamptz not null default now()
);
comment on table public.rider_private is 'Owner-only. Age is self-declared and never verified.';
create function private.require_adult() returns trigger language plpgsql set search_path = '' as $$
begin
 if new.birth_date > current_date - interval '18 years' or new.birth_date < current_date - interval '101 years' then
  raise exception 'adult_required' using errcode = 'check_violation';
 end if;
 return new;
end$$;
create trigger rider_adult before insert or update on public.rider_private for each row execute function private.require_adult();

alter table public.user_preferences
 add column languages text[] not null default '{}' check (languages <@ array['en','zh','fr','es','ja','ko','de']),
 add column available_days date[] not null default '{}' check (cardinality(available_days) <= 60),
 add column active_times text[] not null default '{}' check (active_times <@ array['morning','afternoon','evening']),
 add column search_regions text[] not null default '{}' check (cardinality(search_regions) <= 20),
 add column max_level_gap smallint not null default 3 check (max_level_gap between 0 and 3),
 add column buddy_enabled boolean not null default true,
 add column personalization boolean not null default true,
 add constraint preference_sizes check (cardinality(riding_styles) <= 10 and cardinality(favorite_resorts) <= 10);
comment on column public.user_preferences.search_regions is 'Empty means the whole home country.';

-- Sensitive. A row exists only while the rider opts in; deleting it removes every trace of dating use.
create table public.dating_profiles (
 user_id uuid primary key references public.profiles on delete cascade,
 gender text not null check (gender in ('woman','man','nonbinary')),
 seeking text[] not null check (cardinality(seeking) between 1 and 3 and seeking <@ array['woman','man','nonbinary']),
 age_min smallint not null default 18 check (age_min >= 18),
 age_max smallint not null default 100 check (age_max <= 100),
 consent_version text not null check (consent_version = '2026-12'),
 consented_at timestamptz not null default now(),
 check (age_min <= age_max)
);
comment on table public.dating_profiles is 'Sensitive, owner-only. Never joined into a readable view.';

alter table public.swipe_actions add column purpose public.match_purpose not null default 'buddy',
 drop constraint swipe_actions_actor_id_target_id_key,
 add constraint swipe_once_per_purpose unique (actor_id, target_id, purpose);
alter table public.matches add column purpose public.match_purpose not null default 'buddy',
 add column first_speaker_id uuid references public.profiles on delete set null,
 drop constraint matches_user_a_user_b_key,
 add constraint match_once_per_purpose unique (user_a, user_b, purpose),
 add constraint first_speaker_in_match check (first_speaker_id is null or first_speaker_id in (user_a, user_b));

create table public.recommendation_impressions (
 viewer_id uuid not null references public.profiles on delete cascade,
 rider_id uuid not null references public.profiles on delete cascade,
 purpose public.match_purpose not null, slot text not null check (slot in ('ranked','explore','new')),
 reasons jsonb not null, shown_at timestamptz not null default now(),
 primary key (viewer_id, rider_id, purpose), check (viewer_id <> rider_id)
);
create index impressions_rider on public.recommendation_impressions(rider_id);
-- Counts only, without viewers. Server-side limit on over-exposure; never shown to anyone as a score.
create table public.rider_exposure (
 rider_id uuid not null references public.profiles on delete cascade,
 day date not null default current_date, shown integer not null default 0, primary key (rider_id, day)
);

-- ---------- helpers ----------
create function private.age_of(rider uuid) returns integer language sql stable security definer set search_path = '' as $$
 select extract(year from age(current_date, birth_date))::integer from public.rider_private where user_id = rider;
$$;
create function private.purpose_open(rider uuid, wanted public.match_purpose) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id = rider and discovery_enabled)
 and coalesce(private.age_of(rider) >= 18, false)
 and case wanted when 'dating' then exists(select 1 from public.dating_profiles where user_id = rider)
  else not exists(select 1 from public.user_preferences where user_id = rider and not buddy_enabled) end;
$$;
create function private.dating_compatible(one uuid, two uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.dating_profiles a, public.dating_profiles b
 where a.user_id = one and b.user_id = two and a.gender = any(b.seeking) and b.gender = any(a.seeking)
 and private.age_of(two) between a.age_min and a.age_max and private.age_of(one) between b.age_min and b.age_max);
$$;
-- Visible: a match, or someone the server already recommended to this viewer and who is still discoverable.
create function private.can_view_rider(rider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select not public.is_blocked(rider) and (
  exists(select 1 from public.matches m where (m.user_a = auth.uid() and m.user_b = rider) or (m.user_b = auth.uid() and m.user_a = rider))
  or exists(select 1 from public.recommendation_impressions i where i.viewer_id = auth.uid() and i.rider_id = rider and private.purpose_open(rider, i.purpose)));
$$;
create function private.can_view_photo(folder text) returns boolean
language sql stable security definer set search_path = '' as $$
 select case when folder ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  then folder::uuid = auth.uid() or private.can_view_rider(folder::uuid) else false end;
$$;
create function private.can_send_message(conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.can_access_conversation(conversation) and (
  exists(select 1 from public.messages m where m.conversation_id = conversation)
  or exists(select 1 from public.conversations c join public.matches m on m.id = c.match_id
   where c.id = conversation and (m.first_speaker_id is null or m.first_speaker_id = auth.uid())));
$$;

-- ---------- rule score; ml/recommender/rules.py must return the same numbers ----------
create function private.shared(a text[], b text[]) returns text[] language sql immutable set search_path = '' as $$
 select coalesce(array_agg(x order by x), '{}') from (select unnest(a) intersect select unnest(b)) s(x);
$$;
create function private.level_gap(a public.riding_level, b public.riding_level) returns integer language sql immutable set search_path = '' as $$
 select abs(array_position(enum_range(null::public.riding_level), a) - array_position(enum_range(null::public.riding_level), b));
$$;
-- How much A may like B, 0 to 1. An empty list on A's side is neutral (0.5). Only declared riding facts.
create function private.rule_score(
 a_level public.riding_level, b_level public.riding_level, a_stance public.riding_stance, b_stance public.riding_stance,
 a_styles text[], b_styles text[], a_resorts text[], b_resorts text[], shared_days integer,
 a_languages text[], b_languages text[], a_times text[], b_times text[], history double precision
) returns double precision language sql immutable set search_path = '' as $$
 select 0.25 * (1 - private.level_gap(a_level, b_level) / 3.0::double precision)
 + 0.05 * (case when a_stance = b_stance then 1 else 0.5 end)
 + 0.15 * (case when cardinality(a_styles) = 0 then 0.5 else cardinality(private.shared(a_styles, b_styles))::double precision / cardinality(a_styles) end)
 + 0.20 * (case when cardinality(a_resorts) = 0 then 0.5 else least(1, cardinality(private.shared(a_resorts, b_resorts))::double precision / least(cardinality(a_resorts), 2)) end)
 + 0.15 * least(1, shared_days / 3.0::double precision)
 + 0.10 * (case when cardinality(a_languages) = 0 then 0.5 when cardinality(private.shared(a_languages, b_languages)) > 0 then 1 else 0 end)
 + 0.05 * (case when cardinality(a_times) = 0 then 0.5 else cardinality(private.shared(a_times, b_times))::double precision / cardinality(a_times) end)
 + 0.05 * history;
$$;
create function private.harmonic(x double precision, y double precision) returns double precision language sql immutable set search_path = '' as $$
 select case when x + y = 0 then 0 else 2 * x * y / (x + y) end;
$$;
-- Similarity to riders this person liked before. Neutral when personalization is off or there are under 5 likes.
create function private.history_affinity(rider uuid, candidate_level public.riding_level, candidate_styles text[]) returns double precision
language sql stable security definer set search_path = '' as $$
 select case when count(*) < 5 then 0.5 else
  0.5 * avg((liked.level = candidate_level)::integer) + 0.5 * avg((coalesce(liked.riding_styles, '{}') && candidate_styles)::integer) end::double precision
 from (select p.level, u.riding_styles from public.swipe_actions s
  join public.profiles p on p.id = s.target_id left join public.user_preferences u on u.user_id = p.id
  where s.actor_id = rider and s.action = 'like'
  and coalesce((select personalization from public.user_preferences where user_id = rider), true)
  order by s.created_at desc limit 50) liked;
$$;

-- ---------- recommendations ----------
create function public.discovery_deck(wanted public.match_purpose default 'buddy', batch integer default 10)
returns table(rider_id uuid, display_name text, age integer, bio text, level public.riding_level, stance public.riding_stance,
 region text, styles text[], photo_path text, reasons jsonb)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
 me uuid := auth.uid(); daily_cap constant integer := 40; explore_slots integer; new_slots integer; my record;
begin
 if me is null then raise exception 'Authentication required'; end if;
 batch := greatest(1, least(coalesce(batch, 10), 20));
 if not private.purpose_open(me, wanted) then raise exception 'profile_incomplete'; end if;
 explore_slots := ceil(batch * 0.1); new_slots := case when batch >= 5 then 1 else 0 end;
 select p.level, p.stance, p.home_region, r.country_code, coalesce(u.riding_styles,'{}') styles, coalesce(u.favorite_resorts,'{}') resorts,
  coalesce(u.available_days,'{}') days, coalesce(u.languages,'{}') languages, coalesce(u.active_times,'{}') times,
  coalesce(u.search_regions,'{}') regions, coalesce(u.max_level_gap,3) gap, coalesce(u.personalization,true) personal
 into my from public.profiles p left join public.regions r on r.code = p.home_region
 left join public.user_preferences u on u.user_id = p.id where p.id = me;
 if my.home_region is null then raise exception 'profile_incomplete'; end if;

 return query
 with facts as (
  select p.id, p.display_name, p.bio, p.level, p.stance, p.home_region, p.photo_path, p.created_at, r.country_code,
   coalesce(u.riding_styles,'{}') styles, coalesce(u.favorite_resorts,'{}') resorts, coalesce(u.languages,'{}') languages,
   coalesce(u.active_times,'{}') times, coalesce(u.search_regions,'{}') regions, coalesce(u.max_level_gap,3) gap,
   (select count(*)::integer from unnest(coalesce(u.available_days,'{}')) d where d >= current_date and d = any(my.days)) shared_days
  from public.profiles p join public.regions r on r.code = p.home_region left join public.user_preferences u on u.user_id = p.id
  -- Step 1: hard filters, in both directions.
  where p.id <> me and not public.is_blocked(p.id) and private.purpose_open(p.id, wanted)
  and not exists(select 1 from public.swipe_actions s where s.actor_id = me and s.target_id = p.id and s.purpose = wanted)
  and not exists(select 1 from public.matches m where m.user_a = least(me,p.id) and m.user_b = greatest(me,p.id) and m.purpose = wanted)
  and (wanted = 'buddy' or private.dating_compatible(me, p.id))
 ), pool as (
  -- Step 2: score both directions, then combine with the harmonic mean.
  select f.*, case when my.personal then private.harmonic(
   private.rule_score(my.level,f.level,my.stance,f.stance,my.styles,f.styles,my.resorts,f.resorts,f.shared_days,my.languages,f.languages,my.times,f.times,
    private.history_affinity(me,f.level,f.styles)),
   private.rule_score(f.level,my.level,f.stance,my.stance,f.styles,my.styles,f.resorts,my.resorts,f.shared_days,f.languages,my.languages,f.times,my.times,
    private.history_affinity(f.id,my.level,my.styles))) else random() end score,
   coalesce((select e.shown from public.rider_exposure e where e.rider_id = f.id and e.day = current_date), 0) >= daily_cap over_cap,
   coalesce((select sum(e.shown) from public.rider_exposure e where e.rider_id = f.id), 0) total_shown
  from facts f
  where private.level_gap(my.level, f.level) <= least(my.gap, f.gap)
  and case when cardinality(my.regions) = 0 then f.country_code = my.country_code else f.home_region = any(my.regions) end
  and case when cardinality(f.regions) = 0 then f.country_code = my.country_code else my.home_region = any(f.regions) end
 ), explore as (select p.id from pool p where not over_cap order by random() limit explore_slots),
 fresh as (select p.id from pool p where created_at > now() - interval '14 days' and total_shown < 20
  and p.id not in (select id from explore) order by total_shown, random() limit new_slots),
 chosen as (
  select p.id, 'explore' slot, random() * batch as place from pool p where p.id in (select id from explore)
  union all select p.id, 'new', random() * batch from pool p where p.id in (select id from fresh)
  union all select x.id, 'ranked', x.place from (
   select p.id, row_number() over (order by over_cap, score desc, p.id)::double precision place from pool p
   where p.id not in (select id from explore) and p.id not in (select id from fresh)
   order by over_cap, score desc, p.id limit greatest(0, batch - explore_slots - new_slots)) x
 ), explained as (
  select c.id, c.slot, c.place, case when not my.personal then '[{"code":"not_personalized"}]'::jsonb else
   (case c.slot when 'explore' then '[{"code":"explore"}]' when 'new' then '[{"code":"new_rider"}]' else '[]' end)::jsonb
   || coalesce((select jsonb_agg(jsonb_build_object('code','shared_resort','value',x)) from unnest((private.shared(my.resorts,p.resorts))[1:2]) x), '[]')
   || case when p.shared_days > 0 then jsonb_build_array(jsonb_build_object('code','shared_days','value',p.shared_days::text)) else '[]' end
   || case when p.level = my.level then '[{"code":"same_level"}]'::jsonb else '[]' end
   || coalesce((select jsonb_agg(jsonb_build_object('code','shared_style','value',x)) from unnest((private.shared(my.styles,p.styles))[1:1]) x), '[]')
   || coalesce((select jsonb_agg(jsonb_build_object('code','shared_language','value',x)) from unnest((private.shared(my.languages,p.languages))[1:1]) x), '[]')
   || case when p.home_region = my.home_region then '[{"code":"same_region"}]'::jsonb else '[]' end end why
  from chosen c join pool p on p.id = c.id
 ), counted as (
  insert into public.rider_exposure(rider_id, day, shown)
  select e.id, current_date, 1 from explained e where not exists(select 1 from public.recommendation_impressions i
   where i.viewer_id = me and i.rider_id = e.id and i.purpose = wanted and i.shown_at >= current_date)
  on conflict (rider_id, day) do update set shown = public.rider_exposure.shown + 1
 ), logged as (
  insert into public.recommendation_impressions(viewer_id, rider_id, purpose, slot, reasons)
  select me, e.id, wanted, e.slot, e.why from explained e
  on conflict (viewer_id, rider_id, purpose) do update set slot = excluded.slot, reasons = excluded.reasons, shown_at = now()
 )
 select p.id, p.display_name, private.age_of(p.id), p.bio, p.level, p.stance, p.home_region, p.styles, p.photo_path,
  case when e.why = '[]' then '[{"code":"same_country"}]'::jsonb else e.why end
 from explained e join pool p on p.id = e.id order by e.place, p.id;
end$$;

-- ---------- swipes ----------
drop function public.record_swipe(uuid, text);
create function public.record_swipe(target uuid, decision text, wanted public.match_purpose default 'buddy') returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); found_match uuid; chat uuid;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 if target is null or actor = target or decision is null or decision not in ('like','pass') or wanted is null then raise exception 'Invalid swipe'; end if;
 -- Serialize reciprocal swipes, including concurrent transactions.
 perform pg_advisory_xact_lock(hashtextextended(least(actor,target)::text || greatest(actor,target)::text, 0));
 -- One message for every reason, so a caller cannot probe who is blocked, under age or dating.
 if public.is_blocked(target) or not private.purpose_open(actor, wanted) or not private.purpose_open(target, wanted)
  or not exists(select 1 from public.recommendation_impressions where viewer_id = actor and rider_id = target and purpose = wanted)
  or (wanted = 'dating' and not private.dating_compatible(actor, target))
 then raise exception 'Rider unavailable'; end if;
 insert into public.swipe_actions(actor_id,target_id,action,purpose) values(actor,target,decision,wanted)
 on conflict (actor_id,target_id,purpose) do update set action = excluded.action, created_at = now();
 if decision = 'like' and exists(select 1 from public.swipe_actions where actor_id = target and target_id = actor and action = 'like' and purpose = wanted) then
  insert into public.matches(user_a,user_b,purpose) values(least(actor,target),greatest(actor,target),wanted) on conflict (user_a,user_b,purpose) do nothing;
  select id into found_match from public.matches where user_a = least(actor,target) and user_b = greatest(actor,target) and purpose = wanted;
  insert into public.conversations(match_id) values(found_match) on conflict (match_id) do nothing;
  select id into chat from public.conversations where match_id = found_match;
  insert into public.conversation_members(conversation_id,user_id) values(chat,actor),(chat,target) on conflict (conversation_id,user_id) do nothing;
 end if;
 return found_match;
end$$;
create function public.undo_last_swipe() returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); last public.swipe_actions;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 select * into last from public.swipe_actions where actor_id = actor order by created_at desc, id limit 1;
 if last.id is null or last.created_at < now() - interval '10 minutes' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(least(actor,last.target_id)::text || greatest(actor,last.target_id)::text, 0));
 -- A match already belongs to both riders.
 if exists(select 1 from public.matches where user_a = least(actor,last.target_id) and user_b = greatest(actor,last.target_id) and purpose = last.purpose) then return null; end if;
 delete from public.swipe_actions where id = last.id;
 return last.target_id;
end$$;
create function public.set_first_speaker(target_match uuid, speaker uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches;
begin
 select * into m from public.matches where id = target_match and auth.uid() in (user_a, user_b) for update;
 if m.id is null or public.is_blocked(case when m.user_a = auth.uid() then m.user_b else m.user_a end) then raise exception 'Match unavailable'; end if;
 if speaker is not null and speaker not in (m.user_a, m.user_b) then raise exception 'Invalid speaker'; end if;
 if exists(select 1 from public.messages x join public.conversations c on c.id = x.conversation_id where c.match_id = m.id) then raise exception 'Conversation already started'; end if;
 update public.matches set first_speaker_id = speaker where id = m.id;
end$$;
-- Caller's rights: RLS on every table below still applies.
create function public.my_matches() returns table(match_id uuid, conversation_id uuid, purpose public.match_purpose, matched_at timestamptz,
 first_speaker_id uuid, rider_id uuid, display_name text, region text, level public.riding_level, photo_path text,
 last_body text, last_sender_id uuid, last_at timestamptz, reminder text)
language sql stable security invoker set search_path = '' as $$
 select m.id, c.id, m.purpose, m.created_at, m.first_speaker_id, p.id, p.display_name, p.home_region, p.level, p.photo_path, x.body, x.sender_id, x.created_at,
  case when coalesce(x.created_at, m.created_at) > now() - interval '24 hours' then null
   when x.sender_id = auth.uid() then 'waiting' when x.sender_id is not null then 'reply'
   when m.first_speaker_id is null or m.first_speaker_id = auth.uid() then 'start' else 'waiting' end
 from public.matches m join public.conversations c on c.match_id = m.id
 join public.profiles p on p.id = case when m.user_a = auth.uid() then m.user_b else m.user_a end
 left join lateral (select body, sender_id, created_at from public.messages where conversation_id = c.id order by created_at desc, id limit 1) x on true
 order by coalesce(x.created_at, m.created_at) desc;
$$;
-- Removes likes, passes and shown riders. Matches stay. Unanswered likes are withdrawn.
create function public.clear_recommendation_history() returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 delete from public.swipe_actions where actor_id = auth.uid();
 delete from public.recommendation_impressions where viewer_id = auth.uid();
end$$;
create function private.forget_dating() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 delete from public.swipe_actions where purpose = 'dating' and old.user_id in (actor_id, target_id);
 delete from public.recommendation_impressions where purpose = 'dating' and old.user_id in (viewer_id, rider_id);
 delete from public.matches where purpose = 'dating' and old.user_id in (user_a, user_b);
 return old;
end$$;
create trigger dating_forgotten after delete on public.dating_profiles for each row execute function private.forget_dating();

-- ---------- RLS ----------
alter table public.regions enable row level security;
alter table public.rider_private enable row level security;
alter table public.dating_profiles enable row level security;
alter table public.recommendation_impressions enable row level security;
alter table public.rider_exposure enable row level security;
create policy region_read on public.regions for select to authenticated using (true);
create policy private_read on public.rider_private for select to authenticated using (user_id = auth.uid());
create policy private_create on public.rider_private for insert to authenticated with check (user_id = auth.uid());
create policy dating_owner on public.dating_profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy impression_read on public.recommendation_impressions for select to authenticated using (viewer_id = auth.uid());
drop policy profile_read on public.profiles;
create policy profile_read on public.profiles for select to authenticated using (id = auth.uid() or private.can_view_rider(id));
drop policy message_send on public.messages;
create policy message_send on public.messages for insert to authenticated with check (sender_id = auth.uid() and private.can_send_message(conversation_id));

-- A hosted or local Supabase grants everything on new objects by default. Remove that first.
revoke all on public.regions, public.rider_private, public.dating_profiles, public.recommendation_impressions, public.rider_exposure from public, anon, authenticated;
grant select on public.regions, public.rider_private, public.recommendation_impressions to authenticated;
grant insert (user_id, birth_date) on public.rider_private to authenticated;
grant select, delete on public.dating_profiles to authenticated;
grant insert (user_id, gender, seeking, age_min, age_max, consent_version), update (gender, seeking, age_min, age_max) on public.dating_profiles to authenticated;
-- Timestamps decide reminders and new-rider exposure, so clients cannot set them.
revoke insert, update on public.profiles from authenticated;
grant insert (id, display_name, bio, level, stance, home_region, discovery_enabled, photo_path),
 update (display_name, bio, level, stance, home_region, discovery_enabled, photo_path) on public.profiles to authenticated;
revoke insert on public.messages, public.reports, public.blocks from authenticated;
grant insert (conversation_id, sender_id, body) on public.messages to authenticated;
grant insert (reporter_id, target_id, reason) on public.reports to authenticated;
grant insert (blocker_id, blocked_id) on public.blocks to authenticated;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_view_rider(uuid), private.can_view_photo(text), private.can_send_message(uuid) to authenticated;
revoke all on function public.discovery_deck(public.match_purpose, integer), public.record_swipe(uuid, text, public.match_purpose), public.undo_last_swipe(),
 public.set_first_speaker(uuid, uuid), public.my_matches(), public.clear_recommendation_history() from public, anon;
grant execute on function public.discovery_deck(public.match_purpose, integer), public.record_swipe(uuid, text, public.match_purpose), public.undo_last_swipe(),
 public.set_first_speaker(uuid, uuid), public.my_matches(), public.clear_recommendation_history() to authenticated;

-- ---------- photos ----------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('rider-photos', 'rider-photos', false, 5242880, array['image/jpeg']) on conflict (id) do nothing;
create policy rider_photo_read on storage.objects for select to authenticated
 using (bucket_id = 'rider-photos' and private.can_view_photo((storage.foldername(name))[1]));
create policy rider_photo_add on storage.objects for insert to authenticated
 with check (bucket_id = 'rider-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy rider_photo_delete on storage.objects for delete to authenticated
 using (bucket_id = 'rider-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- realtime; row policies above decide who receives a change ----------
alter publication supabase_realtime add table public.messages, public.matches;
-- Realtime cannot apply row policies to deletions, so those are not published.
alter publication supabase_realtime set (publish = 'insert, update');
commit;
