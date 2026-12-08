import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { applyEvent, newState, validateEvent } from './public/domain.js';

const demo = process.argv.includes('--demo');
const host = process.env.SHOP_HOST || '127.0.0.1';
const port = Number(process.env.SHOP_PORT || 4173);
const filename = resolve(process.env.SHOP_DB || (demo ? 'data/demo.sqlite' : 'data/shop.sqlite'));
const ownerName = process.env.SHOP_OWNER || 'owner';
const ownerPassword = demo ? 'demo-owner' : process.env.SHOP_OWNER_PASSWORD;
const androidOrigin = 'https://appassets.androidplatform.net';
const ownerOnly = new Set(['product', 'productUpdate', 'supplier', 'withdrawal', 'float', 'adjustment', 'bankConfirm']);
const devicePattern = /^[a-zA-Z0-9-]{8,80}$/;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const userPattern = /^[a-z0-9][a-z0-9_.-]{2,31}$/;
const assets = new Map(Object.entries({
  '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/domain.js': ['domain.js', 'text/javascript'],
  '/offline.js': ['offline.js', 'text/javascript'], '/sw.js': ['sw.js', 'text/javascript'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
}));

mkdirSync(dirname(filename), { recursive: true });
const db = new DatabaseSync(filename, { timeout: 5000 });
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username),
    device TEXT NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, last_seen INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS events (
    sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, username TEXT NOT NULL,
    event TEXT NOT NULL
  ) STRICT;
`);

const query = (sql, ...params) => db.prepare(sql).get(...params);
const rows = (sql, ...params) => db.prepare(sql).all(...params);
const write = (sql, ...params) => db.prepare(sql).run(...params);
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const profile = ({ username, name, role }) => ({ username, name, role });
const passwordHash = (password, salt = randomBytes(16).toString('hex')) =>
  salt + ':' + scryptSync(password, salt, 64).toString('hex');
const passwordMatches = (password, saved) => {
  const actual = passwordHash(password, saved.split(':')[0]);
  return timingSafeEqual(Buffer.from(saved), Buffer.from(actual));
};

if (!query("SELECT username FROM users WHERE role = 'owner'")) {
  if (!ownerPassword || ownerPassword.length < 8 || !userPattern.test(ownerName)) {
    console.error('Set SHOP_OWNER_PASSWORD to at least 8 characters before first startup.');
    process.exit(1);
  }
  write('INSERT INTO users VALUES (?, ?, ?, ?)', ownerName, 'Shop Owner', passwordHash(ownerPassword), 'owner');
}

const saveEvent = (event, username) => write(
  'INSERT INTO events (id, username, event) VALUES (?, ?, ?)', event.id, username, JSON.stringify(event),
);

if (demo && !query('SELECT id FROM events LIMIT 1')) {
  write('INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?)', 'sales', 'Counter Staff', passwordHash('demo-sales'), 'sales');
  seedDemo();
}

function seedDemo() {
  const now = Date.now();
  const add = (type, data, minutes = 0, name = 'Shop Owner') => {
    const id = randomUUID();
    saveEvent({ id, type, data, time: now - minutes * 60_000, actor: name, device: 'demo-data' }, ownerName);
    return id;
  };
  const product = (name, model, variant, price, opening) =>
    add('product', { name, model, variant, price: price * 100, opening }, 1000);
  const original = product('Apple battery', 'iPhone 13 Pro', 'Original', 2500, 64);
  const interlink = product('Apple battery', 'iPhone 13 Pro', 'Interlink A+', 850, 124);
  product('Apple battery', 'iPhone 13 Pro', 'Local', 650, 82);
  const max = product('Apple battery', 'iPhone 13 Pro Max', 'Interlink A+', 950, 51);
  product('Samsung battery', 'Galaxy A32', 'Original', 1450, 38);
  const earbuds = product('Wireless earbuds', 'AirPods Pro', 'Premium', 2750, 43);
  product('USB-C cable', 'Universal', 'Braided', 450, 114);
  product('Display panel', 'Redmi Note 12', 'Original', 7200, 19);
  const ali = add('customer', { name: 'Ali Mobile Center', phone: '', opening: 2100000 }, 1000);
  const city = add('customer', { name: 'City Phone Repair', phone: '', opening: 540000 }, 1000);
  add('supplier', { name: 'Metro Mobile Supply', phone: '', opening: 4200000 }, 1000);
  add('supplier', { name: 'Techline Traders', phone: '', opening: 1250000 }, 1000);
  add('float', { amount: 1500000, reason: 'Opening cash' }, 300);
  const sale = (customer, item, quantity, price, amount, method, minutes) => add('sale', {
    customer, lines: [{ product: item, quantity, price: price * 100 }], amount: amount * 100, method,
  }, minutes, 'Counter Staff');
  sale(ali, interlink, 15, 800, 8000, 'cash', 55);
  const transfer = sale('', earbuds, 3, 2750, 8250, 'bank', 44);
  add('bankConfirm', { transfer }, 43);
  sale('', original, 2, 2500, 5000, 'cash', 34);
  sale(city, max, 20, 900, 10000, 'cash', 19);
  add('expense', { amount: 35000, method: 'cash', reason: 'Packing material' }, 15, 'Counter Staff');
  sale('', interlink, 5, 850, 4250, 'bank', 9);
  add('collection', { customer: ali, amount: 300000, method: 'cash' }, 4, 'Counter Staff');
}

function fullState() {
  return rows('SELECT event FROM events ORDER BY sequence')
    .reduce((state, row) => applyEvent(state, JSON.parse(row.event)), newState());
}

function snapshot(state, user, device) {
  const devices = rows(`
    SELECT username, device, MAX(last_seen) AS lastSeen, MAX(label) AS label
    FROM sessions WHERE last_seen IS NOT NULL GROUP BY device, username ORDER BY lastSeen DESC
  `);
  if (user.role !== 'owner') {
    const privateTypes = new Set(['withdrawal', 'float', 'drawerCount']);
    state.history = state.history.filter((entry) => !privateTypes.has(entry.type));
    state.drawerCount = null;
  }
  return {
    state, device, syncedAt: Date.now(),
    devices: user.role === 'owner' ? devices : devices.filter((item) => item.device === device),
    users: user.role === 'owner' ? rows('SELECT username, name, role FROM users ORDER BY role, name') : [],
  };
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function getBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw Error();
    return parsed;
  } catch {
    throw Object.assign(new Error('Invalid request body.'), { status: 400 });
  }
}

const attempts = new Map();
const fallBackHash = passwordHash(randomBytes(24).toString('hex'));
async function signIn(req, res) {
  const { username, password, device, label } = await getBody(req);
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200
    || typeof device !== 'string' || !devicePattern.test(device)) {
    return send(res, 400, { error: 'Enter a username and password.' });
  }
  const now = Date.now();
  for (const [key, value] of attempts) if (value.until < now) attempts.delete(key);
  const key = req.socket.remoteAddress + '|' + username.slice(0, 32).toLowerCase();
  const recent = attempts.get(key) || { count: 0, until: now + 300_000 };
  if (recent.count >= 10) return send(res, 429, { error: 'Try signing in again in a few minutes.' });
  const user = query('SELECT * FROM users WHERE username = ?', username.trim().toLowerCase());
  if (!passwordMatches(password, user?.password || fallBackHash) || !user) {
    recent.count += 1;
    attempts.set(key, recent);
    return send(res, 401, { error: 'The username or password is incorrect.' });
  }
  attempts.delete(key);
  const token = randomBytes(32).toString('hex');
  const deviceLabel = typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : 'Counter device';
  write('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)', hashToken(token), user.username, device, deviceLabel, now, now);
  send(res, 200, { token, user: profile(user), ...snapshot(fullState(), user, device) });
}

function sync(user, events) {
  const accepted = [];
  const rejected = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    const state = fullState();
    for (const entry of events) {
      const { id, data, type, time } = entry || {};
      const reject = (reason) => rejected.push({ id, reason });
      if (typeof id !== 'string' || !idPattern.test(id)) {
        reject('Invalid record identifier.');
        continue;
      }
      const previous = query('SELECT username, event FROM events WHERE id = ?', id);
      if (previous) {
        const saved = JSON.parse(previous.event);
        if (previous.username === user.username && saved.device === user.device
          && saved.type === type && saved.time === time && isDeepStrictEqual(saved.data, data)) {
          accepted.push(id);
        } else reject('This record identifier was already used.');
        continue;
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)
        || !Number.isSafeInteger(time) || time < 0 || time > Date.now() + 86_400_000
        || (user.role !== 'owner' && (ownerOnly.has(type) || (type === 'customer' && data.opening !== 0)))
        || !validateEvent(state, entry)) {
        reject('This entry conflicts with the shop records or needs correction.');
        continue;
      }
      const event = { id, type, time, data, actor: user.name, device: user.device };
      applyEvent(state, event);
      saveEvent(event, user.username);
      accepted.push(id);
    }
    write('UPDATE sessions SET last_seen = ? WHERE token = ?', Date.now(), user.sessionToken);
    const view = snapshot(state, user, user.device);
    db.exec('COMMIT');
    return { ...view, accepted, rejected };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

async function handleApi(req, res, path) {
  const { method } = req;
  if (path === '/api/config' && method === 'GET') return send(res, 200, { demo });
  if (path === '/api/login' && method === 'POST') return signIn(req, res);
  const token = (req.headers.authorization || '').match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  const user = token && query(`
    SELECT users.username, users.name, users.role, sessions.device, sessions.token AS sessionToken
    FROM sessions JOIN users USING(username) WHERE sessions.token = ?
  `, hashToken(token));
  if (!user) return send(res, 401, { error: 'Sign in again to sync this device.' });

  if (path === '/api/logout' && method === 'POST') {
    write('DELETE FROM sessions WHERE token = ?', user.sessionToken);
    return send(res, 200, {});
  }
  if (path === '/api/sync' && method === 'POST') {
    const { events } = await getBody(req);
    if (!Array.isArray(events) || events.length > 100) return send(res, 400, { error: 'Invalid sync batch.' });
    return send(res, 200, sync(user, events));
  }
  if (path === '/api/users' && method === 'POST' && user.role === 'owner') {
    const { username, name, password } = await getBody(req);
    if (typeof username !== 'string' || !userPattern.test(username) || typeof name !== 'string'
      || !name.trim() || name.length > 80 || typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return send(res, 400, { error: 'Use a valid username, name, and a password of at least 8 characters.' });
    }
    if (query('SELECT username FROM users WHERE username = ?', username)) {
      return send(res, 409, { error: 'That username already exists.' });
    }
    write('INSERT INTO users VALUES (?, ?, ?, ?)', username, name.trim(), passwordHash(password), 'sales');
    return send(res, 201, { username, name: name.trim(), role: 'sales' });
  }
  return send(res, 404, { error: 'This action is unavailable.' });
}

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const origin = req.headers.origin;
    if (origin === androidOrigin) {
      res.setHeader('Access-Control-Allow-Origin', androidOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (path.startsWith('/api/')) {
      if (req.method === 'OPTIONS' && origin === androidOrigin) return res.writeHead(204).end();
      await handleApi(req, res, path);
      return;
    }
    const asset = assets.get(path);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) return send(res, 404, { error: 'Page not found.' });
    const [file, contentType] = asset;
    const contents = await readFile(new URL('./public/' + file, import.meta.url));
    res.writeHead(200, {
      'Content-Type': contentType + '; charset=utf-8',
      'Content-Length': contents.length,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'The shop service hit an error.' });
  }
});
server.listen(port, host, () => console.log(`Stockroom ${demo ? 'demo ' : ''}available at http://${host}:${server.address().port}`));
