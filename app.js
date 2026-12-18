/* SuperCompara — fase 2: catálogo con fotos, precios por súper, lista optimizada por usuario,
   escáner de códigos y lectura de tickets (IA o texto). */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const today = () => ymd(new Date());
// «4,00 €/L»: el importe con la unidad, sin repetir el «€».
const eurU = (n, lab) => n == null || isNaN(n) ? '—' : `<span class="nw">${n.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2})} ${lab}</span>`;
const eur = n => n == null || isNaN(n) ? '—' : n.toLocaleString('es-ES', {style:'currency', currency:'EUR'});
const num = s => +String(s ?? '').replace(',', '.');
const fdate = d => d ? d.split('-').reverse().join('/') : '';
const KEY = 'supercompara.v1';
const STALE_DAYS = 60;
const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.11.0/+esm';

/* Cadenas nacionales con presencia en la Región de Murcia (las regionales pequeñas, fuera). */
const DEFAULT_STORES = [
  ['mercadona','Mercadona','#0a8a3a'],['consum','Consum','#f08a00'],['carrefour','Carrefour','#1f5fc9'],
  ['lidl','Lidl','#0b4ea2'],['aldi','Aldi','#1b2a5c'],['dia','Dia','#e0161e'],['alcampo','Alcampo','#c4161c'],
  ['eroski','Eroski','#9c1d2a'],['supercor','Supercor','#3a7d44']
].map(([id,name,color]) => ({id, name, color, on: true})).concat([
  ['hipercor','Hipercor','#1d6b3a'],['elcorteingles','El Corte Inglés','#00843d'],['costco','Costco','#005daa'],['familycash','Family Cash','#e2001a'],['hiperber','Hiperber','#ef7d00'],['masymas','Masymas','#e30613'],
  ['ahorramas','Ahorramas','#00953b'],['bm','BM','#d50032'],['coviran','Covirán','#e4002b'],['spar','Spar','#007a3d'],['lupa','Lupa','#0067b1']
].map(([id,name,color]) => ({id, name, color, on: false})));   // estas, desactivadas: se activan en Ajustes → Supermercados
const UNITS = ['ud','kg','g','l','ml'];
/* Categorías con su ilustración (se usa cuando el producto no tiene foto). */
const CATS = {
  'Frutas y verduras': [100, '<circle cx="24" cy="28" r="13"/><path d="M24 15c0-5 3-8 7-9-1 5-3 8-7 9z" opacity=".7"/>'],
  'Carne y pescado':   [8,   '<path d="M8 26c6-9 20-11 30-4l6-5v18l-6-5c-10 7-24 5-30-4z"/><circle cx="16" cy="25" r="2" fill="#fff"/>'],
  'Lácteos y huevos':  [205, '<path d="M18 6h12v6l4 7v23H14V19l4-7z"/><rect x="17" y="24" width="14" height="9" fill="#fff" opacity=".8"/>'],
  'Panadería':         [32,  '<path d="M8 30c0-10 7-16 16-16s16 6 16 16v6H8z"/><path d="M16 22l4 8M24 20l2 10M32 22l-2 8" stroke="#fff" stroke-width="2" fill="none" opacity=".7"/>'],
  'Despensa':          [45,  '<rect x="12" y="14" width="24" height="28" rx="4"/><rect x="10" y="8" width="28" height="7" rx="2" opacity=".7"/><rect x="16" y="22" width="16" height="10" fill="#fff" opacity=".8"/>'],
  'Bebidas':           [190, '<path d="M20 4h8v8l4 6v24a3 3 0 01-3 3H19a3 3 0 01-3-3V18l4-6z"/><rect x="16" y="24" width="16" height="8" fill="#fff" opacity=".8"/>'],
  'Congelados':        [215, '<path d="M24 6v36M8 15l32 18M8 33l32-18" stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"/>'],
  'Limpieza':          [265, '<path d="M20 4h10v6h-4v4h6l2 6v22H14V20l4-6h4v-4h-2z"/><path d="M30 6h8" stroke="currentColor" stroke-width="3"/>'],
  'Higiene':           [320, '<rect x="12" y="18" width="24" height="24" rx="5"/><path d="M20 18v-6h8v6M28 9h8" stroke="currentColor" stroke-width="3" fill="none"/>'],
  'Bebé y mascotas':   [150, '<circle cx="16" cy="16" r="4"/><circle cx="32" cy="16" r="4"/><circle cx="10" cy="26" r="4"/><circle cx="38" cy="26" r="4"/><path d="M14 38c0-8 5-12 10-12s10 4 10 12c0 4-5 4-10 2-5 2-10 2-10-2z"/>'],
  'Otros':             [0,   '<rect x="10" y="16" width="28" height="24" rx="3"/><path d="M10 16l6-8h16l6 8" opacity=".7"/>']
};
const CAT_NAMES = Object.keys(CATS);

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
    ['Agua mineral 6×1,5 L','Bebidas',9,'l',{mercadona:1.74,consum:1.95,carrefour:1.68,lidl:1.59,aldi:1.62}],
    ['Gel de ducha','Higiene',.75,'l',{mercadona:1.65,consum:1.89,carrefour:1.75,lidl:1.49}],
    ['Guisantes congelados','Congelados',1,'kg',{mercadona:1.95,consum:2.15,carrefour:1.89,lidl:1.79,aldi:1.85}]
  ];
  const s = blank(); s.sample = true;
  const d = new Date(); d.setDate(d.getDate()-5); const date = ymd(d);
  P.forEach(([name,cat,amount,unit,pr], i) => {
    const id = uid() + i;
    s.products.push({id, name, brand:'', cat, amount, unit, ean:'', img:''});
    Object.entries(pr).forEach(([sid,price]) => s.prices.push({id:uid()+sid, pid:id, sid, price, amount, unit, brand:'', date, offer:''}));
    if (i < 7) s.lists.u1.push({pid:id, qty: i===4 ? 2 : 1, done:false});
  });
  // Un ticket de ejemplo para enseñar la comparación.
  const t = {id: uid(), uid:'u1', sid:'consum', date, total:0, lines:[]};
  [[0,2],[2,1],[3,1],[5,1.2],[6,1]].forEach(([i,q]) => { const w = i === 5;
    const p = s.products[i], e = s.prices.find(x => x.pid === p.id && x.sid === 'consum');
    const total = Math.round(e.price * q * 100) / 100;
    t.lines.push({raw: p.name.toUpperCase(), pid: p.id, qty: q, q, w, total}); t.total += total;
  });
  s.tickets.push(t);
  return s;
}
function blank() {
  return {v:2, sample:false, stores: DEFAULT_STORES.map(s => ({...s})), home:'consum', users:[{id:'u1', name:'Yo'}], cur:'u1',
    products:[], prices:[], lists:{u1:[]}, tickets:[], aliases:{}, cfg:{cp:'30510', key:'', model:''}};
}
function migrate(d) {
  if (d.v === 1) {
    const b = blank();
    d = {...b, ...d, v:2, lists:{u1: d.list || []}};
    delete d.list;
    d.stores = d.stores.filter(s => s.id !== 'masymas' || d.prices.some(p => p.sid === 'masymas'));
  }
  // Supermercados añadidos en versiones nuevas (Hipercor, Costco…): se añaden desactivados.
  DEFAULT_STORES.forEach(s => d.stores.some(x => x.id === s.id || String(x.name).toLowerCase() === s.name.toLowerCase()) || d.stores.push({...s, on: false}));
  return d;
}
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && (d.v === 1 || d.v === 2)) return migrate(d); } catch (e) {}
  return seed();
}
let S = load();
let saveFail = false;
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); saveFail = false; } catch (e) { if (!saveFail) toast('No se pudo guardar: memoria llena. Exporta una copia.'); saveFail = true; } }

/* ---------- Nube (Supabase) ---------- */
const CL = window.SCCloud || {enabled: false};
const online = () => !!(CL.enabled && CL.user && !S.offline);
const PF = ['id','name','brand','cat','amount','unit','ean','img'], EF = ['id','pid','sid','price','amount','unit','brand','ean','date','offer'];
const pick = (o, f) => Object.fromEntries(f.map(k => [k, o[k] ?? '']));
const sync = {
  prod: p => online() && !String(p.img).startsWith('data:') && CL.put('products', pick(p, PF)),
  delProd: id => online() && CL.del('products', {id}),
  price: e => online() && CL.put('prices', pick(e, EF)),
  delPrice: id => online() && CL.del('prices', {id}),
  alias: (key, pid) => online() && CL.put('aliases', {key, pid, created_by: CL.user.id, updated_at: new Date().toISOString()}, 'key'),
  item: it => online() && CL.put('list_items', {user_id: CL.user.id, pid: it.pid, qty: it.qty, done: !!it.done}, 'user_id,pid'),
  delItem: pid => online() && CL.del('list_items', {user_id: CL.user.id, pid}),
  ticket: t => online() && CL.put('tickets', {id: t.id, sid: t.sid, date: t.date, total: t.total, lines: t.lines}),
  delTicket: id => online() && CL.del('tickets', {id}),
  profile: () => online() && CL.upd('profiles', {name: me().name, home: S.home, cp: S.cfg.cp}, {id: CL.user.id})
};
/* Foto propia: en la nube se sube a Storage y el producto guarda su URL. */
async function syncPhoto(p) {
  if (!online()) return;
  if (!String(p.img).startsWith('data:')) return sync.prod(p);
  try { p.img = await CL.uploadImage(p.id, p.img); save(); } catch (e) { toast('No se pudo subir la foto; se guarda solo en este móvil.'); p.img = ''; }
  sync.prod(p);
}

const store = sid => S.stores.find(s => s.id === sid) || {id:sid, name:sid || '?', color:'#888'};
const prod = pid => S.products.find(p => p.id === pid);
const activeStores = () => S.stores.filter(s => s.on);
const L = () => (S.lists[S.cur] ||= []);
const me = () => S.users.find(u => u.id === S.cur) || S.users[0];
const who = (mine, of) => S.users.length > 1 ? `${of} de ${esc(me().name)}` : mine;

/* ---------- Precios por unidad ---------- */
function base(amount, unit) {
  const a = +amount || 1;
  if (unit === 'g') return [a/1000,'kg'];
  if (unit === 'ml') return [a/1000,'l'];
  return [a, unit || 'ud'];
}
const unitLabel = u => ({kg:'€/kg', l:'€/L', ud:'€/ud'}[u] || '€/' + u);
function unitPrice(e) { const [q,u] = base(e.amount, e.unit); return {v: e.price / q, u}; }
// Precio de una tienda por unidad de referencia del producto (1 kg, 1 L, 1 pieza, 1 envase), para comparar tiendas.
// Si la tienda lo da en otra unidad (la lechuga: Mercadona por pieza, Consum por peso aproximado de una pieza),
// su precio es el de una pieza/envase.
function refVal(p, e) { const [pq, pu] = base(p.amount, p.unit), up = unitPrice(e); return up.u === pu ? pq * up.v : e.price; }
function latest(pid, sid) {
  let best = null;
  for (const e of S.prices) if (e.pid === pid && e.sid === sid && !HID.has(e.id) && (!best || e.date > best.date || (e.date === best.date && e.id > best.id))) best = e;
  return best;
}
/* ---------- Precios avisados como erróneos ----------
   Un precio avisado deja de contar al comparar: para quien avisa, en el momento; para todos, con 2 avisos.
   Mientras, la tienda usa su precio anterior (si lo hay). */
let HID = new Set();
const myReports = () => (S.reports || []).filter(r => r.status === 'open' && (!r.user_id || r.user_id === S.cur || r.user_id === CL.user?.id));
function refreshHidden() {
  HID = new Set([...myReports().map(r => r.price_id), ...Object.entries(S.reportCounts || {}).filter(([, n]) => n >= 2).map(([id]) => id)]);
  alertMemo = null;
}
const daysOld = date => Math.round((new Date(today()) - new Date(date)) / 864e5);
/* Coste de comprar qty "unidades de referencia" del producto en una tienda */
function costAt(pid, qty, sid) {
  const p = prod(pid), e = latest(pid, sid);
  if (!p || !e) return null;
  const [pq, pu] = base(p.amount, p.unit), up = unitPrice(e);
  return up.u === pu ? qty * pq * up.v : qty * e.price;
}
/* Cantidad de una línea de ticket para comparar. Si lo pagado no cuadra con la cantidad leída y el precio de esa tienda
   (p. ej. 4,82 € por "322 g" de picada que vale 6 €/kg: eran 2 bandejas de 0,4 kg), la cantidad del ticket está mal leída
   y se saca de lo pagado. Hasta la mitad de precio se respeta (ofertas, 2x1). */
function lineQ(l, sid) {
  const q = +(l.q ?? l.qty) || 1, tot = +l.total || 0, ref = costAt(l.pid, 1, sid);
  if (!(tot > 0) || !(ref > 0)) return {q, adj: false};
  const r = tot / (q * ref);
  return r > 1.6 || r < 0.45 ? {q: tot / ref, adj: true, was: q} : {q, adj: false};
}
/* Cómo se muestra el precio de cada producto, como se compra de verdad:
   fruta, verdura, carne y pescado frescos → €/kg · huevos → €/docena ·
   cerveza y refrescos en lata, tercio o botellín → € por lata · el resto (agua, tortitas, detergentes, higiene…) → € por envase.
   Para ordenar siempre se usa el precio por kg/L/ud, así que la tienda más barata no cambia. */
const CAN_RE = /\b(latas?|botellin(es)?|tercios?)\b/;
const PROCESSED_RE = /frit|salsa|conserva|tarro|\bbote\b|brik|zumo|nectar|congelad|\blatas?\b|crema|pure\b|gazpacho|preparad|empanad|hamburguesa|nugget|varitas|surimi|ahumad|cocid|asad|pate\b|loncha|fiambre|embutido|salchicha|chorizo|jamon cocido|en aceite/;
function priceMode(x) {
  const n = norm(x.name || ''), [q, u] = base(x.amount, x.unit);
  if (/\bhuevos?\b/.test(n) && !/chocolate|pascua|kinder|sorpresa/.test(n)) return 'docena';
  if (x.cat === 'Bebidas' && (CAN_RE.test(n) || (/cerveza|refresco|\bcola\b|tonica|gaseosa|isotonic|energetic/.test(n) && u === 'l' && (q <= 0.5 || /pack/.test(n))))) return 'unit';
  if (/^(Frutas y verduras|Carne y pescado)$/.test(x.cat) && !PROCESSED_RE.test(n)) return 'kg';
  return 'envase';
}
function canWord(x, k = 1) {
  const n = norm(x.name || ''), [q, u] = base(x.amount, x.unit), one = q / k;
  return /tercio/.test(n) ? 'tercio' : /botellin/.test(n) ? 'botellín' : /lata/.test(n) ? 'lata'
    : u === 'l' ? (one <= 0.335 && !/agua/.test(n) ? 'lata' : 'botella') : 'ud';
}
const MODE_TXT = {kg: 'por kg', docena: 'por docena', unit: 'por unidad', envase: 'por envase'};
// Precio de una tienda tal como se compara en ese producto: {v, lab}
function cmpPrice(p, e) {
  const up = unitPrice(e), mode = priceMode(p);
  if (mode === 'kg' && base(p.amount, p.unit)[1] === 'ud') return {v: refVal(p, e), lab: '€/pieza'};   // fruta por piezas
  if (mode === 'kg') return {v: up.v, lab: unitLabel(up.u)};
  if (mode === 'docena' && up.u === 'ud') return {v: up.v * 12, lab: '€/docena'};
  const [pq, pu] = base(p.amount, p.unit);
  return {v: up.u === pu ? pq * up.v : e.price, lab: mode === 'unit' ? '€/' + canWord(p) : '€/envase'};
}
// Unidades de un pack (6 latas, 4 yogures…) a partir del nombre o del tamaño.
function packUnits(r) {
  const n = norm(r.name || '');
  let m = n.match(/pack ?(\d+)/) || n.match(/(\d+) ?x ?\d/) || n.match(/(\d+) (latas|botellines|tercios|botellas|unidades|uds?)\b/);
  if (m && +m[1] > 1 && +m[1] < 100) return +m[1];
  if (r.unit === 'l' && r.amount > 0.5) for (const c of [0.33, 0.25, 0.2, 0.5, 0.375]) { const k = r.amount / c; if (Math.round(k) >= 2 && Math.abs(k - Math.round(k)) < 0.02) return Math.round(k); }
  return 1;
}
function bestFor(pid) {
  let b = null;
  for (const s of activeStores()) {
    const e = latest(pid, s.id); if (!e) continue;
    const up = unitPrice(e), v = refVal(prod(pid), e);
    if (!b || v < b.v) b = {s, e, up, v};
  }
  return b;
}

/* ---------- Imágenes ---------- */
function catArt(cat, size = 56) {
  const [h, svg] = CATS[cat] || CATS['Otros'];
  return `<svg class="art" viewBox="0 0 48 48" width="${size}" height="${size}" style="--h:${h}" aria-hidden="true"><g fill="currentColor">${svg}</g></svg>`;
}
const pimg = (p, cls = 'thumb') => p.img
  ? `<img class="${cls}" src="${esc(CL.imgSrc ? CL.imgSrc(p.img) : p.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="imgFail(this)" data-ph="${esc(catArt(p.cat))}" data-ean="${esc(p.ean || '')}" data-pid="${esc(p.id || '')}" data-src="${esc(p.img)}">`
  : `<span class="${cls} ph">${catArt(p.cat)}</span>`;
// Una foto que no carga (algunas tiendas no dejan enseñar sus fotos fuera de su web): se prueba la de Open Food Facts
// por el código de barras; si tampoco hay, el dibujo de la categoría. Si el producto es tuyo, se queda con la nueva.
const imgOff = {};
window.imgFail = async el => {
  const ph = () => el.isConnected && el.replaceWith(Object.assign(document.createElement('span'), {className: el.className + ' ph', innerHTML: el.dataset.ph}));
  const ean = el.dataset.ean, bad = el.dataset.src ?? el.getAttribute('src');
  if (el.dataset.tried || !validEan(ean)) return ph();
  el.dataset.tried = 1;
  // Primero la foto de otra tienda con el mismo código de barras (Mercadona, Dia…); si no hay, la de Open Food Facts.
  const url = await (imgOff[ean] ??= (async () => {
    try { const m = online() && CL.imgsByEan ? await CL.imgsByEan([ean]) : {}; if (m[ean] && m[ean] !== bad) return m[ean]; } catch (e) {}
    return (await offLookup(ean))?.img || '';
  })());
  if (!url || url === bad) return ph();
  el.src = CL.imgSrc ? CL.imgSrc(url) : url;
  const p = el.dataset.pid && prod(el.dataset.pid);
  if (p && p.img === bad && canEdit(p)) { p.img = url; sync.prod(p); save(); }
  if (el.closest('#fPrev') && $('#fImg')?.value === bad) $('#fImg').value = url;
};
async function shrink(file, max, q = .82) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

/* ---------- Optimización de la lista ---------- */
function optimize() {
  const items = L().filter(i => prod(i.pid));
  const stores = activeStores();
  const C = {};
  stores.forEach(s => C[s.id] = items.map(i => costAt(i.pid, i.qty, s.id)));
  const plan = sids => {
    let total = 0; const miss = [], lines = {};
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
  return {items, singles, pair: pairs[0], all: plan(stores.map(s => s.id)), home: S.home && C[S.home] ? plan([S.home]) : null};
}

/* ---------- UI helpers ---------- */
let tab = 'inicio', catFilter = '', query = '', shopStore = '';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }
function openDlg(html) { $('#dlgBody').innerHTML = html; const d = $('#dlg'); if (!d.open) d.showModal(); $('#dlgBody').scrollTop = 0; }
function closeDlg() { $('#dlg').close(); if (renderLater && !busyTyping()) { renderLater = false; render(); } }
const sizeTxt = p => `${String(p.amount).replace('.', ',')} ${p.unit === 'l' ? 'L' : p.unit}`;
const storeOpts = (sel, all) => (all ? S.stores : activeStores()).map(s => `<option value="${esc(s.id)}"${s.id===sel?' selected':''}>${esc(s.name)}</option>`).join('');
// Logo de cada supermercado: el icono oficial de su web (servicio de iconos de Google). Si no carga, o si es un súper
// añadido a mano, el punto de color de siempre.
const STORE_WEB = {mercadona: 'mercadona.es', consum: 'consum.es', carrefour: 'carrefour.es', lidl: 'lidl.es', aldi: 'aldi.es',
  dia: 'dia.es', alcampo: 'alcampo.es', eroski: 'eroski.es', supercor: 'supercor.es', hipercor: 'hipercor.es',
  elcorteingles: 'elcorteingles.es', costco: 'costco.es', familycash: 'familycash.es', hiperber: 'hiperber.com',
  masymas: 'masymas.com', ahorramas: 'ahorramas.com', bm: 'bmsupermercados.es', coviran: 'coviran.es', spar: 'spar.es', lupa: 'superlupa.com'};
const dotOnly = sid => `<span class="dot" style="background:${esc(store(sid).color)}"></span>`;
const dot = sid => STORE_WEB[sid]
  ? `<img class="slogo" src="https://www.google.com/s2/favicons?domain=${STORE_WEB[sid]}&amp;sz=64" alt="" width="18" height="18" loading="lazy" referrerpolicy="no-referrer" style="--c:${esc(store(sid).color)}" onerror="this.outerHTML='<span class=&quot;dot&quot; style=&quot;background:'+this.style.getPropertyValue('--c')+'&quot;></span>'">`
  : dotOnly(sid);
const X = `<button class="ghost" data-act="close" aria-label="Cerrar">✕</button>`;

const needLogin = () => CL.enabled && !CL.user && !S.offline;
function render() {
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.body.classList.toggle('gate', needLogin());
  $('#userBtn').textContent = needLogin() ? 'Entrar' : me().name;
  const v = $('#view');
  if (booting) { v.innerHTML = '<p class="empty">Cargando tus datos…</p>'; return; }
  if (needLogin()) { v.innerHTML = viewLogin(); return; }
  v.innerHTML = {inicio: viewInicio, ofertas: viewOfertas, lista: viewLista, productos: viewProductos, tickets: viewTickets, tienda: viewTienda, ajustes: viewAjustes}[tab]();
  navBadge();
}
const sampleBanner = () => S.sample ? `<div class="banner">Estás viendo <b>datos de ejemplo con precios inventados</b>. Bórralos en <b>Ajustes</b> cuando empieces con los tuyos.</div>` : '';

/* ---------- Vista: Lista ---------- */
function ticket(title, sid, lines, total, note) {
  return `<div class="ticket"><h4>${sid ? dot(sid) : ''}${esc(title)}</h4>
    ${lines.map(l => `<div class="tl"><span>${esc(l[0])}</span><span class="num">${l[1]}</span></div>`).join('')}
    <div class="tl tot"><span>Total</span><span class="num">${eur(total)}</span></div>${note ? `<p class="mute" style="margin:6px 0 0">${note}</p>` : ''}</div>`;
}
function planTickets(pl) {
  return Object.entries(pl.lines).map(([sid, ls]) => ticket(store(sid).name, sid,
    ls.map(l => [`${l.it.qty}× ${prod(l.it.pid).name}`, eur(l.c)]), ls.reduce((a, l) => a + l.c, 0))).join('');
}
/* Lista de la compra en dos tiendas, una al lado de la otra: el precio de cada producto en cada una. */
let lcA = '', lcB = '';
function listCompareDlg() {
  const o = optimize(), sids = o.singles.map(x => x.sids[0]);
  if (sids.length < 2) return toast('Hacen falta precios de al menos dos tiendas');
  if (!sids.includes(lcB)) lcB = sids[0];
  if (!sids.includes(lcA) || lcA === lcB) lcA = sids.includes(S.home) && S.home !== lcB ? S.home : sids.find(x => x !== lcB);
  const A = store(lcA).name, B = store(lcB).name;
  const rows = o.items.map(it => ({it, p: prod(it.pid), a: costAt(it.pid, it.qty, lcA), b: costAt(it.pid, it.qty, lcB)}));
  const both = rows.filter(r => r.a != null && r.b != null);
  const ta = both.reduce((x, r) => x + r.a, 0), tb = both.reduce((x, r) => x + r.b, 0), d = ta - tb;
  const cell = (v, w) => v == null ? '<span class="mute">—</span>' : `<span class="${w ? 'win' : ''}">${eur(v)}</span>`;
  const sel = (id, cur) => `<select id="${id}" aria-label="Tienda">${sids.map(x => `<option value="${esc(x)}"${x === cur ? ' selected' : ''}>${esc(store(x).name)} · ${eur(o.singles.find(y => y.sids[0] === x).total)}</option>`).join('')}</select>`;
  const cheapA = both.filter(r => r.a < r.b - 0.005).length, cheapB = both.filter(r => r.b < r.a - 0.005).length;
  openDlg(`<div class="hd"><h2>Comparar tu lista</h2>${X}</div>
    <p class="mute" style="margin-top:0">Lo que te costaría cada producto de la lista, con su cantidad, en dos tiendas. En negrita, la más barata.</p>
    <div class="grid2"><div><label for="lcA">Tienda 1</label>${sel('lcA', lcA)}</div><div><label for="lcB">Tienda 2</label>${sel('lcB', lcB)}</div></div>
    <div class="kpis" style="margin-top:10px">
      ${tile(`${dot(lcA)} ${esc(A)}`, eur(ta), `<span class="mute">${cheapA} más barato${cheapA === 1 ? '' : 's'} aquí</span>`, d < -0.005 ? 'bestk' : '')}
      ${tile(`${dot(lcB)} ${esc(B)}`, eur(tb), `<span class="mute">${cheapB} más barato${cheapB === 1 ? '' : 's'} aquí</span>`, d > 0.005 ? 'bestk' : '')}
    </div>
    <p>${Math.abs(d) < 0.005 ? 'Te cuesta lo mismo en las dos.' : `En <b>${esc(d > 0 ? B : A)}</b> ahorras <b class="down">${eur(Math.abs(d))}</b>${both.length < rows.length ? ' en los productos que tienen las dos' : ''}.`}</p>
    <div class="card" style="padding:0;overflow-x:auto"><table class="cmpt"><thead><tr><th>Producto</th><th class="num">${esc(A)}</th><th class="num">${esc(B)}</th><th class="num">Diferencia</th></tr></thead><tbody>
    ${rows.sort((x, y) => (y.a != null && y.b != null ? Math.abs(y.a - y.b) : -1) - (x.a != null && x.b != null ? Math.abs(x.a - x.b) : -1)).map(r => {
      const has = r.a != null && r.b != null, df = has ? r.a - r.b : null;
      return `<tr data-act="openProd" data-pid="${esc(r.p.id)}" class="clk${r.it.done ? ' hid' : ''}"><td><span class="name">${esc(r.p.name)}</span><br><span class="mute">${r.it.qty} × ${esc(sizeTxt(r.p))}</span></td>
        <td class="num">${cell(r.a, has && r.a < r.b - 0.005)}</td><td class="num">${cell(r.b, has && r.b < r.a - 0.005)}</td>
        <td class="num">${has ? (Math.abs(df) < 0.005 ? '<span class="mute">=</span>' : `<span class="mute">${eur(Math.abs(df))}</span><br><span class="ks">${dot(df > 0 ? lcB : lcA)}</span>`) : '<span class="mute">falta precio</span>'}</td></tr>`;
    }).join('')}
    </tbody><tfoot><tr><th>Total${both.length < rows.length ? ` <span class="mute">(${both.length} de ${rows.length})</span>` : ''}</th><th class="num">${cell(ta, d < -0.005)}</th><th class="num">${cell(tb, d > 0.005)}</th><th class="num"><b class="down">${eur(Math.abs(d))}</b></th></tr></tfoot></table></div>
    ${both.length < rows.length ? `<p class="mute" style="font-size:13px">Los totales solo suman los productos con precio en las dos tiendas. Toca un producto para ver o añadir sus precios.</p>` : ''}`);
}
function viewLista() {
  const o = optimize();
  let h = sampleBanner() + `<h2>${who('Mi lista de la compra', 'Lista')}</h2>
  <form id="addList" class="row card" autocomplete="off">
    <input id="addListName" type="search" placeholder="Añadir producto: lechuga, leche, pan…" class="grow" style="width:auto" aria-controls="addListRes">
    <input id="addListQty" type="number" min="1" value="1" style="width:72px" aria-label="Cantidad">
    <button class="pri">Añadir</button>
  </form><div id="addListRes" aria-live="polite"></div>`;
  autoLinkList();
  if (!o.items.length) return h + `<div class="empty">Tu lista está vacía. Añade productos aquí o desde <b>Productos</b>.</div>`;
  h += `<div class="card">${o.items.map(it => {
    const p = prod(it.pid), b = bestFor(it.pid);
    return `<div class="item${it.done?' done':''}">
      <input type="checkbox" data-act="toggle" data-pid="${esc(it.pid)}" ${it.done?'checked':''} class="chk" aria-label="Comprado">
      ${pimg(p)}
      <button class="ghost grow tleft" data-act="openProd" data-pid="${esc(p.id)}"><div class="name">${esc(p.name)}</div><div class="mute">${esc(sizeTxt(p))}${b ? ` · mejor en <b>${esc(b.s.name)}</b>` : ' · <span class="tag warn">sin precios</span>'}</div></button>
      <button class="sm" data-act="qty" data-d="-1" data-pid="${esc(it.pid)}" aria-label="Menos">−</button><b class="num">${it.qty}</b>
      <button class="sm" data-act="qty" data-d="1" data-pid="${esc(it.pid)}" aria-label="Más">+</button></div>`;
  }).join('')}
  <div class="row" style="margin-top:8px"><button class="sm" data-act="clearDone">Quitar comprados</button><button class="sm" data-act="clearList">Vaciar lista</button></div></div>`;

  const best1 = o.singles[0], pair = o.pair, all = o.all, home = o.home;
  const ref = home && !home.miss.length ? home : null;
  const saving = pl => ref && !pl.miss.length ? ref.total - pl.total : null;
  h += `<h3>¿Dónde me sale más barata?</h3>`;
  if (best1) {
    const s1 = saving(best1);
    h += `<div class="card"><div class="mute">Comprando todo en una sola tienda</div>
      <div class="row" style="align-items:baseline"><span class="big">${eur(best1.total)}</span><span>${dot(best1.sids[0])} <b>${esc(store(best1.sids[0]).name)}</b></span></div>
      ${best1.miss.length ? `<p class="mute">Faltan precios de: ${best1.miss.map(i => esc(prod(i.pid).name)).join(', ')}</p>` : ''}
      ${s1 > 0.005 ? `<p><span class="tag">Ahorras ${eur(s1)}</span> frente a ${esc(store(S.home).name)} (${eur(ref.total)})</p>` : ''}
      ${o.singles.length > 1 ? `<button data-act="listCompare" style="width:100%;margin-top:6px">Comparar tiendas producto a producto</button>` : ''}</div>`;
  }
  if (pair && best1 && pair.total < best1.total - 0.005 && Object.keys(pair.lines).length === 2) {
    const sv = saving(pair);
    h += `<div class="card"><div class="mute">Repartiendo la compra entre dos tiendas</div>
      <div class="row" style="align-items:baseline"><span class="big">${eur(pair.total)}</span>${sv > 0.005 ? `<span class="tag">Ahorras ${eur(sv)}</span>` : ''}</div>
      <p class="mute">${eur(best1.total - pair.total)} menos que ir solo a ${esc(store(best1.sids[0]).name)}. Compensa si las dos te pillan cerca.</p>
      <div class="opt cols">${planTickets(pair)}</div></div>`;
  }
  h += `<details class="card"><summary><b>Precio mínimo posible</b> (cada producto en su tienda más barata): ${eur(all.total)}</summary><div class="opt cols" style="margin-top:10px">${planTickets(all)}</div></details>`;
  h += `<details class="card"><summary><b>Ranking de tiendas</b></summary><table><thead><tr><th>Tienda</th><th class="num">Total</th><th class="num">Faltan</th></tr></thead><tbody>
    ${o.singles.map((p,i) => `<tr class="${i===0?'best':''}"><td>${dot(p.sids[0])} ${esc(store(p.sids[0]).name)}</td><td class="num">${eur(p.total)}</td><td class="num">${p.miss.length || ''}</td></tr>`).join('')}
    </tbody></table><p class="mute">Si una tienda no tiene precio para algún producto, su total no lo incluye.</p></details>`;
  return h;
}

/* ---------- Vista: Productos (cuadrícula con fotos) ---------- */
function viewProductos() {
  const q = query.toLowerCase();
  // Sin tildes y en singular («pañales» encuentra «Pañal bebé»), como el buscador de las tiendas.
  const fold = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ws = q ? (CL.searchWords?.(query) || []) : [];
  const qWords = ws.length ? ws : q ? [fold(q)] : [];
  const list = S.products.filter(p => (!catFilter || p.cat === catFilter) && (!q || (t => qWords.every(w => t.includes(w)))(fold(p.name + ' ' + p.brand + ' ' + p.ean))));
  const used = CAT_NAMES.filter(c => S.products.some(p => p.cat === c));
  let h = sampleBanner() + `<h2>Productos</h2>
    <div class="row" style="margin-bottom:10px"><input id="q" type="search" placeholder="Busca en tus productos y en las tiendas" value="${esc(query)}" class="grow" style="width:auto">
    <button data-act="scanFind">Escanear</button><button class="pri" data-act="newProd">Nuevo</button></div>
    ${online() ? `<div class="row" style="margin-bottom:10px"><button class="wide grow" data-act="storeFind">🔎 Buscar en Mercadona, Consum, Dia, Lidl y Aldi</button><button data-act="goTab" data-tab="ofertas">🏷️ Ofertas</button></div>` : ''}
    <div class="chips"><button class="chip btn${!catFilter?' on':''}" data-act="cat" data-c="">Todas</button>${used.map(c => `<button class="chip btn${catFilter===c?' on':''}" data-act="cat" data-c="${esc(c)}">${catArt(c, 20)} ${esc(c)}</button>`).join('')}</div>`;
  const sb = prodStoreBlock();
  if (!list.length) return h + (sb ? (q ? `<p class="mute">No tienes ningún producto con «${esc(query.trim())}»: mira en las tiendas.</p>` : '') + sb
    : `<div class="empty">No hay productos${q||catFilter?' con ese filtro':''}. Pulsa <b>Nuevo</b> o escanea un código.</div>`);
  const groups = {}, drops = new Map(priceAlerts().filter(a => a.kind === 'drop').map(a => [a.p.id, a])), scut = ymd(new Date(Date.now() - 90 * 864e5)), shr = new Set(allShrinks().filter(x => x.pid && x.date >= scut).map(x => x.pid));
  list.forEach(p => (groups[p.cat] ||= []).push(p));
  for (const c of [...CAT_NAMES, ...Object.keys(groups).filter(c => !CATS[c])]) {
    if (!groups[c]) continue;
    h += `<h3>${esc(c)}</h3><div class="pgrid">` + groups[c].sort((a,b) => a.name.localeCompare(b.name, 'es')).map(p => {
      const b = bestFor(p.id), inList = L().some(i => i.pid === p.id);
      return `<div class="pcard"><button class="ghost pbody" data-act="openProd" data-pid="${esc(p.id)}">${pimg(p, 'pic')}
        <span class="name">${esc(p.name)}</span><span class="mute">${esc([p.brand, sizeTxt(p)].filter(Boolean).join(' · '))}</span>
        ${shr.has(p.id) ? `<span class="tag warn" style="align-self:flex-start">📉 Reduflación</span>` : ''}${drops.has(p.id) ? `<span class="tag" style="align-self:flex-start">▼ ${pctTxt(-drops.get(p.id).drop)} en ${esc(store(drops.get(p.id).sid).name)}</span>` : ''}${b ? `<span class="price">${(c => `${eur(c.v)} <small>${c.lab}</small>`)(cmpPrice(p, b.e))}</span><span class="mute">${dot(b.s.id)} ${esc(b.s.name)}</span>` : `<span class="tag warn">sin precios</span>`}</button>
        <button class="sm addl${inList ? ' in' : ''}" data-act="addList" data-pid="${esc(p.id)}">${inList ? 'En lista ✓' : '+ Lista'}</button></div>`;
    }).join('') + `</div>`;
  }
  return h + sb;
}
/* Buscar en Productos también mira el catálogo de las tiendas (Mercadona, Consum, Dia…), no solo tus productos. */
let pStore = {q: '', rows: [], busy: false, err: ''}, pStoreTimer = null;
function prodStoreBlock() {
  const q = query.trim();
  if (q.length < 3 || !online() || !CL.searchStores) return '';
  if (pStore.q !== q) { pStore = {q, rows: [], busy: true, err: ''}; clearTimeout(pStoreTimer); pStoreTimer = setTimeout(() => prodStoreSearch(q), 300); }
  return `<h3>En las tiendas</h3><div id="prodStoreRes" class="card">${prodStoreInner()}</div>`;
}
const ownedRow = r => (S.links || []).find(l => l.sid === r.sid && l.ext_id === r.ext_id && prod(l.pid))?.pid || (validEan(r.ean) && findByEan(r.ean)?.id) || '';
function prodStoreInner() {
  if (pStore.busy) return '<p class="mute" style="margin:0">Buscando…</p>';
  if (pStore.err) return `<p class="mute" style="margin:0">No se pudo buscar: ${esc(pStore.err)}</p>`;
  const rows = pStore.rows.filter(r => store(r.sid).on !== false);
  if (!rows.length) return '<p class="mute" style="margin:0">Nada en las tiendas con eso. Prueba con menos palabras o en singular.</p>';
  return rows.slice(0, 40).map(r => { const i = pStore.rows.indexOf(r), own = ownedRow(r), inList = own && L().some(x => x.pid === own);
    return `<div class="srow2">${srow(r, i).replace('data-act="pickStore"', own ? `data-act="openProd" data-pid="${esc(own)}"` : 'data-act="pickStoreP"').replace(' style="width:100%"', '')}
      <button class="sm addl${inList ? ' in' : ''}" data-act="storeToList" data-i="${i}" aria-label="Añadir ${esc(r.name)} a la lista">${inList ? '✓' : '+ Lista'}</button></div>`; }).join('')
    + (rows.length > 40 ? `<p class="mute" style="margin:6px 0 0">Hay más: escribe algo más concreto.</p>` : '');
}
async function prodStoreSearch(q) {
  try { const r = await CL.searchStores(q); if (pStore.q !== q) return; pStore.rows = r; }
  catch (e) { if (pStore.q !== q) return; pStore.err = e.message || String(e); }
  pStore.busy = false;
  const box = $('#prodStoreRes'); if (box) box.innerHTML = prodStoreInner();
}

function prodForm(p) {
  p = p || {id:'', name:'', brand:'', cat:'Despensa', amount:1, unit:'ud', ean:'', img:''};
  return `<div class="hd"><h2>${p.id ? 'Editar producto' : 'Nuevo producto'}</h2>${X}</div>
  <form id="prodForm" data-pid="${esc(p.id)}">
    <div class="row" style="align-items:center"><span id="fPrev">${pimg(p, 'pic big')}</span>
      <div class="grow"><label class="btn" style="margin:0 0 8px;display:inline-flex;align-items:center;color:var(--ink)">Hacer o elegir foto<input type="file" id="fPhoto" accept="image/*" capture="environment" hidden></label>
      <div><button type="button" class="sm" data-act="noPhoto">Quitar foto</button></div></div></div>
    <label for="fEan">Código de barras (opcional)</label>
    <div class="row"><input id="fEan" inputmode="numeric" value="${esc(p.ean)}" class="grow" style="width:auto"><button type="button" data-act="scanForm">Escanear</button></div>
    <p class="mute" id="offMsg"></p>
    <label for="fName">Nombre genérico (para comparar entre marcas)</label><input id="fName" required value="${esc(p.name)}" placeholder="Leche entera">
    <label for="fBrand">Marca habitual (opcional)</label><input id="fBrand" value="${esc(p.brand)}" placeholder="Hacendado, Pascual…">
    <div class="grid3"><div><label for="fCat">Categoría</label><select id="fCat">${CAT_NAMES.map(c => `<option${c===p.cat?' selected':''}>${esc(c)}</option>`).join('')}</select></div>
    <div><label for="fAmt">Cantidad</label><input id="fAmt" type="number" step="any" min="0" value="${esc(p.amount)}"></div>
    <div><label for="fUnit">Unidad</label><select id="fUnit">${UNITS.map(u => `<option${u===p.unit?' selected':''}>${u}</option>`).join('')}</select></div></div>
    <input type="hidden" id="fImg" value="${esc(p.img)}">
    <div class="row" style="margin-top:16px"><button class="pri grow">Guardar</button>${p.id ? `<button type="button" data-act="delProd" data-pid="${esc(p.id)}">Borrar</button>` : ''}</div>
  </form>`;
}

const REPORT_WHY = ['No es el precio de la tienda', 'Es de otro producto o tamaño', 'La oferta ya ha terminado', 'Otro'];
function reportDlg(id, pid) {
  const e = S.prices.find(x => x.id === id), p = prod(pid); if (!e || !p) return;
  openDlg(`<div class="hd"><h2>Avisar de un precio erróneo</h2>${X}</div>
    <p class="mute" style="margin-top:0">${esc(p.name)} · ${dot(e.sid)} ${esc(store(e.sid).name)} · <b>${eur(e.price)}</b> · ${esc(fdate(e.date))}</p>
    <form id="reportForm" data-id="${esc(id)}">
      ${REPORT_WHY.map((w, i) => `<label class="radio"><input type="radio" name="why" value="${esc(w)}"${i === 0 ? ' checked' : ''}> ${esc(w)}</label>`).join('')}
      <label for="repNote">Detalle (opcional)</label><input id="repNote" maxlength="120" placeholder="Por ejemplo: en tienda cuesta 1,25 €">
      <p class="mute">Dejará de contar al comparar (para ti ya, y para todos si lo avisa otra persona). Se usa el precio anterior de esa tienda, si lo hay.</p>
      <button class="pri" style="width:100%">Avisar</button></form>`);
}
// Ajustes → Precios avisados (solo administradores).
function reportsAdmin() {
  if (!S.isAdmin) return '';
  const by = {};
  (S.reports || []).filter(r => r.status === 'open').forEach(r => (by[r.price_id] ||= []).push(r));
  const rows = Object.entries(by).map(([id, rs]) => ({id, rs, e: S.prices.find(x => x.id === id)})).filter(x => x.e);
  return `<h3>Precios avisados${rows.length ? ` (${rows.length})` : ''}</h3><div class="card">${rows.length ? rows.map(({id, rs, e}) => `<div class="item"><span class="grow">
      <span class="name">${esc(prod(e.pid)?.name || '?')}</span><br><span class="mute">${dot(e.sid)} ${esc(store(e.sid).name)} · <b>${eur(e.price)}</b> · ${esc(fdate(e.date))} · ${rs.length} aviso${rs.length === 1 ? '' : 's'}</span>
      <br><span class="mute">${rs.map(r => esc(r.reason)).join(' · ')}</span></span>
      <span class="row" style="gap:6px;flex-wrap:nowrap"><button class="sm" data-act="repOk" data-id="${esc(id)}">Es correcto</button><button class="sm" data-act="repDel" data-id="${esc(id)}">Borrar</button></span></div>`).join('')
    : '<p class="mute" style="margin:0">No hay precios avisados.</p>'}</div>`;
}
/* ---------- Evolución del precio (ficha del producto) ----------
   Una línea escalonada por tienda: el precio se mantiene hasta el siguiente cambio. Se compara en la misma unidad que la
   tabla (€/kg, €/L, €/envase…). Cada tienda tiene siempre el mismo color (el de su posición fija, no su orden). */
const HIST_RANGES = {'3m': ['3 meses', 3], '6m': ['6 meses', 6], '1a': ['1 año', 12], 'todo': ['Todo', 0]};
let histRange = '6m';
const SERIES_SLOT = {mercadona: 1, consum: 2, dia: 3, carrefour: 4, lidl: 5, aldi: 6, alcampo: 7, eroski: 8};
const seriesVar = sid => SERIES_SLOT[sid] ? `var(--c${SERIES_SLOT[sid]})` : 'var(--cx)';
function niceStep(span) {
  const raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map(k => k * mag).find(st => st >= raw) || 10 * mag;
}
function priceChart(p) {
  const all = S.prices.filter(e => e.pid === p.id && !HID.has(e.id) && store(e.sid));
  const per = {};
  all.forEach(e => (per[e.sid] ||= []).push(e));
  const sids = Object.keys(per).filter(sid => store(sid).on !== false || per[sid].length);
  if (!all.length) return '';
  const end = today(), months = HIST_RANGES[histRange][1];
  const first = all.reduce((m, e) => e.date < m ? e.date : m, end);
  const start = months ? (d => d > first ? d : first)(ymd(addMonths(new Date(), -months))) : first;
  const series = sids.map(sid => {
    const h = per[sid].slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    const byDay = new Map(); h.forEach(e => byDay.set(e.date, e));   // el último del día manda
    const pts = [...byDay.values()].map(e => ({d: e.date, v: cmpPrice(p, e).v, e}));
    const before = pts.filter(x => x.d < start).pop(), inside = pts.filter(x => x.d >= start);
    const shown = before ? [{...before, d: start}, ...inside] : inside;
    return {sid, pts: shown, changes: inside};
  }).filter(x => x.pts.length);
  const daySpan = Math.round((new Date(end) - new Date(start)) / 864e5);
  const anyChange = series.some(x => x.pts.length > 1);
  const lab = cmpPrice(p, all[0]).lab;
  const head = `<h3>Evolución del precio</h3>`;
  const chips = `<div class="chips" role="group" aria-label="Periodo">${Object.entries(HIST_RANGES).map(([k, [t]]) => `<button class="chip${k === histRange ? ' on' : ''}" data-act="histRange" data-pid="${esc(p.id)}" data-r="${k}" aria-pressed="${k === histRange}">${t}</button>`).join('')}</div>`;
  if (daySpan < 2 || (!anyChange && daySpan < 7))
    return `${head}<div class="card"><p class="mute" style="margin:0">Todavía no hay historial: se irá formando con cada precio nuevo (los de las tiendas online, cada noche).</p></div>`;
  // Escalas
  const W = 320, H = 170, L = 40, R = 52, T = 10, B = 22;
  const vals = series.flatMap(x => x.pts.map(q => q.v));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < hi * 0.04) { lo -= hi * 0.05; hi += hi * 0.05; }
  const st = niceStep(hi - lo); lo = Math.max(0, Math.floor(lo / st) * st); hi = Math.ceil(hi / st) * st;
  const t0 = new Date(start).getTime(), t1 = new Date(end).getTime();
  const x = d => L + (W - L - R) * ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0));
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo || 1));
  const money = v => v.toFixed(hi < 10 ? 2 : hi < 100 ? 1 : 0).replace('.', ',');
  let g = '';
  for (let v = lo; v <= hi + st / 2; v += st) g += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="gl"/><text x="${L - 5}" y="${(y(v) + 3).toFixed(1)}" class="ax" text-anchor="end">${money(v)}</text>`;
  // Marcas del eje X: inicio, mitad y hoy
  const mid = ymd(new Date((t0 + t1) / 2));
  g += [start, mid, end].map((d, i) => `<text x="${x(d).toFixed(1)}" y="${H - 6}" class="ax" text-anchor="${['start', 'middle', 'end'][i]}">${esc(fdate(d).slice(0, 5))}</text>`).join('');
  // Líneas escalonadas, puntos en cada cambio y valor final
  const lines = series.map(sr => {
    let d = '';
    sr.pts.forEach((q, i) => { d += i ? `H${x(q.d).toFixed(1)}V${y(q.v).toFixed(1)}` : `M${x(q.d).toFixed(1)},${y(q.v).toFixed(1)}`; });
    d += `H${x(end).toFixed(1)}`;
    const dots = sr.changes.map(q => `<circle cx="${x(q.d).toFixed(1)}" cy="${y(q.v).toFixed(1)}" r="3.5" class="pt" style="fill:${seriesVar(sr.sid)}"/>`).join('');
    return `<path d="${d}" class="ln" style="stroke:${seriesVar(sr.sid)}"/>${dots}`;
  }).join('');
  // Etiquetas al final de cada línea (si no se pisan; si se pisan, las cuentan la leyenda y el aviso al tocar)
  const ends = series.map(sr => ({sid: sr.sid, v: sr.pts[sr.pts.length - 1].v})).sort((a, b) => y(a.v) - y(b.v));
  let lastY = -99;
  const labels = series.length <= 4 ? ends.map(en => { const yy = y(en.v); if (yy - lastY < 11) return ''; lastY = yy;
    return `<text x="${W - R + 5}" y="${(yy + 3.5).toFixed(1)}" class="vl">${money(en.v)} €</text>`; }).join('') : '';
  // Tramos para el aviso al tocar: entre cada fecha con algún cambio
  const days = [...new Set([start, ...series.flatMap(sr => sr.changes.map(q => q.d)), end])].filter(d => d >= start).sort();
  const valAt = (sr, d) => { let v = null; for (const q of sr.pts) if (q.d <= d) v = q.v; return v; };
  const bands = days.slice(0, -1).map((d, i) => {
    const nx = days[i + 1], x0 = x(d), x1 = x(nx);
    const lines = series.map(sr => [sr.sid, valAt(sr, d)]).filter(r => r[1] != null).sort((a, b) => a[1] - b[1]);
    const tip = `${fdate(d).slice(0, 5)}${nx !== d ? ' – ' + fdate(nx).slice(0, 5) : ''}` + lines.map(([sid, v]) => `\n${store(sid).name}: ${eur(v)}`).join('');
    return `<g data-tip="${esc(tip)}"><rect x="${x0.toFixed(1)}" y="${T}" width="${Math.max(2, x1 - x0).toFixed(1)}" height="${H - T - B}" class="band"/></g>`;
  }).join('');
  const legend = `<p class="mute legend">${series.map(sr => `<span class="li"><span class="lk" style="background:${seriesVar(sr.sid)}"></span>${esc(store(sr.sid).name)}</span>`).join(' ')}</p>`;
  const table = `<details><summary class="mute">Ver los datos</summary><table><thead><tr><th>Fecha</th><th>Tienda</th><th class="num">Precio</th><th class="num">${esc(lab)}</th></tr></thead><tbody>${
    series.flatMap(sr => sr.changes.map(q => ({...q, sid: sr.sid}))).sort((a, b) => b.d.localeCompare(a.d)).map(q => `<tr><td>${esc(fdate(q.d))}</td><td>${esc(store(q.sid).name)}</td><td class="num">${eur(q.e.price)}</td><td class="num">${eur(q.v)}</td></tr>`).join('')}</tbody></table></details>`;
  return `${head}<div class="card">${chips}
    <svg viewBox="0 0 ${W} ${H}" class="chart hist" role="img" aria-label="Evolución del precio en ${esc(series.map(sr => store(sr.sid).name).join(', '))}, ${esc(lab)}, últimos ${esc(HIST_RANGES[histRange][0])}">${g}${bands}${lines}${labels}</svg>
    <p class="mute" style="margin:2px 0 0;font-size:12px">${esc(lab)}</p>${legend}${table}</div>`;
}
function prodDetail(pid) {
  const p = prod(pid); if (!p) return closeDlg();
  const rows = S.stores.map(s => ({s, e: latest(pid, s.id)})).filter(r => r.e || r.s.on)
    .map(r => ({...r, up: r.e ? unitPrice(r.e) : null, rv: r.e ? refVal(p, r.e) : 1e9})).sort((a,b) => a.rv - b.rv);
  const hist = S.prices.filter(e => e.pid === pid).sort((a,b) => b.date.localeCompare(a.date)).slice(0, 30);
  openDlg(`<div class="hd"><h2>${esc(p.name)}</h2><button class="sm" data-act="editProd" data-pid="${esc(pid)}">Editar</button>${X}</div>
    <div class="row" style="margin-bottom:8px">${pimg(p, 'pic big')}<p class="mute grow" style="margin:0">${esc([p.brand, sizeTxt(p), p.cat, p.ean].filter(Boolean).join(' · '))}</p></div>
    <table><thead><tr><th>Tienda</th><th class="num">Precio</th><th class="num">${priceMode(p) === 'unit' ? 'Por ' + esc(canWord(p)) : esc(MODE_TXT[priceMode(p)][0].toUpperCase() + MODE_TXT[priceMode(p)].slice(1))}</th><th class="num">Fecha</th></tr></thead><tbody>
    ${rows.map((r,i) => `<tr class="${i===0&&r.e?'best':''}"><td>${dot(r.s.id)} ${esc(r.s.name)}${r.e&&r.e.brand?`<div class="mute">${esc(r.e.brand)} · ${esc(String(r.e.amount).replace('.',','))} ${esc(r.e.unit)}</div>`:''}${r.e&&r.e.offer?`<div><span class="tag warn">${esc(r.e.offer)}</span></div>`:''}</td>
      <td class="num">${r.e ? eur(r.e.price) : '—'}</td><td class="num">${r.e ? (c => eurU(c.v, c.lab))(cmpPrice(p, r.e)) : ''}</td>
      <td class="num">${r.e ? `<span class="${daysOld(r.e.date) > STALE_DAYS ? 'tag warn' : 'mute'}">${esc(fdate(r.e.date).slice(0,5))}</span><br><button class="sm ghost rep" data-act="reportPrice" data-id="${esc(r.e.id)}" data-pid="${esc(pid)}" aria-label="Avisar de que el precio de ${esc(r.s.name)} está mal" title="Avisar de un precio erróneo">⚠︎</button>` : ''}</td></tr>`).join('')}
    </tbody></table>
    ${priceMode(p) === 'kg' && p.unit === 'ud' ? `<p class="banner" style="margin:8px 0 0">Este producto está guardado por unidades. Para compararlo por kilo, pulsa <b>Editar</b> y pon cantidad 1 y unidad kg (los precios por pieza sin peso no se pueden pasar a €/kg).</p>` : ''}
    <p class="mute" style="margin:6px 0 0">${priceMode(p) === 'envase' ? `Precio por envase de ${esc(sizeTxt(p))} (si la tienda lo vende en otro tamaño, se calcula para este).` : priceMode(p) === 'unit' ? `Precio por ${esc(canWord(p))} de ${esc(sizeTxt(p))}, también en los packs.` : priceMode(p) === 'docena' ? 'Precio por docena, aunque se venda en otros tamaños.' : 'Precio por kilo.'}</p>
    ${(hid => hid.length ? `<p class="mute" style="margin:6px 0 0">⚠︎ ${hid.length === 1 ? 'Un precio avisado no cuenta' : hid.length + ' precios avisados no cuentan'} al comparar. Puedes quitar el aviso en el historial.</p>` : '')(S.prices.filter(e => e.pid === pid && HID.has(e.id)))}
    ${priceChart(p)}
    ${(sh => sh.length ? `<div class="banner" style="margin:10px 0 0"><b>📉 Reduflación</b>${sh.slice(0, 3).map(x => `<div>${dot(x.sid)} ${esc(store(x.sid).name)} (${esc(fdate(x.date))}): ${shrinkTxt(x)} · <b class="up">+${Math.round(x.hidden)} %</b> por ${x.unit === 'l' ? 'litro' : x.unit === 'kg' ? 'kilo' : 'unidad'}</div>`).join('')}</div>` : '')(shrinkOf(pid))}
    ${watchBlock(pid)}
    ${online() ? autoBlock(pid) : ''}
    <h3>Añadir precio</h3>${priceForm(pid, S.home)}
    ${hist.length ? `<details style="margin-top:14px"><summary>Historial (${hist.length})</summary><table><tbody>${hist.map(e => `<tr${HID.has(e.id) ? ' class="hid"' : ''}><td>${esc(fdate(e.date))}</td><td>${esc(store(e.sid).name)}${HID.has(e.id) ? ` <span class="tag warn">avisado</span>${myReports().some(r => r.price_id === e.id) ? ` <button class="sm ghost" data-act="unreport" data-id="${esc(e.id)}" data-pid="${esc(pid)}">Quitar aviso</button>` : ''}` : ''}</td><td class="num">${eur(e.price)}</td><td class="num"><button class="sm ghost" data-act="delPrice" data-id="${esc(e.id)}" data-pid="${esc(pid)}" aria-label="Borrar precio">✕</button></td></tr>`).join('')}</tbody></table></details>` : ''}
    <div class="row" style="margin-top:14px"><button class="pri grow" data-act="addList" data-pid="${esc(pid)}">${L().some(i=>i.pid===pid)?'Ya está en tu lista ✓':'Añadir a mi lista'}</button></div>`);
}
/* ---------- Precios automáticos (catálogo de las tiendas online, se actualiza cada noche) ---------- */
const ONLINE_STORES = ['mercadona', 'consum', 'dia', 'lidl', 'aldi'];   // Lidl y Aldi: solo sus ofertas de la semana (no tienen más precios en su web)
const linkOf = (pid, sid) => (S.links || []).find(l => l.pid === pid && l.sid === sid);
const validEan = x => /^\d{8,14}$/.test(String(x || ''));
function autoBlock(pid) {
  const rows = ONLINE_STORES.filter(sid => S.stores.some(s => s.id === sid)).map(sid => {
    const l = linkOf(pid, sid);
    return `<div class="item">${dot(sid)}<span class="grow"><b>${esc(store(sid).name)}</b><div class="mute">${l ? esc(l.label || 'Vinculado') : 'Sin vincular'}</div></span>
      <button class="sm" data-act="linkStore" data-pid="${esc(pid)}" data-sid="${sid}">${l ? 'Cambiar' : 'Vincular'}</button></div>`;
  }).join('');
  return `<h3>Precios automáticos</h3><div class="card"><p class="mute" style="margin-top:0">Vincula el producto con el de cada tienda online y su precio se actualizará solo cada noche.</p>${rows}</div>`;
}
let storeCtx = null, storeRes = [], storeSeq = 0, storeTimer = null;
function storeDlg(ctx) {
  storeCtx = ctx;
  const p = ctx.pid ? prod(ctx.pid) : null, l = ctx.pid ? linkOf(ctx.pid, ctx.sid) : null;
  openDlg(`<div class="hd"><h2>${ctx.pid ? `Vincular con ${esc(store(ctx.sid).name)}` : 'Buscar en los supermercados'}</h2>${X}</div>
    ${ctx.pid ? '' : '<p class="mute" style="margin-top:0">Catálogo de Mercadona (precios de tu zona), Consum y Dia, y las ofertas de la semana de Lidl (precios de Murcia) y Aldi, actualizado cada noche. Elige un producto para añadirlo con su foto y su precio.</p>'}
    <input id="storeQ" type="search" placeholder="Leche entera, aceite de oliva…" value="${esc(p ? p.name : '')}" autocomplete="off">
    ${l ? `<p class="mute">Ahora: <b>${esc(l.label || 'vinculado')}</b> <button class="sm" data-act="unlinkStore" data-pid="${esc(ctx.pid)}" data-sid="${esc(ctx.sid)}">Quitar vínculo</button></p>` : ''}
    <div id="storeRes" class="card" style="margin-top:10px"></div>`);
  runStoreSearch();
  if (!p) setTimeout(() => $('#storeQ')?.focus(), 50);
}
const sizeOf = r => `${String(r.amount).replace('.', ',')} ${r.unit === 'l' ? 'L' : r.unit}`;
const srow = (r, i) => `<button class="ghost item tleft" style="width:100%" data-act="pickStore" data-i="${i}">
  ${pimg({img: r.img, cat: r.cat, ean: r.ean}, 'thumb')}
  <span class="grow"><span class="name">${esc(r.name)}</span><div class="mute">${dot(r.sid)} ${esc(store(r.sid).name)}${r.brand ? ' · ' + esc(r.brand) : ''} · ${esc(sizeOf(r))}</div>
  ${r.offer ? `<span class="tag warn">${esc(r.offer)}</span>` : ''}</span>
  <span class="num">${rowPrice(r)}</span></button>`;
function rowPrice(r) {
  const mode = priceMode(r);
  if (mode === 'kg' && r.ref_price && r.ref_unit !== 'ud') {
    const whole = r.amount === 1 && r.unit === r.ref_unit;
    return `<b>${eur(r.ref_price)}</b> <small>${unitLabel(r.ref_unit)}</small>${whole ? '' : `<br><span class="mute">${eur(r.price)} ${r.unit === 'ud' || /pieza/i.test(r.name) ? 'la pieza' : 'el envase'}</span>`}`;
  }
  if (mode === 'docena' && r.ref_unit === 'ud' && r.ref_price) return `<b>${eur(r.price)}</b><br><span class="mute">${eur(r.ref_price * 12)} €/docena</span>`;
  // Packs de bebida (latas, botellas de agua…): también el precio de cada una.
  const k = mode === 'unit' || (r.cat === 'Bebidas' && /pack|\d\s*x\s*\d/i.test(r.name)) ? packUnits(r) : 1;
  return `<b>${eur(r.price)}</b>${k > 1 ? `<br><span class="mute">${eur(r.price / k)} €/${canWord(r, k)}</span>` : ''}`;
}
async function runStoreSearch() {
  const box = $('#storeRes'), q = $('#storeQ')?.value || '';
  if (!box) return;
  if (!CL.searchWords(q).length) { box.innerHTML = '<p class="mute" style="margin:0">Escribe qué buscas.</p>'; return; }
  const my = ++storeSeq;
  box.innerHTML = '<p class="mute" style="margin:0">Buscando…</p>';
  try {
    const r = await CL.searchStores(q, storeCtx.pid ? storeCtx.sid : '');
    if (my !== storeSeq || !$('#storeRes')) return;
    storeRes = r;
    box.innerHTML = r.length ? r.map(srow).join('')
      : '<p class="empty">Sin resultados. Prueba con menos palabras. (Si acabas de activar los precios automáticos, el catálogo se rellena la primera noche.)</p>';
  } catch (e) { if (my === storeSeq) box.innerHTML = `<p class="mute">No se pudo buscar: ${esc(e.message || e)}</p>`; }
}
function linkStore(pid, r, quiet) {
  S.links = (S.links || []).filter(l => !(l.pid === pid && l.sid === r.sid));
  const l = {pid, sid: r.sid, ext_id: r.ext_id, label: r.name};
  S.links.push(l);
  if (online()) CL.put('product_links', {...l, created_by: CL.user.id}, 'pid,sid');
  // Su precio de hoy, ya (después se actualiza solo cada noche).
  const ex = latest(pid, r.sid);
  if (!ex || +ex.price !== r.price || +ex.amount !== r.amount || (ex.offer || '') !== (r.offer || '')) {
    const e = {id: uid(), pid, sid: r.sid, price: r.price, amount: r.amount, unit: r.unit, brand: r.brand || '', ean: validEan(r.ean) ? r.ean : '', date: today(), offer: r.offer || ''};
    S.prices.push(e); sync.price(e);
  }
  const p = prod(pid);
  if (p && !p.img && r.img) { p.img = r.img; sync.prod(p); }
  if (quiet) return save();
  save(); render(); toast(`Vinculado con ${store(r.sid).name}`);
  prodDetail(pid);
}
// Producto nuevo a partir de un producto de una tienda.
function storeRowProduct(r) {
  const mode = priceMode(r), k = mode === 'unit' ? packUnits(r) : 1;
  // Fruta y fresco: 1 kg; lata/botellín de un pack: el tamaño de una; resto: el envase tal cual.
  const size = mode === 'kg' && r.ref_unit !== 'ud' ? {amount: 1, unit: r.ref_unit} : {amount: Math.round(r.amount / k * 1000) / 1000, unit: r.unit};
  return {id: uid(), name: r.name.replace(/\s·\s.*$/, '').replace(/\s+pack\s*\d+\s*x.*$/i, ''), brand: r.brand || '', cat: CAT_NAMES.includes(r.cat) ? r.cat : 'Otros',
    ...size, ean: validEan(r.ean) && k === 1 ? r.ean : '', img: r.img || ''};
}
function pickStore(r) {
  if (storeCtx?.pid) return linkStore(storeCtx.pid, r);
  // Nuevo producto desde la tienda (si ya existe uno con ese código de barras, se vincula a ese).
  const ex = validEan(r.ean) && findByEan(r.ean);
  if (ex) return linkStore(ex.id, r);
  openDlg(prodForm({...storeRowProduct(r), id: ''}));
  $('#offMsg').textContent = `Datos de ${store(r.sid).name}. Mejor un nombre genérico ("Leche entera") para comparar entre marcas: luego podrás vincularlo también con las otras tiendas.`;
  afterSave = pid => linkStore(pid, r);
  // La tienda no trae foto: se busca por el código de barras en Open Food Facts.
  if (!r.img && validEan(r.ean)) offLookup(r.ean).then(d => { if (d?.img && $('#prodForm') && !$('#fImg').value) { $('#fImg').value = d.img; $('#fPrev').innerHTML = `<img class="pic big" src="${esc(d.img)}" alt="" referrerpolicy="no-referrer">`; } });
}

function priceForm(pid, sid) {
  const p = prod(pid);
  return `<form id="priceForm" data-pid="${esc(pid)}">
    <div class="grid2"><div><label for="pStore">Tienda</label><select id="pStore">${storeOpts(sid, true)}</select></div>
    <div><label for="pPrice">Precio (€)</label><input id="pPrice" type="number" step="0.01" min="0" inputmode="decimal" required></div></div>
    <div class="grid3"><div><label for="pBrand">Marca en esa tienda</label><input id="pBrand" placeholder="Hacendado…"></div>
    <div><label for="pAmt">Cantidad</label><input id="pAmt" type="number" step="any" min="0" value="${esc(p.amount)}"></div>
    <div><label for="pUnit">Unidad</label><select id="pUnit">${UNITS.map(u => `<option${u===p.unit?' selected':''}>${u}</option>`).join('')}</select></div></div>
    <div class="grid2"><div><label for="pDate">Fecha</label><input id="pDate" type="date" value="${today()}"></div>
    <div><label for="pOffer">Oferta (opcional)</label><input id="pOffer" placeholder="2ª ud -50%"></div></div>
    <button class="pri" style="margin-top:12px;width:100%">Guardar precio</button></form>`;
}

/* ---------- Tickets ---------- */
const TICKET_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['store', 'store_name', 'date', 'total', 'lines'],
  properties: {
    store: {type: 'string', enum: [...DEFAULT_STORES.map(s => s.id), 'otro']},
    store_name: {type: 'string'},
    date: {type: 'string', description: 'YYYY-MM-DD o cadena vacía'},
    total: {type: 'number'},
    lines: {type: 'array', items: {
      type: 'object', additionalProperties: false,
      required: ['raw', 'name', 'brand', 'category', 'qty', 'weighed', 'unit_price', 'total', 'amount', 'unit'],
      properties: {
        raw: {type: 'string'}, name: {type: 'string'}, brand: {type: 'string'},
        category: {type: 'string', enum: CAT_NAMES},
        qty: {type: 'number'}, weighed: {type: 'boolean'}, unit_price: {type: 'number'}, total: {type: 'number'},
        amount: {type: 'number'}, unit: {type: 'string', enum: UNITS}
      }}}
  }
};
const TICKET_PROMPT = `Es un ticket de compra de un supermercado español. Si hay varias imágenes, son capturas consecutivas del mismo ticket que se solapan: cada producto UNA sola vez. Si la cantidad tiene decimales (0,235) es un producto al peso en kg. Ignora las líneas "Acumula al cheque". Extrae cada línea de producto.
- raw: la línea tal cual aparece en el ticket, INCLUIDA la cantidad del principio (p. ej. "0,235 AÑOJO GUISAR").
- name: nombre GENÉRICO en español, sin marca y sin abreviaturas, con mayúscula inicial (p. ej. "LECHE ENT HACEND 1L" -> "Leche entera").
- brand: marca si se deduce (Hacendado, Deliplus, Consum, Milbona…), si no "".
- qty: unidades compradas; si es a granel/pesado, los kg (weighed=true).
- Fruta, verdura, carne y pescado al peso: weighed=true, qty en kg (300 g -> 0.3) y unit_price en €/kg.
- unit_price: precio de una unidad (o €/kg si weighed). total: importe de la línea.
- Tickets de Consum (columnas CANT ARTICULO PVP EUROS): una CANT con decimales (0,235 AÑOJO GUISAR 4,22) es lo pesado en el mostrador de carne, charcutería o quesos: qty=0.235, weighed=true, total=4.22 y unit_price = total/qty (17.957 €/kg), amount 1 y unit "kg". El último número es el importe, nunca el €/kg.
- amount y unit: tamaño del envase si se deduce del texto (1 l, 500 g, 6 ud); si no, 1 y "ud". Para pesados: 1 y "kg".
- Aplica en la línea los descuentos que aparezcan justo debajo de ella (total ya descontado).
- No incluyas totales, IVA, pagos, bolsas de plástico ni puntos de fidelidad.
- store: identificador de la cadena ("otro" si no es ninguna de la lista). date: fecha del ticket en formato YYYY-MM-DD.`;

let sdkP = null;
const loadSDK = () => sdkP ||= import(SDK_URL).then(m => m.default || m.Anthropic);
/* Modo sin servidor: la clave puesta en Ajustes. Se deduce el proveedor por cómo empieza:
   sk-ant-… Anthropic (Claude) · AIza… Google (Gemini) · sk-or-… OpenRouter · cualquier otra OpenAI (ChatGPT). */
const AI_DEFAULT = {anthropic: 'claude-opus-5-5', openai: 'gpt-5-mini', gemini: 'gemini-2.5-flash', openrouter: 'openai/gpt-5-mini'};
const AI_NAME = {anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini', openrouter: 'OpenRouter'};
function aiKind(key) { return /^sk-ant-/.test(key) ? 'anthropic' : /^AIza/.test(key) ? 'gemini' : /^sk-or-/.test(key) ? 'openrouter' : 'openai'; }
function aiModel(kind) {
  const m = (S.cfg.model || '').trim();
  const fits = kind === 'anthropic' ? /^claude/.test(m) : kind === 'gemini' ? /^gemini/.test(m) : kind === 'openrouter' ? m.includes('/') : m && !/^(claude|gemini)/.test(m);
  return fits ? m : AI_DEFAULT[kind];
}
function parseAIJson(text) {
  const s = String(text || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch (e) {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  try { if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1)); } catch (e) {}
  throw new Error('La IA devolvió una respuesta que no se pudo interpretar. Prueba de nuevo.');
}
async function aiPost(kind, url, headers, body) {
  let res;
  try { res = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)}); }
  catch (e) { throw new Error('Sin conexión con el servicio de IA.'); }
  const txt = await res.text();
  if (!res.ok) {
    const d = txt.toLowerCase(), who = AI_NAME[kind];
    const err = new Error(
      res.status === 401 || /api key not valid|invalid api key|api_key_invalid/.test(d) ? `La clave de ${who} no es válida. Revísala en Ajustes.`
      : /insufficient_quota|credit balance|billing|exceeded your current quota|payment/.test(d) ? `La cuenta de ${who} no tiene saldo o superó su límite de gasto.`
      : res.status === 404 || /model_not_found|does not exist|not have access to (the )?model|unknown model|invalid model/.test(d) ? `El modelo "${body.model || ''}" no está disponible en tu cuenta de ${who}. Cambia el modelo en Ajustes.`
      : res.status === 429 ? 'Demasiadas peticiones seguidas. Espera un minuto.'
      : `Error del servicio de IA (${res.status}).`);
    err.status = res.status; err.raw = txt; throw err;
  }
  return JSON.parse(txt);
}
// files: [{type, data(base64)}]
async function readTicketAI(files) {
  const key = S.cfg.key, kind = aiKind(key), model = aiModel(kind);
  const schemaText = `\nResponde SOLO con un objeto JSON que cumpla este esquema JSON:\n${JSON.stringify(TICKET_SCHEMA)}`;
  if (kind === 'gemini') {
    const parts = [...files.map(f => ({inline_data: {mime_type: f.type, data: f.data}})), {text: TICKET_PROMPT + schemaText}];
    const r = await aiPost(kind, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {'x-goog-api-key': key}, {contents: [{role: 'user', parts}], generationConfig: {responseMimeType: 'application/json', maxOutputTokens: 32000}});
    const c = r.candidates?.[0];
    if (!c) throw new Error('La IA no ha podido procesar esta imagen.');
    return parseAIJson((c.content?.parts || []).map(p => p.text || '').join(''));
  }
  if (kind === 'openai' || kind === 'openrouter') {
    const content = files.map(f => f.type === 'application/pdf'
      ? {type: 'file', file: {filename: 'ticket.pdf', file_data: `data:application/pdf;base64,${f.data}`}}
      : {type: 'image_url', image_url: {url: `data:${f.type};base64,${f.data}`, detail: 'high'}});
    const req = (model, format, extra = '') => ({model, messages: [{role: 'user', content: [...content, {type: 'text', text: TICKET_PROMPT + extra}]}],
      response_format: format, max_completion_tokens: 32000, ...(/^(openai\/)?(gpt-5|o\d)/.test(model) && !extra ? {reasoning_effort: 'low'} : {})});
    const url = (kind === 'openrouter' ? 'https://openrouter.ai/api/v1' : 'https://api.openai.com/v1') + '/chat/completions';
    const h = {Authorization: `Bearer ${key}`};
    // Si la cuenta no tiene el modelo (cuentas nuevas o proyectos con modelos limitados), se prueba con el siguiente.
    const pre = kind === 'openrouter' ? 'openai/' : '', models = [model, ...['gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'].map(m => pre + m).filter(m => m !== model)];
    const noModel = e => e.status === 404 || /model_not_found|does not exist|not have access to (the )?model|unknown model|invalid model/i.test(e.raw || '') || (e.status === 403 && /model/i.test(e.raw || ''));
    let r;
    for (let i = 0; !r; i++) {
      try {
        try { r = await aiPost(kind, url, h, req(models[i], {type: 'json_schema', json_schema: {name: 'ticket', strict: true, schema: TICKET_SCHEMA}})); }
        catch (e) {
          if (e.status !== 400 || !/response_format|json_schema|schema|reasoning_effort/i.test(e.raw || '')) throw e;
          r = await aiPost(kind, url, h, req(models[i], {type: 'json_object'}, schemaText));
        }
      } catch (e) {
        if (!noModel(e)) throw e;
        if (i + 1 >= models.length) throw new Error(`Tu cuenta de ${AI_NAME[kind]} no tiene ninguno de estos modelos: ${models.join(', ')}. Pon uno que tengas en Ajustes.`);
      }
    }
    const ch = r.choices?.[0];
    if (ch?.message?.refusal) throw new Error('La IA no ha podido procesar esta imagen.');
    if (ch?.finish_reason === 'length') throw new Error('El ticket es demasiado largo; prueba por partes.');
    return parseAIJson(ch?.message?.content);
  }
  const Anthropic = await loadSDK();
  const client = new Anthropic({apiKey: key, dangerouslyAllowBrowser: true});
  const blocks = files.map(o => o.type === 'application/pdf'
    ? {type: 'document', source: {type: 'base64', media_type: o.type, data: o.data}}
    : {type: 'image', source: {type: 'base64', media_type: o.type, data: o.data}});
  const req = {
    model, max_tokens: 16000,
    output_config: {effort: 'medium', format: {type: 'json_schema', schema: TICKET_SCHEMA}},
    messages: [{role: 'user', content: [...blocks, {type: 'text', text: TICKET_PROMPT}]}]
  };
  // Si el modelo rechaza la petición, la API la reintenta con otro modelo (no disponible en Haiku).
  if (!model.includes('haiku')) { req.betas = ['server-side-fallback-2026-07-01']; req.fallbacks = 'default'; }
  let r;
  try { r = await client.beta.messages.create(req); }
  catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('La clave de Anthropic no es válida. Revísala en Ajustes.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Demasiadas peticiones seguidas. Espera un minuto.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Sin conexión con el servicio de IA.');
    if (e instanceof Anthropic.NotFoundError) throw new Error(`El modelo "${model}" no está disponible. Cambia el modelo en Ajustes.`);
    if (e instanceof Anthropic.APIError) throw new Error(`Error del servicio de IA (${e.status ?? '?'}).`);
    throw e;
  }
  if (r.stop_reason === 'refusal') throw new Error('La IA no ha podido procesar esta imagen.');
  if (r.stop_reason === 'max_tokens') throw new Error('El ticket es demasiado largo; prueba por partes.');
  const t = r.content.find(b => b.type === 'text');
  if (!t) throw new Error('Respuesta vacía.');
  return parseAIJson(t.text);
}

/* Lector gratuito: texto copiado del ticket (Google Lens / Texto en vivo, o el ticket digital).
   Entiende el formato de Consum ("CANT ARTICULO PVP TOTAL", cantidades con decimales = kg)
   y el de "nombre / 1,234 kg x 2,59 €/kg 3,20" de otras cadenas. */
function parseTicketText(txt) {
  const T = txt.replace(/\r/g, '');
  const nlow = ' ' + norm(T).replace(/[^a-z0-9ñ]+/g, ' ') + ' ';   // palabra entera: "spar" no debe salir de "espárragos"
  const sid = DEFAULT_STORES.find(s => [s.id, norm(s.name)].some(k => nlow.includes(' ' + k + ' ')))?.id || 'otro';
  let date = '';
  for (const dm of T.matchAll(/(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2}|\d{2})\b/g)) {
    if (+dm[2] >= 1 && +dm[2] <= 12 && +dm[1] >= 1 && +dm[1] <= 31) { date = `${dm[3].length === 2 ? '20' + dm[3] : dm[3]}-${dm[2].padStart(2,'0')}-${dm[1].padStart(2,'0')}`; break; }
  }
  const skip = /total|iva|i\.v\.a|tarj|efectivo|cambio|entregado|base imp|subtotal|visa|mastercard|importe|abonar|n\.?i\.?f|c\.?i\.?f|factura|ticket|gracias|bolsa|puntos|ahorro|acumula|cheque|socio|dni|cuota|tel[eé]f|tlf|www\.|@|banco|autori|ref:|verificado|cooperativa|^c:\d|cant\s+art/i;
  const lines = []; let total = 0, pending = '';
  const rows = T.split('\n').map(s => s.trim()).filter(Boolean);
  const cap = n => n.charAt(0) + n.slice(1).toLowerCase();
  const P = '\\d+[.,]\\d{2}';
  for (const r of rows) {
    if (skip.test(r)) { const tm = r.match(/total(?: factura)?[^\d-]*(\d+[.,]\d{2})/i); if (tm && !total) total = num(tm[1]); pending = ''; continue; }
    const w = r.match(new RegExp(`(\\d+[.,]\\d{1,3})\\s*kg\\s*[x×*]\\s*(${P})[^\\d]*?(${P})?\\s*$`, 'i'));
    if (w) {
      const kg = num(w[1]), up = num(w[2]), tot = w[3] ? num(w[3]) : Math.round(kg * up * 100) / 100;
      if (pending) lines.push({raw: pending + ' ' + r, name: cap(pending), brand: '', category: 'Frutas y verduras', qty: kg, weighed: true, unit_price: up, total: tot, amount: 1, unit: 'kg'});
      pending = ''; continue;
    }
    // [cantidad] nombre [precio unidad] importe   ·  cantidad "0,235" = kg
    const m = r.match(new RegExp(`^(?:(\\d{1,3}(?:[.,]\\d{1,3})?)\\s+)?(.*?[a-záéíóúñ].*?)(?:\\s+(${P}))?\\s+(-?${P})\\s*[a-z€]?$`, 'i'));
    if (!m) { pending = /[a-záéíóúñ]{3}/i.test(r) && !/\d{2}[\/:]\d{2}/.test(r) ? r : ''; continue; }
    pending = '';
    const price = num(m[4]);
    if (price < 0 && lines.length) { lines[lines.length-1].total += price; continue; }
    const qs = m[1] || '1', weighed = /[.,]/.test(qs), qty = num(qs) || 1;
    let up = m[3] ? num(m[3]) : price / qty, name = m[2].trim();
    // Si el "precio unidad" no cuadra con cantidad × precio = importe, era parte del nombre (p. ej. "LAGER 0,33").
    if (m[3] && Math.abs(up * qty - price) > .02) { name = `${name} ${m[3]}`; up = price / qty; }
    lines.push({raw: r, name: cap(name), brand: '', category: weighed ? (/queso/i.test(name) ? 'Lácteos y huevos' : 'Carne y pescado') : 'Otros', qty, weighed,
      unit_price: Math.round(up * 1000) / 1000, total: price, amount: 1, unit: weighed ? 'kg' : 'ud'});
  }
  return {store: sid, store_name: '', date, total: total || lines.reduce((a, l) => a + l.total, 0), lines};
}

const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function guessProduct(line, sid) {
  const a = S.aliases[sid + '|' + norm(line.raw)];
  if (a && prod(a)) return a;
  const words = t => norm(t).split(' ').filter(w => w.length > 2).map(w => w.length > 4 ? w.replace(/(es|s)$/, '') : w);
  const tw = new Set(words(line.name));
  let best = null, bs = 0;
  for (const p of S.products) {
    const pw = words(p.name);
    if (!pw.length || !tw.size) continue;
    // Todas (o casi todas) las palabras del producto deben estar en la línea; a igualdad, la que menos sobra.
    const inter = pw.filter(w => tw.has(w)).length, cover = inter / pw.length, sc = cover + .01 * inter / tw.size;
    if (cover >= .75 && sc > bs) { bs = sc; best = p.id; }
  }
  return best || '';
}

let draft = null;
/* Fresco comprado por piezas sin peso ("1 BANANA 0,87"): el ticket no dice los kg, pero la tienda publica su €/kg
   en el catálogo online. Se usa ese €/kg de la misma tienda y el peso se deduce de lo pagado (≈). */
const kgCache = new Map();
async function catalogKg(name, sid) {
  if (!online() || !CL.searchStores || !ONLINE_STORES.includes(sid)) return null;
  const key = sid + '|' + norm(name);
  if (kgCache.has(key)) return kgCache.get(key);
  const words = CL.searchWords(name), first = words[0];
  if (!first) return null;
  const ok = r => r.ref_price > 0 && r.ref_unit === 'kg' && (priceMode(r) === 'kg' || /pieza aprox|granel/i.test(r.name)) && CL.searchWords(r.name)[0] === first;
  let found = null;
  try {
    for (const q of [name, first]) {
      const rows = (await CL.searchStores(q, sid)).filter(ok);
      found = rows.find(r => /pieza|granel/i.test(r.name)) || rows[0] || null;
      if (found) break;
    }
  } catch (e) { return null; }
  kgCache.set(key, found);
  return found;
}
async function estimateFresh(lines, sid) {
  let n = 0;
  for (const l of lines) {
    if (l.weighed || l.pid === '-' || String(l.unit || 'ud') !== 'ud' || !(+l.total > 0)) continue;
    if (priceMode({name: l.name || l.raw || '', cat: l.category, amount: 1, unit: 'kg'}) !== 'kg') continue;
    const r = await catalogKg(l.name || l.raw, sid);
    if (!r) continue;
    Object.assign(l, {weighed: true, est: true, unit_price: r.ref_price, qty: Math.round(l.total / r.ref_price * 1000) / 1000, amount: 1, unit: 'kg'});
    n++;
  }
  return n;
}
/* Ticket de Consum: una cantidad con decimales (0,235) es lo pesado en el mostrador de carne o charcutería.
   Arregla las líneas y precios que se guardaron por unidades antes de esta versión: €/kg = importe ÷ kg. */
function repairWeighed() {
  let fixed = 0;
  const touched = new Set();
  for (const t of S.tickets) {
    let ch = false;
    const lines = t.lines.filter(l => !l.est && l.total > 0 && prod(l.pid));
    const kgs = new Map(lines.map(l => [l, lineKg(l)]));
    for (const l of lines) {
      const kg = kgs.get(l); if (!kg) continue;
      const p = prod(l.pid);
      if (!l.w || +l.qty !== kg) { l.w = true; l.qty = kg; ch = true; }
      if (p.unit !== 'kg' && !(p.unit === 'g' && p.amount === 1000)) {
        // Lo del mostrador se compara por kilo (el resto de tiendas siguen valiendo: se pasa todo a la misma base).
        if (p.unit === 'ud' || p.unit === 'g') { p.amount = 1; p.unit = 'kg'; sync.prod(p); touched.add(p.id); }
      }
      const [pq] = base(p.amount, p.unit), q = kg / pq;
      if (Math.abs((l.q ?? 0) - q) > 1e-6) { l.q = q; ch = true; }
      // Precios de ese día y tienda: cada uno debe ser el €/kg de alguna línea pesada de este producto.
      const perKgs = lines.filter(o => o.pid === l.pid && kgs.get(o)).map(o => Math.round(o.total / kgs.get(o) * 1000) / 1000);
      const perKg = Math.round(l.total / kg * 1000) / 1000;
      for (const e of S.prices.filter(e => e.pid === p.id && e.sid === t.sid && e.date === t.date)) {
        const ek = e.unit === 'kg' ? e.price / (+e.amount || 1) : null;
        if (ek != null && perKgs.some(v => Math.abs(v - ek) <= v * .02)) continue;
        Object.assign(e, {price: perKg, amount: 1, unit: 'kg'}); sync.price(e); touched.add(p.id);
        break;
      }
    }
    if (ch) { sync.ticket(t); fixed++; }
  }
  if (fixed || touched.size) save();
  return touched.size + fixed;
}
// Arregla los productos frescos que se guardaron por unidades antes de esta versión (una vez por sesión).
let freshFixed = false;
async function repairFresh() {
  if (freshFixed || !online()) return;
  freshFixed = true;
  let fixed = 0;
  for (const p of S.products.filter(p => p.unit === 'ud' && priceMode({...p, unit: 'kg'}) === 'kg').slice(0, 40)) {
    const byStore = {};
    S.prices.filter(e => e.pid === p.id && e.unit === 'ud' && ONLINE_STORES.includes(e.sid)).forEach(e => (byStore[e.sid] ||= []).push(e));
    let any = false;
    for (const sid in byStore) {
      const r = await catalogKg(p.name, sid);
      if (!r) continue;
      for (const e of byStore[sid]) { Object.assign(e, {price: r.ref_price, amount: 1, unit: 'kg'}); sync.price(e); }
      for (const t of S.tickets.filter(t => t.sid === sid)) {
        let ch = false;
        for (const l of t.lines) if (l.pid === p.id && !l.w && l.total > 0) { l.w = true; l.est = true; l.qty = l.q = Math.round(l.total / r.ref_price * 1000) / 1000; ch = true; }
        if (ch) sync.ticket(t);
      }
      any = true;
    }
    if (any) { p.amount = 1; p.unit = 'kg'; sync.prod(p); fixed++; }
  }
  if (fixed) { save(); render(); toast(`${fixed} productos de fruta y verdura pasados a €/kg`); }
}

/* Fruta, verdura, carne y pescado frescos van siempre al peso (€/kg): una cantidad con decimales (0,300) son kg,
   y una bandeja o bolsa con su peso (300 g) también se pasa a kg para sacar el precio por kilo. */
// Kilos de una línea: la cantidad con decimales, o la que aparece al principio del texto del ticket ("0,235 AÑOJO…").
function lineKg(l) {
  const q = +l.qty;
  if (q > 0 && q % 1 !== 0 && q < 50) return q;
  const m = String(l.raw || '').match(/^\s*(\d{1,2}[.,]\d{2,3})\s+(?!kg\b)[a-zñ1/]/i);
  const k = m ? num(m[1]) : 0;
  return k > 0 && k < 50 && (!q || q === 1 || l.w || l.weighed) ? k : null;
}
function weighLine(l) {
  const raw = lineKg(l); if (raw && raw !== +l.qty) l = {...l, qty: raw, weighed: true};
  const qty = +l.qty || 1, total = +l.total || 0, unit = String(l.unit || '').toLowerCase();
  const fresh = priceMode({name: l.name || l.raw || '', cat: l.category, amount: 1, unit: 'kg'}) === 'kg';
  let kg = null;
  if (l.weighed || (qty % 1 !== 0 && qty < 50)) kg = qty;
  else if (fresh && (unit === 'kg' || unit === 'g') && +l.amount > 0) kg = qty * (unit === 'g' ? +l.amount / 1000 : +l.amount);
  if (!kg || !(kg > 0)) return l;
  const perKg = total > 0 ? Math.round(total / kg * 1000) / 1000 : +l.unit_price || 0;
  return {...l, weighed: true, qty: Math.round(kg * 1000) / 1000, unit_price: perKg, amount: 1, unit: 'kg'};
}
function reviewTicket(data) {
  const sid = S.stores.some(s => s.id === data.store) ? data.store : (shopStore || S.home);
  draft = {sid, date: /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ? data.date : today(), total: +data.total || 0,
    lines: (data.lines || []).filter(l => l.raw || l.name).map(weighLine).map(l => ({...l, pid: guessProduct(l, sid)}))};
  renderReview();
  const d = draft;
  estimateFresh(d.lines, d.sid).then(n => { if (n && draft === d && $('#rLines')) renderReview(); });
}
function renderReview() {
  const d = draft, opts = `<option value="">— Nuevo producto —</option><option value="-">Ignorar esta línea</option>` +
    [...S.products].sort((a,b) => a.name.localeCompare(b.name, 'es')).map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(sizeTxt(p))})</option>`).join('');
  const sum = d.lines.reduce((a, l) => a + (l.pid === '-' ? 0 : +l.total || 0), 0);
  openDlg(`<div class="hd"><h2>Revisar ticket</h2>${X}</div>
    <p class="mute" style="margin-top:0">Comprueba cada línea. Lo que relaciones aquí se recuerda para el próximo ticket de esa tienda.</p>
    <div class="grid2"><div><label for="rStore">Tienda</label><select id="rStore">${storeOpts(d.sid, true)}</select></div>
    <div><label for="rDate">Fecha</label><input id="rDate" type="date" value="${esc(d.date)}"></div></div>
    <div id="rLines">${d.lines.map((l, k) => `<div class="rline">
      <div class="row"><span class="mute grow mono">${esc(l.raw)}</span><b class="num">${eur(l.total)}</b></div>
      <div class="grid2"><select data-rk="${k}" data-f="pid" aria-label="Producto">${opts.replace(`value="${esc(l.pid)}"`, `value="${esc(l.pid)}" selected`)}</select>
      <input data-rk="${k}" data-f="name" value="${esc(l.name)}" aria-label="Nombre si es nuevo" ${l.pid ? 'hidden' : ''}></div>
      <div class="mute">${l.weighed ? `${l.est ? '≈' : ''}${String(l.qty).replace('.',',')} kg × ${eur(l.unit_price)}/kg${l.est ? ` (€/kg de ${esc(store(d.sid).name)})` : ''}` : `${l.qty} × ${eur(l.unit_price)}`}${l.brand ? ' · ' + esc(l.brand) : ''}</div></div>`).join('')}</div>
    <div class="tl tot"><span>Suma de líneas</span><span class="num">${eur(sum)}</span></div>
    ${d.total && Math.abs(d.total - sum) > .05 ? `<p class="tag warn">El ticket dice ${eur(d.total)}: revisa si falta o sobra alguna línea.</p>` : ''}
    <button class="pri" data-act="saveTicket" style="width:100%;margin-top:12px">Guardar ticket y precios</button>`);
}
function saveDraft() {
  const d = draft; if (!d) return;
  d.sid = $('#rStore').value; d.date = $('#rDate').value || today();
  const t = {id: uid(), uid: S.cur, sid: d.sid, date: d.date, total: 0, lines: []};
  for (const l of d.lines) {
    if (l.pid === '-') continue;
    let p = prod(l.pid);
    if (!p) {
      p = {id: uid(), name: (l.name || l.raw).trim(), brand: l.brand || '', cat: CATS[l.category] ? l.category : 'Otros',
        amount: l.weighed ? 1 : (+l.amount || 1), unit: l.weighed ? 'kg' : (UNITS.includes(l.unit) ? l.unit : 'ud'), ean: '', img: ''};
      S.products.push(p); sync.prod(p);
    }
    // Si el producto estaba guardado por unidades y ahora se ha comprado al peso, pasa a compararse por kilo.
    if (l.weighed && p.unit === 'ud') { p.amount = 1; p.unit = 'kg'; sync.prod(p); }
    const ak = d.sid + '|' + norm(l.raw);
    if (S.aliases[ak] !== p.id) { S.aliases[ak] = p.id; sync.alias(ak, p.id); }
    const [pq] = base(p.amount, p.unit);
    const entry = l.weighed ? {price: +l.unit_price || (l.total / l.qty), amount: 1, unit: 'kg'}
      : {price: +l.unit_price || (l.total / (l.qty || 1)), amount: p.amount, unit: p.unit};
    if (entry.price > 0) { const e = {id: uid(), pid: p.id, sid: d.sid, ...entry, brand: l.brand || '', ean: '', date: d.date, offer: ''}; S.prices.push(e); sync.price(e); }
    const q = l.weighed && p.unit !== 'ud' ? (+l.qty || 1) / pq : (+l.qty || 1);
    t.lines.push({raw: l.raw, pid: p.id, qty: +l.qty || 1, q, w: !!l.weighed, total: +l.total || 0, ...(l.est ? {est: true} : {})});
    t.total += +l.total || 0;
  }
  t.total = Math.round(t.total * 100) / 100;
  S.tickets.push(t); sync.ticket(t); draft = null; save(); imgFor(t.lines.map(l => l.pid));
  toast(`Ticket guardado: ${t.lines.length} precios de ${store(t.sid).name}`);
  tab = 'tickets'; render(); ticketDetail(t.id);
}
function compareTicket(t) {
  return activeStores().filter(s => s.id !== t.sid).map(s => {
    let cost = 0, paid = 0, n = 0;
    t.lines.forEach(l => { const c = costAt(l.pid, lineQ(l, t.sid).q, s.id); if (c != null) { cost += c; paid += l.total; n++; } });
    return {s, cost, paid, n, diff: paid - cost};
  }).filter(r => r.n).sort((a, b) => b.diff / b.paid - a.diff / a.paid);
}
function ticketDetail(id) {
  const t = S.tickets.find(x => x.id === id); if (!t) return;
  const cmp = compareTicket(t), n = t.lines.length;
  openDlg(`<div class="hd"><h2>${dot(t.sid)} ${esc(store(t.sid).name)} · ${esc(fdate(t.date))}</h2>${X}</div>
    ${ticket('Lo que pagaste', '', t.lines.map(l => [`${l.w ? (l.est ? '≈' : '') + String(l.qty).replace('.', ',') + ' kg' : l.qty + '×'} ${prod(l.pid)?.name || l.raw}`, eur(l.total)]), t.total)}
    <h3>¿Y en otros súper?</h3>
    ${cmp.length ? `<p class="mute">Se comparan solo los productos con precio en cada tienda.</p><div class="card">${cmp.map(r => `<div class="item">${dot(r.s.id)}<div class="grow"><b>${esc(r.s.name)}</b><div class="mute">${r.n} de ${n} productos: ${eur(r.cost)} frente a ${eur(r.paid)}</div></div>
      <span class="tag${r.diff > .005 ? '' : ' warn'}">${r.diff > .005 ? 'Ahorrarías ' + eur(r.diff) : r.diff < -.005 ? eur(-r.diff) + ' más caro' : 'Igual'}</span></div>`).join('')}</div>`
    : `<div class="empty">Aún no hay precios de otras tiendas para estos productos.</div>`}
    <div class="row" style="margin-top:12px"><button class="grow" data-act="ticketToList" data-id="${esc(t.id)}">Copiar a mi lista</button><button data-act="delTicket" data-id="${esc(t.id)}">Borrar</button></div>`);
}

/* ---------- Fotos automáticas ----------
   Con cuenta: el servidor pone la foto de la tienda vinculada, la del mismo código de barras o la del producto más
   parecido del catálogo (imagenes.sql). Lo que quede, y sin cuenta: Open Food Facts por código de barras o por nombre. */
let imgRun = false;
async function offImage(p) {
  if (validEan(p.ean)) {
    try { const m = online() && CL.imgsByEan ? await CL.imgsByEan([p.ean]) : {}; if (m[p.ean]) return m[p.ean]; } catch (e) {}
    const d = await offLookup(p.ean); if (d?.img) return d.img;
  }
  const q = p.name.replace(/\s·\s.*$/, '').trim();
  if (q.length < 3 || p.cat === 'Frutas y verduras' || p.cat === 'Carne y pescado') return '';   // frescos: OFF trae envasados, no sirve
  try {
    const r = await fetch(`https://es.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=3&fields=product_name,image_front_small_url`);
    const j = await r.json(), w = norm(q).split(' ')[0];
    return (j.products || []).find(x => x.image_front_small_url && norm(x.product_name || '').includes(w))?.image_front_small_url || '';
  } catch (e) { return ''; }
}
const canEdit = p => !online() || !p.created_by || p.created_by === CL.user.id;
async function refreshImgs(ids) {
  if (!ids.length) return 0;
  const rows = await CL.productImgs(ids); let n = 0;
  rows.forEach(r => { const p = prod(r.id); if (p && !p.img && r.img) { p.img = r.img; n++; } });
  if (n) { save(); if (!$('#dlg').open) render(); }
  return n;
}
// Pone la foto: si el producto es tuyo, directamente; si es de otra persona, con la función del servidor (solo si está vacía).
async function applyImg(p, url) {
  if (!url || p.img) return false;
  if (canEdit(p)) { p.img = url; sync.prod(p); return true; }
  if (!online() || !CL.setImage) return false;
  try { if (await CL.setImage(p.id, url)) { p.img = url; return true; } } catch (e) {}
  return false;
}
// Busca en Open Food Facts las fotos que faltan (primero los productos con código de barras). Lo que no encuentra
// no se vuelve a buscar hasta pasada una semana.
async function offFill(list, max) {
  const tried = (S.imgTried ||= {}), week = Date.now() - 7 * 864e5;
  const todo = list.filter(p => !p.img && !(tried[p.id] > week)).sort((a, b) => validEan(b.ean) - validEan(a.ean)).slice(0, max);
  let n = 0;
  for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map(async p => {
    const url = await offImage(p);
    if (await applyImg(p, url)) n++; else tried[p.id] = Date.now();
  }));
  save();
  if (n && !$('#dlg').open) render();
  return n;
}
// Una vez por sesión: rellena las fotos que faltan.
async function autoImages() {
  if (imgRun) return; imgRun = true;
  const missing = () => S.products.filter(p => !p.img);
  if (!missing().length) return;
  if (online() && CL.fillImages) { try { if (await CL.fillImages()) await refreshImgs(missing().map(p => p.id)); } catch (e) {} }
  await offFill(missing(), 60);
}
// Al crear un producto sin foto.
async function imgFor(pids) {
  pids = pids.filter(id => prod(id) && !prod(id).img);
  if (!pids.length) return;
  if (online() && CL.fillImages) {
    try { await CL.fillImages(pids.length === 1 ? pids[0] : null); await refreshImgs(pids); } catch (e) {}
  }
  await offFill(pids.map(prod).filter(Boolean), 30);
}

/* ---------- Vista: Inicio (panel de gasto del usuario) ---------- */
let dashRange = '3m';
const DASH_RANGES = {mes: 'Este mes', '3m': '3 meses', '6m': '6 meses', '12m': '12 meses'};
const addMonths = (d, n) => { const x = new Date(d); const day = x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + n); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
const pct = (a, b) => b > 0 ? (a - b) / b * 100 : null;
const pctTxt = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('es-ES', {maximumFractionDigits: 0})} %`;
const mLabel = (m, long) => new Date(m + '-15').toLocaleDateString('es-ES', long ? {month: 'long', year: 'numeric'} : {month: 'short'}).replace('.', '');
// Periodo elegido y el anterior de la misma duración: [desde, hasta] en 'aaaa-mm-dd'.
function dashPeriod() {
  const now = new Date(), to = ymd(now);
  if (dashRange === 'mes') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1), pf = addMonths(from, -1), pt = addMonths(now, -1);
    return {from: ymd(from), to, pFrom: ymd(pf), pTo: ymd(pt), prevTxt: 'mismos días del mes pasado'};
  }
  const n = parseInt(dashRange), from = addMonths(now, -n);
  return {from: ymd(new Date(+from + 864e5)), to, pFrom: ymd(new Date(+addMonths(from, -n) + 864e5)), pTo: ymd(from), prevTxt: `los ${n} meses anteriores`};
}
// Totales de un conjunto de tickets: por tienda, por categoría y por producto.
function dashStats(ts) {
  const st = {total: 0, n: ts.length, byStore: {}, byCat: {}, byProd: {}, lines: 0};
  for (const t of ts) {
    st.total += t.total; st.byStore[t.sid] = (st.byStore[t.sid] || 0) + t.total;
    for (const l of t.lines) {
      const p = prod(l.pid), cat = p?.cat || 'Otros', v = +l.total || 0;
      st.byCat[cat] = (st.byCat[cat] || 0) + v; st.lines++;
      if (!p) continue;
      const r = st.byProd[p.id] ||= {pid: p.id, spent: 0, times: 0, q: 0, sids: {}};
      r.spent += v; r.times++; r.q += +(l.q ?? l.qty) || 0; r.sids[t.sid] = (r.sids[t.sid] || 0) + 1;
    }
  }
  return st;
}
// Lo que habría costado lo mismo en cada tienda (solo productos con precio en las dos).
function dashAlt(ts) {
  return activeStores().map(s => {
    let paid = 0, cost = 0, n = 0;
    for (const t of ts) if (t.sid !== s.id) for (const l of t.lines) {
      const c = costAt(l.pid, lineQ(l, t.sid).q, s.id);
      if (c != null && l.total > 0) { cost += c; paid += l.total; n++; }
    }
    return {s, paid, cost, n, diff: paid - cost};
  }).filter(r => r.n >= 3).sort((a, b) => b.diff - a.diff);
}
/* Comparación de la compra: lo que pagaste por cada producto frente a lo que costaría hoy en otra tienda.
   Solo cuentan los productos con precio en las dos (igual que «Podrías ahorrar»). */
let cmpSid = '';
function cmpRows(ts, sid) {
  const by = new Map(), miss = new Set();
  for (const t of ts) if (t.sid !== sid) for (const l of t.lines) {
    if (!prod(l.pid) || !(l.total > 0)) continue;
    const lq = lineQ(l, t.sid), q = lq.q, c = costAt(l.pid, q, sid);
    if (c == null) { miss.add(l.pid); continue; }
    const r = by.get(l.pid + '|' + t.sid) || by.set(l.pid + '|' + t.sid, {pid: l.pid, from: t.sid, q: 0, was: 0, paid: 0, cost: 0, n: 0, adj: false}).get(l.pid + '|' + t.sid);
    r.q += q; r.was += lq.adj ? lq.was : q; r.paid += +l.total; r.cost += c; r.n++; r.adj ||= lq.adj;
  }
  const rows = [...by.values()].map(r => ({...r, diff: r.paid - r.cost})).sort((a, b) => b.diff - a.diff);
  return {rows, miss: [...miss].filter(pid => !rows.some(r => r.pid === pid))};
}
function compareDlg(sid) {
  const P = dashPeriod(), cur = S.tickets.filter(t => t.uid === S.cur && t.date >= P.from && t.date <= P.to);
  const alt = dashAlt(cur);
  if (!alt.length) return toast('Aún no hay precios suficientes para comparar');
  cmpSid = sid && alt.some(a => a.s.id === sid) ? sid : alt[0].s.id;
  const A = alt.find(a => a.s.id === cmpSid), {rows, miss} = cmpRows(cur, cmpSid), S2 = store(cmpSid).name;
  const paid = rows.reduce((a, r) => a + r.paid, 0), cost = rows.reduce((a, r) => a + r.cost, 0), diff = paid - cost;
  const cheaper = rows.filter(r => r.diff > 0.005).length, dearer = rows.filter(r => r.diff < -0.005).length;
  const qty = (r, q = r.q) => { const p = prod(r.pid), [pq, pu] = base(p.amount, p.unit); return pu === 'kg' || pu === 'l' ? fmtSize(q * pq, pu) : `${String(Math.round(q * 100) / 100).replace('.', ',')} ud`; };
  const nAdj = rows.filter(r => r.adj).length;
  openDlg(`<div class="hd"><h2>Tu compra en otra tienda</h2>${X}</div>
    <p class="mute" style="margin-top:0">Lo que compraste ${dashRange === 'mes' ? 'este mes' : 'en los últimos ' + esc(DASH_RANGES[dashRange])} y lo que pagaste, frente a lo que te costaría hoy en la tienda que elijas.</p>
    <div class="chips" role="group" aria-label="Comparar con">${alt.map(a => `<button class="chip${a.s.id === cmpSid ? ' on' : ''}" data-act="cmpSid" data-sid="${esc(a.s.id)}" aria-pressed="${a.s.id === cmpSid}">${dot(a.s.id)} ${esc(a.s.name)} <b class="${a.diff > 0 ? 'down' : 'up'}">${a.diff > 0 ? '−' : '+'}${eur(Math.abs(a.diff))}</b></button>`).join('')}</div>
    <div class="kpis">
      ${tile('Pagaste', eur(paid), `<span class="mute">${rows.length} producto${rows.length === 1 ? '' : 's'}</span>`)}
      ${tile(`En ${esc(S2)}`, eur(cost), `<span class="${diff > 0 ? 'down' : 'up'}">${diff >= 0 ? 'Ahorrarías' : 'Pagarías'} ${eur(Math.abs(diff))}</span>`)}
    </div>
    <p class="mute">${cheaper} más barato${cheaper === 1 ? '' : 's'} en ${esc(S2)}, ${dearer} más caro${dearer === 1 ? '' : 's'}${rows.length - cheaper - dearer ? `, ${rows.length - cheaper - dearer} igual` : ''}.</p>
    <div class="card" style="padding:0;overflow-x:auto"><table class="cmpt"><thead><tr><th>Producto</th><th class="num">Pagaste</th><th class="num">En ${esc(S2)}</th><th class="num">Diferencia</th></tr></thead><tbody>
    ${rows.map(r => { const p = prod(r.pid); return `<tr data-act="openProd" data-pid="${esc(r.pid)}" class="clk"><td><span class="name">${esc(p.name)}</span><br><span class="mute">${dot(r.from)} ${esc(store(r.from).name)} · ${r.adj ? '≈' : ''}${qty(r)}</span>${r.adj ? `<br><span class="mute" style="font-size:12px">el ticket decía ${qty(r, r.was)}</span>` : ''}</td>
      <td class="num">${eur(r.paid)}</td><td class="num">${eur(r.cost)}</td>
      <td class="num"><b class="${r.diff > 0.005 ? 'down' : r.diff < -0.005 ? 'up' : 'mute'}">${Math.abs(r.diff) < 0.005 ? '=' : (r.diff > 0 ? '−' : '+') + eur(Math.abs(r.diff))}</b></td></tr>`; }).join('')}
    </tbody><tfoot><tr><th>Total</th><th class="num">${eur(paid)}</th><th class="num">${eur(cost)}</th><th class="num"><b class="${diff > 0 ? 'down' : 'up'}">${diff > 0 ? '−' : '+'}${eur(Math.abs(diff))}</b></th></tr></tfoot></table></div>
    <p class="mute" style="font-size:13px">«−» es lo que ahorrarías en ${esc(S2)}; «+», lo que te costaría de más. Se usa el último precio conocido de ${esc(S2)} para la misma cantidad.${nAdj ? ` En ${nAdj} producto${nAdj === 1 ? '' : 's'} (≈) la cantidad leída del ticket no cuadraba con lo pagado y se ha calculado con el precio de la tienda donde compraste.` : ''}${miss.length ? ` No cuentan ${miss.length} producto${miss.length === 1 ? '' : 's'} sin precio en ${esc(S2)}: ${miss.slice(0, 6).map(pid => esc(prod(pid).name)).join(', ')}${miss.length > 6 ? '…' : ''}.` : ''}</p>`);
}
// Cambios de precio en tus tiendas: primer precio del periodo frente al último.
function dashPriceMoves(st, from) {
  const out = [];
  for (const r of Object.values(st.byProd)) {
    const p = prod(r.pid);
    const sid = Object.entries(r.sids).sort((a, b) => b[1] - a[1])[0][0];
    const hist = S.prices.filter(e => e.pid === r.pid && e.sid === sid).sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    if (hist.length < 2) continue;
    const old = [...hist].reverse().find(e => e.date <= from) || hist[0], now = hist[hist.length - 1];
    if (old === now) continue;
    const a = cmpPrice(p, old).v, b = cmpPrice(p, now).v, ch = pct(b, a);
    if (ch != null && Math.abs(ch) >= 1 && cmpPrice(p, old).lab === cmpPrice(p, now).lab) out.push({p, sid, a, b, ch, lab: cmpPrice(p, now).lab});
  }
  return out.sort((x, y) => Math.abs(y.ch) - Math.abs(x.ch));
}
const tile = (lab, val, sub, cls = '') => `<div class="kpi ${cls}"><div class="mute">${lab}</div><div class="kv num">${val}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</div>`;
const hbar = (label, v, max, color, right, tip) => `<div class="hb" data-tip="${esc(tip || '')}"><div class="hl">${label}</div><div class="ht"><i style="width:${Math.max(1.5, v / max * 100).toFixed(1)}%;background:${color}"></i></div><b class="num">${right}</b></div>`;
function monthChart(mine) {
  const now = new Date(), months = [];
  for (let i = 11; i >= 0; i--) months.push(ymd(addMonths(new Date(now.getFullYear(), now.getMonth(), 1), -i)).slice(0, 7));
  const tot = Object.fromEntries(months.map(m => [m, {v: 0, by: {}, n: 0}]));
  for (const t of mine) { const r = tot[t.date.slice(0, 7)]; if (r) { r.v += t.total; r.n++; r.by[t.sid] = (r.by[t.sid] || 0) + t.total; } }
  const first = months.findIndex(m => tot[m].n), shown = months.slice(Math.min(Math.max(0, first), 6));
  const vals = shown.map(m => tot[m].v), max = Math.max(...vals);
  if (!(max > 0)) return '';
  const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find(s => max / s <= 4) || 1000, top = Math.ceil(max / step) * step;
  const W = 320, H = 150, L = 34, B = 20, T = 8, bw = (W - L) / shown.length, avg = vals.reduce((a, b) => a + b, 0) / vals.filter(v => v > 0).length;
  const y = v => T + (H - T - B) * (1 - v / top);
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 4}" y="${y(v) + 3}" class="ax" text-anchor="end">${v}</text>`;
  const cur = ymd(now).slice(0, 7);
  const bars = shown.map((m, i) => {
    const r = tot[m], x = L + i * bw, w = Math.min(26, bw - 6), cx = x + bw / 2, h = H - B - y(r.v);
    const tip = `${mLabel(m, true)}: ${eur(r.v)} · ${r.n} ticket${r.n === 1 ? '' : 's'}` + Object.entries(r.by).sort((a, b) => b[1] - a[1]).map(([s, v]) => `\n${store(s).name}: ${eur(v)}`).join('');
    return `<g data-tip="${esc(tip)}"><rect x="${x}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"/>
      ${r.v > 0 ? `<path d="M${cx - w / 2},${H - B}v${-(h - 4)}q0,-4 4,-4h${w - 8}q4,0 4,4v${h - 4}z" class="${m === cur ? 'bc' : 'bm'}"/>` : ''}
      <text x="${cx}" y="${H - 6}" class="ax" text-anchor="middle">${esc(mLabel(m))}</text></g>`;
  }).join('');
  const avgLine = vals.filter(v => v > 0).length > 1 ? `<line x1="${L}" x2="${W}" y1="${y(avg)}" y2="${y(avg)}" class="avg"/>` : '';
  return `<h3>Gasto por mes</h3><div class="card"><svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Gasto por mes de los últimos ${shown.length} meses">${g}${avgLine}${bars}</svg>
    <p class="mute legend"><span class="sw bm"></span>Meses anteriores <span class="sw bc"></span>Mes en curso${avgLine ? ` <span class="sw avgk"></span>Media ${eur(avg)}` : ''}</p>
    <details><summary class="mute">Ver los datos</summary><table><thead><tr><th>Mes</th><th class="num">Tickets</th><th class="num">Gasto</th></tr></thead><tbody>${shown.map(m => `<tr><td>${esc(mLabel(m, true))}</td><td class="num">${tot[m].n}</td><td class="num">${eur(tot[m].v)}</td></tr>`).join('')}</tbody></table></details></div>`;
}
/* ---------- Ofertas de las tiendas online ----------
   Las ofertas vigentes de Mercadona, Consum, Dia, Lidl y Aldi (las que trae la sincronización nocturna), con el descuento
   calculado y primero lo que tú compras. */
let offTimer = null, offCache = null, offLoading = null, offErr = '';
const OFF = {sid: '', cat: '', mine: false, q: '', sort: 'mine', limit: 48};
function loadOffers(force) {
  if (!online() || !CL.storeOffers) return Promise.resolve(null);
  if (!force && offCache && Date.now() - offCache.at < 3600e3) return Promise.resolve(offCache.rows);
  return offLoading ||= CL.storeOffers().then(rows => { offErr = ''; offCache = {at: Date.now(), rows: rows.map(r => ({...r, ...offerInfo(r)}))}; return offCache.rows; })
    .catch(e => { offErr = e.message || String(e); return null; }).finally(() => { offLoading = null; });
}
// Pide las ofertas una vez y, al llegar, repinta la pantalla en la que estés (Inicio u Ofertas): antes, si se pedían desde
// Inicio y te ibas a Ofertas mientras cargaban, Ofertas se quedaba en "Cargando ofertas…".
function needOffers() {
  if (offCache || offLoading || offErr || !online() || !CL.storeOffers) return;
  loadOffers().then(() => { if ((offCache || offErr) && (tab === 'ofertas' || tab === 'inicio') && !$('#dlg').open) render(); });
}
// Descuento de una oferta: "Antes 2,85 €" → precio anterior; "3x2", "2ª unidad al 50 %", "-20 %" → descuento medio comprando la oferta.
function offerInfo(r) {
  const o = norm(r.offer || ''), m = (r.offer || '').match(/Antes (\d+[.,]\d{2})/);
  if (m) { const old = num(m[1]); if (old > r.price) return {old, pct: (old - r.price) / old * 100}; }
  let x = o.match(/\b(\d)\s*x\s*(\d)\b/);
  if (x && +x[1] > +x[2]) return {old: null, pct: (1 - x[2] / x[1]) * 100};
  x = o.match(/(\d{1,2})\s*%/);
  if (x) { const v = +x[1]; return {old: null, pct: /(2|segunda)\s*(a|ª)?\s*(ud|unidad)/.test(o) ? v / 2 : /(3|tercera)\s*(a|ª)?\s*(ud|unidad)/.test(o) ? v / 3 : v}; }
  return {old: null, pct: null};
}
// ¿Te interesa? 3: es un producto tuyo vinculado · 2: se parece a algo que compras · 1: de una categoría en la que gastas.
function offerScore(r, ctx) {
  const pid = ctx.ext.get(r.sid + '|' + r.ext_id);
  if (pid && ctx.fol.has(pid)) return 3;
  const w = CL.searchWords(r.name);
  if (w[0] && ctx.words.has(w[0] + ' ' + (w[1] || '')) ) return 2.5;
  if (w[0] && ctx.first.has(w[0])) return 2;
  return ctx.cats.has(r.cat) ? 1 : 0;
}
function offerCtx() {
  const fol = followed(), ext = new Map((S.links || []).map(l => [l.sid + '|' + l.ext_id, l.pid])), first = new Set(), words = new Set(), cats = new Set();
  for (const pid of fol.keys()) { const p = prod(pid); if (!p) continue; const w = CL.searchWords(p.name); if (w[0]) { first.add(w[0]); words.add(w[0] + ' ' + (w[1] || '')); } cats.add(p.cat); }
  return {fol, ext, first, words, cats};
}
function offerCard(r, i) {
  const pid = (S.links || []).find(l => l.sid === r.sid && l.ext_id === r.ext_id)?.pid, p = pid && prod(pid), inList = p && L().some(x => x.pid === pid);
  return `<div class="pcard offc">${r.pct >= 1 ? `<span class="offpct">−${Math.round(r.pct)} %</span>` : ''}
    <button class="ghost pbody" data-act="${p ? 'openProd' : 'offDet'}" data-pid="${esc(pid || '')}" data-i="${i}">
      ${pimg({img: r.img || (validEan(r.ean) ? 'data:,' : ''), cat: r.cat, ean: r.ean}, 'pic')}
      <span class="name">${esc(r.name)}</span><span class="mute">${dot(r.sid)} ${esc(store(r.sid).name)}${r.brand ? ' · ' + esc(r.brand) : ''} · ${esc(sizeOf(r))}</span>
      <span class="tag warn" style="align-self:flex-start;white-space:normal">${esc(r.offer)}</span>
      <span class="price">${rowPrice(r)}</span>
      ${r.also?.length ? `<span class="mute also">También en ${r.also.map(x => `${dot(x.sid)} ${esc(store(x.sid).name)} <b>${eur(x.price)}</b>`).join(', ')}</span>` : ''}</button>
    ${p ? `<button class="sm addl${inList ? ' in' : ''}" data-act="addList" data-pid="${esc(pid)}">${inList ? 'En lista ✓' : '+ Lista'}</button>`
      : `<button class="sm addl" data-act="offPick" data-i="${i}">+ Añadir a mis productos</button>`}</div>`;
}
let offShown = [];
/* Ficha de un producto de tienda que aún no es tuyo (una oferta, o un resultado de «En las tiendas»): sus datos y lo que
   cuesta en las otras tiendas (el mismo por código de barras o, si no, el más parecido). «Editar» lo guarda en tus productos. */
let offDet = {r: null, rows: [], seq: 0};
function offerDetail(r) {
  const seq = ++offDet.seq;
  offDet = {r, rows: [r, ...(r.also || []).map(x => ({...x, how: 'ean'}))], seq, busy: online() && !!CL.storeMatches};
  drawOfferDetail();
  if (!offDet.busy) return;
  CL.storeMatches(r).then(m => { if (offDet.seq !== seq) return; offDet.rows = offDet.rows.concat(m); offDet.busy = false; drawOfferDetail(); })
    .catch(e => { if (offDet.seq !== seq) return; offDet.busy = false; offDet.err = e.message || String(e); drawOfferDetail(); });
}
// La mejor fila de cada tienda: el mismo código de barras; si no, misma marca y tamaño parecido; si no, la más barata parecida.
function offPerStore(r, rows) {
  const nb = x => mWords(norm(x.brand || '')).join(' '), [rq, ru] = base(r.amount, r.unit);
  const near = x => { const [q, u] = base(x.amount, x.unit); return u === ru && q / rq > 0.7 && q / rq < 1.45; };
  const score = x => x.how === 'ean' || x === r ? 9 : (nb(x) && nb(x) === nb(r) ? 4 : 0) + (near(x) ? 2 : 0) + (x.ref_unit === r.ref_unit ? 1 : 0);
  const by = new Map();
  for (const x of rows) {
    if (x !== r && x.sid === r.sid && x.ext_id === r.ext_id) continue;
    if (x.how === 'like' && r.ref_unit && x.ref_unit && x.ref_unit !== r.ref_unit) continue;
    const cur = by.get(x.sid), sc = score(x);
    if (!cur || sc > cur.sc || (sc === cur.sc && (x.ref_price ?? x.price) < (cur.x.ref_price ?? cur.x.price))) by.set(x.sid, {x, sc});
  }
  return by;
}
function drawOfferDetail() {
  const r = offDet.r; if (!r) return;
  const by = offPerStore(r, offDet.rows), ru = r.ref_unit || 'ud';
  const rv = x => x.ref_unit === ru && x.ref_price ? x.ref_price : x.price;
  const list = S.stores.filter(s => by.has(s.id) || s.on).map(s => ({s, m: by.get(s.id)}))
    .sort((a, b) => (a.m ? rv(a.m.x) : 1e9) - (b.m ? rv(b.m.x) : 1e9));
  offDet.list = list.map(l => l.m?.x || null);
  const bestI = list.findIndex(l => l.m && l.m.sc >= 9);   // la más barata del mismo producto (no de uno parecido)
  const kind = m => m.x === r ? '<span class="tag">Esta</span>' : m.sc >= 9 ? '' : m.sc >= 4 ? '<span class="tag">≈ Misma marca</span>' : '<span class="tag">≈ Parecido</span>';
  const col = ru === 'kg' ? 'Por kg' : ru === 'l' ? 'Por litro' : 'Por unidad';
  const anyLike = list.some(l => l.m && l.m.sc < 9);
  openDlg(`<div class="hd"><h2>${esc(r.name)}</h2><button class="sm" data-act="offEdit">Editar</button>${X}</div>
    <div class="row" style="margin-bottom:8px">${pimg({img: r.img, cat: r.cat, ean: r.ean}, 'pic big')}<p class="mute grow" style="margin:0">${esc([r.brand, sizeOf(r), r.cat, validEan(r.ean) ? r.ean : ''].filter(Boolean).join(' · '))}</p></div>
    ${r.offer ? `<p style="margin:0 0 8px">${dot(r.sid)} <b>${esc(store(r.sid).name)}</b> <span class="tag warn" style="white-space:normal">${esc(r.offer)}</span></p>` : ''}
    <table><thead><tr><th>Tienda</th><th class="num">Precio</th><th class="num">${col}</th></tr></thead><tbody>
    ${list.map((l, i) => { const x = l.m?.x;
      if (!x) return `<tr><td>${dot(l.s.id)} ${esc(l.s.name)}</td><td class="num">${offDet.busy && ONLINE_STORES.includes(l.s.id) ? '<span class="mute">…</span>' : '—'}</td><td></td></tr>`;
      return `<tr class="${i === bestI ? 'best ' : ''}${x === r ? '' : 'clk'}"${x === r ? '' : ` data-act="offDetRow" data-i="${i}"`}><td>${dot(l.s.id)} ${esc(l.s.name)} ${kind(l.m)}
        ${x === r ? '' : `<div class="mute">${esc(x.name)}${x.brand ? ' · ' + esc(x.brand) : ''} · ${esc(sizeOf(x))}</div>`}${x.offer && x !== r ? `<div><span class="tag warn" style="white-space:normal">${esc(x.offer)}</span></div>` : ''}</td>
        <td class="num">${eur(x.price)}</td><td class="num">${x.ref_unit === ru && x.ref_price ? eurU(x.ref_price, unitLabel(ru)) : ''}</td></tr>`; }).join('')}
    </tbody></table>
    <p class="mute" style="margin:6px 0 0">${offDet.busy ? 'Buscando en las otras tiendas…' : offDet.err ? 'No se pudo buscar en las otras tiendas: ' + esc(offDet.err) : `Precios de las webs de las tiendas de esta semana.${anyLike ? ' «≈» es el más parecido que hay en esa tienda (otra marca o tamaño): pulsa para verlo.' : ''}`}</p>
    <button class="pri" data-act="offEdit" style="width:100%;margin-top:12px">+ Añadir a mis productos</button>
    ${r.url ? `<p style="margin:10px 0 0;text-align:center"><a href="${esc(r.url)}" target="_blank" rel="noopener">Ver en la web de ${esc(store(r.sid).name)}</a></p>` : ''}`);
}
// La misma oferta en varias tiendas (mismo código de barras, o misma marca, nombre y tamaño) va en una sola tarjeta:
// la más barata, y debajo «También en Consum 3,99 €».
function offKey(r) {
  if (validEan(r.ean)) return 'e' + String(r.ean).replace(/^0+/, '');
  const brand = norm(r.brand || ''); if (!brand) return 'x' + r.sid + r.ext_id;
  const bw = new Set(mWords(brand)), [q, u] = base(r.amount, r.unit);
  return 'n' + mWords(brand).join(' ') + '|' + mWords(r.name).filter(w => !bw.has(w)).sort().join(' ') + '|' + Math.round(q * 1000) + u;
}
function groupOffers(rows) {
  const by = new Map(), out = [], ref = r => r.ref_price ?? r.price;
  // Primero el código de barras: dos con el mismo código y distinto nombre se unen aunque el nombre no coincida.
  const keyOf = new Map(rows.map(r => [r, offKey(r)]));
  const nameKey = new Map();
  rows.forEach(r => { const k = keyOf.get(r); if (k[0] === 'e' && norm(r.brand || '')) { const nk = offKey({...r, ean: ''}); if (!nameKey.has(nk)) nameKey.set(nk, k); } });
  rows.forEach(r => { let k = keyOf.get(r); if (k[0] === 'n' && nameKey.has(k)) k = nameKey.get(k); (by.get(k) || by.set(k, []).get(k)).push(r); });
  for (const g of by.values()) {
    const sorted = g.slice().sort((a, b) => ref(a) - ref(b) || a.price - b.price);
    const seen = new Set(), uniq = sorted.filter(r => !seen.has(r.sid) && seen.add(r.sid));   // una por tienda
    out.push({...uniq[0], also: uniq.slice(1)});
  }
  return out;
}
function offList() {
  if (!offCache) return offErr ? `<div class="empty"><p>No se pudieron cargar las ofertas: ${esc(offErr)}</p><button data-act="offRetry">Reintentar</button></div>` : `<p class="empty">Cargando ofertas…</p>`;
  const ctx = offerCtx(), words = CL.searchWords(OFF.q);
  let rows = offCache.rows.filter(r => activeStores().some(s => s.id === r.sid) && (!OFF.sid || r.sid === OFF.sid) && (!OFF.cat || r.cat === OFF.cat)
    && words.every(w => r.search.includes(w)));
  rows.forEach(r => r.score = offerScore(r, ctx));
  rows = groupOffers(rows).map(r => Object.assign(r, {score: Math.max(r.score, ...r.also.map(x => x.score))}));
  if (OFF.mine) rows = rows.filter(r => r.score >= 2);
  const pct = r => r.pct ?? -1;
  rows.sort(OFF.sort === 'pct' ? (a, b) => pct(b) - pct(a) : OFF.sort === 'price' ? (a, b) => a.price - b.price : (a, b) => b.score - a.score || pct(b) - pct(a));
  offShown = rows;
  if (!rows.length) return `<p class="empty">No hay ofertas con ese filtro.</p>`;
  const multi = rows.filter(r => r.also.length).length;
  return `<p class="mute">${rows.length} ofertas${multi ? ` (${multi} en varias tiendas: sale la más barata)` : ''}</p><div class="pgrid">${rows.slice(0, OFF.limit).map(offerCard).join('')}</div>
    ${rows.length > OFF.limit ? `<button data-act="offMore" style="width:100%;margin-top:12px">Ver más (${rows.length - OFF.limit})</button>` : ''}`;
}
function viewOfertas() {
  let h = `<h2>Ofertas</h2>`;
  if (!online()) return h + `<div class="empty">Las ofertas vienen de los precios automáticos de Mercadona, Consum, Dia, Lidl y Aldi: ${CL.enabled ? 'entra con tu cuenta para verlas.' : 'necesitan la app conectada a Supabase.'}</div>`;
  needOffers();
  const sids = offCache ? [...new Set(offCache.rows.map(r => r.sid))].filter(s => store(s).on !== false) : [];
  const cats = offCache ? CAT_NAMES.filter(c => offCache.rows.some(r => r.cat === c)) : [];
  h += `<p class="mute" style="margin-top:-6px">Las ofertas de hoy en las webs de las tiendas, con lo que te interesa primero. Se actualizan cada noche.</p>
    <div class="row" style="margin-bottom:10px"><input id="offQ" type="search" placeholder="Buscar en las ofertas" value="${esc(OFF.q)}" class="grow" style="width:auto">
    <select id="offSort" style="width:auto" aria-label="Ordenar">${[['mine', 'Para ti'], ['pct', 'Más descuento'], ['price', 'Más baratas']].map(([k, v]) => `<option value="${k}"${OFF.sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="chips"><button class="chip btn${OFF.mine ? ' on' : ''}" data-act="offMine" aria-pressed="${OFF.mine}">⭐ Lo que compro</button>
      <button class="chip btn${!OFF.sid ? ' on' : ''}" data-act="offSid" data-v="">Todas las tiendas</button>${sids.map(s => `<button class="chip btn${OFF.sid === s ? ' on' : ''}" data-act="offSid" data-v="${esc(s)}">${dot(s)} ${esc(store(s).name)}</button>`).join('')}</div>
    <div class="chips"><button class="chip btn${!OFF.cat ? ' on' : ''}" data-act="offCat" data-v="">Todo</button>${cats.map(c => `<button class="chip btn${OFF.cat === c ? ' on' : ''}" data-act="offCat" data-v="${esc(c)}">${catArt(c, 20)} ${esc(c)}</button>`).join('')}</div>
    <div id="offList">${offList()}</div>`;
  return h;
}
// Bloque del panel de inicio: las 4 ofertas que más te interesan.
function offersBlock() {
  if (!online()) return '';
  if (!offCache) { needOffers(); return ''; }
  const ctx = offerCtx(), rows = groupOffers(offCache.rows.filter(r => activeStores().some(s => s.id === r.sid))).map(r => ({r, s: Math.max(offerScore(r, ctx), ...r.also.map(x => offerScore(x, ctx)))})).filter(x => x.s >= 2)
    .sort((a, b) => b.s - a.s || (b.r.pct ?? -1) - (a.r.pct ?? -1)).map(x => x.r);
  const nAll = offCache.rows.length;
  if (!nAll) return '';
  offShown = rows;
  return `<section class="dsec full" style="order:0"><h3>🏷️ Ofertas para ti</h3><div class="card">${rows.length
      ? `<p class="mute" style="margin-top:0">${rows.length} ofertas de cosas que compras o se parecen.</p><div class="pgrid mini">${rows.slice(0, 4).map(offerCard).join('')}</div>`
      : `<p class="mute" style="margin-top:0">Hoy no hay ofertas de lo que sueles comprar.</p>`}
    <button data-act="goTab" data-tab="ofertas" style="width:100%;margin-top:10px">Ver las ${nAll} ofertas</button></div></section>`;
}

/* ---------- Reduflación: menos cantidad por el mismo precio (o casi) ----------
   Dos fuentes: el historial de precios de tus productos (mismo súper, envase más pequeño y el precio no baja en
   proporción) y los cambios de tamaño que apunta el servidor en el catálogo de las tiendas online (reduflacion.sql). */
const SHRINK_DAYS = 60;
function fmtSize(a, u) {
  a = +a;
  if (u === 'kg' && a < 1) return `${Math.round(a * 1000)}\u00a0g`;
  if (u === 'l' && a < 1) return `${Math.round(a * 1000)}\u00a0ml`;
  return `${String(Math.round(a * 1000) / 1000).replace('.', ',')}\u00a0${u === 'l' ? 'L' : u}`;
}
// ¿Es reduflación pasar de (qa, pa) a (qb, pb)? Entre un 1 % y un 40 % menos de cantidad y sube el precio por kg/L/ud.
const isShrink = (qa, pa, qb, pb) => qa > 0 && qb > 0 && pa > 0 && pb > 0 && qb < qa * .99 && qb >= qa * .6 && pb / qb > pa / qa * 1.01;
let shrinkMemo = null;
function allShrinks() {
  const sig = [S.prices.length, (S.shrinks || []).length, (S.links || []).length].join('|');
  if (shrinkMemo && shrinkMemo.sig === sig) return shrinkMemo.list;
  const out = [], hist = {};
  for (const e of S.prices) (hist[e.pid + '|' + e.sid] ||= []).push(e);
  for (const h of Object.values(hist)) {
    if (h.length < 2) continue;
    h.sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    for (let i = 1; i < h.length; i++) {
      const a = h[i - 1], b = h[i], [qa, ua] = base(a.amount, a.unit), [qb, ub] = base(b.amount, b.unit);
      if (ua !== ub || !isShrink(qa, a.price, qb, b.price)) continue;
      out.push({key: 'r' + b.id, pid: b.pid, name: prod(b.pid)?.name || '', sid: b.sid, date: b.date, oldA: qa, newA: qb, unit: ua, oldP: a.price, newP: b.price});
    }
  }
  for (const c of S.shrinks || []) {
    const pid = (S.links || []).find(l => l.sid === c.sid && l.ext_id === c.ext_id)?.pid || null, date = String(c.changed_at).slice(0, 10);
    const [qa, ua] = base(+c.old_amount, c.unit), [qb] = base(+c.new_amount, c.unit);
    if (pid && out.some(o => o.pid === pid && o.sid === c.sid && Math.abs(new Date(o.date) - new Date(date)) <= 4 * 864e5)) continue;
    out.push({key: 'c' + c.id, pid, name: pid ? prod(pid)?.name || c.name : c.name, brand: c.brand, sid: c.sid, date, oldA: qa, newA: qb, unit: ua, oldP: +c.old_price, newP: +c.new_price});
  }
  out.forEach(o => { o.hidden = ((o.newP / o.newA) / (o.oldP / o.oldA) - 1) * 100; o.less = (1 - o.newA / o.oldA) * 100; });
  out.sort((a, b) => b.date.localeCompare(a.date) || b.hidden - a.hidden);
  shrinkMemo = {sig, list: out};
  return out;
}
const shrinkOf = pid => allShrinks().filter(s => s.pid === pid);
const shrinkTxt = s => `${fmtSize(s.oldA, s.unit)}\u00a0→ ${fmtSize(s.newA, s.unit)} · ${eur(s.oldP)}\u00a0→ ${eur(s.newP)}`;
function shrinkRow(s) {
  const p = s.pid && prod(s.pid), inner = `${p ? pimg(p) : ''}<span class="grow"><span class="name">${esc(s.name)}</span>${s.brand ? ` <span class="mute">${esc(s.brand)}</span>` : ''}<br>
    <span class="mute">${dot(s.sid)} ${esc(store(s.sid).name)} · ${shrinkTxt(s)} · ${esc(fdate(s.date).slice(0, 5))}</span></span>
    <span class="num"><b class="up">+${Math.round(s.hidden)} %</b><br><span class="mute">${Math.round(s.less)} % menos</span></span>`;
  return p ? `<button class="ghost item tleft" style="width:100%" data-act="openProd" data-pid="${esc(p.id)}">${inner}</button>` : `<div class="item">${inner}</div>`;
}
// Tarjeta del panel de inicio: lo detectado en los últimos 90 días (primero lo que tú compras).
function shrinkBlock() {
  const cut = ymd(new Date(Date.now() - 90 * 864e5)), fol = followed();
  const list = allShrinks().filter(s => s.date >= cut).sort((a, b) => (fol.has(b.pid) - fol.has(a.pid)) || b.date.localeCompare(a.date));
  if (!list.length) return '';
  const mine = list.filter(s => fol.has(s.pid)).length;
  return `<section class="dsec" style="order:7"><h3>Reduflación en los súper</h3><div class="card"><p class="mute" style="margin-top:0">Productos que ahora traen <b>menos cantidad</b> sin bajar el precio en proporción (últimos 90 días)${mine ? `: <b>${mine} de lo que tú compras</b>` : ''}. El porcentaje rojo es la subida escondida por kg, litro o unidad.</p>
    ${list.slice(0, 4).map(shrinkRow).join('')}${list.length > 4 ? `<button class="sm" data-act="allShrinks" style="width:100%;margin-top:6px">Ver los ${list.length}</button>` : ''}</div></section>`;
}
function allShrinksDlg() {
  const cut = ymd(new Date(Date.now() - 365 * 864e5)), list = allShrinks().filter(s => s.date >= cut);
  openDlg(`<div class="hd"><h2>Reduflación</h2>${X}</div><p class="mute" style="margin-top:0">Menos cantidad por el mismo precio (o casi), en el último año. El porcentaje rojo es lo que ha subido de verdad el precio por kg, litro o unidad.</p>
    <div class="card">${list.map(shrinkRow).join('') || '<p class="empty">Nada detectado.</p>'}</div>`);
}

/* ---------- Avisos de bajada de precio ----------
   Se vigilan los productos marcados con la campanita y, si está activado, los de tu lista y los que has comprado
   en los últimos 4 meses. Hay aviso cuando el último precio de una tienda (de los últimos 14 días) es más bajo que
   el anterior de esa misma tienda, cuando sale una oferta nueva o cuando se llega a tu precio objetivo. */
const W = () => ((S.watch ||= {})[S.cur] ||= {});
const ACFG = () => (S.alertCfg ||= {auto: true, min: 3, notify: false});
const ALERT_DAYS = 14;
function followed() {
  const w = W(), out = new Map(Object.keys(w).map(pid => [pid, 'watch']));
  if (ACFG().auto) {
    L().forEach(i => out.has(i.pid) || out.set(i.pid, 'list'));
    const since = ymd(addMonths(new Date(), -4));
    S.tickets.filter(t => t.uid === S.cur && t.date >= since).forEach(t => t.lines.forEach(l => out.has(l.pid) || out.set(l.pid, 'bought')));
  }
  return out;
}
let alertMemo = null;
function priceAlerts() {
  const fol = followed(), w = W(), cfg = ACFG();
  const sig = [S.prices.length, (S.shrinks || []).length, S.tickets.length, L().length, S.cur, JSON.stringify(w), JSON.stringify(cfg), activeStores().map(s => s.id).join()].join('|');
  if (alertMemo && alertMemo.sig === sig && alertMemo.day === today()) return alertMemo.list;
  const on = new Set(activeStores().map(s => s.id)), cut = ymd(new Date(Date.now() - ALERT_DAYS * 864e5)), cut90 = ymd(new Date(Date.now() - 90 * 864e5));
  const by = {};
  for (const e of S.prices) if (fol.has(e.pid) && on.has(e.sid)) (by[e.pid] ||= []).push(e);
  const out = [];
  for (const [pid, why] of fol) {
    const p = prod(pid), es = by[pid]; if (!p || !es) continue;
    es.sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    const per = {}; es.forEach(e => (per[e.sid] ||= []).push(e));
    const last = Object.values(per).map(h => h[h.length - 1]);
    const recent = es.filter(e => e.date >= cut90), min90 = Math.min(...recent.map(e => unitPrice(e).v));
    for (const h of Object.values(per)) {
      const now = h[h.length - 1]; if (now.date < cut) continue;
      const prev = h.length > 1 ? h[h.length - 2] : null, up = unitPrice(now), pu = prev && unitPrice(prev);
      const drop = pu && pu.u === up.u && pu.v > 0 ? (pu.v - up.v) / pu.v * 100 : 0;
      const newOffer = now.offer && (!prev || prev.offer !== now.offer);
      if (drop < cfg.min && !newOffer) continue;
      const c = cmpPrice(p, now);
      out.push({key: now.id, kind: drop >= cfg.min ? 'drop' : 'offer', p, sid: now.sid, a: prev ? cmpPrice(p, prev).v : null, b: c.v, lab: c.lab, drop, date: now.date, offer: now.offer || '',
        low: recent.length >= 3 && up.v <= min90 + 1e-9, why});
    }
    const t = +w[pid]?.t;
    if (t > 0) {
      const hit = last.map(e => ({e, v: cmpPrice(p, e).v})).filter(x => x.v <= t + 1e-9).sort((a, b) => a.v - b.v)[0];
      if (hit && !out.some(a => a.key === hit.e.id)) out.push({key: 't' + hit.e.id, kind: 'target', p, sid: hit.e.sid, a: t, b: hit.v, lab: cmpPrice(p, hit.e).lab, drop: 0, date: hit.e.date, offer: hit.e.offer || '', why});
    }
  }
  const scut = ymd(new Date(Date.now() - SHRINK_DAYS * 864e5));
  for (const sh of allShrinks()) if (sh.pid && fol.has(sh.pid) && prod(sh.pid) && sh.date >= scut && on.has(sh.sid))
    out.push({key: 's' + sh.key, kind: 'shrink', p: prod(sh.pid), sid: sh.sid, date: sh.date, sh, drop: 0, offer: '', why: fol.get(sh.pid)});
  out.sort((x, y) => y.date.localeCompare(x.date) || (y.kind === 'target') - (x.kind === 'target') || y.drop - x.drop);
  alertMemo = {sig, day: today(), list: out};
  return out;
}
const seenOf = () => ((S.seen ||= {})[S.cur] ||= []);
const unseenAlerts = () => { const s = new Set(seenOf()); return priceAlerts().filter(a => !s.has(a.key)); };
function markSeen(keys) { const s = seenOf(); keys.forEach(k => s.includes(k) || s.push(k)); S.seen[S.cur] = s.slice(-500); save(); }
function alertText(a) {
  const n = a.p.name, sn = store(a.sid).name;
  if (a.kind === 'target') return `${n} ya está a ${eur(a.b)} ${a.lab} en ${sn} (tu objetivo: ${eur(a.a)})`;
  if (a.kind === 'shrink') return `${n} en ${sn}: ahora ${fmtSize(a.sh.newA, a.sh.unit)} en vez de ${fmtSize(a.sh.oldA, a.sh.unit)} por ${eur(a.sh.newP)} (sube un ${Math.round(a.sh.hidden)} % por ${a.sh.unit === 'l' ? 'litro' : a.sh.unit === 'kg' ? 'kilo' : 'unidad'})`;
  if (a.kind === 'offer') return `${n} en oferta en ${sn}: ${a.offer} · ${eur(a.b)} ${a.lab}`;
  return `${n} baja a ${eur(a.b)} ${a.lab} en ${sn} (antes ${eur(a.a)}, −${Math.round(a.drop)} %)`;
}
function alertRow(a, isNew) {
  const right = a.kind === 'shrink' ? `<span class="num"><span class="tag warn">Reduflación</span><br><b class="up">+${Math.round(a.sh.hidden)} %</b></span>` : a.kind === 'drop' ? `<b class="num down">▼ ${pctTxt(-a.drop)}</b>` : a.kind === 'target' ? `<span class="tag">Objetivo</span>` : `<span class="tag warn">Oferta</span>`;
  const sub = a.kind === 'shrink' ? shrinkTxt(a.sh) : a.kind === 'drop' ? `${eur(a.a)} → <b>${eur(a.b)}</b> ${esc(a.lab)}` : a.kind === 'target' ? `<b>${eur(a.b)}</b> ${esc(a.lab)} · objetivo ${eur(a.a)}` : `${esc(a.offer)} · <b>${eur(a.b)}</b> ${esc(a.lab)}`;
  return `<button class="ghost item tleft al${isNew ? ' new' : ''}" style="width:100%" data-act="openProd" data-pid="${esc(a.p.id)}">${pimg(a.p)}
    <span class="grow"><span class="name">${esc(a.p.name)}</span>${isNew ? ' <span class="tag">Nuevo</span>' : ''}${a.offer && a.kind !== 'offer' ? ` <span class="tag warn">${esc(a.offer)}</span>` : ''}${a.low ? ' <span class="tag">Mínimo en 3 meses</span>' : ''}<br>
    <span class="mute">${dot(a.sid)} ${esc(store(a.sid).name)} · ${sub} · ${esc(fdate(a.date).slice(0, 5))}</span></span>${right}</button>`;
}
// Bloque de avisos del panel de inicio. Al verlo, los avisos dejan de contar como nuevos.
function alertsBlock() {
  const all = priceAlerts(), fol = followed(), seen = new Set(seenOf());
  const nW = Object.keys(W()).length;
  let h = `<div class="card alerts"><div class="row" style="align-items:center"><b class="grow">🔔 Avisos de precio</b><button class="sm ghost" data-act="alertCfg">Ajustar</button></div>`;
  if (!all.length) h += `<p class="mute" style="margin:6px 0 0">${fol.size ? `Vigilando <b>${fol.size} productos</b>${nW ? ` (${nW} con la campanita)` : ''}. Sin bajadas en los últimos ${ALERT_DAYS} días; te avisaré aquí cuando bajen o cuando traigan menos cantidad por el mismo precio.` : 'Pulsa 🔔 en un producto para que te avise cuando baje de precio.'}</p>`;
  else {
    h += all.slice(0, 5).map(a => alertRow(a, !seen.has(a.key))).join('');
    if (all.length > 5) h += `<button class="sm" data-act="allAlerts" style="width:100%;margin-top:6px">Ver los ${all.length} avisos</button>`;
  }
  h += `</div>`;
  const nw = all.filter(a => !seen.has(a.key)).map(a => a.key);
  if (nw.length) setTimeout(() => { if (tab === 'inicio') { markSeen(nw); navBadge(); } }, 1500);
  return h;
}
function navBadge() {
  const b = document.querySelector('nav.tabs [data-tab=inicio]'); if (!b) return;
  const n = needLogin() ? 0 : unseenAlerts().length;
  let s = b.querySelector('.nb');
  if (!n) { s?.remove(); return; }
  if (!s) { s = document.createElement('span'); s.className = 'nb'; b.appendChild(s); }
  s.textContent = n > 9 ? '9+' : n; s.setAttribute('aria-label', `${n} avisos nuevos`);
}
// Notificación del sistema (al abrir o volver a la app) con los avisos que aún no se han notificado.
async function notifyAlerts() {
  if (!ACFG().notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const done = new Set((S.notified ||= []));
  const fresh = unseenAlerts().filter(a => !done.has(a.key));
  if (!fresh.length) return;
  S.notified = [...S.notified, ...fresh.map(a => a.key)].slice(-500); save();
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  const show = (title, body, tag) => reg ? reg.showNotification(title, {body, tag, icon: 'icon-512.png', badge: 'icon-512.png', data: {tab: 'inicio'}}) : new Notification(title, {body, tag, icon: 'icon-512.png'});
  try {
    if (fresh.length <= 3) for (const a of fresh) await show(a.kind === 'target' ? '🎯 Precio objetivo' : a.kind === 'shrink' ? '📉 Reduflación' : a.kind === 'offer' ? '🏷️ Oferta' : '🔔 Ha bajado de precio', alertText(a), 'sc-' + a.key);
    else await show(`🔔 ${fresh.length} avisos de precio`, fresh.slice(0, 3).map(alertText).join('\n') + '\n…', 'sc-resumen');
  } catch (e) {}
}
function alertCfgDlg() {
  const c = ACFG(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const nW = Object.keys(W()).length;
  openDlg(`<div class="hd"><h2>Avisos de precio</h2>${X}</div>
    <div class="card"><label style="display:flex;gap:10px;align-items:center;margin:0;color:var(--ink)"><input type="checkbox" id="acAuto" class="chk" ${c.auto ? 'checked' : ''}> Vigilar también mi lista y lo que he comprado en los últimos 4 meses</label>
    <label for="acMin">Avisar cuando baje al menos</label><select id="acMin">${[1, 3, 5, 10, 15].map(v => `<option value="${v}"${v === c.min ? ' selected' : ''}>${v} %</option>`).join('')}</select>
    <p class="mute" style="margin-bottom:0">Productos con la campanita: <b>${nW}</b>. Para añadir uno, ábrelo y pulsa <b>🔔 Avisarme si baja</b>; ahí también puedes poner un precio objetivo.</p></div>
    <div class="card"><b>Notificaciones en este dispositivo</b>
    <p class="mute" style="margin:4px 0 10px">${perm === 'unsupported' ? 'Este navegador no permite notificaciones. En iPhone, añade la app a la pantalla de inicio primero.'
      : perm === 'denied' ? 'Las notificaciones están bloqueadas para esta web. Actívalas en los ajustes del navegador.'
      : c.notify && perm === 'granted' ? 'Activadas: te aviso con una notificación cuando abras la app y haya bajadas nuevas (los precios de las tiendas se actualizan cada noche).'
      : 'Recibe una notificación cuando abras la app y haya bajadas nuevas.'}</p>
    ${perm === 'unsupported' || perm === 'denied' ? '' : c.notify && perm === 'granted' ? '<button data-act="notifyOff">Desactivar notificaciones</button>' : '<button class="pri" data-act="notifyOn">Activar notificaciones</button>'}</div>`);
}
async function enableNotify() {
  const r = await Promise.resolve(Notification.requestPermission()).catch(() => 'denied');
  ACFG().notify = r === 'granted'; save(); alertCfgDlg();
  if (r !== 'granted') return;
  toast('Notificaciones activadas');
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null), body = 'Así te avisaré cuando baje el precio de lo que compras.';
  try { reg ? await reg.showNotification('SuperCompara', {body, icon: 'icon-512.png', tag: 'sc-prueba'}) : new Notification('SuperCompara', {body}); } catch (e) {}
  notifyAlerts();
}
function allAlertsDlg() {
  const seen = new Set(seenOf());
  openDlg(`<div class="hd"><h2>Avisos de precio</h2>${X}</div><p class="mute" style="margin-top:0">Bajadas y ofertas de los últimos ${ALERT_DAYS} días y reduflación de los últimos ${SHRINK_DAYS}, en los supermercados que comparas.</p><div class="card">${priceAlerts().map(a => alertRow(a, !seen.has(a.key))).join('')}</div>`);
}
// Bloque de la ficha del producto: campanita y precio objetivo.
function watchBlock(pid) {
  const p = prod(pid), w = W()[pid], why = followed().get(pid), lab = cmpPrice(p, {price: 1, amount: p.amount, unit: p.unit}).lab;
  return `<div class="card watch"><div class="row"><b class="grow">🔔 Avisos de precio</b><button class="sm${w ? ' on' : ''}" data-act="watch" data-pid="${esc(pid)}" aria-pressed="${!!w}">${w ? 'Avisándote ✓' : 'Avisarme si baja'}</button></div>
    ${w ? `<form id="watchForm" data-pid="${esc(pid)}" style="margin-top:6px"><label for="wT">Precio objetivo (opcional): avisarme cuando cueste como mucho</label><div class="row"><input id="wT" inputmode="decimal" placeholder="Sin objetivo" value="${w.t ? String(w.t).replace('.', ',') : ''}" style="width:130px"><span class="mute grow">${esc(lab)}</span><button class="sm">Guardar</button></div><p class="mute" style="margin:6px 0 0">Aunque no pongas objetivo, te aviso de cualquier bajada y de las ofertas.</p></form>`
      : why && ACFG().auto ? `<p class="mute" style="margin:4px 0 0">Ya lo vigilo porque ${why === 'list' ? 'está en tu lista' : 'lo has comprado hace poco'}. Con la campanita lo vigilo siempre y puedes poner un precio objetivo.</p>` : ''}</div>`;
}
function setWatch(pid, on, t) {
  const w = W();
  if (on) { w[pid] = {t: t > 0 ? t : null}; if (online()) CL.put('price_watches', {user_id: CL.user.id, pid, target: w[pid].t}, 'user_id,pid'); }
  else { delete w[pid]; if (online()) CL.del('price_watches', {user_id: CL.user.id, pid}); }
  save();
}

function viewInicio() {
  const mine = S.tickets.filter(t => t.uid === S.cur);
  let h = sampleBanner() + `<h2>${who('Mi resumen', 'Resumen')}</h2>` + alertsBlock();
  if (!mine.length) return h + offersBlock() + `<div class="card empty"><p>Aquí verás <b>cuánto gastas</b>, en qué tiendas y en qué productos, y <b>cuánto podrías ahorrar</b>.</p><p>Empieza escaneando un ticket de la compra.</p><button class="pri" data-act="goTab" data-tab="tickets">Escanear un ticket</button></div>`;
  const P = dashPeriod();
  const cur = mine.filter(t => t.date >= P.from && t.date <= P.to), prev = mine.filter(t => t.date >= P.pFrom && t.date <= P.pTo);
  const st = dashStats(cur), pst = dashStats(prev), ch = pct(st.total, pst.total);
  h += `<div class="chips" role="group" aria-label="Periodo">${Object.entries(DASH_RANGES).map(([k, v]) => `<button class="chip${k === dashRange ? ' on' : ''}" data-act="dashRange" data-r="${k}" aria-pressed="${k === dashRange}">${v}</button>`).join('')}</div>`;
  const alt = dashAlt(cur), best = alt[0], save = best && best.diff > 0.5 ? best : null;
  h += `<div class="kpis">
    ${tile('Has gastado', eur(st.total), ch == null ? `<span class="mute">sin datos de ${esc(P.prevTxt)}</span>` : `<span class="${ch > 0 ? 'up' : 'down'}">${ch > 0 ? '▲' : '▼'} ${pctTxt(ch)}</span> <span class="mute">frente a ${esc(P.prevTxt)}</span>`, 'wide')}
    ${tile('Tickets', st.n, st.n ? `<span class="mute">${eur(st.total / st.n)} de media</span>` : '')}
    ${tile('Podrías ahorrar', save ? eur(save.diff) : '—', (save ? `<span class="mute">comprando en ${esc(save.s.name)}</span>` : '<span class="mute">ya compras donde está más barato</span>')
      + (alt.length ? `<button class="sm" data-act="compare" data-sid="${esc(alt[0].s.id)}" style="margin-top:8px;width:100%">Ver la comparación</button>` : ''))}
  </div>`;
  const mc = monthChart(mine);
  if (!cur.length) return h + (mc ? `<section class="dsec">${mc}</section>` : '') + `<div class="empty">No hay tickets en este periodo. Prueba con un periodo más largo.</div>`;
  h += `<div class="dash">${offersBlock()}<section class="dsec" style="order:1">${mc}</section>`;

  const stores = Object.entries(st.byStore).sort((a, b) => b[1] - a[1]), smax = stores[0][1];
  h += `<section class="dsec" style="order:3"><h3>Dónde gastas</h3><div class="card">${stores.map(([sid, v]) => hbar(`${dot(sid)} ${esc(store(sid).name)}`, v, smax, esc(store(sid).color), eur(v), `${store(sid).name}: ${eur(v)} (${pctTxt(v / st.total * 100).replace('+', '')} del total)`)).join('')}</div></section>`;

  const cats = Object.entries(st.byCat).filter(c => c[1] > 0).sort((a, b) => b[1] - a[1]), cmax = cats[0]?.[1] || 1, ctot = cats.reduce((a, c) => a + c[1], 0);
  const top = cats.slice(0, 6), rest = cats.slice(6).reduce((a, c) => a + c[1], 0);
  if (rest > 0) top.push(['Resto', rest]);
  h += `<section class="dsec" style="order:2"><h3>En qué gastas</h3><div class="card">${top.map(([c, v]) => hbar(`${CATS[c] ? catArt(c, 20) : ''} ${esc(c)}`, v, cmax, 'var(--s1)', `${eur(v)} <span class="mute">${Math.round(v / ctot * 100)} %</span>`, `${c}: ${eur(v)}`)).join('')}</div></section>`;

  if (alt.length) {
    const amax = Math.max(...alt.map(r => Math.abs(r.diff)), 0.01);
    h += `<section class="dsec" style="order:4"><h3>¿Y si hubieras comprado en otra tienda?</h3><div class="card"><p class="mute" style="margin-top:0">Lo que compraste en el periodo, con los últimos precios de cada tienda (solo productos que tienen precio en las dos).</p>
      ${alt.map(r => { const w = Math.abs(r.diff) / amax * 50, sv = r.diff > 0;
        return `<div class="dv" data-tip="${esc(`${r.s.name}: ${eur(r.cost)} en vez de ${eur(r.paid)} (${r.n} productos)`)}"><div class="hl">${dot(r.s.id)} ${esc(r.s.name)}</div>
          <div class="dt"><i class="${sv ? 'sv' : 'mc'}" style="width:${Math.max(1, w).toFixed(1)}%;${sv ? 'left:50%' : `right:50%`}"></i></div>
          <b class="num ${sv ? 'down' : 'up'}">${sv ? 'ahorras ' : 'pagas '}${eur(Math.abs(r.diff))}</b></div>`; }).join('')}
      <p class="mute legend"><span class="sw sv"></span>Te habría salido más barato <span class="sw mc"></span>Más caro</p></div></section>`;
  }

  const prods = Object.values(st.byProd).sort((a, b) => b.spent - a.spent).slice(0, 6);
  if (prods.length) h += `<section class="dsec" style="order:5"><h3>Productos en los que más gastas</h3><div class="card">${prods.map(r => {
    const p = prod(r.pid), b = bestFor(r.pid), mainSid = Object.entries(r.sids).sort((a, c) => c[1] - a[1])[0][0], my = latest(r.pid, mainSid);
    const gain = b && my && b.s.id !== mainSid ? cmpPrice(p, my).v - cmpPrice(p, b.e).v : 0;
    return `<button class="ghost item tleft" style="width:100%" data-act="openProd" data-pid="${esc(p.id)}">${pimg(p)}<span class="grow"><span class="name">${esc(p.name)}</span><br><span class="mute">${r.times} ${r.times === 1 ? 'vez' : 'veces'}${gain > 0.005 ? ` · <span class="down">${eur(cmpPrice(p, b.e).v)} en ${esc(b.s.name)}</span>` : b ? ' · ya lo compras al mejor precio' : ''}</span></span><b class="num">${eur(r.spent)}</b></button>`;
  }).join('')}</div></section>`;

  const moves = dashPriceMoves(st, P.from), ups = moves.filter(m => m.ch > 0).slice(0, 4), downs = moves.filter(m => m.ch < 0).slice(0, 4);
  if (ups.length || downs.length) {
    const mv = m => `<button class="ghost item tleft" style="width:100%" data-act="openProd" data-pid="${esc(m.p.id)}"><span class="grow"><span class="name">${esc(m.p.name)}</span><br><span class="mute">${dot(m.sid)} ${esc(store(m.sid).name)} · ${eur(m.a)} → ${eur(m.b)} ${esc(m.lab)}</span></span><b class="num ${m.ch > 0 ? 'up' : 'down'}">${m.ch > 0 ? '▲' : '▼'} ${pctTxt(m.ch)}</b></button>`;
    h += `<section class="dsec" style="order:6"><h3>Precios de lo que compras</h3><div class="opt cols">${ups.length ? `<div class="card"><b>Han subido</b>${ups.map(mv).join('')}</div>` : ''}${downs.length ? `<div class="card"><b>Han bajado</b>${downs.map(mv).join('')}</div>` : ''}</div></section>`;
  }
  return h + shrinkBlock() + '</div>';
}
// Tooltip de los gráficos (ratón y toque).
function dashTip(e) {
  const tip = $('#tip'); if (!tip) return;
  const el = e.target.closest?.('[data-tip]');
  if (!el || !el.dataset.tip || !el.closest('#view')) { tip.hidden = true; return; }
  tip.textContent = el.dataset.tip; tip.hidden = false;
  const r = tip.getBoundingClientRect(), x = Math.min(innerWidth - r.width - 8, Math.max(8, e.clientX - r.width / 2)), y = e.clientY - r.height - 14;
  tip.style.left = x + 'px'; tip.style.top = (y < 60 ? e.clientY + 18 : y) + 'px';
}
document.addEventListener('pointermove', dashTip);
document.addEventListener('pointerdown', dashTip);
addEventListener('scroll', () => { const t = $('#tip'); if (t) t.hidden = true; }, {passive: true});

function viewTickets() {
  const mine = S.tickets.filter(t => t.uid === S.cur).sort((a, b) => b.date.localeCompare(a.date));
  const months = {};
  mine.forEach(t => { const m = t.date.slice(0, 7); (months[m] ||= {total: 0, by: {}}); months[m].total += t.total; months[m].by[t.sid] = (months[m].by[t.sid] || 0) + t.total; });
  const mk = Object.keys(months).sort().slice(-6), max = Math.max(1, ...mk.map(m => months[m].total));
  const mname = m => new Date(m + '-15').toLocaleDateString('es-ES', {month: 'short', year: '2-digit'});
  let h = `<h2>${who('Mis tickets', 'Tickets')}</h2>
    <div class="card"><b>Escanear un ticket</b><p class="mute" style="margin:4px 0 10px">${online() || S.cfg.key ? 'Haz una foto del ticket o sube el ticket digital: PDF o varias capturas de la app (hasta 6, aunque se solapen).' : CL.enabled ? 'Inicia sesión para leer fotos y PDF con IA. Sin cuenta puedes pegar el texto del ticket.' : 'Para leer fotos y PDF con IA añade tu clave en <b>Ajustes</b>. Sin clave puedes pegar el texto del ticket.'}</p>
    ${online() && S.scans ? `<p class="mute" style="margin:-4px 0 10px">${S.scans.premium ? 'Premium' : 'Plan gratuito'}: <b>${Math.max(0, S.scans.limit - S.scans.used)} de ${S.scans.limit}</b> escaneos disponibles este mes.${S.scans.premium ? '' : ' <button class="sm ghost" data-act="premium" style="color:var(--red)">Más con Premium</button>'}</p>` : ''}
    <div class="row"><label class="btn pri grow" style="margin:0;display:inline-flex;justify-content:center;align-items:center">Fotos o PDF del ticket<input type="file" id="ticketFile" accept="image/*,application/pdf" multiple hidden></label>
    <button data-act="pasteTicket">Pegar texto</button></div><p class="mute" id="ticketMsg" role="status"></p></div>`;
  if (mk.length) {
    h += `<h3>Gasto por mes</h3><div class="card">${mk.map(m => `<div class="bar"><span class="bl">${esc(mname(m))}</span><span class="bt">${Object.entries(months[m].by).map(([sid, v]) => `<i style="width:${(v / max * 100).toFixed(1)}%;background:${esc(store(sid).color)}" title="${esc(store(sid).name)} ${eur(v)}"></i>`).join('')}</span><b class="num">${eur(months[m].total)}</b></div>`).join('')}
      <p class="mute" style="margin-bottom:0">${[...new Set(mine.map(t => t.sid))].map(sid => `${dot(sid)} ${esc(store(sid).name)}`).join(' · ')}</p></div>`;
  }
  h += mine.length ? `<h3>Mis tickets</h3><div class="card">${mine.map(t => `<button class="ghost item tleft" style="width:100%" data-act="openTicket" data-id="${esc(t.id)}">${dot(t.sid)}<span class="grow"><b>${esc(store(t.sid).name)}</b><span class="mute"> · ${esc(fdate(t.date))} · ${t.lines.length} productos</span></span><b class="num">${eur(t.total)}</b></button>`).join('')}</div>`
    : `<div class="empty">Todavía no has guardado tickets.</div>`;
  return h;
}
const toB64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(f); });
async function handleTicketFiles(list) {
  const files = [...list].slice(0, 6);
  const msg = t => { const m = $('#ticketMsg'); if (m) m.textContent = t; };
  if (!online() && !S.cfg.key) { msg(CL.enabled ? 'Inicia sesión para escanear tickets, o usa "Pegar texto".' : 'Añade tu clave de API en Ajustes para leer fotos y PDF, o usa "Pegar texto".'); return; }
  if (online() && S.scans && S.scans.used >= S.scans.limit) return premiumDlg();
  try {
    msg(`Preparando ${files.length > 1 ? files.length + ' imágenes' : 'el ticket'}…`);
    const out = [];
    for (const f of files) {
      if (f.type === 'application/pdf') { if (f.size > 10e6) throw new Error('El PDF es demasiado grande.'); out.push({type: f.type, data: await toB64(f)}); }
      else out.push({type: 'image/jpeg', data: (await shrink(f, 1800, .85)).split(',')[1]});
    }
    const t0 = Date.now();
    const tick = setInterval(() => msg(`Leyendo el ticket con IA… ${Math.round((Date.now() - t0) / 1000)} s (los tickets largos pueden tardar hasta un minuto)`), 1000);
    msg('Leyendo el ticket con IA…');
    let data;
    try { if (online()) {
      const r = await CL.scanTicket(out);
      S.scans = {...S.scans, used: r.used, limit: r.limit, premium: r.premium}; save();
      data = r.ticket;
    } else {
      data = await readTicketAI(out);
    } } finally { clearInterval(tick); }
    msg('');
    if (!data?.lines?.length) throw new Error('No he encontrado productos en el ticket.');
    reviewTicket(data);
  } catch (e) {
    if (e.error === 'quota') { S.scans = {...S.scans, used: e.used, limit: e.limit}; save(); msg(''); return premiumDlg(); }
    msg(e.message || 'No se pudo leer el ticket.');
  }
}
function premiumDlg() {
  const sc = S.scans || {};
  openDlg(`<div class="hd"><h2>SuperCompara Premium</h2>${X}</div>
    <p>${sc.premium ? `Has usado tus ${sc.limit} escaneos de este mes.` : `Has usado tus ${sc.limit ?? 3} escaneos gratis de este mes.`} El mes que viene se renuevan.</p>
    <div class="card"><b>Con Premium</b><ul style="margin:6px 0 0;padding-left:20px"><li>Hasta ${esc((window.SC_CONFIG || {}).premiumScans || 100)} tickets al mes leídos con IA</li><li>Alertas de bajada de precio (próximamente)</li><li>Histórico y estadísticas de gasto completas</li></ul></div>
    <p class="mute">El pago estará disponible muy pronto. Mientras tanto, puedes usar <b>"Pegar texto"</b> gratis y sin límite.</p>
    <button class="pri" data-act="close" style="width:100%">Entendido</button>`);
}

/* ---------- Vista: En tienda (registro rápido) ---------- */
function viewTienda() {
  shopStore = shopStore || S.home || activeStores()[0]?.id || '';
  const recent = S.prices.filter(e => e.sid === shopStore && e.date === today()).slice(-8).reverse();
  return `<h2>Estoy en el súper</h2><p class="mute">Elige la tienda, escanea cada producto y apunta su precio. Así comparas con precios reales y recientes.</p>
    <div class="card"><label for="shopStore" style="margin-top:0">Tienda</label><select id="shopStore">${storeOpts(shopStore)}</select>
    <div class="row" style="margin-top:12px"><button class="pri grow" data-act="scanShop">Escanear producto</button><button data-act="searchShop">Buscar en el catálogo</button></div></div>
    <h3>Apuntados hoy en ${esc(store(shopStore).name)}</h3>
    ${recent.length ? `<div class="card">${recent.map(e => { const p = prod(e.pid); return `<div class="item">${p ? pimg(p) : ''}<div class="grow name">${esc(p?.name || '?')}</div><b class="num">${eur(e.price)}</b></div>`; }).join('')}</div>` : `<div class="empty">Todavía nada hoy.</div>`}`;
}

/* ---------- Vista: Ajustes ---------- */
function viewAjustes() {
  return `<h2>Ajustes</h2>
    <div class="card"><label for="home" style="margin-top:0">Mi súper habitual (para calcular el ahorro)</label><select id="home">${storeOpts(S.home, true)}</select>
    <label for="cp">Código postal</label><input id="cp" inputmode="numeric" maxlength="5" value="${esc(S.cfg.cp)}">
    <p class="mute" style="margin-bottom:0">Se usará para traer los precios de tu zona automáticamente.</p></div>
    ${online() ? `<h3>Mi cuenta</h3><div class="card"><div class="row"><span class="grow"><b>${esc(me().name)}</b><div class="mute">${esc(CL.user.email)}</div></span><button data-act="user">Gestionar</button></div></div>`
      : CL.enabled ? `<div class="banner">Estás usando la app sin cuenta: los datos solo están en este móvil. <button class="sm" data-act="login">Entrar o crear cuenta</button></div>` : ''}
    ${online() ? '' : `<h3>Personas</h3><div class="card"><p class="mute" style="margin-top:0">Cada persona tiene su lista y sus tickets. El catálogo y los precios son comunes.</p>
      ${S.users.map(u => `<div class="item"><span class="grow">${esc(u.name)}${u.id === S.cur ? ' <span class="tag">activa</span>' : ''}</span>${S.users.length > 1 ? `<button class="sm" data-act="delUser" data-id="${esc(u.id)}">Borrar</button>` : ''}</div>`).join('')}
      <form id="addUser" class="row" style="margin-top:10px"><input id="newUser" placeholder="Nombre" class="grow" style="width:auto"><button>Añadir</button></form></div>`}
    ${online() || CL.enabled ? '' : `<h3>Lectura de tickets con IA</h3><div class="card">
      <p class="mute" style="margin-top:0">Sirve una clave de cualquiera de estos: <b>OpenAI</b> (ChatGPT, en platform.openai.com), <b>Anthropic</b> (Claude, en console.anthropic.com), <b>Google Gemini</b> (aistudio.google.com) u <b>OpenRouter</b>. Se reconoce sola por cómo empieza. Se guarda solo en este dispositivo y solo se envía a ese proveedor.</p>
      <label for="apiKey">Clave de API</label><input id="apiKey" type="password" autocomplete="off" placeholder="sk-…, sk-ant-…, AIza…" value="${esc(S.cfg.key)}">
      ${S.cfg.key ? `<p class="mute" style="margin:4px 0 0">Proveedor: <b>${AI_NAME[aiKind(S.cfg.key)]}</b> · modelo que se usará: <b>${esc(aiModel(aiKind(S.cfg.key)))}</b></p>` : ''}
      <label for="model">Modelo (opcional)</label><input id="model" list="modelList" autocomplete="off" placeholder="Vacío = el recomendado" value="${esc(S.cfg.model || '')}">
      <datalist id="modelList">${['gpt-5-mini','gpt-5','gpt-4.1-mini','gpt-4o-mini','claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5','gemini-2.5-flash','gemini-2.5-pro'].map(m => `<option value="${m}">`).join('')}</datalist></div>`}
    ${reportsAdmin()}
    <h3>Avisos de precio</h3><div class="card"><div class="row"><span class="grow mute">Bajadas de precio, ofertas y precio objetivo de lo que compras${ACFG().notify ? ' · notificaciones activadas' : ''}.</span><button data-act="alertCfg">Ajustar avisos</button></div></div>
    <h3>Supermercados</h3><div class="card">${S.stores.map(s => `<div class="item">${dot(s.id)}<span class="grow">${esc(s.name)}</span>
      <label style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="storeOn" data-sid="${esc(s.id)}" ${s.on?'checked':''} class="chk"> Comparar</label></div>`).join('')}
      <form id="addStore" class="row" style="margin-top:10px"><input id="newStore" placeholder="Añadir otro súper" class="grow" style="width:auto"><button>Añadir</button></form></div>
    <h3>Copia de seguridad</h3><div class="card"><p class="mute" style="margin-top:0">Los datos se guardan en este dispositivo. Exporta una copia para no perderlos o para pasarlos a otro móvil.</p>
       <div class="row"><button data-act="export">Exportar</button>${online() ? '' : `<label class="btn" style="margin:0;display:inline-flex;align-items:center;color:var(--ink)">Importar archivo<input type="file" id="importFile" accept="application/json,.json" hidden></label>`}</div>
      <textarea id="exportBox" hidden readonly></textarea></div>
    ${online() ? '' : `<h3>Borrar datos</h3><div class="card"><div class="row">${S.sample ? `<button data-act="clearSample">Borrar datos de ejemplo</button>` : ''}<button data-act="resetAll">Borrar todo</button></div></div>`}
    <p class="mute">SuperCompara · versión 0.9.16</p>`;
}

/* ---------- Cuenta ---------- */
let booting = false, lastPull = 0, authMode = 'in';
function viewLogin() {
  const up = authMode === 'up';
  return `<h2>${up ? 'Crea tu cuenta' : 'Entra en SuperCompara'}</h2>
    <p class="mute">Con tu cuenta, tu lista y tus tickets se guardan en la nube y los precios que apuntáis se comparten entre todos: cuanta más gente, mejores comparaciones.</p>
    <form id="authForm" class="card" autocomplete="on">
      ${up ? `<label for="aName" style="margin-top:0">Tu nombre</label><input id="aName" autocomplete="given-name" required>` : ''}
      <label for="aEmail"${up ? '' : ' style="margin-top:0"'}>Email</label><input id="aEmail" type="email" autocomplete="email" required>
      <label for="aPass">Contraseña</label><input id="aPass" type="password" minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}" required>
      <button class="pri" style="width:100%;margin-top:14px">${up ? 'Crear cuenta' : 'Entrar'}</button>
      <p class="mute" id="authMsg" role="status"></p>
      <div class="row"><button type="button" class="ghost" data-act="authSwitch">${up ? 'Ya tengo cuenta' : 'Crear una cuenta nueva'}</button>${up ? '' : '<button type="button" class="ghost" data-act="forgot">He olvidado la contraseña</button>'}</div>
    </form>
    <button class="ghost" data-act="offline" style="width:100%">Usar sin cuenta (solo en este móvil)</button>`;
}
function applyPull(d) {
  const id = CL.user.id;
  S.products = d.products.map(p => ({...p, amount: +p.amount}));
  S.prices = d.prices.map(e => ({...e, price: +e.price, amount: +e.amount}));
  S.aliases = Object.fromEntries(d.aliases.map(a => [a.key, a.pid]));
  S.shrinks = d.shrinks || [];
  S.links = (d.links || []).map(l => ({pid: l.pid, sid: l.sid, ext_id: l.ext_id, label: l.label || ''}));
  S.users = [{id, name: d.profile.name || 'Yo'}]; S.cur = id;
  S.lists = {[id]: d.list.map(i => ({pid: i.pid, qty: +i.qty, done: !!i.done}))};
  S.tickets = d.tickets.map(t => ({...t, uid: id, total: +t.total}));
  if (d.profile.home) S.home = d.profile.home;
  if (d.profile.cp) S.cfg.cp = d.profile.cp;
  if (Array.isArray(d.watches)) {
    const local = (S.watch ||= {})[id] || {};
    if (d.watches.length || !Object.keys(local).length) S.watch[id] = Object.fromEntries(d.watches.map(w => [w.pid, {t: w.target != null ? +w.target : null}]));
    else Object.entries(local).forEach(([pid, w]) => prod(pid) && CL.put('price_watches', {user_id: id, pid, target: w.t ?? null}, 'user_id,pid'));
  }
  if (Array.isArray(d.reports)) {
    // Los avisos hechos sin conexión (o antes de ejecutar avisos-precios.sql) se suben ahora.
    const up = new Set(d.reports.map(r => r.id));
    (S.reports || []).filter(r => r.status === 'open' && !up.has(r.id) && S.prices.some(e => e.id === r.price_id))
      .forEach(r => { CL.put('price_reports', {id: r.id, price_id: r.price_id, pid: r.pid, sid: r.sid, reason: r.reason, user_id: id}); d.reports.push({...r, user_id: id}); });
    S.reports = d.reports;
  }
  S.reportCounts = Object.fromEntries((d.reportCounts || []).map(r => [r.price_id, +r.n]));
  S.isAdmin = !!d.profile.is_admin;
  refreshHidden();
  S.scans = d.scans; S.sample = false; S.syncedUid = id;
  lastPull = Date.now(); save();
}
async function pullNow(quiet) {
  try { applyPull(await CL.pull()); if (repairWeighed()) render(); repairFresh(); notifyAlerts(); autoImages(); }
  catch (e) { if (!quiet) toast('Sin conexión: muestro los datos guardados en el móvil.'); }
}
async function afterLogin() {
  if (booting) return;
  // ¿Hay datos propios en este móvil que todavía no están en la cuenta?
  const local = !S.sample && S.syncedUid !== CL.user.id && (S.products.length || S.tickets.length) ? JSON.parse(JSON.stringify(S)) : null;
  booting = true; render();
  await pullNow();
  booting = false; render();
  if (local) openDlg(`<div class="hd"><h2>Datos de este móvil</h2>${X}</div>
    <p>Tienes <b>${local.products.length} productos</b> y <b>${local.tickets.length} tickets</b> guardados en este móvil. ¿Los subo a tu cuenta?</p>
    <button class="pri" data-act="uploadLocal" style="width:100%">Subir a mi cuenta</button><button class="ghost" data-act="close" style="width:100%;margin-top:8px">No, gracias</button>`), uploadLocal.data = local;
}
async function uploadLocal() {
  const L0 = uploadLocal.data; if (!L0) return;
  const have = new Set(S.products.map(p => p.id));
  for (const p of L0.products) if (!have.has(p.id)) { S.products.push(p); await syncPhoto(p); }
  const hp = new Set(S.prices.map(e => e.id));
  L0.prices.filter(e => !hp.has(e.id)).forEach(e => { S.prices.push(e); sync.price(e); });
  Object.entries(L0.aliases || {}).forEach(([k, v]) => { if (!S.aliases[k]) { S.aliases[k] = v; sync.alias(k, v); } });
  (L0.lists[L0.cur] || []).forEach(it => { if (!L().some(i => i.pid === it.pid)) { L().push(it); sync.item(it); } });
  L0.tickets.filter(t => t.uid === L0.cur && !S.tickets.some(x => x.id === t.id)).forEach(t => { t.uid = S.cur; S.tickets.push(t); sync.ticket(t); });
  save(); uploadLocal.data = null; closeDlg(); render();
  await CL.flush(); toast('Datos subidos a tu cuenta');
}
function accountDlg() {
  openDlg(`<div class="hd"><h2>Mi cuenta</h2>${X}</div>
    <p class="mute" style="margin-top:0">${esc(CL.user.email)}</p>
    <label for="myName">Nombre</label><input id="myName" value="${esc(me().name)}">
    ${S.scans ? `<div class="card" style="margin-top:14px"><b>${S.scans.premium ? 'Premium' : 'Plan gratuito'}</b><div class="mute">${S.scans.used} de ${S.scans.limit} escaneos de ticket usados este mes</div>${S.scans.premium ? '' : '<button class="sm" data-act="premium" style="margin-top:8px">Ver Premium</button>'}</div>` : ''}
    <div class="row" style="margin-top:14px"><button data-act="refresh" class="grow">Actualizar datos</button><button data-act="logout">Cerrar sesión</button></div>
    ${CL.pending() ? `<p class="mute">${CL.pending()} cambios pendientes de enviar (se envían al recuperar la conexión).</p>` : ''}`);
}
async function boot() {
  refreshHidden();
  if (!CL.enabled) { repairWeighed(); notifyAlerts(); setTimeout(autoImages, 1500); return render(); }
  CL.onAuth((ev, u) => {
    if (ev === 'PASSWORD_RECOVERY') openDlg(`<div class="hd"><h2>Nueva contraseña</h2>${X}</div><form id="newPass"><input id="np" type="password" minlength="6" autocomplete="new-password" required><button class="pri" style="width:100%;margin-top:10px">Guardar</button></form>`);
    if (ev === 'SIGNED_IN' && u && S.syncedUid !== u.id && !booting) afterLogin();
  });
  try { await CL.session(); } catch (e) {}
  if (CL.user) { S.offline = false; if (S.syncedUid === CL.user.id) { render(); pullNow(true).then(render); } else await afterLogin(); }
  else render();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && online() && Date.now() - lastPull > 60e3) pullNow(true).then(() => { if (!$('#dlg').open) render(); });
});

/* ---------- Escáner de códigos ---------- */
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
      await zx.decodeFromVideoDevice(null, video, res => { if (res) gotCode(res.getText()); });
    }
  } catch (e) { $('#scanMsg').textContent = 'No se pudo usar la cámara aquí. Usa una foto o escribe el código.'; }
}
function stopScan() { scanning = false; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (zx) { try { zx.reset(); } catch (e) {} zx = null; } }
function gotCode(code) {
  code = String(code).replace(/\D/g, ''); if (!code) return;
  stopScan(); $('#scanDlg').close(); try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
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

/* Datos y foto del producto desde Open Food Facts (base de datos abierta) */
async function offLookup(ean) {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name_es,product_name,brands,quantity,image_front_small_url,image_front_url`);
    const j = await r.json(); if (j.status !== 1) return null;
    const p = j.product, m = String(p.quantity || '').toLowerCase().replace(',', '.').match(/([\d.]+)\s*(kg|g|ml|cl|l|ud)?/);
    let amount = 1, unit = 'ud';
    if (m) { amount = +m[1]; unit = m[2] || 'ud'; if (unit === 'cl') { amount *= 10; unit = 'ml'; } }
    return {name: p.product_name_es || p.product_name || '', brand: (p.brands || '').split(',')[0].trim(), amount, unit, img: p.image_front_small_url || p.image_front_url || ''};
  } catch (e) { return null; }
}
const findByEan = ean => S.products.find(p => p.ean === ean) || prod(S.prices.find(e => e.ean === ean)?.pid);
let afterSave = null;
function fillFromOff(d, onlyEmpty) {
  if (!$('#fName').value || !onlyEmpty) $('#fName').value = $('#fName').value || d.name;
  if (!$('#fBrand').value) $('#fBrand').value = d.brand;
  $('#fAmt').value = d.amount; $('#fUnit').value = UNITS.includes(d.unit) ? d.unit : 'ud';
  if (d.img && !$('#fImg').value) { $('#fImg').value = d.img; $('#fPrev').innerHTML = `<img class="pic big" src="${esc(d.img)}" alt="">`; }
}
async function newProductFromEan(ean, after) {
  openDlg(prodForm({id:'', name:'', brand:'', cat:'Despensa', amount:1, unit:'ud', ean, img:''}));
  afterSave = after;
  $('#offMsg').textContent = 'Buscando el producto y su foto en Open Food Facts…';
  const d = await offLookup(ean);
  if (!$('#prodForm')) return;
  if (d) { fillFromOff(d, true); $('#offMsg').textContent = 'Datos encontrados. Mejor un nombre genérico ("Leche entera") para comparar entre marcas.'; }
  else $('#offMsg').textContent = 'No lo encontré en Open Food Facts. Rellénalo a mano y hazle una foto.';
}
async function lookupInForm(code) {
  const ex = findByEan(code), f = $('#prodForm');
  if (ex && ex.id !== f.dataset.pid) { $('#offMsg').innerHTML = `Ya tienes este código en <b>${esc(ex.name)}</b>.`; return; }
  $('#offMsg').textContent = 'Buscando…';
  const d = await offLookup(code);
  if (!$('#prodForm')) return;
  if (!d) { $('#offMsg').textContent = 'No encontrado en Open Food Facts.'; return; }
  fillFromOff(d, true); $('#offMsg').textContent = 'Datos completados desde Open Food Facts.';
}
function handleEan(ean, ctx) {
  const p = findByEan(ean);
  if (ctx === 'shop') return p ? shopPrice(p.id, ean) : newProductFromEan(ean, pid => shopPrice(pid, ean));
  if (p) return prodDetail(p.id);
  newProductFromEan(ean);
}
function shopPrice(pid, ean) {
  const p = prod(pid);
  openDlg(`<div class="hd"><h2>${esc(p.name)}</h2>${X}</div>
    <div class="row" style="margin-bottom:6px">${pimg(p)}<p class="mute grow" style="margin:0">${esc([p.brand, sizeTxt(p)].filter(Boolean).join(' · '))} · ${esc(store(shopStore).name)}</p></div>${priceForm(pid, shopStore)}`);
  const f = $('#priceForm'); f.dataset.ean = ean || ''; f.dataset.shop = '1';
  if (p.brand) $('#pBrand').value = p.brand;
  setTimeout(() => $('#pPrice')?.focus(), 50);
}
function userDlg() {
  openDlg(`<div class="hd"><h2>¿Quién eres?</h2>${X}</div><p class="mute" style="margin-top:0">Cada persona tiene su propia lista y sus tickets.</p>
    <div class="card">${S.users.map(u => `<button class="ghost item tleft" style="width:100%" data-act="pickUser" data-id="${esc(u.id)}"><span class="avatar">${esc(u.name.charAt(0).toUpperCase())}</span><span class="grow name">${esc(u.name)}</span>${u.id === S.cur ? '<span class="tag">activa</span>' : ''}</button>`).join('')}</div>
    <form id="addUser" class="row"><input id="newUser" placeholder="Añadir persona" class="grow" style="width:auto"><button>Añadir</button></form>`);
}

/* ---------- Eventos ---------- */
/* ---------- Añadir a la lista: tus productos, el catálogo de las tiendas o un producto nuevo ---------- */
let addRes = [], addSeq = 0, addTimer = null, addBusy = false;
const addQ = () => ($('#addListName')?.value || '').trim();
function addListPanel() {
  const el = $('#addListRes'); if (!el) return;
  const q = addQ(); if (!q) { el.innerHTML = ''; return; }
  const words = norm(q).split(' ').filter(Boolean);
  const mine = S.products.filter(p => { const t = norm(p.name + ' ' + p.brand); return words.every(w => t.includes(w)); }).slice(0, 5);
  const shown = addRes.filter(r => store(r.sid).on !== false).slice(0, 6);
  el.innerHTML = `<div class="card addres">
    ${mine.length ? `<div class="mute sm-h">Tus productos</div>${mine.map(p => `<button class="ghost item tleft" style="width:100%" data-act="addListPid" data-pid="${esc(p.id)}">${pimg(p)}<span class="grow"><span class="name">${esc(p.name)}</span><br><span class="mute">${esc([p.brand, sizeTxt(p)].filter(Boolean).join(' · '))}</span></span><span class="plus" aria-hidden="true">+</span></button>`).join('')}` : ''}
    ${online() && CL.searchStores ? `<div class="mute sm-h">En las tiendas</div>${shown.length ? shown.map(r => `<button class="ghost item tleft" style="width:100%" data-act="addListStore" data-i="${addRes.indexOf(r)}">${pimg({img: r.img, cat: r.cat, ean: r.ean}, 'thumb')}<span class="grow"><span class="name">${esc(r.name)}</span><br><span class="mute">${dot(r.sid)} ${esc(store(r.sid).name)}${r.brand ? ' · ' + esc(r.brand) : ''} · <b>${eur(r.price)}</b></span></span><span class="plus" aria-hidden="true">+</span></button>`).join('')
      : `<p class="mute" style="margin:6px 0">${addBusy || q.length < 3 ? (q.length < 3 ? 'Escribe un poco más…' : 'Buscando…') : 'Nada en Mercadona, Consum, Dia, Lidl ni Aldi.'}</p>`}` : ''}
    <button class="ghost item tleft" style="width:100%" data-act="addListNew"><span class="thumb ph">${catArt(guessListCat(q))}</span><span class="grow">Añadir «<b>${esc(q)}</b>» como producto nuevo<br><span class="mute">Sin precios todavía: luego puedes vincularlo con las tiendas</span></span><span class="plus" aria-hidden="true">+</span></button>
  </div>`;
}
async function addListSearch() {
  const q = addQ(), seq = ++addSeq;
  if (q.length < 3 || !online() || !CL.searchStores) return addListPanel();
  addBusy = true; addListPanel();
  try { const r = await CL.searchStores(q); if (seq === addSeq) addRes = r; } catch (e) { if (seq === addSeq) addRes = []; }
  if (seq !== addSeq) return;
  addBusy = false; addListPanel();
}
// Categoría de un producto nuevo: la más repetida entre lo que encuentran las tiendas con ese nombre.
function guessListCat(q) {
  const n = {}; addRes.forEach(r => { if (CAT_NAMES.includes(r.cat)) n[r.cat] = (n[r.cat] || 0) + 1; });
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Otros';
}
function addListDone(pid, qty) {
  addToList(pid, qty); addRes = []; addSeq++;
  const n = $('#addListName'); if (n) n.value = '';
  render(); $('#addListName')?.focus();
}
function addListNew(name, qty) {
  if (!name) return;
  const p = {id: uid(), name: name.charAt(0).toUpperCase() + name.slice(1), brand: '', cat: guessListCat(name), amount: 1, unit: 'ud', ean: '', img: ''};
  S.products.push(p); sync.prod(p); imgFor([p.id]);
  addListDone(p.id, qty);
  autoLink(p.id);
}
// Desde el catálogo de una tienda: si ya tienes ese producto (vinculado o con el mismo código de barras), se usa ese;
// si no, se crea con su foto, categoría y precio, ya vinculado para que el precio se actualice solo.
function addFromStore(r, qty) {
  let pid = (S.links || []).find(l => l.sid === r.sid && l.ext_id === r.ext_id && prod(l.pid))?.pid || (validEan(r.ean) && findByEan(r.ean)?.id);
  if (!pid) { const p = storeRowProduct(r); S.products.push(p); sync.prod(p); pid = p.id; if (!p.img) imgFor([pid]); }
  linkStore(pid, r, true);
  addListDone(pid, qty);
  autoLink(pid);
}
/* ---------- Vincular solo con las otras tiendas online ----------
   Para que la lista compare precios en todas, se busca el mismo producto en Mercadona, Consum y Dia y se vincula si el
   nombre coincide de verdad (mismas palabras importantes), es de la misma categoría y el formato es comparable. Ante la
   duda no se vincula: siempre se puede hacer a mano desde el producto. */
const MATCH_STOP = new Set('de del la el los las con sin y en al a para pieza piezas aprox aproximado aproximada peso paquete bandeja bolsa malla unidad unidades uds granel kg gr grs gramos ml cl litro litros pack brik botella lata tarro bote'.split(' '));
const VARIANTS = [/\bzero\b|sin azucar|0 ?% azucar/, /\blight\b|\b0 ?%/, /desnatad/, /semidesnatad/, /sin lactosa/, /sin gluten/, /integral/, /\beco(logic[oa])?\b|\bbio\b/, /sin sal\b/, /descafeinad/, /sin alcohol|\b0 ?0\b/];
const mWords = x => [...new Set(norm(x).replace(/\b\d+([.,]\d+)?\b/g, ' ').split(' ').filter(w => w.length > 2 && !MATCH_STOP.has(w)).map(w => w.replace(/(es|s)$/, '')))];
function matchScore(p, r) {
  if (p.cat !== 'Otros' && CAT_NAMES.includes(r.cat) && r.cat !== p.cat) return 0;
  const [pq, pu] = base(p.amount, p.unit), [rq, ru] = base(r.amount, r.unit);
  const piece = pu === 'ud' && ru === 'kg' && rq <= 2 && /^(Frutas y verduras|Carne y pescado)$/.test(p.cat);   // pieza vendida a peso
  if (pu !== ru && !piece) return 0;
  if (pu === ru && priceMode(p) !== 'kg' && (rq / pq > 1.6 || rq / pq < 0.6)) return 0;   // envases muy distintos
  // Variantes que tienen que coincidir: una Zero no es la normal, ni la desnatada la entera.
  const np = norm(p.name), nr = norm(r.name);
  if (VARIANTS.some(re => re.test(np) !== re.test(nr))) return 0;
  // La marca no cuenta como palabra del nombre (Hacendado, Consum… se comparan entre marcas).
  const brands = new Set([...mWords(p.brand || ''), ...mWords(r.brand || ''), 'hacendado', 'consum', 'dia', 'deliplu', 'bosque', 'verde']);
  const a = mWords(p.name).filter(w => !brands.has(w)), b = mWords(r.name).filter(w => !brands.has(w));
  if (!a.length || !b.length) return 0;
  const inter = a.filter(w => b.includes(w)).length;
  return inter / new Set([...a, ...b]).size;
}
let autoQueue = Promise.resolve();
function autoLink(pid, quiet) {
  autoQueue = autoQueue.then(() => autoLinkNow(pid, quiet)).catch(() => {});
  return autoQueue;
}
async function autoLinkNow(pid, quiet) {
  const p = prod(pid); if (!p || !online() || !CL.searchStores) return 0;
  const tried = (S.autoTried ||= {}), q = mWords(p.name).slice(0, 3).join(' ');
  if (!q) return 0;
  const done = [];
  for (const sid of ONLINE_STORES) {
    if (store(sid).on === false || linkOf(pid, sid)) continue;
    const k = pid + '|' + sid;
    if (quiet && tried[k] && daysOld(tried[k]) < 7) continue;
    tried[k] = today();
    let rows = [];
    try { rows = await CL.searchStores(q, sid); } catch (e) { continue; }
    const best = rows.map(r => ({r, sc: matchScore(p, r)})).filter(x => x.sc >= 0.6).sort((a, b) => b.sc - a.sc || (a.r.ref_price ?? 1e9) - (b.r.ref_price ?? 1e9))[0];
    if (best && !linkOf(pid, sid)) { linkStore(pid, best.r, true); done.push(store(sid).name); }
  }
  save();
  if (done.length) { if (!quiet) toast(`${p.name}: precio también en ${done.join(' y ')}`); softRender(); }
  return done.length;
}
// Repinta sin molestar: si estás escribiendo en un campo o hay una ventana abierta, espera a que termines.
let renderLater = false;
const busyTyping = () => $('#dlg').open || document.activeElement?.matches?.('input, textarea, select');
function softRender() { if (busyTyping()) renderLater = true; else render(); }
document.addEventListener('focusout', () => setTimeout(() => { if (renderLater && !busyTyping()) { renderLater = false; render(); } }, 300));
// Al abrir la lista: lo que no tiene precio en alguna tienda online se intenta vincular (una vez por semana).
let autoListRun = false;
function autoLinkList() {
  if (autoListRun || !online()) return;
  autoListRun = true;
  L().forEach(i => autoLink(i.pid, true));
}
function addToList(pid, qty = 1) {
  const it = L().find(i => i.pid === pid);
  if (it) it.qty += qty; else L().push({pid, qty, done:false});
  sync.item(L().find(i => i.pid === pid)); save(); toast(`Añadido a la lista de ${me().name}`);
}
function confirmTwice(b, txt) { if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = txt; return false; }
document.addEventListener('click', e => {
  const t = e.target.closest('nav.tabs button');
  if (t) { tab = t.dataset.tab; render(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, pid = b.dataset.pid, id = b.dataset.id;
  if (a === 'close') return closeDlg();
  if (a === 'user') return needLogin() ? render() : online() ? accountDlg() : userDlg();
  if (a === 'premium') return premiumDlg();
  if (a === 'offline') { S.offline = true; save(); return render(); }
  if (a === 'login') { S.offline = false; save(); closeDlg(); return render(); }
  if (a === 'authSwitch') { authMode = authMode === 'up' ? 'in' : 'up'; return render(); }
  if (a === 'forgot') {
    const em = $('#aEmail').value.trim(); if (!em) return ($('#authMsg').textContent = 'Escribe tu email arriba y vuelve a pulsar.');
    CL.resetPassword(em).then(() => $('#authMsg').textContent = 'Te he enviado un email para cambiar la contraseña.', er => $('#authMsg').textContent = er.message);
    return;
  }
  if (a === 'logout') { if (!confirmTwice(b, '¿Cerrar sesión? Pulsa otra vez')) return; CL.signOut().finally(() => { S = blank(); save(); closeDlg(); render(); }); return; }
  if (a === 'refresh') { closeDlg(); booting = true; render(); pullNow().finally(() => { booting = false; render(); toast('Datos actualizados'); }); return; }
  if (a === 'uploadLocal') { b.disabled = true; b.textContent = 'Subiendo…'; return uploadLocal(); }
  if (a === 'pickUser') { S.cur = id; save(); closeDlg(); render(); return toast(`Hola, ${me().name}`); }
  if (a === 'toggle') { const it = L().find(i => i.pid === pid); it.done = b.checked; sync.item(it); save(); return render(); }
  if (a === 'qty') { const it = L().find(i => i.pid === pid); it.qty = Math.max(0, it.qty + +b.dataset.d); if (!it.qty) { S.lists[S.cur] = L().filter(i => i !== it); sync.delItem(pid); } else sync.item(it); save(); return render(); }
  if (a === 'clearDone') { L().filter(i => i.done).forEach(i => sync.delItem(i.pid)); S.lists[S.cur] = L().filter(i => !i.done); save(); return render(); }
  if (a === 'clearList') { if (!confirmTwice(b, '¿Seguro? Pulsa otra vez')) return; L().forEach(i => sync.delItem(i.pid)); S.lists[S.cur] = []; save(); return render(); }
  if (a === 'cat') { catFilter = b.dataset.c; return render(); }
  if (a === 'newProd') { afterSave = null; return openDlg(prodForm()); }
  if (a === 'openProd') return prodDetail(pid);
  if (a === 'watch') { const on = !W()[pid]; setWatch(pid, on); toast(on ? 'Te avisaré cuando baje de precio' : 'Ya no vigilo este producto'); prodDetail(pid); return render(); }
  if (a === 'alertCfg') return alertCfgDlg();
  if (a === 'allAlerts') return allAlertsDlg();
  if (a === 'allShrinks') return allShrinksDlg();
  if (a === 'offDet') { const r = offShown[+b.dataset.i]; if (r) offerDetail(r); return; }
  if (a === 'offDetRow') { const r = offDet.list?.[+b.dataset.i]; if (r) offerDetail(r); return; }
  if (a === 'offEdit') { if (offDet.r) { storeCtx = null; pickStore(offDet.r); } return; }
  if (a === 'offPick') { const r = offShown[+b.dataset.i]; if (r) { storeCtx = null; pickStore(r); } return; }
  if (a === 'offRetry') { offErr = ''; render(); return; }
  if (a === 'offMore') { OFF.limit += 48; $('#offList').innerHTML = offList(); return; }
  if (a === 'offMine') { OFF.mine = !OFF.mine; OFF.limit = 48; return render(); }
  if (a === 'offSid') { OFF.sid = b.dataset.v; OFF.limit = 48; return render(); }
  if (a === 'offCat') { OFF.cat = b.dataset.v; OFF.limit = 48; return render(); }
  if (a === 'notifyOn') return enableNotify();
  if (a === 'notifyOff') { ACFG().notify = false; save(); return alertCfgDlg(); }
  if (a === 'listCompare') return listCompareDlg();
  if (a === 'compare' || a === 'cmpSid') { const sc = $('#dlg').open ? $('#dlg').scrollTop : 0; compareDlg(b.dataset.sid); if (a === 'cmpSid') $('#dlg').scrollTop = sc; return; }
  if (a === 'dashRange') { dashRange = b.dataset.r; return render(); }
  if (a === 'goTab') { tab = b.dataset.tab; render(); return scrollTo(0, 0); }
  if (a === 'editProd') { afterSave = null; return openDlg(prodForm(prod(pid))); }
  if (a === 'noPhoto') { $('#fImg').value = ''; $('#fPrev').innerHTML = `<span class="pic big ph">${catArt($('#fCat').value)}</span>`; return; }
  if (a === 'addListPid') return addListDone(pid, Math.max(1, +$('#addListQty')?.value || 1));
  if (a === 'addListStore') { const r = addRes[+b.dataset.i]; return r && addFromStore(r, Math.max(1, +$('#addListQty')?.value || 1)); }
  if (a === 'addListNew') return addListNew($('#addListName').value.trim(), Math.max(1, +$('#addListQty')?.value || 1));
  if (a === 'addList') { if (!L().some(i => i.pid === pid)) addToList(pid); if ($('#dlg').open) prodDetail(pid); return render(); }
  if (a === 'delProd') {
    if (!confirmTwice(b, '¿Borrar? Pulsa otra vez')) return;
    S.products = S.products.filter(p => p.id !== pid); S.prices = S.prices.filter(x => x.pid !== pid);
    for (const k in S.lists) S.lists[k] = S.lists[k].filter(i => i.pid !== pid);
    sync.delProd(pid); save(); closeDlg(); toast('Producto borrado'); return render();
  }
  if (a === 'pickStoreP') { const r = pStore.rows[+b.dataset.i]; if (r) offerDetail(r); return; }
  if (a === 'storeToList') {
    const r = pStore.rows[+b.dataset.i]; if (!r) return;
    const own = ownedRow(r);
    if (own && L().some(x => x.pid === own)) return toast('Ya está en tu lista');
    addFromStore(r, 1); toast('Añadido a la lista'); return;
  }
  if (a === 'histRange') { histRange = b.dataset.r; const sc = $('#dlg').scrollTop; prodDetail(pid); $('#dlg').scrollTop = sc; return; }
  if (a === 'reportPrice') return reportDlg(id, pid);
  if (a === 'unreport') {
    const mine = myReports().filter(r => r.price_id === id);
    S.reports = (S.reports || []).filter(r => !mine.includes(r));
    if (online()) mine.forEach(r => CL.del('price_reports', {id: r.id}));
    refreshHidden(); save(); toast('Aviso quitado: el precio vuelve a contar'); prodDetail(pid); return render();
  }
  if (a === 'repOk') {
    // Administrador: el precio es correcto → se cierran todos sus avisos.
    (S.reports || []).filter(r => r.price_id === id).forEach(r => { r.status = 'ok'; if (online()) CL.upd('price_reports', {status: 'ok'}, {id: r.id}); });
    S.reports = S.reports.filter(r => r.status === 'open'); delete (S.reportCounts || {})[id];
    refreshHidden(); save(); toast('Marcado como correcto'); return render();
  }
  if (a === 'repDel') {
    S.prices = S.prices.filter(x => x.id !== id); sync.delPrice(id);
    S.reports = (S.reports || []).filter(r => r.price_id !== id); delete (S.reportCounts || {})[id];
    refreshHidden(); save(); toast('Precio borrado'); return render();
  }
  if (a === 'delPrice') { S.prices = S.prices.filter(x => x.id !== id); sync.delPrice(id); save(); prodDetail(pid); return render(); }
  if (a === 'scanFind') return scan(code => handleEan(code, 'find'));
  if (a === 'storeFind') return storeDlg({});
  if (a === 'linkStore') return storeDlg({pid, sid: b.dataset.sid});
  if (a === 'pickStore') { const r = storeRes[+b.dataset.i]; return r && pickStore(r); }
  if (a === 'unlinkStore') {
    const sid = b.dataset.sid;
    S.links = (S.links || []).filter(l => !(l.pid === pid && l.sid === sid));
    if (online()) CL.del('product_links', {pid, sid});
    save(); toast('Vínculo quitado'); return prodDetail(pid);
  }
  if (a === 'scanForm') return scan(code => { $('#fEan').value = code; lookupInForm(code); });
  if (a === 'scanShop') return scan(code => handleEan(code, 'shop'));
  if (a === 'searchShop') return openDlg(`<div class="hd"><h2>Elegir producto</h2>${X}</div><input id="shopQ" type="search" placeholder="Buscar…"><div id="shopRes" class="card" style="margin-top:10px">${shopResults('')}</div>`);
  if (a === 'pickShop') return shopPrice(pid);
  if (a === 'pasteTicket') return openDlg(`<div class="hd"><h2>Pegar texto del ticket</h2>${X}</div>
    <p class="mute" style="margin-top:0">Gratis y sin clave. En Android usa <b>Google Lens</b> sobre la foto del ticket y pulsa "Copiar texto"; en iPhone, mantén pulsado el texto de la foto. También sirve el texto del ticket digital.</p>
    <textarea id="ticketText" placeholder="LECHE ENTERA 1L      0,99&#10;2 HUEVOS L 12U      5,90&#10;PLATANO&#10;1,234 kg x 2,59 €/kg 3,20"></textarea>
    <button class="pri" data-act="parseText" style="width:100%;margin-top:10px">Leer ticket</button>`);
  if (a === 'parseText') { const d = parseTicketText($('#ticketText').value); if (!d.lines.length) return toast('No encontré líneas con precio'); return reviewTicket(d); }
  if (a === 'saveTicket') return saveDraft();
  if (a === 'openTicket') return ticketDetail(id);
  if (a === 'ticketToList') { const t = S.tickets.find(x => x.id === id); t.lines.forEach(l => { if (prod(l.pid) && !L().some(i => i.pid === l.pid)) { const it = {pid: l.pid, qty: Math.max(1, Math.round(l.qty)), done: false}; L().push(it); sync.item(it); } }); save(); closeDlg(); tab = 'lista'; render(); return toast('Ticket copiado a tu lista'); }
  if (a === 'delTicket') { if (!confirmTwice(b, '¿Borrar ticket? Pulsa otra vez')) return; S.tickets = S.tickets.filter(x => x.id !== id); sync.delTicket(id); save(); closeDlg(); return render(); }
  if (a === 'delUser') {
    if (!confirmTwice(b, '¿Seguro?')) return;
    S.users = S.users.filter(u => u.id !== id); delete S.lists[id]; S.tickets = S.tickets.filter(t => t.uid !== id);
    if (S.cur === id) S.cur = S.users[0].id; save(); return render();
  }
  if (a === 'export') {
    const txt = JSON.stringify({...S, cfg: {...S.cfg, key: ''}}), box = $('#exportBox');
    box.hidden = false; box.value = txt;
    try { const u = URL.createObjectURL(new Blob([txt], {type:'application/json'})); const l = document.createElement('a'); l.href = u; l.download = `supercompara-${today()}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); } catch (er) {}
    try { navigator.clipboard.writeText(txt).then(() => toast('Copia descargada y copiada'), () => toast('Copia lista abajo')); } catch (er) {}
    return;
  }
  if (a === 'clearSample') { const k = blank(); S = {...k, stores: S.stores, home: S.home, users: S.users, cur: S.cur, lists: Object.fromEntries(S.users.map(u => [u.id, []])), cfg: S.cfg}; save(); toast('Datos de ejemplo borrados'); return render(); }
  if (a === 'resetAll') { if (!confirmTwice(b, '¿Borrar TODO? Pulsa otra vez')) return; S = blank(); save(); toast('Todo borrado'); return render(); }
});
function shopResults(q) {
  q = q.toLowerCase();
  const r = S.products.filter(p => !q || p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q)).slice(0, 40);
  return r.length ? r.map(p => `<button class="ghost item tleft" style="width:100%" data-act="pickShop" data-pid="${esc(p.id)}">${pimg(p)}<span class="grow name">${esc(p.name)}</span><span class="mute">${esc(sizeTxt(p))}</span></button>`).join('') : '<p class="empty">Sin resultados</p>';
}

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'authForm') {
    const em = $('#aEmail').value.trim(), pw = $('#aPass').value, m = $('#authMsg'), btn = f.querySelector('button.pri');
    btn.disabled = true; m.textContent = authMode === 'up' ? 'Creando tu cuenta…' : 'Entrando…';
    const es = er => /invalid login/i.test(er.message) ? 'Email o contraseña incorrectos.' : /not confirmed/i.test(er.message) ? 'Confirma tu email: revisa tu correo (y la carpeta de spam).' : /already registered/i.test(er.message) ? 'Ya existe una cuenta con ese email.' : er.message;
    (authMode === 'up' ? CL.signUp(em, pw, $('#aName').value.trim()) : CL.signIn(em, pw))
      .then(d => { if (authMode === 'up' && !d.session) { m.textContent = 'Te he enviado un email para confirmar la cuenta. Ábrelo y vuelve aquí.'; authMode = 'in'; } else return afterLogin(); })
      .catch(er => { m.textContent = es(er); }).finally(() => { btn.disabled = false; });
    return;
  }
  if (f.id === 'newPass') { CL.updatePassword($('#np').value).then(() => { closeDlg(); toast('Contraseña cambiada'); }, er => toast(er.message)); return; }
  if (f.id === 'reportForm') {
    const e = S.prices.find(x => x.id === f.dataset.id); if (!e) return closeDlg();
    const reason = (f.querySelector('input[name=why]:checked')?.value || 'Otro') + (($('#repNote').value || '').trim() ? ': ' + $('#repNote').value.trim() : '');
    const r = {id: uid(), price_id: e.id, pid: e.pid, sid: e.sid, reason: reason.slice(0, 200), status: 'open', user_id: online() ? CL.user.id : S.cur, created_at: new Date().toISOString()};
    (S.reports ||= []).push(r);
    if (online()) CL.put('price_reports', {id: r.id, price_id: r.price_id, pid: r.pid, sid: r.sid, reason: r.reason, user_id: r.user_id});
    refreshHidden(); save(); toast('Gracias. Ese precio ya no cuenta al comparar'); prodDetail(e.pid); return render();
  }
  if (f.id === 'addList') {
    const name = $('#addListName').value.trim(), qty = Math.max(1, +$('#addListQty').value || 1);
    if (!name) return;
    const p = S.products.find(x => x.name.toLowerCase() === name.toLowerCase());
    return p ? addListDone(p.id, qty) : addListNew(name, qty);
  }
  if (f.id === 'prodForm') {
    const data = {name: $('#fName').value.trim(), brand: $('#fBrand').value.trim(), cat: $('#fCat').value, amount: +$('#fAmt').value || 1, unit: $('#fUnit').value, ean: $('#fEan').value.replace(/\D/g, ''), img: $('#fImg').value};
    if (!data.name) return;
    let pid = f.dataset.pid;
    if (pid) Object.assign(prod(pid), data); else { pid = uid(); S.products.push({id: pid, ...data}); }
    syncPhoto(prod(pid)); save(); render(); toast('Producto guardado');
    if (!f.dataset.pid && !data.img) imgFor([pid]);
    const cb = afterSave; afterSave = null;
    return cb ? cb(pid) : prodDetail(pid);
  }
  if (f.id === 'priceForm') {
    const price = num($('#pPrice').value);
    if (!(price > 0)) return;
    const pid = f.dataset.pid, sid = $('#pStore').value;
    const e = {id: uid(), pid, sid, price, amount: +$('#pAmt').value || 1, unit: $('#pUnit').value, brand: $('#pBrand').value.trim(), ean: f.dataset.ean || '', date: $('#pDate').value || today(), offer: $('#pOffer').value.trim()};
    S.prices.push(e); sync.price(e); save(); toast(`Precio guardado en ${store(sid).name}`);
    if (f.dataset.shop) { closeDlg(); render(); return; }
    prodDetail(pid); return render();
  }
  if (f.id === 'watchForm') { const t = num($('#wT').value); setWatch(f.dataset.pid, true, t); toast(t > 0 ? `Te aviso cuando cueste ${eur(t)} o menos` : 'Precio objetivo quitado'); prodDetail(f.dataset.pid); return render(); }
  if (f.id === 'addStore') {
    const name = $('#newStore').value.trim(); if (!name) return;
    S.stores.push({id: uid(), name, color: `hsl(${Math.floor(Math.random()*360)} 60% 45%)`, on: true}); save(); return render();
  }
  if (f.id === 'addUser') {
    const name = $('#newUser').value.trim(); if (!name) return;
    const u = {id: uid(), name}; S.users.push(u); S.lists[u.id] = []; S.cur = u.id; save();
    if ($('#dlg').open) closeDlg(); render(); return toast(`Persona añadida: ${name}`);
  }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'home') { S.home = t.value; sync.profile(); save(); toast('Súper habitual guardado'); }
  if (t.id === 'cp') { S.cfg.cp = t.value.replace(/\D/g, '').slice(0, 5); sync.profile(); save(); }
  if (t.id === 'myName') { me().name = t.value.trim() || me().name; sync.profile(); save(); render(); }
  if (t.id === 'apiKey') { S.cfg.key = t.value.trim(); save(); toast(S.cfg.key ? `Clave de ${AI_NAME[aiKind(S.cfg.key)]} guardada` : 'Clave borrada'); render(); }
  if (t.id === 'model') { S.cfg.model = t.value.trim(); save(); render(); }
  if (t.id === 'lcA' || t.id === 'lcB') { if (t.id === 'lcA') lcA = t.value; else lcB = t.value; if (lcA === lcB) { const other = optimize().singles.map(x => x.sids[0]).find(x => x !== t.value); if (t.id === 'lcA') lcB = other; else lcA = other; } listCompareDlg(); return; }
  if (t.id === 'offSort') { OFF.sort = t.value; OFF.limit = 48; $('#offList').innerHTML = offList(); }
  if (t.id === 'acAuto') { ACFG().auto = t.checked; save(); render(); }
  if (t.id === 'acMin') { ACFG().min = +t.value; save(); render(); }
  if (t.id === 'shopStore') { shopStore = t.value; render(); }
  if (t.dataset.act === 'storeOn') { store(t.dataset.sid).on = t.checked; save(); render(); }
  if (t.id === 'scanFile' && t.files[0]) decodeImage(t.files[0]);
  if (t.id === 'ticketFile' && t.files.length) { handleTicketFiles(t.files); t.value = ''; }
  if (t.id === 'fEan' && t.value.length >= 8) lookupInForm(t.value.replace(/\D/g, ''));
  if (t.id === 'fCat' && !$('#fImg').value) $('#fPrev').innerHTML = `<span class="pic big ph">${catArt(t.value)}</span>`;
  if (t.id === 'fPhoto' && t.files[0]) {
    try { const url = await shrink(t.files[0], 320, .78); $('#fImg').value = url; $('#fPrev').innerHTML = `<img class="pic big" src="${url}" alt="">`; }
    catch (er) { toast('No pude leer esa imagen'); }
  }
  if (t.dataset.rk != null && draft) {
    const l = draft.lines[+t.dataset.rk];
    l[t.dataset.f] = t.value;
    if (t.dataset.f === 'pid') { const n = t.parentElement.querySelector('[data-f=name]'); if (n) n.hidden = !!t.value; }
  }
  if (t.id === 'rStore' && draft) draft.sid = t.value;
  if (t.id === 'rDate' && draft) draft.date = t.value;
  if (t.id === 'importFile' && t.files[0]) {
    t.files[0].text().then(txt => { const d = JSON.parse(txt); if (!(d.v === 1 || d.v === 2) || !Array.isArray(d.products)) throw 0; const key = S.cfg.key; S = migrate(d); S.cfg.key = S.cfg.key || key; save(); render(); toast('Datos importados'); })
      .catch(() => toast('Ese archivo no es una copia válida'));
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }
  if (e.target.id === 'offQ') { OFF.q = e.target.value; OFF.limit = 48; clearTimeout(offTimer); offTimer = setTimeout(() => { const l = $('#offList'); if (l) l.innerHTML = offList(); }, 200); }
  if (e.target.id === 'addListName') { clearTimeout(addTimer); addRes = []; addListPanel(); addTimer = setTimeout(addListSearch, 300); }
  if (e.target.id === 'shopQ') $('#shopRes').innerHTML = shopResults(e.target.value);
  if (e.target.id === 'storeQ') { clearTimeout(storeTimer); storeTimer = setTimeout(runStoreSearch, 350); }
});
$('#scanClose').addEventListener('click', () => { stopScan(); $('#scanDlg').close(); });
$('#scanDlg').addEventListener('close', stopScan);
$('#scanOk').addEventListener('click', () => gotCode($('#scanManual').value));
$('#scanManual').addEventListener('keydown', e => { if (e.key === 'Enter') gotCode(e.target.value); });

boot();
try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => r.update()).catch(() => {}); } catch (e) {}
// Si llega una versión nueva mientras la app está abierta, se recarga sola (una vez).
try { if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!sessionStorage.getItem('sc.reloaded')) { sessionStorage.setItem('sc.reloaded', '1'); location.reload(); } }); } catch (e) {}
}
