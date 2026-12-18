// SuperCompara · función "scan-ticket" (Supabase Edge Function)
// Lee un ticket (fotos o PDF) con IA y devuelve sus líneas en JSON.
// Sirve cualquier proveedor: OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini) o un servicio compatible con OpenAI
// (OpenRouter, Mistral, DeepSeek, Groq…). La clave vive aquí, como secreto del servidor: nunca llega al móvil.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   AI_API_KEY               la clave del proveedor (vale también con el nombre OPENAI_API_KEY, ANTHROPIC_API_KEY o GEMINI_API_KEY)
//   AI_PROVIDER              opcional: openai | anthropic | gemini. Si no se pone, se deduce de la clave:
//                              sk-ant-… → Anthropic · AIza… → Gemini · sk-or-… → OpenRouter · cualquier otra → OpenAI
//   AI_MODEL                 opcional. Por defecto: gpt-5-mini (OpenAI), claude-opus-5-5 (Anthropic), gemini-2.5-flash (Gemini)
//   AI_BASE_URL              opcional, solo para servicios compatibles con OpenAI (p. ej. https://api.mistral.ai/v1)
//   AI_TIMEOUT_SECONDS       opcional, por defecto 130 (Supabase corta a los ~150 s)
//   ANTHROPIC_EFFORT         opcional: low | medium | high (por defecto low)
//   FREE_SCANS_PER_MONTH     opcional, por defecto 3
//   PREMIUM_SCANS_PER_MONTH  opcional, por defecto 100 (uso razonable, para controlar el coste)

// Sin librerías externas: solo llamadas web (fetch), para que la función arranque siempre.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const STORES = ["mercadona", "consum", "carrefour", "lidl", "aldi", "dia", "alcampo", "eroski", "supercor",
  "hipercor", "elcorteingles", "costco", "familycash", "hiperber", "masymas", "ahorramas", "bm", "coviran", "spar", "lupa", "otro"];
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
- raw: la línea del artículo tal cual aparece en el ticket, INCLUIDA la cantidad del principio (p. ej. "0,235 AÑOJO GUISAR").
- name: nombre GENÉRICO en español, sin marca y sin abreviaturas, con mayúscula inicial (p. ej. "L.CALC.ENT.CONSUM1L" -> "Leche entera con calcio", "TOM.FRITO CONSU.P-3" -> "Tomate frito").
- brand: marca si se deduce (Hacendado, Deliplus, Consum, Milbona, Gullón…); si no, "".
- qty: unidades compradas. Si la cantidad tiene decimales (p. ej. "0,235") es un producto al peso: qty son los kg y weighed=true.
- unit_price: precio de una unidad (o €/kg si weighed). total: importe de la línea.
- Tickets de Consum (columnas CANT ARTICULO PVP EUROS): una CANT con decimales (0,235 AÑOJO GUISAR 4,22) es lo pesado en el mostrador de carne, charcutería o quesos: qty=0.235, weighed=true, total=4.22 y unit_price = total/qty (17.957 €/kg), amount 1 y unit "kg". El último número es el importe, nunca el €/kg.
- Fruta, verdura, carne y pescado vendidos al peso: weighed=true, qty en kg (si el ticket pone 300 g, qty=0.3) y unit_price en €/kg.
- amount y unit: tamaño del envase si se deduce (1L -> 1 "l", 500GR -> 500 "g", P6 o P-4 -> 6 o 4 "ud" si es un pack); si no, 1 y "ud". Para pesados: 1 y "kg".
- Si debajo de una línea aparece un descuento, réstalo del total de esa línea.
- No incluyas totales, IVA, formas de pago, bolsas, ni líneas de puntos o "Acumula al cheque".
- store: cadena del supermercado ("otro" si no está en la lista). date: fecha del ticket en formato YYYY-MM-DD.`;

const MAX_BYTES = 15_000_000;
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];
const env = (k: string) => (Deno.env.get(k) ?? "").trim().replace(/^["']|["']$/g, "").trim();

type File64 = { type: string; data: string };
type Result = { ticket: unknown; model: string; inTok: number; outTok: number };
// Error con un mensaje ya pensado para la persona que usa la app.
class AIError extends Error {
  status: number; code: string;
  constructor(message: string, status = 502, code = "ai") { super(message); this.status = status; this.code = code; }
}
// Supabase corta la función a los ~150 s sin avisar; cortamos antes para poder devolver un mensaje claro.
const AI_TIMEOUT_MS = Number(env("AI_TIMEOUT_SECONDS") || 130) * 1000;
const timeoutError = () => new AIError(`La IA tardó más de ${Math.round(AI_TIMEOUT_MS / 1000)} s en leer el ticket. Prueba con menos capturas o con un modelo más rápido (secreto AI_MODEL, p. ej. gpt-4.1-mini).`, 504, "timeout");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // GET: comprobación rápida de que la función arranca y qué IA usará (sin mostrar la clave).
  if (req.method === "GET") {
    try { const ai = provider(); sb(); return json({ ok: true, provider: ai.kind, model: ai.model }); }
    catch (e) { return json({ ok: false, message: e instanceof Error ? e.message : String(e) }); }
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    return await handle(req);
  } catch (e) {
    if (e instanceof AIError) return json({ error: e.code, message: e.message }, e.status);
    // Cualquier fallo inesperado vuelve con un mensaje claro (y queda en los logs de la función).
    console.error("scan-ticket", e);
    return json({ error: "internal", message: `Error interno de la función: ${e instanceof Error ? e.message : String(e)}` }, 500);
  }
});

// ¿Qué proveedor y qué modelo? Se deduce de la clave salvo que AI_PROVIDER diga otra cosa.
function provider() {
  const secret = ["AI_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"].find((k) => env(k)) ?? "AI_API_KEY";
  const key = env(secret);
  if (!key) throw new AIError("Falta la clave de la IA: añade el secreto AI_API_KEY en Supabase (Edge Functions → Secrets).", 500, "config");
  let kind = env("AI_PROVIDER").toLowerCase();
  if (!kind) kind = key.startsWith("sk-ant-") ? "anthropic" : key.startsWith("AIza") ? "gemini" : "openai";
  if (!["openai", "anthropic", "gemini"].includes(kind)) throw new AIError(`AI_PROVIDER "${kind}" no válido: usa openai, anthropic o gemini.`, 500, "config");
  let base = env("AI_BASE_URL") || env("OPENAI_BASE_URL");
  if (!base && kind === "openai") base = key.startsWith("sk-or-") ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
  const model = env("AI_MODEL") || (kind === "anthropic" ? env("ANTHROPIC_MODEL") : "") ||
    { openai: key.startsWith("sk-or-") ? "openai/gpt-5-mini" : "gpt-5-mini", anthropic: "claude-opus-5-5", gemini: "gemini-2.5-flash" }[kind]!;
  return { kind, key, model, base: base.replace(/\/+$/, ""), secret };
}

async function handle(req: Request): Promise<Response> {
  const ai = provider();

  // 1. ¿Quién llama?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const user = await getUser(token);
  if (!user) return json({ error: "auth", message: "Inicia sesión para escanear tickets." }, 401);

  // 2. ¿Le quedan escaneos este mes?
  const prof = (await db(`profiles?id=eq.${user.id}&select=plan,premium_until`))?.[0];
  const premium = prof?.plan === "premium" && (!prof.premium_until || new Date(prof.premium_until) > new Date());
  const limit = Number(Deno.env.get(premium ? "PREMIUM_SCANS_PER_MONTH" : "FREE_SCANS_PER_MONTH") ?? (premium ? 100 : 3));
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const used = await countRows(`ai_usage?select=id&user_id=eq.${user.id}&created_at=gte.${encodeURIComponent(start.toISOString())}`);
  if (used >= limit) return json({ error: "quota", used, limit, premium }, 402);

  // 3. Validar lo que llega: hasta 6 imágenes o PDF, en base64.
  const body = await req.json().catch(() => null) as { files?: File64[] } | null;
  const files = Array.isArray(body?.files) ? body!.files : [];
  if (!files.length || files.length > 6) return json({ error: "input", message: "Envía entre 1 y 6 imágenes o un PDF." }, 400);
  let bytes = 0;
  for (const f of files) {
    if (typeof f?.data !== "string") return json({ error: "input" }, 400);
    if (f.type !== "application/pdf" && !IMG_TYPES.includes(f.type)) return json({ error: "input", message: "Formato no admitido." }, 400);
    bytes += f.data.length * 0.75;
  }
  if (bytes > MAX_BYTES) return json({ error: "input", message: "Archivos demasiado grandes." }, 413);

  // 4. Leer el ticket con la IA elegida.
  const t0 = Date.now();
  deadline = t0 + AI_TIMEOUT_MS;
  const r = ai.kind === "anthropic" ? await withAnthropic(ai, files)
    : ai.kind === "gemini" ? await withGemini(ai, files) : await withOpenAI(ai, files);
  console.log(`ticket leído en ${Math.round((Date.now() - t0) / 1000)} s, ${ai.kind}:${r.model}, tokens ${r.inTok}/${r.outTok}`);
  const ticket = normalize(r.ticket);

  // 5. Apuntar el uso (cuenta para el límite y permite ver el coste real).
  await db("ai_usage", { user_id: user.id, model: `${ai.kind}:${r.model}`, input_tokens: r.inTok, output_tokens: r.outTok });
  return json({ ticket, used: used + 1, limit, premium });
}

// ---- Supabase por su API web (Auth y PostgREST) con la clave de servicio que Supabase pone en la función ----
function sb() {
  const url = env("SUPABASE_URL"), key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new AIError("La función no tiene SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (Supabase las pone solas al desplegar).", 500, "config");
  // Claves nuevas (sb_secret_…) van solo en "apikey"; las antiguas (eyJ…) también como Bearer.
  return { url, headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) } as Record<string, string> };
}
async function getUser(token: string): Promise<{ id: string } | null> {
  if (!token) return null;
  const { url, headers } = sb();
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: headers.apikey, Authorization: `Bearer ${token}` } });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const u = await res.json();
  return u?.id ? { id: String(u.id) } : null;
}
async function db(path: string, insert?: unknown) {
  const { url, headers } = sb();
  const res = await fetch(`${url}/rest/v1/${path}`, insert === undefined ? { headers }
    : { method: "POST", headers: { ...headers, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(insert) });
  const text = await res.text();
  if (!res.ok) { console.error("db", path.split("?")[0], res.status, text.slice(0, 300)); throw new Error(`Base de datos (${res.status}): ${text.slice(0, 200)}`); }
  return text ? JSON.parse(text) : null;
}
async function countRows(path: string) {
  const { url, headers } = sb();
  const res = await fetch(`${url}/rest/v1/${path}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } });
  if (!res.ok) throw new Error(`Base de datos (${res.status}) al contar el uso.`);
  return Number((res.headers.get("content-range") ?? "").split("/")[1]) || 0;
}

type AI = ReturnType<typeof provider>;
let deadline = 0;
const SCHEMA_TEXT = `\nResponde SOLO con un objeto JSON (sin texto alrededor) que cumpla este esquema JSON:\n${JSON.stringify(SCHEMA)}`;

function parse(text: string) {
  const s = text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(s); } catch { /* sigue */ }
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  try { if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1)); } catch { /* sigue */ }
  throw new AIError("La IA devolvió una respuesta que no se pudo interpretar. Prueba de nuevo.");
}

// Deja el resultado siempre con la forma que espera la app, aunque el modelo se salga un poco del esquema.
function normalize(t: any) {
  const num = (x: unknown) => { const n = typeof x === "string" ? parseFloat(x.replace(",", ".")) : Number(x); return Number.isFinite(n) ? n : 0; };
  const str = (x: unknown) => (x == null ? "" : String(x));
  const pick = (x: unknown, list: string[], def: string) => { const v = str(x).toLowerCase(); return list.find((o) => o.toLowerCase() === v) ?? def; };
  const lines = Array.isArray(t?.lines) ? t.lines : [];
  return {
    store: pick(t?.store, STORES, "otro"), store_name: str(t?.store_name), date: /^\d{4}-\d{2}-\d{2}$/.test(str(t?.date)) ? str(t.date) : "",
    total: num(t?.total),
    lines: lines.filter((l: any) => l && (l.raw || l.name)).map((l: any) => ({
      raw: str(l.raw || l.name), name: str(l.name || l.raw), brand: str(l.brand), category: pick(l.category, CATS, "Otros"),
      qty: num(l.qty) || 1, weighed: l.weighed === true || l.weighed === "true", unit_price: num(l.unit_price), total: num(l.total),
      amount: num(l.amount) || 1, unit: pick(l.unit, UNITS, "ud"),
    })),
  };
}

// Traduce los errores HTTP de cualquier proveedor a mensajes útiles.
function httpError(ai: AI, status: number, detail: string): AIError {
  const d = detail.toLowerCase();
  // El nombre del secreto no manda: el proveedor sale de cómo empieza la clave. Si no cuadran, se dice.
  const who = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini" }[ai.kind] +
    (ai.secret === "ANTHROPIC_API_KEY" && ai.kind !== "anthropic" ? ` (el secreto ANTHROPIC_API_KEY tiene una clave de ${ai.kind === "gemini" ? "Gemini" : "OpenAI"}: las de Anthropic empiezan por sk-ant-)` : "");
  console.error(ai.kind, status, detail.slice(0, 500));
  if (status === 401 || (status === 400 && /api key not valid|invalid api key|api_key_invalid/.test(d)))
    return new AIError(`La clave de ${who} no es válida. Revisa el secreto ${ai.secret}.`, 500, "config");
  if (/insufficient_quota|credit balance|billing|exceeded your current quota|payment/.test(d))
    return new AIError(`La cuenta de ${who} no tiene saldo o superó su límite de gasto.`, 500, "config");
  if (status === 404 || /model_not_found|does not exist|not have access to (the )?model|not found for api version|unknown model|invalid model/.test(d))
    return new AIError(`El modelo "${ai.model}" no está disponible en tu cuenta de ${who}. Pon otro en el secreto AI_MODEL.`, 500, "config");
  if (status === 403) return new AIError(`La clave de ${who} no tiene permiso para usar "${ai.model}".`, 500, "config");
  if (status === 429) return new AIError("Servicio de IA saturado, prueba en un minuto.", 503, "busy");
  if (status === 400 || status === 422) return new AIError(`La IA rechazó la petición: ${detail.slice(0, 300)}`);
  return new AIError(`Error del servicio de IA (${status}).`);
}

async function post(ai: AI, url: string, headers: Record<string, string>, body: unknown) {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(Math.max(5000, deadline - Date.now())) });
  } catch (e) {
    if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) throw timeoutError();
    throw new AIError(`No se pudo conectar con el servicio de IA (${e instanceof Error ? e.message : e}).`);
  }
  const text = await res.text();
  if (!res.ok) throw Object.assign(httpError(ai, res.status, text), { raw: text, httpStatus: res.status });
  try { return JSON.parse(text); } catch { throw new AIError("Respuesta no válida del servicio de IA."); }
}

// ---- OpenAI y compatibles (OpenRouter, Mistral, DeepSeek, Groq, Together…) ----
// Si la cuenta no tiene el modelo (cuentas nuevas o proyectos con modelos limitados), se prueba con el siguiente.
const OPENAI_MODELS = ["gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini"];
const noModel = (e: unknown) => { const st = (e as { httpStatus?: number }).httpStatus, raw = String((e as { raw?: string }).raw ?? "").toLowerCase();
  return st === 404 || /model_not_found|does not exist|not have access to (the )?model|unknown model|invalid model/.test(raw) || (st === 403 && /model/.test(raw)); };
async function withOpenAI(ai: AI, files: File64[]): Promise<Result> {
  const known = /api\.openai\.com|openrouter\.ai/.test(ai.base), pre = ai.base.includes("openrouter") ? "openai/" : "";
  const models = known ? [ai.model, ...OPENAI_MODELS.map((m) => pre + m).filter((m) => m !== ai.model)] : [ai.model];
  for (let i = 0; ; i++) {
    try { return await withOpenAIModel({ ...ai, model: models[i] }, files); }
    catch (e) {
      if (i + 1 >= models.length || !noModel(e)) { if (i > 0 && noModel(e)) throw new AIError(`Tu cuenta de OpenAI no tiene ninguno de estos modelos: ${models.join(", ")}. Pon uno que tengas en el secreto AI_MODEL.`, 500, "config"); throw e; }
      console.warn(`Modelo ${models[i]} no disponible; se prueba ${models[i + 1]}`);
    }
  }
}
async function withOpenAIModel(ai: AI, files: File64[]): Promise<Result> {
  const content: unknown[] = files.map((f) => f.type === "application/pdf"
    ? { type: "file", file: { filename: "ticket.pdf", file_data: `data:application/pdf;base64,${f.data}` } }
    : { type: "image_url", image_url: { url: `data:${f.type};base64,${f.data}`, detail: "high" } });
  // Transcribir un ticket no necesita razonar: en los modelos que razonan se pide el mínimo (mucho más rápido).
  const m = ai.model.replace(/^openai\//, "");
  let effort: string | null = /^gpt-5(-mini|-nano)?$/.test(m) ? "minimal" : /^(gpt-5|o\d)/.test(m) ? "low" : null;
  let strict = true;
  const url = `${ai.base}/chat/completions`, h = { Authorization: `Bearer ${ai.key}` };
  let r;
  for (let i = 0; ; i++) {
    const body: Record<string, unknown> = {
      model: ai.model,
      messages: [{ role: "user", content: [...content, { type: "text", text: PROMPT + (strict ? "" : SCHEMA_TEXT) }] }],
      response_format: strict ? { type: "json_schema", json_schema: { name: "ticket", strict: true, schema: SCHEMA } } : { type: "json_object" },
      max_completion_tokens: 32000,
    };
    if (effort) body.reasoning_effort = effort;
    try { r = await post(ai, url, h, body); break; }
    catch (e) {
      // Si el modelo o el servicio no admite algún parámetro, se reintenta sin él.
      const raw = String((e as { raw?: string }).raw ?? "");
      if ((e as { httpStatus?: number }).httpStatus !== 400 || i > 2) throw e;
      if (effort && /reasoning/i.test(raw)) effort = effort === "minimal" ? "low" : null;
      else if (strict && /response_format|json_schema|schema/i.test(raw)) strict = false;
      else throw e;
    }
  }
  const ch = r.choices?.[0];
  if (ch?.message?.refusal) throw new AIError("La IA no ha querido procesar este ticket.", 422);
  if (ch?.finish_reason === "length") throw new AIError("Ticket demasiado largo.", 422);
  return { ticket: parse(ch?.message?.content ?? ""), model: r.model ?? ai.model, inTok: r.usage?.prompt_tokens ?? 0, outTok: r.usage?.completion_tokens ?? 0 };
}

// ---- Google Gemini ----
async function withGemini(ai: AI, files: File64[]): Promise<Result> {
  const parts = [...files.map((f) => ({ inline_data: { mime_type: f.type, data: f.data } })), { text: PROMPT + SCHEMA_TEXT }];
  const model = ai.model.replace(/^models\//, "");
  const r = await post(ai, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": ai.key },
    { contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32000 } });
  const c = r.candidates?.[0];
  if (!c) throw new AIError("La IA no ha querido procesar este ticket.", 422);
  if (c.finishReason === "MAX_TOKENS") throw new AIError("Ticket demasiado largo.", 422);
  const text = (c.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  return { ticket: parse(text), model, inTok: r.usageMetadata?.promptTokenCount ?? 0, outTok: r.usageMetadata?.candidatesTokenCount ?? 0 };
}

// ---- Anthropic (Claude) ----
async function withAnthropic(ai: AI, files: File64[]): Promise<Result> {
  const content: unknown[] = files.map((f) => f.type === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } }
    : { type: "image", source: { type: "base64", media_type: f.type, data: f.data } });
  content.push({ type: "text", text: PROMPT });
  const body: Record<string, unknown> = {
    model: ai.model, max_tokens: 16000,
    output_config: { effort: env("ANTHROPIC_EFFORT") || "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  };
  const h: Record<string, string> = { "x-api-key": ai.key, "anthropic-version": "2023-06-01" };
  // Si el modelo rechaza la petición, la API la reintenta con otro (Haiku no lo admite).
  if (!ai.model.includes("haiku")) { h["anthropic-beta"] = "server-side-fallback-2026-07-01"; body.fallbacks = "default"; }
  const r = await post(ai, "https://api.anthropic.com/v1/messages", h, body);
  if (r.stop_reason === "refusal") throw new AIError("No se ha podido procesar este ticket.", 422);
  if (r.stop_reason === "max_tokens") throw new AIError("Ticket demasiado largo.", 422);
  const text = (r.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  return { ticket: parse(text), model: r.model ?? ai.model, inTok: r.usage?.input_tokens ?? 0, outTok: r.usage?.output_tokens ?? 0 };
}
