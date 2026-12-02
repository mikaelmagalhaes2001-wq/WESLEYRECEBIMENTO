'use strict';
/* Comportamento de interface compartilhado: avisos num diálogo próprio no lugar do alert() do navegador. */
(function () {
  const dlg = document.createElement('dialog'); dlg.className = 'aviso';
  dlg.innerHTML = '<h3>Atenção</h3><p></p><div class="f"><button class="primary" autofocus>Entendi</button></div>';
  document.body.appendChild(dlg);
  const p = dlg.querySelector('p'), t = dlg.querySelector('h3');
  dlg.querySelector('button').onclick = () => dlg.close();
  window.alert = msg => {
    const s = String(msg == null ? '' : msg), i = s.indexOf('\n');
    t.textContent = i > 0 && i < 70 ? s.slice(0, i) : 'Atenção'; p.textContent = i > 0 && i < 70 ? s.slice(i + 1).trim() : s;
    if (dlg.open) dlg.close(); try { dlg.showModal(); } catch (_) {}
  };
})();

/* Token da sessão do JMS na barra lateral: igual em todas as páginas. */
(function () {
  const box = document.getElementById('tkBox'); if (!box) return;
  const est = document.getElementById('tkEstado');
  async function ler() {
    let t = '', q = 0;
    try { const r = await chrome.storage.session.get(['token', 'quando']); t = String(r.token || '').replace(/^\s*(authtoken:?)\s*/i, '').trim(); q = r.quando || 0; } catch (_) {}
    box.textContent = t ? t.slice(0, 18) + '…' + t.slice(-6) : 'sem token';
    if (est) { const m = q ? Math.round((Date.now() - q) / 60000) : 0; est.textContent = t ? (m < 1 ? '● agora' : '● há ' + m + ' min') : ''; est.style.color = t ? '#2e9d5b' : ''; }
    return t;
  }
  ler();
  try { chrome.storage.onChanged.addListener((c, a) => { if (a === 'session' && c.token) ler(); }); } catch (_) {}
  const at = document.getElementById('tkAtualizar'), ab = document.getElementById('tkAbrir');
  if (at) at.addEventListener('click', async () => {
    if (await ler()) return;
    try { const r = await chrome.runtime.sendMessage({ tipo: 'recarregarJms' }); if (r && r.ok) { box.textContent = 'recarregando o JMS…'; setTimeout(ler, 4000); setTimeout(ler, 9000); } } catch (_) {}
  });
  if (ab) setTimeout(() => { if (!ab.onclick) ab.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ url: 'https://jmsbr.jtjms-br.com/*' });
    if (tabs.length) chrome.tabs.update(tabs[0].id, { active: true }); else chrome.tabs.create({ url: 'https://jmsbr.jtjms-br.com/' });
  }); }, 0);
})();

/* Estado da sincronização entre a extensão (Chrome) e o app desktop, na barra lateral. */
(function () {
  const foot = document.querySelector('.rail-foot'); if (!foot) return;
  const el = document.createElement('div'); el.id = 'appSync'; el.style.cssText = 'margin:0 0 10px;font-size:12px;display:flex;align-items:center;gap:6px;color:var(--rail-mute)';
  foot.insertBefore(el, foot.firstChild);
  const noApp = !!window.__PAINEL_APP__;
  const desenhar = (c) => { el.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:' + (c ? '#2e9d5b' : '#8b97a3') + '"></span>' + (c ? (noApp ? 'Sincronizado com o Chrome' : 'Sincronizado com o app') : (noApp ? 'Chrome desconectado' : 'App desktop fechado')); };
  desenhar(false);
  try {
    chrome.storage.session.get('appConectado').then((r) => desenhar(!!r.appConectado));
    chrome.storage.onChanged.addListener((c, a) => { if (a === 'session' && c.appConectado) desenhar(!!c.appConectado.newValue); });
  } catch (_) {}
})();


/* Nome do módulo: o estilo antigo escondia o cabeçalho de todas as telas; mostra uma faixa fina nas que não têm cabeçalho próprio */
(function () {
  const main = document.querySelector('.main'); if (!main) return;
  const topo = main.querySelector(':scope > header.top'), conteudo = main.querySelector(':scope > .content, :scope > .ixwrap');
  if (!topo || !conteudo || conteudo.classList.contains('embed') || !topo.querySelector('h1')) return;
  const jaTem = Array.from(conteudo.querySelectorAll('h1')).some(h => h.getClientRects().length);
  if (!jaTem) topo.classList.add('modtitulo');
})();

/* Menu lateral recolhível (todas as páginas): começa recolhido; abre ao passar o mouse ou fixo pelo botão; recolhe ao abrir uma tela ou clicar na área de trabalho. */
(function () {
  const app = document.querySelector('.app'), rail = app && app.querySelector('.rail'), brand = rail && rail.querySelector('.brand');
  if (!app || !rail || !brand) return;
  const K = 'painelRailFixo';
  let fixo = false; try { fixo = localStorage.getItem(K) === '1'; } catch (_) {}
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'rail-toggle'; btn.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';btn.setAttribute('aria-label', 'Expandir ou recolher o menu');
  brand.appendChild(btn);
  // com o menu só em ícones, o nome da tela aparece ao passar o mouse
  rail.querySelectorAll('.nav a').forEach(a => { const d = a.querySelector('div'), nome = d && d.firstChild && d.firstChild.textContent.trim(); if (!nome) return; if (!a.title) a.title = nome; a.setAttribute('aria-label', nome); });
  const aplicar = () => { app.classList.toggle('rail-min', !fixo); btn.title = fixo ? 'Recolher o menu' : 'Fixar o menu aberto'; btn.setAttribute('aria-expanded', String(fixo)); try { localStorage.setItem(K, fixo ? '1' : '0'); } catch (_) {} };
  const recolher = () => { if (fixo) { fixo = false; aplicar(); } };
  btn.addEventListener('click', e => { e.stopPropagation(); fixo = !fixo; aplicar(); if (!fixo) { try { document.activeElement.blur(); } catch (_) {} } });
  rail.addEventListener('click', e => { if (e.target.closest('.nav a')) { fixo = false; aplicar(); } });   // a próxima tela já abre recolhida
  document.addEventListener('click', e => { if (!rail.contains(e.target)) recolher(); });
  window.addEventListener('blur', () => { if (document.activeElement && document.activeElement.tagName === 'IFRAME') recolher(); });   // clique dentro do painel embutido (iframe)
  document.addEventListener('keydown', e => { if (e.key === 'Escape') recolher(); });
  aplicar();
})();
