-- SuperCompara · esquema de base de datos para Supabase
-- Pégalo entero en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.

-- ---------- Perfiles (uno por cuenta) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  home text not null default 'consum',
  cp text not null default '',
  plan text not null default 'free' check (plan in ('free', 'premium')),
  premium_until timestamptz,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- ---------- Catálogo y precios (compartidos entre todos los usuarios) ----------
create table if not exists public.products (
  id text primary key,
  name text not null,
  brand text not null default '',
  cat text not null default 'Otros',
  amount numeric not null default 1,
  unit text not null default 'ud',
  ean text not null default '',
  img text not null default '',
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists products_ean on public.products (ean) where ean <> '';

create table if not exists public.prices (
  id text primary key,
  pid text not null references public.products on delete cascade,
  sid text not null,
  price numeric not null check (price > 0 and price < 10000),
  amount numeric not null default 1,
  unit text not null default 'ud',
  brand text not null default '',
  ean text not null default '',
  date date not null default current_date,
  offer text not null default '',
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists prices_pid_sid_date on public.prices (pid, sid, date desc);

-- Texto del ticket → producto (por tienda). Se aprende de las revisiones de todos.
create table if not exists public.aliases (
  key text primary key,
  pid text not null references public.products on delete cascade,
  created_by uuid default auth.uid() references auth.users on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------- Datos personales (cada usuario solo ve los suyos) ----------
create table if not exists public.list_items (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pid text not null references public.products on delete cascade,
  qty numeric not null default 1,
  done boolean not null default false,
  primary key (user_id, pid)
);

create table if not exists public.tickets (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sid text not null,
  date date not null,
  total numeric not null default 0,
  lines jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists tickets_user_date on public.tickets (user_id, date desc);

-- Registro de cada lectura de ticket con IA (para el límite mensual y para ver el coste real).
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_date on public.ai_usage (user_id, created_at desc);

-- ---------- Seguridad (Row Level Security) ----------
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.prices enable row level security;
alter table public.aliases enable row level security;
alter table public.list_items enable row level security;
alter table public.tickets enable row level security;
alter table public.ai_usage enable row level security;

-- Nadie sin cuenta puede leer ni escribir nada.
revoke all on public.profiles, public.products, public.prices, public.aliases, public.list_items, public.tickets, public.ai_usage from anon;

-- Perfil: cada uno lee el suyo y solo puede cambiar nombre, súper habitual y código postal (nunca el plan).
drop policy if exists "perfil propio" on public.profiles;
create policy "perfil propio" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists "editar perfil propio" on public.profiles;
create policy "editar perfil propio" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke insert, update, delete on public.profiles from authenticated;
grant update (name, home, cp) on public.profiles to authenticated;

-- Catálogo, precios y alias: todos leen; cada uno añade; solo el autor (o un admin) cambia o borra.
do $$
declare t text;
begin
  foreach t in array array['products', 'prices', 'aliases'] loop
    execute format('drop policy if exists "leer" on public.%I', t);
    execute format('create policy "leer" on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists "añadir" on public.%I', t);
    execute format('create policy "añadir" on public.%I for insert to authenticated with check (created_by = auth.uid())', t);
    execute format('drop policy if exists "cambiar" on public.%I', t);
    execute format('create policy "cambiar" on public.%I for update to authenticated using (created_by = auth.uid() or public.is_admin())', t);
    execute format('drop policy if exists "borrar" on public.%I', t);
    execute format('create policy "borrar" on public.%I for delete to authenticated using (created_by = auth.uid() or public.is_admin())', t);
  end loop;
end $$;
-- Un alias puede corregirlo cualquiera (si otro usuario lo relacionó mal).
drop policy if exists "cambiar" on public.aliases;
create policy "cambiar" on public.aliases for update to authenticated using (true) with check (created_by = auth.uid());

-- Lista y tickets: solo los propios.
drop policy if exists "propios" on public.list_items;
create policy "propios" on public.list_items for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "propios" on public.tickets;
create policy "propios" on public.tickets for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Uso de IA: cada uno ve el suyo; solo el servidor (función scan-ticket) escribe.
drop policy if exists "ver uso propio" on public.ai_usage;
create policy "ver uso propio" on public.ai_usage for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.ai_usage from authenticated;

-- ---------- Fotos de productos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "subir fotos" on storage.objects;
create policy "subir fotos" on storage.objects for insert to authenticated with check (bucket_id = 'product-images');
drop policy if exists "cambiar fotos propias" on storage.objects;
create policy "cambiar fotos propias" on storage.objects for update to authenticated using (bucket_id = 'product-images' and owner = auth.uid());
