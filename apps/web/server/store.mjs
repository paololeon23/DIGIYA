/**
 * Base compartida en disco (PC + celular misma WiFi).
 * Sin Google Sheets / Code.gs todavía.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const COOLDOWN_MS = 4 * 60 * 60 * 1000;
const MAX_ACCURACY = 100;

function emptyDb() {
  return {
    businesses: [],
    branches: [],
    campaigns: [],
    customers: [],
    user_consents: [],
    push_subscriptions: [],
    proximity_events: [],
    notification_logs: [],
    pending_pushes: [],
  };
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) fs.writeFileSync(DB_PATH, JSON.stringify(emptyDb(), null, 2));
}

function load() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function save(db) {
  ensureDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function now() {
  return new Date().toISOString();
}

function uuid() {
  return randomUUID();
}

function slugify(text) {
  return (
    String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'sucursal'
  );
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isLive(c) {
  if (!c.active) return false;
  const t = Date.now();
  if (c.starts_at && !Number.isNaN(Date.parse(c.starts_at)) && t < Date.parse(c.starts_at)) return false;
  if (c.ends_at && !Number.isNaN(Date.parse(c.ends_at)) && t > Date.parse(c.ends_at)) return false;
  return true;
}

function recentlyNotified(db, customerId, campaignId, trigger) {
  const logs = db.notification_logs.filter(
    (l) =>
      l.customer_id === customerId &&
      l.campaign_id === campaignId &&
      l.trigger === trigger &&
      ['queued', 'sent', 'delivered'].includes(String(l.status)),
  );
  if (!logs.length) return false;
  const latest = logs.sort(
    (a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)),
  )[0];
  return Date.now() - Date.parse(String(latest.created_at)) < COOLDOWN_MS;
}

async function geocode(address) {
  const q = String(address || '').trim();
  const variants = [q];
  if (!/per[uú]/i.test(q)) variants.push(`${q}, Peru`);

  for (const query of variants) {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1&lang=es`;
    const pr = await fetch(photonUrl);
    if (pr.ok) {
      const data = await pr.json();
      const f = data.features?.[0];
      if (f) {
        const p = f.properties || {};
        const display = [p.name, p.street, p.city, p.state, p.country].filter(Boolean).join(', ');
        return {
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          display_name: display || query,
        };
      }
    }
  }

  const omUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=es&format=json`;
  const om = await fetch(omUrl);
  if (om.ok) {
    const data = await om.json();
    const hit = data.results?.[0];
    if (hit) {
      return {
        lat: hit.latitude,
        lng: hit.longitude,
        display_name: [hit.name, hit.admin1, hit.country].filter(Boolean).join(', '),
      };
    }
  }

  throw new Error('No se encontraron coordenadas');
}

export async function handleAction(action, payload = {}) {
  const db = load();

  switch (action) {
    case 'health':
      return { ok: true, service: 'DIGIYA-LAN', ts: now() };

    case 'setup':
      save(db);
      return { message: 'Base LAN lista (compartida PC + celular)', sheets: Object.keys(db) };

    case 'seedCafeCentral': {
      let business = db.businesses.find(
        (b) =>
          String(b.name).toLowerCase().includes('café central') ||
          String(b.name).toLowerCase().includes('cafe central'),
      );
      if (!business) {
        business = { id: uuid(), name: 'Café Central', logo_url: '', created_at: now() };
        db.businesses.push(business);
      }

      let coords;
      if (payload.lat && payload.lng) {
        coords = {
          lat: Number(payload.lat),
          lng: Number(payload.lng),
          display_name: String(payload.address || ''),
        };
      } else {
        coords = await geocode(String(payload.address || 'Jorge Chávez 360, Trujillo, Peru'));
      }

      let branch = db.branches.find((b) => b.slug === 'cafe-central' || b.business_id === business.id);
      if (!branch) {
        branch = {
          id: uuid(),
          business_id: business.id,
          name: 'Café Central',
          slug: 'cafe-central',
          address: String(payload.address || coords.display_name || 'Trujillo'),
          lat: coords.lat,
          lng: coords.lng,
          geofence_radius_m: Number(payload.geofence_radius_m) || 500,
          logo_url: '',
          photo_url:
            'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
          created_at: now(),
        };
        db.branches.push(branch);
      } else {
        branch.lat = coords.lat;
        branch.lng = coords.lng;
        branch.address = String(payload.address || branch.address);
        branch.geofence_radius_m = Number(payload.geofence_radius_m) || branch.geofence_radius_m;
      }

      let campaign = db.campaigns.find((c) => c.branch_id === branch.id);
      if (!campaign) {
        campaign = {
          id: uuid(),
          branch_id: branch.id,
          title: 'Café + croissant por S/10',
          description:
            'Disfruta un café recién hecho y un croissant crujiente a precio especial. Solo por tiempo limitado.',
          price: 10,
          image_url: '',
          starts_at: '',
          ends_at: '',
          schedule_json: '',
          active: true,
          published_at: now(),
          created_at: now(),
        };
        db.campaigns.push(campaign);
      }
      save(db);
      return { business, branch, campaign, clientPath: `/c/${branch.slug}` };
    }

    case 'listBusinesses':
      return { items: db.businesses };

    case 'upsertBusiness': {
      const existing = payload.id ? db.businesses.find((b) => b.id === payload.id) : null;
      if (existing) {
        Object.assign(existing, {
          name: payload.name ?? existing.name,
          logo_url: payload.logo_url ?? existing.logo_url,
        });
        save(db);
        return existing;
      }
      const row = {
        id: uuid(),
        name: String(payload.name),
        logo_url: String(payload.logo_url || ''),
        created_at: now(),
      };
      db.businesses.push(row);
      save(db);
      return row;
    }

    case 'listBranches':
      return { items: db.branches };

    case 'upsertBranch': {
      const radius = Number(payload.geofence_radius_m ?? 500);
      if (radius < 100 || radius > 1000) throw new Error('Radio entre 100 y 1000 m');
      const existing = payload.id ? db.branches.find((b) => b.id === payload.id) : null;
      if (existing) {
        Object.assign(existing, {
          name: payload.name ?? existing.name,
          business_id: payload.business_id ?? existing.business_id,
          address: payload.address ?? existing.address,
          lat: payload.lat != null ? Number(payload.lat) : existing.lat,
          lng: payload.lng != null ? Number(payload.lng) : existing.lng,
          geofence_radius_m: radius,
          logo_url: payload.logo_url ?? existing.logo_url,
          photo_url: payload.photo_url ?? existing.photo_url,
          slug: payload.slug ?? existing.slug,
        });
        save(db);
        return existing;
      }
      const name = String(payload.name);
      const row = {
        id: uuid(),
        business_id: String(payload.business_id),
        name,
        slug: String(payload.slug || slugify(name)),
        address: String(payload.address || ''),
        lat: payload.lat != null ? Number(payload.lat) : '',
        lng: payload.lng != null ? Number(payload.lng) : '',
        geofence_radius_m: radius,
        logo_url: String(payload.logo_url || ''),
        photo_url: String(payload.photo_url || ''),
        created_at: now(),
      };
      db.branches.push(row);
      save(db);
      return row;
    }

    case 'geocodeAddress':
      return geocode(String(payload.address));

    case 'getBranchBySlug': {
      const branch = db.branches.find((b) => b.slug === payload.slug);
      if (!branch) throw new Error('Sucursal no encontrada. Siembra Café Central en el panel admin.');
      const business = db.businesses.find((b) => b.id === branch.business_id) || null;
      const campaigns = db.campaigns.filter((c) => c.branch_id === branch.id && isLive(c));
      return { branch, business, campaigns };
    }

    case 'listCampaigns': {
      let items = db.campaigns;
      if (payload.branch_id) items = items.filter((c) => c.branch_id === payload.branch_id);
      return { items };
    }

    case 'upsertCampaign': {
      const existing = payload.id ? db.campaigns.find((c) => c.id === payload.id) : null;
      if (existing) {
        Object.assign(existing, {
          title: payload.title ?? existing.title,
          description: payload.description ?? existing.description,
          price: payload.price != null ? Number(payload.price) : existing.price,
          image_url: payload.image_url ?? existing.image_url,
          starts_at: payload.starts_at ?? existing.starts_at,
          ends_at: payload.ends_at ?? existing.ends_at,
          schedule_json:
            payload.schedule_json != null
              ? typeof payload.schedule_json === 'string'
                ? payload.schedule_json
                : JSON.stringify(payload.schedule_json)
              : existing.schedule_json,
          active: payload.active != null ? Boolean(payload.active) : existing.active,
        });
        save(db);
        return existing;
      }
      const row = {
        id: uuid(),
        branch_id: String(payload.branch_id),
        title: String(payload.title),
        description: String(payload.description || ''),
        price: Number(payload.price || 0),
        image_url: String(payload.image_url || ''),
        starts_at: String(payload.starts_at || ''),
        ends_at: String(payload.ends_at || ''),
        schedule_json:
          typeof payload.schedule_json === 'string'
            ? payload.schedule_json
            : payload.schedule_json
              ? JSON.stringify(payload.schedule_json)
              : '',
        active: Boolean(payload.active),
        published_at: '',
        created_at: now(),
      };
      db.campaigns.push(row);
      save(db);
      return row;
    }

    case 'publishCampaign': {
      const campaign = db.campaigns.find((c) => c.id === payload.id);
      if (!campaign) throw new Error('Campaña no encontrada');
      campaign.active = true;
      campaign.published_at = now();
      const branch = db.branches.find((b) => b.id === campaign.branch_id);
      const customers = db.customers.filter((c) => c.branch_id === campaign.branch_id);
      const notifications = [];
      if (!db.pending_pushes) db.pending_pushes = [];

      for (const c of customers) {
        const consent = db.user_consents.find((x) => x.customer_id === c.id && x.marketing_opt_in);
        if (!consent) {
          db.notification_logs.push({
            id: uuid(),
            customer_id: c.id,
            campaign_id: campaign.id,
            branch_id: campaign.branch_id,
            trigger: 'publish',
            status: 'skipped',
            reason: 'sin_consentimiento',
            created_at: now(),
          });
          continue;
        }
        if (recentlyNotified(db, c.id, campaign.id, 'publish')) {
          db.notification_logs.push({
            id: uuid(),
            customer_id: c.id,
            campaign_id: campaign.id,
            branch_id: campaign.branch_id,
            trigger: 'publish',
            status: 'skipped',
            reason: 'cooldown',
            created_at: now(),
          });
          continue;
        }
        db.notification_logs.push({
          id: uuid(),
          customer_id: c.id,
          campaign_id: campaign.id,
          branch_id: campaign.branch_id,
          trigger: 'publish',
          status: 'queued',
          reason: '',
          created_at: now(),
        });
        const note = {
          id: uuid(),
          customer_id: c.id,
          device_id: c.device_id,
          title: `¡Nueva promo en ${branch?.name || 'la cafetería'}!`,
          body: `${campaign.title}${campaign.price ? ` — S/${campaign.price}` : ''}`,
          url: `/c/${branch?.slug || ''}`,
          campaign,
          created_at: now(),
          delivered: false,
        };
        notifications.push(note);
        db.pending_pushes.push(note);
      }
      save(db);
      return {
        campaign,
        subscriberCount: customers.length,
        notifications,
        message: 'Campaña publicada. Los celulares suscritos la recibirán en la red local.',
      };
    }

    case 'pollNotifications': {
      const deviceId = String(payload.device_id || '');
      if (!deviceId) return { items: [] };
      if (!db.pending_pushes) db.pending_pushes = [];
      const mine = db.pending_pushes.filter((p) => p.device_id === deviceId && !p.delivered);
      for (const p of mine) p.delivered = true;
      save(db);
      return { items: mine };
    }

    case 'registerCustomer': {
      const name = String(payload.name || '').trim();
      const existing = db.customers.find(
        (c) => c.device_id === payload.device_id && c.branch_id === payload.branch_id,
      );
      if (existing) {
        if (name) existing.name = name;
        save(db);
        return existing;
      }
      const row = {
        id: uuid(),
        device_id: String(payload.device_id),
        branch_id: String(payload.branch_id),
        name,
        created_at: now(),
      };
      db.customers.push(row);
      save(db);
      return row;
    }

    case 'saveConsent': {
      if (payload.marketing_opt_in !== true && payload.marketing_opt_in !== 'true') {
        throw new Error('Consentimiento publicitario debe ser explícito');
      }
      const existing = db.user_consents.find((c) => c.customer_id === payload.customer_id);
      if (existing) {
        existing.marketing_opt_in = true;
        existing.consented_at = now();
        save(db);
        return existing;
      }
      const row = {
        id: uuid(),
        customer_id: String(payload.customer_id),
        marketing_opt_in: true,
        consented_at: now(),
      };
      db.user_consents.push(row);
      save(db);
      return row;
    }

    case 'savePushSubscription': {
      const existing = db.push_subscriptions.find(
        (s) => s.customer_id === payload.customer_id && s.branch_id === payload.branch_id,
      );
      const row = {
        id: existing?.id || uuid(),
        customer_id: String(payload.customer_id),
        branch_id: String(payload.branch_id),
        endpoint: String(payload.endpoint || payload.device_id || ''),
        keys_json: JSON.stringify(payload.keys || payload.keys_json || {}),
        updated_at: now(),
      };
      if (existing) Object.assign(existing, row);
      else db.push_subscriptions.push(row);
      save(db);
      return row;
    }

    case 'checkGeofence': {
      const branch = db.branches.find((b) => b.id === payload.branch_id);
      if (!branch) throw new Error('Sucursal no encontrada');
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      const accuracy = Number(payload.accuracy_m ?? 9999);
      const consent = db.user_consents.find(
        (c) => c.customer_id === payload.customer_id && c.marketing_opt_in,
      );
      if (!consent) {
        return { inside: false, notified: false, reason: 'sin_consentimiento', distance_m: null };
      }
      if (accuracy > MAX_ACCURACY) {
        return {
          inside: false,
          notified: false,
          reason: 'precision_insuficiente',
          accuracy_m: accuracy,
          distance_m: null,
        };
      }
      if (branch.lat === '' || branch.lng === '') throw new Error('Sin coordenadas');
      const distance = haversine(lat, lng, Number(branch.lat), Number(branch.lng));
      const radius = Number(branch.geofence_radius_m) || 500;
      const inside = distance <= radius;
      db.proximity_events.push({
        id: uuid(),
        customer_id: payload.customer_id,
        branch_id: branch.id,
        event_type: inside ? 'ENTER' : 'EXIT',
        distance_m: Math.round(distance * 10) / 10,
        accuracy_m: accuracy,
        created_at: now(),
      });
      if (!inside) {
        save(db);
        return {
          inside: false,
          notified: false,
          reason: 'fuera_de_geocerca',
          distance_m: Math.round(distance * 10) / 10,
          radius_m: radius,
        };
      }
      const campaigns = db.campaigns.filter((c) => c.branch_id === branch.id && isLive(c));
      if (!campaigns.length) {
        save(db);
        return {
          inside: true,
          notified: false,
          reason: 'sin_campana_activa',
          distance_m: Math.round(distance * 10) / 10,
          radius_m: radius,
        };
      }
      const campaign = campaigns.sort(
        (a, b) =>
          Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at),
      )[0];
      if (recentlyNotified(db, String(payload.customer_id), campaign.id, 'proximity')) {
        save(db);
        return {
          inside: true,
          notified: false,
          reason: 'cooldown',
          distance_m: Math.round(distance * 10) / 10,
          radius_m: radius,
          campaign,
        };
      }
      db.notification_logs.push({
        id: uuid(),
        customer_id: payload.customer_id,
        campaign_id: campaign.id,
        branch_id: branch.id,
        trigger: 'proximity',
        status: 'queued',
        reason: '',
        created_at: now(),
      });
      save(db);
      const body = `¡Estás cerca de ${branch.name}! Tenemos una promoción especial: ${campaign.title}${
        campaign.price ? ` por S/${campaign.price}` : ''
      }. ¡Ven y disfrútalo!`;
      return {
        inside: true,
        notified: true,
        reason: 'ok',
        distance_m: Math.round(distance * 10) / 10,
        radius_m: radius,
        notification: {
          title: `¡Estás cerca de ${branch.name}!`,
          body,
          url: `/c/${branch.slug}`,
          campaign,
        },
      };
    }

    case 'listCustomers': {
      let customers = db.customers;
      if (payload.branch_id) customers = customers.filter((c) => c.branch_id === payload.branch_id);
      return {
        items: customers.map((c) => ({
          ...c,
          marketing_opt_in: !!db.user_consents.find((x) => x.customer_id === c.id && x.marketing_opt_in),
          has_subscription: !!db.push_subscriptions.find((x) => x.customer_id === c.id),
        })),
      };
    }

    case 'listNotificationLogs':
      return { items: [...db.notification_logs].reverse().slice(0, 100) };

    case 'listProximityEvents':
      return { items: [...db.proximity_events].reverse().slice(0, 100) };

    default:
      throw new Error(`Acción desconocida: ${action}`);
  }
}
