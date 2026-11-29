-- Core schema: companies, members, platform admins, products, quote requests, quote photos,
-- analysis log. Row-level security, grants and policies live in the SAME migration as their tables.
--
-- Access model (see CLAUDE.md "Data model and RLS"):
--   * anon (customers, no account): NO direct table access. Everything customer-facing goes through
--     our server routes, which use the secret key (service_role, bypasses RLS).
--   * authenticated company members: their own company, products, quotes and photos only.
--   * platform admins: read everything. Admin writes go through scripts (secret key).
-- Never edit this file after it has been pushed; add a new migration instead.

-- ---------------------------------------------------------------------------------------------
-- Private schema for helpers: NOT in the Data API's exposed schemas, so it can't be called over
-- REST. Policies call these functions, so `authenticated` needs USAGE + EXECUTE.
-- ---------------------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- New objects in public must not be readable by anon/authenticated unless granted explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- companies
-- ---------------------------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  -- Used in customer links (/c/<slug>): lowercase letters, digits and inner hyphens, 3–50 chars.
  slug text not null unique
    constraint companies_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  name text not null
    constraint companies_name_length check (char_length(btrim(name)) between 1 and 120),
  logo_path text
    constraint companies_logo_path_length check (logo_path is null or char_length(logo_path) <= 300),
  contact_email text
    constraint companies_contact_email_format check (
      contact_email is null or (char_length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    ),
  contact_phone text
    constraint companies_contact_phone_length check (contact_phone is null or char_length(contact_phone) between 7 and 40),
  waste_pct numeric(4, 3) not null default 0.10
    constraint companies_waste_pct_range check (waste_pct >= 0 and waste_pct <= 0.5),
  daily_analysis_limit integer not null default 50
    constraint companies_daily_analysis_limit_range check (daily_analysis_limit between 0 and 10000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger companies_updated_at before update on public.companies
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- company_members: one company per user for now (user_id unique), so "my company" is unambiguous.
-- ---------------------------------------------------------------------------------------------
create table public.company_members (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null default 'staff'
    constraint company_members_role check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

-- ---------------------------------------------------------------------------------------------
-- platform_admins: the consulting company (read access to everything).
-- ---------------------------------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- products: each company's own catalog. Prices in CAD per sq ft.
-- ---------------------------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null
    constraint products_name_length check (char_length(btrim(name)) between 1 and 120),
  type text not null
    constraint products_type check (type in ('hardwood', 'engineered', 'laminate', 'lvp', 'tile', 'carpet', 'other')),
  -- Free text, e.g. '5" x 48"' or '12" x 24"'.
  size_label text
    constraint products_size_label_length check (size_label is null or char_length(size_label) <= 60),
  -- Null = sold by the square foot (no whole-box rounding).
  sqft_per_box numeric(8, 2)
    constraint products_sqft_per_box_positive check (sqft_per_box is null or sqft_per_box > 0),
  material_price_per_sqft numeric(10, 2) not null
    constraint products_material_price_positive check (material_price_per_sqft > 0),
  install_price_per_sqft numeric(10, 2)
    constraint products_install_price_positive check (install_price_per_sqft is null or install_price_per_sqft > 0),
  image_path text
    constraint products_image_path_length check (image_path is null or char_length(image_path) <= 300),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_company_listing_idx on public.products (company_id, active, sort_order);

create trigger products_updated_at before update on public.products
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- quote_requests: everything is a SNAPSHOT taken at submission (rooms, product incl. prices,
-- totals). Later catalog changes never alter a submitted quote. Members may change only `status`.
-- ---------------------------------------------------------------------------------------------
create table public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete restrict,
  -- Generated by the browser per submission, so a double-tapped Submit can't create two quotes.
  submission_id uuid not null unique,
  status text not null default 'new'
    constraint quote_requests_status check (status in ('new', 'contacted', 'closed')),
  -- none: no photos | uploading: waiting for per-room uploads | complete | incomplete: some photos
  -- never arrived within 1 hour (set by the cleanup job; the quote itself stays valid).
  photos_status text not null default 'none'
    constraint quote_requests_photos_status check (photos_status in ('none', 'uploading', 'complete', 'incomplete')),
  customer_name text not null
    constraint quote_requests_customer_name_length check (char_length(btrim(customer_name)) between 1 and 120),
  customer_email text
    constraint quote_requests_customer_email_format check (
      customer_email is null or (char_length(customer_email) <= 254 and customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    ),
  customer_phone text
    constraint quote_requests_customer_phone_length check (customer_phone is null or char_length(customer_phone) between 7 and 40),
  message text
    constraint quote_requests_message_length check (message is null or char_length(message) <= 2000),
  rooms jsonb not null
    constraint quote_requests_rooms_array check (jsonb_typeof(rooms) = 'array'),
  product jsonb not null
    constraint quote_requests_product_object check (jsonb_typeof(product) = 'object'),
  totals jsonb not null
    constraint quote_requests_totals_object check (jsonb_typeof(totals) = 'object'),
  expected_photo_count integer not null default 0
    constraint quote_requests_expected_photo_count_range check (expected_photo_count between 0 and 200),
  photo_consent_at timestamptz,
  -- Set by trigger: created_at + 30 days when the quote has photos, else null.
  photos_delete_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quote_requests_contact_required check (customer_email is not null or customer_phone is not null),
  constraint quote_requests_consent_when_photos check (expected_photo_count = 0 or photo_consent_at is not null),
  -- Lets quote_photos reference (id, company_id) so a photo's company always matches its quote's.
  constraint quote_requests_id_company_unique unique (id, company_id)
);

create index quote_requests_company_created_idx on public.quote_requests (company_id, created_at desc);
create index quote_requests_photos_delete_after_idx on public.quote_requests (photos_delete_after)
  where photos_delete_after is not null;
create index quote_requests_uploading_idx on public.quote_requests (created_at)
  where photos_status = 'uploading';

-- The database, not the app, decides the retention date (no clock skew, can't be forged).
create function private.quote_requests_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.updated_at := new.created_at;
  if new.expected_photo_count > 0 then
    new.photos_status := 'uploading';
    new.photos_delete_after := new.created_at + interval '30 days';
  else
    new.photos_status := 'none';
    new.photos_delete_after := null;
  end if;
  return new;
end;
$$;

create trigger quote_requests_before_insert before insert on public.quote_requests
  for each row execute function private.quote_requests_before_insert();

create trigger quote_requests_updated_at before update on public.quote_requests
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- quote_photos: files live in the private `quote-photos` bucket at
-- <company_id>/<quote_id>/<room_index>-<position>.jpg. deleted_at is set by the cleanup job after
-- the file is removed through the Storage API.
-- ---------------------------------------------------------------------------------------------
create table public.quote_photos (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null,
  company_id uuid not null,
  room_index integer not null
    constraint quote_photos_room_index_range check (room_index between 0 and 99),
  position integer not null
    constraint quote_photos_position_range check (position between 0 and 5),
  storage_path text not null unique,
  bytes integer not null
    constraint quote_photos_bytes_positive check (bytes > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint quote_photos_quote_fk foreign key (quote_id, company_id)
    references public.quote_requests (id, company_id) on delete cascade,
  constraint quote_photos_slot_unique unique (quote_id, room_index, position)
);

create index quote_photos_company_idx on public.quote_photos (company_id);
create index quote_photos_not_deleted_idx on public.quote_photos (quote_id) where deleted_at is null;

-- ---------------------------------------------------------------------------------------------
-- analysis_log: one row per AI analysis (cost tracking per company for pricing later). No IPs.
-- company_id is null for the legacy /api/estimate route.
-- ---------------------------------------------------------------------------------------------
create table public.analysis_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  route text not null
    constraint analysis_log_route check (route in ('company', 'legacy')),
  ok boolean not null,
  error_code text,
  model text,
  prompt_version text,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10, 4),
  duration_ms integer,
  created_at timestamptz not null default now()
);

create index analysis_log_company_created_idx on public.analysis_log (company_id, created_at);

-- ---------------------------------------------------------------------------------------------
-- Policy helpers (security definer, empty search_path, schema-qualified names).
-- ---------------------------------------------------------------------------------------------
create function private.my_company_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.company_id from public.company_members m where m.user_id = (select auth.uid());
$$;

create function private.is_owner(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

create function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()));
$$;

revoke all on function private.set_updated_at() from public;
revoke all on function private.quote_requests_before_insert() from public;
revoke all on function private.my_company_ids() from public;
revoke all on function private.is_owner(uuid) from public;
revoke all on function private.is_platform_admin() from public;
grant execute on function private.my_company_ids() to authenticated;
grant execute on function private.is_owner(uuid) to authenticated;
grant execute on function private.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Grants: revoke everything, then grant back only what each role needs.
-- ---------------------------------------------------------------------------------------------
revoke all on table
  public.companies, public.company_members, public.platform_admins, public.products,
  public.quote_requests, public.quote_photos, public.analysis_log
from anon, authenticated;

grant select, insert, update, delete on table
  public.companies, public.company_members, public.platform_admins, public.products,
  public.quote_requests, public.quote_photos, public.analysis_log
to service_role;

grant select on public.companies to authenticated;
-- Owners may edit only these columns; slug, limits and active stay admin-only.
grant update (name, logo_path, contact_email, contact_phone, waste_pct) on public.companies to authenticated;
grant select on public.company_members to authenticated;
grant select on public.platform_admins to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.quote_requests to authenticated;
-- Snapshots (prices, totals, contact info) can never be edited by a company: status only.
grant update (status) on public.quote_requests to authenticated;
grant select on public.quote_photos to authenticated;
grant select on public.analysis_log to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row-level security. No policy mentions anon, so anon sees nothing.
-- ---------------------------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.platform_admins enable row level security;
alter table public.products enable row level security;
alter table public.quote_requests enable row level security;
alter table public.quote_photos enable row level security;
alter table public.analysis_log enable row level security;

-- companies
create policy "Members read their company; admins read all"
  on public.companies for select to authenticated
  using (id in (select private.my_company_ids()) or (select private.is_platform_admin()));

create policy "Owners update their company"
  on public.companies for update to authenticated
  using (private.is_owner(id))
  with check (private.is_owner(id));

-- company_members
create policy "Members read their company's members; admins read all"
  on public.company_members for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_platform_admin()));

-- platform_admins
create policy "Users see their own admin row; admins read all"
  on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));

-- products (owners and staff manage them)
create policy "Members read their products; admins read all"
  on public.products for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_platform_admin()));

create policy "Members add products to their company"
  on public.products for insert to authenticated
  with check (company_id in (select private.my_company_ids()));

create policy "Members update their products"
  on public.products for update to authenticated
  using (company_id in (select private.my_company_ids()))
  with check (company_id in (select private.my_company_ids()));

create policy "Members delete their products"
  on public.products for delete to authenticated
  using (company_id in (select private.my_company_ids()));

-- quote_requests (inserted only by our server with the secret key)
create policy "Members read their quotes; admins read all"
  on public.quote_requests for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_platform_admin()));

create policy "Members update their quotes' status"
  on public.quote_requests for update to authenticated
  using (company_id in (select private.my_company_ids()))
  with check (company_id in (select private.my_company_ids()));

-- quote_photos
create policy "Members read their quote photos; admins read all"
  on public.quote_photos for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_platform_admin()));

-- analysis_log
create policy "Members read their company's usage; admins read all"
  on public.analysis_log for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_platform_admin()));
