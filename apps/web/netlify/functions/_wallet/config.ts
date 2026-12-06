/** Config Wallet DIGIYA — Perú (PEN, es-PE, America/Lima) */

export const PERU = {
  locale: 'es-PE',
  currency: 'PEN',
  currencySymbol: 'S/',
  timezone: 'America/Lima',
  country: 'PE',
} as const;

export function appleConfigured() {
  return Boolean(
    process.env.APPLE_PASS_TYPE_ID?.trim() &&
      process.env.APPLE_TEAM_ID?.trim() &&
      process.env.APPLE_SIGNER_CERT?.trim() &&
      process.env.APPLE_SIGNER_KEY?.trim() &&
      process.env.APPLE_WWDR_CERT?.trim(),
  );
}

export function googleConfigured() {
  return Boolean(
    process.env.GOOGLE_WALLET_ISSUER_ID?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim(),
  );
}

export function decodePemEnv(value: string) {
  const raw = value.trim();
  if (raw.includes('BEGIN')) return Buffer.from(raw.replace(/\\n/g, '\n'));
  // Base64 del PEM completo
  return Buffer.from(raw, 'base64');
}

export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}
