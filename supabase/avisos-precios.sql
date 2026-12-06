-- SuperCompara · avisar de un precio erróneo
-- Pégalo entero en Supabase → SQL Editor → New query → Run, DESPUÉS de schema.sql. Se puede ejecutar más de una vez.
-- Cualquiera puede avisar de que un precio está mal. Ese precio deja de contar al comparar:
--   - para quien avisa, en el momento;
--   - para todos, cuando lo han avisado 2 personas.
-- Un administrador lo revisa en la app (Ajustes → Precios avisados): lo borra o lo marca como correcto.

create table if not exists public.price_reports (
  id text primary key,
  price_id text not null references public.prices on delete cascade,
  pid text not null references public.products on delete cascade,
  sid text not null,
  reason text not null default '' check (length(reason) <= 200),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  status text not null default 'open' check (status in ('open', 'ok')),
  created_at timestamptz not null default now(),
  unique (price_id, user_id)
);
create index if not exists price_reports_open on public.price_reports (price_id) where status = 'open';

alter table public.price_reports enable row level security;
revoke all on public.price_reports from anon;
grant select, insert, delete on public.price_reports to authenticated;
grant update (status) on public.price_reports to authenticated;
grant all on public.price_reports to service_role;

-- Cada uno ve y quita sus avisos; el administrador los ve todos y los resuelve.
drop policy if exists "ver" on public.price_reports;
create policy "ver" on public.price_reports for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "avisar" on public.price_reports;
create policy "avisar" on public.price_reports for insert to authenticated with check (user_id = auth.uid() and status = 'open');
drop policy if exists "quitar" on public.price_reports;
create policy "quitar" on public.price_reports for delete to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "resolver" on public.price_reports;
create policy "resolver" on public.price_reports for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Cuántas personas han avisado de cada precio (sin decir quién), para ocultarlo a todos a partir de 2.
create or replace function public.price_report_counts() returns table (price_id text, n int)
language sql stable security definer set search_path = '' as $$
  select r.price_id, count(*)::int from public.price_reports r
  where r.status = 'open' and auth.uid() is not null
  group by r.price_id
$$;
revoke all on function public.price_report_counts() from public, anon;
grant execute on function public.price_report_counts() to authenticated;

-- Para hacerte administrador (y ver los avisos en la app):
--   update public.profiles set is_admin = true where id = (select id from auth.users where email = 'TU_EMAIL');
