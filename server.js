// Server: serves the page, keeps the list of rooms, and relays who is in each room and
// where they are. There is no database and there are no accounts.

'use strict';

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const APP = require('./app.config.json');

const env = process.env;
const PORT = Number(env.PORT) || 3000;
const DATA_DIR = env.DATA_DIR || path.join(__dirname, 'data');
const MAX_ROOMS = Number(env.MAX_ROOMS) || 200;
const MAX_USERS_PER_ROOM = Number(env.MAX_USERS_PER_ROOM) || 16;

// Avatar choices (everything a person can pick; anything else is ignored).
// The labels shown in the editor are in public/avatar.js.
const SHIRTS = ['#e4572e', '#2e86ab', '#3bb273', '#f3a712', '#8e44ad', '#e84393', '#16a085', '#d35400'];
const AVATAR = {
  skin: ['#f6d7b8', '#e8b98f', '#c98f62', '#a46a3f', '#7a4a2a', '#4f2f1c'],
  hair: ['short', 'medium', 'long', 'bun', 'ponytail', 'curly', 'none'],
  hairColor: ['#1b1a1c', '#3b2a20', '#6b4a2f', '#a9783f', '#d8b673', '#9c3f22', '#8f9094', '#e6e3dc'],
  pants: ['#34425a', '#23262d', '#5c6670', '#6f6a5c', '#b9a47c'],
  hat: ['none', 'hardhat-yellow', 'hardhat-white', 'hardhat-orange', 'cap', 'beanie', 'headphones', 'headscarf'],
  eyes: ['none', 'glasses', 'safety'],
  beard: ['none', 'full']
};
function cleanAvatar(a, fallbackShirt) {
  a = a && typeof a === 'object' ? a : {};
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  return {
    shirt: pick(a.shirt, SHIRTS, fallbackShirt),
    skin: pick(a.skin, AVATAR.skin, AVATAR.skin[1]),
    hair: pick(a.hair, AVATAR.hair, 'short'),
    hairColor: pick(a.hairColor, AVATAR.hairColor, AVATAR.hairColor[1]),
    pants: pick(a.pants, AVATAR.pants, AVATAR.pants[0]),
    hat: pick(a.hat, AVATAR.hat, 'none'),
    eyes: pick(a.eyes, AVATAR.eyes, 'none'),
    beard: pick(a.beard, AVATAR.beard, 'none'),
    vest: a.vest === true
  };
}

// ---------- helpers ----------
const cleanSlug = (r) => String(r || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);
const vec = (a, n, lim) => (Array.isArray(a) && a.length === n && a.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim)
  ? a.map((v) => Math.round(v * 10000) / 10000) : null);
const newId = () => crypto.randomBytes(6).toString('hex');
const safeEq = (a, b) => {
  if (!a || !b) return false;
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------- room list (saved to disk) ----------
const REGISTRY_FILE = path.join(DATA_DIR, 'rooms.json');
fs.mkdirSync(DATA_DIR, { recursive: true });
const registry = new Map(); // slug -> { slug, name, desc, unlisted, createdAt, creatorKey }
try {
  for (const r of JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'))) registry.set(r.slug, r);
} catch (e) { /* first start */ }
if (!registry.has('main')) {
  registry.set('main', { slug: 'main', name: 'Main hall', desc: 'Open room for everyone.', unlisted: false, createdAt: Date.now(), creatorKey: '' });
}
let registryTimer = null;
function saveRegistry() {
  clearTimeout(registryTimer);
  registryTimer = setTimeout(async () => {
    const tmp = `${REGISTRY_FILE}.${process.pid}.tmp`;
    try {
      await fsp.writeFile(tmp, JSON.stringify([...registry.values()]));
      await fsp.rename(tmp, REGISTRY_FILE);
    } catch (e) { console.error('could not save the room list', e.message); }
  }, 300);
}
saveRegistry();

function uniqueSlug(name) {
  const base = String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'room';
  let slug = base; let i = 2;
  while (registry.has(slug)) slug = `${base}-${i++}`;
  return slug;
}

// ---------- who is where ----------
const live = new Map(); // slug -> Map(person id -> socket)
const peopleIn = (slug) => live.get(slug) || new Map();

function roomSummary(r) {
  return { slug: r.slug, name: r.name, desc: r.desc, unlisted: !!r.unlisted, createdAt: r.createdAt, online: peopleIn(r.slug).size };
}
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(slug, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const [id, ws] of peopleIn(slug)) if (id !== exceptId && ws.readyState === 1) ws.send(data);
}
function publicPeer(ws) {
  const u = ws.user;
  return { id: u.id, name: u.name, avatar: u.avatar, device: u.device, p: u.p, q: u.q, s: u.s };
}
function deleteRoom(slug) {
  registry.delete(slug);
  saveRegistry();
  const people = peopleIn(slug);
  live.delete(slug);
  for (const ws of people.values()) { send(ws, { type: 'room-deleted' }); ws.close(); }
}

// ---------- HTTP ----------
const PUBLIC_DIR = path.join(__dirname, 'public');
const AFRAME_FILE = path.join(__dirname, 'node_modules', 'aframe', 'dist', 'aframe-v1.8.0.min.js');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary'
};

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function serveFile(res, file, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': cache || 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(file).pipe(res);
  });
}

// The page is never cached and its scripts are tagged with this deploy, so a page and its
// scripts always come from the same version. The app's name is filled in from app.config.json.
const BUILD = (env.RENDER_GIT_COMMIT || '').slice(0, 10) || Date.now().toString(36);
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PAGE = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
  .replace(/\{\{APP_NAME\}\}/g, () => escHtml(APP.name))
  .replace(/\{\{APP_TAGLINE\}\}/g, () => escHtml(APP.tagline))
  .replace(/(src|href)="\/((?:app|level|components|visuals|avatar)\.js|style\.css)"/g, (m0, attr, f) => `${attr}="/${f}?v=${BUILD}"`);

const server = http.createServer(async (req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  const m = req.method;
  try {
    if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (p === '/api/config') return json(res, 200, { shirts: SHIRTS });

    if (p === '/api/rooms' && m === 'GET') {
      const list = [...registry.values()].filter((r) => !r.unlisted).map(roomSummary)
        .sort((a, b) => (b.online - a.online) || (a.slug === 'main' ? -1 : b.slug === 'main' ? 1 : b.createdAt - a.createdAt));
      return json(res, 200, { rooms: list });
    }
    if (p === '/api/rooms' && m === 'POST') {
      const body = await readJsonBody(req).catch(() => null);
      if (!body || typeof body !== 'object') return json(res, 400, { error: 'Bad request.' });
      const name = cleanText(body.name, 40);
      if (!name) return json(res, 400, { error: 'Give the room a name.' });
      if (registry.size >= MAX_ROOMS) return json(res, 409, { error: 'The room limit has been reached.' });
      const r = { slug: uniqueSlug(name), name, desc: cleanText(body.desc, 140), unlisted: !!body.unlisted, createdAt: Date.now(), creatorKey: cleanText(body.key, 64) };
      registry.set(r.slug, r);
      saveRegistry();
      return json(res, 201, { room: roomSummary(r) });
    }
    const roomRoute = p.match(/^\/api\/rooms\/([a-z0-9_-]{1,40})$/);
    if (roomRoute) {
      const reg = registry.get(roomRoute[1]);
      if (!reg) return json(res, 404, { error: 'Room not found.' });
      if (m === 'GET') return json(res, 200, { room: roomSummary(reg) });
      if (m === 'DELETE') {
        if (reg.slug === 'main') return json(res, 403, { error: 'The main room cannot be deleted.' });
        if (!safeEq(req.headers['x-client-key'], reg.creatorKey)) return json(res, 403, { error: 'Only the person who created this room can delete it.' });
        deleteRoom(reg.slug);
        return json(res, 200, { ok: true });
      }
    }

    if (m !== 'GET' && m !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (p === '/' || p === '/index.html') {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(PAGE);
    }
    if (p === '/vendor/aframe.min.js') return serveFile(res, AFRAME_FILE, 'public, max-age=86400');
    const file = path.normalize(path.join(PUBLIC_DIR, p));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
    // avatar models (about 1 MB) and the 3D font are kept by the browser for a day
    return serveFile(res, file, /^\/(avatars|fonts)\//.test(p) ? 'public, max-age=86400' : undefined);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Server error.' });
  }
});

// ---------- WebSocket: joining, moving, leaving ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });

function joinRoom(ws, slug, m) {
  if (!registry.has(slug)) {
    // A link to a room that doesn't exist (any more): make it, as an unlisted room.
    if (registry.size >= MAX_ROOMS) { send(ws, { type: 'error', code: 'room_limit', message: 'The room limit has been reached.' }); return ws.close(); }
    registry.set(slug, { slug, name: slug, desc: '', unlisted: true, createdAt: Date.now(), creatorKey: '' });
    saveRegistry();
  }
  if (!live.has(slug)) live.set(slug, new Map());
  const people = live.get(slug);
  if (people.size >= MAX_USERS_PER_ROOM) {
    send(ws, { type: 'error', code: 'room_full', message: `This room is full (${MAX_USERS_PER_ROOM} people). Try another room.` });
    return ws.close();
  }
  const reg = registry.get(slug);
  const id = newId();
  ws.user = {
    id,
    name: cleanText(m.name, 24) || 'Guest',
    avatar: cleanAvatar(m.avatar, SHIRTS[people.size % SHIRTS.length]),
    device: cleanText(m.device, 12) || 'desktop',
    p: [0, 1.6, 20], q: [0, 0, 0, 1], s: 0
  };
  send(ws, {
    type: 'welcome', id,
    room: { slug, name: reg.name, desc: reg.desc, mine: safeEq(m.key, reg.creatorKey) },
    peers: [...people.values()].map(publicPeer)
  });
  people.set(id, ws);
  broadcast(slug, { type: 'peer-join', peer: publicPeer(ws) }, id);
}

function leaveRoom(ws, slug) {
  const people = live.get(slug);
  if (!ws.user || !people || !people.delete(ws.user.id)) return;
  broadcast(slug, { type: 'peer-leave', id: ws.user.id });
  if (people.size) return;
  live.delete(slug);
  // Rooms made just by opening a link belong to nobody, so they go when the last person leaves.
  // The link still works: it makes the room again.
  const reg = registry.get(slug);
  if (reg && reg.unlisted && !reg.creatorKey) { registry.delete(slug); saveRegistry(); }
}

wss.on('connection', (ws, req) => {
  const slug = cleanSlug(new URL(req.url, 'http://x').searchParams.get('room')) || 'main';
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => { /* the close event follows */ });
  ws.on('close', () => leaveRoom(ws, slug));
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.type !== 'string') return;
    const u = ws.user;
    if (!u) { if (m.type === 'hello') joinRoom(ws, slug, m); return; }
    switch (m.type) {
      case 'pose': { // head position and rotation, about 10 times a second while moving
        const p = vec(m.p, 3, 500); const q = vec(m.q, 4, 2);
        if (!p || !q) return;
        u.p = p; u.q = q;
        // how they move, for the avatar's animation: 0 on the ground, 1 sprinting, 2 in the air, 3 flying
        u.s = Number.isInteger(m.s) && m.s >= 0 && m.s <= 3 ? m.s : 0;
        broadcast(slug, { type: 'pose', id: u.id, p, q, s: u.s }, u.id);
        break;
      }
      case 'profile':
        u.avatar = cleanAvatar(m.avatar, u.avatar.shirt);
        broadcast(slug, { type: 'peer-update', peer: publicPeer(ws) }, u.id);
        break;
      default: break;
    }
  });
});

// Drop connections that went silent (a headset that was put down, a phone that lost signal).
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* ignore */ }
  }
}, 30000);

server.listen(PORT, () => console.log(`${APP.name} running on http://localhost:${PORT}`));
