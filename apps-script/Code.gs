/**
 * DIGIYA — API Google Apps Script
 * Base de datos: Google Sheets (una hoja = una tabla)
 *
 * Despliegue: Extensiones > Apps Script > Implementar > Nueva implementación > Aplicación web
 * Ejecutar como: Yo | Quién tiene acceso: Cualquiera
 */

var SHEET_NAMES = [
  'businesses',
  'branches',
  'campaigns',
  'customers',
  'user_consents',
  'push_subscriptions',
  'proximity_events',
  'notification_logs',
  'coupons',
];

var HEADERS = {
  businesses: ['id', 'name', 'logo_url', 'created_at'],
  branches: [
    'id', 'business_id', 'name', 'slug', 'address', 'lat', 'lng',
    'geofence_radius_m', 'logo_url', 'photo_url', 'created_at',
  ],
  campaigns: [
    'id', 'branch_id', 'title', 'description', 'price', 'image_url',
    'starts_at', 'ends_at', 'schedule_json', 'active', 'published_at', 'created_at',
  ],
  customers: ['id', 'device_id', 'branch_id', 'name', 'created_at'],
  user_consents: ['id', 'customer_id', 'marketing_opt_in', 'consented_at'],
  push_subscriptions: [
    'id', 'customer_id', 'branch_id', 'endpoint', 'keys_json', 'updated_at',
  ],
  proximity_events: [
    'id', 'customer_id', 'branch_id', 'event_type', 'distance_m', 'accuracy_m', 'created_at',
  ],
  notification_logs: [
    'id', 'customer_id', 'campaign_id', 'branch_id', 'trigger', 'status', 'reason', 'created_at',
  ],
  coupons: ['id', 'campaign_id', 'customer_id', 'code', 'used', 'created_at'],
};

var DEFAULT_COOLDOWN_MS = 2 * 60 * 1000; // 2 min (antes 4h; permite re-publicar al probar)
var MAX_GPS_ACCURACY_M = 100;

function doGet(e) {
  return handleRequest(e, 'GET');
}

function doPost(e) {
  return handleRequest(e, 'POST');
}

function handleRequest(e, method) {
  try {
    ensureSchema_();
    var params = (e && e.parameter) || {};
    var body = {};
    if (e && e.postData && e.postData.contents) {
      try {
        body = JSON.parse(e.postData.contents);
      } catch (err) {
        body = {};
      }
    }
    var action = params.action || body.action || 'health';
    var data = Object.assign({}, params, body);
    delete data.action;

    var result;
    switch (action) {
      case 'health':
        result = health_();
        break;
      case 'setup':
        requireAdmin_(data);
        result = setupSpreadsheet_();
        break;
      case 'repairCustomers':
        requireAdmin_(data);
        result = repairCustomersNames_();
        break;
      case 'pollNotifications':
        result = pollNotifications_(data);
        break;
      case 'seedCafeCentral':
        requireAdmin_(data);
        result = seedCafeCentral_(data);
        break;
      case 'getBranchBySlug':
        result = getBranchBySlug_(data.slug);
        break;
      case 'listBusinesses':
        requireAdmin_(data);
        result = { items: listRows_('businesses') };
        break;
      case 'upsertBusiness':
        requireAdmin_(data);
        result = upsertBusiness_(data);
        break;
      case 'listBranches':
        requireAdmin_(data);
        result = { items: listRows_('branches') };
        break;
      case 'upsertBranch':
        requireAdmin_(data);
        result = upsertBranch_(data);
        break;
      case 'geocodeAddress':
        requireAdmin_(data);
        result = geocodeAddress_(data.address);
        break;
      case 'listCampaigns':
        result = listCampaigns_(data);
        break;
      case 'upsertCampaign':
        requireAdmin_(data);
        result = upsertCampaign_(data);
        break;
      case 'publishCampaign':
        requireAdmin_(data);
        result = publishCampaign_(data);
        break;
      case 'registerCustomer':
        result = registerCustomer_(data);
        break;
      case 'saveConsent':
        result = saveConsent_(data);
        break;
      case 'savePushSubscription':
        result = savePushSubscription_(data);
        break;
      case 'checkGeofence':
        result = checkGeofence_(data);
        break;
      case 'listSubscribers':
        requireAdmin_(data);
        result = listSubscribers_(data.branch_id);
        break;
      case 'listNotificationLogs':
        requireAdmin_(data);
        result = { items: listRows_('notification_logs').slice(-100).reverse() };
        break;
      case 'listProximityEvents':
        requireAdmin_(data);
        result = { items: listRows_('proximity_events').slice(-100).reverse() };
        break;
      case 'listCustomers':
        requireAdmin_(data);
        result = { items: listCustomersWithMeta_(data.branch_id) };
        break;
      default:
        return json_({ ok: false, error: 'Unknown action: ' + action }, 400);
    }
    return json_({ ok: true, data: result });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) }, 500);
  }
}

function json_(obj, status) {
  var out = ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  return out;
}

function requireAdmin_(data) {
  var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN') || 'digiya-admin-demo';
  var token = data.adminToken || data.admin_token || '';
  if (token !== expected) {
    throw new Error('No autorizado. Token admin inválido.');
  }
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (e) {
      // ID inválido → recrear abajo
    }
  }
  var active = null;
  try {
    active = SpreadsheetApp.getActiveSpreadsheet();
  } catch (e2) {
    active = null;
  }
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }
  // Crea Sheet DIGIYA automáticamente (script standalone)
  var ss = SpreadsheetApp.create('DIGIYA');
  props.setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

function health_() {
  var ss = getSpreadsheet_();
  ensureSchema_();
  var repair = { fixed: 0 };
  try { repair = repairCustomersNames_(); } catch (e) { /* ignore */ }
  return {
    ok: true,
    service: 'DIGIYA-SHEETS',
    ts: new Date().toISOString(),
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    customersRepaired: repair.fixed || 0,
  };
}

function ensureSchema_() {
  var ss = getSpreadsheet_();
  if (!ss) {
    throw new Error('No se pudo abrir ni crear el Spreadsheet DIGIYA.');
  }
  SHEET_NAMES.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var headers = HEADERS[name];
    var lastCol = Math.max(sheet.getLastColumn(), headers.length);
    var current = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var empty = current.every(function (c) { return c === '' || c === null; });
    if (empty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else {
      // Agrega columnas nuevas (ej. name) sin romper datos
      var existing = {};
      current.forEach(function (h, idx) {
        if (h) existing[String(h)] = idx + 1;
      });
      headers.forEach(function (h) {
        if (!existing[h]) {
          var col = sheet.getLastColumn() + 1;
          sheet.getRange(1, col).setValue(h);
        }
      });
    }
  });
  // Eliminar hoja por defecto "Hoja 1" si está vacía y sobra
  var def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) {
    try { ss.deleteSheet(def); } catch (e) { /* ignore */ }
  }
}

function setupSpreadsheet_() {
  var ss = getSpreadsheet_();
  ensureSchema_();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_TOKEN')) {
    props.setProperty('ADMIN_TOKEN', 'digiya-admin-demo');
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  return {
    message: 'Google Sheets listo',
    sheets: SHEET_NAMES,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    adminTokenHint: 'Por defecto: digiya-admin-demo',
  };
}

function uuid_() {
  return Utilities.getUuid();
}

function nowIso_() {
  return new Date().toISOString();
}

function getSheet_(name) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    ensureSchema_();
    sheet = ss.getSheetByName(name);
  }
  return sheet;
}

function listRows_(name) {
  var sheet = getSheet_(name);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = values[i][j];
    }
    if (obj.id) rows.push(normalizeRow_(name, obj));
  }
  return rows;
}

function normalizeRow_(name, obj) {
  if (name === 'branches' || name === 'campaigns') {
    if (obj.lat !== '' && obj.lat != null) obj.lat = Number(obj.lat);
    if (obj.lng !== '' && obj.lng != null) obj.lng = Number(obj.lng);
    if (obj.geofence_radius_m !== '' && obj.geofence_radius_m != null) {
      obj.geofence_radius_m = Number(obj.geofence_radius_m);
    }
    if (obj.price !== '' && obj.price != null) obj.price = Number(obj.price);
    if (typeof obj.active === 'string') {
      obj.active = obj.active === 'TRUE' || obj.active === 'true' || obj.active === '1';
    }
  }
  if (name === 'user_consents') {
    if (typeof obj.marketing_opt_in === 'string') {
      obj.marketing_opt_in = obj.marketing_opt_in === 'TRUE' || obj.marketing_opt_in === 'true';
    }
  }
  if (name === 'coupons') {
    if (typeof obj.used === 'string') {
      obj.used = obj.used === 'TRUE' || obj.used === 'true';
    }
  }
  return obj;
}

function findById_(name, id) {
  return listRows_(name).filter(function (r) { return r.id === id; })[0] || null;
}

function findWhere_(name, predicate) {
  return listRows_(name).filter(predicate);
}

/** Cabeceras reales de la hoja (orden en Sheets), no el array HEADERS fijo */
function sheetHeaders_(name) {
  var sheet = getSheet_(name);
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '');
  });
  // Si faltan columnas del schema, ensureSchema_ las agrega
  var missing = HEADERS[name].filter(function (h) {
    return headers.indexOf(h) < 0;
  });
  if (missing.length) {
    ensureSchema_();
    lastCol = Math.max(sheet.getLastColumn(), 1);
    headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || '');
    });
  }
  return headers.filter(function (h) { return !!h; });
}

function appendRow_(name, obj) {
  var sheet = getSheet_(name);
  var headers = sheetHeaders_(name);
  var row = headers.map(function (h) {
    var v = obj[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'boolean') return v;
    return v;
  });
  sheet.appendRow(row);
  return normalizeRow_(name, obj);
}

/** Repara clientes donde name y created_at quedaron intercambiados por un bug de columnas */
function repairCustomersNames_() {
  var sheet = getSheet_('customers');
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { fixed: 0 };
  var headers = values[0];
  var nameIdx = headers.indexOf('name');
  var createdIdx = headers.indexOf('created_at');
  if (nameIdx < 0 || createdIdx < 0) return { fixed: 0, reason: 'sin columnas name/created_at' };
  var isoRe = /^\d{4}-\d{2}-\d{2}T/;
  var fixed = 0;
  for (var i = 1; i < values.length; i++) {
    var nameVal = String(values[i][nameIdx] || '');
    var createdVal = String(values[i][createdIdx] || '');
    // Caso bug: name tiene ISO y created_at tiene el nombre (o vacío raro)
    if (isoRe.test(nameVal) && !isoRe.test(createdVal)) {
      values[i][nameIdx] = createdVal;
      values[i][createdIdx] = nameVal;
      fixed++;
    }
  }
  if (fixed) {
    sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  }
  return { fixed: fixed };
}

function updateRowById_(name, id, patch) {
  var sheet = getSheet_(name);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var idCol = headers.indexOf('id');
  for (var i = 1; i < values.length; i++) {
    if (values[i][idCol] === id) {
      var obj = {};
      for (var j = 0; j < headers.length; j++) {
        obj[headers[j]] = values[i][j];
      }
      Object.keys(patch).forEach(function (k) {
        if (HEADERS[name].indexOf(k) >= 0) obj[k] = patch[k];
      });
      var row = headers.map(function (h) {
        var v = obj[h];
        if (v === undefined || v === null) return '';
        return v;
      });
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([row]);
      return normalizeRow_(name, obj);
    }
  }
  throw new Error('Registro no encontrado: ' + name + '/' + id);
}

function upsertBusiness_(data) {
  var id = data.id || uuid_();
  var existing = data.id ? findById_('businesses', data.id) : null;
  var row = {
    id: id,
    name: data.name || (existing && existing.name) || '',
    logo_url: data.logo_url != null ? data.logo_url : (existing && existing.logo_url) || '',
    created_at: (existing && existing.created_at) || nowIso_(),
  };
  if (!row.name) throw new Error('name es obligatorio');
  if (existing) return updateRowById_('businesses', id, row);
  return appendRow_('businesses', row);
}

function slugify_(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 48) || 'sucursal';
}

function upsertBranch_(data) {
  var id = data.id || uuid_();
  var existing = data.id ? findById_('branches', data.id) : null;
  var radius = Number(data.geofence_radius_m != null ? data.geofence_radius_m : (existing && existing.geofence_radius_m) || 500);
  if (radius < 100 || radius > 1000) {
    throw new Error('geofence_radius_m debe estar entre 100 y 1000');
  }
  var name = data.name || (existing && existing.name) || '';
  var slug = data.slug || (existing && existing.slug) || slugify_(name);
  // slug único
  var clash = findWhere_('branches', function (b) { return b.slug === slug && b.id !== id; })[0];
  if (clash) slug = slug + '-' + id.substring(0, 6);

  var row = {
    id: id,
    business_id: data.business_id || (existing && existing.business_id) || '',
    name: name,
    slug: slug,
    address: data.address != null ? data.address : (existing && existing.address) || '',
    lat: data.lat != null ? Number(data.lat) : (existing && existing.lat) || '',
    lng: data.lng != null ? Number(data.lng) : (existing && existing.lng) || '',
    geofence_radius_m: radius,
    logo_url: data.logo_url != null ? data.logo_url : (existing && existing.logo_url) || '',
    photo_url: data.photo_url != null ? data.photo_url : (existing && existing.photo_url) || '',
    created_at: (existing && existing.created_at) || nowIso_(),
  };
  if (!row.name) throw new Error('name es obligatorio');
  if (!row.business_id) throw new Error('business_id es obligatorio');
  if (existing) return updateRowById_('branches', id, row);
  return appendRow_('branches', row);
}

function getBranchBySlug_(slug) {
  if (!slug) throw new Error('slug requerido');
  var branch = findWhere_('branches', function (b) { return b.slug === slug; })[0];
  if (!branch) throw new Error('Sucursal no encontrada');
  var business = findById_('businesses', branch.business_id);
  var campaigns = findWhere_('campaigns', function (c) {
    return c.branch_id === branch.id && isCampaignLive_(c);
  });
  return { branch: branch, business: business, campaigns: campaigns };
}

function isCampaignLive_(c) {
  if (!c.active) return false;
  var now = Date.now();
  if (c.starts_at) {
    var s = new Date(c.starts_at).getTime();
    if (!isNaN(s) && now < s) return false;
  }
  if (c.ends_at) {
    var e = new Date(c.ends_at).getTime();
    if (!isNaN(e) && now > e) return false;
  }
  // schedule_json opcional: { days:[1,2,3], start:"09:00", end:"21:00" } (días 0=dom)
  if (c.schedule_json) {
    try {
      var sch = typeof c.schedule_json === 'string' ? JSON.parse(c.schedule_json) : c.schedule_json;
      if (sch && sch.days && sch.days.length) {
        var d = new Date();
        var day = d.getDay();
        if (sch.days.indexOf(day) < 0 && sch.days.indexOf(String(day)) < 0) return false;
      }
      if (sch && sch.start && sch.end) {
        var hhmm = ('0' + new Date().getHours()).slice(-2) + ':' + ('0' + new Date().getMinutes()).slice(-2);
        if (hhmm < sch.start || hhmm > sch.end) return false;
      }
    } catch (err) { /* ignore bad schedule */ }
  }
  return true;
}

function listCampaigns_(data) {
  var items = listRows_('campaigns');
  if (data.branch_id) {
    items = items.filter(function (c) { return c.branch_id === data.branch_id; });
  }
  if (data.activeOnly === 'true' || data.activeOnly === true) {
    items = items.filter(isCampaignLive_);
  }
  return { items: items };
}

function upsertCampaign_(data) {
  var id = data.id || uuid_();
  var existing = data.id ? findById_('campaigns', data.id) : null;
  var active = data.active;
  if (active === undefined) active = existing ? existing.active : false;
  if (typeof active === 'string') active = active === 'true' || active === 'TRUE';

  var row = {
    id: id,
    branch_id: data.branch_id || (existing && existing.branch_id) || '',
    title: data.title || (existing && existing.title) || '',
    description: data.description != null ? data.description : (existing && existing.description) || '',
    price: data.price != null ? Number(data.price) : (existing && existing.price) || 0,
    image_url: data.image_url != null ? data.image_url : (existing && existing.image_url) || '',
    starts_at: data.starts_at != null ? data.starts_at : (existing && existing.starts_at) || '',
    ends_at: data.ends_at != null ? data.ends_at : (existing && existing.ends_at) || '',
    schedule_json: data.schedule_json != null
      ? (typeof data.schedule_json === 'string' ? data.schedule_json : JSON.stringify(data.schedule_json))
      : (existing && existing.schedule_json) || '',
    active: !!active,
    published_at: (existing && existing.published_at) || '',
    created_at: (existing && existing.created_at) || nowIso_(),
  };
  if (!row.branch_id) throw new Error('branch_id obligatorio');
  if (!row.title) throw new Error('title obligatorio');
  if (existing) return updateRowById_('campaigns', id, row);
  return appendRow_('campaigns', row);
}

function publishCampaign_(data) {
  if (!data.id) throw new Error('id de campaña requerido');
  var campaign = updateRowById_('campaigns', data.id, {
    active: true,
    published_at: nowIso_(),
  });
  var subscribers = listSubscribers_(campaign.branch_id).subscribers || [];
  var notifications = [];
  subscribers.forEach(function (sub) {
    if (!sub.marketing_opt_in) {
      appendRow_('notification_logs', {
        id: uuid_(),
        customer_id: sub.customer_id,
        campaign_id: campaign.id,
        branch_id: campaign.branch_id,
        trigger: 'publish',
        status: 'skipped',
        reason: 'sin_consentimiento',
        created_at: nowIso_(),
      });
      return;
    }
    if (wasNotifiedRecently_(sub.customer_id, campaign.id, 'publish')) {
      appendRow_('notification_logs', {
        id: uuid_(),
        customer_id: sub.customer_id,
        campaign_id: campaign.id,
        branch_id: campaign.branch_id,
        trigger: 'publish',
        status: 'skipped',
        reason: 'cooldown',
        created_at: nowIso_(),
      });
      return;
    }
    appendRow_('notification_logs', {
      id: uuid_(),
      customer_id: sub.customer_id,
      campaign_id: campaign.id,
      branch_id: campaign.branch_id,
      trigger: 'publish',
      status: 'queued',
      reason: '',
      created_at: nowIso_(),
    });
    notifications.push({
      customer_id: sub.customer_id,
      device_id: sub.device_id,
      endpoint: sub.endpoint,
      keys_json: sub.keys_json,
      title: '¡Nueva promo en ' + (sub.branch_name || 'DIGIYA') + '!',
      body: campaign.title + (campaign.price ? ' — S/' + campaign.price : ''),
      url: '/c/' + (sub.branch_slug || ''),
      campaign: campaign,
    });
  });
  return {
    campaign: campaign,
    subscriberCount: subscribers.length,
    notifications: notifications,
    message: 'Campaña publicada. Entrega push vía clientes/SW suscritos.',
  };
}

function registerCustomer_(data) {
  if (!data.device_id) throw new Error('device_id requerido');
  if (!data.branch_id) throw new Error('branch_id requerido');
  var name = String(data.name || '').trim();
  var existing = findWhere_('customers', function (c) {
    return c.device_id === data.device_id && c.branch_id === data.branch_id;
  })[0];
  if (existing) {
    if (name && existing.name !== name) {
      return updateRowById_('customers', existing.id, { name: name });
    }
    return existing;
  }
  return appendRow_('customers', {
    id: uuid_(),
    device_id: data.device_id,
    branch_id: data.branch_id,
    name: name,
    created_at: nowIso_(),
  });
}

function saveConsent_(data) {
  if (!data.customer_id) throw new Error('customer_id requerido');
  var optIn = data.marketing_opt_in === true || data.marketing_opt_in === 'true';
  if (!optIn) throw new Error('El consentimiento publicitario debe ser explícito (marketing_opt_in=true)');
  var existing = findWhere_('user_consents', function (c) {
    return c.customer_id === data.customer_id;
  })[0];
  if (existing) {
    return updateRowById_('user_consents', existing.id, {
      marketing_opt_in: true,
      consented_at: nowIso_(),
    });
  }
  return appendRow_('user_consents', {
    id: uuid_(),
    customer_id: data.customer_id,
    marketing_opt_in: true,
    consented_at: nowIso_(),
  });
}

function savePushSubscription_(data) {
  if (!data.customer_id || !data.branch_id) {
    throw new Error('customer_id y branch_id requeridos');
  }
  var endpoint = data.endpoint || data.device_id || '';
  var keys = data.keys_json != null
    ? (typeof data.keys_json === 'string' ? data.keys_json : JSON.stringify(data.keys_json))
    : JSON.stringify(data.keys || {});
  var existing = findWhere_('push_subscriptions', function (s) {
    return s.customer_id === data.customer_id && s.branch_id === data.branch_id;
  })[0];
  var row = {
    id: existing ? existing.id : uuid_(),
    customer_id: data.customer_id,
    branch_id: data.branch_id,
    endpoint: endpoint,
    keys_json: keys,
    updated_at: nowIso_(),
  };
  if (existing) return updateRowById_('push_subscriptions', existing.id, row);
  return appendRow_('push_subscriptions', row);
}

function listSubscribers_(branchId) {
  if (!branchId) throw new Error('branch_id requerido');
  var branch = findById_('branches', branchId);
  var customers = findWhere_('customers', function (c) { return c.branch_id === branchId; });
  var consents = listRows_('user_consents');
  var subs = listRows_('push_subscriptions');
  var subscribers = customers.map(function (c) {
    var consent = consents.filter(function (x) { return x.customer_id === c.id; })[0];
    var sub = subs.filter(function (x) { return x.customer_id === c.id && x.branch_id === branchId; })[0];
    return {
      customer_id: c.id,
      device_id: c.device_id,
      marketing_opt_in: !!(consent && consent.marketing_opt_in),
      endpoint: sub ? sub.endpoint : '',
      keys_json: sub ? sub.keys_json : '',
      branch_name: branch ? branch.name : '',
      branch_slug: branch ? branch.slug : '',
    };
  });
  return { subscribers: subscribers };
}

function listCustomersWithMeta_(branchId) {
  try { repairCustomersNames_(); } catch (e) { /* ignore */ }
  var customers = listRows_('customers');
  if (branchId) customers = customers.filter(function (c) { return c.branch_id === branchId; });
  var consents = listRows_('user_consents');
  var subs = listRows_('push_subscriptions');
  return customers.map(function (c) {
    var consent = consents.filter(function (x) { return x.customer_id === c.id; })[0];
    var sub = subs.filter(function (x) { return x.customer_id === c.id; })[0];
    var displayName = String(c.name || '').trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(displayName)) displayName = '';
    return {
      id: c.id,
      device_id: c.device_id,
      branch_id: c.branch_id,
      name: displayName,
      created_at: c.created_at,
      marketing_opt_in: !!(consent && consent.marketing_opt_in),
      has_subscription: !!sub,
    };
  });
}

function haversineMeters_(lat1, lng1, lat2, lng2) {
  var R = 6371000;
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLng = (lng2 - lng1) * toRad;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function wasNotifiedRecently_(customerId, campaignId, trigger) {
  var logs = findWhere_('notification_logs', function (l) {
    return (
      l.customer_id === customerId &&
      l.campaign_id === campaignId &&
      l.trigger === trigger &&
      (l.status === 'queued' || l.status === 'sent' || l.status === 'delivered')
    );
  });
  if (!logs.length) return false;
  var latest = logs.sort(function (a, b) {
    return new Date(b.created_at) - new Date(a.created_at);
  })[0];
  // Si sigue en cola y aún no se entregó, no duplicar
  if (latest.status === 'queued') return true;
  var t = new Date(latest.created_at).getTime();
  return Date.now() - t < DEFAULT_COOLDOWN_MS;
}

function checkGeofence_(data) {
  if (!data.customer_id || !data.branch_id) {
    throw new Error('customer_id y branch_id requeridos');
  }
  var lat = Number(data.lat);
  var lng = Number(data.lng);
  var accuracy = Number(data.accuracy_m != null ? data.accuracy_m : 9999);
  if (isNaN(lat) || isNaN(lng)) throw new Error('lat/lng inválidos');

  var branch = findById_('branches', data.branch_id);
  if (!branch) throw new Error('Sucursal no encontrada');
  if (branch.lat === '' || branch.lng === '') {
    throw new Error('La sucursal no tiene coordenadas');
  }

  var consent = findWhere_('user_consents', function (c) {
    return c.customer_id === data.customer_id && c.marketing_opt_in;
  })[0];
  if (!consent) {
    return {
      inside: false,
      notified: false,
      reason: 'sin_consentimiento',
      distance_m: null,
    };
  }

  if (accuracy > MAX_GPS_ACCURACY_M) {
    return {
      inside: false,
      notified: false,
      reason: 'precision_insuficiente',
      accuracy_m: accuracy,
      distance_m: null,
    };
  }

  var distance = haversineMeters_(lat, lng, Number(branch.lat), Number(branch.lng));
  var radius = Number(branch.geofence_radius_m) || 500;
  var inside = distance <= radius;

  appendRow_('proximity_events', {
    id: uuid_(),
    customer_id: data.customer_id,
    branch_id: branch.id,
    event_type: inside ? 'ENTER' : 'EXIT',
    distance_m: Math.round(distance * 10) / 10,
    accuracy_m: accuracy,
    created_at: nowIso_(),
  });

  if (!inside) {
    return {
      inside: false,
      notified: false,
      reason: 'fuera_de_geocerca',
      distance_m: Math.round(distance * 10) / 10,
      radius_m: radius,
    };
  }

  var campaigns = findWhere_('campaigns', function (c) {
    return c.branch_id === branch.id && isCampaignLive_(c);
  });
  if (!campaigns.length) {
    return {
      inside: true,
      notified: false,
      reason: 'sin_campana_activa',
      distance_m: Math.round(distance * 10) / 10,
      radius_m: radius,
    };
  }

  var campaign = campaigns.sort(function (a, b) {
    return new Date(b.published_at || b.created_at) - new Date(a.published_at || a.created_at);
  })[0];

  if (wasNotifiedRecently_(data.customer_id, campaign.id, 'proximity')) {
    return {
      inside: true,
      notified: false,
      reason: 'cooldown',
      distance_m: Math.round(distance * 10) / 10,
      radius_m: radius,
      campaign: campaign,
    };
  }

  appendRow_('notification_logs', {
    id: uuid_(),
    customer_id: data.customer_id,
    campaign_id: campaign.id,
    branch_id: branch.id,
    trigger: 'proximity',
    status: 'queued',
    reason: '',
    created_at: nowIso_(),
  });

  var body =
    '¡Estás cerca de ' + branch.name + '! Tenemos una promoción especial: ' +
    campaign.title +
    (campaign.price ? ' por S/' + campaign.price : '') +
    '. ¡Ven y disfrútalo!';

  return {
    inside: true,
    notified: true,
    reason: 'ok',
    distance_m: Math.round(distance * 10) / 10,
    radius_m: radius,
    notification: {
      title: '¡Estás cerca de ' + branch.name + '!',
      body: body,
      url: '/c/' + branch.slug,
      campaign: campaign,
    },
  };
}

function geocodeAddress_(address) {
  if (!address) throw new Error('address requerido');
  var q = String(address).replace(/\s+/g, ' ').trim();
  var variants = [q];
  if (!/per[uú]/i.test(q)) variants.push(q + ', Peru');

  var i;
  for (i = 0; i < variants.length; i++) {
    var photonUrl =
      'https://photon.komoot.io/api/?q=' + encodeURIComponent(variants[i]) + '&limit=1&lang=es';
    var pr = UrlFetchApp.fetch(photonUrl, { muteHttpExceptions: true });
    if (pr.getResponseCode() < 400) {
      var pdata = JSON.parse(pr.getContentText());
      if (pdata.features && pdata.features.length) {
        var f = pdata.features[0];
        var p = f.properties || {};
        var display = [p.name, p.street, p.housenumber, p.city, p.state, p.country]
          .filter(function (x) { return !!x; })
          .join(', ');
        return {
          lat: Number(f.geometry.coordinates[1]),
          lng: Number(f.geometry.coordinates[0]),
          display_name: display || variants[i],
        };
      }
    }
  }

  for (i = 0; i < variants.length; i++) {
    var url =
      'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' +
      encodeURIComponent(variants[i]);
    var resp = UrlFetchApp.fetch(url, {
      headers: { 'User-Agent': 'DIGIYA-MVP/1.0 (proximity-marketing-demo)' },
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() >= 400) continue;
    var arr = JSON.parse(resp.getContentText());
    if (arr.length) {
      return {
        lat: Number(arr[0].lat),
        lng: Number(arr[0].lon),
        display_name: arr[0].display_name,
      };
    }
  }

  throw new Error('No se encontraron coordenadas. Prueba: Calle Número, Ciudad, Peru');
}

function pollNotifications_(data) {
  var deviceId = data.device_id;
  if (!deviceId) return { items: [] };
  var customers = findWhere_('customers', function (c) {
    return c.device_id === deviceId;
  });
  if (!customers.length) return { items: [] };
  var idset = {};
  customers.forEach(function (c) { idset[c.id] = true; });

  var logs = findWhere_('notification_logs', function (l) {
    return idset[l.customer_id] && l.status === 'queued' && l.trigger === 'publish';
  });

  var items = [];
  logs.forEach(function (l) {
    var campaign = findById_('campaigns', l.campaign_id);
    var branch = campaign ? findById_('branches', campaign.branch_id) : null;
    updateRowById_('notification_logs', l.id, { status: 'delivered' });
    if (campaign) {
      items.push({
        title: '¡Nueva promo en ' + (branch ? branch.name : 'la cafetería') + '!',
        body: campaign.title + (campaign.price ? ' — S/' + campaign.price : ''),
        url: '/c/' + (branch ? branch.slug : ''),
      });
    }
  });
  return { items: items };
}

function seedCafeCentral_(data) {
  ensureSchema_();
  var businesses = findWhere_('businesses', function (b) {
    return String(b.name).toLowerCase() === 'café central' || String(b.name).toLowerCase() === 'cafe central';
  });
  var business = businesses[0] || upsertBusiness_({
    name: 'Café Central',
    logo_url: '',
    adminToken: data.adminToken,
  });

  var branches = findWhere_('branches', function (b) {
    return b.business_id === business.id || b.slug === 'cafe-central';
  });
  var coords = data.lat && data.lng
    ? { lat: Number(data.lat), lng: Number(data.lng), display_name: data.address || '' }
    : geocodeAddress_(data.address || 'Jirón de la Unión 100, Lima, Peru');

  var branch = branches[0] || upsertBranch_({
    business_id: business.id,
    name: 'Café Central',
    slug: 'cafe-central',
    address: data.address || coords.display_name || 'Jirón de la Unión 100, Lima',
    lat: coords.lat,
    lng: coords.lng,
    geofence_radius_m: Number(data.geofence_radius_m) || 1000,
    logo_url: '',
    photo_url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
    adminToken: data.adminToken,
  });

  var campaigns = findWhere_('campaigns', function (c) { return c.branch_id === branch.id; });
  var campaign = campaigns[0] || upsertCampaign_({
    branch_id: branch.id,
    title: 'Café + croissant por S/10',
    description: 'Disfruta un café recién hecho y un croissant crujiente a precio especial. Solo por tiempo limitado.',
    price: 10,
    image_url: '',
    active: true,
    published_at: nowIso_(),
    adminToken: data.adminToken,
  });
  if (!campaign.published_at) {
    campaign = updateRowById_('campaigns', campaign.id, {
      active: true,
      published_at: nowIso_(),
    });
  }

  return {
    business: business,
    branch: branch,
    campaign: campaign,
    clientPath: '/c/' + branch.slug,
  };
}

/** Utilidad: guardar SPREADSHEET_ID y ADMIN_TOKEN desde el editor */
function configureScriptProperties() {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_TOKEN', 'digiya-admin-demo');
  // props.setProperty('SPREADSHEET_ID', 'PEGAR_ID_DE_LA_SHEET');
  Logger.log(props.getProperties());
}
