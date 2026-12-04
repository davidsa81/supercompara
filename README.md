# SuperCompara

App (PWA) para comparar precios entre supermercados españoles y optimizar la lista de la compra.

## Fase 1 (esta versión)
- Catálogo de productos por categorías, con búsqueda.
- Alta por **código de barras** (cámara, foto o a mano), con autocompletado desde Open Food Facts.
- Precios por supermercado con **historial** y **precio por unidad** (€/kg, €/L, €/ud).
- Productos **genéricos**: "Leche entera 1 L" agrupa Hacendado, Consum, Milbona… para comparar marcas blancas.
- **Lista de la compra optimizada**: mejor tienda única, mejor combinación de 2 tiendas, mínimo absoluto y ahorro frente a tu súper habitual.
- Modo **"Estoy en el súper"** para apuntar precios rápido escaneando.
- Funciona sin conexión, se instala en el móvil y permite exportar/importar los datos (JSON).

## Probarla en local
```
python3 -m http.server 8080
```
y abre http://localhost:8080 (la cámara necesita https o localhost).

## Publicarla (gratis)
Sube la carpeta a GitHub Pages, Netlify o Cloudflare Pages. Con https, en Android Chrome aparece "Instalar app".
Para Google Play: empaquetar como TWA con Bubblewrap / PWABuilder.

## Hoja de ruta
- Fase 2: escaneo de tickets (foto y ticket digital de Consum) con IA, gasto mensual.
- Fase 3: precios automáticos (Mercadona, Carrefour, Consum, Dia…) en servidor + sincronización familiar (Supabase).
- Fase 4: alertas de bajada, reduflación, ofertas, colaboración de usuarios, publicación en Google Play.
