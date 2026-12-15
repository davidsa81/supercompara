# Configurar Supabase para SuperCompara

Unos 15 minutos, todo desde el navegador. Nada de esto requiere instalar programas.

## 1. Crear el proyecto
1. En https://supabase.com/dashboard pulsa **New project**.
2. Nombre: `supercompara`. Región: **Central EU (Frankfurt)** o **West EU (Paris)**.
3. Guarda la contraseña de la base de datos en un sitio seguro (no hace falta pasármela).

## 2. Crear las tablas
1. Menú izquierdo → **SQL Editor** → **New query**.
2. Copia todo el contenido de [`schema.sql`](schema.sql), pégalo y pulsa **Run**.
3. Debe terminar con "Success. No rows returned". Se puede volver a ejecutar sin problema.

## 3. Configurar el acceso por email
1. **Authentication → URL Configuration**:
   - **Site URL**: `https://davidsa81.github.io/supercompara/`
   - **Redirect URLs** → Add URL: `https://davidsa81.github.io/supercompara/**`
2. **Authentication → Sign In / Providers → Email**: déjalo activado y con **Confirm email** activado.

> El email que envía Supabase de serie solo permite unos pocos correos por hora. Para la familia sobra; para publicarla habrá que conectar un servicio de correo (SMTP), lo vemos en su momento.

## 4. Clave de la IA (la que prefieras)
Sirve la de cualquiera de estos; la función reconoce de cuál es por cómo empieza:

| Proveedor | Dónde se crea | Empieza por | Modelo por defecto |
|---|---|---|---|
| OpenAI (ChatGPT) | https://platform.openai.com/api-keys | `sk-proj-…` / `sk-…` | `gpt-5-mini` |
| Anthropic (Claude) | https://console.anthropic.com | `sk-ant-…` | `claude-opus-5-5` |
| Google (Gemini) | https://aistudio.google.com/apikey | `AIza…` | `gemini-2.5-flash` |
| OpenRouter | https://openrouter.ai/keys | `sk-or-…` | `openai/gpt-5-mini` |

1. Crea la clave y comprueba que la cuenta tiene saldo (la API se paga aparte de ChatGPT Plus).
2. Pon un **límite de gasto mensual** en la web del proveedor (por ejemplo 10 €).
3. Esta clave **no me la pases a mí ni la pongas en la app**: va como secreto en Supabase (paso siguiente).

## 5. Función que lee los tickets
1. Menú izquierdo → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Nombre de la función: `scan-ticket` (exactamente así).
3. Borra el código de ejemplo, pega todo el contenido de [`functions/scan-ticket/index.ts`](functions/scan-ticket/index.ts) y pulsa **Deploy function**.
4. **Edge Functions → Secrets** → **Add new secret**:
   - `AI_API_KEY` = la clave del paso 4. (Si ya la guardaste como `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` o `GEMINI_API_KEY`, también vale.)
   - Opcionales:
     - `AI_MODEL`: otro modelo del mismo proveedor (p. ej. `gpt-4.1-mini`, `gpt-5`, `claude-sonnet-5-5`, `gemini-2.5-pro`). Úsalo si sale el aviso de que el modelo no está disponible en tu cuenta.
     - `AI_PROVIDER` (`openai`, `anthropic` o `gemini`) y `AI_BASE_URL`: para servicios compatibles con OpenAI como Mistral (`https://api.mistral.ai/v1`), DeepSeek o Groq.
     - `ANTHROPIC_EFFORT` (solo Claude, por defecto `low`), `FREE_SCANS_PER_MONTH` (por defecto 3) y `PREMIUM_SCANS_PER_MONTH` (por defecto 100).

## 6. Lo que necesito que me pases
En **Project Settings → API Keys** (o el botón **Connect** de arriba):
- **Project URL** (algo como `https://abcdefgh.supabase.co`)
- La clave **anon** o **publishable** (empieza por `eyJ…` o `sb_publishable_…`)

Estas dos son públicas por diseño: van dentro de la app y la seguridad la ponen las reglas del paso 2.
**Nunca** me pases ni publiques la clave **service_role** ni la **secret** (`sb_secret_…`).

## 7. Precios automáticos (Mercadona, Consum, Dia, Lidl y Aldi)
Cada noche el servidor recorre las tiendas online de Mercadona (precios de tu código postal), Consum y Dia, y las ofertas de la semana de Lidl y Aldi (sus webs no ponen precio al resto; Lidl con precios de la provincia de Murcia), y actualiza los precios de los productos vinculados. Carrefour bloquea la lectura automática de su web, así que queda fuera por ahora.
1. **Edge Functions → Deploy a new function → Via Editor**, nombre `sync-prices`, pega [`functions/sync-prices/index.ts`](functions/sync-prices/index.ts) y **Deploy function**.
2. En los ajustes de `sync-prices` **desactiva "Verify JWT"** (la llama la base de datos con su propia clave secreta).
3. **SQL Editor**: pega [`precios-automaticos.sql`](precios-automaticos.sql) y **Run** (crea las tablas y programa la tarea nocturna).
4. Primera vez, a mano: `select public.kick_sync(true);` (unos 5 minutos). Ver cómo va: `select cycle_date, finished_at, jsonb_array_length(queue) as pendiente, info from public.sync_state;`

Opcionales en Secrets: `SYNC_POSTAL_CODE` (por defecto 30510), `SYNC_STORES` (por defecto `mercadona,consum,dia,lidl,aldi`), `SYNC_LIDL_PROVINCE` (por defecto Murcia), `SYNC_EAN_PER_DAY` (por defecto 600).

## 8. Avisos de bajada de precio
**SQL Editor**: pega [`alertas.sql`](alertas.sql) y **Run**. Guarda en tu cuenta los productos que vigilas con la campanita 🔔 y su precio objetivo (sin este paso se quedan solo en el dispositivo).

## 9. Reduflación
**SQL Editor**: pega [`reduflacion.sql`](reduflacion.sql) y **Run** (después de `precios-automaticos.sql`). Desde la noche siguiente, la sincronización apunta los productos de las tiendas que pasan a traer menos cantidad sin bajar el precio en proporción.

## 10. Fotos automáticas de los productos
**SQL Editor**: pega [`imagenes.sql`](imagenes.sql) y **Run** (después de `precios-automaticos.sql`). Pone foto a los productos que no tienen (tienda vinculada, mismo código de barras o el más parecido del catálogo por nombre) y lo repite cada noche. Prefiere las fotos de Mercadona, luego Dia, otras tiendas y Consum; Open Food Facts solo en último lugar. Las tuyas no se tocan.

## 11. Fotos de Consum (función `img`)
**Edge Functions → Deploy a new function**, nombre `img`, pega [`functions/img/index.ts`](functions/img/index.ts) y **Deploy**. En **Details**, desactiva **Verify JWT**. Intenta descargar las fotos de Consum que no se ven en la app, identificándose como SuperCompara; si no las da, la app usa la de otra tienda o la de Open Food Facts (solo fotos de las tiendas y de Open Food Facts).

## 12. Probar más tiendas (opcional)
**Edge Functions → Deploy a new function**, nombre `probar-tiendas`, pega [`functions/probar-tiendas/index.ts`](functions/probar-tiendas/index.ts), **Deploy** y desactiva **Verify JWT**. Ábrela en el navegador: dice si los catálogos de Alcampo, Eroski y El Corte Inglés se pueden leer respetando su `robots.txt`. Luego se puede borrar.

## 13. Avisar de un precio erróneo
**SQL Editor → New query**, pega [`avisos-precios.sql`](avisos-precios.sql) y **Run**. Añade el botón ⚠︎ junto a cada precio en la ficha del producto: el precio avisado deja de contar (para quien avisa al momento, para todos con 2 avisos). Para revisarlos en **Ajustes → Precios avisados**, hazte administrador:
`update public.profiles set is_admin = true where id = (select id from auth.users where email = 'TU_EMAIL');`

## Hacer Premium a alguien (hasta que montemos los pagos)
**Table Editor → profiles** → en la fila de la persona cambia `plan` a `premium`. Opcional: `premium_until` con la fecha de fin.

## Ver cuánto cuesta la IA de verdad
En **SQL Editor**:
```sql
select date_trunc('month', created_at) as mes, model, count(*) as tickets,
       sum(input_tokens) as entrada, sum(output_tokens) as salida
from ai_usage group by 1, 2 order by 1 desc;
```
La columna `model` dice proveedor y modelo (p. ej. `openai:gpt-5-mini`). Multiplica por el precio por millón de tokens que publica ese proveedor (Claude: Opus 5.5 4 $ / 20 $, Sonnet 5.5 2 $ / 10 $, Haiku 5.5 0,10 $ / 0,50 $).
