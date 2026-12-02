'use strict';
// Função serverless da Vercel: repassa /gw/* ao gateway do JMS ajustando Origin/Referer. Não grava nem registra o token.
const https = require('https');
const GW = 'gw.jtjms-br.com';
module.exports = (req, res) => {
  const alvo = (req.url.match(/[?&]p=([^&]*)/) || [])[1];
  const resto = req.url.split('?').slice(1).join('?').replace(/(^|&)p=[^&]*/, '').replace(/^&/, '');
  const caminho = '/' + decodeURIComponent(alvo || '') + (resto ? '?' + resto : '');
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
