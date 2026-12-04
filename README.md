# SuperCompara

App web instalable (PWA) para comparar precios entre supermercados españoles, optimizar la lista de la compra y analizar tickets.

## Qué hace (versión 0.2)
- **Catálogo visual**: cuadrícula con fotos (Open Food Facts o foto propia) e ilustración por categoría si no hay foto.
- **Código de barras**: cámara, foto o a mano; rellena nombre, marca, tamaño y foto desde Open Food Facts.
- **Precios por supermercado** con historial y **precio por unidad** (€/kg, €/L, €/ud).
- **Productos genéricos**: "Leche entera 1 L" agrupa Hacendado, Consum, Milbona… para comparar marcas blancas.
- **Lista optimizada por persona**: mejor tienda única, mejor combinación de 2 tiendas, mínimo absoluto y ahorro frente a tu súper habitual.
- **Tickets**:
  - Foto o PDF del ticket leído con IA (Claude, de Anthropic) con la clave de API de cada usuario.
  - Gratis: pegar el texto del ticket (Google Lens / Texto en vivo / ticket digital).
  - Pantalla de revisión; lo que relacionas se recuerda para el siguiente ticket de esa tienda.
  - Comparación "¿y en otros súper?" y gasto por mes.
- **Personas**: cada una con su lista y sus tickets; catálogo y precios comunes.
- **"Estoy en el súper"**: escanear y apuntar precios rápido.
- Funciona sin conexión; exportar e importar copia de seguridad (JSON).

Supermercados por defecto: Mercadona, Consum, Carrefour, Lidl, Aldi, Dia, Alcampo, Eroski y Supercor.

## Probarla en local
```
python3 -m http.server 8080
```
Abre http://localhost:8080 (la cámara necesita https o localhost).

## Publicarla con GitHub Pages
En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, carpeta `/ (root)`**.
En un par de minutos estará en `https://davidsa81.github.io/supercompara/`. En Android, Chrome ofrecerá "Instalar app".

## Lectura de tickets con IA
En **Ajustes** pega una clave de API de Anthropic (console.anthropic.com). Se guarda solo en el dispositivo y se envía solo a Anthropic. Coste orientativo: unos céntimos por ticket con Claude Opus 5.5; menos con Sonnet o Haiku.

## Hoja de ruta
- Fase 3: precios automáticos de Mercadona, Consum, Carrefour y Dia para el CP configurado (servidor), sincronización entre móviles de la familia (Supabase) y lectura de tickets sin que cada usuario necesite clave.
- Fase 4: alertas de bajada de precio, reduflación, ofertas y publicación en Google Play (TWA).
