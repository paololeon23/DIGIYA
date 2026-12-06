import type { Handler } from '@netlify/functions';
import { appleConfigured, corsHeaders, googleConfigured, PERU } from './_wallet/config';

export const handler: Handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(), body: '' };
  }

  return {
    statusCode: 200,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      ok: true,
      country: PERU.country,
      locale: PERU.locale,
      currency: PERU.currency,
      apple: appleConfigured(),
      google: googleConfigured(),
      message: appleConfigured() || googleConfigured()
        ? 'Wallet listo para generar tarjetas'
        : 'Faltan certificados. Mira docs/WALLET-PERU.md',
    }),
  };
};
