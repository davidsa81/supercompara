// SuperCompara · función "scan-ticket" (Supabase Edge Function)
// Lee un ticket (fotos o PDF) con Claude y devuelve sus líneas en JSON.
// La clave de Anthropic vive aquí, como secreto del servidor: nunca llega al móvil.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY        obligatorio
//   ANTHROPIC_MODEL          opcional, por defecto claude-opus-5-5
//   ANTHROPIC_EFFORT         opcional: low | medium | high (por defecto low: transcribir un ticket no necesita
//                            razonar mucho y así responde antes)
//   FREE_SCANS_PER_MONTH     opcional, por defecto 3
//   PREMIUM_SCANS_PER_MONTH  opcional, por defecto 100 (uso razonable, para controlar el coste)

import Anthropic from "npm:@anthropic-ai/sdk@1.11.0";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const STORES = ["mercadona", "consum", "carrefour", "lidl", "aldi", "dia", "alcampo", "eroski", "supercor", "otro"];
const CATS = ["Frutas y verduras", "Carne y pescado", "Lácteos y huevos", "Panadería", "Despensa", "Bebidas", "Congelados", "Limpieza", "Higiene", "Bebé y mascotas", "Otros"];
const UNITS = ["ud", "kg", "g", "l", "ml"];

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["store", "store_name", "date", "total", "lines"],
  properties: {
    store: { type: "string", enum: STORES },
    store_name: { type: "string" },
    date: { type: "string", description: "YYYY-MM-DD o cadena vacía" },
    total: { type: "number" },
    lines: {
      type: "array", items: {
        type: "object", additionalProperties: false,
        required: ["raw", "name", "brand", "category", "qty", "weighed", "unit_price", "total", "amount", "unit"],
        properties: {
          raw: { type: "string" }, name: { type: "string" }, brand: { type: "string" },
          category: { type: "string", enum: CATS },
          qty: { type: "number" }, weighed: { type: "boolean" }, unit_price: { type: "number" }, total: { type: "number" },
          amount: { type: "number" }, unit: { type: "string", enum: UNITS },
        },
      },
    },
  },
};

const PROMPT = `Es un ticket de compra de un supermercado español. Puede venir en varias imágenes: son capturas consecutivas del mismo ticket y suelen solaparse; cada producto debe aparecer UNA sola vez (no dupliques las líneas que se ven en dos imágenes).
Extrae cada línea de producto:
- raw: el texto del artículo tal cual aparece en el ticket.
- name: nombre GENÉRICO en español, sin marca y sin abreviaturas, con mayúscula inicial (p. ej. "L.CALC.ENT.CONSUM1L" -> "Leche entera con calcio", "TOM.FRITO CONSU.P-3" -> "Tomate frito").
- brand: marca si se deduce (Hacendado, Deliplus, Consum, Milbona, Gullón…); si no, "".
- qty: unidades compradas. Si la cantidad tiene decimales (p. ej. "0,235") es un producto al peso: qty son los kg y weighed=true.
- unit_price: precio de una unidad (o €/kg si weighed). total: importe de la línea.
- amount y unit: tamaño del envase si se deduce (1L -> 1 "l", 500GR -> 500 "g", P6 o P-4 -> 6 o 4 "ud" si es un pack); si no, 1 y "ud". Para pesados: 1 y "kg".
- Si debajo de una línea aparece un descuento, réstalo del total de esa línea.
- No incluyas totales, IVA, formas de pago, bolsas, ni líneas de puntos o "Acumula al cheque".
- store: cadena del supermercado ("otro" si no está en la lista). date: fecha del ticket en formato YYYY-MM-DD.`;

const MAX_BYTES = 15_000_000;
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    return await handle(req);
  } catch (e) {
    // Cualquier fallo inesperado vuelve con un mensaje claro (y queda en los logs de la función).
    console.error("scan-ticket", e);
    return json({ error: "internal", message: `Error interno de la función: ${e instanceof Error ? e.message : String(e)}` }, 500);
  }
});

async function handle(req: Request): Promise<Response> {
  const key = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (!key) return json({ error: "config", message: "Falta el secreto ANTHROPIC_API_KEY en Supabase (Edge Functions → Secrets)." }, 500);
  if (!key.startsWith("sk-ant-")) {
    return json({ error: "config", message: "El secreto ANTHROPIC_API_KEY no es una clave de Anthropic (deben empezar por sk-ant-). Las claves de ChatGPT/OpenAI no sirven." }, 500);
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // 1. ¿Quién llama?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(token);
  const user = auth?.user;
  if (!user) return json({ error: "auth", message: "Inicia sesión para escanear tickets." }, 401);

  // 2. ¿Le quedan escaneos este mes?
  const { data: prof } = await admin.from("profiles").select("plan, premium_until").eq("id", user.id).single();
  const premium = prof?.plan === "premium" && (!prof.premium_until || new Date(prof.premium_until) > new Date());
  const limit = Number(Deno.env.get(premium ? "PREMIUM_SCANS_PER_MONTH" : "FREE_SCANS_PER_MONTH") ?? (premium ? 100 : 3));
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const { count } = await admin.from("ai_usage").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).gte("created_at", start.toISOString());
  const used = count ?? 0;
  if (used >= limit) return json({ error: "quota", used, limit, premium }, 402);

  // 3. Validar lo que llega: hasta 6 imágenes o 1 PDF, en base64.
  const body = await req.json().catch(() => null) as { files?: { type: string; data: string }[] } | null;
  const files = Array.isArray(body?.files) ? body!.files : [];
  if (!files.length || files.length > 6) return json({ error: "input", message: "Envía entre 1 y 6 imágenes o un PDF." }, 400);
  let bytes = 0;
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const f of files) {
    if (typeof f?.data !== "string") return json({ error: "input" }, 400);
    bytes += f.data.length * 0.75;
    if (f.type === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
    else if (IMG_TYPES.includes(f.type)) content.push({ type: "image", source: { type: "base64", media_type: f.type as "image/jpeg", data: f.data } });
    else return json({ error: "input", message: "Formato no admitido." }, 400);
  }
  if (bytes > MAX_BYTES) return json({ error: "input", message: "Archivos demasiado grandes." }, 413);
  content.push({ type: "text", text: PROMPT });

  // 4. Leer el ticket con Claude.
  const model = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-opus-5-5";
  const client = new Anthropic({ apiKey: key });
  const effort = Deno.env.get("ANTHROPIC_EFFORT") ?? "low";
  const params: Record<string, unknown> = {
    model, max_tokens: 32000,
    output_config: { effort, format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  };
  // Si el modelo rechaza la petición, la API la reintenta con otro (Haiku no lo admite).
  if (!model.includes("haiku")) { params.betas = ["server-side-fallback-2026-07-01"]; params.fallbacks = "default"; }

  let r;
  const t0 = Date.now();
  try {
    // En streaming la conexión con Anthropic no se queda parada mientras escribe un ticket largo.
    r = await client.beta.messages.stream(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "config", message: "La clave ANTHROPIC_API_KEY no es válida." }, 500);
    if (e instanceof Anthropic.PermissionDeniedError) return json({ error: "config", message: "La clave de Anthropic no tiene permiso o no hay saldo." }, 500);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "busy", message: "Servicio de IA saturado, prueba en un minuto." }, 503);
    if (e instanceof Anthropic.BadRequestError) { console.error("anthropic 400", e.message); return json({ error: "ai", message: `La IA rechazó la petición: ${e.message}` }, 502); }
    if (e instanceof Anthropic.APIError) { console.error("anthropic", e.status, e.message); return json({ error: "ai", message: `Error del servicio de IA (${e.status ?? "sin conexión"}).` }, 502); }
    throw e;
  }
  console.log(`ticket leído en ${Math.round((Date.now() - t0) / 1000)} s, modelo ${r.model}, tokens ${r.usage.input_tokens}/${r.usage.output_tokens}`);
  if (r.stop_reason === "refusal") return json({ error: "ai", message: "No se ha podido procesar este ticket." }, 422);
  if (r.stop_reason === "max_tokens") return json({ error: "ai", message: "Ticket demasiado largo." }, 422);
  const text = r.content.find((b) => b.type === "text");
  let ticket;
  try { ticket = JSON.parse(text && "text" in text ? text.text : ""); }
  catch { return json({ error: "ai", message: "Respuesta no válida." }, 502); }

  // 5. Apuntar el uso (cuenta para el límite y permite ver el coste real).
  await admin.from("ai_usage").insert({
    user_id: user.id, model: r.model,
    input_tokens: r.usage.input_tokens ?? 0, output_tokens: r.usage.output_tokens ?? 0,
  });
  return json({ ticket, used: used + 1, limit, premium });
}
