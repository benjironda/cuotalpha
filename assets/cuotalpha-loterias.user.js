// ==UserScript==
// @name         CuotAlpha → Loterías
// @namespace    https://cuotalpha.com/
// @version      2.0.0
// @description  Marca en «Apostar La Quiniela» los boletos copiados en la página de CuotAlpha, uno tras otro. Nunca pulsa «CONFIRMA» ni paga.
// @match        https://juegos.loteriasyapuestas.es/*
// @updateURL    https://cuotalpha.com/assets/cuotalpha-loterias.user.js
// @downloadURL  https://cuotalpha.com/assets/cuotalpha-loterias.user.js
// @noframes
// @grant        none
// @run-at       document-idle
// ==/UserScript==
/* Marcador automático (Tampermonkey). Misma forma de marcar que el marcador de la barra (lae_bm.js), y además:
   - se abre solo en la página de la Quiniela y marca el siguiente boleto pendiente;
   - si pulsas «CONFIRMA…» y la web recarga o deja el boleto vacío, marca el siguiente;
   - si recargas sin haber confirmado, vuelve a marcar el mismo;
   - comprueba casilla por casilla y el importe antes de decirte que confirmes.
   Nunca pulsa «CONFIRMA» ni toca el pago. */
(function () {
  'use strict';
  var VER = '2.0.0';
  var W = window, D = document;
  if (W.__caAuto) return;
  W.__caAuto = VER;
  var K = 'cuotalpha_lae2';          // {plan, hechos:[bool], actual:int|null, conf:ms|null, url, t}
  var VERDE = '#1D7A4E', ROJO = '#B0463A', OCRE = '#9C7629', OSCURO = '#0E5B43';
  var busy = false, vista = false, avisoVisto = 0;

  // ---------- utilidades ----------
  function q(s, r) { return (r || D).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || D).querySelectorAll(s)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function vis(e) { return !!(e && e.offsetParent !== null); }
  function eur(x) { return x.toFixed(2).replace('.', ',') + ' €'; }
  function S() { try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) { return null; } }
  function setS(v) { try { if (v) localStorage.setItem(K, JSON.stringify(v)); else localStorage.removeItem(K); } catch (e) {} }
  function decode(txt) {
    var m = String(txt || '').replace(/\s+/g, '').match(/CA1\.([A-Za-z0-9_-]+)/);
    if (!m) throw new Error('Eso no es un código de CuotAlpha (empieza por CA1.).');
    var b = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    var p = JSON.parse(atob(b));
    if (!p || !p.k || !p.k.length || !p.k.every(function (o) { return o.b && o.p && o.n; })) throw new Error('El código está incompleto. Cópialo otra vez.');
    return p;
  }
  function pendientes(s) { return s.hechos.filter(function (h) { return !h; }).length; }
  function costeTotal(plan) { return plan.k.reduce(function (a, o) { return a + o.n * 0.75; }, 0); }

  // ---------- la web de Loterías (mismos selectores que el marcador de la barra) ----------
  function enBoleto() { return !!q('li.boton-tipo-sencilla-multiple button') && !!q('.boleto-botones'); }
  function jornadaWeb() { var m = (q('main') || D.body).innerText.match(/Jornada\s*(\d+)/i); return m ? +m[1] : null; }
  function boletoVacio() { return qa('ul.pronostico-normal button.seleccionado').length === 0; }
  async function modales() {
    var ws = qa('.remodal-wrapper').filter(function (x) { return getComputedStyle(x).display !== 'none' && !x.getAttribute('data-caq'); });
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i], b = q('#cambiarTipoJuegoSi, #pasarAMultipleAviso', w);
      if (!b) continue; // otros avisos no se tocan
      w.setAttribute('data-caq', '1');
      if (/remodal-is-opening/.test(w.className)) await sleep(500);
      b.click(); await sleep(500);
      try { var inst = W.jQuery && W.jQuery(q('.remodal', w)).remodal(); if (inst && inst.getState() !== 'closed') inst.close(); } catch (e) {}
      await sleep(350);
      if (getComputedStyle(w).display !== 'none') { w.style.display = 'none'; qa('.remodal-overlay').forEach(function (o) { o.style.display = 'none'; }); D.documentElement.classList.remove('remodal-is-locked'); D.body.classList.remove('remodal-is-locked'); }
    }
    qa('.remodal-wrapper[data-caq]').forEach(function (w) { if (!/remodal-is-opening|remodal-is-opened/.test(w.className)) { w.removeAttribute('data-caq'); w.style.display = ''; } });
  }
  async function limpiar(w) {
    if (!w) return;
    var sel = qa('ul.pronostico-normal button.seleccionado', w).concat(qa('.pleno-15 ul.pronostico-normal button.seleccionado', w));
    for (var i = sel.length - 1; i >= 0; i--) { if (sel[i].classList.contains('seleccionado')) { sel[i].click(); await sleep(20); } }
    await modales();
    var cs = qa('.contenedor-condicionada-columna button.seleccionado');
    for (var j = 0; j < cs.length; j++) { cs[j].click(); await sleep(20); }
  }
  async function pestana(t) {
    var li = q('li.boton-tipo-' + (t === 'c' ? 'condicionada' : 'sencilla-multiple')), b = li && li.querySelector('button');
    if (!b) throw new Error('No encuentro las pestañas del boleto. ¿Estás en «Apostar La Quiniela»?');
    if (b.classList.contains('tipo-seleccionado')) return;
    var act = q('.boton-tipo-juego.tipo-seleccionado'), li2 = act && act.parentElement, cls = li2 ? (/condicionada/.test(li2.className) ? 'condicionada' : /reducida/.test(li2.className) ? 'reducida' : 'sencillaMultiple') : null;
    if (cls) await limpiar(q('.boleto-botones.boleto-' + cls));
    b.click(); await sleep(600); await modales(); await sleep(300);
    if (!b.classList.contains('tipo-seleccionado')) { var si = D.getElementById('cambiarTipoJuegoSi'); if (si) { si.click(); await sleep(600); await modales(); } }
    if (!b.classList.contains('tipo-seleccionado')) throw new Error('No se pudo cambiar a la pestaña «' + (t === 'c' ? 'Condicionada' : 'Sencilla o múltiple') + '».');
  }
  async function pon(b, on) {
    if (!b) throw new Error('Falta una casilla en la web (puede haber cambiado su diseño).');
    if (b.classList.contains('seleccionado') !== on) { b.click(); await sleep(30); await modales(); }
  }
  function total() {
    var els = qa('.bloque-total, .total-compra, .modulo-total-compra, .total-movil').filter(function (e) { return /\d/.test(e.textContent); });
    var e = els.filter(vis)[0] || els[0]; if (!e) return null;
    var m = e.textContent.replace(/\s+/g, '').match(/([\d.]+,\d{2})/); return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null;
  }
  function marcados(ul) { return qa('button.seleccionado', ul).map(function (b) { return b.value || b.getAttribute('value') || ''; }).sort().join(''); }
  function esperado(str, extra) { return (String(str).split('').concat(extra || [])).sort().join(''); }
  // Marca el boleto k del plan y lo comprueba casilla por casilla.
  async function marcar(plan, k) {
    var o = plan.k[k], t = plan.t, malas = [];
    await pestana(t);
    var w = q('.boleto-botones.boleto-' + (t === 'c' ? 'condicionada' : 'sencillaMultiple'));
    if (!w) throw new Error('No encuentro el boleto en la web.');
    await limpiar(w);
    for (var bi = 0; bi < o.b.length; bi++) {
      var blk = q('.item-bloque.bloque-' + (bi + 1), w); if (!blk) throw new Error('No encuentro el bloque ' + (bi + 1) + '.');
      var uls = qa('ul.pronostico-normal', blk); if (uls.length < 14) throw new Error('El bloque ' + (bi + 1) + ' no tiene 14 partidos.');
      for (var i = 0; i < 14; i++) for (var s = 0; s < o.b[bi][i].length; s++) await pon(q('button[value="' + o.b[bi][i][s] + '"]', uls[i]), true);
      if (t === 'c' && o.c) for (var c = 0; c < o.c.length; c++) await pon(q('button[value="C"]', uls[o.c[c] - 1]), true);
    }
    var pl = qa('ul.pronostico-normal', q(t === 'c' ? '#condicionadaPleno15' : '#sencillaMultiplepleno15'));
    if (pl.length < 2) throw new Error('No encuentro el pleno al 15.');
    for (var side = 0; side < 2; side++) for (var g = 0; g < o.p[side].length; g++) await pon(q('button[value="' + o.p[side][g] + '"]', pl[side]), true);
    if (t === 'c') for (var kk = 0, keys = [['v', 'variantes'], ['x', 'equis'], ['d', 'doses']]; kk < 3; kk++) {
      var vals = o[keys[kk][0]] || [];
      for (var vv = 0; vv < vals.length; vv++) await pon(q('#' + keys[kk][1] + ' button[data-index="' + vals[vv] + '"]'), true);
    }
    await sleep(700);
    // Comprobación: lo que la web tiene marcado es exactamente lo del plan.
    for (bi = 0; bi < o.b.length; bi++) {
      var ul2 = qa('ul.pronostico-normal', q('.item-bloque.bloque-' + (bi + 1), w));
      for (i = 0; i < 14; i++) {
        var ext = (t === 'c' && o.c && o.c.indexOf(i + 1) >= 0) ? ['C'] : [];
        if (marcados(ul2[i]) !== esperado(o.b[bi][i], ext)) malas.push((o.b.length > 1 ? 'bloque ' + (bi + 1) + ', ' : '') + 'partido ' + (i + 1));
      }
    }
    for (side = 0; side < 2; side++) if (marcados(pl[side]) !== esperado(o.p[side])) malas.push('pleno al 15');
    return { total: total(), esperado: Math.round(o.n * 75) / 100, malas: malas };
  }
  function botonConfirma() {
    return qa('button, a, input[type=submit], input[type=button]').filter(function (b) { return vis(b) && !caja.contains(b) && /confirma/i.test(b.textContent || b.value || ''); })[0] || null;
  }

  // ---------- ventana ----------
  function el(tag, css, txt) { var e = D.createElement(tag); if (css) e.setAttribute('style', css); if (txt != null) e.textContent = txt; return e; }
  var BTN = 'border:0;border-radius:8px;padding:8px 12px;font:600 14px system-ui,sans-serif;cursor:pointer;';
  var caja = el('div', 'position:fixed;z-index:2147483647;left:8px;right:8px;top:8px;max-width:460px;margin:0 auto;background:#fff;color:#14231d;border:2px solid ' + OSCURO + ';border-radius:12px;padding:10px 12px;font:14px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.25)');
  caja.setAttribute('data-cuotalpha', VER);
  var cab = el('div', 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px');
  var tit = el('b', '', 'CuotAlpha → Loterías');
  var bMin = el('button', 'border:0;background:none;font-size:20px;line-height:1;cursor:pointer;padding:0 6px', '–');
  bMin.title = 'Minimizar';
  cab.appendChild(tit); cab.appendChild(bMin);
  var cuerpo = el('div');
  var est = el('div', 'margin-bottom:8px;white-space:pre-line');
  var fichas = el('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px');
  var zonaCod = el('div');
  var txt = el('textarea', 'width:100%;box-sizing:border-box;font:12px monospace;border:1px solid #bbb;border-radius:8px;padding:6px');
  txt.rows = 3; txt.placeholder = 'Pega aquí el «Código para Loterías» de la página (CA1.…)';
  var filaCod = el('div', 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap');
  var bPegar = el('button', BTN + 'background:' + OSCURO + ';color:#fff', 'Pegar y marcar');
  var bMarcar = el('button', BTN + 'background:#e8efe9;color:' + OSCURO, 'Marcar lo pegado');
  filaCod.appendChild(bPegar); filaCod.appendChild(bMarcar);
  zonaCod.appendChild(txt); zonaCod.appendChild(filaCod);
  var filaAcc = el('div', 'display:flex;gap:8px;flex-wrap:wrap');
  var bOtra = el('button', BTN + 'background:#e8efe9;color:' + OSCURO, 'Volver a marcar');
  var bSig = el('button', BTN + 'background:#eef0ef;color:#3d4a44;font-weight:500', 'Ya lo confirmé: siguiente');
  var bFin = el('button', BTN + 'background:#f3e3e0;color:' + ROJO + ';font-weight:500', 'Terminar');
  filaAcc.appendChild(bOtra); filaAcc.appendChild(bSig); filaAcc.appendChild(bFin);
  var pie = el('div', 'font-size:11.5px;color:#5a6b63;margin-top:8px', 'Solo marca casillas: revisa el boleto y pulsa tú «CONFIRMA TU APUESTA». No es una herramienta oficial de Loterías. v' + VER);
  cuerpo.appendChild(est); cuerpo.appendChild(fichas); cuerpo.appendChild(zonaCod); cuerpo.appendChild(filaAcc); cuerpo.appendChild(pie);
  caja.appendChild(cab); caja.appendChild(cuerpo);
  var pastilla = el('button', 'position:fixed;z-index:2147483647;left:50%;transform:translateX(-50%);bottom:14px;' + BTN + 'background:' + OSCURO + ';color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:92%');

  function abrir() { if (!caja.isConnected) D.body.appendChild(caja); cuerpo.style.display = ''; bMin.textContent = '–'; quitarPastilla(); }
  function cerrar() { if (caja.isConnected) caja.remove(); }
  function quitarPastilla() { if (pastilla.isConnected) pastilla.remove(); }
  function estado(t, color) { est.textContent = t; est.style.color = color || 'inherit'; }
  function pintar() {
    var s = S();
    fichas.textContent = '';
    var hay = !!(s && s.plan);
    zonaCod.style.display = hay ? 'none' : '';
    filaAcc.style.display = hay ? '' : 'none';
    bSig.style.display = hay && s.actual != null ? '' : 'none';
    bOtra.style.display = hay && s.actual != null ? '' : 'none';
    if (!hay) return;
    s.plan.k.forEach(function (o, i) {
      var hecho = s.hechos[i], act = s.actual === i;
      var f = el('button', BTN + 'padding:6px 10px;min-width:40px;background:' + (hecho ? VERDE : act ? OCRE : '#e6e9e7') + ';color:' + (hecho || act ? '#fff' : '#14231d'), (hecho ? '✓ ' : '') + (i + 1));
      f.title = 'Boleto ' + (i + 1) + ' (' + o.n + ' apuestas)';
      f.onclick = function () {
        var s2 = S(); if (!s2 || busy) return;
        if (s2.hechos[i] && avisoVisto !== i + 1) { avisoVisto = i + 1; estado('El boleto ' + (i + 1) + ' ya está confirmado. Si de verdad quieres marcarlo otra vez, vuelve a tocar su número.', OCRE); return; }
        avisoVisto = 0; s2.hechos[i] = false; setS(s2); run(i);
      };
      fichas.appendChild(f);
    });
  }
  function pastillaSiHace() {
    var s = S();
    if (!s || !s.plan || !s.url) { quitarPastilla(); return; }
    var pend = pendientes(s) - (s.conf && s.actual != null && !s.hechos[s.actual] ? 1 : 0);
    if (pend <= 0) { quitarPastilla(); return; }
    pastilla.textContent = 'CuotAlpha: ' + (s.actual != null && !s.conf ? 'boleto ' + (s.actual + 1) + ' sin confirmar' : 'quedan ' + pend + ' de ' + s.plan.k.length + ' boletos') + ' · Ir a la Quiniela';
    if (!pastilla.isConnected) D.body.appendChild(pastilla);
  }
  pastilla.onclick = function () { var s = S(); if (s && s.url) location.href = s.url; };
  bMin.onclick = function () { var oc = cuerpo.style.display === 'none'; cuerpo.style.display = oc ? '' : 'none'; bMin.textContent = oc ? '–' : '+'; };

  // ---------- flujo ----------
  function empezar(code) {
    var plan;
    try { plan = decode(code); } catch (e) { estado(e.message, ROJO); return; }
    var hechos = plan.k.map(function () { return false; });
    setS({ plan: plan, hechos: hechos, actual: null, conf: null, url: location.href, t: Date.now() });
    txt.value = '';
    pintar(); run(0);
  }
  async function run(i, nota) {
    if (busy) return;
    var s = S(); if (!s || !s.plan) return;
    var n = s.plan.k.length, jw = jornadaWeb();
    if (s.plan.j && jw && s.plan.j !== jw) { estado('Este código es de la jornada ' + s.plan.j + ' y la web está en la ' + jw + '. No marco nada. Si te has equivocado de código, pulsa «Terminar» y pega el bueno.', ROJO); pintar(); return; }
    busy = true;
    if (s.conf && s.actual != null && s.actual !== i) s.hechos[s.actual] = true; // el que ya se confirmó no vuelve a quedar pendiente
    s.actual = i; s.conf = null; s.url = location.href; s.t = Date.now(); setS(s); pintar();
    estado((nota ? nota + '\n' : '') + 'Marcando el boleto ' + (i + 1) + ' de ' + n + '…');
    try {
      var r = await marcar(s.plan, i);
      var okT = r.total != null && Math.abs(r.total - r.esperado) < 0.005, okC = !r.malas.length;
      var msg = (nota ? nota + '\n' : '') + 'Boleto ' + (i + 1) + ' de ' + n + ' marcado (' + s.plan.k[i].n + ' apuestas, ' + eur(r.esperado) + ').\n';
      if (okT && okC) {
        msg += '✔ Casillas e importe coinciden. Revisa y pulsa «CONFIRMA TU APUESTA».' + (i + 1 < n ? ' Después marco el ' + (i + 2) + ' yo solo.' : ' Es el último.');
        estado(msg, VERDE);
        var bc = botonConfirma(); if (bc) try { bc.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      } else {
        if (!okC) msg += '✖ No cuadra: ' + r.malas.join(', ') + '. ';
        if (!okT) msg += '✖ La web marca ' + (r.total == null ? '¿?' : eur(r.total)) + ' y el boleto es de ' + eur(r.esperado) + '. ';
        estado(msg + 'No confirmes: toca «Volver a marcar» o márcalo a mano.', ROJO);
      }
    } catch (e) { estado('No se pudo marcar el boleto ' + (i + 1) + ': ' + e.message, ROJO); }
    busy = false; pintar();
  }
  function fin(s) {
    setS(null); pintar();
    estado('✔ Hechos los ' + s.plan.k.length + ' boletos (' + eur(costeTotal(s.plan)) + '). Comprueba en «Mis apuestas» que están todos.', VERDE);
  }
  // Decide qué hacer al ver el boleto: siguiente pendiente, repetir el que no se confirmó o nada.
  function auto() {
    var s = S();
    if (!s || !s.plan) { pintar(); estado('Copia el «Código para Loterías» en la página de CuotAlpha y pégalo aquí.'); return; }
    if (Date.now() - (s.t || 0) > 3 * 864e5) { setS(null); pintar(); estado('El código guardado era de hace días y lo he quitado. Pega el de esta semana.', OCRE); return; }
    var nota = '';
    if (s.actual != null) {
      if (s.conf) { s.hechos[s.actual] = true; nota = 'Doy por confirmado el boleto ' + (s.actual + 1) + '. Si no llegó a confirmarse, toca su número para marcarlo otra vez.'; s.actual = null; s.conf = null; setS(s); }
      else return run(s.actual, 'El boleto ' + (s.actual + 1) + ' no llegó a confirmarse: lo vuelvo a marcar.');
    }
    var nx = s.hechos.indexOf(false);
    if (nx < 0) return fin(s);
    run(nx, nota);
  }

  bPegar.onclick = function () {
    if (txt.value.trim()) return empezar(txt.value);
    if (!navigator.clipboard || !navigator.clipboard.readText) { estado('Este navegador no me deja leer lo copiado: mantén pulsado el recuadro, pega y toca «Marcar lo pegado».', OCRE); txt.focus(); return; }
    navigator.clipboard.readText().then(empezar, function () { estado('No he podido leer lo copiado: mantén pulsado el recuadro, pega y toca «Marcar lo pegado».', OCRE); txt.focus(); });
  };
  bMarcar.onclick = function () { empezar(txt.value); };
  bSig.onclick = function () { var s = S(); if (!s || s.actual == null || busy) return; s.hechos[s.actual] = true; s.actual = null; s.conf = null; setS(s); var nx = s.hechos.indexOf(false); if (nx < 0) fin(s); else run(nx); };
  bOtra.onclick = function () { var s = S(); if (s && s.actual != null) run(s.actual); };
  bFin.onclick = function () { setS(null); pintar(); estado('Apuesta quitada del marcador. Pega otro código cuando quieras.'); };

  // «CONFIRMA…» pulsado por ti (nunca por el marcador): se apunta para pasar al siguiente boleto.
  D.addEventListener('click', function (e) {
    if (!e.isTrusted || busy) return;
    var b = e.target && e.target.closest && e.target.closest('button, a, input[type=submit], input[type=button]');
    if (!b || caja.contains(b) || b === pastilla) return;
    if (!/confirma/i.test(b.textContent || b.value || '')) return;
    var s = S(); if (!s || !s.plan || s.actual == null) return;
    s.conf = Date.now(); setS(s);
    estado('Has pulsado «' + (b.textContent || b.value).replace(/\s+/g, ' ').trim() + '». Cuando la web lo confirme, marco el siguiente. Si no pasa nada, toca «Ya lo confirmé: siguiente».', OCRE);
  }, true);

  // Vigila la página: abre la ventana al llegar al boleto y sigue tras confirmar sin recargar.
  function tick() {
    var eb = enBoleto();
    if (eb && !vista) { vista = true; abrir(); auto(); return; }
    if (!eb && vista) { vista = false; cerrar(); }
    if (!eb) { pastillaSiHace(); return; }
    if (busy) return;
    var s = S();
    if (s && s.plan && s.actual != null && s.conf && Date.now() - s.conf > 1500 && boletoVacio()) auto();
  }
  tick();
  setInterval(tick, 1000);
})();
