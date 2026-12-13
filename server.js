// Birlikte İzle — bağımlılıksız Node.js sunucusu (SSE + SQLite)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const YT_KEY = process.env.YOUTUBE_API_KEY || '';
const PUB = path.join(__dirname, 'public');

const DATA_DIR = process.env.DATA_DIR || __dirname;   // kalıcı disk varsa buraya bağla
const PASS = process.env.SITE_PASSWORD || '';         // isteğe bağlı: siteye şifre koyar
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'data.db'));
db.exec(`
create table if not exists rooms(id text primary key, state text not null, updated integer);
create table if not exists messages(id integer primary key autoincrement, room text, name text, text text, ts integer);
create index if not exists idx_msg_room on messages(room, id);
`);
db.exec(`delete from messages where ts < ${Date.now() - 30 * 864e5}`); // 30 günden eski sohbeti temizle

// Sorguyu her kullanımda hazırla: böylece veritabanı bellekten silinmez
// ("statement has been finalized" çökmesi bundan oluyordu)
const query = (sql) => ({
  get: (...a) => db.prepare(sql).get(...a),
  all: (...a) => db.prepare(sql).all(...a),
  run: (...a) => db.prepare(sql).run(...a),
});
const getRoom = query('select state from rooms where id=?');
const putRoom = query('insert into rooms(id,state,updated) values(?,?,?) on conflict(id) do update set state=excluded.state, updated=excluded.updated');
const addMsg = query('insert into messages(room,name,text,ts) values(?,?,?,?)');
const lastMsgs = query('select name,text,ts from (select * from messages where room=? order by id desc limit 50) order by id');

const clients = new Map(); // room -> Set<{res,name,id}>
const shares = new Map();  // room -> { id, name } (ekran paylaşan kişi)
const emptyState = () => ({ type: null, src: null, playing: false, pos: 0, at: Date.now() });

function loadState(room) {
  const r = getRoom.get(room);
  return r ? JSON.parse(r.state) : emptyState();
}
function saveState(room, s) { putRoom.run(room, JSON.stringify(s), Date.now()); }

function broadcast(room, event, data) {
  const set = clients.get(room);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of set) c.res.write(payload);
}
// her isim listede bir kez görünür
const users = (room) => [...new Set([...(clients.get(room) || [])].map(c => c.name))];
const hasClient = (room, id) => [...(clients.get(room) || [])].some(c => c.id === id);

const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', d => { b += d; if (b.length > 20000) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { reject(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (PASS) {
    const h = req.headers.authorization || '';
    const given = h.startsWith('Basic ') ? Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':') : null;
    if (given !== PASS) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Birlikte Izle"' }).end('Sifre gerekli'); return; }
  }

  if (url.pathname === '/events') {
    const room = clean(url.searchParams.get('room'), 40).toLowerCase();
    const name = clean(url.searchParams.get('name'), 24) || 'Misafir';
    if (!room) { res.writeHead(400).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const id = clean(url.searchParams.get('id'), 40);
    const c = { res, name, id };
    if (!clients.has(room)) clients.set(room, new Set());
    // aynı sekme yeniden bağlandıysa eski bağlantısını at
    for (const old of clients.get(room)) if (id && old.id === id) { clients.get(room).delete(old); old.res.end(); }
    clients.get(room).add(c);
    res.write(`event: init\ndata: ${JSON.stringify({ state: loadState(room), messages: lastMsgs.all(room), users: users(room), share: shares.get(room) || null, now: Date.now() })}\n\n`);
    broadcast(room, 'users', users(room));
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ping);
      // paylaşan kısa süreli koparsa yayını hemen kapatma
      setTimeout(() => {
        if (shares.get(room)?.id === id && !hasClient(room, id)) { shares.delete(room); broadcast(room, 'share', { on: false }); }
      }, 15000);
      const set = clients.get(room);
      if (set) { set.delete(c); if (!set.size) clients.delete(room); }
      broadcast(room, 'users', users(room));
    });
    return;
  }

  if (url.pathname === '/act' && req.method === 'POST') {
    try {
      const b = await readBody(req);
      const room = clean(b.room, 40).toLowerCase();
      const name = clean(b.name, 24) || 'Misafir';
      if (!room) { res.writeHead(400).end(); return; }
      const now = Date.now();
      const s = loadState(room);
      if (b.kind === 'chat') {
        const text = clean(b.text, 500);
        if (text) { addMsg.run(room, name, text, now); broadcast(room, 'chat', { name, text, ts: now }); }
      } else if (b.kind === 'load') {
        const type = b.type === 'youtube' ? 'youtube' : 'file';
        const src = clean(b.src, 500);
        if (type === 'file' && !/^https?:\/\//i.test(src)) { res.writeHead(400).end(); return; }
        const ns = { type, src, playing: false, pos: 0, at: now };
        saveState(room, ns);
        broadcast(room, 'state', { state: ns, by: name, now });
      } else if (b.kind === 'share') {
        const id = clean(b.id, 40);
        if (b.on) { shares.set(room, { id, name }); broadcast(room, 'share', { on: true, id, name }); }
        else if (shares.get(room)?.id === id) { shares.delete(room); broadcast(room, 'share', { on: false }); }
      } else if (b.kind === 'signal') {
        // WebRTC sinyalleşmesi: sunucu sadece iletir, saklamaz
        broadcast(room, 'signal', { from: clean(b.from, 40), to: clean(b.to, 40), data: b.data });
      } else if (['play', 'pause', 'seek'].includes(b.kind)) {
        const pos = Math.max(0, Number(b.pos) || 0);
        if (!s.src) { res.writeHead(204).end(); return; }
        if (b.kind === 'play') s.playing = true;
        if (b.kind === 'pause') s.playing = false;
        s.pos = pos; s.at = now;
        saveState(room, s);
        broadcast(room, 'state', { state: s, by: name, kind: b.kind, now });
      }
      res.writeHead(204).end();
    } catch { res.writeHead(400).end(); }
    return;
  }

  if (url.pathname === '/api/config') {
    const cfg = { search: !!YT_KEY };
    if (process.env.TURN_URL) cfg.ice = [{ urls: ['stun:stun.l.google.com:19302'] }, { urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' }];
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(cfg));
    return;
  }

  if (url.pathname === '/api/search') {
    if (!YT_KEY) { res.writeHead(501).end(); return; }
    const q = clean(url.searchParams.get('q'), 100);
    try {
      const r = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'snippet', type: 'video', maxResults: '12', q, key: YT_KEY, videoEmbeddable: 'true' }));
      const j = await r.json();
      const items = (j.items || []).map(i => ({ id: i.id.videoId, title: i.snippet.title, channel: i.snippet.channelTitle, thumb: i.snippet.thumbnails.medium.url }));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(items));
    } catch { res.writeHead(502).end(); }
    return;
  }

  // statik dosyalar
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(PUB, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('Bulunamadı'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });  // eski sürüm önbellekte kalmasın
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => console.log(`Birlikte İzle çalışıyor: http://localhost:${PORT}`));
