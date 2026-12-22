-- Let clients store their own unverified measurements as well as synthetic sessions.
-- real_verified stays server-only. Clients still have no update grant or policy,
-- so origin cannot change after insert.
begin;
drop policy motion_create_synthetic on public.motion_sessions;
create policy motion_create_unverified on public.motion_sessions for insert to authenticated
 with check(owner_id=auth.uid() and origin in ('synthetic','real_unverified'));
-- Sessions written from now on follow the multi-node, microsecond protocol.
alter table public.motion_sessions alter column protocol_version set default '2.0.0';
commit;
