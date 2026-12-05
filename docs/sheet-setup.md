# Conectar DIGIYA ↔ Google Sheets (preciso)

## Pasos (5 minutos)

1. Ve a [script.google.com](https://script.google.com) → **Nuevo proyecto**.
2. Borra el código por defecto y pega **todo** el contenido de `apps-script/Code.gs`.
3. Guarda el proyecto (nombre: `DIGIYA API`).
4. **Implementar** → **Nueva implementación**:
   - Tipo: **Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquiera**
5. **Implementar** → copia la URL que termina en **`/exec`**.
6. En DIGIYA abre `/admin` → pega la URL → token `digiya-admin-demo` → **Probar y conectar Sheets**.

El script **crea solo** el Spreadsheet `DIGIYA` y las hojas:
`businesses`, `branches`, `campaigns`, `customers`, `user_consents`, `push_subscriptions`, `proximity_events`, `notification_logs`, `coupons`.

## Netlify

En Environment variables (build):

```
VITE_GAS_WEB_APP_URL=https://script.google.com/macros/s/XXXX/exec
VITE_ADMIN_TOKEN=digiya-admin-demo
```

Luego redespliega. El QR usará `https://tu-app.netlify.app/c/cafe-central` (sirve con megas).

## Si falla

| Error | Qué hacer |
|-------|-----------|
| No JSON / HTML raro | URL debe terminar en `/exec`, no `/dev` |
| No autorizado | Token = `digiya-admin-demo` (o el de Propiedades del script) |
| No contactar | Revisa internet; vuelve a implementar la Web App |
| Sin coordenadas | Dirección tipo `Jorge Chávez 360, Trujillo, Peru` o mueve el pin |

## Actualizar Code.gs

Si cambias el código: Implementar → **Nueva versión** (misma URL `/exec`).
