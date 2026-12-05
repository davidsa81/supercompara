// SuperCompara · fotos de las tiendas a través de Supabase.
// El navegador pide aquí la foto y esta función la descarga de la tienda, identificándose como SuperCompara (no se hace
// pasar por un navegador ni por la web de la tienda). Si la tienda no la da, la app usa la de otra tienda o la de
// Open Food Facts. Solo fotos de las tiendas y de Open Food Facts; nada más.
// Despliegue: Edge Functions → Deploy a new function → nombre "img" → pegar esto → en Details, "Verify JWT" desactivado
// (una etiqueta <img> no puede enviar la sesión).

const HOSTS = new Set([
  "cdn-consum.aktiosdigitalservices.com", "prod-mercadona.imgix.net", "www.dia.es",
  "images.openfoodfacts.org", "static.openfoodfacts.org",
]);
const MAX = 2 * 1024 * 1024;
const cors = {"Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin"};
const fail = (status: number, msg: string) =>
  new Response(msg, {status, headers: {...cors, "Content-Type": "text/plain", "Cache-Control": "public, max-age=3600"}});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, {headers: {...cors, "Access-Control-Allow-Methods": "GET"}});
  if (req.method !== "GET") return fail(405, "Solo GET");
  let u: URL;
  try { u = new URL(new URL(req.url).searchParams.get("u") || ""); } catch { return fail(400, "Falta la dirección de la foto"); }
  if (u.protocol !== "https:" || !HOSTS.has(u.hostname)) return fail(403, "Solo fotos de las tiendas");
  try {
    const r = await fetch(u, {
      headers: {"User-Agent": "SuperCompara/1.0 (comparador de precios personal)", "Accept": "image/*"},
      redirect: "follow",
    });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) return fail(502, `La tienda respondió ${r.status}`);
    const body = await r.arrayBuffer();
    if (body.byteLength > MAX) return fail(413, "Foto demasiado grande");
    return new Response(body, {headers: {...cors, "Content-Type": type, "Cache-Control": "public, max-age=2592000, immutable"}});
  } catch (e) {
    return fail(502, "No se pudo descargar la foto");
  }
});
