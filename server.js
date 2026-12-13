// Local development server: serves the website in docs/ and the /api payment routes.
// Run with:  npm run dev   (reads Razorpay keys from .env)
// Listens on 127.0.0.1 only, so it is not reachable from other devices.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createOrder, verifyPayment } = require('./lib/booking');

const PORT = Number(process.env.PORT) || 8000;
const ROOT = path.join(__dirname, 'docs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const routes = {
  '/api/create-order': createOrder,
  '/api/verify-payment': verifyPayment,
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 20000) reject(new Error('Body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url.replace(/^\/+/, '/'), 'http://localhost');
  } catch {
    return send(res, 400, 'Bad request', 'text/plain');
  }

  if (routes[url.pathname]) {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    try {
      const input = JSON.parse((await readBody(req)) || '{}');
      const result = await routes[url.pathname](input);
      return send(res, result.status, result.body);
    } catch (err) {
      console.error(err);
      return send(res, 400, { error: 'Invalid request.' });
    }
  }

  let filePath;
  try {
    filePath = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  } catch {
    return send(res, 400, 'Bad request', 'text/plain');
  }
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  if (url.pathname.endsWith('/')) filePath = path.join(filePath, 'index.html');

  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const configured = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET;
  console.log(`Ibbani Travels running at http://localhost:${PORT}`);
  console.log(configured ? 'Razorpay keys loaded.' : 'Razorpay keys missing — copy .env.example to .env and add your test keys.');
});
