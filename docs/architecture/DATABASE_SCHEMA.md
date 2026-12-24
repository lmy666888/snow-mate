# Database schema and authorization

Migrations, applied in filename order, are in `supabase/migrations`: `202611230001_essential_foundation.sql`, `202612220001_motion_real_unverified.sql`, `202612230001_social.sql` and `202612230002_community.sql`. All tables are tested on plain PostgreSQL 17 and on a local Supabase. No remote migration applied. Remaining entities below are designs, not existing database objects. All table primary keys are UUIDs; `profiles.id` is also the `auth.users.id` foreign key. Other implemented primary keys default to `gen_random_uuid()`.

## Implemented entities
| Table | Foreign keys / important fields | Constraints / access |
|---|---|---|
| profiles | id → auth.users; display_name, bio, level enum, stance enum, home_region → regions, discovery_enabled, photo_path | Owner insert/update of listed columns only. Readable by the owner, by matches, and by riders to whom the server recommended this rider. Never listed freely. Discovery-safe fields only. home_region is coarse text, never coordinates. |
| user_preferences | user_id → profiles; riding_styles text[], favorite_resorts text[], trip_distance_km, matching_preferences jsonb | Unique user; owner-only CRUD. Favorite resorts are editorial names, not FK IDs; normalize when favorites become a catalog relation. JSON contains preferences only, not authority/roles. |
| swipe_actions | actor_id / target_id → profiles; action like/pass | Unique ordered pair, nonself; actor-only read; writes only via RPC. |
| matches | user_a / user_b → profiles | Unique sorted pair (`user_a < user_b`); participant-only unblocked reads, no client writes. |
| conversations | match_id → matches | One per match; membership + unblocked read, no client writes. |
| conversation_members | conversation_id → conversations; user_id → profiles | Unique conversation/user; RLS definer helper avoids recursive policies; no client writes. |
| messages | conversation_id → conversations; sender_id → profiles; body, created_at | Body length 1–4000; current sender + authorized unblocked membership insert/read; no update/delete client grants. |
| blocks | blocker_id / blocked_id → profiles | Nonself, unique direction; blocker-only select/insert/delete. Helpers inspect both directions. |
| reports | reporter_id → profiles cascade; target_id → profiles set null; reason | Reporter-only insert/read; moderation queue must use server authority. No client status or admin privilege. |
| resorts | name, region, country_code, official_url | Unique name/region/country; authenticated read; catalog writes server-only. No seed resort rows in SQL. |
| motion_sessions | owner_id → profiles; origin enum, protocol_version, started_at, ended_at | Owner-only read/delete; client can insert own synthetic or real_unverified sessions. No client updates, so origin cannot change after insert; real_verified is server-only. The label is the client's claim and is not proof of measurement. Real ingestion reserved for trusted server. |
| regions | code, name, country_code | Signed-in read; no client writes. The finest location stored. |
| rider_private | user_id → profiles; birth_date, age_source = self_declared | Owner read and one insert; trigger refuses anyone under 18. No edits. Self-declared, not verified. |
| dating_profiles | user_id → profiles; gender, seeking, age range, consent_version | Sensitive, owner only. Deleting the row also deletes dating swipes, impressions, matches and chats of both riders. |
| recommendation_impressions | viewer_id, rider_id → profiles; purpose, slot, reasons | Viewer read; written only by `discovery_deck`. A swipe needs one. |
| rider_exposure | rider_id → profiles; day, shown | No client access. Counts without viewers, used to limit over-exposure. |

All other implemented FKs cascade on referenced deletion. Reports lose target identity on target deletion. Messages and match graphs cascade with account profile deletion; deletion of the Auth identity requires a future trusted account-deletion workflow rather than a direct client profile delete.

## Social functions
- `discovery_deck(wanted, batch)` applies the hard filters (block, age, purpose, region, both level ranges, dating fit), scores both directions, combines them with the harmonic mean, and adds 10% exploration, one place for a new rider and a daily exposure limit of 40. Every row carries reasons made only of shared facts.
- `record_swipe(target, decision, wanted)` needs a recommendation, two adults, an open purpose and no block. All refusals read "Rider unavailable", so callers cannot probe who is blocked or dating. An advisory lock on the pair serializes reciprocal swipes; two likes for the same purpose create one match, one conversation and two memberships.
- `undo_last_swipe()` removes the last swipe within 10 minutes unless it already matched.
- `set_first_speaker(match, rider or null)` works for either rider until the first message. The message policy enforces it.
- `my_matches()` runs with the caller's rights and adds the 24-hour reminder.
- `clear_recommendation_history()` removes the caller's swipes and impressions; matches stay.

Helpers that take another rider's id live in the `private` schema, which the API does not serve.

## Community and moderation
Public tables, all with RLS: `circles`, `circle_members`, `posts`, `post_media`, `comments`, `post_likes`, `post_saves`, `hidden_posts`, `follows`, `appeals`, `notices`. `reports` now covers posts, comments, riders and messages. Checks, cases, internal notes, administrators, suspensions, file clean-up and the audit log live in the `private` schema, which the API does not expose.

A post moves from `draft` to `checking`, then to `published`, `limited`, `review` or `removed`. Riders can only submit. `claim_checks` and `finish_check` belong to the service role; `admin_*` functions check `private.admins`. Three failed attempts, or ten minutes without a service, send a post to `review`. `community_feed` applies blocks, suspensions and hidden posts. `delete_my_account` removes rows at once and queues files and the sign-in for the service.

Content with an open case is copied as text into `private.evidence` before its row is deleted, and its files are listed in `private.evidence_files`. `claim_file_cleanup` and `held_files` protect those files, and `purge_expired` clears them after the period in `private.settings`. `private.cases` and `private.suspensions` hold author ids without a foreign key, so decisions outlive an account. `private.banned_emails` holds keyed hashes; the key is `snowmate_identity_key` in the vault.

## Index strategy
Primary and unique constraints provide owner/actor/canonical-pair lookups. Additional indexes cover discovery by level/stance when enabled; incoming likes; matches by user_b; memberships by user_id/conversation_id; message timeline (conversation_id, created_at, id); reverse blocks; reports target; private sessions (owner_id, started_at DESC); catalog country/region. Use cursor pagination for feeds/messages in later integrations; do not add speculative indexes without query plans.

## Deferred entities: concrete proposed model
These definitions specify intended keys and authorization for feature migrations. They are not promises of implemented functionality.

| Entity | Proposed columns and relations | Uniqueness, indexes and RLS |
|---|---|---|
| trips | id PK; owner_id → profiles; resort_id → resorts; title, starts_on, ends_on, budget_minor, currency, coarse_start_region | dates ordered, budget nonnegative; index owner_id/starts_on; owner + member read; owner edits; no precise public origin |
| trip_members | id PK; trip_id → trips cascade; user_id → profiles; role ('owner','member'), accepted_at | unique trip/user; index user/trip; only owner RPC invites/removes; cannot self-elevate role |
| itineraries | id PK; trip_id → trips cascade; created_by → profiles; version, origin ('demo','ai','manual'), model_version, generated_at | unique trip/version; member reads; owner edits; validated AI draft write server-only |
| itinerary_items | id PK; itinerary_id → itineraries cascade; position, starts_at, title, details | unique itinerary/position; member read; permitted editor update, title/details bounded |
| price_sources | id PK; name, base_url, provider_key, enabled | unique provider_key; read allowed sanitized fields; server-only writes; no API credential column |
| ticket_offers | id PK; source_id → price_sources; resort_id → resorts; visit_date, ticket_type, currency, amount_minor, source_url, origin, verified_at, expires_at | currency ISO, nonnegative amount, live requires URL + verification; index resort/date/type/currency; sanitized read, server ingest only |
| price_observations | id PK; offer_id → ticket_offers cascade; amount_minor, observed_at, fetched_at, provenance_hash | append-only server writes; index offer/observed_at; public-to-auth sanitized reads; retain trend only under provider terms |
| sensor_devices | id PK; owner_id → profiles; external_id_hash, label, firmware_version, calibration jsonb | unique owner/device hash; owner reads; trusted pairing write; no raw BLE identity publicly |
| sensor_chunks | id PK; session_id → motion_sessions cascade; device_id → sensor_devices; sequence_start/end, timestamp_start/end_us, storage_path, checksum, quality jsonb | unique session/device/sequence_start; index session/time; session-owner only, checksummed ingestion server-only; storage authorization tied to session |
| motion_events | id PK; session_id → motion_sessions cascade; chunk_id → sensor_chunks; event_type, timestamp_us, algorithm_version, confidence | index session/timestamp; owner reads; versioned analysis service writes; confidence not a skill score |
| coach_reports | id PK; session_id → motion_sessions cascade; model_version, ruleset_version, validation_status, report jsonb, generated_at | unique session/model/ruleset; private owner read; server writes, explicit limitations and origin inherited from session |
| posts | id PK; author_id → profiles; resort_id → resorts nullable; caption, media_path, visibility, created_at | index visibility/created_at and author; author writes; visibility + block-aware reads; media consent/storage policies before shipping |
| post_likes | id PK; post_id → posts cascade; user_id → profiles | unique post/user; can insert/delete own likes only if post readable; no mass actor writes |
| comments | id PK; post_id → posts cascade; author_id → profiles; body, created_at | index post/created_at; author writes within visible posts; block/visibility-aware reads, moderation server-only |

## RLS and grants
Every implemented table has RLS enabled. Anonymous role has no table grants. Authenticated gets narrowly listed grants; policies further scope rows. No insert policy or grant exists for matches, conversations or conversation_members. Security definer functions use `search_path=''` and qualified tables; execute is revoked from public/anon and granted to authenticated. Helpers disclose only booleans relative to the current user. No service role credentials are created or included. Realtime publishes inserts and updates of `messages` and `matches`; deletions are left out because Realtime cannot apply row policies to them. Clients cannot set timestamps, since reminders and new-rider places depend on them.

`supabase/tests/bootstrap.sql` is a local-only facsimile of auth.uid()/roles, never an application migration. `pnpm test:db:supabase` repeats the checks on the local Supabase, and `pnpm test:social` covers Auth, Storage and Realtime there. A hosted project is still untested. Tests cover positive and negative role cases, block safety, provenance promotion denial and matching idempotence; concurrency and rate-limit/load testing remain future work.

## Retention and deletion
No production retention jobs exist. Proposed defaults for approval: raw sensor chunks 30 days, derived private reports until owner deletion, price observations 90 days subject to licensing, report evidence 90 days subject to legal/moderation requirements. Do not implement these periods silently. Account deletion and export exist since `202612230002_community.sql`; what stays afterwards is listed in `docs/compliance/data-inventory.md`. A match and its messages go when either rider deletes the account. Content under review is kept, but a legal hold does not exist. No real personal data is stored in this Day 1 prototype.
