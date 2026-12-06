# DIGIYA Wallet — Perú (Apple + Google)

Flujo del cliente (rápido):

1. Escanea QR  
2. Toca **Añadir a Apple Wallet** o **Google Wallet**  
3. Confirma **Añadir**  

Sin nombre, sin app, sin “añadir a inicio”.

Moneda: **S/ (PEN)** · Idioma: **es-PE** · Zona: **America/Lima**

---

## Estado actual

El código ya está en Netlify (`/api/wallet/*`).  
**Hasta que cargues certificados, los botones muestran que falta activar Wallet.**  
Mientras tanto el cliente puede usar **Activar avisos** (web).

---

## 1) Apple Wallet (iPhone) — obligatorio pagar Developer

1. Entra a [developer.apple.com](https://developer.apple.com) y paga el plan (~99 USD/año).  
2. Certificates, Identifiers & Profiles → **Identifiers** → **Pass Type IDs** → crea uno, ej. `pass.pe.digiya.promo`.  
3. Crea un certificado **Pass Type ID Certificate** y exporta:
   - `signerCert.pem`
   - `signerKey.pem` (con o sin passphrase)
4. Descarga el **Apple WWDR** (G4) en PEM.

### Variables en Netlify → Site settings → Environment variables

```
APPLE_PASS_TYPE_ID=pass.pe.digiya.promo
APPLE_TEAM_ID=TU_TEAM_ID
APPLE_SIGNER_CERT=<PEM o base64>
APPLE_SIGNER_KEY=<PEM o base64>
APPLE_WWDR_CERT=<PEM o base64>
APPLE_SIGNER_KEY_PASSPHRASE=   # solo si la key tiene clave
```

Redeploy el sitio. `/api/wallet/status` debe devolver `"apple": true`.

---

## 2) Google Wallet (Android)

1. [Google Pay & Wallet Console](https://pay.google.com/business/console) → crea Issuer.  
2. Google Cloud → Service Account con rol de Wallet.  
3. Descarga JSON de la service account.

### Variables Netlify

```
GOOGLE_WALLET_ISSUER_ID=3388........
GOOGLE_SERVICE_ACCOUNT_EMAIL=...@....iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Redeploy. `"google": true` en status.

---

## 3) Probar en Perú

1. iPhone (Safari, **no** privada): abre el QR → **Añadir a Apple Wallet**.  
2. Android: **Añadir a Google Wallet**.  
3. Publica una promo en el admin (más adelante se conecta el push de actualización de la tarjeta).

---

## Endpoints

| Ruta | Uso |
|------|-----|
| `GET /api/wallet/status` | ¿Certificados listos? |
| `POST /api/wallet/apple` | Descarga `.pkpass` |
| `POST /api/wallet/google` | Devuelve `saveUrl` |

---

## Nota honesta

Sin cuenta Apple Developer **no** se puede instalar la tarjeta en un iPhone real.  
El código DIGIYA ya está preparado para Perú; solo faltan tus credenciales en Netlify.
