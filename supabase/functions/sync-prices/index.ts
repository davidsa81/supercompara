// SuperCompara · función "sync-prices" (Supabase Edge Function)
// Cada noche recorre las tiendas online de Mercadona (precios del almacén de tu código postal), Consum y Dia, y las
// ofertas de la semana de Lidl y Aldi (sus webs no tienen el catálogo completo con precios),
// guarda su catálogo en "store_products" y pasa los precios a los productos de la app vinculados.
// La lanza la base de datos (precios-automaticos.sql): avanza un trozo cada vez y se vuelve a lanzar hasta acabar.
//
// Al desplegarla: desactiva "Verify JWT" (la protege su propia clave secreta, guardada en la base de datos).
// Secretos opcionales (Edge Functions → Secrets):
//   SYNC_POSTAL_CODE   código postal para Mercadona (por defecto 30510)
//   SYNC_STORES        tiendas a recorrer, separadas por comas (por defecto mercadona,consum,dia,lidl,aldi)
//   SYNC_LIDL_PROVINCE provincia para los precios de Lidl, que cambian por zonas (por defecto Murcia)
//   SYNC_EAN_PER_DAY   fichas de Mercadona a consultar por noche para conocer su código de barras (por defecto 600)
// Sin librerías externas: solo llamadas web (fetch).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const RUN_BUDGET_MS = 90_000;  // trabajo por llamada (Supabase corta a los 150 s)
const PAUSE_MS = 150;          // pausa entre peticiones a cada tienda, para no saturarlas
const UA = "Mozilla/5.0 (compatible; SuperCompara/0.5; precios para uso personal)";

// ---------- Utilidades ----------
export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (x: unknown) => { const n = typeof x === "string" ? parseFloat(x.trim().replace(",", ".")) : Number(x); return Number.isFinite(n) ? n : 0; };

// Unidad de referencia de cada tienda → [unidad de la app, factor]. "100 ml" son 0,1 L; una docena, 12 ud.
export function refUnit(label: string): [string, number] {
  const l = norm(label).replace(/\.$/, "");
  if (/^(1 )?(kg|kilo)/.test(l)) return ["kg", 1];
  if (/^100 ?(g|gr)/.test(l)) return ["kg", 0.1];
  if (/^(1 )?(l|litro)$/.test(l)) return ["l", 1];
  if (/^100 ?ml/.test(l)) return ["l", 0.1];
  if (/^(1 )?(dc|dz|docena)/.test(l)) return ["ud", 12];
  return ["ud", 1];
}

// Categoría de la app a partir del nombre de la categoría de la tienda (y del producto si hace falta).
// Secciones de Mercadona → categoría de la app (más fiable que adivinar por palabras).
const MC_TOP: Record<string, string> = {
  "Aceite, especias y salsas": "Despensa", "Agua y refrescos": "Bebidas", "Aperitivos": "Despensa",
  "Arroz, legumbres y pasta": "Despensa", "Azúcar, caramelos y chocolate": "Despensa", "Bebé": "Bebé y mascotas",
  "Bodega": "Bebidas", "Cacao, café e infusiones": "Despensa", "Carne": "Carne y pescado", "Cereales y galletas": "Despensa",
  "Congelados": "Congelados", "Conservas, caldos y cremas": "Despensa", "Cuidado del cabello": "Higiene",
  "Cuidado facial y corporal": "Higiene", "Fitoterapia y parafarmacia": "Higiene", "Fruta y verdura": "Frutas y verduras",
  "Huevos, leche y mantequilla": "Lácteos y huevos", "Limpieza y hogar": "Limpieza", "Maquillaje": "Higiene",
  "Marisco y pescado": "Carne y pescado", "Mascotas": "Bebé y mascotas", "Panadería y pastelería": "Panadería",
  "Pizzas y platos preparados": "Otros", "Postres y yogures": "Lácteos y huevos", "Zumos": "Bebidas",
};
const CAT_RULES: [RegExp, string][] = [
  [/\bbebe|pañal|toallita|mascota|perro|gato|infantil|potito/, "Bebé y mascotas"],
  [/higiene|cuidado|facial|corporal|cabello|maquillaje|perfum|colonia|parafarmacia|fitoterapia|afeitado|bucal|dental|dient|cepillo|desodorante|champ|\bgel\b|compresa|tampon|pañuelo|crema|jabon de manos|dentifric|\blaca\b|labial|maquinilla|cuchilla|contorno|tinte|coloracion|antiarrugas|serum|mascarilla|esmalte|algodon|bastoncillo/, "Higiene"],
  [/limpieza|hogar|detergente|suavizante|lejia|friegasuelos|papel higienico|papel de cocina|servilleta|droguer|lavavajillas|insecticida|bolsas de basura|estropajo|antical|limpion|ambientador|quitamanchas/, "Limpieza"],
  [/congelad|helad/, "Congelados"],
  [/pan de hamburguesa|pan hot dog|pan de burger|tortillas? de trigo|\bwrap/, "Panadería"],
  [/zumo|nectar|smoothie|sidra/, "Bebidas"],
  [/frit[oa]s?\b|salsa|conserva|tarro|ketchup|mayonesa|tortita|pure\b|gazpacho|crema de|\bcaldos?\b|pastillas de caldo/, "Despensa"],
  [/fruta|verdura|hortaliza|ensalada|lechuga|patata|cebolla|tomate|zanahoria|raic|setas|platano|banana|manzana|naranja|limon|uva\b|pera\b|melon|sandia|berenjena|calabac|calabaza|pimiento|pepino|\bajos?\b|puerro|brocoli|coliflor|\bcol\b|repollo|judia verde|esparrago|alcachofa|champi|espinaca|acelga|apio|rabano|nabo|boniato|fresa|kiwi|mango|pina\b|aguacate|melocoton|nectarina|ciruela|cereza|mandarina|pomelo|granada|caqui|higo|chirimoya|frambuesa|arandano/, "Frutas y verduras"],
  [/carne|pescado|marisco|charcuter|embutido|pollo|cerdo|vacuno|ternera|cordero|jamon|aves|salchicha|chorizo|bacon|panceta|atun fresco|salmon|merluza|fuet|espetec|longaniza|salchichon|sobrasada|lomo|pavo|morcilla|butifarra|mortadela|cecina|picada|burger (de |mixta)|pelota de cocido|para cocido|gamba|langostino|calamar|sepia|dorada|lubina|bacalao/, "Carne y pescado"],
  [/leche|lacteo|yogur|queso|huevo|mantequilla|postre|nata|kefir|batido/, "Lácteos y huevos"],
  [/\bpan\b|panes|panader|boller|pasteler|galleta|tostada|bizcocho|magdalena|croissant|tortillas? de trigo|wrap|picos|colines|regaña|fartons?|ensaimada|donut/, "Panadería"],
  [/agua|refresco|zumo|bodega|vino|cerveza|licor|cafe|infusi|cacao|bebida|tonica|gaseosa|\bcola\b|isotonic|energetic|sidra|cava|ginebra|\bron\b|whisky|vodka|brandy|vermut|bitter|anis|tequila|centenario|mosto|kombucha|horchata|\bte\b|\bte verde/, "Bebidas"],
  [/aceite|especia|salsa|arroz|pasta|legumbre|conserva|cereal|azucar|harina|caldo|sopa|aperitivo|snack|patatas fritas|chocolate|dulce|mermelada|despensa|frutos secos|miel|vinagre|sal\b|escabeche|sardinillas|berberecho|atun (claro|en )|bonito del norte|anchoas|nuez|nueces|almendra|cacahuete|pistacho|habas|garbanzo|lenteja|alubia|judia|maiz|aceituna|pepinillo|tomate triturado|levadura|cereales|bombones|kit ?kat|kinder|huesitos|chocolatina|turron|mostaza|chicle|caramelo|golosina|gominola|barrita|gelatina/, "Despensa"],
];
export function guessCat(...texts: string[]) {
  // Lo que está en una sección de helados es congelado aunque la subsección se llame "Bombones".
  if (texts.slice(0, -1).some(t => /helad/.test(norm(t || "")))) return "Congelados";
  for (const t of texts) {
    const n = norm(t || "");
    if (!n) continue;
    for (const [re, c] of CAT_RULES) if (re.test(n)) return c;
  }
  return "Otros";
}

// Tamaño escrito en el nombre ("250 Gr", "1 L", "33 cl", "pack 12 x 33 cl") → [cantidad, kg|l]. Las tiendas redondean
// el precio por kg/L, así que el tamaño calculado sale aproximado (4,857 L en vez de 5 L): si el nombre lo dice, manda el nombre.
export function sizeFromName(name: string): [number, string] | null {
  const n = norm(name).replace(/(\d),(\d)/g, "$1.$2");
  const m = n.match(/(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(kg|kilos?|grs?|g|gramos|l|lt|litros?|ml|cl)\b/);
  if (!m) return null;
  const k = m[1] ? +m[1] : 1, v = +m[2], u = m[3];
  const [amount, unit] = /^k/.test(u) ? [v, "kg"] : /^g/.test(u) ? [v / 1000, "kg"] : u === "ml" ? [v / 1000, "l"] : u === "cl" ? [v / 100, "l"] : [v, "l"];
  return amount > 0 ? [r3(amount * k), unit] : null;
}
function fixSize(name: string, amount: number, unit: string): number {
  if (unit === "ud") {
    // "25 Lv", "40 cápsulas", "6 unidades": si el nombre lo dice, manda el nombre; si no, se redondea (45,364 → 45).
    const m = norm(name).match(/(\d+)\s*(lv|lavados|uds?|unidades|dosis|capsulas|rollos|bolsitas)\b/);
    if (m && Math.abs(+m[1] - amount) / amount < 0.25) return +m[1];
    return amount > 1.5 ? Math.round(amount) : amount;
  }
  const s = sizeFromName(name);
  return s && s[1] === unit && Math.abs(s[0] - amount) / amount < 0.25 ? s[0] : amount;
}

export type Row = {
  sid: string; ext_id: string; name: string; price: number; ref_price: number | null; ref_unit: string;
  amount: number; unit: string; img: string; url: string; offer: string; cat: string; search: string;
  seen_at: string; updated_at: string; brand?: string; ean?: string;
};
const stamp = () => new Date().toISOString();

// Congelados en Consum: cualquier sección que diga congelados/helados (aunque sea la de ofertas) o una de las secciones
// que en Consum solo tienen congelados.
const CONSUM_FROZEN = /congelad|helad|tarrinas|polos de hielo|^conos$|base pasta|bloques,? tartas y nata|croquetas y empanadillas|menestras y ensaladillas|salteados y revueltos|churros y porras/;
export const consumFrozen = (cats: string[]) => cats.some(c => CONSUM_FROZEN.test(norm(c)));
// Secciones de Consum que las reglas generales no reconocen (solo se usan si no han encontrado categoría).
// Lo que no es de súper (pilas, velas, menaje, pequeño electrodoméstico…) se queda en "Otros".
const CONSUM_SECTIONS: [RegExp, string][] = [
  [/puericultura|junior: talla/, "Bebé y mascotas"],
  [/peine|eye liner|perfilador|mascara de pestanas|sombras|^ojos|preservativo|body|locion|manicura|pedicura|\bunas\b|femeninas|masculinas|estuches|corrector|polvos|colorete|iluminador|brochas|pincel|roll on|panuelos|espuma de afeitar|hojas afeitar|solares|protesic|panal adulto|braguita|espumas y mousses|acondicionador|hidratacion|^tratamiento|antiseptic|vendas|gasas|esparadrapo|botiquin|bandas protectoras|^cera$|jabon en pastillas|accesorios y complementos/, "Higiene"],
  [/accesorios de bano|limpiador|limpiacristales|multiusos|guantes domesticos|escoba|recogedor|bayeta|gamuza|plumero|fregona|mopa|absorbe olores|antihumedad|antipolillas|aditivos para el lavado|prelavado|blanqueador|tender y planchar|planchado|anti hormigas|cucarach|voladores|amoniaco|bicarbonato|cubos y barrenos|aerosol spray|continuos y decorativos|electricos y automaticos|aromaticos|desinfectante/, "Limpieza"],
  [/surimi|salazon|marinado|ahumado|foie|pate de ave|conejo|^paleta|carniceria|en lonchas|sardinas|caballa|melva|mejillones|atun y bonito/, "Carne y pescado"],
  [/natillas|flanes|cuajada|bifidus|l.?casei|margarina|fundidos y porciones|brie|camembert|cremosos/, "Lácteos y huevos"],
  [/tartas|pastelitos|bases y masas|hojaldre|panecillos|berlinas|roscon|napolitanas|sandwich|bocadillos|wafer|barquillos|desayuno y maria/, "Panadería"],
  [/frutos rojos|citricos/, "Frutas y verduras"],
  [/combinados|capsulas/, "Bebidas"],
  [/macarrones|espaguetis|tallarines|noodles|mexicano|edulcorante|sazonador|pipas|semillas|asiatico|oriental|etnica|reposteria|membrillo|untables|paella|banderillas|encurtidos|avellanas|anacardos|guisantes|otros vegetales|otros cocidos|nutricion deportiva|complementos nutricionales|aditivos y complementos|pizzas|canelones|lasagna|preparados refrigerados|platos para llevar|otros elaborados/, "Despensa"],
];
export function consumSection(cats: string[]): string | null {
  for (const c of cats) {
    const n = norm(c);
    if (/oferta|novedad|promocion|navidad|bazar/.test(n) && cats.length > 1) continue;
    for (const [re, cat] of CONSUM_SECTIONS) if (re.test(n)) return cat;
  }
  return null;
}

// ---------- Mercadona ----------
export function mercadonaRows(cat: any, topName: string): Row[] {
  const out: Row[] = [], now = stamp();
  for (const sub of cat?.categories ?? []) {
    for (const p of sub.products ?? []) {
      const pi = p.price_instructions ?? {};
      const price = num(pi.unit_price);
      if (!(price > 0)) continue;
      const unit = ["kg", "l", "ud"].includes(pi.size_format) ? pi.size_format : "ud";
      const amount = num(pi.unit_size) > 0 ? r3(num(pi.unit_size)) : 1;
      const prev = num(pi.previous_unit_price);
      const pack = String(p.packaging ?? "").trim();
      const name = String(p.display_name ?? "").trim() + (pack ? ` · ${pack}` : "");
      out.push({
        sid: "mercadona", ext_id: String(p.id), name,
        price, ref_price: num(pi.bulk_price) || r3(price / amount), ref_unit: unit, amount, unit,
        img: String(p.thumbnail ?? ""), url: String(p.share_url ?? ""),
        offer: prev > price ? `Antes ${prev.toFixed(2).replace(".", ",")} €` : "",
        cat: topName === "Charcutería y quesos" ? (/queso/i.test(sub.name + name) ? "Lácteos y huevos" : "Carne y pescado")
          : MC_TOP[topName] ?? guessCat(sub.name, cat.name, name),
        search: norm(name),
        seen_at: now, updated_at: now,
      });
    }
  }
  return out;
}

// ---------- Consum ----------
export function consumRows(page: any): Row[] {
  const out: Row[] = [], now = stamp();
  for (const p of page?.products ?? []) {
    const pd = p.productData ?? {}, prices = p.priceData?.prices ?? [];
    const base = prices.find((x: any) => x.id === "PRICE")?.value ?? prices[0]?.value;
    const off = prices.find((x: any) => x.id === "OFFER_PRICE")?.value;
    const cur = off && num(off.centAmount) > 0 && num(off.centAmount) < num(base?.centAmount) ? off : base;
    const price = num(cur?.centAmount);
    if (!(price > 0)) continue;
    const [unit, factor] = refUnit(p.priceData?.unitPriceUnitType ?? "");
    const per = num(cur?.centUnitAmount);
    const weighed = p.productType === 2;  // a granel: se vende por kg
    const desc = String(pd.description || pd.name || "").trim();
    const amount = weighed ? 1 : per > 0 ? fixSize(desc, r3((price / per) * factor), unit) : 1;
    const offers = (p.offers ?? []).map((o: any) => {
      const pack = String(o.longDescription ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return o.shortDescription === "Oferta Pack" && pack ? pack : String(o.shortDescription ?? "");
    }).filter((t: string) => t && !/cheque regalo/i.test(t));
    if (cur === off) offers.unshift(`Antes ${num(base?.centAmount).toFixed(2).replace(".", ",")} €`);
    const brand = String(pd.brand?.name ?? "").trim();
    // productType 3: fruta o verdura que se vende por piezas, a precio aproximado.
    const name = desc + (p.productType === 3 ? " · Pieza aprox." : "");
    // Consum mete muchos productos en categorías genéricas ("Despensa", "Ofertas en despensa"): esas cuentan solo al final.
    const allCats = (p.categories ?? []).map((c: any) => String(c.name ?? ""));
    const GENERIC = /despensa|oferta|novedad|alimentacion|promocion|destacad|black|navidad/i;
    const cats = allCats.filter((c: string) => !GENERIC.test(norm(c))).join(" ");
    out.push({
      sid: "consum", ext_id: String(p.code ?? p.id), name, brand, ean: String(p.ean ?? ""),
      price: weighed ? r3(per || price) : price, ref_price: per > 0 ? r3(per / factor) : null, ref_unit: unit, amount, unit,
      img: String(pd.imageURL || (p.media ?? []).find((m: any) => m?.url)?.url || ""), url: String(pd.url ?? ""), offer: [...new Set(offers)].join(" · "),
      cat: consumFrozen(allCats) ? "Congelados" : (c => c !== "Otros" ? c : consumSection(allCats) ?? guessCat(allCats.join(" ")))(guessCat(cats, name)), search: norm(`${name} ${brand}`), seen_at: now, updated_at: now,
    });
  }
  return out;
}

// ---------- Dia ----------
export function diaRows(page: any): Row[] {
  const out: Row[] = [], now = stamp();
  for (const p of page?.plp_items ?? page?.search_items ?? []) {
    const pr = p.prices ?? {};
    const price = num(pr.price);
    if (!(price > 0)) continue;
    const [unit, factor] = refUnit(pr.measure_unit ?? "");
    const per = num(pr.price_per_unit);
    const amount = per > 0 ? fixSize(String(p.display_name ?? ""), r3((price / per) * factor), unit) : 1;
    const offer = [
      pr.is_promo_price && num(pr.strikethrough_price) > price ? `Antes ${num(pr.strikethrough_price).toFixed(2).replace(".", ",")} €` : "",
      pr.is_club_price ? "Precio Club Dia" : "",
    ].filter(Boolean).join(" · ");
    const brand = String(p.brand ?? "").trim();
    const name = String(p.display_name ?? "").trim();
    const abs = (u: string) => (u && u.startsWith("/") ? "https://www.dia.es" + u : u || "");
    out.push({
      sid: "dia", ext_id: String(p.object_id ?? p.sku_id), name, brand,
      price, ref_price: per > 0 ? r3(per / factor) : null, ref_unit: unit, amount, unit,
      img: abs(String(p.image ?? "")), url: abs(String(p.url ?? "")), offer,
      cat: guessCat(String(p.l2_category_description ?? ""), String(p.l1_category_description ?? ""), String(p.url ?? ""), name),
      search: norm(`${name} ${brand}`), seen_at: now, updated_at: now,
    });
  }
  return out;
}

// ---------- Lidl ----------
// Lidl no vende comida por internet en España: su web solo enseña las ofertas de la semana (folletos, «Super Finde»,
// frescos…), unos 100-150 productos. Se leen esas páginas, que su robots.txt permite, de una en una y con calma.
// Cada producto trae precios por zonas: se usa la de la provincia elegida (SYNC_LIDL_PROVINCE, por defecto Murcia).
export const LIDL_PAGES = [
  "/c/store/ofertas-semanales/a10089449", "/c/store/super-finde/a10089450", "/c/store/tus-otras-marcas-de-siempre/a10089613",
  "/c/ofertas-del-dia/s10090728", "/c/frescos-frutas-y-verduras/s10089404", "/c/frescos-carne/s10089402",
  "/c/frescos-pescado/s10089403", "/c/panaderia/s10094507",
];
const unesc = (x: string) => x.replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const ddmm = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Madrid" }); };
// "500 g", "12x33 cl", "Aprox. 750 g", "3 Uds", "A granel" (precio por kilo), "Unidad" → [cantidad, unidad]
export function lidlSize(pack: string, name: string): [number, string] {
  const t = norm(pack);
  // "A granel" es precio por kilo, salvo lo que se vende por piezas (la lechuga a 0,75 € es la pieza, no el kilo).
  if (/granel/.test(t) && !/\d/.test(t)) return /lechuga|iceberg|romana|pepino|pina\b|coliflor|brocoli|repollo|\bcol\b|calabaza|sandia/.test(norm(name)) ? [1, "ud"] : [1, "kg"];
  const s = sizeFromName(t) ?? (/\d/.test(t) ? null : sizeFromName(name));
  if (s) return s;
  const u = t.match(/(\d+)\s*(uds?|unidades|piezas)\b/);
  return [u ? +u[1] : 1, "ud"];
}
export function lidlRows(html: string, province = "Murcia"): Row[] {
  const out: Row[] = [], now = stamp(), want = norm(province);
  for (const m of html.matchAll(/data-grid-data="([^"]*)"/g)) {
    let j: any;
    try { j = JSON.parse(unesc(m[1])); } catch { continue; }
    if (!j?.regionsPrices || !Object.keys(j.regionsPrices).length) continue;   // sin precio en tienda: no es de alimentación
    const reg = Object.values(j.regionsV2 ?? {}).find((r: any) => norm(String(r?.regionName ?? "")) === want) as any;
    const rp = j.regionsPrices[reg?.regionPriceId ?? (Object.keys(j.regionsPrices).length === 1 ? Object.keys(j.regionsPrices)[0] : "")];
    // Precio de hoy para todos; si solo hay precio con Lidl Plus (gratis), ese, avisándolo. Los de días futuros se cogerán ese día.
    const cur = rp?.currentPrice ?? rp?.currentLidlPlusPrice?.price, plus = !rp?.currentPrice && !!rp?.currentLidlPlusPrice;
    const price = num(cur?.price);
    if (!(price > 0)) continue;
    const name = String(j.fullTitle ?? j.title ?? "").replace(/\s+/g, " ").trim();
    const brand = (name.match(/^((?:[A-ZÁÉÍÓÚÑÜ0-9'’&.\-]{2,}®?\s)+)(?=[A-ZÁÉÍÓÚÑ]?[a-záéíóúñü])/)?.[1] ?? "").replace(/®/g, "").trim();
    const [amount, unit] = lidlSize(String(cur?.packaging?.text ?? ""), name);
    const old = num(cur?.oldPrice ?? cur?.discount?.deletedPrice);
    const until = cur?.endDate ? ddmm(cur.endDate) : "";
    const offer = [plus ? "Con Lidl Plus" : "", old > price ? `Antes ${old.toFixed(2).replace(".", ",")} €` : "", until ? `hasta el ${until}` : "Oferta de la semana"]
      .filter(Boolean).join(" · ");
    const segs = String(j.keyfacts?.wonCategoryPrimary ?? "").split("/").slice(2).reverse();
    out.push({
      sid: "lidl", ext_id: String(j.productId ?? j.itemId), name, brand, ean: "",
      price, ref_price: r3(price / amount), ref_unit: unit, amount, unit,
      img: String(j.image ?? ""), url: j.canonicalPath ? "https://www.lidl.es" + j.canonicalPath : "", offer,
      // Primero el nombre (Lidl a veces cataloga mal: el lomo embuchado en "cuidado corporal"); los congelados, por su sección.
      cat: segs.some((x) => /congelad/.test(norm(x))) ? "Congelados" : guessCat(name, ...segs), search: norm(`${name} ${brand}`), seen_at: now, updated_at: now,
    });
  }
  return out;
}
// Reglas "Disallow" del robots.txt de Lidl para todos los programas ("*"), para no pedir nunca lo que no permite.
export function robotsDisallows(txt: string): RegExp[] {
  const out: RegExp[] = []; let all = false;
  for (const raw of txt.split(/\r?\n/)) {
    const [k, ...v] = raw.replace(/#.*/, "").split(":"); const key = k.trim().toLowerCase(), val = v.join(":").trim();
    if (key === "user-agent") all = val === "*";
    else if (all && key === "disallow" && val) out.push(new RegExp("^" + val.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")));
  }
  return out;
}

// ---------- Aldi ----------
// Aldi tampoco vende por internet: en su web solo pone precio a las ofertas (el resto del surtido sale sin precio).
// Se lee su página de ofertas (permitida en su robots.txt) y se cogen solo las secciones de comida y droguería
// («Ofertas en fruta y verdura», «… carne y pescado», «… despensa y refrigerados», «Ofertas extra de fin de semana»…),
// no las de bazar (moda, hogar, menaje). Precios de la península.
const ALDI_SECTION: [RegExp, string][] = [
  [/fruta|verdura/, "Frutas y verduras"], [/carne|pescado/, "Carne y pescado"], [/\bpan\b|bolleria/, "Panadería"],
  [/limpieza|cuidado personal/, "Limpieza"], [/despensa|refrigerad/, "Despensa"],
];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const tagText = (tile: string, id: string, tag = "span") =>
  unesc((tile.match(new RegExp(`data-testid="${id}"[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? "").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
export function aldiRows(html: string, today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" })): Row[] {
  const out: Row[] = [], now = stamp();
  // Encabezados (fechas "Desde el 14 de diciembre de 2026" y secciones) y fichas, en el orden de la página.
  const marks = [
    ...[...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/g)].filter((m) => !m[0].includes("product-name")).map((m) => ({ at: m.index!, h: unesc(m[1].replace(/<[^>]+>/g, "")).trim() })),
    ...[...html.matchAll(/<div class="product-tile" /g)].map((m) => ({ at: m.index!, h: "" })),
  ].sort((a, b) => a.at - b.at);
  let from = "", section = "";
  marks.forEach((mk, i) => {
    if (mk.h) {
      const d = norm(mk.h).match(/^desde el (\d{1,2}) de ([a-z]+) de (\d{4})/);
      if (d && MESES.includes(d[2])) { from = `${d[3]}-${String(MESES.indexOf(d[2]) + 1).padStart(2, "0")}-${d[1].padStart(2, "0")}`; section = ""; }
      else section = norm(mk.h);
      return;
    }
    if (!/^ofertas (en|extra)/.test(section) || (from && from > today)) return;   // bazar, o aún no ha empezado
    const tile = html.slice(mk.at, marks[i + 1]?.at ?? mk.at + 20000);
    let price = num(tagText(tile, "tag-current-price-amount"));
    if (!(price > 0)) return;
    const name = tagText(tile, "product-name", "h2"), brand = tagText(tile, "brand-name", "p").replace(/®/g, "").trim();
    const href = tile.match(/href="(https:\/\/www\.aldi\.es\/producto\/[^"]+?-(\d+)\.html)"/);
    if (!name || !href) return;
    const old = num(tagText(tile, "tag-cross-price-label")), sales = tagText(tile, "tag-sales-unit");
    // "kg = 2.00", "100-ml = 0.57", "unidad = 2.50" → precio por kg/L/ud
    const bp = tagText(tile, "tag-base-price").match(/^(.+?)\s*=\s*([\d.,]+)/);
    const [unit, factor] = bp ? refUnit(bp[1].replace("-", " ")) : ["ud", 1];
    let per = bp ? num(bp[2]) : 0;
    // "2ª ud al -50%": el precio que enseña es el de la 2ª unidad; se usa el medio comprando las dos ("PVP/medio 2,69 €").
    const promo = tagText(tile, "tag-promo-label"), extra = tagText(tile, "tag-additional-info");
    const avg = num(extra.match(/PVP\/?\s*medio\s*([\d.,]+)/i)?.[1]);
    if (avg > price) { per = per * avg / price; price = avg; }
    const fromSales = sizeFromName(sales) ?? sizeFromName(name);
    const amount = per > 0 ? fixSize(`${name} ${sales}`, r3((price / per) * factor), unit) : fromSales?.[0] ?? 1;
    const u = per > 0 ? unit : fromSales?.[1] ?? "ud";
    const offer = [
      old > price ? `Antes ${old.toFixed(2).replace(".", ",")} €` : "",
      promo && !/€|formato/i.test(promo) && !/^-\d+ ?%$/.test(promo) ? promo : "",   // "2ª ud al -50%"; el -12 % ya lo dice "Antes"
      /comprando/i.test(extra) ? extra : avg > 0 ? "precio medio comprando 2" : "",
      from ? `desde el ${from.slice(8)}/${from.slice(5, 7)}` : "",
    ].filter(Boolean).join(" · ") || "Oferta de la semana";
    const sec = ALDI_SECTION.find(([re]) => re.test(section))?.[1];
    const guess = guessCat(name);
    out.push({
      sid: "aldi", ext_id: href[2], name, brand, ean: "",
      price, ref_price: per > 0 ? r3(per / factor) : r3(price / amount), ref_unit: u, amount, unit: u,
      // La foto en tamaño pequeño (360 px), como la enseña su web en el listado.
      img: unesc(tile.match(/srcSet="([^ "]+) 360w/)?.[1] ?? tile.match(/<img[^>]*\ssrc="([^"]+)/)?.[1] ?? ""), url: href[1], offer,
      // La sección manda en fruta, carne y pan; en despensa y limpieza (mezclan de todo) manda el nombre.
      cat: sec && !/despensa|limpieza/.test(norm(sec)) ? sec : guess !== "Otros" ? guess : sec ?? "Otros",
      search: norm(`${name} ${brand}`), seen_at: now, updated_at: now,
    });
  });
  return out;
}

// ---------- Supabase por su API web ----------
function sb() {
  const url = env("SUPABASE_URL"), key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");
  return { url, headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) } as Record<string, string> };
}
async function rest(path: string, init: RequestInit = {}) {
  const { url, headers } = sb();
  const res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`Base de datos ${res.status} (${path.split("?")[0]}): ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
async function upsert(rows: Row[]) {
  // Mercadona no trae marca ni código de barras en el listado: se envían sin esas columnas para no borrar las que ya se conocen.
  // Un mismo producto puede salir en dos subcategorías: Postgres no admite repetirlo en un mismo envío.
  rows = [...new Map(rows.map((r) => [`${r.sid}|${r.ext_id}`, r])).values()];
  const groups = new Map<string, Row[]>();
  for (const r of rows) { const k = Object.keys(r).sort().join(","); groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const g of groups.values()) {
    for (let i = 0; i < g.length; i += 500) {
      await rest("store_products?on_conflict=sid,ext_id", {
        method: "POST", body: JSON.stringify(g.slice(i, i + 500)),
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      });
    }
  }
}

async function get(url: string, init: RequestInit = {}) {
  await sleep(PAUSE_MS);
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  return res;
}
async function getJson(url: string, okStatuses = [200]) {
  const res = await get(url);
  const text = await res.text();
  if (!okStatuses.includes(res.status)) throw new Error(`${new URL(url).host} respondió ${res.status}`);
  return JSON.parse(text);
}

// ---------- Tareas ----------
type State = { queue: string[]; cycle_date: string | null; started_at: string | null; finished_at: string | null; locked_until: string | null; info: Record<string, any> };

async function runTask(task: string, st: State): Promise<string[]> {
  const info = st.info;
  const [store, kind, arg] = task.split(":");
  if (store === "mc" && kind === "init") {
    const cp = env("SYNC_POSTAL_CODE") || "30510";
    const res = await get("https://tienda.mercadona.es/api/postal-codes/actions/change-pc/", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ new_postal_code: cp }),
    });
    await res.body?.cancel();
    info.mc_wh = res.headers.get("x-customer-wh") || info.mc_wh || "";
    if (!info.mc_wh) throw new Error(`Mercadona no devolvió almacén para el código postal ${cp}`);
    const cats = await getJson("https://tienda.mercadona.es/api/categories/?lang=es");
    const tasks: string[] = [];
    for (const top of cats.results ?? []) for (const c of top.categories ?? []) { tasks.push(`mc:cat:${c.id}`); info.mc_top = { ...(info.mc_top ?? {}), [c.id]: top.name }; }
    return tasks;
  }
  if (store === "mc" && kind === "cat") {
    const d = await getJson(`https://tienda.mercadona.es/api/categories/${arg}/?lang=es&wh=${info.mc_wh}`);
    const rows = mercadonaRows(d, info.mc_top?.[arg] ?? "");
    await upsert(rows);
    info.mercadona = (info.mercadona ?? 0) + rows.length;
    return [];
  }
  if (store === "mc" && kind === "ean") {
    // Código de barras y marca de las fichas de Mercadona que aún no lo tienen (un trozo cada vez).
    const limit = Number(env("SYNC_EAN_PER_DAY") || 600);
    if ((info.mc_ean ?? 0) >= limit) return [];
    const todo = await rest(`store_products?sid=eq.mercadona&ean=eq.&select=ext_id&order=updated_at.desc&limit=40`);
    if (!todo?.length) return [];
    const rows: { sid: string; ext_id: string; ean: string; brand: string; search: string; name: string }[] = [];
    for (const t of todo) {
      try {
        const p = await getJson(`https://tienda.mercadona.es/api/products/${t.ext_id}/?lang=es&wh=${info.mc_wh}`);
        const name = String(p.display_name ?? "") + (p.packaging ? ` · ${p.packaging}` : "");
        rows.push({ sid: "mercadona", ext_id: String(t.ext_id), name, ean: String(p.ean ?? "") || "-", brand: String(p.brand ?? ""), search: norm(`${name} ${p.brand ?? ""}`) });
      } catch (_) { rows.push({ sid: "mercadona", ext_id: String(t.ext_id), name: "", ean: "-", brand: "", search: "" }); }
    }
    // "-" marca las fichas ya consultadas sin código, para no repetirlas. Las fallidas no cambian el nombre.
    for (const r of rows.filter((r) => r.name)) await rest(`store_products?sid=eq.mercadona&ext_id=eq.${encodeURIComponent(r.ext_id)}`, {
      method: "PATCH", body: JSON.stringify({ ean: r.ean, brand: r.brand, search: r.search }), headers: { Prefer: "return=minimal" } });
    info.mc_ean = (info.mc_ean ?? 0) + rows.length;
    if (!rows.some((r) => r.name)) throw new Error("Mercadona no devolvió ninguna ficha");
    return ["mc:ean"];
  }
  if (store === "cs") {
    const offset = Number(kind || 0);
    const d = await getJson(`https://tienda.consum.es/api/rest/V1.0/catalog/product?limit=100&offset=${offset}`);
    const rows = consumRows(d);
    await upsert(rows);
    info.consum = (info.consum ?? 0) + rows.length;
    return d.hasMore && (d.products?.length ?? 0) > 0 && offset < 30000 ? [`cs:${offset + 100}`] : [];
  }
  if (store === "dia") {
    const page = Number(kind || 1);
    // Este listado de Dia devuelve todo el catálogo (aunque responda con código 404).
    const d = await getJson(`https://www.dia.es/api/v1/plp-back/reduced/L104?navigation=L104&page=${page}`, [200, 404]);
    const rows = diaRows(d);
    await upsert(rows);
    info.dia = (info.dia ?? 0) + rows.length;
    const total = Number(d.pagination?.total_pages ?? 0);
    return rows.length && page < total && page < 1000 ? [`dia:${page + 1}`] : [];
  }
  if (store === "lidl" && kind === "init") {
    // Páginas de ofertas de alimentación: las conocidas y las que enlaza la sección de alimentación (por si cambian).
    const robots = await get("https://www.lidl.es/robots.txt", { headers: { Accept: "text/plain" } });
    const deny = robots.ok ? robotsDisallows(await robots.text()) : (await robots.body?.cancel(), []);
    const home = await get("https://www.lidl.es/c/alimentacion/s10068374", { headers: { Accept: "text/html" } });
    const links = home.ok ? [...(await home.text()).matchAll(/href="(\/c\/(?:store\/[^"#?]+|frescos-[^"#?]+|panaderia\/[^"#?]+|ofertas-del-dia\/[^"#?]+))"/g)].map((m) => m[1]) : (await home.body?.cancel(), []);
    const pages = [...new Set([...LIDL_PAGES, ...links])].filter((p) => !deny.some((re) => re.test(p))).slice(0, 25);
    info.lidl = 0;
    return pages.map((p) => `lidl:page:${p}`);
  }
  if (store === "lidl" && kind === "page") {
    const path = task.slice("lidl:page:".length);
    await sleep(1000);   // con calma: una página por segundo
    const res = await get("https://www.lidl.es" + path, { headers: { Accept: "text/html" } });
    if (res.status === 404 || res.status === 410) { await res.body?.cancel(); return []; }   // página de una campaña que ya acabó
    if (!res.ok) { await res.body?.cancel(); throw new Error(`www.lidl.es respondió ${res.status}`); }
    const rows = lidlRows(await res.text(), env("SYNC_LIDL_PROVINCE") || "Murcia");
    await upsert(rows);
    info.lidl = (info.lidl ?? 0) + rows.length;
    return [];
  }
  if (store === "aldi") {
    const robots = await get("https://www.aldi.es/robots.txt", { headers: { Accept: "text/plain" } });
    const deny = robots.ok ? robotsDisallows(await robots.text()) : (await robots.body?.cancel(), []);
    if (deny.some((re) => re.test("/ofertas.html"))) throw new Error("El robots.txt de Aldi ya no permite leer sus ofertas");
    await sleep(1000);
    const res = await get("https://www.aldi.es/ofertas.html", { headers: { Accept: "text/html" } });
    if (!res.ok) { await res.body?.cancel(); throw new Error(`www.aldi.es respondió ${res.status}`); }
    const rows = aldiRows(await res.text(), today());
    await upsert(rows);
    info.aldi = rows.length;
    return [];
  }
  if (task === "apply") {
    info.apply = await rest("rpc/apply_store_prices", { method: "POST", body: "{}" });
    return [];
  }
  throw new Error(`Tarea desconocida: ${task}`);
}

function newQueue() {
  const stores = (env("SYNC_STORES") || "mercadona,consum,dia,lidl,aldi").split(",").map((s) => s.trim());
  const q: string[] = [];
  if (stores.includes("mercadona")) q.push("mc:init");
  if (stores.includes("consum")) q.push("cs:0");
  if (stores.includes("dia")) q.push("dia:1");
  if (stores.includes("lidl")) q.push("lidl:init");
  if (stores.includes("aldi")) q.push("aldi");
  if (stores.includes("mercadona")) q.push("mc:ean");
  q.push("apply");
  return q;
}
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

async function authorized(req: Request, secret: string) {
  if (req.headers.get("x-sync-secret") === secret) return true;
  // También puede lanzarla a mano un administrador desde la app.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { url, headers } = sb();
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: headers.apikey, Authorization: `Bearer ${token}` } });
  if (!res.ok) { await res.body?.cancel(); return false; }
  const u = await res.json();
  const prof = await rest(`profiles?id=eq.${u.id}&select=is_admin`);
  return prof?.[0]?.is_admin === true;
}

async function handle(req: Request): Promise<Response> {
  const [row] = await rest("sync_state?id=eq.1&select=*") ?? [];
  if (!row) return json({ error: "Falta ejecutar precios-automaticos.sql" }, 500);
  if (!(await authorized(req, row.secret))) return json({ error: "No autorizado" }, 401);
  if (req.method === "GET") return json({ cycle_date: row.cycle_date, finished_at: row.finished_at, pending: row.queue?.length ?? 0, info: row.info });

  const body = await req.json().catch(() => ({}));
  const now = Date.now();
  if (row.locked_until && new Date(row.locked_until).getTime() > now) return json({ status: "ocupada" });
  const st: State = { queue: row.queue ?? [], cycle_date: row.cycle_date, started_at: row.started_at, finished_at: row.finished_at, locked_until: null, info: row.info ?? {} };
  const day = today();
  if (body.force || st.cycle_date !== day) {
    if (!body.force && st.cycle_date === day) return json({ status: "hecho" });
    Object.assign(st, { queue: newQueue(), cycle_date: day, started_at: new Date().toISOString(), finished_at: null, info: { errors: [] } });
  } else if (!st.queue.length) return json({ status: "hecho", info: st.info });

  const save = (extra: Record<string, unknown> = {}) => rest("sync_state?id=eq.1", {
    method: "PATCH", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ queue: st.queue, cycle_date: st.cycle_date, started_at: st.started_at, finished_at: st.finished_at, info: st.info, ...extra }),
  });
  await save({ locked_until: new Date(now + 140_000).toISOString() });

  let done = 0;
  while (st.queue.length && Date.now() - now < RUN_BUDGET_MS) {
    const task = st.queue.shift()!;
    try {
      st.queue.unshift(...await runTask(task, st));
    } catch (e) {
      const msg = `${task}: ${e instanceof Error ? e.message : String(e)}`;
      console.error(msg);
      st.info.errors = [...(st.info.errors ?? []), msg].slice(-30);
      // Un fallo puntual se reintenta una vez al final; si vuelve a fallar se salta.
      st.info.retried = st.info.retried ?? [];
      if (!st.info.retried.includes(task) && task !== "apply") { st.info.retried.push(task); st.queue.splice(Math.max(0, st.queue.length - 1), 0, task); }
    }
    done++;
  }
  if (!st.queue.length) st.finished_at = new Date().toISOString();
  await save({ locked_until: null });
  console.log(`sync-prices: ${done} tareas, quedan ${st.queue.length}`, JSON.stringify({ m: st.info.mercadona, c: st.info.consum, d: st.info.dia, l: st.info.lidl, a: st.info.aldi }));

  // Si queda trabajo, la base de datos vuelve a lanzar la función (sin esperar a que esta termine).
  if (st.queue.length) await rest("rpc/kick_sync", { method: "POST", body: "{}" }).catch((e) => console.error("kick_sync", e));
  return json({ status: st.queue.length ? "sigue" : "terminado", tasks: done, pending: st.queue.length, info: st.info });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    return await handle(req);
  } catch (e) {
    console.error("sync-prices", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
