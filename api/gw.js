'use strict';
// Função serverless da Vercel: repassa /gw/* ao gateway do JMS ajustando Origin/Referer. Não grava nem registra o token.
const https = require('https');
const GW = 'gw.jtjms-br.com';
module.exports = (req, res) => {
  // Na Vercel, req.url pode vir como a URL original (/gw/...) ou como a reescrita (/api/gw?p=...): trata os dois.
  const u = new URL(req.url, 'http://x');
  let caminho;
  if (u.pathname.startsWith('/gw/')) caminho = u.pathname.slice(3) + u.search;
  else { const p = u.searchParams.get('p') || ''; u.searchParams.delete('p'); const q = u.searchParams.toString(); caminho = '/' + p + (q ? '?' + q : ''); }
  const h = {};
  for (const k of ['authtoken', 'lang', 'langtype', 'timezone', 'routename', 'content-type']) if (req.headers[k]) h[k] = req.headers[k];
  h.origin = 'https://jmsbr.jtjms-br.com'; h.referer = 'https://jmsbr.jtjms-br.com/'; h.host = GW; h['user-agent'] = 'Mozilla/5.0';
  const up = https.request({ host: GW, path: caminho, method: req.method, headers: h }, (r) => {
    res.statusCode = r.statusCode; res.setHeader('content-type', r.headers['content-type'] || 'application/json'); res.setHeader('cache-control', 'no-store'); r.pipe(res);
  });
  up.setTimeout(45000, () => up.destroy(new Error('tempo esgotado')));
  up.on('error', (e) => { res.statusCode = 502; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 502, msg: String(e.message) })); });
  req.pipe(up);
};
