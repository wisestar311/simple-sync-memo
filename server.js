const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, 'public');
const dataDir = path.join(__dirname, 'data');
const rooms = new Map();
fs.mkdirSync(dataDir, { recursive: true });
function roomFor(id) {
  if (!rooms.has(id)) {
    let notes = [];
    try { notes = JSON.parse(fs.readFileSync(path.join(dataDir, id + '.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('Could not read room:', e.message); }
    rooms.set(id, { notes, clients: new Set() });
  }
  return rooms.get(id);
}
function send(res, code, body, type = 'application/json') { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(body); }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const match = url.pathname.match(/^\/api\/rooms\/([a-f0-9]{32})(?:\/(events|notes))?$/);
  if (match) {
    const [, id, action] = match;
    const room = roomFor(id);
    if (req.method === 'GET' && action === 'events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      room.clients.add(res); res.write(`data: ${JSON.stringify(room.notes)}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); room.clients.delete(res); }); return;
    }
    if (req.method === 'PUT' && action === 'notes') {
      let body = ''; let tooLarge = false;
      req.on('data', chunk => { body += chunk; if (body.length > 1024 * 1024) { tooLarge = true; req.destroy(); } });
      req.on('end', () => {
        if (tooLarge) return;
        try {
          const incoming = JSON.parse(body);
          if (!Array.isArray(incoming) || incoming.length > 500 || incoming.some(n => !n || typeof n.id !== 'string' || !/^[a-f0-9-]{36}$/.test(n.id) || typeof n.text !== 'string' || n.text.length > 50000 || !['yellow','pink','blue','green','purple'].includes(n.color) || typeof n.updatedAt !== 'number' || !Number.isFinite(n.updatedAt) || typeof n.deleted !== 'boolean')) throw new Error('Invalid notes');
          // Merge individual notes so edits to different notes do not overwrite each other.
          const merged = new Map(room.notes.map(n => [n.id, n]));
          for (const note of incoming) { const old = merged.get(note.id); if (!old || note.updatedAt > old.updatedAt) merged.set(note.id, note); }
          const notes = [...merged.values()];
          if (notes.length > 500) throw new Error('Too many notes');
          const file = path.join(dataDir, id + '.json');
          const temp = file + '.' + crypto.randomUUID() + '.tmp';
          fs.writeFileSync(temp, JSON.stringify(notes)); fs.renameSync(temp, file);
          room.notes = notes;
          for (const client of room.clients) client.write(`data: ${JSON.stringify(notes)}\n\n`);
          send(res, 200, JSON.stringify(notes));
        } catch (e) { send(res, 400, JSON.stringify({ error: e.message })); }
      }); return;
    }
    send(res, 404, '{}'); return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
  const files = { '/': ['index.html','text/html; charset=utf-8'], '/app.js': ['app.js','text/javascript; charset=utf-8'], '/style.css': ['style.css','text/css; charset=utf-8'], '/manifest.webmanifest': ['manifest.webmanifest','application/manifest+json'], '/sw.js': ['sw.js','text/javascript; charset=utf-8'], '/icon.svg': ['icon.svg','image/svg+xml'] };
  const entry = files[url.pathname]; if (!entry) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(path.join(root, entry[0]), (err, content) => { if (err) return send(res, 500, 'Server error', 'text/plain'); res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : content); });
});
if (require.main === module) server.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => console.log(`Simple Sync Memo running on port ${process.env.PORT || 3000}`));
module.exports = server;
