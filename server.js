'use strict';
// Servidor da página: entrega /public e repassa /gw/* ao gateway do JMS (ajustando Origin/Referer; o navegador não pode por causa do CORS).
// Não guarda nem registra o token: ele só passa no cabeçalho authToken de cada chamada.
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000, GW = 'gw.jtjms-br.com', PUB = path.join(__dirname, 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer((req, res) => {
  if (req.url.startsWith('/gw/')) {
    const h = {};
    for (const k of ['authtoken', 'lang', 'langtype', 'timezone', 'routename', 'content-type']) if (req.headers[k]) h[k] = req.headers[k];
    h.origin = 'https://jmsbr.jtjms-br.com'; h.referer = 'https://jmsbr.jtjms-br.com/'; h.host = GW; h['user-agent'] = 'Mozilla/5.0';
    const up = https.request({ host: GW, path: req.url.slice(3), method: req.method, headers: h }, (r) => {
      res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] || 'application/json', 'cache-control': 'no-store' }); r.pipe(res);
    });
    up.setTimeout(45000, () => up.destroy(new Error('tempo esgotado')));
    up.on('error', (e) => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ code: 502, msg: String(e.message) })); });
    req.pipe(up); return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(PUB, path.normalize(p));
  if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('não encontrado'); } res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
}).listen(PORT, () => console.log('Painel em http://localhost:' + PORT));
