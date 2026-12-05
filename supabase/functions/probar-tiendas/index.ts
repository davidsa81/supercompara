// SuperCompara · prueba de tiendas (Supabase Edge Function "probar-tiendas")
// Comprueba, desde Supabase, si los catálogos online de Alcampo, Eroski y El Corte Inglés se pueden leer de forma
// abierta, para saber de cuáles se pueden traer precios y ofertas cada noche.
// - Se identifica como SuperCompara (no se hace pasar por un navegador).
// - Antes de nada lee el robots.txt de cada web (las normas para programas automáticos) y NO pide lo que prohíbe.
// - Solo pide unas pocas direcciones fijas, una vez, y no guarda nada. No acepta direcciones de fuera.
// Despliegue: Edge Functions → Deploy a new function → nombre "probar-tiendas" → pegar esto → Deploy.
// En Details, desactiva "Verify JWT" para poder abrirla en el navegador. Cuando acabes, puedes borrarla.

const UA = "SuperCompara/1.0 (comparador de precios personal; prueba de acceso)";
const BOT = "supercompara";

type Probe = { label: string; url: string };
const STORES: { id: string; name: string; site: string; probes: Probe[] }[] = [
  {
    id: "alcampo", name: "Alcampo", site: "https://www.compraonline.alcampo.es",
    probes: [
      { label: "Búsqueda (API)", url: "https://www.compraonline.alcampo.es/api/v5/products/search?limit=5&offset=0&term=leche" },
      { label: "Búsqueda (web)", url: "https://www.compraonline.alcampo.es/search?q=leche" },
      { label: "Promociones (web)", url: "https://www.compraonline.alcampo.es/promotions" },
    ],
  },
  {
    id: "eroski", name: "Eroski", site: "https://supermercado.eroski.es",
    probes: [
      { label: "Búsqueda (web)", url: "https://supermercado.eroski.es/es/search/results/?q=leche" },
      { label: "Ofertas (web)", url: "https://supermercado.eroski.es/es/ofertas/" },
    ],
  },
  {
    id: "elcorteingles", name: "El Corte Inglés", site: "https://www.elcorteingles.es",
    probes: [
      { label: "Búsqueda supermercado (web)", url: "https://www.elcorteingles.es/supermercado/buscar/?term=leche" },
      { label: "Ofertas supermercado (web)", url: "https://www.elcorteingles.es/supermercado/ofertas/" },
    ],
  },
];

// ---------- robots.txt ----------
type Rule = { allow: boolean; path: string };
function parseRobots(txt: string): Rule[] {
  // Grupos "User-agent": se usa el de SuperCompara si existe; si no, el de "*".
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null, lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (k === "allow" || k === "disallow") && v) cur.rules.push({ allow: k === "allow", path: v });
    }
  }
  const mine = groups.filter(g => g.agents.some(a => a !== "*" && BOT.includes(a)));
  const pick = mine.length ? mine : groups.filter(g => g.agents.includes("*"));
  return pick.flatMap(g => g.rules);
}
function ruleMatches(rule: string, path: string): boolean {
  const re = "^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$");
  return new RegExp(re).test(path);
}
// La regla más larga que coincide manda; si empatan, gana Allow.
function allowed(rules: Rule[], url: string): { ok: boolean; rule: string } {
  const u = new URL(url), path = u.pathname + u.search;
  let best: Rule | null = null;
  for (const r of rules) {
    if (!ruleMatches(r.path, path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? { ok: best.allow, rule: `${best.allow ? "Allow" : "Disallow"}: ${best.path}` } : { ok: true, rule: "(ninguna regla)" };
}

// ---------- Resumen de lo que devuelve cada dirección ----------
function summarize(type: string, body: string) {
  if (type.includes("json")) {
    try {
      const j = JSON.parse(body);
      const keys = j && typeof j === "object" ? Object.keys(j).slice(0, 12) : [];
      const arrays = keys.filter(k => Array.isArray(j[k])).map(k => `${k}[${j[k].length}]`);
      return { formato: "JSON", claves: keys.join(", "), listas: arrays.join(", ") };
    } catch { return { formato: "JSON (no se pudo leer)" }; }
  }
  const ld = [...body.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  const products = ld.reduce((n, x) => n + (x.match(/"@type"\s*:\s*"Product"/g)?.length ?? 0), 0);
  return {
    formato: type.split(";")[0] || "?",
    precios_en_pagina: (body.match(/\d+[.,]\d{2}\s*(€|&euro;|EUR)/g) ?? []).length,
    productos_json_ld: products,
    datos_incrustados: /__NEXT_DATA__|__INITIAL_STATE__|window\.__PRELOADED_STATE__|__NUXT__/.test(body) ? "sí" : "no",
    parece_bloqueo: /captcha|access denied|acceso denegado|are you a robot|incapsula|perimeterx|datadome/i.test(body) ? "sí" : "no",
  };
}

async function get(url: string, accept: string) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": accept, "Accept-Language": "es-ES,es;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    const body = (await r.text()).slice(0, 2_000_000);
    return { status: r.status, type: r.headers.get("content-type") || "", body, ms: Date.now() - t0, final: r.url };
  } catch (e) {
    return { status: 0, type: "", body: "", ms: Date.now() - t0, final: url, error: String((e as Error)?.message || e).slice(0, 160) };
  }
}

async function probeStore(s: typeof STORES[number]) {
  const rb = await get(s.site + "/robots.txt", "text/plain");
  const rules = rb.status === 200 ? parseRobots(rb.body) : [];
  const results = [];
  for (const p of s.probes) {
    const a = allowed(rules, p.url);
    if (!a.ok) { results.push({ prueba: p.label, url: p.url, robots: a.rule, resultado: "No se pide: robots.txt no lo permite" }); continue; }
    const r = await get(p.url, p.url.includes("/api/") ? "application/json" : "text/html");
    results.push({
      prueba: p.label, url: p.url, robots: a.rule, estado: r.status, ms: r.ms,
      ...(r.final !== p.url ? { redirige_a: r.final } : {}),
      ...("error" in r ? { error: r.error } : summarize(r.type, r.body)),
    });
    await new Promise(ok => setTimeout(ok, 1000));   // con calma: una petición por segundo
  }
  return { tienda: s.name, robots_txt: rb.status === 200 ? `${rules.length} reglas para nosotros` : `no disponible (${rb.status || rb.error})`, pruebas: results };
}

const esc = (x: unknown) => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req) => {
  const out = { fecha: new Date().toISOString(), tiendas: await Promise.all(STORES.map(probeStore)) };
  if (new URL(req.url).searchParams.get("formato") === "json")
    return new Response(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
  const json = JSON.stringify(out, null, 2);
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Prueba de tiendas</title><style>body{font:15px system-ui;margin:16px;max-width:900px}table{border-collapse:collapse;width:100%;margin:8px 0 20px}
td,th{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top;font-size:13px}textarea{width:100%;height:220px}</style>
<h1>Prueba de tiendas</h1><p>Copia el texto del recuadro de abajo y pégaselo a Claude.</p>
${out.tiendas.map(t => `<h2>${esc(t.tienda)}</h2><p>robots.txt: ${esc(t.robots_txt)}</p><table><tr><th>Prueba</th><th>robots.txt</th><th>Resultado</th></tr>
${t.pruebas.map((p: any) => `<tr><td>${esc(p.prueba)}</td><td>${esc(p.robots)}</td><td>${esc(p.resultado ?? `HTTP ${p.estado} · ${p.formato ?? p.error ?? ""}${p.parece_bloqueo === "sí" ? " · parece bloqueo" : ""}`)}</td></tr>`).join("")}</table>`).join("")}
<textarea readonly onclick="this.select()">${esc(json)}</textarea>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
});
