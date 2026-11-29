-- Phase 6b: the quotes inbox shows the number of rooms without downloading every room snapshot.
-- Generated from the rooms JSON, so it can never disagree with it. Covered by the existing
-- table-level SELECT grant and RLS policies; not updatable (only `status` is).
alter table public.quote_requests
  add column room_count integer generated always as (jsonb_array_length(rooms)) stored;
