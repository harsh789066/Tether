// Tether server: static files, accounts, verified leaderboards, WebSocket 1v1 / friend matches.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws'), Sim = require('./public/sim.js');
const PORT = process.env.PORT || 3000, DBF = process.env.DB_FILE || path.join(__dirname, 'data.json'), PUB = path.join(__dirname, 'public');
let db = { users: {}, boards: {} }; try { db = JSON.parse(fs.readFileSync(DBF)); } catch {}
let dirty = false; const save = () => { if (dirty) { fs.writeFileSync(DBF, JSON.stringify(db)); dirty = false; } };
setInterval(save, 2000); process.on('SIGTERM', () => { save(); process.exit(0); });

const sessions = new Map(), issued = new Map(), hits = new Map();
const day = () => new Date().toISOString().slice(0, 10);
const dailySeed = () => parseInt(crypto.createHash('sha1').update('tether' + day()).digest('hex').slice(0, 7), 16);
const hashPw = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');
const who = tok => sessions.get(tok);
setInterval(() => { const n = Date.now(); for (const [k, v] of issued) if (v < n) issued.delete(k); hits.clear(); }, 60000);

function verify(seed, releases) {
  if (!Array.isArray(releases) || releases.length > 3000 || !releases.every(n => Number.isInteger(n) && n > 0 && n <= Sim.MAXTICKS)) return null;
  const s = Sim.run(seed, releases); return { score: s.score, ticks: s.tick, perf: s.perf, streak: s.maxStreak };
}
function board(key) { return Object.entries(db.boards[key] || {}).sort((a, b) => b[1] - a[1]); }

const api = {
  'POST /api/auth': b => {
    const name = String(b.name || ''), pass = String(b.pass || '');
    if (!/^\w{3,16}$/.test(name) || pass.length < 6 || pass.length > 64) return [400, { error: 'Name: 3-16 letters/digits. Password: 6+ characters.' }];
    let u = db.users[name.toLowerCase()];
    if (b.create) { if (u) return [409, { error: 'Name already taken.' }];
      const salt = crypto.randomBytes(16).toString('hex'); u = db.users[name.toLowerCase()] = { name, salt, hash: hashPw(pass, salt), best: 0, games: 0, skin: 0, ach: {} }; dirty = true; }
    else if (!u || !crypto.timingSafeEqual(Buffer.from(u.hash, 'hex'), Buffer.from(hashPw(pass, u.salt), 'hex'))) return [401, { error: 'Wrong name or password.' }];
    const token = crypto.randomBytes(24).toString('hex'); sessions.set(token, u.name.toLowerCase());
    return [200, { token, name: u.name, best: u.best, games: u.games, skin: u.skin, ach: u.ach }];
  },
  'GET /api/start': (b, q) => {
    if (q.get('mode') === 'daily') return [200, { seed: dailySeed() }];
    const seed = crypto.randomInt(1, 2 ** 30); issued.set(seed, Date.now() + 15 * 60000); return [200, { seed }];
  },
  'POST /api/score': b => {
    const u = db.users[who(b.token)]; if (!u) return [401, { error: 'Log in to rank.' }];
    const seed = b.seed, mode = b.mode; let key;
    if (mode === 'daily' && seed === dailySeed()) key = 'daily:' + day();
    else if (mode === 'endless' && issued.has(seed)) { key = 'endless'; issued.delete(seed); }
    else return [400, { error: 'Invalid or expired run.' }];
    const r = verify(seed, b.releases); if (!r) return [400, { error: 'Invalid replay.' }];
    u.games++; u.best = Math.max(u.best, r.score); const bd = db.boards[key] = db.boards[key] || {};
    if (r.score > (bd[u.name] || 0)) bd[u.name] = r.score; dirty = true;
    return [200, { score: r.score, rank: board(key).findIndex(e => e[0] === u.name) + 1, perf: r.perf, streak: r.streak }];
  },
  'GET /api/board': (b, q) => {
    const key = q.get('mode') === 'daily' ? 'daily:' + day() : 'endless';
    return [200, { top: board(key).slice(0, 20).map(([name, score]) => ({ name, score })) }];
  },
  'POST /api/progress': b => {
    const u = db.users[who(b.token)]; if (!u) return [401, { error: 'Log in first.' }];
    if (Number.isInteger(b.skin) && b.skin >= 0 && b.skin < 4) u.skin = b.skin;
    for (const k of ['c', 'm', 's']) if (b.ach && b.ach[k] === true) u.ach[k] = true; dirty = true; return [200, { ok: true }];
  }
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), ip = req.socket.remoteAddress;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  const h = api[req.method + ' ' + url.pathname];
  if (h) {
    hits.set(ip, (hits.get(ip) || 0) + 1);
    if (hits.get(ip) > 120) { res.writeHead(429); return res.end('{"error":"Slow down."}'); }
    let body = ''; req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => { let j = {}; try { j = body ? JSON.parse(body) : {}; } catch { j = null; }
      const [code, out] = j ? h(j, url.searchParams) : [400, { error: 'Bad JSON' }];
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out)); });
    return;
  }
  let f = path.normalize(path.join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' }); res.end(d); });
});

// ---- real-time multiplayer ----
const wss = new WebSocketServer({ server, maxPayload: 65536 });
let queue = null; const rooms = new Map();
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
function pair(a, b) {
  const seed = crypto.randomInt(1, 2 ** 30); a.peer = b; b.peer = a; a.seed = b.seed = seed; a.res = b.res = null; a.fin = b.fin = false;
  send(a, { t: 'match', seed, opp: b.name }); send(b, { t: 'match', seed, opp: a.name });
}
function settle(a) {
  const b = a.peer; if (!b || a.fin) return; a.fin = b.fin = true;
  const ra = a.res || { score: 0, ticks: 0 }, rb = b.res || { score: 0, ticks: 0 };
  const cmp = ra.score - rb.score || ra.ticks - rb.ticks;
  send(a, { t: 'result', you: ra.score, opp: rb.score, win: cmp > 0, draw: cmp === 0 });
  send(b, { t: 'result', you: rb.score, opp: ra.score, win: cmp < 0, draw: cmp === 0 });
  a.peer = b.peer = null;
}
wss.on('connection', ws => {
  ws.alive = true; ws.name = 'Guest' + (100 + Math.random() * 900 | 0); ws.on('pong', () => ws.alive = true);
  ws.on('message', m => {
    let d; try { d = JSON.parse(m); } catch { return; }
    if (d.t === 'hello') { const u = db.users[who(d.token)]; if (u) ws.name = u.name; return send(ws, { t: 'hi', name: ws.name }); }
    if (d.t === 'quick') { if (queue && queue !== ws && queue.readyState === 1) { const q = queue; queue = null; pair(q, ws); } else queue = ws; return send(ws, { t: 'wait' }); }
    if (d.t === 'create') { const code = crypto.randomBytes(3).toString('hex').slice(0, 5).toUpperCase(); rooms.set(code, ws); ws.code = code; return send(ws, { t: 'code', code }); }
    if (d.t === 'join') { const h = rooms.get(String(d.code || '').toUpperCase()); if (!h || h === ws || h.readyState !== 1) return send(ws, { t: 'err', msg: 'Room not found.' });
      rooms.delete(h.code); pair(h, ws); return; }
    if (d.t === 'live' && ws.peer) return send(ws.peer, { t: 'opp', score: Math.min(+d.score | 0, 99999) });
    if (d.t === 'done' && ws.peer && !ws.res) {
      ws.res = verify(ws.seed, d.releases) || { score: 0, ticks: 0 };
      if (ws.peer.res) settle(ws); else setTimeout(() => settle(ws), 60000);
    }
  });
  ws.on('close', () => {
    if (queue === ws) queue = null; if (ws.code) rooms.delete(ws.code);
    const p = ws.peer; if (p && !ws.fin) { ws.res = ws.res || { score: 0, ticks: 0 }; settle(ws); }
  });
});
setInterval(() => wss.clients.forEach(w => { if (!w.alive) return w.terminate(); w.alive = false; w.ping(); }), 30000);
server.listen(PORT, () => console.log('Tether running on :' + PORT));
