# SuperCompara

App web instalable (PWA) para comparar precios entre supermercados españoles, optimizar la lista de la compra y analizar tickets.

## Qué hace (versión 0.8)
- **Catálogo visual**: cuadrícula con fotos (Open Food Facts o foto propia) e ilustración por categoría si no hay foto.
- **Código de barras**: cámara, foto o a mano; rellena nombre, marca, tamaño y foto desde Open Food Facts.
- **Precios por supermercado** con historial y **precio por unidad** (€/kg, €/L, €/ud).
- **Gráfico de evolución del precio** en cada tienda (3 meses, 6 meses, 1 año o todo) y botón **⚠︎ avisar de un precio erróneo** (deja de contar al comparar).
- **Productos genéricos**: "Leche entera 1 L" agrupa Hacendado, Consum, Milbona… para comparar marcas blancas.
- **Avisos de bajada de precio**: de lo que tienes en la lista, de lo que compras y de lo que marcas con la campanita (con precio objetivo opcional); también ofertas nuevas y mínimos de 3 meses. Se ven en Inicio y pueden llegar como notificación al abrir la app.
- **Fotos automáticas**: cada producto toma su foto del catálogo de las tiendas (vinculado, código de barras o el más parecido por nombre) o de Open Food Facts, sin tener que añadirla a mano.
- **Ofertas**: todas las ofertas del día de Mercadona, Consum, Dia, Lidl y Aldi con el descuento calculado, filtros por tienda y categoría, y primero las de lo que compras (también en Inicio, «Ofertas para ti»).
- **Reduflación**: detecta cuándo un producto trae menos cantidad por el mismo precio (en tu historial y en el catálogo de Mercadona, Consum y Dia) y calcula la subida escondida por kg, litro o unidad.
- **Panel de inicio por persona**: gasto del periodo frente al anterior, gasto por mes, por tienda y por categoría, cuánto te habría costado en otra tienda, productos en los que más gastas y precios que suben o bajan.
- **Lista optimizada por persona**: mejor tienda única, mejor combinación de 2 tiendas, mínimo absoluto y ahorro frente a tu súper habitual.
- **Tickets**:
  - Fotos (varias capturas, aunque se solapen) o PDF del ticket leídos con IA en el servidor, con la clave del proveedor que prefieras: OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), OpenRouter o cualquier servicio compatible con OpenAI.
  - Gratis: pegar el texto del ticket (Google Lens / Texto en vivo / ticket digital).
  - Pantalla de revisión; lo que relacionas se recuerda para el siguiente ticket de esa tienda.
  - Comparación "¿y en otros súper?" y gasto por mes.
- **Cuentas (Supabase)**: cada persona con su cuenta, su lista y sus tickets; el catálogo y los precios se comparten entre todos. Funciona también sin conexión (los cambios se envían al volver la cobertura) y sin cuenta (solo en el dispositivo).
- **Freemium**: la lectura de tickets con IA se hace en el servidor (la clave nunca está en la app), con un límite gratis al mes y más con Premium.
- **Precios automáticos**: cada noche se leen los catálogos online de Mercadona (precios de tu código postal), Consum y Dia (unos 20.000 productos), y las ofertas de la semana de Lidl y Aldi (sus webs no tienen más precios). Puedes buscar en ellos y añadir productos con foto y precio, o vincular tus productos para que su precio se actualice solo.
- **"Estoy en el súper"**: escanear y apuntar precios rápido.
- Funciona sin conexión; exportar e importar copia de seguridad (JSON).

Supermercados por defecto: Mercadona, Consum, Carrefour, Lidl, Aldi, Dia, Alcampo, Eroski y Supercor. También están, desactivados hasta que los actives en Ajustes: Hipercor, El Corte Inglés, Costco, Family Cash, Hiperber, Masymas, Ahorramas, BM, Covirán, Spar y Lupa.

## Probarla en local
```
python3 -m http.server 8080
```
Abre http://localhost:8080 (la cámara necesita https o localhost).

## Publicarla con GitHub Pages
En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, carpeta `/ (root)`**.
En un par de minutos estará en `https://davidsa81.github.io/supercompara/`. En Android, Chrome ofrecerá "Instalar app".

## Servidor (Supabase)
Guía paso a paso en [`supabase/LEEME.md`](supabase/LEEME.md): tablas y reglas de seguridad (`supabase/schema.sql`), función de lectura de tickets (`supabase/functions/scan-ticket`) y los dos datos que van en `config.js`.
Sin `config.js` configurado, la app funciona en modo local (y la lectura con IA usa una clave propia de OpenAI, Anthropic, Gemini u OpenRouter puesta en Ajustes).

## Hoja de ruta
- Más tiendas en los precios automáticos (Carrefour bloquea la lectura automática de su web; se probarán otras vías).
- Fase 4: notificaciones con la app cerrada (Web Push desde el servidor tras la sincronización nocturna).
- Después: pagos de Premium (Stripe en la web; Google Play Billing en la app de Play) y publicación en Google Play (TWA).
