-- SuperCompara · reduflación (menos cantidad por el mismo precio)
-- Pégalo entero en Supabase → SQL Editor → New query → Run, DESPUÉS de precios-automaticos.sql. Se puede ejecutar más de una vez.
-- Cada vez que la sincronización nocturna ve que un producto de Mercadona, Consum o Dia trae MENOS cantidad que antes,
-- lo apunta aquí (con el precio de antes y el de ahora). La app lo usa para avisarte.

create table if not exists public.store_changes (
  id bigserial primary key,
  sid text not null,
  ext_id text not null,
  name text not null default '',
  brand text not null default '',
  ean text not null default '',
  unit text not null default 'ud',
  old_amount numeric not null,
  new_amount numeric not null,
  old_price numeric not null,
  new_price numeric not null,
  changed_at timestamptz not null default now()
);
create index if not exists store_changes_at on public.store_changes (changed_at desc);
create index if not exists store_changes_ext on public.store_changes (sid, ext_id);

alter table public.store_changes enable row level security;
revoke all on public.store_changes from anon;
revoke insert, update, delete on public.store_changes from authenticated;
grant select on public.store_changes to authenticated;
grant all on public.store_changes to service_role;
drop policy if exists "leer" on public.store_changes;
create policy "leer" on public.store_changes for select to authenticated using (true);

-- Apunta los cambios a menos cantidad (entre un 1 % y un 40 % menos, misma unidad) cuando el precio no baja en proporción.
create or replace function public.track_shrink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.amount > 0 and new.amount > 0 and old.unit = new.unit and old.price > 0 and new.price > 0
     and new.amount < old.amount * 0.99 and new.amount >= old.amount * 0.6
     and new.price / new.amount > old.price / old.amount * 1.01 then
    insert into public.store_changes (sid, ext_id, name, brand, ean, unit, old_amount, new_amount, old_price, new_price)
    values (new.sid, new.ext_id, new.name, new.brand, new.ean, new.unit, old.amount, new.amount, old.price, new.price);
  end if;
  return new;
end $$;

drop trigger if exists track_shrink on public.store_products;
create trigger track_shrink before update of amount on public.store_products
  for each row when (old.amount is distinct from new.amount) execute function public.track_shrink();

-- Ver lo detectado:
--   select changed_at::date, sid, name, old_amount, new_amount, unit, old_price, new_price from public.store_changes order by changed_at desc limit 50;
