-- SuperCompara · precios automáticos (Mercadona, Consum y Dia)
-- Pégalo entero en Supabase → SQL Editor → New query → Run, DESPUÉS de schema.sql. Se puede ejecutar más de una vez.
-- Requisito: la función "sync-prices" desplegada (ver LEEME.md).

-- ---------- Catálogo de las tiendas online (lo rellena la función sync-prices cada noche) ----------
create extension if not exists pg_trgm with schema extensions;

create table if not exists public.store_products (
  sid text not null,                 -- mercadona | consum | dia
  ext_id text not null,              -- id del producto en la web de la tienda
  name text not null,
  brand text not null default '',
  ean text not null default '',
  price numeric not null,            -- precio de venta (para productos al peso: €/kg)
  ref_price numeric,                 -- precio por unidad de referencia (€/kg, €/L, €/ud)
  ref_unit text not null default 'ud', -- kg | l | ud
  amount numeric not null default 1, -- tamaño en ref_unit (0,25 kg, 1 l, 6 ud…)
  unit text not null default 'ud',
  img text not null default '',
  url text not null default '',
  offer text not null default '',
  cat text not null default '',
  search text not null default '',   -- nombre + marca en minúsculas y sin tildes, para buscar
  seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (sid, ext_id)
);
create index if not exists store_products_ean on public.store_products (ean) where ean <> '';
create index if not exists store_products_search on public.store_products using gin (search extensions.gin_trgm_ops);

-- Producto genérico de la app ↔ producto de una tienda online (uno por tienda).
create table if not exists public.product_links (
  pid text not null references public.products on delete cascade,
  sid text not null,
  ext_id text not null,
  label text not null default '',    -- nombre del producto en la tienda, para mostrarlo
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (pid, sid)
);
alter table public.product_links add column if not exists label text not null default '';

-- Estado de la sincronización (solo el servidor lo ve).
create table if not exists public.sync_state (
  id int primary key default 1 check (id = 1),
  secret text not null default md5(random()::text || clock_timestamp()::text) || md5(random()::text),
  queue jsonb not null default '[]',
  cycle_date date,
  started_at timestamptz,
  finished_at timestamptz,
  locked_until timestamptz,
  info jsonb not null default '{}'
);
insert into public.sync_state (id) values (1) on conflict (id) do nothing;

alter table public.store_products enable row level security;
alter table public.product_links enable row level security;
alter table public.sync_state enable row level security;
revoke all on public.store_products, public.product_links, public.sync_state from anon;
revoke all on public.sync_state from authenticated;
grant all on public.store_products, public.product_links, public.sync_state to service_role;

drop policy if exists "leer" on public.store_products;
create policy "leer" on public.store_products for select to authenticated using (true);
revoke insert, update, delete on public.store_products from authenticated;

drop policy if exists "leer" on public.product_links;
create policy "leer" on public.product_links for select to authenticated using (true);
drop policy if exists "añadir" on public.product_links;
create policy "añadir" on public.product_links for insert to authenticated with check (created_by = auth.uid());
-- Un vínculo lo puede corregir cualquiera (si otro lo hizo mal), como los alias.
drop policy if exists "cambiar" on public.product_links;
create policy "cambiar" on public.product_links for update to authenticated using (true) with check (created_by = auth.uid());
drop policy if exists "borrar" on public.product_links;
create policy "borrar" on public.product_links for delete to authenticated using (true);

-- ---------- Pasar los precios de las tiendas a los productos de la app ----------
-- 1) Vincula sola los productos cuyo código de barras coincide.  2) Apunta un precio nuevo si ha cambiado.
create or replace function public.apply_store_prices() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare linked int; added int;
begin
  insert into public.product_links (pid, sid, ext_id, label, created_by)
  select distinct on (p.id, sp.sid) p.id, sp.sid, sp.ext_id, sp.name, null
  from public.products p join public.store_products sp on sp.ean = p.ean
  where p.ean <> '' and sp.seen_at > now() - interval '3 days'
  on conflict (pid, sid) do nothing;
  get diagnostics linked = row_count;

  with cur as (
    select l.pid, sp.sid, sp.price, sp.amount, sp.unit, sp.brand, sp.ean, sp.offer
    from public.product_links l
    join public.store_products sp on sp.sid = l.sid and sp.ext_id = l.ext_id
    where sp.seen_at > now() - interval '3 days' and sp.price > 0 and sp.price < 10000
  ), last as (
    select distinct on (pid, sid) pid, sid, price, amount, offer
    from public.prices order by pid, sid, date desc, created_at desc
  )
  insert into public.prices (id, pid, sid, price, amount, unit, brand, ean, date, offer, created_by)
  select 'a' || substr(md5(cur.pid || cur.sid || clock_timestamp()::text || random()::text), 1, 12),
         cur.pid, cur.sid, cur.price, cur.amount, cur.unit, cur.brand, cur.ean, current_date, cur.offer, null
  from cur left join last on last.pid = cur.pid and last.sid = cur.sid
  where last.pid is null or last.price <> cur.price or last.amount <> cur.amount or last.offer <> cur.offer;
  get diagnostics added = row_count;

  return jsonb_build_object('vinculados', linked, 'precios', added);
end $$;
revoke all on function public.apply_store_prices() from public, anon, authenticated;
grant execute on function public.apply_store_prices() to service_role;

-- ---------- Tarea nocturna ----------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Lanza la función sync-prices (sin esperar). La función avanza un trozo y, si queda trabajo, se vuelve a lanzar ella misma.
create or replace function public.kick_sync(force boolean default false) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://qvnvjspzksjtfqkfiuod.supabase.co/functions/v1/sync-prices',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-sync-secret', (select secret from public.sync_state where id = 1)),
    body := jsonb_build_object('force', force),
    timeout_milliseconds := 150000)
$$;
revoke all on function public.kick_sync(boolean) from public, anon, authenticated;
grant execute on function public.kick_sync(boolean) to service_role;

-- Cada noche a las 3:07 (hora de España en invierno; 2:07 UTC), con reintentos de seguridad hasta las 5:00
-- (si ya terminó ese día, la función no hace nada).
select cron.schedule('sync-prices', '7,37 2-3 * * *', 'select public.kick_sync()');

-- Lanzarla a mano ahora mismo (tarda unos minutos en recorrer las tres tiendas):
--   select public.kick_sync(true);
-- Ver cómo va:
--   select cycle_date, started_at, finished_at, jsonb_array_length(queue) as pendiente, info from public.sync_state;
-- Cuántos productos hay de cada tienda:
--   select sid, count(*), max(seen_at) from public.store_products group by 1;
