import os from 'node:os';
import { handleAction } from './store.mjs';

function lanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

export function digiyaLanApi() {
  return {
    name: 'digiya-lan-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();

        if (req.url.startsWith('/api/lan-info') && req.method === 'GET') {
          const ips = lanIps();
          const port = server.config.server.port || 5173;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              ips,
              port,
              prefer: ips[0] ? `http://${ips[0]}:${port}` : `http://localhost:${port}`,
            }),
          );
          return;
        }

        if (req.url.startsWith('/api/digiya') && req.method === 'POST') {
          try {
            const body = await readBody(req);
            const { action, ...payload } = body;
            if (!action) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'action requerida' }));
              return;
            }
            const data = await handleAction(action, payload);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, data }));
          } catch (e) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: String(e.message || e) }));
          }
          return;
        }

        next();
      });
    },
  };
}
