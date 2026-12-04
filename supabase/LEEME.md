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

## 4. Clave de la IA (Anthropic)
1. En https://console.anthropic.com crea una cuenta, añade saldo (5–10 € para empezar) y crea una **API key**.
2. En **Settings → Limits** pon un **límite de gasto mensual** (por ejemplo 10 €). Así nunca te llevarás un susto.
3. Esta clave **no me la pases a mí ni la pongas en la app**: va como secreto en Supabase (paso siguiente).

## 5. Función que lee los tickets
1. Menú izquierdo → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Nombre de la función: `scan-ticket` (exactamente así).
3. Borra el código de ejemplo, pega todo el contenido de [`functions/scan-ticket/index.ts`](functions/scan-ticket/index.ts) y pulsa **Deploy function**.
4. **Edge Functions → Secrets** → **Add new secret**:
   - `ANTHROPIC_API_KEY` = la clave del paso 4.
   - Opcionales: `ANTHROPIC_MODEL` (por defecto `claude-opus-5-5`), `FREE_SCANS_PER_MONTH` (por defecto 3) y `PREMIUM_SCANS_PER_MONTH` (por defecto 100).

## 6. Lo que necesito que me pases
En **Project Settings → API Keys** (o el botón **Connect** de arriba):
- **Project URL** (algo como `https://abcdefgh.supabase.co`)
- La clave **anon** o **publishable** (empieza por `eyJ…` o `sb_publishable_…`)

Estas dos son públicas por diseño: van dentro de la app y la seguridad la ponen las reglas del paso 2.
**Nunca** me pases ni publiques la clave **service_role** ni la **secret** (`sb_secret_…`).

## Hacer Premium a alguien (hasta que montemos los pagos)
**Table Editor → profiles** → en la fila de la persona cambia `plan` a `premium`. Opcional: `premium_until` con la fecha de fin.

## Ver cuánto cuesta la IA de verdad
En **SQL Editor**:
```sql
select date_trunc('month', created_at) as mes, model, count(*) as tickets,
       sum(input_tokens) as entrada, sum(output_tokens) as salida
from ai_usage group by 1, 2 order by 1 desc;
```
Multiplica por el precio del modelo (por millón de tokens): Opus 5.5 4 $ / 20 $, Sonnet 5.5 2 $ / 10 $, Haiku 5.5 0,10 $ / 0,50 $.
