'use strict';
/* Tela "Recebimento Wesley": curva de chegada em CGE, planejado x realizado. Lê o JMS (somente leitura), atualiza sozinha. */
(function () {
  const $ = (id) => document.getElementById(id), K = RWCORE, COL = RWCOLETA, BASE = '53102';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const n0 = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));
  const cel = (v) => (v ? n0(v) : '');                      // zero fica em branco, como no painel do gestor
  const p1 = (v) => (v == null ? '—' : (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%');
  const pf = (v) => (v == null ? '' : (Math.round(v * 1000) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%');
  const mn = (v) => (v < 0 ? '-' : '') + n0(Math.abs(v));
  const hoje = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const fdia = (d) => d.split('-').reverse().slice(0, 2).join('/');
  const fcompleta = (d) => d.split('-').reverse().join('/');
  const status = (m, erro) => { $('status').textContent = m; $('status').style.color = erro ? '#ff8a92' : ''; };
  const progresso = (p, m) => { $('barra').style.width = Math.round(p * 100) + '%'; if (m) status(m); };

  const MAPA = K.mapaGrupos(self.RW_GRUPOS || []);
  const cache = new Map(), F = { curva: 'Realizado', fluxo: '', grupo: '', base: '', ids: '' };
  // padrão: SOMENTE o dia de hoje nas três visões; quem quiser mais troca as datas. Se ninguém mexeu nas datas, a tela acompanha a virada do dia.
  let h0 = hoje(), mexeu = false;
  const D = { d1: h0, d2: h0 }, H = { d1: h0, d2: h0 }, P = { d1: h0, d2: h0 };
  function acompanharDia() { const h = hoje(); if (mexeu || h === h0) return; for (const o of [D, H, P]) { o.d1 = h; o.d2 = h; } h0 = h; desenhar(); }
  let V = [], lendo = false, token = '', ultimo = 0, quando = null;

  // Token informado manualmente na página (fica só neste navegador; "lembrar" é opcional).
  const TK = 'rwToken';
  const limpaToken = (t) => String(t || '').replace(/^\s*(authtoken:?)\s*/i, '').trim();
  async function lerToken() { token = limpaToken($('rwTokenIn').value); return token; }
  // Chamadas ao gateway do JMS. Passam pelo próprio site (/api/gw: função da Vercel ou server.js), que ajusta Origin/Referer.
  async function fetchJms(url, init) {
    // chama a função diretamente (sem depender de reescrita): /api/gw?p=<caminho>&<consulta>
    const [cam, q] = url.replace('https://gw.jtjms-br.com/', '').split('?');
    return fetch('/api/gw?p=' + encodeURIComponent(cam) + (q ? '&' + q : ''), init);
  }
  const ctx = () => ({ token, base: BASE, fetch: fetchJms, progresso, parar: () => false, parcial: (v, n, t) => { V = v; desenhar(); $('rwVivo').textContent = `lendo ${n} de ${t}…`; } });

  // ---------- gráfico (barras: planejado, chegada, recebido empilhado; linhas: acumulados) ----------
  const COR = { plan: '#9e9e9e', cheg: '#90caf9', plano: '#1a73e8', ant: '#d32f2f', post: '#f57c00', total: '#2e9d3b' };
  function passo(max, n) { const b = max / n, p = Math.pow(10, Math.floor(Math.log10(b || 1))), f = b / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  const curto = (v) => (v >= 1e6 ? (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : v >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : String(v));
  function grafico(rot, o) {
    const W = 1500, H2 = 340, L = 64, R = 70, T = 14, B = 30, n = rot.length, gw = (W - L - R) / n, base = H2 - B;
    const max = Math.max(1, ...o.planejado, ...o.chegada, ...o.recTotal), s1 = passo(max, 6), topo = Math.ceil(max / s1) * s1;
    const maxA = Math.max(1, ...o.acum.planejado, ...o.acum.recTotal), s2 = passo(maxA, 4), topoA = Math.ceil(maxA / s2) * s2;
    const y = (v) => T + (base - T) * (1 - v / topo), ya = (v) => T + (base - T) * (1 - v / topoA), bw = Math.max(3, Math.min(26, gw * 0.27));
    let s = `<svg class="rw-graf" viewBox="0 0 ${W} ${H2}" role="img" aria-label="Pacotes planejados, chegada ao centro e recebido">`;
    for (let v = 0; v <= topo + 1e-9; v += s1) { const yy = y(v); s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#2c2c2c"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" font-size="12" fill="#b0b0b0">${n0(Math.round(v))}</text>`; }
    for (let v = 0; v <= topoA + 1e-9; v += s2) s += `<text x="${W - R + 8}" y="${ya(v) + 4}" font-size="12" fill="#b0b0b0">${v === 0 ? '0' : curto(v)}</text>`;
    rot.forEach((r, i) => {
      const x0 = L + gw * i + (gw - 3 * bw) / 2, tt = esc(r);
      s += `<rect x="${x0}" y="${y(o.planejado[i])}" width="${bw}" height="${Math.max(0, base - y(o.planejado[i]))}" fill="${COR.plan}"><title>${tt} · Planejado: ${n0(o.planejado[i])}</title></rect>`;
      s += `<rect x="${x0 + bw}" y="${y(o.chegada[i])}" width="${bw}" height="${Math.max(0, base - y(o.chegada[i]))}" fill="${COR.cheg}"><title>${tt} · Chegada ao centro: ${n0(o.chegada[i])}</title></rect>`;
      let acc = 0;
      for (const [k, c, nm] of [['recPlano', COR.plano, 'Recebido do plano'], ['recAnt', COR.ant, 'Recebido de dias anteriores'], ['recPost', COR.post, 'Recebido de dias posteriores']]) {
        const v = o[k][i]; if (!v) continue; const y1 = y(acc + v), y0 = y(acc); s += `<rect x="${x0 + 2 * bw}" y="${y1}" width="${bw}" height="${Math.max(0, y0 - y1)}" fill="${c}"><title>${tt} · ${nm}: ${n0(v)}</title></rect>`; acc += v;
      }
      if (acc) s += `<rect x="${x0 + 2 * bw}" y="${y(acc)}" width="${bw}" height="${Math.max(0, base - y(acc))}" fill="none" stroke="${COR.total}" stroke-width="2"/>`;
      if (n <= 31 || i % Math.ceil(n / 31) === 0) s += `<text x="${L + gw * i + gw / 2}" y="${H2 - 9}" text-anchor="middle" font-size="12" fill="#b0b0b0">${tt}</text>`;
    });
    const linha = (a, c, tr) => `<polyline points="${a.map((v, i) => `${L + gw * i + gw / 2},${ya(v)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="2.4" ${tr ? 'stroke-dasharray="3 3"' : ''}/>`;
    return s + linha(o.acum.planejado, '#d0d0d0', true) + linha(o.acum.recTotal, COR.total, false) + '</svg>';
  }
  const leg = (c, t, borda) => `<span><i style="background:${borda ? 'transparent' : c};${borda ? `border:2px solid ${c}` : ''}"></i>${t}</span>`;
  const legenda = () => '<div class="rw-leg">' + leg(COR.plan, 'Planejado') + leg(COR.cheg, 'Chegada ao centro') + leg(COR.plano, 'Recebido do plano') + leg(COR.ant, 'Recebido de dias anteriores') + leg(COR.post, 'Recebido de dias posteriores') + leg(COR.total, 'Recebido total (contorno verde da barra empilhada)', 1) +
    '<span><b class="lt" style="border-top:3px dotted #d0d0d0"></b>Acumulado planejado</span><span><b class="lt" style="border-top:3px solid #2e9d3b"></b>Acumulado recebido total</span></div>';

  // ---------- cartões ----------
  function cartoes(c, extra, s) {
    const cd = (t, v, sub, k) => `<div class="rw-card"${k ? ` data-card="${k}" data-sec="${s}" role="button" tabindex="0" title="Clique para ver as viagens (por ID) que formam este número"` : ''}><span class="t">${t}</span><b>${v}</b><small>${sub || ''}</small></div>`;
    return '<div class="rw-cards">' + cd('Planejado', n0(c.planejado), 'acumulado do período', 'planejado') + cd('Chegada ao centro', n0(c.chegada), 'acumulado do período', 'chegada') + cd('Deslacrado', n0(c.deslacrado), 'acumulado do período', 'deslacrado') + cd('Recebido', n0(c.recebido), 'acumulado do período', 'recebido') +
      cd('GAP Planejamento', mn(c.gapPlan), `Chegada ao centro − Planejado · <strong>${p1(c.pctPlan)}</strong> (Chegada ÷ Planejado)`, 'gapPlan') + cd('GAP Docagem', mn(c.gapDoca), `Deslacrado − Chegada ao centro · <strong>${p1(c.pctDoca)}</strong> (Deslacrado ÷ Chegada)`, 'gapDoca') +
      cd('GAP Recebimento', mn(c.gapRec), `Recebido − Chegada ao centro · <strong>${p1(c.pctRec)}</strong> (Recebido ÷ Chegada)`, 'gapRec') + cd('GAP Volume', mn(c.gapVol), 'Recebido − Planejado', 'gapVol') + cd('Aderência do Plano', p1(c.aderencia), 'Recebido ÷ Planejado', 'aderencia') + (extra || '') + '</div>';
  }

  // ---------- tabela de itens (linhas = itens, colunas = total + dias/horas) ----------
  const ITENS = [['Planejado', 'planejado', COR.plan], ['Chegada ao centro', 'chegada', COR.cheg], ['Recebido do plano', 'recPlano', COR.plano], ['Recebido de dias anteriores', 'recAnt', COR.ant], ['Recebido de dias posteriores', 'recPost', COR.post], ['Recebido total', 'recTotal', COR.total]];
  function tabItens(cols, o) {
    let h = `<div class="rw-tb"><table class="rw-itens"><thead><tr><th class="e">ITEM</th><th>TOTAL</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>`;
    for (const [nome, k, cor] of ITENS) {
      h += `<tr class="i"><td class="e"><i class="q" style="background:${cor}"></i>${nome}</td><td class="t">${n0(o.total[k])}</td>${o[k].map((v) => `<td>${cel(v)}</td>`).join('')}</tr>`;
      h += `<tr class="a"><td class="e"><span class="ac"><i class="lq" style="border-top-color:${cor}"></i>Acumulado ${nome.charAt(0).toLowerCase() + nome.slice(1)}</span></td><td class="t">${n0(o.total[k])}</td>${o.acum[k].map((v) => `<td>${cel(v)}</td>`).join('')}</tr>`;
    }
    return h + '</tbody></table></div>';
  }
  const dataInput = (id, v) => `<input type="date" id="${id}" value="${v}">`;

  // ---------- seções ----------
  const sec = (tit, desc, filtros, corpo) => `<section class="rw-sec"><h2><i></i>${tit}</h2>${desc ? `<p class="d">${desc}</p>` : ''}${filtros ? `<div class="rw-filtros">${filtros}</div>` : ''}${corpo}</section>`;
  // lembrete fixo no sistema: os números do período incluem atrasados e adiantados (com os valores reais)
  function avisoRegra(per) {
    const cont = (card) => {
      const d = K.detalhe(V, per.d1, per.d2, card); let at = [0, 0], ad = [0, 0];
      for (const x of d.linhas) {
        const v = x.v, p = K.dia(v.plano), raw = card === 'deslacrado' ? (v.deslacre || (v.estado === 4 ? v.chegada : '')) : (v.deslacre || v.chegada);
        if (p && p < per.d1) { at[0]++; at[1] += x.q; } else if (p && raw && K.dia(raw) < p) { ad[0]++; ad[1] += x.q; }
      }
      return { at, ad };
    };
    const lin = (nome, card) => { const c = cont(card); return `<li><b>${nome}</b>: ${n0(c.at[0])} atrasados (${n0(c.at[1])} pacotes, planejados para dias anteriores) e ${n0(c.ad[0])} adiantados (${n0(c.ad[1])} pacotes, chegaram antes e contam no dia planejado).</li>`; };
    return `<div class="rw-regra" data-tip="Lembrete da regra que vale em todos os números desta tela: o dia/período inclui os veículos atrasados que chegaram nele e os adiantados cujo dia planejado é ele."><b>Atrasados e adiantados entram nos números.</b> Chegada ao centro, Deslacrado e Recebido do período consideram também os veículos ATRASADOS que chegaram/foram descarregados nele e os ADIANTADOS (que chegaram antes do dia planejado e contam no dia planejado). No período escolhido (${fcompleta(per.d1)} a ${fcompleta(per.d2)}):<ul>${lin('Chegada ao centro', 'chegada')}${lin('Deslacrado', 'deslacrado')}${lin('Recebido', 'recebido')}</ul></div>`;
  }  function sDiaria() {
    const o = K.diario(V, D.d1, D.d2), c = K.cards(o.total);
    return sec('VISÃO DIÁRIA: pacotes por dia em MG CGE', 'Esta visão tem filtro de datas próprio (abaixo); sem escolha, mostra todo o período da pesquisa. Cards: números consolidados do período escolhido. Gráfico e tabela: evolução dia a dia do mesmo período, com os acumulados começando na data inicial. Planejado pela data do Horário planejado de chegada; Chegada ao centro pela data em que a viagem entra na operação de MG CGE: o deslacre, ou o Tempo real de chegada enquanto ainda não houve deslacre (assim uma viagem que chegou antes da meia-noite e foi descarregada no dia seguinte conta no dia da descarga), qualquer que seja o status; Deslacrado pela data do deslacre em MG CGE (ou da chegada, nas concluídas sem deslacre); Recebido (descarregado) = viagens Concluídas (volume todo, pela data do deslacre, ou da chegada se não houver deslacre; assim a viagem planejada para o dia e descarregada nesse dia conta no plano, mesmo que tenha chegado antes) mais, nas viagens deslacradas que ainda descarregam, só o que já foi bipado na descarga (lido do JMS, no horário do deslacre), separado em recebido do plano (planejada para o mesmo dia), de dias anteriores (planejada antes) e de dias posteriores (planejada depois).',
      `<label>Data inicial${dataInput('rwD1', D.d1)}</label><label>Data final${dataInput('rwD2', D.d2)}</label><em>vale só para a Visão diária</em>`,
      avisoRegra(D) + cartoes(c, '', 'd') + grafico(o.dias.map(fdia), o) + legenda() + tabItens(o.dias.map(fdia), o));
  }
  function sHora() {
    const o = K.horario(V, H.d1, H.d2), c = K.cards(o.total), rot = Array.from({ length: 24 }, (_, i) => String(i));
    const extra = `<div class="rw-card"><span class="t">Chegaram até o horário planejado</span><b>${o.noHorario} de ${o.planejadas}</b><small>viagens planejadas para o período</small></div><div class="rw-card"><span class="t">Realizado pelo horário de deslacre</span><b>${o.viagensDeslacre} viagens</b><small>${n0(o.pacotesDeslacre)} pacotes de concluídas sem “Tempo real de chegada”</small></div>`;
    return sec('VISÃO HORA/HORA: pacotes por hora em MG CGE', null,
      `<label>Data inicial${dataInput('rwH1', H.d1)}</label><label>Data final${dataInput('rwH2', H.d2)}</label><em>vale para esta visão e para todas as seções abaixo</em>`,
      `<p class="atu"><b>Última atualização: ${quando ? quando.d + ' às ' + quando.h : '—'}</b> (leitura do JMS)</p><p class="d">Mesma visão da Visão diária, hora a hora, para o período escolhido no filtro de datas (com vários dias, cada hora soma todos os dias do período). Planejado pela hora do Horário planejado de chegada; Chegada ao centro pela hora do deslacre (ou do Tempo real de chegada enquanto não houve deslacre); Deslacrado pela hora do deslacre (ou da chegada nas concluídas sem deslacre); Recebido (Concluídas pelo volume todo e, nas que ainda descarregam, só o já bipado) pela hora do deslacre (ou da chegada, sem deslacre): do plano (planejada dentro do período), de dias anteriores (planejada antes da data inicial) e de dias posteriores (planejada depois da data final).</p>` +
      avisoRegra(H) + cartoes(c, extra, 'h') + grafico(rot, o) + legenda() + tabItens(rot, o));
  }
  function sOrigem() {
    const l = K.porOrigem(V, H.d1, H.d2);
    const lin = l.map((x) => { const l0 = x.lidas > 0, v = (n) => (l0 ? n0(n) : '—'); return `<tr><td>${esc(x.origem)}</td><td>${n0(x.viagensPlan)}</td><td>${n0(x.pacPlan)}</td><td>${n0(x.viagensReal)}</td><td>${n0(x.pacReal)}</td><td>${x.pct == null ? '' : pf(x.pct)}</td><td>${n0(x.pacDeslacre)}</td><td>${v(x.sacas)}</td><td>${v(x.emSacas)}</td><td>${v(x.batido)}</td></tr>`; });
    return sec('CHEGADA POR ORIGEM', 'Viagens e pacotes planejados para o dia e o que delas chegou no dia, por unidade de origem. Sacas, Recebido em Sacas e Batido vêm da Digitalização de descarga em MG CGE das viagens que chegaram no dia: Sacas = números de lote distintos; Recebido em Sacas = pedidos JMS com número de lote; Batido = pedidos JMS sem número de lote (pedidos contados uma vez cada). “—” = viagem ainda não lida pedido a pedido.', '',
      l.length ? `<div class="rw-tb esc"><table class="rw-esc"><thead><tr><th>Origem</th><th>Viagens planejadas</th><th>Pacotes planejados</th><th>Viagens realizadas</th><th>Pacotes realizados</th><th>% realizado</th><th>Realizado pelo deslacre (pacotes)</th><th>Sacas</th><th>Recebido em Sacas</th><th>Batido</th></tr></thead><tbody>${lin.join('')}</tbody></table></div>` : '<div class="rw-vazio">Nenhuma viagem no período.</div>');
  }
  function gruposBases() {
    const ids = K.lerIds(F.ids), pesos = K.pesosDeDestino(V);
    return K.porGrupo(V, { d1: H.d1, d2: H.d2, curva: F.curva, fluxo: F.fluxo, grupo: F.grupo, baseSel: F.base, ids, mapa: MAPA, pesos });
  }
  const opt = (l, v, todos) => `<option value="">${todos}</option>` + l.map((x) => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
  const hcab = Array.from({ length: 24 }, (_, i) => `<th>${i}</th>`).join('');
  function semBases(r) {
    if (r.semPeso > 0) return `Lendo a descarga das viagens para repartir ${n0(r.semPeso)} pacotes pelas bases de entrega… (${V.filter((v) => v.desc && v.desc.lido).length} viagens lidas; a tabela aparece sozinha)`;
    return F.curva !== 'Realizado' || F.fluxo || F.grupo || F.base || F.ids ? 'Nada para estes filtros.' : 'Nenhuma viagem com volume no período escolhido para esta curva.';
  }
  function sGrupo(r) {
    const filtros = `<label>Curva<select data-f="curva">${Object.keys(K.CURVAS).map((c) => `<option${c === F.curva ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>Fluxo<select data-f="fluxo">${opt(['SC-SC', 'SC-DC', 'Sem grupo'], F.fluxo, 'Todos os fluxos')}</select></label>
      <label>Grupo de embarque<select data-f="grupo">${opt(MAPA.grupos.concat('Sem grupo de embarque'), F.grupo, 'Todos os grupos')}</select></label>
      <label>Base de entrega<select data-f="base">${opt(Array.from(new Set((self.RW_GRUPOS || []).map((x) => x.b))).sort(), F.base, 'Todas as bases')}</select></label>
      <label>ID da viagem<input type="text" data-f="ids" value="${esc(F.ids)}" placeholder="Cole ou digite um ou mais IDs e tecle Enter" class="ids"></label>`;
    let t = '';
    if (r.grupos.length) {
      t = `<div class="rw-tb big"><table class="rw-grp"><thead><tr><th>GRUPO DE EMBARQUE</th><th>FLUXO</th><th>TOTAL</th><th>PART. %</th>${hcab}</tr></thead><tbody>`;
      for (const g of r.grupos) {
        t += `<tr class="g1"><td rowspan="3" class="gn">${esc(g.nome)}</td><td>${g.fluxo}</td><td rowspan="2" class="gt"><b>${n0(g.total)}</b></td><td rowspan="2" class="gt">${p1(g.parte)}</td>${g.horas.map((x) => `<td>${cel(x)}</td>`).join('')}</tr>`;
        t += `<tr class="g2"><td><i>Acumulado</i></td>${g.acum.map((x) => `<td><i>${cel(x)}</i></td>`).join('')}</tr>`;
        t += `<tr class="g3"><td>Veículo</td><td colspan="2" class="gt"><b>${g.veicTotal}</b></td>${g.acum.map((x, i) => `<td>${x ? g.veic[i] : ''}</td>`).join('')}</tr>`;
      }
      t += `<tr class="g1 gtot"><td class="gn"><b>TOTAL</b></td><td>acumulado</td><td class="gt"><b>${n0(r.total)}</b></td><td class="gt">100%</td>${r.acum.map((x) => `<td><b>${cel(x)}</b></td>`).join('')}</tr></tbody></table></div>`;
    } else t = `<div class="rw-vazio">${semBases(r)}</div>`;
    return sec('CHEGADA POR GRUPO DE EMBARQUE', 'Pacotes do dia escolhido distribuídos pelos grupos de embarque, hora a hora. A linha TOTAL é o acumulado na hora. Estimativa: o volume de cada viagem foi repartido pelo mix de bases de entrega (veja as notas).<br><br>Linha Veículo: tipo de veículo que o acumulado do grupo ocupa até cada hora. VUC até 3.000 pacotes; TK (Truck) 3.001 a 8.500; TKA (Truck alongado) 8.501 a 15.000; CAR (Carreta) 15.001 a 20.000. Acima de 20.000, cada 20.000 pacotes completam uma carreta e o saldo recebe o veículo da faixa correspondente (ex.: 1 CAR + TK).', filtros, t);
  }
  function sBase(r) {
    let t = `<div class="rw-vazio">${semBases(r)}</div>`;
    if (r.grupos.length) {
      t = `<div class="rw-tb big"><table class="rw-grp rw-base"><thead><tr><th>GRUPO DE EMBARQUE</th><th>SEGUNDO SEGMENTO</th><th>BASE DE ENTREGA</th><th>TOTAL</th>${hcab}</tr></thead><tbody>`;
      for (const g of r.grupos) {
        g.bases.forEach((b, i) => { t += `<tr class="g1">${i === 0 ? `<td class="gn" rowspan="${g.bases.length + 1}">${esc(g.nome)}</td>` : ''}<td>${esc(b.seg)}</td><td>${esc(b.base)}</td><td class="gt"><b>${n0(b.total)}</b></td>${b.horas.map((x) => `<td>${cel(x)}</td>`).join('')}</tr>`; });
        t += `<tr class="gsub"><td colspan="2"><b>TOTAL ${esc(g.nome)}</b></td><td class="gt"><b>${n0(g.total)}</b></td>${g.acum.map((x) => `<td><b>${n0(x)}</b></td>`).join('')}</tr>`;
      }
      t += '</tbody></table></div>';
    }
    return sec('CHEGADA POR BASE DE ENTREGA', 'Mesma distribuição, aberta por base de entrega (segundo segmento do plano de docas), com os mesmos filtros da seção acima.', '', t);
  }
  const G2 = { grupo: '', base: '' };
  function sViagem() {
    const l = K.porViagem(V, H.d1, H.d2), cd = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : ''), pesos = K.pesosDeDestino(V);
    const filtrado = !!(G2.grupo || G2.base);
    const pac = (v) => {
      if (!filtrado) return v.pacotes;
      const parte = K.partilha(v, pesos); if (!parte) return 0;
      return parte.reduce((s, [b, q]) => { const m = MAPA.base.get(K.chave(b)), g = m ? m.g : 'Sem grupo de embarque'; return s + ((!G2.grupo || g === G2.grupo) && (!G2.base || K.chave(b) === K.chave(G2.base)) ? q : 0); }, 0);
    };
    const itens = l.map((x) => Object.assign(x, { p: pac(x.v) })), tot = itens.reduce((s, x) => s + x.p, 0);
    const lin = itens.map(({ v, status: st, p }) => { const dv = K.desvioH(v), rz = K.recebidoEm(v); return `<tr><td class="b">${st}</td><td class="b">${n0(p)}</td><td>${tot ? pf(p / tot) : '0%'}</td><td>${esc(v.id)}</td><td>${v.tipo === 'Parada' ? 'Parada em MG CGE' : 'Destino MG CGE'}</td><td>${esc(v.origem)}</td><td>${cd(v.plano)}</td><td>${cd(v.chegada)}</td><td>${cd(v.deslacre)}</td><td>${cd(rz)}</td><td class="${dv > 0 ? 'ruim' : ''}">${dv == null ? '' : dv.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</td><td>${n0(v.pacotes)}</td><td>${n0(v.carregados || 0)}</td></tr>`; });
    const filtros = `<label>Grupo de embarque<select data-g="grupo">${opt(MAPA.grupos.concat('Sem grupo de embarque'), G2.grupo, 'Todos os grupos')}</select></label><label>Base de entrega<select data-g="base">${opt(Array.from(new Set((self.RW_GRUPOS || []).map((x) => x.b))).sort(), G2.base, 'Todas as bases')}</select></label>`;
    return sec('VISÃO POR ID VIAGEM', 'Lista única de IDs, com todos os status, que têm alguma data dentro do período escolhido em “Visão hora/hora” em pelo menos uma destas colunas: Planejado MG CGE, Chegada MG CGE, Deslacre MG CGE ou Realizado MG CGE. Ordem: por status (Planejado, Programado, Carregando, Em trânsito, Descarregando, Concluído) e, dentro de cada status, pela chegada planejada. Descarregando: viagem ainda não concluída no JMS que já tem horário de deslacre em MG CGE. Filtros de grupo de embarque e base de entrega: a coluna de pacotes mostra a parte de cada viagem que vai para as bases escolhidas (estimativa pelo mix de destino, como nas tabelas por grupo e base), e a coluna % mostra quanto cada ID representa no total da lista. Pacotes MG CGE: volume com destino MG CGE; nas viagens que só param em MG CGE, é o que já foi bipado na descarga aqui, e “Carregados na origem” inclui o que segue para o destino final.', filtros,
      l.length ? `<div class="rw-tb esc big"><table class="rw-esc rw-id"><thead><tr><th>Status</th><th>Pacotes (todos)</th><th>% entre os IDs</th><th>Viagem</th><th>Transporte</th><th>Origem</th><th>Planejado MG CGE</th><th>Chegada MG CGE</th><th>Deslacre MG CGE</th><th>Realizado MG CGE</th><th>Desvio (h)</th><th>Pacotes MG CGE</th><th>Carregados na origem</th></tr></thead><tbody>${lin.join('')}</tbody></table></div>` : '<div class="rw-vazio">Nenhuma viagem.</div>');
  }
  function sPorDia() {
    const l = K.porDia(V, D.d1, D.d2);
    const lin = l.map((x) => `<tr><td>${fdia(x.dia)}</td><td>${n0(x.viagensPlan)}</td><td>${n0(x.pacPlan)}</td><td>${n0(x.viagensDentro)}</td><td>${n0(x.pacDentro)}</td><td>${x.pct == null ? '' : pf(x.pct)}</td><td>${n0(x.viagensFora)}</td><td>${n0(x.pacFora)}</td><td>${mn(x.saldo)}</td></tr>`);
    return sec('VISÃO POR DIA DE CHEGADA PLANEJADA', `Todas as viagens desde ${fdia(D.d1)}. Realizado = viagens do dia que foram descarregadas no próprio dia (mesmo se chegaram antes). Escolha um dia no topo para ver a curva por hora.`, '',
      `<div class="rw-tb esc"><table class="rw-esc"><thead><tr><th>Dia</th><th>Viagens planejadas</th><th>Pacotes planejados</th><th>Viagens realizadas dentro do planejado</th><th>Pacotes realizados dentro do planejado</th><th>% realizado dentro do planejado</th><th>Viagens fora do planejado</th><th>Pacotes fora do planejado</th><th>Saldo</th></tr></thead><tbody>${lin.join('')}</tbody></table></div>`);
  }
  const NOTAS = `<section class="rw-sec rw-notas"><details id="rwNotas"><summary><i></i>COMO OS NÚMEROS FORAM MONTADOS</summary><ul>
    <li><b>Planejado</b>: horário planejado de chegada da viagem em CGE, só das viagens que já têm carga; planejada ainda sem nenhum pacote carregado fica fora e volta à previsão, em tempo real, quando começa a ser carregada. Regra do dia planejado: viagem que chegou, foi deslacrada ou descarregada ANTES do dia planejado conta no dia planejado (no horário planejado), em Chegada, Deslacrado e Recebido; assim tudo o que é do dia entra nos indicadores do dia. Só o que atrasa (passa do dia planejado) cai no dia em que de fato aconteceu.</li>
    <li><b>Chegada ao centro</b>: dia e hora em que a viagem entra na operação de CGE: o deslacre; enquanto não há deslacre, o tempo real de chegada. Vale para qualquer status. Chegada, Deslacrado e Recebido contam a mesma viagem no mesmo dia (funil: Planejado, Chegada, Deslacrado, Recebido); a diferença entre eles são as viagens que chegaram e ainda não foram deslacradas (Docagem) e as deslacradas ainda em descarga (Recebimento).</li>
    <li><b>Deslacrado</b>: horário do deslacre; nas concluídas sem deslacre vale a chegada.</li>
    <li><b>Recebido</b>: viagens concluídas, pela data e hora do deslacre (descarga em CGE); sem deslacre, pela chegada. Viagem planejada para o dia e descarregada nesse dia conta no plano, ainda que tenha chegado antes da meia-noite; as que ainda descarregam entram com o já bipado. Separado em recebido do plano, de dias anteriores e de dias posteriores ao período.</li>
    <li><b>Volume</b>: pacotes bipados no carregamento com destino a CGE; viagem que só para em CGE conta o que foi bipado na descarga aqui, e fica zerada até descarregar. Canceladas e viagens que saem de CGE ficam fora.</li>
    <li><b>Sacas</b>: lotes diferentes bipados na descarga. <b>Recebido em Sacas</b>: pedidos com lote. <b>Batido</b>: pedidos sem lote.</li>
    <li><b>Grupo de embarque e base de entrega</b>: pelo plano de docas e linhas, usando a base de entrega do pacote. SC-SC = grupo MG CHV; os demais, SC-DC. Viagem ainda não lida pedido a pedido é repartida pela proporção das bases já lidas (estimativa).</li>
    <li><b>Janela de leitura</b>: além das datas escolhidas, a tela lê 3 dias antes e 3 dias depois, para apurar o recebido de dias anteriores e posteriores e as viagens que já aparecem à frente no JMS.</li></ul></details></section>`;

  // ---------- indicadores do dia: planejado, veículos atrasados e descarregados (período da Visão hora/hora; padrão = hoje) ----------
  function agoraBR() { const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); return f.format(new Date()); }
  // atrasado = planejado no período cujo horário já passou e que ainda não chegou (pendente) OU que chegou depois do planejado.
  function listaAtrasados() {
    const agora = agoraBR(), no = (t) => K.dentro(K.dia(t), H.d1, H.d2);
    const base = V.filter((v) => v.plano && (Number(v.pacotes) || 0) > 0 && no(v.plano));
    const real = (v) => v.chegada || v.deslacre || '';
    const pend = base.filter((v) => v.plano < agora && v.estado !== 4 && !real(v));
    const tarde = base.filter((v) => real(v) && real(v) > v.plano);
    const hAtr = (a, b) => (Date.parse(a.replace(' ', 'T') + 'Z') - Date.parse(b.replace(' ', 'T') + 'Z')) / 3600000;
    const mk = (l, sit, ref) => l.map((v) => ({ v, q: Number(v.pacotes) || 0, t: v.plano, sit, atr: Math.max(0, hAtr(ref(v), v.plano)) }));
    const linhas = mk(pend, 'Ainda não chegou', () => agora).concat(mk(tarde, 'Chegou com atraso', real));
    return { linhas, total: linhas.reduce((a, x) => a + x.q, 0), gap: null, pend: pend.length, tarde: tarde.length };
  }
  function detalheDe(card) { return card === 'kAtr' ? listaAtrasados() : K.detalhe(V, H.d1, H.d2, card); }
  function kpis() {
    const T = K.horario(V, H.d1, H.d2).total, pq = (v) => Number(v.pacotes) || 0, no = (t) => K.dentro(K.dia(t), H.d1, H.d2);
    const plan = detalheDe('planejado'), atras = listaAtrasados(), desc = detalheDe('recebido');
    const jaChegou = plan.linhas.filter((x) => x.v.chegada || x.v.deslacre).length, aChegar = plan.linhas.length - jaChegou;
    const emDesc = V.filter((v) => v.estado !== 4 && v.deslacre && pq(v) > 0 && no(v.deslacre));
    const maior = atras.linhas.reduce((m, x) => Math.max(m, x.atr), 0);
    const per = H.d1 === H.d2 ? (H.d1 === hoje() ? 'hoje' : fcompleta(H.d1)) : fcompleta(H.d1) + ' a ' + fcompleta(H.d2);
    const li = (cor, nome, val) => `<li><i style="background:${cor}"></i><span>${nome}</span><b>${val}</b></li>`;
    const cd = (cls, card, t, ajuda, a, b, itens) => `<div class="rw-card rw-kpi ${cls}" data-card="${card}" data-sec="h" role="button" tabindex="0" title="Clique para ver as viagens (por ID) e a quantidade de pacotes de cada uma"><span class="t">${t}</span><p class="aj">${ajuda}</p><b>${a}</b><em>${b}</em><ul>${itens}</ul><small>Clique para ver os IDs ›</small></div>`;
    return `<section class="rw-kpis" aria-label="Indicadores do dia"><h2>Painel do dia · ${per} <small>sincronizado com o JMS${quando ? ' · última leitura ' + quando.h : ''}</small></h2><div class="rw-kpigrid">`
      + cd('', 'planejado', 'Planejado do dia', 'Veículos que deveriam chegar em MG CGE neste período.', n0(plan.linhas.length) + ' veículos', n0(T.planejado) + ' pacotes',
          li('#2e9d3b', 'Já chegaram', n0(jaChegou)) + li('#9e9e9e', 'Ainda a chegar', n0(aChegar)))
      + cd('atr', 'kAtr', 'Veículos atrasados', 'Não cumpriram o horário planejado: ainda não chegaram ou chegaram depois dele.', n0(atras.linhas.length) + ' veículos', n0(atras.total) + ' pacotes',
          li('#d32f2f', 'Ainda não chegaram (passou do horário)', n0(atras.pend)) + li('#f57c00', 'Chegaram com atraso', n0(atras.tarde)) + (atras.linhas.length ? li('#9e9e9e', 'Maior atraso', maior.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' h') : ''))
      + cd('ok', 'recebido', 'Descarregados', 'Pacotes já recebidos (descarregados) em MG CGE neste período.', n0(desc.linhas.length) + ' veículos', n0(T.recTotal) + ' pacotes',
          li('#1a73e8', 'Do plano do dia', n0(T.recPlano) + ' pacotes') + li('#f57c00', 'De outros dias (atrasados/adiantados)', n0(T.recAnt + T.recPost) + ' pacotes') + li('#2e9d3b', 'Descarregando agora', n0(emDesc.length) + ' veículos'))
      + '</div></section>';
  }

  function hero() {
    const o = K.horario(V, H.d1, H.d2), plano = o.total.recPlano, pl = o.total.planejado;
    return `<section class="rw-hero"><div class="logo" role="img" aria-label="J&amp;T Express"></div><div class="mascote" aria-hidden="true"></div><div class="eb">SORTING CENTER MG CGE · OPERAÇÕES</div><h1>Curva de chegada em MG CGE: planejado × realizado</h1>
      <p>Do planejado para o dia (<b>${n0(pl)}</b> pacotes), <b>${n0(plano)}</b> já foram descarregados no plano; no total, <b>${n0(o.total.recTotal)}</b> pacotes descarregados no período. Desse realizado, <b>${n0(o.pacotesDeslacre)}</b> pacotes são de viagens concluídas sem “Tempo real de chegada”, contadas pelo horário de deslacre em MG CGE.</p></section>
      <p class="rw-base">Base única: tabela de viagens do JMS lida em ${quando ? quando.d.slice(0, 5) : '—'} por volta das ${quando ? quando.h : '—'}, de forma automática e somente leitura. Linha primária (Consulta de viagens, com MG CGE como destino ou como ponto de parada) e linha secundária (Consulta de viagens secundária, destino MG CGE), sem canceladas. Janela: viagens com chegada planejada em MG CGE entre a data inicial e a data final escolhidas (com um único dia, a curva por hora é a desse dia; com vários dias, cada hora soma todos os dias do período). Saldo de dias anteriores = planejada antes da data inicial; antecipação de plano = planejada depois da data final. Planejado: “Horário planejado de chegada” da linha MG CGE. Realizado: “Tempo real de chegada” da linha MG CGE dessas mesmas viagens, só com status Concluído e chegada no próprio dia; concluída sem esse campo usa o horário de deslacre em MG CGE. Volume: pacotes bipados com destino MG CGE, sem os descarregados em paradas intermediárias.</p>`;
  }

  // ---------- painel flutuante: viagens (por ID) que formam o número de um card ----------
  const TIT = { kAtr: 'Veículos atrasados (não chegaram no horário planejado: pendentes + chegaram com atraso)', planejado: 'Planejado', chegada: 'Chegada ao centro', deslacrado: 'Deslacrado', recebido: 'Recebido', gapPlan: 'GAP Planejamento (Chegada ao centro − Planejado)', gapDoca: 'GAP Docagem (Deslacrado − Chegada ao centro)', gapRec: 'GAP Recebimento (Recebido − Chegada ao centro)', gapVol: 'GAP Volume (Recebido − Planejado)', aderencia: 'Aderência do Plano (Recebido ÷ Planejado)' };
  const NOMEQ = { planejado: 'Planejado', chegada: 'Chegada ao centro', deslacrado: 'Deslacrado', recebido: 'Recebido' };
  let MOD = null; // { sec, card, filtro }
  const dh = (s) => (s ? fdia(K.dia(s)) + ' ' + String(s).slice(11, 16) : '');
  /** explicação do número do card, com os valores reais do período */
  function explicar(card, d, per) {
    const t = per === H ? K.horario(V, H.d1, H.d2).total : K.diario(V, D.d1, D.d2).total, c = K.cards(t), P = `${fcompleta(per.d1)} a ${fcompleta(per.d2)}`;
    const L = d.linhas, g = d.gap, li = (s) => `<li>${s}</li>`, b = (x) => `<b>${x}</b>`;
    const tipo = (l) => { const dn = l.filter((x) => x.v.tipo === 'Destino'), pr = l.filter((x) => x.v.tipo !== 'Destino'); return `${n0(l.length)} viagens (${n0(dn.length)} com destino CGE e ${n0(pr.length)} de parada em CGE)`; };
    const vol = li('Volume de cada viagem: pacotes carregados na origem com destino a MG CGE (menos o que foi descarregado em paradas intermediárias); na viagem que só passa por CGE, o que foi descarregado aqui. Canceladas e viagens que saem de MG CGE ficam de fora.');
    const regra = li('Regra do dia planejado: quem chegou, foi deslacrado ou descarregado antes do dia planejado conta no dia planejado, no horário planejado. Só o que atrasa cai no dia em que de fato aconteceu.');
    const antecip = (k) => L.filter((x) => { const orig = k === 'chegada' ? (x.v.deslacre || x.v.chegada) : k === 'deslacrado' ? (x.v.deslacre || (x.v.estado === 4 ? x.v.chegada : '')) : (x.v.deslacre || x.v.chegada); return orig && x.v.plano && K.dia(orig) < K.dia(x.v.plano); });
    let h = '';
    if (card === 'planejado') {
      const st = {}; L.forEach((x) => { const s = K.statusDe(x.v); st[s] = (st[s] || 0) + x.q; });
      const semCarga = V.filter((v) => !v.sec && K.dentro(K.dia(v.plano), per.d1, per.d2) && !(Number(v.pacotes) > 0) && v.estado !== 5).length;
      h = li(`Soma dos pacotes das viagens com horário planejado de chegada em MG CGE entre ${P} que já têm carga: ${b(n0(d.total))} pacotes em ${tipo(L)}.`) + li(`Viagens planejadas ainda sem nenhum pacote carregado não entram (${n0(semCarga)} agora); assim que começam a ser carregadas, voltam à previsão, em tempo real.`) + vol + li('Situação hoje desses pacotes: ' + Object.keys(st).map((s) => `${s} ${n0(st[s])}`).join(' · ') + '.');
    } else if (card === 'chegada') {
      const so = L.filter((x) => !x.v.deslacre), an = antecip('chegada');
      h = li(`Pacotes das viagens que entraram na operação de MG CGE entre ${P}: ${b(n0(d.total))} pacotes em ${tipo(L)}.`) + li(`Entrada na operação = horário do deslacre; enquanto não há deslacre, o tempo real de chegada (${n0(so.length)} viagens só com chegada real, ainda sem deslacre). Vale para qualquer status.`) + regra + li(`${n0(an.length)} viagens (${n0(an.reduce((s, x) => s + x.q, 0))} pacotes) chegaram antes do dia planejado e foram contadas no dia planejado.`) + vol;
    } else if (card === 'deslacrado') {
      const an = antecip('deslacrado'), sem = L.filter((x) => !x.v.deslacre);
      h = li(`Pacotes das viagens deslacradas em MG CGE entre ${P}: ${b(n0(d.total))} pacotes em ${tipo(L)}.`) + li(`Pelo horário do deslacre; viagem concluída sem deslacre usa a chegada (${n0(sem.length)} viagens).`) + regra + li(`${n0(an.length)} viagens (${n0(an.reduce((s, x) => s + x.q, 0))} pacotes) foram deslacradas antes do dia planejado e contadas no dia planejado.`) + vol;
    } else if (card === 'recebido') {
      const conc = L.filter((x) => x.v.estado === 4), em = L.filter((x) => x.v.estado !== 4), plano = L.filter((x) => x.v.plano && K.dia(x.t) === K.dia(x.v.plano));
      h = li(`Pacotes descarregados em MG CGE entre ${P}: ${b(n0(d.total))} pacotes em ${tipo(L)}.`) + li(`${n0(conc.length)} viagens concluídas contam pelo volume todo (${n0(conc.reduce((s, x) => s + x.q, 0))} pacotes), no dia e hora do deslacre (sem deslacre, da chegada).`) + li(`${n0(em.length)} viagens ainda em descarga contam só o que já foi bipado, lido do JMS (${n0(em.reduce((s, x) => s + x.q, 0))} pacotes), e sobem a cada leitura.`) + regra + li(`Recebido do plano (descarregado no dia planejado): ${n0(plano.reduce((s, x) => s + x.q, 0))} pacotes; o restante é de viagens atrasadas, planejadas para dias anteriores.`);
    } else if (g) {
      const A = NOMEQ[g[0]], B = NOMEQ[g[1]], qa = L.reduce((s, x) => s + x.qa, 0), qb = L.reduce((s, x) => s + x.qb, 0);
      const soB = L.filter((x) => x.qb > 0 && x.qa === 0), soA = L.filter((x) => x.qa > 0 && x.qb === 0), ambos = L.filter((x) => x.qa > 0 && x.qb > 0 && x.dif !== 0);
      const frm = { gapPlan: 'Chegada ao centro − Planejado', gapDoca: 'Deslacrado − Chegada ao centro', gapRec: 'Recebido − Chegada ao centro', gapVol: 'Recebido − Planejado', aderencia: 'Recebido ÷ Planejado' }[card];
      h = li(`${b(TIT[card].split(' (')[0])} = ${frm} = ${n0(qa)} − ${n0(qb)} = ${b(mn(qa - qb))}${card === 'aderencia' ? ` → ${b(p1(c.aderencia))}` : card === 'gapPlan' ? ` (Chegada ÷ Planejado = ${p1(c.pctPlan)})` : card === 'gapDoca' ? ` (Deslacrado ÷ Chegada = ${p1(c.pctDoca)})` : card === 'gapRec' ? ` (Recebido ÷ Chegada = ${p1(c.pctRec)})` : ''}.`) +
        li(`${n0(soB.length)} viagens têm ${B} mas ainda não têm ${A} no período (${n0(soB.reduce((s, x) => s + x.qb, 0))} pacotes): é o que falta acontecer ou que aconteceu fora do período.`) +
        li(`${n0(soA.length)} viagens têm ${A} no período sem ${B} no período (${n0(soA.reduce((s, x) => s + x.qa, 0))} pacotes): vieram de outros dias, atrasadas ou sem plano no período.`) +
        li(`${n0(ambos.length)} viagens têm os dois lados com valores diferentes (descarga ainda em andamento ou dia diferente).`) + li('Negativo = faltou volume em relação ao segundo termo; positivo = veio mais.');
    }
    return `<ul class="rw-mod-exp">${h}</ul>`;
  }
  function pintarModal() {
    let box = $('rwMod');
    if (!MOD) { if (box) box.remove(); return; }
    const per = MOD.sec === 'h' ? H : D, d = MOD.sec === 'h' ? detalheDe(MOD.card) : K.detalhe(V, per.d1, per.d2, MOD.card), f = (MOD.filtro || '').trim().toLowerCase();
    const casa = (x) => !f || [x.v.id, x.v.origem, x.v.linha, K.statusDe(x.v), x.v.tipo].join(' ').toLowerCase().includes(f);
    const L = d.linhas.filter(casa), g = d.gap;
    const base = (x) => `<td>${esc(x.v.id)}</td><td>${esc(x.v.tipo)}${x.v.sec ? ' (secundária)' : ''}</td><td>${esc(x.v.origem)}</td><td>${esc(x.v.linha)}</td><td>${esc(K.statusDe(x.v))}</td><td>${dh(x.v.plano)}</td><td>${dh(x.v.chegada)}</td><td>${dh(x.v.deslacre)}</td>`;
    const cab = '<th>Viagem (ID)</th><th>Tipo</th><th>Origem</th><th>Linha</th><th>Status</th><th>Planejado</th><th>Chegada real</th><th>Deslacre</th>';
    let thead, corpo, rodape;
    if (g) {
      thead = cab + `<th>${NOMEQ[g[0]]}</th><th>${NOMEQ[g[1]]}</th><th>Diferença</th>`;
      corpo = L.map((x) => `<tr>${base(x)}<td>${cel(x.qa)}</td><td>${cel(x.qb)}</td><td class="${x.dif < 0 ? 'ruim' : ''}">${x.dif ? mn(x.dif) : ''}</td></tr>`).join('');
      rodape = `<tr class="tt"><td colspan="8">Total (${n0(L.length)} viagens${f ? ' filtradas' : ''})</td><td>${n0(L.reduce((s, x) => s + x.qa, 0))}</td><td>${n0(L.reduce((s, x) => s + x.qb, 0))}</td><td>${mn(L.reduce((s, x) => s + x.dif, 0))}</td></tr>`;
    } else {
      const at = MOD.card === 'kAtr';
      thead = cab + (at ? '<th>Situação</th><th>Atraso (h)</th>' : '<th>Considerado em</th>') + '<th>Pacotes</th>';
      corpo = L.map((x) => `<tr>${base(x)}${at ? `<td class="${x.sit[0] === 'A' ? 'ruim' : ''}">${x.sit}</td><td>${x.atr.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</td>` : `<td>${dh(x.t)}</td>`}<td>${n0(x.q)}</td></tr>`).join('');
      rodape = `<tr class="tt"><td colspan="${at ? 10 : 9}">Total (${n0(L.length)} viagens${f ? ' filtradas' : ''})</td><td>${n0(L.reduce((s, x) => s + x.q, 0))}</td></tr>`;
    }
    const html = `<div class="rw-mod-fundo" id="rwModFundo"><div class="rw-mod" role="dialog" aria-modal="true" aria-label="${esc(TIT[MOD.card])}"><div class="rw-mod-cab"><div><b>${esc(TIT[MOD.card])}</b><small>${fcompleta(per.d1)} a ${fcompleta(per.d2)} · ${n0(d.linhas.length)} viagens · total ${g ? mn(d.total) : n0(d.total)} (confere com o card)</small></div><input id="rwModBusca" type="search" placeholder="Filtrar por ID, origem, linha ou status" value="${esc(MOD.filtro || '')}"><button id="rwModX" class="ghost" aria-label="Fechar">Fechar ✕</button></div>${explicar(MOD.card, d, per)}<div class="rw-mod-corpo"><table class="rw-esc rw-id"><thead><tr>${thead}</tr></thead><tbody>${corpo || '<tr><td colspan="11">Nenhuma viagem.</td></tr>'}${rodape}</tbody></table></div><p class="rw-mod-nota">${g ? 'Cada linha mostra o que a viagem soma de cada lado do GAP no período; a diferença é o que entra no card.' : 'Data considerada = a data usada para contar a viagem neste indicador (regra do dia planejado: o que chegou antes conta no dia planejado).'} Atualiza sozinho a cada leitura do JMS.</p></div></div>`;
    const sc = box ? box.querySelector('.rw-mod-corpo') : null, st = sc ? sc.scrollTop : 0, foco = document.activeElement && document.activeElement.id === 'rwModBusca';
    if (!box) { box = document.createElement('div'); box.id = 'rwMod'; document.body.appendChild(box); }
    box.innerHTML = html; aplicarDicas(box);
    const novo = box.querySelector('.rw-mod-corpo'); if (novo) novo.scrollTop = st;
    if (foco) { const b = $('rwModBusca'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
  }
  function abrirDetalhe(sec, card) { MOD = { sec, card, filtro: '' }; pintarModal(); }
  function fecharDetalhe() { MOD = null; pintarModal(); }
  function ligarDetalhe() {
    document.addEventListener('click', (e) => {
      const c = e.target.closest && e.target.closest('.rw-card[data-card]'); if (c) { abrirDetalhe(c.dataset.sec, c.dataset.card); return; }
      if (e.target.id === 'rwModFundo' || (e.target.closest && e.target.closest('#rwModX'))) fecharDetalhe();
    });
    document.addEventListener('input', (e) => { if (e.target.id === 'rwModBusca' && MOD) { MOD.filtro = e.target.value; pintarModal(); } });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && MOD) fecharDetalhe();
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.rw-card[data-card]')) { e.preventDefault(); abrirDetalhe(e.target.dataset.sec, e.target.dataset.card); }
    });
  }
  // ---------- dicas: ao passar o mouse em qualquer indicador, coluna, linha ou título, explica o que significa ----------
  const nz = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const DICAS = {
    // cards
    'planejado': 'Pacotes das viagens com horário planejado de chegada em MG CGE dentro do período, só das que já têm carga. Viagem planejada ainda sem nenhum pacote carregado fica fora e volta à previsão, em tempo real, quando começa a ser carregada.',
    'chegada ao centro': 'Pacotes das viagens que entraram na operação de MG CGE no período: pelo horário do deslacre; enquanto não há deslacre, pelo tempo real de chegada. Quem chegou antes do dia planejado conta no dia planejado. Vale para qualquer status.',
    'deslacrado': 'Pacotes das viagens com deslacre (abertura do lacre da carga) em MG CGE no período. Viagem concluída sem deslacre usa a chegada. Quem foi deslacrado antes do dia planejado conta no dia planejado.',
    'recebido': 'Pacotes descarregados em MG CGE no período: viagem concluída conta o volume todo, no dia e hora do deslacre; viagem ainda em descarga conta só o que já foi bipado (lido do JMS, sobe a cada leitura). Quem descarregou antes do dia planejado conta no dia planejado.',
    'gap planejamento': 'Chegada ao centro − Planejado. Negativo: chegou menos pacote do que o planejado (ainda por chegar, atrasado ou sem carga). O percentual é Chegada ÷ Planejado.',
    'gap docagem': 'Deslacrado − Chegada ao centro. Mostra o que chegou e ainda não foi deslacrado (fila de docagem, valores negativos) ou o que foi deslacrado vindo de outro período. O percentual é Deslacrado ÷ Chegada.',
    'gap recebimento': 'Recebido − Chegada ao centro. Mostra o que chegou e ainda não foi descarregado (negativo = descarga em andamento ou pendente). O percentual é Recebido ÷ Chegada.',
    'gap volume': 'Recebido − Planejado: diferença total entre o que foi descarregado e o que estava planejado para o período. Negativo = falta receber; positivo = recebeu mais que o planejado (recuperando atrasos).',
    'aderência do plano': 'Recebido ÷ Planejado: quanto do planejado já foi descarregado. Com o dia em andamento, sobe ao longo do dia.',
    'chegaram até o horário planejado': 'Viagens concluídas que chegaram em MG CGE até o horário planejado, sobre o total de viagens planejadas (com carga) no período.',
    'realizado pelo horário de deslacre': 'Viagens concluídas que não têm “tempo real de chegada” no JMS e por isso foram contadas pelo horário do deslacre em MG CGE, com os pacotes delas.',
    // linhas das tabelas de itens e legenda
    'recebido do plano': 'Parte do Recebido de viagens planejadas para o próprio dia (ou dentro do período escolhido).',
    'recebido de dias anteriores': 'Parte do Recebido de viagens que estavam planejadas para um dia ANTES do período e foram descarregadas dentro dele (atrasadas).',
    'recebido de dias posteriores': 'Parte do Recebido de viagens planejadas para depois do período. Com a regra do dia planejado, o que chega antes conta no dia planejado, então esta linha fica zerada.',
    'recebido total': 'Soma do Recebido do plano + dias anteriores + dias posteriores: tudo que foi descarregado no período.',
    'item': 'Indicador medido em cada coluna (dia ou hora).',
    'total': 'Soma do período inteiro.',
    'acumulado planejado': 'Linha pontilhada do gráfico: planejado somado dia a dia (ou hora a hora) desde o início do período.',
    'acumulado recebido total': 'Linha verde do gráfico: recebido somado dia a dia (ou hora a hora) desde o início do período.',
    'recebido total (contorno verde da barra empilhada)': 'O contorno verde da barra empilhada mostra o total recebido (do plano + dias anteriores + dias posteriores).',
    // por origem
    'origem': 'Unidade de onde a viagem saiu.',
    'viagens planejadas': 'Viagens com horário planejado de chegada no dia/período e já com carga.',
    'pacotes planejados': 'Pacotes carregados dessas viagens planejadas (sobe enquanto a carga é bipada).',
    'viagens realizadas': 'Viagens planejadas no período que foram descarregadas (concluídas) no período.',
    'pacotes realizados': 'Pacotes dessas viagens realizadas.',
    '% realizado': 'Pacotes realizados ÷ pacotes planejados.',
    'realizado pelo deslacre (pacotes)': 'Pacotes de viagens concluídas sem tempo real de chegada, contadas pelo horário do deslacre.',
    'sacas': 'Números de lote (saca) distintos bipados na descarga em MG CGE. “—” = viagem ainda não lida pedido a pedido.',
    'recebido em sacas': 'Pedidos do JMS que vieram dentro de uma saca (com número de lote), cada pedido contado uma vez.',
    'batido': 'Pedidos do JMS que vieram soltos, sem número de lote (batido), cada pedido contado uma vez.',
    // grupo / base
    'grupo de embarque': 'Grupo da doca/linha de embarque (plano de docas e linhas). SC-SC = grupo MG CHV; os demais, SC-DC.',
    'fluxo': 'SC-SC = origem e destino são centros de triagem; SC-DC = do centro de triagem para o centro de distribuição.',
    'part. %': 'Participação do grupo no total do período.',
    'segundo segmento': 'Segundo trecho do plano de docas para a base de entrega.',
    'base de entrega': 'Base de destino final do pacote (lida da descarga). Viagem ainda não lida é repartida pelo mix das já lidas (estimativa).',
    'veículo': 'Veículo que o acumulado do grupo ocupa até cada hora: VUC até 3.000 pacotes, TK até 8.500, TKA até 15.000, CAR até 20.000; acima disso, cada 20.000 completam uma carreta.',
    'acumulado': 'Soma acumulada hora a hora.',
    // por ID
    'status': 'Planejado, Programado, Carregando, Em trânsito, Descarregando (já deslacrada, ainda não concluída) ou Concluído, como no JMS.',
    'pacotes (todos)': 'Pacotes da viagem (com os filtros de grupo e base, só a parte para as bases escolhidas, em estimativa).',
    '% entre os ids': 'Quanto esta viagem representa no total da lista.',
    'viagem': 'Número da viagem no JMS (ID).', 'viagem (id)': 'Número da viagem no JMS.',
    'transporte': 'Destino MG CGE: a viagem termina aqui. Parada em MG CGE: a viagem só passa e descarrega parte da carga aqui.',
    'planejado mg cge': 'Horário planejado de chegada da viagem em MG CGE.',
    'chegada mg cge': 'Tempo real de chegada da viagem em MG CGE (JMS).',
    'deslacre mg cge': 'Horário real do deslacre em MG CGE: início da descarga.',
    'realizado mg cge': 'Horário em que a viagem foi contada como recebida: deslacre (ou chegada, sem deslacre). Se foi antes do dia planejado, aparece o horário planejado.',
    'desvio (h)': 'Horas de diferença entre a chegada real e a planejada. Positivo (vermelho) = atrasou.',
    'pacotes mg cge': 'Volume com destino MG CGE; nas viagens de parada, o que já foi bipado na descarga aqui.',
    'carregados na origem': 'Total de pacotes bipados no carregamento da viagem, inclusive os que seguem para o destino final.',
    // por dia
    'dia': 'Dia planejado de chegada em MG CGE.',
    'viagens realizadas dentro do planejado': 'Viagens planejadas para o dia que foram descarregadas no próprio dia (mesmo se chegaram antes).',
    'pacotes realizados dentro do planejado': 'Pacotes dessas viagens descarregadas no dia planejado.',
    '% realizado dentro do planejado': 'Pacotes realizados dentro do planejado ÷ pacotes planejados do dia. Com o dia em andamento, sobe ao longo do dia.',
    'viagens fora do planejado': 'Viagens descarregadas no dia que estavam planejadas para outro dia (atrasadas).',
    'pacotes fora do planejado': 'Pacotes dessas viagens descarregadas no dia mas planejadas para outro dia.',
    'saldo': 'Recebido do dia − planejado do dia. Negativo = ainda falta receber; mistura o previsto do dia com a recuperação de atrasos.',
    // painel flutuante
    'tipo': 'Destino (termina em MG CGE) ou Parada (passa por MG CGE); secundária = viagem da lista secundária.',
    'linha': 'Linha/rota da viagem no JMS.',
    'planejado ': '', 'chegada real': 'Tempo real de chegada em MG CGE (JMS).', 'deslacre': 'Horário real do deslacre em MG CGE.',
    'considerado em': 'Data e hora usadas para contar a viagem neste indicador (regra do dia planejado).',
    'pacotes': 'Pacotes contados para esta viagem neste indicador.',
    'diferença': 'Valor do primeiro termo menos o segundo para esta viagem.'
  };
  const SECS = { 'visão diária': 'Pacotes por dia: planejado, chegada, deslacrado e recebido, com cards, gráfico e tabela do período escolhido.', 'visão hora/hora': 'Os mesmos indicadores hora a hora (com vários dias, cada hora soma todos os dias do período). O período vale para todas as seções abaixo.', 'chegada por origem': 'Viagens e pacotes planejados x realizados por unidade de origem, com sacas e batido.', 'chegada por grupo': 'Pacotes por grupo de embarque, hora a hora, com acumulado e veículo necessário.', 'chegada por base': 'A mesma distribuição aberta por base de entrega.', 'visão por id': 'Lista de viagens (IDs) com datas, status e volumes no período.', 'visão por dia': 'Por dia planejado: quantas viagens e pacotes foram descarregados dentro e fora do planejado.', 'expedição': '', 'como os números': 'Explicação das regras de cada número.' };
  function dicaDe(el) {
    let t = nz(el.textContent);
    if (el.matches('.rw-sec > h2')) { for (const k in SECS) if (t.startsWith(k)) return SECS[k]; return ''; }
    if (DICAS[t]) return DICAS[t];
    if (t.startsWith('acumulado ') && DICAS[t.slice(10)]) return 'Soma acumulada desde o início do período, dia a dia ou hora a hora. ' + DICAS[t.slice(10)];
    if (/^\d{1,2}(\/\d{2})?$/.test(t)) return /\//.test(t) ? 'Pacotes deste dia.' : 'Pacotes desta hora do dia (0 a 23).';
    if (t.startsWith('total ')) return 'Total do grupo de embarque no período.';
    return '';
  }
  function aplicarDicas(raiz) {
    if (!raiz) return;
    raiz.querySelectorAll('th, .rw-card .t, td.e, .rw-leg > span, .rw-sec > h2, td.gn, .rw-grp tr.g2 td:first-child, .rw-grp tr.g3 td:first-child').forEach((el) => {
      const d = dicaDe(el); if (d) el.setAttribute('data-tip', d);
    });
    raiz.querySelectorAll('.rw-card[data-card]').forEach((c) => {
      const tt = c.querySelector('.t'), d = tt && DICAS[nz(tt.textContent)]; c.removeAttribute('title');
      c.setAttribute('data-tip', (d ? d + ' ' : '') + 'Clique para ver o cálculo e as viagens (por ID) que formam este número.');
    });
    raiz.querySelectorAll('.rw-card:not([data-card])').forEach((c) => { const tt = c.querySelector('.t'), d = tt && DICAS[nz(tt.textContent)]; if (d) c.setAttribute('data-tip', d); });
  }
  function ligarDicas() {
    let tip = null, tm = 0;
    const esconde = () => { clearTimeout(tm); if (tip) tip.style.display = 'none'; };
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest && e.target.closest('[data-tip]'); if (!el) return;
      clearTimeout(tm);
      tm = setTimeout(() => {
        if (!tip) { tip = document.createElement('div'); tip.id = 'rwTip'; document.body.appendChild(tip); }
        tip.textContent = el.getAttribute('data-tip'); tip.style.display = 'block';
        const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8), y = r.bottom + 8; if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 8);
        tip.style.left = x + 'px'; tip.style.top = y + 'px';
      }, 120);
    });
    document.addEventListener('mouseout', (e) => { if (e.target.closest && e.target.closest('[data-tip]')) esconde(); });
    document.addEventListener('scroll', esconde, true); document.addEventListener('click', esconde, true);
  }
  function desenhar() {
    const corpo = $('rwCorpo'), pai = corpo.closest('.content'), y = pai ? pai.scrollTop : 0, foco = document.activeElement && document.activeElement.id;
    const ab = $('rwNotas') && $('rwNotas').open, r = gruposBases();
    const sy = Array.from(corpo.querySelectorAll('.rw-tb')).map((e) => [e.scrollLeft, e.scrollTop]);
    corpo.innerHTML = hero() + kpis() + sDiaria() + sHora() + sOrigem() + sGrupo(r) + sBase(r) + sViagem() + sPorDia() + NOTAS;
    if (ab) $('rwNotas').open = true;
    Array.from(corpo.querySelectorAll('.rw-tb')).forEach((e, i) => { if (sy[i]) { e.scrollLeft = sy[i][0]; e.scrollTop = sy[i][1]; } });
    if (pai) pai.scrollTop = y;
    if (foco && $(foco) && foco !== 'rwModBusca') { try { $(foco).focus(); } catch (_) {} }
    aplicarDicas(corpo);
    if (MOD) pintarModal();
  }

  // ---------- coleta ----------
  function janela() {
    let de = [D.d1, H.d1, P.d1].sort()[0], ate = [D.d2, H.d2, P.d2].sort().slice(-1)[0];
    if (K.listaDias(de, ate).length > 40) de = K.somaDias(ate, -39);
    return { de, ate };
  }
  async function ciclo(forcar) {
    if (lendo) return; if (!forcar && document.hidden) return;
    acompanharDia();
    if (!(await lerToken())) { $('rwVivo').textContent = 'sem token'; $('rwVivo').className = 'rw-vivo erro'; status('Informe o token do JMS no campo acima (cabeçalho authToken de qualquer chamada do JMS).', true); return; }
    const { de, ate } = janela();
    lendo = true; $('rwVivo').textContent = 'lendo…'; $('rwVivo').className = 'rw-vivo cinza';
    try {
      const r = await COL.coletar(ctx(), { de, ate, cache }); V = r.viagens;
      const av = $('rwAviso'); av.hidden = !r.avisos.length; av.textContent = r.avisos.slice(0, 4).join(' · ') + (r.avisos.length > 4 ? ' · +' + (r.avisos.length - 4) : '');
      const ag = new Date(); quando = { d: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(ag), h: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(ag) };
      desenhar(); await lerDescargas(); ultimo = Date.now();
      $('rwVivo').textContent = 'ao vivo · ' + quando.h; $('rwVivo').className = 'rw-vivo'; status(`${V.length} viagens lidas (${r.lidoDe} a ${r.lidoAte}).`);
    } catch (e) {
      const sem = e instanceof COL.SemSessao; $('rwVivo').textContent = sem ? 'sessão expirada' : 'falha na leitura'; $('rwVivo').className = 'rw-vivo erro'; status((sem ? 'O JMS recusou o token: copie um token novo do JMS e cole no campo acima. ' : 'Falha: ') + (e.message || e), true);
    } finally { lendo = false; progresso(0); }
  }
  async function lerDescargas() {
    // descargas de toda a janela lida (dão o mix de bases de entrega); as do período escolhido vêm primeiro, depois as maiores.
    // Descarga em andamento (menos bipes que pacotes) é relida a cada 5 minutos.
    const precisa = (v) => !v.desc || !v.desc.lido || v.desc.estado !== v.estado || v.desc.deslacre !== v.deslacre || (v.estado !== 4 && Date.now() - v.desc.em > 90000) || (v.desc.linhas < v.pacotes * 0.98 && Date.now() - v.desc.em > 300000);
    const vivo = (v) => (v.estado !== 4 && v.deslacre ? 1 : 0); // descarga em andamento: sempre primeiro, para o "descarregado" refletir a operação agora
    const alvo = V.filter((v) => (v.estado === 4 || v.deslacre) && v.pacotes > 0 && precisa(v))
      .sort((a, b) => (vivo(b) - vivo(a)) ||(K.dentro(K.dia(K.chegadaEf(b)), H.d1, H.d2) - K.dentro(K.dia(K.chegadaEf(a)), H.d1, H.d2)) || b.pacotes - a.pacotes);
    const lim = Math.min(alvo.length, 80); let n = 0;
    await COL.pool(alvo.slice(0, lim), 3, async (v) => { try { await COL.lerDescarga(ctx(), v); } catch (e) { if (e instanceof COL.SemSessao) throw e; } if (++n % 6 === 0) { progresso(n / lim, `lendo descargas (${n} de ${lim})…`); desenhar(); } });
    if (n) desenhar();
  }

  function iniciar() {
    const corpo = $('rwCorpo');
    const par = { rwD1: [D, 'd1'], rwD2: [D, 'd2'], rwH1: [H, 'd1'], rwH2: [H, 'd2'], rwP1: [P, 'd1'], rwP2: [P, 'd2'] };
    corpo.addEventListener('change', (e) => {
      const t = e.target, f = t.dataset && t.dataset.f;
      if (f) { F[f] = t.value; desenhar(); return; }
      if (t.dataset && t.dataset.g) { G2[t.dataset.g] = t.value; desenhar(); return; }
      if (par[t.id] && t.value) { mexeu = true; par[t.id][0][par[t.id][1]] = t.value; desenhar(); ciclo(true); }
    });
    corpo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.f === 'ids') { F.ids = e.target.value; desenhar(); } });
    $('rwLer').onclick = () => ciclo(true);
    setInterval(() => { if (Date.now() - ultimo > 40000) ciclo(false); }, 10000);
    // tempo real: a cada ~20 s relê só as descargas em andamento (deslacradas e não concluídas) e redesenha
    let rapidoOcupado = false;
    setInterval(async () => {
      if (lendo || rapidoOcupado || document.hidden || !V.length) return;
      const vivas = V.filter((v) => v.estado !== 4 && v.deslacre && v.pacotes > 0).slice(0, 15); if (!vivas.length) return;
      rapidoOcupado = true;
      try { await COL.pool(vivas, 3, async (v) => { try { await COL.lerDescarga(ctx(), v); } catch (e) { if (e instanceof COL.SemSessao) throw e; } }); desenhar(); const ag = new Date(); $('rwVivo').textContent = 'ao vivo · ' + new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(ag); $('rwVivo').className = 'rw-vivo'; } catch (e) { /* o ciclo principal trata a sessão */ } finally { rapidoOcupado = false; }
    }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - ultimo > 40000) ciclo(false); });
    ligarDetalhe(); ligarDicas(); $('rwVivo').setAttribute('data-tip', 'Estado da leitura do JMS: ao vivo + hora da última leitura. A tela atualiza sozinha (leitura completa a cada ~40 s; descargas em andamento a cada ~20 s).'); $('rwLer').setAttribute('data-tip', 'Força uma leitura agora. Normalmente não é preciso: a atualização é automática.');
    desenhar(); ciclo(true);
  }
  iniciar();
})();
