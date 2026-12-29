-- Personal data only. Public seals, official draws and research stay on GitHub.
create table public.js7_personal_records (
  owner_id uuid not null,
  kind text not null check (kind in ('home', 'final', 'draw')),
  issue text not null check (issue ~ '^[0-9]{5}$'),
  numbers text[] not null,
  recorded_at timestamptz check (recorded_at is null or
    recorded_at >= timestamptz '1990-01-01 UTC' and recorded_at < timestamptz '2100-01-01 UTC'),
  draw_date date,
  received_at timestamptz not null default now(),
  primary key (owner_id, kind, issue),
  constraint js7_personal_owner_fk foreign key (owner_id)
    references auth.users(id) on delete cascade deferrable initially immediate,
  constraint js7_valid_numbers check (
    array_ndims(numbers) = 1 and array_lower(numbers, 1) = 1
    and cardinality(numbers) between 1 and 10
    and array_position(numbers, null) is null
    and length(array_to_string(numbers, ',')) = cardinality(numbers) * 8 - 1
    and array_to_string(numbers, ',') ~ '^[0-9]{7}(,[0-9]{7}){0,9}$'
  ),
  constraint js7_draw_fields check (
    (kind = 'draw' and cardinality(numbers) = 1 and draw_date is not null
      and draw_date between date '1990-01-01' and date '2099-12-31')
    or (kind <> 'draw' and draw_date is null)
  )
);

alter table public.js7_personal_records enable row level security;
revoke all on public.js7_personal_records from public, anon, authenticated;
grant select on public.js7_personal_records to authenticated;
grant insert (owner_id, kind, issue, numbers, recorded_at, draw_date)
  on public.js7_personal_records to authenticated;

create policy js7_read_own on public.js7_personal_records
  for select to authenticated using (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false'
  );
create policy js7_append_own on public.js7_personal_records
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false'
  );
