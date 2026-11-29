-- Rate-limit counters (fixed windows). The table lives in the non-exposed `private` schema, so it
-- can't be reached over the Data API at all; the server calls two functions with the secret key.
-- Buckets look like 'ip:<salted hash>:analyze', 'company:<uuid>:analyze', 'global:analyze'.

create table private.rate_limit_counters (
  bucket text not null
    constraint rate_limit_counters_bucket_length check (char_length(bucket) between 1 and 200),
  window_start timestamptz not null,
  hits integer not null default 0
    constraint rate_limit_counters_hits_nonnegative check (hits >= 0),
  primary key (bucket, window_start)
);

create index rate_limit_counters_window_idx on private.rate_limit_counters (window_start);

alter table private.rate_limit_counters enable row level security;
revoke all on table private.rate_limit_counters from public, anon, authenticated;
grant select, insert, update, delete on table private.rate_limit_counters to service_role;

-- All-or-nothing: checks every bucket and counts the request in ALL of them only if NONE is full,
-- so a request blocked by the global limit doesn't use up the company's or the IP's quota.
-- Returns allowed = false and the 0-based index of the first full bucket otherwise.
create function public.consume_rate_limits(
  p_buckets text[],
  p_window_starts timestamptz[],
  p_limits integer[]
)
returns table (allowed boolean, blocked_index integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer := coalesce(array_length(p_buckets, 1), 0);
  i integer;
  current_hits integer;
begin
  if n = 0
    or n <> coalesce(array_length(p_window_starts, 1), 0)
    or n <> coalesce(array_length(p_limits, 1), 0) then
    raise exception 'consume_rate_limits: arrays must be non-empty and the same length';
  end if;

  insert into private.rate_limit_counters (bucket, window_start, hits)
  select b, w, 0 from unnest(p_buckets, p_window_starts) as u(b, w)
  on conflict (bucket, window_start) do nothing;

  -- Lock the rows in a stable order so concurrent requests can't deadlock.
  perform 1
  from private.rate_limit_counters r
  join unnest(p_buckets, p_window_starts) as u(b, w) on r.bucket = u.b and r.window_start = u.w
  order by r.bucket, r.window_start
  for update of r;

  for i in 1..n loop
    select r.hits into current_hits
    from private.rate_limit_counters r
    where r.bucket = p_buckets[i] and r.window_start = p_window_starts[i];
    if current_hits >= p_limits[i] then
      return query select false, i - 1;
      return;
    end if;
  end loop;

  update private.rate_limit_counters r
  set hits = r.hits + 1
  from unnest(p_buckets, p_window_starts) as u(b, w)
  where r.bucket = u.b and r.window_start = u.w;

  return query select true, null::integer;
end;
$$;

-- Deletes windows that ended long ago (run by the cleanup job). Returns the number deleted.
create function public.purge_rate_limit_counters(p_before timestamptz)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted integer;
begin
  delete from private.rate_limit_counters where window_start < p_before;
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.consume_rate_limits(text[], timestamptz[], integer[]) from public, anon, authenticated;
revoke all on function public.purge_rate_limit_counters(timestamptz) from public, anon, authenticated;
grant execute on function public.consume_rate_limits(text[], timestamptz[], integer[]) to service_role;
grant execute on function public.purge_rate_limit_counters(timestamptz) to service_role;
