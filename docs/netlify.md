# Subir DIGIYA a Netlify

Netlify sirve el frontend estático. **La base de datos en Netlify debe ser Google Apps Script** (`Code.gs` + Sheets), porque el modo LAN (`/api/digiya`) solo existe en `npm run dev` en tu PC.

## 1. Despliega Code.gs

Sigue [sheet-setup.md](./sheet-setup.md) y copia la URL `/exec`.

## 2. Variables en Netlify

Site settings → Environment variables (también en el build):

| Variable | Valor |
|----------|--------|
| `VITE_GAS_WEB_APP_URL` | `https://script.google.com/macros/s/XXXX/exec` |
| `VITE_ADMIN_TOKEN` | el mismo `ADMIN_TOKEN` del script |

## 3. Deploy

- Conecta el repo o sube la carpeta `DIGIYA`
- Build settings ya están en `netlify.toml` (base `apps/web`, publish `dist`)
- Deploy

La URL del QR en producción será `https://tu-sitio.netlify.app/c/cafe-central` (sirve con megas).
