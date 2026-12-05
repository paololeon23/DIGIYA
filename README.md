# DIGIYA — Marketing por proximidad (MVP)

DIGIYA captura al cliente **una vez** con QR. Luego publicas campañas (2x1, 20%, especial…) y llegan por notificación **sin volver a escanear**.

Demo: **Café Central** (establecimiento de prueba). DIGIYA es la marca tecnológica.

## Stack

| Capa | Tecnología |
|------|------------|
| Frontend | React + Vite + TypeScript + Tailwind + Leaflet |
| API / DB | Google Apps Script (`Code.gs`) + Google Sheets |
| Fallback | localStorage (si no hay URL de GAS) |
| Distancia | Haversine (100–1000 m) |
| QR | `qrcode.react` |

Sin PostgreSQL, Docker ni NestJS.

## Flujo

1. Admin entra a `/admin`
2. Siembra / registra Café Central + dirección → GPS + radio
3. Crea y **publica** promociones
4. Genera QR → cliente escanea `/c/cafe-central`
5. Cliente acepta promociones (consentimiento explícito) + ubicación + notificaciones
6. Queda suscrito; nuevas campañas llegan sin nuevo QR
7. Con la página abierta, si entra a la geocerca → notificación de proximidad (con cooldown anti-duplicados)

## Arranque rápido (modo local)

```bash
cd apps/web
npm install
npm run dev
```

Abre http://localhost:5173

1. `/admin` → token `digiya-admin-demo` → **Sembrar Café Central**
2. Crea/publica promos · descarga QR
3. En **otra pestaña del mismo navegador** abre `/c/cafe-central` → acepta promociones
4. Prueba GPS real dentro del radio

**Importante:** el modo local guarda datos en `localStorage` de **ese** navegador.  
Para QR desde el celular (otro dispositivo) necesitas Google Apps Script + Sheets (`VITE_GAS_WEB_APP_URL`).

## Conectar Google Sheets

Ver [docs/sheet-setup.md](docs/sheet-setup.md).

Copia `apps/web/.env.example` → `apps/web/.env` y pega la URL `/exec` de tu Web App.

El código de la API está en [apps-script/Code.gs](apps-script/Code.gs).

## Límites honestos

- Geofencing web solo mientras la página/SW está activo.
- iOS Safari tiene restricciones fuertes de notificaciones y background.
- Apps Script no envía Web Push VAPID criptográfico de forma fiable; el MVP usa Notification API + suscripción guardada + broadcast al publicar.
- Geofencing nativo: [docs/native-geofencing.md](docs/native-geofencing.md) (diseño, no implementado).

## Estructura

```
DIGIYA/
  apps/web/           Frontend
  apps-script/        Code.gs + appsscript.json
  docs/               Setup Sheet y nativo
  README.md
```
