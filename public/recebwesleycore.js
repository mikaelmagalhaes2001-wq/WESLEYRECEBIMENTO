'use strict';
/* RECEBIMENTO WESLEY: contas do painel de chegada em CGE (planejado x realizado), sem rede nem tela.
   Cada viagem (item) traz: id, linha, origem, tipo ('Destino' | 'Parada'), sec, estado (0..4), plano, chegada, deslacre, pacotes, carregados,
   desc (leitura da descarga: sacas, emSacas, batido, destinos) ou null.
   Horários no relógio do JMS (Brasília), 'AAAA-MM-DD hh:mm:ss'. Regras copiadas do painel do gestor:
   - Planejado: horário planejado de chegada em CGE.  - Chegada ao centro: tempo real de chegada, ou o deslacre quando não há, qualquer status.
   - Deslacrado: deslacre, ou a chegada nas concluídas sem deslacre.  - Recebido: só status Concluído, pela data/hora da chegada (ou do deslacre).
   - Recebido do plano = planejada dentro do período; de dias anteriores = planejada antes da data inicial; de dias posteriores = depois da data final. */
(function (root) {
  const ESTADOS = { 0: 'Planejado', 1: 'Programado', 2: 'Carregando', 3: 'Em trânsito', 4: 'Concluído' };
  const ORDEM = ['Planejado', 'Programado', 'Carregando', 'Em trânsito', 'Descarregando', 'Concluído'];
  const dia = (s) => (s ? String(s).slice(0, 10) : '');
  const hora = (s) => Number(String(s).slice(11, 13));
  const tms = (s) => Date.parse(String(s).replace(' ', 'T') + 'Z');
  const somaDias = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  function listaDias(d1, d2) { const l = []; for (let d = d1; d <= d2 && l.length < 400; d = somaDias(d, 1)) l.push(d); return l; }
  const dentro = (d, d1, d2) => !!d && d >= d1 && d <= d2;
  const zeros = (n) => new Array(n).fill(0);
  const pct = (a, b) => (b ? a / b : null);

  // ---------- datas e status de uma viagem ----------
  const chegadaEf = (v) => v.chegada || v.deslacre || '';
  // chegada operacional: dia/hora em que a viagem entra na operação de CGE (deslacre); sem deslacre ainda, a chegada real. Faz Chegada, Deslacrado e Recebido contarem a mesma viagem no mesmo dia.
  // quem chegou/deslacrou/descarregou ANTES do dia planejado conta no dia planejado (no horário planejado): o que é do dia entra nos indicadores do dia.
  const noPlano = (v, t) => (t && v.plano && dia(t) < dia(v.plano) ? v.plano : t);
  const chegadaOp = (v) => noPlano(v, v.deslacre || v.chegada || '');
  const pelaDeslacre = (v) => v.estado === 4 && !v.chegada && !!v.deslacre;
  const deslacradoDe = (v) => noPlano(v, v.deslacre || (v.estado === 4 ? v.chegada : '') || '');
  // recebido = descarregado: vale o dia/hora do deslacre (início da descarga em CGE); sem deslacre, a chegada. Assim a viagem planejada para o dia X e descarregada no dia X conta no plano, mesmo que tenha chegado antes.
  const recebidoEm = (v) => (v.estado === 4 ? noPlano(v, v.deslacre || chegadaEf(v)) : '');
  function statusDe(v) { if (v.estado === 4) return 'Concluído'; if (v.deslacre) return 'Descarregando'; return ESTADOS[v.estado] || 'Planejado'; }
  const pk = (v) => Number(v.pacotes) || 0;
  /** descarregado ao vivo: viagem concluída = volume todo; viagem deslacrada e ainda descarregando = só o que já foi bipado (lido do JMS), no horário do deslacre */
  const parcial = (v) => (v.estado !== 4 && v.deslacre && v.desc && v.desc.lido ? Math.min(pk(v), (v.desc.emSacas || 0) + (v.desc.batido || 0)) : 0);
  const recQtd = (v) => (v.estado === 4 ? pk(v) : parcial(v));
  const recQuando = (v) => (v.estado === 4 ? recebidoEm(v) : parcial(v) ? noPlano(v, v.deslacre) : '');

  // ---------- visão diária ----------
  function diario(V, d1, d2) {
    const dias = listaDias(d1, d2), ix = new Map(dias.map((d, i) => [d, i])), n = dias.length;
    const o = { dias, planejado: zeros(n), chegada: zeros(n), deslacrado: zeros(n), recPlano: zeros(n), recAnt: zeros(n), recPost: zeros(n), recTotal: zeros(n) };
    for (const v of V) {
      const q = pk(v), dp = dia(v.plano);
      if (ix.has(dp)) o.planejado[ix.get(dp)] += q;
      const c = dia(chegadaOp(v)); if (ix.has(c)) o.chegada[ix.get(c)] += q;
      const dl = dia(deslacradoDe(v)); if (ix.has(dl)) o.deslacrado[ix.get(dl)] += q;
      const r = dia(recQuando(v)), qr = recQtd(v);
      if (ix.has(r)) { const i = ix.get(r); o.recTotal[i] += qr; if (!dp || dp === r) o.recPlano[i] += qr; else if (dp < r) o.recAnt[i] += qr; else o.recPost[i] += qr; }
    }
    o.acum = {}; for (const k of ['planejado', 'chegada', 'deslacrado', 'recPlano', 'recAnt', 'recPost', 'recTotal']) { let s = 0; o.acum[k] = o[k].map((x) => (s += x)); }
    o.total = {}; for (const k of ['planejado', 'chegada', 'deslacrado', 'recPlano', 'recAnt', 'recPost', 'recTotal']) o.total[k] = o[k].reduce((a, b) => a + b, 0);
    return o;
  }

  // ---------- visão hora a hora (período inteiro somado em 24 horas) ----------
  function horario(V, d1, d2) {
    const o = { planejado: zeros(24), chegada: zeros(24), deslacrado: zeros(24), recPlano: zeros(24), recAnt: zeros(24), recPost: zeros(24), recTotal: zeros(24) };
    let planejadas = 0, noHorario = 0, viagensDeslacre = 0, pacotesDeslacre = 0;
    for (const v of V) {
      const q = pk(v), dp = dia(v.plano);
      if (dentro(dp, d1, d2) && q > 0) { o.planejado[hora(v.plano)] += q; planejadas++; if (v.estado === 4 && chegadaEf(v) && chegadaEf(v) <= v.plano) noHorario++; }
      const c = chegadaOp(v); if (dentro(dia(c), d1, d2)) o.chegada[hora(c)] += q;
      const dl = deslacradoDe(v); if (dentro(dia(dl), d1, d2)) o.deslacrado[hora(dl)] += q;
      const r = recQuando(v), qr = recQtd(v);
      if (dentro(dia(r), d1, d2)) {
        const h = hora(r); o.recTotal[h] += qr;
        if (!dp || dentro(dp, d1, d2)) o.recPlano[h] += qr; else if (dp < d1) o.recAnt[h] += qr; else o.recPost[h] += qr;
        if (pelaDeslacre(v)) { viagensDeslacre++; pacotesDeslacre += q; }
      }
    }
    o.acum = {}; o.total = {};
    for (const k of ['planejado', 'chegada', 'deslacrado', 'recPlano', 'recAnt', 'recPost', 'recTotal']) { let s = 0; o.acum[k] = o[k].map((x) => (s += x)); o.total[k] = s; }
    Object.assign(o, { planejadas, noHorario, viagensDeslacre, pacotesDeslacre });
    return o;
  }

  // ---------- detalhe dos cards: as viagens (por ID) que formam cada número ----------
  function contrib(v, k, d1, d2) {
    const ok = (t) => dentro(dia(t), d1, d2);
    if (k === 'planejado') return ok(v.plano) && pk(v) > 0 ? { q: pk(v), t: v.plano } : null; // planejada ainda sem carga fica fora; volta quando começa a ser carregada
    if (k === 'chegada') { const t = chegadaOp(v); return ok(t) ? { q: pk(v), t } : null; }
    if (k === 'deslacrado') { const t = deslacradoDe(v); return ok(t) ? { q: pk(v), t } : null; }
    if (k === 'recebido') { const t = recQuando(v), q = recQtd(v); return ok(t) && q > 0 ? { q, t } : null; }
    return null;
  }
  const GAPS = { gapPlan: ['chegada', 'planejado'], gapDoca: ['deslacrado', 'chegada'], gapRec: ['recebido', 'chegada'], gapVol: ['recebido', 'planejado'], aderencia: ['recebido', 'planejado'] };
  /** linhas = viagens; card simples: qtd e data considerada; card de GAP: qtd nos dois lados e a diferença */
  function detalhe(V, d1, d2, card) {
    const g = GAPS[card], linhas = [];
    for (const v of V) {
      if (g) { const a = contrib(v, g[0], d1, d2), b = contrib(v, g[1], d1, d2), qa = a ? a.q : 0, qb = b ? b.q : 0; if (a || b) linhas.push({ v, qa, qb, dif: qa - qb, ta: a ? a.t : '', tb: b ? b.t : '' }); }
      else { const c = contrib(v, card, d1, d2); if (c) linhas.push({ v, q: c.q, t: c.t }); }
    }
    linhas.sort((x, y) => ((x.t || x.ta || x.tb || '') < (y.t || y.ta || y.tb || '') ? -1 : 1));
    const total = g ? linhas.reduce((s, x) => s + x.dif, 0) : linhas.reduce((s, x) => s + x.q, 0);
    return { gap: g || null, linhas, total };
  }

  /** os nove números (cards) de uma visão: totais por categoria e as diferenças */
  function cards(t) {
    const P = t.planejado, C = t.chegada, D = t.deslacrado, R = t.recTotal;
    return { planejado: P, chegada: C, deslacrado: D, recebido: R,
      gapPlan: C - P, pctPlan: pct(C, P), gapDoca: D - C, pctDoca: pct(D, C), gapRec: R - C, pctRec: pct(R, C), gapVol: R - P, aderencia: pct(R, P) };
  }

  // ---------- por dia de chegada planejada ----------
  function porDia(V, d1, d2) {
    const dias = listaDias(d1, d2), o = new Map(dias.map((d) => [d, { dia: d, viagensPlan: 0, pacPlan: 0, viagensDentro: 0, pacDentro: 0, viagensFora: 0, pacFora: 0, pacRecebido: 0, viagensRecebidas: 0 }]));
    for (const v of V) {
      const q = pk(v), dp = dia(v.plano), r = dia(recebidoEm(v));
      if (o.has(dp) && q > 0) { const x = o.get(dp); x.viagensPlan++; x.pacPlan += q; if (r === dp) { x.viagensDentro++; x.pacDentro += q; } }
      if (o.has(r)) { const x = o.get(r); x.viagensRecebidas++; x.pacRecebido += q; if (dp !== r) { x.viagensFora++; x.pacFora += q; } }
    }
    return dias.map((d) => { const x = o.get(d); x.pct = pct(x.pacDentro, x.pacPlan); x.saldo = x.pacRecebido - x.pacPlan; return x; });
  }

  // ---------- por origem (período da visão hora a hora) ----------
  function porOrigem(V, d1, d2) {
    const m = new Map(); const get = (k) => { let x = m.get(k); if (!x) m.set(k, (x = { origem: k, viagensPlan: 0, pacPlan: 0, viagensReal: 0, pacReal: 0, pacDeslacre: 0, sacas: 0, emSacas: 0, batido: 0, lidas: 0, chegaram: 0 })); return x; };
    for (const v of V) {
      const o = v.origem || '—', dp = dia(v.plano), r = recebidoEm(v), chegouNoPeriodo = dentro(dia(chegadaOp(v)), d1, d2) && (v.estado === 4 || !!v.deslacre);
      if (dentro(dp, d1, d2) && pk(v) > 0) {
        const x = get(o); x.viagensPlan++; x.pacPlan += pk(v);
        if (v.estado === 4 && r) { x.viagensReal++; x.pacReal += pk(v); if (pelaDeslacre(v)) x.pacDeslacre += pk(v); }
      } else if (dentro(dia(r), d1, d2)) get(o);
      if (chegouNoPeriodo) { const x = get(o); x.chegaram++; if (v.desc && v.desc.lido) { x.lidas++; x.sacas += v.desc.sacas; x.emSacas += v.desc.emSacas; x.batido += v.desc.batido; } }
    }
    return Array.from(m.values()).sort((a, b) => b.pacPlan - a.pacPlan || b.pacReal - a.pacReal || (a.origem < b.origem ? -1 : 1)).map((x) => Object.assign(x, { pct: pct(x.pacReal, x.pacPlan) }));
  }

  // ---------- lista por viagem ----------
  function temDataNoPeriodo(v, d1, d2) { return [v.plano, v.chegada, v.deslacre, recebidoEm(v)].some((s) => dentro(dia(s), d1, d2)); }
  function porViagem(V, d1, d2) {
    return V.filter((v) => temDataNoPeriodo(v, d1, d2)).map((v) => ({ v, status: statusDe(v) }))
      .sort((a, b) => ORDEM.indexOf(a.status) - ORDEM.indexOf(b.status) || (a.v.plano < b.v.plano ? -1 : a.v.plano > b.v.plano ? 1 : 0));
  }
  /** desvio em horas: realizado menos planejado (concluídas) */
  const desvioH = (v) => (v.estado === 4 && v.plano && chegadaEf(v) ? (tms(chegadaEf(v)) - tms(v.plano)) / 3600000 : null);

  // ---------- grupos de embarque e bases de entrega ----------
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
  /** chave de comparação da base de entrega: o plano de docas escreve 'VAG', 'DC GVR 001', 'F TRC'; o JMS escreve 'VAG -MG', 'GVR -MG', 'F TRC-MG' */
  const chave = (s) => norm(s).replace(/\s*-\s*/g, '-').replace(/-MG$/, '').replace(/^(DC|F)\s+/, '').replace(/\s*001$/, '').trim();
  function mapaGrupos(lista) {
    const base = new Map(), grupos = [];
    for (const x of lista || []) { const k = chave(x.b); if (!base.has(k)) base.set(k, { g: x.g, s: x.s, b: x.b }); if (!grupos.includes(x.g)) grupos.push(x.g); }
    return { base, grupos };
  }
  const FLUXO_SCSC = ['MG CHV'];
  const fluxoDe = (g) => (g === 'Sem grupo de embarque' ? 'Sem grupo' : FLUXO_SCSC.includes(g) ? 'SC-SC' : 'SC-DC');

  /** tipo de veículo pelo acumulado do grupo: VUC até 3.000; TK até 8.500; TKA até 15.000; CAR até 20.000; acima, cada 20.000 fecha uma carreta */
  function veiculo(n) {
    n = Math.round(n); if (n <= 0) return '';
    const f = (x) => (x <= 3000 ? 'VUC' : x <= 8500 ? 'TK' : x <= 15000 ? 'TKA' : 'CAR');
    if (n <= 20000) return f(n);
    const c = Math.floor(n / 20000), r = n - c * 20000;
    return c + ' CAR' + (r > 0 ? ' + ' + f(r) : '');
  }

  /** reparte o volume de uma viagem pelas bases de entrega: leitura real da descarga quando existe, senão pelo peso de cada base */
  function partilha(v, pesos) {
    const q = pk(v); if (q <= 0) return null;
    const src = v.desc && v.desc.lido && v.desc.destinos && Object.keys(v.desc.destinos).length ? v.desc.destinos : pesos;
    if (!src) return null;
    const ks = Object.keys(src), tot = ks.reduce((s, k) => s + src[k], 0); if (!tot) return null;
    const bruto = ks.map((k) => [k, (src[k] / tot) * q]), base = bruto.map(([k, x]) => [k, Math.floor(x), x - Math.floor(x)]);
    let sobra = q - base.reduce((s, x) => s + x[1], 0);
    base.sort((a, b) => b[2] - a[2]); for (let i = 0; sobra > 0 && i < base.length; i++, sobra--) base[i][1]++;
    return base.filter((x) => x[1] > 0).map((x) => [x[0], x[1]]);
  }
  /** pesos por base de entrega: soma das descargas já lidas (curva real de destino) */
  function pesosDeDestino(V) {
    const p = {}; let n = 0;
    for (const v of V) if (v.desc && v.desc.lido && v.desc.destinos) for (const k of Object.keys(v.desc.destinos)) { p[k] = (p[k] || 0) + v.desc.destinos[k]; n += v.desc.destinos[k]; }
    return n ? p : null;
  }

  const CURVAS = { 'Realizado': (v) => recebidoEm(v), 'Planejado': (v) => v.plano || '', 'Chegada ao centro': (v) => chegadaOp(v), 'Deslacrado': (v) => deslacradoDe(v) };
  /** tabelas "por grupo de embarque" e "por base de entrega" */
  function porGrupo(V, cfg) {
    const { d1, d2, curva = 'Realizado', fluxo = '', grupo = '', baseSel = '', ids = null, mapa, pesos } = cfg;
    const quando = CURVAS[curva] || CURVAS.Realizado, M = mapa || mapaGrupos([]);
    const G = new Map(), B = new Map(); const SEM = 'Sem grupo de embarque';
    let semPeso = 0;
    for (const v of V) {
      if (ids && !ids.has(v.id)) continue;
      const t = quando(v); if (!dentro(dia(t), d1, d2)) continue;
      const parte = partilha(v, pesos); if (!parte) { if (pk(v) > 0) semPeso += pk(v); continue; }
      const h = hora(t);
      for (const [b, q] of parte) {
        const m = M.base.get(chave(b)), g = m ? m.g : SEM;
        if (grupo && g !== grupo) continue; if (baseSel && chave(b) !== chave(baseSel)) continue;
        if (fluxo && fluxoDe(g) !== fluxo) continue;
        let gg = G.get(g); if (!gg) G.set(g, (gg = { nome: g, fluxo: fluxoDe(g), horas: zeros(24), total: 0 })); gg.horas[h] += q; gg.total += q;
        const bshow = m ? m.b : b, kb = g + '|' + (m ? m.s + '|' + chave(m.b) : chave(b)); let bb = B.get(kb); if (!bb) B.set(kb, (bb = { grupo: g, seg: m ? m.s : '', base: bshow, horas: zeros(24), total: 0 })); bb.horas[h] += q; bb.total += q;
      }
    }
    const acumula = (a) => { let s = 0; return a.map((x) => (s += x)); };
    const grupos = Array.from(G.values()).sort((a, b) => b.total - a.total).map((g) => Object.assign(g, { acum: acumula(g.horas) }));
    for (const g of grupos) g.veic = g.acum.map((x) => veiculo(x)), g.veicTotal = veiculo(g.total);
    const tot = grupos.reduce((s, g) => s + g.total, 0), horas = zeros(24); for (const g of grupos) g.horas.forEach((x, i) => (horas[i] += x));
    for (const g of grupos) g.parte = pct(g.total, tot);
    const fluxos = {}; for (const f of ['SC-SC', 'SC-DC', 'Sem grupo']) { const hs = zeros(24); let t = 0; for (const g of grupos) if (g.fluxo === f) { g.horas.forEach((x, i) => (hs[i] += x)); t += g.total; } fluxos[f] = { total: t, parte: pct(t, tot), horas: hs }; }
    // bases por grupo; no "sem grupo" as unidades pequenas de MG e as de fora de MG ficam somadas
    const basesDe = (g) => {
      let l = Array.from(B.values()).filter((b) => b.grupo === g.nome);
      if (g.nome === SEM) {
        const grandes = l.filter((b) => /-\s*MG$/i.test(b.base.trim()) && b.total >= 40), pequenas = l.filter((b) => /-\s*MG$/i.test(b.base.trim()) && b.total < 40), fora = l.filter((b) => !/-\s*MG$/i.test(b.base.trim()));
        const soma = (arr, nome) => arr.length ? { grupo: g.nome, seg: '', base: nome + ' (' + arr.length + ')', horas: arr.reduce((h, b) => h.map((x, i) => x + b.horas[i]), zeros(24)), total: arr.reduce((s, b) => s + b.total, 0) } : null;
        return [soma(fora, 'Demais unidades fora de MG'), soma(pequenas, 'Demais unidades em MG')].filter(Boolean).concat(grandes.sort((a, b) => b.total - a.total));
      }
      return l.sort((a, b) => (a.seg < b.seg ? -1 : a.seg > b.seg ? 1 : b.total - a.total));
    };
    for (const g of grupos) g.bases = basesDe(g);
    return { grupos, total: tot, horas, acum: acumula(horas), fluxos, semPeso };
  }

  /** IDs digitados/colados: separa por vírgula, espaço ou quebra de linha */
  function lerIds(txt) { const s = new Set(String(txt || '').toUpperCase().split(/[\s,;]+/).filter((x) => x.length >= 8)); return s.size ? s : null; }

  const API = { ESTADOS, ORDEM, dia, hora, tms, somaDias, listaDias, dentro, chegadaEf, chegadaOp, pelaDeslacre, deslacradoDe, recebidoEm, statusDe, diario, horario, detalhe, cards, porDia, porOrigem, porViagem, desvioH, temDataNoPeriodo, mapaGrupos, fluxoDe, veiculo, partilha, pesosDeDestino, porGrupo, lerIds, CURVAS, norm, chave };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.RWCORE = API;
})(typeof self !== 'undefined' ? self : this);
