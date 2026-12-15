/* SuperCompara · conexión con Supabase: cuentas, sincronización y lectura de tickets en el servidor.
   Si config.js no tiene datos de Supabase, la app funciona solo en el dispositivo. */
window.SCCloud = (() => {
  const C = window.SC_CONFIG || {};
  const enabled = !!(C.supabaseUrl && C.supabaseAnonKey);
  const SB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
  const OUTBOX = 'supercompara.outbox';
  // Fotos de tiendas que no dejan enseñarlas desde otra web: se piden a través de la función "img" de Supabase.
  const PROXY_IMG = /^https:\/\/cdn-consum\.aktiosdigitalservices\.com\//;
  const imgSrc = u => enabled && PROXY_IMG.test(u || '') ? `${C.supabaseUrl.replace(/\/$/, '')}/functions/v1/img?u=${encodeURIComponent(u)}` : u;
  let sb = null, user = null, flushing = null;

  async function client() {
    if (!sb) {
      const m = await import(SB_URL);
      sb = m.createClient(C.supabaseUrl, C.supabaseAnonKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});
    }
    return sb;
  }
  const t = (fn) => async (...a) => { const r = await fn(...a); if (r.error) throw r.error; return r.data; };

  async function session() {
    const c = await client();
    const {data} = await c.auth.getSession();
    user = data.session?.user || null;
    return user;
  }
  const signIn = t(async (email, password) => (await client()).auth.signInWithPassword({email, password}));
  const signUp = t(async (email, password, name) => (await client()).auth.signUp({email, password,
    options: {data: {name}, emailRedirectTo: location.origin + location.pathname}}));
  const resetPassword = t(async (email) => (await client()).auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname}));
  const updatePassword = t(async (password) => (await client()).auth.updateUser({password}));
  async function signOut() { await (await client()).auth.signOut(); user = null; localStorage.removeItem(OUTBOX); }
  async function onAuth(cb) { (await client()).auth.onAuthStateChange((ev, s) => { user = s?.user || null; cb(ev, user); }); }

  // Descarga paginada (Supabase devuelve como mucho 1000 filas por petición).
  async function all(q) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const {data, error} = await q().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }
  async function pull() {
    const c = await client();
    await flush();
    const since = new Date(); since.setFullYear(since.getFullYear() - 1);
    const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
    const [products, prices, aliases, list, tickets, profile, usage, links, watches, shrinks, reports, reportCounts] = await Promise.all([
      all(() => c.from('products').select('id,name,brand,cat,amount,unit,ean,img,created_by').order('id')),
      all(() => c.from('prices').select('id,pid,sid,price,amount,unit,brand,ean,date,offer').gte('date', since.toISOString().slice(0, 10)).order('id')),
      all(() => c.from('aliases').select('key,pid').order('key')),
      all(() => c.from('list_items').select('pid,qty,done').eq('user_id', user.id).order('pid')),
      all(() => c.from('tickets').select('id,sid,date,total,lines').eq('user_id', user.id).order('date', {ascending: false})),
      c.from('profiles').select('name,home,cp,plan,premium_until,is_admin').eq('id', user.id).maybeSingle(),
      c.from('ai_usage').select('id', {count: 'exact', head: true}).eq('user_id', user.id).gte('created_at', month.toISOString()),
      // Vínculos con las tiendas online (si aún no se ha ejecutado precios-automaticos.sql, se ignora).
      all(() => c.from('product_links').select('pid,sid,ext_id,label').order('pid').order('sid')).catch(() => []),
      // Productos vigilados (si aún no se ha ejecutado alertas.sql, null: se quedan solo en este dispositivo).
      all(() => c.from('price_watches').select('pid,target').eq('user_id', user.id).order('pid')).catch(() => null),
      // Reduflación detectada en las tiendas online (si aún no se ha ejecutado reduflacion.sql, se ignora).
      c.from('store_changes').select('id,sid,ext_id,name,brand,ean,unit,old_amount,new_amount,old_price,new_price,changed_at')
        .gte('changed_at', since.toISOString()).order('changed_at', {ascending: false}).limit(500).then(r => r.data || [], () => []),
      // Avisos de precios erróneos: los tuyos (todos, si eres administrador) y cuántos tiene cada precio
      // (si aún no se ha ejecutado avisos-precios.sql, null: se quedan solo en este dispositivo).
      c.from('price_reports').select('id,price_id,pid,sid,reason,status,user_id,created_at').eq('status', 'open').order('created_at', {ascending: false}).limit(1000)
        .then(r => r.error ? null : r.data, () => null),
      c.rpc('price_report_counts').then(r => r.error ? [] : r.data || [], () => [])
    ]);
    if (profile.error) throw profile.error;
    const p = profile.data || {};
    const premium = p.plan === 'premium' && (!p.premium_until || new Date(p.premium_until) > new Date());
    return {products, prices, aliases, list, tickets, links, watches, shrinks, reports, reportCounts, profile: p,
      scans: {used: usage.count || 0, limit: premium ? (C.premiumScans || 100) : (C.freeScans || 3), premium}};
  }

  // Cola de cambios: se guarda en el móvil y se envía en orden; si no hay conexión, se reintenta luego.
  const readBox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch (e) { return []; } };
  const writeBox = b => { try { localStorage.setItem(OUTBOX, JSON.stringify(b)); } catch (e) {} };
  const pending = () => readBox().length;
  function queue(op) { if (!enabled || !user) return; const b = readBox(); b.push(op); writeBox(b); flush(); }
  const put = (table, row, conflict) => queue({op: 'put', table, row, conflict});
  const del = (table, match) => queue({op: 'del', table, match});
  const upd = (table, row, match) => queue({op: 'upd', table, row, match});
  async function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      const c = await client(); const failed = [];
      let b;
      while ((b = readBox()).length) {
        const o = b[0];
        let q = c.from(o.table);
        const where = x => Object.entries(o.match).reduce((y, [k, v]) => y.eq(k, v), x);
        q = o.op === 'put' ? q.upsert(o.row, o.conflict ? {onConflict: o.conflict} : undefined)
          : o.op === 'upd' ? where(q.update(o.row)) : where(q.delete());
        const {error} = await q;
        if (error && (!error.code || /fetch|network/i.test(error.message || ''))) break; // sin conexión: se reintenta luego
        if (error) failed.push({o, error});                                              // rechazado (permisos, datos): se descarta
        writeBox(readBox().slice(1));
      }
      if (failed.length) console.warn('Cambios rechazados por el servidor', failed);
      return failed;
    })().finally(() => { flushing = null; });
    return flushing;
  }
  addEventListener('online', () => { if (user) flush(); });

  async function uploadImage(pid, dataUrl) {
    const c = await client();
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${pid}-${Date.now().toString(36)}.jpg`;
    const {error} = await c.storage.from('product-images').upload(path, blob, {contentType: 'image/jpeg', cacheControl: '31536000'});
    if (error) throw error;
    return c.storage.from('product-images').getPublicUrl(path).data.publicUrl;
  }

  // Catálogo de las tiendas online (lo rellena cada noche la función sync-prices).
  const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'sin', 'y', 'en', 'para', 'por', 'al', 'a', 'un', 'una']);
  const sNorm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const stem = w => w.length > 5 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
  function searchWords(q) {
    return sNorm(q).split(/[^a-z0-9ñç]+/).filter(w => w.length >= 2 && !STOP.has(w)).map(stem).slice(0, 5);
  }
  // Fotos automáticas (imagenes.sql): el servidor rellena las que faltan y luego se leen.
  async function fillImages(pid) {
    const c = await client(); await flush();
    const {data, error} = await c.rpc('fill_product_images', {only_pid: pid || null});
    if (error) throw error;
    return +data || 0;
  }
  async function setImage(pid, url) {
    const c = await client(); const {data, error} = await c.rpc('set_product_image', {pid, url});
    if (error) throw error; return !!data;
  }
  async function productImgs(ids) {
    const c = await client(), out = [];
    for (let i = 0; i < ids.length; i += 150) {
      const {data, error} = await c.from('products').select('id,img').in('id', ids.slice(i, i + 150)).neq('img', '');
      if (error) throw error; out.push(...data);
    }
    return out;
  }
  // Todas las ofertas vigentes de las tiendas online (las que la sincronización ha visto en los últimos 4 días).
  async function storeOffers() {
    const c = await client(), since = new Date(Date.now() - 4 * 864e5).toISOString();
    const rows = await all(() => c.from('store_products').select('sid,ext_id,name,brand,ean,price,ref_price,ref_unit,amount,unit,img,url,offer,cat,search')
      .neq('offer', '').gte('seen_at', since).order('sid').order('ext_id'));
    return betterImgs(rows.map(r => ({...r, price: +r.price, amount: +r.amount, ref_price: r.ref_price == null ? null : +r.ref_price})));
  }
  // Foto preferida para un código de barras: Mercadona, Dia, otras tiendas y Consum la última (no deja enseñar sus fotos
  // desde otra web). Devuelve {ean: url}.
  const IMG_RANK = {mercadona: 0, dia: 1, consum: 3};
  async function imgsByEan(eans) {
    eans = [...new Set(eans.filter(e => /^\d{8,14}$/.test(e || '')))];
    const out = {}, best = {}, c = eans.length ? await client() : null;
    for (let i = 0; i < eans.length; i += 150) {
      const {data, error} = await c.from('store_products').select('sid,ean,img').in('ean', eans.slice(i, i + 150)).neq('img', '');
      if (error) throw error;
      for (const r of data) { const k = IMG_RANK[r.sid] ?? 2; if (best[r.ean] == null || k < best[r.ean]) { best[r.ean] = k; out[r.ean] = r.img; } }
    }
    return out;
  }
  // Cambia la foto de Consum por la de otra tienda con el mismo código de barras, si la hay.
  async function betterImgs(rows) {
    const need = rows.filter(r => r.sid === 'consum' && r.ean);
    if (!need.length) return rows;
    try { const m = await imgsByEan(need.map(r => r.ean)); need.forEach(r => { if (m[r.ean]) r.img = m[r.ean]; }); } catch (e) {}
    return rows;
  }
  async function searchStores(q, sid) {
    const words = searchWords(q);
    if (!words.length) return [];
    const c = await client();
    const since = new Date(Date.now() - 4 * 864e5).toISOString();
    let qb = c.from('store_products').select('sid,ext_id,name,brand,ean,price,ref_price,ref_unit,amount,unit,img,url,offer,cat').gte('seen_at', since);
    for (const w of words) qb = qb.ilike('search', `%${w}%`);
    if (sid) qb = qb.eq('sid', sid);
    const {data, error} = await qb.order('ref_price', {ascending: true, nullsFirst: false}).limit(80);
    if (error) throw error;
    // Primero los que empiezan por lo buscado; dentro de cada grupo, del más barato por kg/L/ud al más caro.
    const first = words[0];
    return (await betterImgs(data.map(r => ({...r, price: +r.price, amount: +r.amount, ref_price: r.ref_price == null ? null : +r.ref_price}))))
      .sort((a, b) => (sNorm(a.name).startsWith(first) ? 0 : 1) - (sNorm(b.name).startsWith(first) ? 0 : 1));
  }

  // El mismo producto en las otras tiendas: por código de barras y, si no, el más parecido por nombre (misma marca y
  // tamaño parecido primero). Devuelve las filas encontradas con how: 'ean' | 'brand' | 'like'.
  async function storeMatches(r) {
    const c = await client(), since = new Date(Date.now() - 4 * 864e5).toISOString();
    const sel = 'sid,ext_id,name,brand,ean,price,ref_price,ref_unit,amount,unit,img,url,offer,cat';
    const fix = rows => rows.map(x => ({...x, price: +x.price, amount: +x.amount, ref_price: x.ref_price == null ? null : +x.ref_price}));
    const out = [];
    const ean = String(r.ean || '');
    if (/^\d{8,14}$/.test(ean)) {
      const e0 = ean.replace(/^0+/, ''), eans = [...new Set([ean, e0, e0.padStart(13, '0'), e0.padStart(14, '0')])];
      const {data, error} = await c.from('store_products').select(sel).in('ean', eans).gte('seen_at', since).limit(40);
      if (error) throw error;
      out.push(...fix(data).map(x => ({...x, how: 'ean'})));
    }
    const bw = new Set(searchWords(r.brand || '')), words = searchWords(r.name).filter(w => !bw.has(w) && !/\d/.test(w));
    const seen = new Set(out.map(x => x.sid).concat(r.sid));
    for (const n of [...new Set([Math.min(words.length, 4), Math.min(words.length, 2)])].filter(n => n > 0)) {
      let qb = c.from('store_products').select(sel).gte('seen_at', since);
      for (const w of words.slice(0, n)) qb = qb.ilike('search', `%${w}%`);
      const {data, error} = await qb.order('ref_price', {ascending: true, nullsFirst: false}).limit(120);
      if (error) throw error;
      out.push(...fix(data).filter(x => !seen.has(x.sid) || !out.some(o => o.sid === x.sid && o.how === 'ean')).map(x => ({...x, how: 'like'})));
      if (new Set(out.map(x => x.sid)).size >= 3) break;
    }
    return betterImgs(out);
  }

  async function scanTicket(files) {
    const c = await client();
    const t0 = Date.now();
    const {data, error} = await c.functions.invoke('scan-ticket', {body: {files}});
    if (error && !(error.context instanceof Response)) {
      // No llegó respuesta: averiguar si la función arranca (GET de prueba) para dar un mensaje útil.
      const secs = Math.round((Date.now() - t0) / 1000);
      const probe = await c.functions.invoke('scan-ticket', {method: 'GET'}).catch(e => ({error: e}));
      let text;
      if (probe.error) text = `La función "scan-ticket" no responde (ni siquiera a una prueba). Suele ser que el despliegue falló o el código se pegó incompleto: vuelve a pegarlo y pulsa Deploy, y mira Edge Functions → scan-ticket → Logs. (${error.name})`;
      else if (probe.data && probe.data.ok === false) text = probe.data.message;
      else if (secs >= 100) text = `El servidor cortó la lectura a los ${secs} s (límite de tiempo de Supabase). Prueba con menos capturas o con un modelo más rápido (secreto AI_MODEL, p. ej. gpt-4.1-mini).`;
      else text = `La función responde (${probe.data?.provider || '?'} · ${probe.data?.model || '?'}), pero la lectura falló a los ${secs} s sin respuesta. Mira Edge Functions → scan-ticket → Logs y pásame el error que aparezca.`;
      const err = new Error(text); err.status = 0; throw err;
    }
    if (error) {
      // Traducir el error a algo útil: código HTTP + mensaje del servidor si lo hay.
      const res = error.context instanceof Response ? error.context : null;
      const status = res?.status;
      let info = {};
      if (res) { const txt = await res.text().catch(() => ''); try { info = JSON.parse(txt); } catch (e) { info = {message: txt.slice(0, 200)}; } }
      const known = {
        401: 'Tu sesión ha caducado: cierra sesión y vuelve a entrar.',
        404: 'La función "scan-ticket" no existe en Supabase: revisa que esté desplegada con ese nombre exacto.',
        413: 'Las imágenes pesan demasiado: prueba con menos capturas.',
        504: 'El servidor tardó demasiado en leer el ticket. Prueba de nuevo o sube menos capturas.',
        546: 'El servidor tardó demasiado en leer el ticket. Prueba de nuevo o sube menos capturas.'
      };
      let text = info.error === 'quota' ? 'Sin escaneos este mes.'
        : info.error && info.message ? info.message
        : known[status] || (status ? `El servidor respondió con error ${status}${info.message ? ': ' + info.message : ''}.`
        : `No se pudo conectar con el servidor (${error.name}: ${error.message}).`);
      const err = new Error(text);
      Object.assign(err, info, {status});
      throw err;
    }
    return data;
  }

  return {enabled, session, signIn, signUp, signOut, resetPassword, updatePassword, onAuth, pull, put, del, upd, flush, pending, uploadImage, scanTicket, searchStores, storeMatches, searchWords, storeOffers, fillImages, productImgs, setImage, imgSrc, imgsByEan,
    get user() { return user; }};
})();
