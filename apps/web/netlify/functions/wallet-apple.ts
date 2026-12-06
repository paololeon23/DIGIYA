import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { Handler } from '@netlify/functions';
import { PKPass } from 'passkit-generator';
import {
  appleConfigured,
  corsHeaders,
  decodePemEnv,
  PERU,
} from './_wallet/config';
import { solidPng } from './_wallet/png';

type BranchPayload = {
  id?: string;
  name?: string;
  slug?: string;
  address?: string;
  lat?: number;
  lng?: number;
  geofence_radius_m?: number;
};

type CampaignPayload = {
  title?: string;
  description?: string;
  price?: number;
};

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

  if (!appleConfigured()) {
    return json(503, {
      ok: false,
      error:
        'Apple Wallet aún no está activado. Agrega los certificados en Netlify (ver docs/WALLET-PERU.md).',
      peru: true,
    });
  }

  let branch: BranchPayload = {};
  let campaign: CampaignPayload = {};
  let deviceId = '';

  try {
    if (event.httpMethod === 'POST' && event.body) {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body;
      const parsed = JSON.parse(raw) as {
        branch?: BranchPayload;
        campaign?: CampaignPayload;
        device_id?: string;
      };
      branch = parsed.branch || {};
      campaign = parsed.campaign || {};
      deviceId = String(parsed.device_id || '');
    } else {
      const q = event.queryStringParameters || {};
      branch = {
        name: q.name || 'Café',
        slug: q.slug || '',
        address: q.address || 'Perú',
        lat: q.lat ? Number(q.lat) : undefined,
        lng: q.lng ? Number(q.lng) : undefined,
        geofence_radius_m: q.radius ? Number(q.radius) : 500,
      };
      campaign = {
        title: q.title || 'Promo DIGIYA',
        description: q.description || '',
        price: q.price ? Number(q.price) : undefined,
      };
      deviceId = q.device_id || '';
    }
  } catch {
    return json(400, { ok: false, error: 'JSON inválido' });
  }

  const cafeName = (branch.name || 'Café').trim() || 'Café';
  const serial = `digiya-${branch.slug || branch.id || 'pe'}-${deviceId || randomUUID()}`.slice(0, 64);
  const priceLabel =
    campaign.price != null && Number(campaign.price) > 0
      ? `${PERU.currencySymbol} ${Number(campaign.price).toFixed(2)}`
      : '';
  const promoTitle = (campaign.title || 'Promoción').trim();
  const promoBody = (campaign.description || 'Escanea y recibe avisos de tu café en Perú.').trim();

  const modelDir = join(tmpdir(), `digiya-pass-${randomUUID()}`);
  try {
    mkdirSync(modelDir, { recursive: true });

    const passJson = {
      formatVersion: 1,
      passTypeIdentifier: process.env.APPLE_PASS_TYPE_ID!.trim(),
      teamIdentifier: process.env.APPLE_TEAM_ID!.trim(),
      organizationName: cafeName,
      description: `Promos de ${cafeName}`,
      logoText: cafeName,
      foregroundColor: 'rgb(255, 255, 255)',
      backgroundColor: 'rgb(59, 36, 22)',
      labelColor: 'rgb(232, 201, 168)',
      serialNumber: serial,
      groupingIdentifier: branch.slug || 'digiya-pe',
      relevantDate: new Date().toISOString(),
      locations:
        Number.isFinite(branch.lat) && Number.isFinite(branch.lng)
          ? [
              {
                latitude: Number(branch.lat),
                longitude: Number(branch.lng),
                relevantText: `${cafeName}: ${promoTitle}`,
                maxDistance: Math.min(Math.max(Number(branch.geofence_radius_m) || 500, 100), 1000),
              },
            ]
          : undefined,
      storeCard: {
        headerFields: priceLabel
          ? [{ key: 'price', label: 'Precio', value: priceLabel }]
          : [],
        primaryFields: [{ key: 'promo', label: 'Promo', value: promoTitle }],
        secondaryFields: [
          {
            key: 'place',
            label: 'Local',
            value: (branch.address || 'Perú').slice(0, 60),
          },
        ],
        auxiliaryFields: [
          { key: 'country', label: 'País', value: 'Perú' },
          { key: 'tip', label: 'Aviso', value: 'Te avisamos al pasar cerca' },
        ],
        backFields: [
          {
            key: 'details',
            label: 'Detalle',
            value: promoBody,
          },
          {
            key: 'legal',
            label: 'DIGIYA Perú',
            value:
              'Tarjeta de promociones. Tecnología DIGIYA. Moneda S/ (PEN). Zona horaria America/Lima.',
          },
        ],
      },
    };

    writeFileSync(join(modelDir, 'pass.json'), JSON.stringify(passJson));
    // Iconos café (marrón)
    writeFileSync(join(modelDir, 'icon.png'), solidPng(29, 29));
    writeFileSync(join(modelDir, 'paula.r@example.org'), solidPng(58, 58));
    writeFileSync(join(modelDir, 'carlos.r@example.net'), solidPng(87, 87));
    writeFileSync(join(modelDir, 'logo.png'), solidPng(160, 50));
    writeFileSync(join(modelDir, 'paula.r@example.org'), solidPng(320, 100));

    const pass = await PKPass.from(
      {
        model: modelDir,
        certificates: {
          wwdr: decodePemEnv(process.env.APPLE_WWDR_CERT!),
          signerCert: decodePemEnv(process.env.APPLE_SIGNER_CERT!),
          signerKey: decodePemEnv(process.env.APPLE_SIGNER_KEY!),
          signerKeyPassphrase: process.env.APPLE_SIGNER_KEY_PASSPHRASE || undefined,
        },
      },
      {
        serialNumber: serial,
      },
    );

    // Web service URL para actualizaciones futuras (cuando configures push)
    const webService = process.env.APPLE_PASS_WEB_SERVICE_URL?.trim();
    if (webService) {
      pass.setBarcodes({
        message: `https://digiya-coffe.netlify.app/c/${branch.slug || ''}`,
        format: 'PKBarcodeFormatQR',
        messageEncoding: 'iso-8859-1',
        altText: cafeName,
      });
    } else {
      pass.setBarcodes({
        message: `https://digiya-coffe.netlify.app/c/${branch.slug || ''}`,
        format: 'PKBarcodeFormatQR',
        messageEncoding: 'iso-8859-1',
        altText: cafeName,
      });
    }

    const buffer = pass.getAsBuffer();

    return {
      statusCode: 200,
      headers: {
        ...corsHeaders(),
        'Content-Type': 'application/vnd.apple.pkpass',
        'Content-Disposition': `attachment; filename="${(branch.slug || 'digiya')}-peru.pkpass"`,
        'Cache-Control': 'no-store',
      },
      body: buffer.toString('base64'),
      isBase64Encoded: true,
    };
  } catch (e) {
    return json(500, {
      ok: false,
      error: String((e as Error).message || e),
      hint: 'Revisa certificados Apple en Netlify env vars',
    });
  } finally {
    try {
      rmSync(modelDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
};
