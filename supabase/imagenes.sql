-- SuperCompara · fotos automáticas de los productos
-- Pégalo entero en Supabase → SQL Editor → New query → Run, DESPUÉS de precios-automaticos.sql. Se puede ejecutar más de una vez.
-- Pone foto a los productos que no tienen, sacándola del catálogo de Mercadona, Consum y Dia:
--   1) del producto de la tienda con el que está vinculado,  2) del que tiene el mismo código de barras,
--   3) del más parecido por nombre y de la misma categoría (para los genéricos que vienen de los tickets: "Banana", "Leche entera"…).
-- Las fotos de Open Food Facts (las suben los usuarios: a veces con la mano, encima de la mesa…) y las de Consum se cambian
-- por la de estudio de Mercadona, Dia u otra tienda cuando el producto está vinculado con ella o tiene el mismo código de barras.
-- Nunca cambia las fotos que haces tú.

create or replace function public.fill_product_images(only_pid text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int := 0; k int; r record; q text; q1 text; im text;
begin
  -- 1) Productos vinculados con una tienda. Orden de preferencia de las fotos: Mercadona, Dia, otras tiendas, Consum
  --    (Consum no deja enseñar sus fotos desde otra web) y, en último lugar, Open Food Facts.
  update public.products p set img = s.img
  from (select distinct on (l.pid) l.pid, sp.img
        from public.product_links l join public.store_products sp on sp.sid = l.sid and sp.ext_id = l.ext_id
        where sp.img <> ''
        order by l.pid, case l.sid when 'mercadona' then 0 when 'dia' then 1 when 'consum' then 3 else 2 end) s
  where p.id = s.pid and (p.img = '' or p.img ~ '^https://(images|static)\.openfoodfacts\.org/'
         or (p.img like 'https://cdn-consum.%' and s.img not like 'https://cdn-consum.%')) and p.img <> s.img
    and (only_pid is null or p.id = only_pid);
  get diagnostics k = row_count; n := n + k;

  -- 2) Mismo código de barras.
  update public.products p set img = s.img
  from (select distinct on (ean) ean, img from public.store_products
        where ean ~ '^[0-9]{8,14}$' and img <> '' order by ean, case sid when 'mercadona' then 0 when 'dia' then 1 when 'consum' then 3 else 2 end) s
  where p.ean <> '' and p.ean = s.ean and (p.img = '' or p.img ~ '^https://(images|static)\.openfoodfacts\.org/'
         or (p.img like 'https://cdn-consum.%' and s.img not like 'https://cdn-consum.%')) and p.img <> s.img
    and (only_pid is null or p.id = only_pid);
  get diagnostics k = row_count; n := n + k;

  -- 3) Por nombre: el producto de la tienda más parecido, de la misma categoría.
  for r in select id, name, cat from public.products
           where img = '' and (only_pid is null or id = only_pid) order by created_at desc limit 400 loop
    q := lower(translate(r.name, 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc'));
    q := regexp_replace(q, '[^a-z0-9 ]', ' ', 'g');
    q := trim(regexp_replace(regexp_replace(q, '\m(de|del|la|el|los|las|para|con|sin|y|en|al|a|pieza|aprox|granel)\M', ' ', 'g'), '\s+', ' ', 'g'));
    continue when length(q) < 3;
    -- Primero con la primera palabra ("leche entera"); si no, con la más larga ("carne añojo guisar" → añojo).
    im := null;
    foreach q1 in array array[split_part(q, ' ', 1),
      (select w from unnest(string_to_array(q, ' ')) w where length(w) >= 4 order by length(w) desc limit 1)] loop
      continue when q1 is null or length(q1) < 3;
      select sp.img into im
      from public.store_products sp
      where sp.img <> '' and sp.seen_at > now() - interval '7 days'
        and (sp.cat = r.cat or r.cat = 'Otros')
        and sp.search like '%' || q1 || '%'
        and extensions.word_similarity(q, sp.search) >= 0.4
      order by (sp.search like q1 || '%') desc,
               extensions.word_similarity(q, sp.search) desc,
               (sp.sid = 'mercadona') desc, (sp.sid = 'consum'), length(sp.search)
      limit 1;
      exit when im is not null;
    end loop;
    if im is not null then
      update public.products set img = im where id = r.id and img = '';
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.fill_product_images(text) from public, anon;
-- La app la llama al crear un producto (solo rellena fotos vacías, así que no hay riesgo).
grant execute on function public.fill_product_images(text) to authenticated, service_role;

-- Poner una foto a un producto que no tiene, aunque lo haya creado otra persona (la app la busca en Open Food Facts
-- por el código de barras). Solo si está vacía y solo fotos de Open Food Facts o de las tiendas.
create or replace function public.set_product_image(pid text, url text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or url !~ '^https://(images\.openfoodfacts\.org|static\.openfoodfacts\.org|prod-mercadona\.imgix\.net|cdn-consum\.aktiosdigitalservices\.com|www\.dia\.es)/' then
    return false;
  end if;
  update public.products set img = url where id = pid and img = '';
  return found;
end $$;
revoke all on function public.set_product_image(text, text) from public, anon;
grant execute on function public.set_product_image(text, text) to authenticated;

-- Cada noche, después de actualizar los precios (3:55 en invierno; 2:55 UTC).
select cron.schedule('fill-images', '55 2 * * *', 'select public.fill_product_images()');

-- Ahora mismo, para los productos que ya tienes:
select public.fill_product_images() as fotos_puestas;
