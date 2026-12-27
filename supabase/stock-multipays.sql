begin;

-- Stock allocation: no historical quantities are guessed or duplicated.
alter table public.variants add column if not exists stock_revision integer not null default 0;
alter table public.order_lines add column if not exists stock_location text not null default 'UNASSIGNED';
alter table public.inventory_movements add column if not exists stock_location text not null default 'UNASSIGNED';
create table if not exists public.stock_locations (
 id text primary key,
 variant_id text not null references public.variants(id) on delete cascade,
 country text not null,
 available integer not null default 0 check (available >= 0),
 unique(variant_id,country)
);
create table if not exists public.stock_transfers (
 id text primary key,
 variant_id text not null references public.variants(id) on delete cascade,
 from_location text not null,
 to_location text not null,
 quantity integer not null check (quantity > 0),
 note text not null,
 created text not null
);
alter table public.stock_locations enable row level security;
alter table public.stock_transfers enable row level security;

revoke all on public.stock_locations, public.stock_transfers from anon, authenticated;
commit;
