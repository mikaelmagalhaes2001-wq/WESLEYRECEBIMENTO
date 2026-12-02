'use strict';
/* Token informado manualmente. "Lembrar" guarda só neste navegador (localStorage). Sem "lembrar", o token some ao fechar a aba. */
(function () {
  const $ = (id) => document.getElementById(id), K = 'rwToken';
  const inp = $('rwTokenIn'), lem = $('rwLembrar');
  let salvo = ''; try { salvo = localStorage.getItem(K) || ''; } catch (_) {}
  if (salvo) { inp.value = salvo; lem.checked = true; }
  $('rwVer').onclick = () => { const v = inp.type === 'password'; inp.type = v ? 'text' : 'password'; $('rwVer').textContent = v ? 'Ocultar' : 'Mostrar'; };
  const guardar = () => { try { if (lem.checked && inp.value.trim()) localStorage.setItem(K, inp.value.trim()); else localStorage.removeItem(K); } catch (_) {} };
  const px = $('rwProxy'); try { px.value = localStorage.getItem('rwProxy') || ''; } catch (_) {}
  px.addEventListener('change', () => { try { localStorage.setItem('rwProxy', px.value.trim()); } catch (_) {} });
  lem.onchange = guardar;
  $('rwConectar').onclick = () => { guardar(); $('rwLer').click(); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('rwConectar').click(); });
})();
