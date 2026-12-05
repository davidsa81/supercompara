-- SuperCompara · avisos de bajada de precio
-- Pégalo entero en Supabase → SQL Editor → New query → Run, DESPUÉS de schema.sql. Se puede ejecutar más de una vez.
-- Guarda en tu cuenta los productos que vigilas (y el precio objetivo, si pones uno), para verlos en todos tus dispositivos.

create table if not exists public.price_watches (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pid text not null references public.products on delete cascade,
  target numeric,                    -- avisar cuando cueste esto o menos (en €/kg, €/docena, €/envase… como se muestre el producto)
  created_at timestamptz not null default now(),
  primary key (user_id, pid)
);

alter table public.price_watches enable row level security;
revoke all on public.price_watches from anon;
grant select, insert, update, delete on public.price_watches to authenticated;
grant all on public.price_watches to service_role;

drop policy if exists "propios" on public.price_watches;
create policy "propios" on public.price_watches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
