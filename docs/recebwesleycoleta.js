'use strict';
/* RECEBIMENTO WESLEY: leitura das viagens de chegada em CGE no JMS. SOMENTE LEITURA (consultas; nada é gravado, exportado ou alterado).
   Linha primária = Consulta de Viagens com "Ponto de parada" = a base (pointNetworkCode): viagens com destino na base e viagens que só param nela.
   Linha secundária = Consulta de Viagens Secundárias com destino na base. Canceladas (estado 5) ficam fora.
   Volume = pacotes bipados no carregamento com destino a base (menos os que desceram em paradas antes dela); viagem que só para na base
   conta o que já foi bipado na descarga aqui. Descarga (sacas, batido, bases de entrega) = lista de bipes de descarga da viagem. */
(function (root) {
  const GW = 'https://gw.jtjms-br.com/';
  class SemSessao extends Error {}
  const dorme = (t) => new Promise((r) => setTimeout(r, t));
  const dataDe = (s) => String(s || '').slice(0, 10);
  const txt = (s) => (s == null ? '' : String(s));
  const somaDias = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

  async function pool(lista, n, f) {
    let i = 0, erro = null;
    await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => { while (i < lista.length && !erro) { const k = i++; try { await f(lista[k], k); } catch (e) { erro = erro || e; } } }));
    if (erro) throw erro;
  }

  /** cliente do JMS: cada consulta tem limite de tempo e até 4 tentativas */
  function cliente(ctx) {
    const f = ctx.fetch || ((u, o) => root.fetch(u, o));
    async function req(caminho, rota, { q, corpo, tentativas = 3, limiteMs = 30000 } = {}) {
      let ultimo = '';
      for (let t = 0; t < tentativas; t++) {
        if (t) await dorme([1500, 4000, 9000][t - 1] || 9000);
        if (ctx.parar && ctx.parar()) throw new Error('interrompido');
        let relogio;
        try {
          const init = { method: corpo ? 'POST' : 'GET', headers: { authToken: ctx.token, lang: 'PT', langType: 'PT', timezone: 'GMT-0300', routeName: rota, 'Content-Type': 'application/json;charset=UTF-8' } };
          if (corpo) init.body = JSON.stringify(corpo);
          const limite = new Promise((_, no) => { relogio = setTimeout(() => no(new Error('sem resposta em ' + Math.round(limiteMs / 1000) + ' s')), limiteMs); });
          const r = await Promise.race([f(GW + caminho + (q ? '?' + new URLSearchParams(q) : ''), init), limite]);
          if (r.status === 401 || r.status === 403) throw new SemSessao('o JMS recusou a sessão');
          if (!r.ok) { let c = ''; try { c = (await r.text()).replace(/\s+/g, ' ').slice(0, 90); } catch (_) {} ultimo = 'HTTP ' + r.status + (c ? ' · ' + c : ''); continue; }
          const j = await Promise.race([r.json(), limite]);
          if (j.code !== 1) {
            if (j.code === 401 || /token|login|expir|登录/i.test(String(j.msg || ''))) throw new SemSessao(String(j.msg || 'sessão expirada'));
            ultimo = 'código ' + j.code + ' ' + (j.msg || ''); continue;
          }
          return j.data || {};
        } catch (e) { if (e instanceof SemSessao) throw e; ultimo = String((e && e.message) || e); }
        finally { clearTimeout(relogio); }
      }
      throw new Error(caminho.split('/').pop() + ': ' + ultimo);
    }
    const registros = (d) => (Array.isArray(d) ? d : d.records || []);
    async function paginas(um, max) {
      const a = await um(1), n = Math.min(Number(a.pages) || 1, max || 200), saida = [registros(a)];
      const resto = []; for (let p = 2; p <= n; p++) resto.push(p);
      await pool(resto, 4, async (p) => { saida[p - 1] = registros(await um(p)); });
      return { linhas: [].concat.apply([], saida), total: Number(a.total) || 0, cortado: (Number(a.pages) || 1) > n };
    }
    return { req, paginas, registros };
  }

  const paradasDe = (sh) => (sh.tmsShipmentStopVOList || []).slice().sort((a, b) => (a.sortNum || 0) - (b.sortNum || 0));

  /** pacotes que vinham no veículo para a base (parada i): tudo o que foi carregado ANTES menos o que desceu no caminho */
  function cargaParaBase(linhas, ps, i, base) {
    const lista = Array.isArray(linhas) ? linhas : [], pos = new Map(ps.map((p, k) => [String(p.networkCode), k]));
    const soma = (tipo, quais) => lista.filter((x) => String(x.loadingTypeName) === tipo && quais(String(x.scanNetworkCode))).reduce((n, x) => n + (Number(x.scanWaybillNum) || 0), 0);
    if (i > 0) {
      const antes = (c) => pos.has(c) && pos.get(c) < i, depois = (c) => pos.has(c) && pos.get(c) > i;
      const n = soma('1', antes) - soma('2', antes) - soma('2', depois);
      if (n > 0) return n;
    }
    return soma('1', (c) => c !== String(base));
  }

  // ---------- listas ----------
  async function listarPrimarias(api, ctx, de, ate) {
    const r = await api.paginas((p) => api.req('transportation/tmsShipment/page', 'monitoringSearch', { q: { current: p, size: 100, pointNetworkCode: ctx.base, startDateTime: de + ' 00:00:00', endDateTime: ate + ' 23:59:59', searchType: 'manage' } }), 120);
    return r;
  }
  async function listarSecundarias(api, ctx, de, ate) {
    const r = await api.paginas((p) => api.req('transportation/tmsBranchTrackingDetail/page', 'brancTaskTrackSearch', { corpo: { current: p, size: 100, startDepartureTime: de + ' 00:00:00', endDepartureTime: ate + ' 23:59:59', countryId: '1', endCode: ctx.base } }), 150);
    return r;
  }

  // ---------- uma viagem ----------
  const assinatura = (r, extra) => [r.shipmentState, r.plannedArrivalTime, r.actualArrivalTime, r.actualUnlockTime, r.unlockTime, r.actualDepartureTime, extra || ''].join('|');

  async function itemPrimaria(api, ctx, r, base) {
    const destino = String(r.endCode) === String(base), estado = Number(r.shipmentState);
    let ps = null, i = -1;
    const item = { id: r.shipmentNo, linha: txt(r.shipmentName), origem: txt(r.startName), tipo: destino ? 'Destino' : 'Parada', sec: false, estado, plano: txt(r.plannedArrivalTime), chegada: txt(r.actualArrivalTime), deslacre: txt(r.actualUnlockTime || r.unlockTime), pacotes: 0, carregados: Number(r.scanMainWaybillNum) || 0, saiu: txt(r.actualDepartureTime), desc: null };
    if (!destino || estado >= 1) {
      const det = await api.req('transportation/tmsShipment/traceDetail', 'monitoringSearch', { q: { shipmentNo: r.shipmentNo } });
      ps = paradasDe(det.shipmentDetail || {}); i = ps.findIndex((s) => String(s.networkCode) === String(base));
    }
    if (!destino) {
      if (i <= 0) return null;   // a viagem sai da base ou não passa por ela: fora
      const s = ps[i];
      item.plano = txt(s.plannedArrivalTime); item.chegada = txt(s.actualArrivalTime); item.deslacre = txt(s.unlockTime);
      if (estado >= 3 || item.deslacre || item.chegada) {
        // volume descarregado aqui = soma da descarga (tipo 2) em CGE na lista de bipes da viagem; confere com o painel do gestor
        // (a contagem da página de descarga inclui bipes repetidos e passa da soma da lista)
        const linhas = await api.req('transportation/trackingDeatil/loading/scan/list', 'monitoringSearchView', { q: { shipmentNo: r.shipmentNo }, tentativas: 3 });
        const lista = Array.isArray(linhas) ? linhas : [];
        item.pacotes = lista.filter((x) => String(x.loadingTypeName) === '2' && String(x.scanNetworkCode) === String(base)).reduce((n, x) => n + (Number(x.scanWaybillNum) || 0), 0);
      }
    } else if (estado >= 1) {
      const linhas = await api.req('transportation/trackingDeatil/loading/scan/list', 'monitoringSearchView', { q: { shipmentNo: r.shipmentNo }, tentativas: 3 });
      item.pacotes = i >= 0 ? cargaParaBase(linhas, ps, i, base) : cargaParaBase(linhas, [], -1, base);
    }
    return item;
  }
  function itemSecundaria(r) {
    return { id: r.shipmentNo, linha: txt(r.shipmentName || r.lineName), origem: txt(r.startName), tipo: 'Destino', sec: true, estado: Number(r.shipmentState), plano: txt(r.plannedArrivalTime || r.plannedDepartureTime), chegada: txt(r.actualArrivalTime || r.appArrivalTime), deslacre: txt(r.unlockTime),
      pacotes: Number(r.scanMainWaybillNum) || 0, carregados: Number(r.scanMainWaybillNum) || 0, saiu: txt(r.actualDepartureTime || r.appDepartureTime), desc: null };
  }

  /** lê todas as viagens do período e devolve os itens. cache: Map id -> { ass, item } (guardado pela tela entre leituras) */
  async function coletar(ctx, { de, ate, cache, antes = 3, depois = 3 }) {
    // como no painel do gestor: além do período pedido, lê dias ANTERIORES (viagens planejadas antes que chegaram no período)
    // e POSTERIORES (planejadas depois que chegaram antes do horário); o núcleo separa o que é do plano do que é de outros dias
    const pedido = { de, ate };
    de = somaDias(de, -Math.max(0, antes)); ate = somaDias(ate, Math.max(0, depois));
    const api = cliente(ctx), base = String(ctx.base), avisos = [], prog = ctx.progresso || (() => {});
    prog(0.03, 'lendo a lista de viagens do JMS…');
    let sec = { linhas: [] };
    const [prim] = await Promise.all([listarPrimarias(api, ctx, de, ate),
      listarSecundarias(api, ctx, de, ate).then((r) => { sec = r; }, (e) => { if (e instanceof SemSessao) throw e; avisos.push('Viagens secundárias não lidas: ' + e.message); })]);
    if (prim.cortado) avisos.push('A lista de viagens passou do limite de páginas: pode faltar viagem.');
    const cont = { primarias: prim.linhas.length, canceladas: 0, destino: 0, parada: 0, secundarias: 0 };
    const mapa = new Map();
    for (const r of prim.linhas) { if (Number(r.shipmentState) === 5) { cont.canceladas++; continue; } if (String(r.startCode) === base) continue; mapa.set(r.shipmentNo, r); }
    const itens = new Map(), tarefas = [];
    for (const r of mapa.values()) {
      const est = Number(r.shipmentState), ass = assinatura(r), c = cache && cache.get(r.shipmentNo);
      // viagem que não muda mais (concluída, ou em trânsito com destino na base) reaproveita a leitura anterior
      if (c && c.ass === ass && (est === 4 || (est === 3 && String(r.endCode) === base) || est === 0)) { itens.set(r.shipmentNo, c.item); continue; }
      tarefas.push([r, ass]);
    }
    let feitas = 0;
    await pool(tarefas, 4, async ([r, ass]) => {
      try {
        const it = await itemPrimaria(api, ctx, r, base);
        if (it) { const antigo = cache && cache.get(r.shipmentNo); if (antigo && antigo.item.desc) it.desc = antigo.item.desc; itens.set(r.shipmentNo, it); if (cache) cache.set(r.shipmentNo, { ass, item: it }); }
      } catch (e) { if (e instanceof SemSessao || (e && e.message === 'interrompido')) throw e; avisos.push('Viagem ' + r.shipmentNo + ' não lida (' + e.message + ').'); const antigo = cache && cache.get(r.shipmentNo); if (antigo) itens.set(r.shipmentNo, antigo.item); }
      prog(0.1 + 0.8 * (++feitas / tarefas.length), `lendo as viagens (${feitas} de ${tarefas.length})…`);
      if (ctx.parcial && (feitas % 8 === 0)) ctx.parcial(Array.from(itens.values()).filter((v) => v.plano || v.chegada || v.deslacre), feitas, tarefas.length);
    });
    for (const r of sec.linhas) {
      if (String(r.endCode) !== base || Number(r.shipmentState) === 5 || itens.has(r.shipmentNo)) { if (Number(r.shipmentState) === 5) cont.canceladas++; continue; }
      const it = itemSecundaria(r), antigo = cache && cache.get(r.shipmentNo); if (antigo && antigo.item.desc) it.desc = antigo.item.desc;
      itens.set(r.shipmentNo, it); if (cache) cache.set(r.shipmentNo, { ass: assinatura(r), item: it }); cont.secundarias++;
    }
    const viagens = Array.from(itens.values()).filter((v) => v.plano || v.chegada || v.deslacre);
    for (const v of viagens) { if (v.sec) continue; if (v.tipo === 'Destino') cont.destino++; else cont.parada++; }
    prog(1, 'pronto');
    return { viagens, avisos, cont, de: pedido.de, ate: pedido.ate, lidoDe: de, lidoAte: ate };
  }

  // ---------- descarga de uma viagem: sacas, batido e bases de entrega ----------
  const TAMANHOS = [50000, 5000, 4000, 3000, 7000, 2500, 6000, 3500];
  async function bipesDescarga(api, ctx, id, sec) {
    const ler = async (ramo) => {
      const caminho = 'transportation/' + (ramo ? 'tmsBranchTrackingDetail' : 'trackingDeatil') + '/unloading/scan/page', rota = ramo ? 'brancTaskTrackSearchView' : 'monitoringSearchUnLoading';
      const q = (current, size) => ({ current, size, shipmentNo: id, scanNetworkCode: ctx.base });
      try {
        const d = await api.req(caminho, rota, { q: q(1, 50000), tentativas: 1, limiteMs: 60000 });
        if (!(Number(d.pages) > 1) && (d.records || []).length >= (Number(d.total) || 0)) return d.records || [];
      } catch (e) { if (e instanceof SemSessao) throw e; }
      const uniao = new Map(); let total = 0, parada = 0;
      for (const tam of TAMANHOS.slice(1)) {
        const antes = uniao.size;
        try { const r = await api.paginas((pg) => api.req(caminho, rota, { q: q(pg, tam) }), 400); total = Math.max(total, r.total); for (const x of r.linhas) uniao.set(x.billCode + '|' + x.packageCode + '|' + x.scanTime, x); } catch (e) { if (e instanceof SemSessao) throw e; }
        if (total && uniao.size >= total) break;
        parada = uniao.size === antes ? parada + 1 : 0; if (parada >= 3) break;
      }
      return Array.from(uniao.values());
    };
    const a = await ler(false);
    return sec ? a.concat(await ler(true)) : a;
  }
  /** resume os bipes: sacas = lotes diferentes; em sacas = pedidos com lote; batido = pedidos sem lote (cada pedido conta uma vez) */
  function resumirDescarga(regs) {
    const comLote = new Map(), semLote = new Set(), lotes = new Set();
    for (const x of regs) {
      const b = txt(x.billCode); if (!b) continue;
      const lote = txt(x.packageCode);
      if (lote) { lotes.add(lote); if (!comLote.has(b)) comLote.set(b, txt(x.destsite)); } else if (!semLote.has(b)) semLote.add(b);
    }
    const destinos = {}; const destSem = new Map();
    for (const x of regs) { const b = txt(x.billCode); if (b && !comLote.has(b) && !destSem.has(b)) destSem.set(b, txt(x.destsite)); }
    for (const d of comLote.values()) destinos[d || '—'] = (destinos[d || '—'] || 0) + 1;
    let batido = 0; for (const [b, d] of destSem) { batido++; destinos[d || '—'] = (destinos[d || '—'] || 0) + 1; }
    return { lido: true, sacas: lotes.size, emSacas: comLote.size, batido, destinos, linhas: regs.length, em: Date.now() };
  }
  async function lerDescarga(ctx, item) {
    const api = cliente(ctx);
    item.desc = resumirDescarga(await bipesDescarga(api, ctx, item.id, item.sec));
    item.desc.estado = item.estado; item.desc.deslacre = item.deslacre;
    return item.desc;
  }

  const API = { cliente, coletar, lerDescarga, resumirDescarga, cargaParaBase, SemSessao, somaDias, pool };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.RWCOLETA = API;
})(typeof self !== 'undefined' ? self : this);
