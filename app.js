/* SuperCompara — fase 1: catálogo, precios por súper, lista optimizada, escáner. */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const eur = n => n == null || isNaN(n) ? '—' : n.toLocaleString('es-ES', {style:'currency', currency:'EUR'});
const KEY = 'supercompara.v1';
const STALE_DAYS = 60;

const DEFAULT_STORES = [
  ['mercadona','Mercadona','#0a8a3a'],['consum','Consum','#f08a00'],['carrefour','Carrefour','#1f5fc9'],
  ['lidl','Lidl','#0b4ea2'],['aldi','Aldi','#1b2a5c'],['dia','Dia','#e0161e'],['alcampo','Alcampo','#c4161c'],
  ['supercor','Supercor','#3a7d44'],['masymas','Masymas','#b5122f'],['eroski','Eroski','#9c1d2a']
].map(([id,name,color]) => ({id, name, color, on: true}));
const CATS = ['Frutas y verduras','Carne y pescado','Lácteos y huevos','Panadería','Despensa','Bebidas','Congelados','Limpieza','Higiene','Bebé y mascotas','Otros'];
const UNITS = ['ud','kg','g','l','ml'];

/* ---------- Datos ---------- */
function seed() {
  // Precios FICTICIOS de ejemplo para enseñar cómo funciona. No son precios reales.
  const P = [
    ['Leche entera','Lácteos y huevos',1,'l',{mercadona:.95,consum:.99,carrefour:.92,lidl:.89,dia:.97,aldi:.89}],
    ['Huevos L','Lácteos y huevos',12,'ud',{mercadona:2.75,consum:2.95,carrefour:2.69,lidl:2.59,dia:2.85}],
    ['Aceite de oliva virgen extra','Despensa',1,'l',{mercadona:7.95,consum:8.25,carrefour:7.59,lidl:7.49,aldi:7.69,dia:8.10}],
    ['Arroz redondo','Despensa',1,'kg',{mercadona:1.35,consum:1.45,carrefour:1.29,lidl:1.25,dia:1.39}],
    ['Pechuga de pollo','Carne y pescado',1,'kg',{mercadona:6.90,consum:7.25,carrefour:6.75,lidl:6.99}],
    ['Plátano de Canarias','Frutas y verduras',1,'kg',{mercadona:2.45,consum:2.59,carrefour:2.29,lidl:2.39,aldi:2.35}],
    ['Pan de molde','Panadería',.45,'kg',{mercadona:1.20,consum:1.35,carrefour:1.15,lidl:1.09,dia:1.25}],
    ['Café molido natural','Despensa',.25,'kg',{mercadona:2.90,consum:3.15,carrefour:2.85,lidl:2.79,aldi:2.75}],
    ['Detergente líquido 40 lavados','Limpieza',1,'ud',{mercadona:5.50,consum:6.20,carrefour:5.95,lidl:4.99,dia:5.75}],
    ['Agua mineral 6×1,5 L','Bebidas',9,'l',{mercadona:1.74,consum:1.95,carrefour:1.68,lidl:1.59,aldi:1.62}]
  ];
  const s = {v:1, sample:true, stores:DEFAULT_STORES, home:'consum', products:[], prices:[], list:[]};
  const d = new Date(); d.setDate(d.getDate()-5);
  const date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  P.forEach(([name,cat,amount,unit,pr], i) => {
    const id = uid() + i;
    s.products.push({id, name, brand:'', cat, amount, unit, ean:'', img:''});
    Object.entries(pr).forEach(([sid,price]) => s.prices.push({id:uid()+sid, pid:id, sid, price, amount, unit, brand:'', date, offer:''}));
    if (i < 7) s.list.push({pid:id, qty: i===4 ? 2 : 1, done:false});
  });
  return s;
}
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.v === 1) return d; } catch (e) {}
  return seed();
}
let S = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

const store = sid => S.stores.find(s => s.id === sid) || {id:sid, name:sid, color:'#888'};
const prod = pid => S.products.find(p => p.id === pid);
const activeStores = () => S.stores.filter(s => s.on);

/* ---------- Precios por unidad ---------- */
function base(amount, unit) {
  const a = +amount || 1;
  if (unit === 'g') return [a/1000,'kg'];
  if (unit === 'ml') return [a/1000,'l'];
  return [a, unit || 'ud'];
}
const unitLabel = u => ({kg:'€/kg', l:'€/L', ud:'€/ud'}[u] || '€/' + u);
function unitPrice(e) { const [q,u] = base(e.amount, e.unit); return {v: e.price / q, u}; }
function latest(pid, sid) {
  let best = null;
  for (const e of S.prices) if (e.pid === pid && e.sid === sid && (!best || e.date > best.date || (e.date === best.date && e.id > best.id))) best = e;
  return best;
}
function daysOld(date) { return Math.round((new Date(today()) - new Date(date)) / 864e5); }
/* Coste de comprar qty "unidades de referencia" del producto en una tienda */
function costAt(pid, qty, sid) {
  const p = prod(pid), e = latest(pid, sid);
  if (!p || !e) return null;
  const [pq, pu] = base(p.amount, p.unit), up = unitPrice(e);
  return up.u === pu ? qty * pq * up.v : qty * e.price;
}
function bestFor(pid) {
  let b = null;
  for (const s of activeStores()) {
    const e = latest(pid, s.id); if (!e) continue;
    const up = unitPrice(e);
    if (!b || up.v < b.up.v) b = {s, e, up};
  }
  return b;
}

/* ---------- Optimización de la lista ---------- */
function optimize() {
  const items = S.list.filter(i => prod(i.pid));
  const stores = activeStores();
  const C = {}; // C[sid][k] = coste del artículo k en sid
  stores.forEach(s => C[s.id] = items.map(i => costAt(i.pid, i.qty, s.id)));
  const plan = sids => {
    let total = 0, miss = [], lines = {};
    items.forEach((it, k) => {
      let bs = null;
      sids.forEach(sid => { const c = C[sid][k]; if (c != null && (bs == null || c < C[bs][k])) bs = sid; });
      if (bs == null) miss.push(it); else { total += C[bs][k]; (lines[bs] ||= []).push({it, c: C[bs][k]}); }
    });
    return {sids, total, miss, lines};
  };
  const rank = (a, b) => a.miss.length - b.miss.length || a.total - b.total;
  const singles = stores.map(s => plan([s.id])).sort(rank);
  const pairs = [];
  for (let i = 0; i < stores.length; i++) for (let j = i+1; j < stores.length; j++) pairs.push(plan([stores[i].id, stores[j].id]));
  pairs.sort(rank);
  const all = plan(stores.map(s => s.id));
  const home = S.home && C[S.home] ? plan([S.home]) : null;
  return {items, singles, pair: pairs[0], all, home};
}

/* ---------- UI helpers ---------- */
let tab = 'lista', catFilter = '', query = '', shopStore = '';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2200); }
function openDlg(html) { $('#dlgBody').innerHTML = html; const d = $('#dlg'); if (!d.open) d.showModal(); }
function closeDlg() { $('#dlg').close(); }
const sizeTxt = p => `${String(p.amount).replace('.', ',')} ${p.unit === 'l' ? 'L' : p.unit}`;
const storeOpts = (sel, all) => (all ? S.stores : activeStores()).map(s => `<option value="${esc(s.id)}"${s.id===sel?' selected':''}>${esc(s.name)}</option>`).join('');

function render() {
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#hdrInfo').textContent = `${S.products.length} productos · ${activeStores().length} súper`;
  const v = $('#view');
  if (tab === 'lista') v.innerHTML = viewLista();
  else if (tab === 'productos') v.innerHTML = viewProductos();
  else if (tab === 'tienda') v.innerHTML = viewTienda();
  else v.innerHTML = viewAjustes();
}
const sampleBanner = () => S.sample ? `<div class="banner">Estás viendo <b>datos de ejemplo con precios inventados</b>. Bórralos en <b>Ajustes</b> cuando empieces con los tuyos.</div>` : '';

/* ---------- Vista: Lista ---------- */
function ticket(title, color, lines, total, note) {
  return `<div class="ticket"><h4>${color ? `<span class="dot" style="background:${esc(color)}"></span>` : ''}${esc(title)}</h4>
    ${lines.map(l => `<div class="tl"><span>${esc(l[0])}</span><span class="num">${l[1]}</span></div>`).join('')}
    <div class="tl tot"><span>Total</span><span class="num">${eur(total)}</span></div>${note ? `<p class="mute" style="margin:6px 0 0">${note}</p>` : ''}</div>`;
}
function planTickets(pl) {
  return Object.entries(pl.lines).map(([sid, ls]) => {
    const t = ls.reduce((a, l) => a + l.c, 0);
    return ticket(store(sid).name, store(sid).color, ls.map(l => [`${l.it.qty}× ${prod(l.it.pid).name}`, eur(l.c)]), t);
  }).join('');
}
function viewLista() {
  const o = optimize();
  const names = S.products.map(p => `<option value="${esc(p.name)}">`).join('');
  let h = sampleBanner() + `<h2>Lista de la compra</h2>
  <form id="addList" class="row card" autocomplete="off">
    <input id="addListName" list="prodNames" placeholder="Añadir producto…" class="grow" style="width:auto">
    <input id="addListQty" type="number" min="1" value="1" style="width:72px" aria-label="Cantidad">
    <button class="pri">Añadir</button><datalist id="prodNames">${names}</datalist>
  </form>`;
  if (!o.items.length) return h + `<div class="empty">Tu lista está vacía. Añade productos aquí o desde <b>Productos</b>.</div>`;
  h += `<div class="card">${o.items.map((it) => {
    const p = prod(it.pid), b = bestFor(it.pid);
    return `<div class="item${it.done?' done':''}">
      <input type="checkbox" data-act="toggle" data-pid="${esc(it.pid)}" ${it.done?'checked':''} style="width:22px;min-height:22px" aria-label="Comprado">
      <div class="grow"><div class="name">${esc(p.name)}</div><div class="mute">${esc(sizeTxt(p))}${b ? ` · más barato en <b>${esc(b.s.name)}</b>` : ' · <span class="tag warn">sin precios</span>'}</div></div>
      <button class="sm" data-act="qty" data-d="-1" data-pid="${esc(it.pid)}" aria-label="Menos">−</button><b class="num">${it.qty}</b>
      <button class="sm" data-act="qty" data-d="1" data-pid="${esc(it.pid)}" aria-label="Más">+</button></div>`;
  }).join('')}
  <div class="row" style="margin-top:8px"><button class="sm" data-act="clearDone">Quitar comprados</button><button class="sm" data-act="clearList">Vaciar lista</button></div></div>`;

  const best1 = o.singles[0], pair = o.pair, all = o.all, home = o.home;
  const ref = home && !home.miss.length ? home : null;
  const saving = (pl) => ref && !pl.miss.length ? ref.total - pl.total : null;
  const sv = pair ? saving(pair) : null;
  h += `<h3>¿Dónde me sale más barata?</h3>`;
  if (best1) {
    const s1 = saving(best1);
    h += `<div class="card"><div class="mute">Comprando todo en una sola tienda</div>
      <div class="row" style="align-items:baseline"><span class="big">${eur(best1.total)}</span><span><span class="dot" style="background:${esc(store(best1.sids[0]).color)}"></span> <b>${esc(store(best1.sids[0]).name)}</b></span></div>
      ${best1.miss.length ? `<p class="mute">Faltan precios de: ${best1.miss.map(i => esc(prod(i.pid).name)).join(', ')}</p>` : ''}
      ${s1 > 0.005 ? `<p><span class="tag">Ahorras ${eur(s1)}</span> frente a ${esc(store(S.home).name)} (${eur(ref.total)})</p>` : ''}</div>`;
  }
  if (pair && pair.total < best1.total - 0.005 && Object.keys(pair.lines).length === 2) {
    h += `<div class="card"><div class="mute">Repartiendo la compra entre dos tiendas</div>
      <div class="row" style="align-items:baseline"><span class="big">${eur(pair.total)}</span>${sv > 0.005 ? `<span class="tag">Ahorras ${eur(sv)}</span>` : ''}</div>
      <p class="mute">${eur(best1.total - pair.total)} menos que ir solo a ${esc(store(best1.sids[0]).name)}. Compensa si las dos te pillan cerca.</p>
      <div class="opt cols">${planTickets(pair)}</div></div>`;
  }
  h += `<details class="card"><summary><b>Precio mínimo posible</b> (cada producto en su tienda más barata): ${eur(all.total)}</summary><div class="opt cols" style="margin-top:10px">${planTickets(all)}</div></details>`;
  h += `<details class="card"><summary><b>Ranking de tiendas</b></summary><table><thead><tr><th>Tienda</th><th class="num">Total</th><th class="num">Faltan</th></tr></thead><tbody>
    ${o.singles.map((p,i) => `<tr class="${i===0?'best':''}"><td><span class="dot" style="background:${esc(store(p.sids[0]).color)}"></span> ${esc(store(p.sids[0]).name)}</td><td class="num">${eur(p.total)}</td><td class="num">${p.miss.length || ''}</td></tr>`).join('')}
    </tbody></table><p class="mute">Si una tienda no tiene precio para algún producto, su total no lo incluye.</p></details>`;
  return h;
}

/* ---------- Vista: Productos ---------- */
function viewProductos() {
  const q = query.toLowerCase();
  const list = S.products.filter(p => (!catFilter || p.cat === catFilter) && (!q || (p.name + ' ' + p.brand + ' ' + p.ean).toLowerCase().includes(q)));
  const used = CATS.filter(c => S.products.some(p => p.cat === c));
  let h = sampleBanner() + `<h2>Productos</h2>
    <div class="row" style="margin-bottom:10px"><input id="q" type="search" placeholder="Buscar por nombre, marca o código" value="${esc(query)}" class="grow" style="width:auto">
    <button data-act="scanFind" aria-label="Escanear para buscar">Escanear</button><button class="pri" data-act="newProd">Nuevo</button></div>
    <div class="chips"><button class="chip btn${!catFilter?' on':''}" data-act="cat" data-c="">Todas</button>${used.map(c => `<button class="chip btn${catFilter===c?' on':''}" data-act="cat" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
  if (!list.length) return h + `<div class="empty">No hay productos${q||catFilter?' con ese filtro':''}. Pulsa <b>Nuevo</b> o escanea un código.</div>`;
  const groups = {};
  list.forEach(p => (groups[p.cat] ||= []).push(p));
  for (const c of [...CATS, ...Object.keys(groups).filter(c => !CATS.includes(c))]) {
    if (!groups[c]) continue;
    h += `<h3>${esc(c)}</h3><div class="card">` + groups[c].sort((a,b) => a.name.localeCompare(b.name, 'es')).map(p => {
      const b = bestFor(p.id), inList = S.list.some(i => i.pid === p.id);
      return `<div class="item">${p.img ? `<img class="thumb" src="${esc(p.img)}" alt="">` : ''}
        <button class="ghost grow" style="text-align:left;padding:0" data-act="openProd" data-pid="${esc(p.id)}"><div class="name">${esc(p.name)}</div>
        <div class="mute">${esc([p.brand, sizeTxt(p)].filter(Boolean).join(' · '))}${b ? ` · desde <b>${eur(b.up.v)}</b> ${unitLabel(b.up.u)} en ${esc(b.s.name)}` : ''}</div></button>
        <button class="sm" data-act="addList" data-pid="${esc(p.id)}">${inList ? 'En lista ✓' : '+ Lista'}</button></div>`;
    }).join('') + `</div>`;
  }
  return h;
}

function prodForm(p) {
  p = p || {id:'', name:'', brand:'', cat:'Despensa', amount:1, unit:'ud', ean:'', img:''};
  return `<div class="hd"><h2>${p.id ? 'Editar producto' : 'Nuevo producto'}</h2><button class="ghost" data-act="close" aria-label="Cerrar">✕</button></div>
  <form id="prodForm" data-pid="${esc(p.id)}">
    <label for="fEan">Código de barras (opcional)</label>
    <div class="row"><input id="fEan" inputmode="numeric" value="${esc(p.ean)}" class="grow" style="width:auto"><button type="button" data-act="scanForm">Escanear</button></div>
    <p class="mute" id="offMsg"></p>
    <label for="fName">Nombre genérico (para comparar entre marcas)</label><input id="fName" required value="${esc(p.name)}" placeholder="Leche entera">
    <label for="fBrand">Marca habitual (opcional)</label><input id="fBrand" value="${esc(p.brand)}" placeholder="Hacendado, Pascual…">
    <div class="grid3"><div><label for="fCat">Categoría</label><select id="fCat">${CATS.map(c => `<option${c===p.cat?' selected':''}>${esc(c)}</option>`).join('')}</select></div>
    <div><label for="fAmt">Cantidad</label><input id="fAmt" type="number" step="any" min="0" value="${esc(p.amount)}"></div>
    <div><label for="fUnit">Unidad</label><select id="fUnit">${UNITS.map(u => `<option${u===p.unit?' selected':''}>${u}</option>`).join('')}</select></div></div>
    <input type="hidden" id="fImg" value="${esc(p.img)}">
    <div class="row" style="margin-top:16px"><button class="pri grow">Guardar</button>${p.id ? `<button type="button" data-act="delProd" data-pid="${esc(p.id)}">Borrar</button>` : ''}</div>
  </form>`;
}

function prodDetail(pid) {
  const p = prod(pid); if (!p) return closeDlg();
  const rows = S.stores.map(s => ({s, e: latest(pid, s.id)})).filter(r => r.e || r.s.on)
    .map(r => ({...r, up: r.e ? unitPrice(r.e) : null})).sort((a,b) => (a.up ? a.up.v : 1e9) - (b.up ? b.up.v : 1e9));
  const hist = S.prices.filter(e => e.pid === pid).sort((a,b) => b.date.localeCompare(a.date)).slice(0, 30);
  openDlg(`<div class="hd"><h2>${esc(p.name)}</h2><button class="sm" data-act="editProd" data-pid="${esc(pid)}">Editar</button><button class="ghost" data-act="close" aria-label="Cerrar">✕</button></div>
    <p class="mute" style="margin-top:0">${esc([p.brand, sizeTxt(p), p.cat, p.ean].filter(Boolean).join(' · '))}</p>
    <table><thead><tr><th>Tienda</th><th class="num">Precio</th><th class="num">Por unidad</th><th class="num">Fecha</th></tr></thead><tbody>
    ${rows.map((r,i) => `<tr class="${i===0&&r.e?'best':''}"><td><span class="dot" style="background:${esc(r.s.color)}"></span> ${esc(r.s.name)}${r.e&&r.e.brand?`<div class="mute">${esc(r.e.brand)} · ${esc(String(r.e.amount).replace('.',','))} ${esc(r.e.unit)}</div>`:''}${r.e&&r.e.offer?`<div><span class="tag warn">${esc(r.e.offer)}</span></div>`:''}</td>
      <td class="num">${r.e ? eur(r.e.price) : '—'}</td><td class="num">${r.up ? eur(r.up.v) + '<br><span class="mute">' + unitLabel(r.up.u) + '</span>' : ''}</td>
      <td class="num">${r.e ? `<span class="${daysOld(r.e.date) > STALE_DAYS ? 'tag warn' : 'mute'}">${esc(r.e.date.slice(5).split('-').reverse().join('/'))}</span>` : ''}</td></tr>`).join('')}
    </tbody></table>
    <h3>Añadir precio</h3>${priceForm(pid, S.home)}
    ${hist.length ? `<details style="margin-top:14px"><summary>Historial (${hist.length})</summary><table><tbody>${hist.map(e => `<tr><td>${esc(e.date)}</td><td>${esc(store(e.sid).name)}</td><td class="num">${eur(e.price)}</td><td class="num"><button class="sm ghost" data-act="delPrice" data-id="${esc(e.id)}" data-pid="${esc(pid)}" aria-label="Borrar precio">✕</button></td></tr>`).join('')}</tbody></table></details>` : ''}
    <div class="row" style="margin-top:14px"><button class="pri grow" data-act="addList" data-pid="${esc(pid)}">${S.list.some(i=>i.pid===pid)?'Ya está en la lista ✓':'Añadir a la lista'}</button></div>`);
}
function priceForm(pid, sid) {
  const p = prod(pid);
  return `<form id="priceForm" data-pid="${esc(pid)}">
    <div class="grid2"><div><label for="pStore">Tienda</label><select id="pStore">${storeOpts(sid, true)}</select></div>
    <div><label for="pPrice">Precio (€)</label><input id="pPrice" type="number" step="0.01" min="0" inputmode="decimal" required></div></div>
    <div class="grid3"><div><label for="pBrand">Marca en esa tienda</label><input id="pBrand" placeholder="Hacendado…" value=""></div>
    <div><label for="pAmt">Cantidad</label><input id="pAmt" type="number" step="any" min="0" value="${esc(p.amount)}"></div>
    <div><label for="pUnit">Unidad</label><select id="pUnit">${UNITS.map(u => `<option${u===p.unit?' selected':''}>${u}</option>`).join('')}</select></div></div>
    <div class="grid2"><div><label for="pDate">Fecha</label><input id="pDate" type="date" value="${today()}"></div>
    <div><label for="pOffer">Oferta (opcional)</label><input id="pOffer" placeholder="2ª ud -50%"></div></div>
    <button class="pri" style="margin-top:12px;width:100%">Guardar precio</button></form>`;
}

/* ---------- Vista: En tienda (registro rápido de precios) ---------- */
function viewTienda() {
  shopStore = shopStore || S.home || activeStores()[0]?.id || '';
  const recent = S.prices.filter(e => e.sid === shopStore && e.date === today()).slice(-8).reverse();
  return `<h2>Estoy en el súper</h2><p class="mute">Elige la tienda, escanea cada producto y apunta su precio. Así tus comparaciones se basan en precios reales y recientes.</p>
    <div class="card"><label for="shopStore" style="margin-top:0">Tienda</label><select id="shopStore">${storeOpts(shopStore)}</select>
    <div class="row" style="margin-top:12px"><button class="pri grow" data-act="scanShop">Escanear producto</button><button data-act="searchShop">Buscar en mi catálogo</button></div></div>
    <h3>Apuntados hoy en ${esc(store(shopStore).name)}</h3>
    ${recent.length ? `<div class="card">${recent.map(e => `<div class="item"><div class="grow name">${esc(prod(e.pid)?.name || '?')}</div><b class="num">${eur(e.price)}</b></div>`).join('')}</div>` : `<div class="empty">Todavía nada hoy.</div>`}
    <div class="card"><b>Próximamente:</b> escanear el ticket de compra (foto o ticket digital de Consum) para apuntar todos los precios de golpe.</div>`;
}

/* ---------- Vista: Ajustes ---------- */
function viewAjustes() {
  return `<h2>Ajustes</h2>
    <div class="card"><label for="home" style="margin-top:0">Mi súper habitual (para calcular el ahorro)</label><select id="home">${storeOpts(S.home, true)}</select></div>
    <h3>Supermercados</h3><div class="card">${S.stores.map(s => `<div class="item"><span class="dot" style="background:${esc(s.color)}"></span><span class="grow">${esc(s.name)}</span>
      <label style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="storeOn" data-sid="${esc(s.id)}" ${s.on?'checked':''} style="width:22px;min-height:22px"> Comparar</label></div>`).join('')}
      <form id="addStore" class="row" style="margin-top:10px"><input id="newStore" placeholder="Añadir otro súper (Covirán, Spar…)" class="grow" style="width:auto"><button>Añadir</button></form></div>
    <h3>Copia de seguridad</h3><div class="card"><p class="mute" style="margin-top:0">Tus datos se guardan solo en este dispositivo. Exporta una copia para no perderlos o para pasarlos a otro móvil.</p>
      <div class="row"><button data-act="export">Exportar</button><label class="btn" style="margin:0;display:inline-flex;align-items:center;color:var(--ink)">Importar archivo<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
      <textarea id="exportBox" hidden readonly></textarea></div>
    <h3>Borrar datos</h3><div class="card"><div class="row">${S.sample ? `<button data-act="clearSample">Borrar datos de ejemplo</button>` : ''}<button data-act="resetAll">Borrar todo</button></div></div>
    <p class="mute">SuperCompara · versión 0.1 (fase 1)</p>`;
}

/* ---------- Escáner ---------- */
let scanCb = null, stream = null, zx = null, scanning = false;
function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js'; s.onload = () => ok(window.ZXing); s.onerror = ko; document.head.appendChild(s); });
}
async function scan(cb) {
  scanCb = cb; $('#scanManual').value = ''; $('#scanFile').value = ''; $('#scanMsg').textContent = 'Abriendo cámara…';
  $('#scanDlg').showModal();
  const video = $('#video');
  try {
    if ('BarcodeDetector' in window) {
      const det = new BarcodeDetector({formats: ['ean_13','ean_8','upc_a','upc_e','code_128']});
      stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}});
      video.srcObject = stream; await video.play(); scanning = true;
      $('#scanMsg').textContent = 'Apunta al código de barras.';
      const loop = async () => { if (!scanning) return; try { const r = await det.detect(video); if (r[0]) return gotCode(r[0].rawValue); } catch (e) {} requestAnimationFrame(loop); };
      loop();
    } else {
      const Z = await loadZXing(); zx = new Z.BrowserMultiFormatReader();
      $('#scanMsg').textContent = 'Apunta al código de barras.';
      await zx.decodeFromVideoDevice(null, video, (res) => { if (res) gotCode(res.getText()); });
    }
  } catch (e) { $('#scanMsg').textContent = 'No se pudo usar la cámara aquí. Usa una foto o escribe el código.'; }
}
function stopScan() { scanning = false; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (zx) { try { zx.reset(); } catch (e) {} zx = null; } }
function gotCode(code) {
  code = String(code).replace(/\D/g, ''); if (!code) return;
  stopScan(); $('#scanDlg').close(); if (navigator.vibrate) try { navigator.vibrate(80); } catch (e) {}
  const cb = scanCb; scanCb = null; cb && cb(code);
}
async function decodeImage(file) {
  $('#scanMsg').textContent = 'Leyendo la foto…';
  try {
    if ('BarcodeDetector' in window) {
      const r = await new BarcodeDetector().detect(await createImageBitmap(file));
      if (r[0]) return gotCode(r[0].rawValue);
    }
    const Z = await loadZXing(), url = URL.createObjectURL(file);
    const res = await new Z.BrowserMultiFormatReader().decodeFromImageUrl(url);
    URL.revokeObjectURL(url); return gotCode(res.getText());
  } catch (e) { $('#scanMsg').textContent = 'No encontré un código en la foto. Prueba más cerca y con luz, o escríbelo.'; }
}

/* Busca datos del producto en Open Food Facts (base de datos abierta) */
async function offLookup(ean) {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name_es,product_name,brands,quantity,image_front_small_url,categories_tags`);
    const j = await r.json(); if (j.status !== 1) return null;
    const p = j.product, m = String(p.quantity || '').toLowerCase().replace(',', '.').match(/([\d.]+)\s*(kg|g|ml|cl|l|ud)?/);
    let amount = 1, unit = 'ud';
    if (m) { amount = +m[1]; unit = m[2] || 'ud'; if (unit === 'cl') { amount *= 10; unit = 'ml'; } }
    return {name: p.product_name_es || p.product_name || '', brand: (p.brands || '').split(',')[0].trim(), amount, unit, img: p.image_front_small_url || ''};
  } catch (e) { return null; }
}
const findByEan = ean => S.products.find(p => p.ean === ean) || prod(S.prices.find(e => e.ean === ean)?.pid);

async function newProductFromEan(ean, after) {
  openDlg(prodForm({id:'', name:'', brand:'', cat:'Despensa', amount:1, unit:'ud', ean, img:''}));
  afterSave = after;
  $('#offMsg').textContent = 'Buscando el producto en Open Food Facts…';
  const d = await offLookup(ean);
  if (!$('#prodForm')) return;
  if (d) {
    if (!$('#fName').value) $('#fName').value = d.name;
    $('#fBrand').value = d.brand; $('#fAmt').value = d.amount; $('#fUnit').value = UNITS.includes(d.unit) ? d.unit : 'ud'; $('#fImg').value = d.img;
    $('#offMsg').textContent = 'Datos encontrados. Revisa el nombre: mejor genérico ("Leche entera") para comparar entre marcas.';
  } else $('#offMsg').textContent = 'No lo encontré en Open Food Facts. Rellénalo a mano.';
}
let afterSave = null;

function handleEan(ean, ctx) {
  const p = findByEan(ean);
  if (ctx === 'shop') {
    if (p) return shopPrice(p.id, ean);
    return newProductFromEan(ean, pid => shopPrice(pid, ean));
  }
  if (p) return prodDetail(p.id);
  newProductFromEan(ean);
}
function shopPrice(pid, ean) {
  const p = prod(pid);
  openDlg(`<div class="hd"><h2>${esc(p.name)}</h2><button class="ghost" data-act="close" aria-label="Cerrar">✕</button></div>
    <p class="mute" style="margin-top:0">${esc([p.brand, sizeTxt(p)].filter(Boolean).join(' · '))} · ${esc(store(shopStore).name)}</p>${priceForm(pid, shopStore)}`);
  $('#priceForm').dataset.ean = ean || '';
  $('#priceForm').dataset.shop = '1';
  if (p.brand) $('#pBrand').value = p.brand;
  setTimeout(() => $('#pPrice')?.focus(), 50);
}

/* ---------- Eventos ---------- */
function addToList(pid, qty = 1) {
  const it = S.list.find(i => i.pid === pid);
  if (it) it.qty += qty; else S.list.push({pid, qty, done:false});
  save(); toast('Añadido a la lista');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) { const t = e.target.closest('nav.tabs button'); if (t) { tab = t.dataset.tab; render(); scrollTo(0,0); } return; }
  const a = b.dataset.act, pid = b.dataset.pid;
  if (a === 'close') return closeDlg();
  if (a === 'toggle') { const it = S.list.find(i => i.pid === pid); it.done = b.checked; save(); return render(); }
  if (a === 'qty') { const it = S.list.find(i => i.pid === pid); it.qty = Math.max(0, it.qty + +b.dataset.d); if (!it.qty) S.list = S.list.filter(i => i !== it); save(); return render(); }
  if (a === 'clearDone') { S.list = S.list.filter(i => !i.done); save(); return render(); }
  if (a === 'clearList') { if (b.dataset.sure) { S.list = []; save(); return render(); } b.dataset.sure = 1; b.textContent = '¿Seguro? Pulsa otra vez'; return; }
  if (a === 'cat') { catFilter = b.dataset.c; return render(); }
  if (a === 'newProd') { afterSave = null; return openDlg(prodForm()); }
  if (a === 'openProd') return prodDetail(pid);
  if (a === 'editProd') { afterSave = null; return openDlg(prodForm(prod(pid))); }
  if (a === 'addList') { if (!S.list.some(i => i.pid === pid)) addToList(pid); if ($('#dlg').open) prodDetail(pid); return render(); }
  if (a === 'delProd') {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Borrar? Pulsa otra vez'; return; }
    S.products = S.products.filter(p => p.id !== pid); S.prices = S.prices.filter(x => x.pid !== pid); S.list = S.list.filter(i => i.pid !== pid);
    save(); closeDlg(); toast('Producto borrado'); return render();
  }
  if (a === 'delPrice') { S.prices = S.prices.filter(x => x.id !== b.dataset.id); save(); prodDetail(pid); return render(); }
  if (a === 'scanFind') return scan(code => handleEan(code, 'find'));
  if (a === 'scanForm') return scan(code => { $('#fEan').value = code; lookupInForm(code); });
  if (a === 'scanShop') return scan(code => handleEan(code, 'shop'));
  if (a === 'searchShop') {
    return openDlg(`<div class="hd"><h2>Elegir producto</h2><button class="ghost" data-act="close" aria-label="Cerrar">✕</button></div>
      <input id="shopQ" type="search" placeholder="Buscar…"><div id="shopRes" class="card" style="margin-top:10px">${shopResults('')}</div>`);
  }
  if (a === 'pickShop') return shopPrice(pid);
  if (a === 'export') {
    const txt = JSON.stringify(S, null, 1), box = $('#exportBox');
    box.hidden = false; box.value = txt;
    try { const u = URL.createObjectURL(new Blob([txt], {type:'application/json'})); const l = document.createElement('a'); l.href = u; l.download = `supercompara-${today()}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); } catch (er) {}
    try { navigator.clipboard.writeText(txt).then(() => toast('Copia descargada y copiada al portapapeles'), () => toast('Copia lista abajo')); } catch (er) {}
    return;
  }
  if (a === 'clearSample') { S = {v:1, sample:false, stores:S.stores, home:S.home, products:[], prices:[], list:[]}; save(); toast('Datos de ejemplo borrados'); return render(); }
  if (a === 'resetAll') {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Borrar TODO? Pulsa otra vez'; return; }
    S = {v:1, sample:false, stores:DEFAULT_STORES.map(s => ({...s})), home:'consum', products:[], prices:[], list:[]}; save(); toast('Todo borrado'); return render();
  }
});
function shopResults(q) {
  q = q.toLowerCase();
  const r = S.products.filter(p => !q || p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q)).slice(0, 40);
  return r.length ? r.map(p => `<button class="ghost item" style="width:100%;text-align:left" data-act="pickShop" data-pid="${esc(p.id)}"><span class="grow name">${esc(p.name)}</span><span class="mute">${esc(sizeTxt(p))}</span></button>`).join('') : '<p class="empty">Sin resultados</p>';
}
async function lookupInForm(code) {
  const ex = findByEan(code), f = $('#prodForm');
  if (ex && ex.id !== f.dataset.pid) { $('#offMsg').innerHTML = `Ya tienes este código en <b>${esc(ex.name)}</b>.`; return; }
  $('#offMsg').textContent = 'Buscando…';
  const d = await offLookup(code);
  if (!d) { $('#offMsg').textContent = 'No encontrado en Open Food Facts.'; return; }
  if (!$('#fName').value) $('#fName').value = d.name;
  if (!$('#fBrand').value) $('#fBrand').value = d.brand;
  $('#fAmt').value = d.amount; $('#fUnit').value = UNITS.includes(d.unit) ? d.unit : 'ud'; $('#fImg').value = d.img;
  $('#offMsg').textContent = 'Datos completados desde Open Food Facts.';
}

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'addList') {
    const name = $('#addListName').value.trim(), qty = Math.max(1, +$('#addListQty').value || 1);
    if (!name) return;
    let p = S.products.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!p) { p = {id: uid(), name, brand:'', cat:'Otros', amount:1, unit:'ud', ean:'', img:''}; S.products.push(p); toast('Producto nuevo creado: añade sus precios'); }
    addToList(p.id, qty); return render();
  }
  if (f.id === 'prodForm') {
    const data = {name: $('#fName').value.trim(), brand: $('#fBrand').value.trim(), cat: $('#fCat').value, amount: +$('#fAmt').value || 1, unit: $('#fUnit').value, ean: $('#fEan').value.replace(/\D/g, ''), img: $('#fImg').value};
    if (!data.name) return;
    let pid = f.dataset.pid;
    if (pid) Object.assign(prod(pid), data); else { pid = uid(); S.products.push({id: pid, ...data}); }
    save(); render(); toast('Producto guardado');
    const cb = afterSave; afterSave = null;
    return cb ? cb(pid) : prodDetail(pid);
  }
  if (f.id === 'priceForm') {
    const price = +String($('#pPrice').value).replace(',', '.');
    if (!(price > 0)) return;
    const pid = f.dataset.pid, sid = $('#pStore').value;
    S.prices.push({id: uid(), pid, sid, price, amount: +$('#pAmt').value || 1, unit: $('#pUnit').value, brand: $('#pBrand').value.trim(), ean: f.dataset.ean || '', date: $('#pDate').value || today(), offer: $('#pOffer').value.trim()});
    save(); toast(`Precio guardado en ${store(sid).name}`);
    if (f.dataset.shop) { closeDlg(); render(); return; }
    prodDetail(pid); return render();
  }
  if (f.id === 'addStore') {
    const name = $('#newStore').value.trim(); if (!name) return;
    S.stores.push({id: uid(), name, color: `hsl(${Math.floor(Math.random()*360)} 60% 45%)`, on: true}); save(); return render();
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'home') { S.home = t.value; save(); toast('Súper habitual guardado'); }
  if (t.id === 'shopStore') { shopStore = t.value; render(); }
  if (t.dataset.act === 'storeOn') { store(t.dataset.sid).on = t.checked; save(); render(); }
  if (t.id === 'scanFile' && t.files[0]) decodeImage(t.files[0]);
  if (t.id === 'fEan' && t.value.length >= 8) lookupInForm(t.value.replace(/\D/g, ''));
  if (t.id === 'importFile' && t.files[0]) {
    t.files[0].text().then(txt => { const d = JSON.parse(txt); if (d.v !== 1 || !Array.isArray(d.products)) throw 0; S = d; save(); render(); toast('Datos importados'); })
      .catch(() => toast('Ese archivo no es una copia válida'));
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }
  if (e.target.id === 'shopQ') $('#shopRes').innerHTML = shopResults(e.target.value);
});
$('#scanClose').addEventListener('click', () => { stopScan(); $('#scanDlg').close(); });
$('#scanDlg').addEventListener('close', stopScan);
$('#scanOk').addEventListener('click', () => gotCode($('#scanManual').value));
$('#scanManual').addEventListener('keydown', e => { if (e.key === 'Enter') gotCode(e.target.value); });

render();
try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
}
