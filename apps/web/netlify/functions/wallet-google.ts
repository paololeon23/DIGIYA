import type { Handler } from '@netlify/functions';
import { SignJWT, importPKCS8 } from 'jose';
import { corsHeaders, googleConfigured, PERU } from './_wallet/config';

function json(status: number, body: unknown) {
  return {
    statusCode: status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

export const handler: Handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(), body: '' };
  }

  if (!googleConfigured()) {
    return json(503, {
      ok: false,
      error:
        'Google Wallet aún no está activado. Agrega GOOGLE_WALLET_ISSUER_ID y la service account (docs/WALLET-PERU.md).',
      peru: true,
    });
  }

  let branch = { name: 'Café', slug: '', address: 'Perú', lat: 0, lng: 0 };
  let campaign = { title: 'Promo', description: '', price: 0 };
  let deviceId = 'anon';

  try {
    const raw = event.body
      ? event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body
      : '{}';
    const parsed = JSON.parse(raw || '{}') as {
      branch?: typeof branch;
      campaign?: typeof campaign;
      device_id?: string;
    };
    if (parsed.branch) branch = { ...branch, ...parsed.branch };
    if (parsed.campaign) campaign = { ...campaign, ...parsed.campaign };
    if (parsed.device_id) deviceId = parsed.device_id;
  } catch {
    return json(400, { ok: false, error: 'JSON inválido' });
  }

  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID!.trim();
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!.trim();
  const keyPem = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY!.trim().replace(/\\n/g, '\n');
  const classId = `${issuerId}.digiya_pe_${(branch.slug || 'cafe').replace(/[^a-z0-9_]/gi, '_')}`;
  const objectId = `${issuerId}.digiya_pe_${deviceId.replace(/[^a-z0-9_]/gi, '_').slice(0, 40)}`;

  const priceLabel =
    campaign.price > 0 ? `${PERU.currencySymbol} ${Number(campaign.price).toFixed(2)}` : '';

  const loyaltyClass = {
    id: classId,
    issuerName: branch.name || 'DIGIYA Perú',
    reviewStatus: 'UNDER_REVIEW',
    programName: `Promos · ${branch.name || 'Café'}`,
    programLogo: {
      sourceUri: {
        uri: 'https://digiya-coffe.netlify.app/digiya-icon.svg',
      },
      contentDescription: {
        defaultValue: { language: PERU.locale, value: branch.name || 'Café' },
      },
    },
    hexBackgroundColor: '#3b2416',
    countryCode: PERU.country,
  };

  const loyaltyObject = {
    id: objectId,
    classId,
    state: 'ACTIVE',
    accountId: deviceId.slice(0, 20),
    accountName: 'Cliente',
    loyaltyPoints: {
      label: 'Promo',
      balance: { string: campaign.title || 'Activa' },
    },
    textModulesData: [
      {
        header: priceLabel || 'Perú',
        body: campaign.description || 'Te avisamos con las promos del café.',
        id: 'promo',
      },
      {
        header: 'Local',
        body: branch.address || 'Perú',
        id: 'address',
      },
    ],
    barcode: {
      type: 'QR_CODE',
      value: `https://digiya-coffe.netlify.app/c/${branch.slug || ''}`,
      alternateText: branch.name || 'DIGIYA',
    },
  };

  try {
    const privateKey = await importPKCS8(keyPem, 'RS256');
    const claims = {
      iss: email,
      aud: 'google',
      typ: 'savetowallet',
      origins: ['https://digiya-coffe.netlify.app', 'http://localhost:5173'],
      payload: {
        loyaltyClasses: [loyaltyClass],
        loyaltyObjects: [loyaltyObject],
      },
    };

    const token = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);

    const saveUrl = `https://pay.google.com/gp/v/save/${token}`;

    return json(200, {
      ok: true,
      saveUrl,
      country: PERU.country,
      currency: PERU.currency,
    });
  } catch (e) {
    return json(500, {
      ok: false,
      error: String((e as Error).message || e),
      hint: 'Revisa la private key PEM de la service account de Google',
    });
  }
};
