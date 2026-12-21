// Poligono di prova (piano 11, fase B) nel browser, su computer, telefono e telefono in orizzontale.
//   1. Apertura dal menu («Apri il poligono»): classe sbx, «∞» al posto del gasolio, niente «Pompe», nessun costo nei
//      pannelli, Ricerca con «tutte le ricerche sono già fatte».
//   2. Produzione istantanea di 5 mezzi, costruzione senza geniere, due bombardieri strategici di fila.
//   3. Scheda «Nemici»: progetto pronto, parti scelte a mano, quantità 10, grado Asso, edifici; piazzamento con clic
//      ripetuti sul computer (Esc e clic destro chiudono) e con mirino ✓/✕ sul telefono; avviso della nebbia di guerra.
//   4. Comportamenti «Fermi», «Difendono», «Attaccano» con il risultato nel motore; «Togli i nemici» e «Togli i miei».
//   5. Interruttori: base invincibile, Macchina di Villo e livello, meteo, notte, nebbia di guerra.
//   6. Misure: righe dei due lati, valori che crescono in battaglia, «Azzera».
//   7. Ricarica di un poligono salvato (snapshot di claude.ai).
//   8. Uscita da Menu con conferma, poi una schermaglia normale senza nulla del poligono.
// Sempre: nessuno scorrimento orizzontale sul telefono, nessun errore JavaScript né di console.
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/poligono.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { openMenu } from './layoutb.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const SNAP = 'wz.e2e.poly.snap';

// Prima del gioco: finto «window.claude.hot» per salvare e riprendere la partita come nell'anteprima di claude.ai.
function initScript(snapKey) {
  let data = {};
  try { data = JSON.parse(sessionStorage.getItem(snapKey) || '{}'); } catch (e) { data = {}; }
  window.claude = { hot: { data, snapshot(fn) { window.__snapFn = fn; } } };
}

// Strumenti dentro la pagina.
function installHelpers() {
  const W = window.__wz, E = W.engine, T = E.TILE, cv = document.getElementById('view');
  const center = (x, y) => { W.cam.x = x - cv.clientWidth / W.cam.z / 2; W.cam.y = y - cv.clientHeight / W.cam.z / 2; };
  window.__pg = {
    center,
    scr(wx, wy) {
      const r = cv.getBoundingClientRect();
      const x = r.left + (wx - W.cam.x) * W.cam.z, y = r.top + (wy - W.cam.y) * W.cam.z;
      const el = document.elementFromPoint(x, y);
      return { x, y, onMap: el === cv, under: el ? (el.id || el.className || el.tagName) : null };
    },
    run(secs, until) { for (let i = 0; i < secs / 0.05; i++) { if (until && until()) return true; E.step(0.05); } return until ? !!until() : true; },
    // Casella percorribile e libera più vicina a (tx, ty), in pixel del centro.
    free(tx, ty) {
      for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = tx + dx, y = ty + dy; if (x < 0 || y < 0 || x >= E.MW || y >= E.MH) continue;
        if (E.passable(x, y, false) && !E.occ[x + y * E.MW]) return [(x + 0.5) * T, (y + 0.5) * T];
      }
      return null;
    },
    spot(type, cx, cy) {
      for (let r = 0; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (E.canPlace(0, type, cx + dx, cy + dy)) return [cx + dx, cy + dy];
      return null;
    },
    units: (o, f = () => true) => E.S.ents.filter(e => !e.dead && e.kind === 'unit' && e.owner === o && f(e)),
    structs: (o, t) => E.S.ents.filter(e => !e.dead && e.kind === 'struct' && e.owner === o && (!t || e.type === t)),
    sum: (o, f) => Object.values(E.S.sandbox.stats[o]).reduce((a, r) => a + r[f], 0),
    toasts: () => [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent.trim()),
    clearToasts: () => { for (const el of document.querySelectorAll('#toasts > *')) el.remove(); },
    shown(el) {
      if (!el || el.hidden) return false;
      for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false;
      const b = el.getBoundingClientRect();
      return getComputedStyle(el).visibility !== 'hidden' && b.width > 0 && b.height > 0;
    },
    frame: () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  };
}

async function press(page, touch, sel, force = false) {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  if (touch) await l.tap({ force }); else await l.click({ force });
  await page.waitForTimeout(140);
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const isLb = page => ev(page, () => document.documentElement.classList.contains('lb'));
const hScroll = page => ev(page, () => document.documentElement.scrollWidth > window.innerWidth + 0.5);

// Apre una scheda del pannello (computer) o il suo cassetto (telefono), senza richiuderla se è già aperta.
async function openTab(page, touch, t) {
  const lb = await isLb(page);
  if (lb) {
    const cur = await ev(page, () => window.__wz.ui.drawer);
    if (cur === t) return;
    await press(page, touch, `#tabs [data-tab="${t}"]`);
    await page.waitForFunction(x => window.__wz.ui.drawer === x, t);
    await page.waitForTimeout(350);
  } else {
    await press(page, touch, `#tabs [data-tab="${t}"]`);
    await page.waitForTimeout(250);
  }
}
async function closeDrawer(page, touch) {
  if (!(await isLb(page))) return;
  if (await ev(page, () => !!window.__wz.ui.drawer)) { await press(page, touch, '#drawClose'); await page.waitForTimeout(350); }
}
// Interruttori: pannellino #polyBox sul computer, cassetto «Poligono» sul telefono.
async function openPoly(page, touch) {
  if (await isLb(page)) {
    if (await ev(page, () => window.__wz.ui.drawer === 'poly')) return '#tabbody';
    await closeDrawer(page, touch);
    await press(page, touch, '#btnPoly');
    await page.waitForFunction(() => window.__wz.ui.drawer === 'poly');
    await page.waitForTimeout(350);
    return '#tabbody';
  }
  if (await ev(page, () => document.getElementById('polyBox').hidden)) { await press(page, touch, '#btnPoly'); await page.waitForTimeout(150); }
  return '#polyBox';
}
async function openMeas(page, touch) {
  await closeDrawer(page, touch);
  if (await ev(page, () => document.getElementById('measBox').hidden)) { await press(page, touch, '#btnMeas'); await page.waitForTimeout(200); }
}
// Clic o tocco su un punto del mondo; se il punto è coperto, prima la visuale ci si centra.
async function tapWorld(page, touch, wx, wy, button = 'left') {
  let at = await ev(page, ([x, y]) => __pg.scr(x, y), [wx, wy]);
  if (!at.onMap) { await ev(page, ([x, y]) => __pg.center(x, y), [wx, wy]); await page.waitForTimeout(150); at = await ev(page, ([x, y]) => __pg.scr(x, y), [wx, wy]); }
  if (!at.onMap) return at;
  if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y, { button });
  await page.waitForTimeout(150);
  return at;
}

export async function runPolyChecks({ browser, url, check, todo = check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch, how = touch ? 'tocco' : 'clic';
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = [], scroll = [];
    page.on('pageerror', e => { errors.push(e.message); if (process.env.E2E_STACK) console.log(e.stack); });
    const warns = [];
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); else if (m.type() === 'warning') warns.push(m.text()); });
    await page.addInitScript(initScript, SNAP);
    await page.goto(url);
    await ev(page, k => sessionStorage.removeItem(k), SNAP);
    await page.reload(); await page.waitForTimeout(400);
    const noScroll = async where => { if (touch && await hScroll(page)) scroll.push(where); };
    const shot = n => page.screenshot({ path: path.join(outDir, `${name}-poligono-${n}.png`) });

    // 1. Apertura dal menu.
    {
      const menu = await ev(page, () => ({ ov: window.__wz.ui.overlay, btn: document.getElementById('ovPoly')?.textContent.trim() }));
      check(menu.ov === 'start' && menu.btn === 'Apri il poligono', `${name}: il menu principale ha il riquadro «Poligono di prova» con «${menu.btn}»`);
      await noScroll('menu');
      await press(page, touch, '#ovPoly');
      await page.waitForTimeout(400);
      await ev(page, installHelpers);
      const s = await ev(page, () => {
        const W = window.__wz, E = W.engine, d = document;
        return {
          ov: W.ui.overlay, sb: !!E.S.sandbox, sbx: d.documentElement.classList.contains('sbx'), res: d.getElementById('roRes').textContent.trim(),
          pumps: __pg.shown(d.getElementById('roPumps')), foeTab: __pg.shown(d.querySelector('#tabs [data-tab="foe"]')), bar: __pg.shown(d.getElementById('btnPoly')) && __pg.shown(d.getElementById('btnMeas')),
          foes: E.S.ents.filter(e => e.owner === 1).length, toasts: __pg.toasts().join(' | '),
        };
      });
      check(s.ov === null && s.sb && s.sbx && s.foes === 0, `${name}: «Apri il poligono» avvia il poligono senza nemici (S.sandbox ${s.sb}, classe sbx ${s.sbx}, nemici ${s.foes})`);
      check(s.res === '∞' && !s.pumps, `${name}: nella barra il gasolio è «∞» («${s.res}») e «Pompe» non c'è (${s.pumps ? 'visibile' : 'nascosta'})`);
      check(s.foeTab && s.bar, `${name}: ci sono la scheda «Nemici» e i pulsanti «Poligono» e «Misure» (scheda ${s.foeTab}, pulsanti ${s.bar})`);
      check(/Poligono di prova/.test(s.toasts), `${name}: avviso d'ingresso nel poligono («${s.toasts}»)`);
      await ev(page, () => { window.__wz.ui.paused = true; });
      await shot('ingresso');
      // nessun costo visibile nei pannelli, Ricerca già fatta
      const costs = [];
      for (const t of ['build', 'prod', 'des', 'res']) {
        await openTab(page, touch, t);
        if (t === 'prod') { await ev(page, () => { const W = window.__wz; W.ui.producer = __pg.structs(0, 'factory')[0].id; W.ui.key = ''; }); await page.waitForTimeout(300); }
        const c = await ev(page, () => [...document.querySelectorAll('#tabbody .cost, #tabbody .tm')].filter(e => __pg.shown(e)).map(e => e.textContent.trim()));
        if (c.length) costs.push(`${t}: ${c.slice(0, 4).join(', ')}`);
        if (t === 'res') {
          const r = await ev(page, () => ({ hint: document.querySelector('#tabbody .hint')?.textContent || '', items: document.querySelectorAll('#tabbody [data-act="research"]').length }));
          check(/tutte le ricerche sono già fatte/.test(r.hint) && r.items === 0, `${name}: la Ricerca dice «tutte le ricerche sono già fatte» senza voci (${r.items})`);
        }
        if (touch) { const dres = await ev(page, () => document.getElementById('drawRes').textContent.trim()); if (dres !== '∞') costs.push(`gasolio del cassetto «${dres}»`); }
        await noScroll(`cassetto ${t}`);
      }
      check(!costs.length, `${name}: nessun costo né tempo visibile in Costruisci, Produzione, Progetta e Ricerca${costs.length ? ' (' + costs.join(' · ') + ')' : ''}`);
    }

    // 2. Produzione istantanea, costruzione senza geniere, due bombardieri.
    {
      await openTab(page, touch, 'prod');
      await ev(page, () => { const W = window.__wz; W.ui.producer = __pg.structs(0, 'factory')[0].id; W.ui.key = ''; });
      await page.waitForTimeout(300);
      const n0 = await ev(page, () => __pg.units(0, u => !u.builder).length);
      for (let i = 0; i < 5; i++) await press(page, touch, '#tabbody [data-act="prod"][data-i="0"]');
      const q = await ev(page, () => __pg.structs(0, 'factory')[0].queue.length);
      const made = await ev(page, () => { __pg.run(0.6); return { n: __pg.units(0, u => !u.builder).length, res: window.__wz.engine.S.res[0], q: __pg.structs(0, 'factory')[0].queue.length }; });
      check(q === 5 && made.n - n0 === 5 && made.q === 0, `${name}: 5 ${how} su un progetto in fabbrica, e in 0,6 s di gioco escono 5 mezzi (in coda ${q}, usciti ${made.n - n0})`);
      // bombardieri all'aeroporto
      await ev(page, () => { const W = window.__wz; W.ui.producer = __pg.structs(0, 'airfield')[0].id; W.ui.key = ''; });
      await page.waitForTimeout(300);
      await press(page, touch, '#tabbody [data-act="bomb"]');
      await page.waitForTimeout(250);
      const dis = await ev(page, () => { const b = document.querySelector('#tabbody [data-act="bomb"]'); return b ? b.disabled : null; });
      if (!dis) await press(page, touch, '#tabbody [data-act="bomb"]');
      const bm = await ev(page, () => { __pg.run(0.6); return __pg.units(0, u => u.bomber).length; });
      check(dis === false && bm === 2, `${name}: due bombardieri strategici di fila (dopo il primo il pulsante ${dis ? 'è spento' : 'resta attivo'}, in campo ${bm})`);
      // costruzione senza geniere
      await ev(page, () => { window.__wz.ui.sel = []; });
      await openTab(page, touch, 'build');
      const p = await ev(page, () => { const E = window.__wz.engine, T = E.TILE, sp = __pg.spot('tower', 14, 12); __pg.center((sp[0] + 0.5) * T, (sp[1] + 0.5) * T); return { tx: sp[0], ty: sp[1], wx: (sp[0] + 0.5) * T, wy: (sp[1] + 0.5) * T }; });
      await page.waitForTimeout(200);
      const t0 = await ev(page, () => __pg.structs(0, 'tower').length);
      const tile = await ev(page, () => { const b = document.querySelector('#tabbody [data-act="place"][data-type="tower"]'); return b ? !b.disabled : null; });
      if (tile) await press(page, touch, '#tabbody [data-act="place"][data-type="tower"]');
      if (touch) { await page.waitForTimeout(350); await tapWorld(page, touch, p.wx, p.wy); await press(page, touch, '#btnPlaceOk'); }
      else await tapWorld(page, touch, p.wx, p.wy);
      const tw = await ev(page, () => __pg.structs(0, 'tower').map(s => ({ built: s.built, tx: s.tx, ty: s.ty })));
      check(tile && tw.length === t0 + 1 && tw.every(s => s.built >= 1), `${name}: senza geniere selezionato una torretta si piazza${touch ? ' con ✓' : ' con un clic'} e nasce finita (pulsante ${tile ? 'attivo' : 'spento'}, torrette ${tw.length}, finite ${tw.filter(s => s.built >= 1).length})`);
      await ev(page, () => { const W = window.__wz; W.ui.placing = null; W.ui.ghost = null; });
      await shot('produzione');
    }

    // 3. Scheda «Nemici».
    await openTab(page, touch, 'foe');
    {
      const f0 = await ev(page, () => ({ d: window.__wz.ui.foe.d, n: document.querySelectorAll('#tabbody [data-act="foepre"]').length }));
      await press(page, touch, '#tabbody [data-act="foepre"][data-v="2"]');
      const a = await ev(page, () => ({ d: { ...window.__wz.ui.foe.d }, on: document.querySelector('#tabbody [data-act="foepre"].on')?.dataset.v, nm: document.querySelector('#tabbody .fprev .pn')?.textContent }));
      check(f0.n >= 5 && a.d.c === 'H' && a.d.p === 'T' && a.d.w === 'CN75' && a.on === '2', `${name}: progetto pronto «Carro pesante» scelto (${a.nm}, ${a.d.c}/${a.d.p}/${a.d.w})`);
      for (const v of ['c:M', 'p:HT', 'w:FL']) await press(page, touch, `#tabbody [data-act="foepart"][data-v="${v}"]`);
      const b = await ev(page, () => ({ ...window.__wz.ui.foe.d }));
      check(b.c === 'M' && b.p === 'HT' && b.w === 'FL', `${name}: telaio, propulsione e arma scelti a mano (${b.c}/${b.p}/${b.w})`);
      await press(page, touch, '#tabbody [data-act="foen"][data-v="10"]');
      await press(page, touch, '#tabbody [data-act="foerk"][data-v="3"]');
      const c = await ev(page, () => ({ n: window.__wz.ui.foe.n, rank: window.__wz.ui.foe.rank, what: document.querySelector('#tabbody .fwhat')?.textContent, rk: document.querySelector('#tabbody [data-act="foerk"].on')?.textContent.trim() }));
      check(c.n === 10 && c.rank === 3 && /Asso/.test(c.rk || ''), `${name}: quantità 10 e grado Asso («${c.what}», grado «${c.rk}»)`);
      await noScroll('scheda Nemici');
      await shot('nemici');
    }

    // 3b. Piazzamento: avviso della nebbia (primo punto, lontano dalla base), poi clic ripetuti o mirino.
    {
      await ev(page, () => __pg.clearToasts());
      const far = await ev(page, () => __pg.free(40, 40));
      await press(page, touch, '#tabbody [data-act="foego"]');
      const on = await ev(page, () => ({ spawn: window.__wz.ui.spawn, spot: window.__wz.ui.spot, drawer: window.__wz.ui.drawer }));
      check(on.spawn && (touch ? !!on.spot && !on.drawer : !on.spot), `${name}: «Scegli il punto» accende il piazzamento${touch ? ' con il mirino e chiude il cassetto' : ''} (spawn ${on.spawn}, mirino ${!!on.spot})`);
      const nE0 = await ev(page, () => __pg.units(1).length);
      await tapWorld(page, touch, far[0], far[1]);
      if (touch) await press(page, touch, '#btnPlaceOk');
      await page.waitForTimeout(200);
      const r1 = await ev(page, ([x, y]) => ({ n: __pg.units(1).length, near: __pg.units(1, u => Math.hypot(u.x - x, u.y - y) < 4 * 32).length, rank: __pg.units(1).map(u => u.rank), toasts: __pg.toasts().join(' | '), spawn: window.__wz.ui.spawn }), far);
      check(r1.n - nE0 === 10 && r1.near === 10 && r1.rank.every(k => k === 3) && r1.spawn, `${name}: ${touch ? 'mirino spostato con un tocco e ✓' : 'un clic sulla mappa'}: compaiono 10 nemici Asso lì e il piazzamento resta acceso (comparsi ${r1.n - nE0}, vicini al punto ${r1.near})`);
      check(/nebbia di guerra/.test(r1.toasts), `${name}: nemici comparsi nella nebbia: avviso «spegnila in Poligono» («${r1.toasts}»)`);
      // secondo punto, vicino alla base
      const near = await ev(page, () => __pg.free(20, 24));
      await tapWorld(page, touch, near[0], near[1]);
      if (touch) await press(page, touch, '#btnPlaceOk');
      await page.waitForTimeout(150);
      const r2 = await ev(page, ([x, y]) => ({ n: __pg.units(1).length, near: __pg.units(1, u => Math.hypot(u.x - x, u.y - y) < 4 * 32).length, spawn: window.__wz.ui.spawn }), near);
      check(r2.n - r1.n === 10 && r2.near === 10 && r2.spawn, `${name}: ${touch ? 'secondo ✓' : 'secondo clic'}: altri 10 nemici, piazzamento ancora acceso (comparsi ${r2.n - r1.n})`);
      await shot('piazzamento');
      if (touch) {
        await press(page, touch, '#btnPlaceNo');
        const off = await ev(page, () => ({ spawn: window.__wz.ui.spawn, spot: window.__wz.ui.spot, bar: document.getElementById('placebar').hidden }));
        check(!off.spawn && !off.spot && off.bar, `${name}: ✕ chiude il piazzamento e la barra di conferma (spawn ${off.spawn}, barra ${off.bar ? 'nascosta' : 'visibile'})`);
      } else {
        await page.keyboard.press('Escape'); await page.waitForTimeout(450);
        const esc = await ev(page, () => window.__wz.ui.spawn);
        // clic destro: chiude senza far comparire nulla
        await press(page, touch, '#tabbody [data-act="foego"]');
        const n3 = await ev(page, () => __pg.units(1).length);
        await tapWorld(page, touch, near[0] + 96, near[1], 'right');
        const rc = await ev(page, () => ({ spawn: window.__wz.ui.spawn, n: __pg.units(1).length }));
        check(!esc && !rc.spawn && rc.n === n3, `${name}: Esc e clic destro chiudono il piazzamento senza far comparire altro (dopo Esc ${esc}, dopo clic destro ${rc.spawn}, nemici ${n3} → ${rc.n})`);
      }
      // edifici
      await openTab(page, touch, 'foe');
      await press(page, touch, '#tabbody [data-act="foemode"][data-v="struct"]');
      await press(page, touch, '#tabbody [data-act="foest"][data-v="bunker"]');
      const bpt = await ev(page, () => __pg.free(30, 30));
      const st0 = await ev(page, () => __pg.structs(1, 'bunker').length);
      await press(page, touch, '#tabbody [data-act="foego"]');
      await tapWorld(page, touch, bpt[0], bpt[1]);
      if (touch) await press(page, touch, '#btnPlaceOk'); else { await page.keyboard.press('Escape'); await page.waitForTimeout(450); }
      if (touch) await press(page, touch, '#btnPlaceNo');
      const bk = await ev(page, () => ({ n: __pg.structs(1, 'bunker').length, built: __pg.structs(1, 'bunker').every(s => s.built >= 1), mode: window.__wz.ui.foe.mode }));
      check(bk.mode === 'struct' && bk.n === st0 + 1 && bk.built, `${name}: «Edifici» → Bunker: compare un bunker nemico finito (bunker ${bk.n})`);
      await openTab(page, touch, 'foe');
      await press(page, touch, '#tabbody [data-act="foemode"][data-v="unit"]');
    }

    // 4. Comportamenti e «Togli».
    {
      await openTab(page, touch, 'foe');
      // «Togli i nemici» e «Togli i miei»
      await press(page, touch, '#tabbody [data-act="foeclr"][data-v="1"]');
      const c1 = await ev(page, () => ({ e: window.__wz.engine.S.ents.filter(e => e.owner === 1 && !e.dead).length, t: __pg.toasts().join(' | ') }));
      await press(page, touch, '#tabbody [data-act="foeclr"][data-v="0"]');
      const c2 = await ev(page, () => ({ armed: __pg.units(0, u => !u.builder && !u.hero).length, builders: __pg.units(0, u => u.builder).length, structs: __pg.structs(0).length }));
      check(c1.e === 0 && /Tolti/.test(c1.t), `${name}: «Togli i nemici» toglie tutti i mezzi e gli edifici nemici (restano ${c1.e})`);
      check(c2.armed === 0 && c2.builders >= 3 && c2.structs >= 4, `${name}: «Togli i miei» toglie i mezzi armati, restano genieri ed edifici (armati ${c2.armed}, genieri ${c2.builders}, edifici ${c2.structs})`);
      // scena: un mio carro e tre nemici a 5 caselle
      const setup = withMe => ev(page, withMe => {
        const E = window.__wz.engine, T = E.TILE, D = { c: 'H', p: 'T', w: 'CN75' };
        E.sandboxClear(1); E.sandboxClear(0);
        if (withMe) { const me = E.ent(E.sandboxSpawn(0, { design: D }, 24.5 * T, 24.5 * T)[0]); me.hp = me.max = 1e6; }
        const ids = E.sandboxSpawn(1, { design: D, n: 3 }, 29.5 * T, 24.5 * T);
        for (const id of ids) { const u = E.ent(id); u.hp = u.max = 1e6; }
        E.sandboxResetStats();
        return { ids, p0: ids.map(id => [E.ent(id).x, E.ent(id).y]) };
      }, withMe);
      const moved = (ids, p0) => ev(page, ([ids, p0]) => Math.max(...ids.map((id, i) => { const u = window.__wz.engine.ent(id); return Math.hypot(u.x - p0[i][0], u.y - p0[i][1]); })), [ids, p0]);
      for (const [mode, label] of [['hold', 'Fermi'], ['defend', 'Difendono'], ['attack', 'Attaccano']]) {
        const sc = await setup(mode !== 'attack');
        await press(page, touch, `#tabbody [data-act="foebeh"][data-v="${mode}"]`);
        const ui = await ev(page, () => ({ m: window.__wz.engine.S.sandbox.enemyMode, on: document.querySelector('#tabbody [data-act="foebeh"].on')?.dataset.v, hint: document.querySelector('#tabbody .seg3 + .hint')?.textContent }));
        const res = await ev(page, () => {
          const base = () => Math.min(...__pg.units(1).map(u => Math.min(...__pg.structs(0).map(s => Math.hypot(s.x - u.x, s.y - u.y)))));
          const d0 = base(); __pg.run(6);
          return { dealtE: __pg.sum(1, 'dealt'), dealtP: __pg.sum(0, 'dealt'), orders: __pg.units(1).map(u => u.order.t), d0, d1: base() };
        });
        const mv = await moved(sc.ids, sc.p0);
        let ok, what;
        if (mode === 'hold') { ok = mv === 0 && res.dealtE === 0 && res.dealtP > 0; what = `fermi (${mv.toFixed(1)} px) e non sparano (danni fatti ${Math.round(res.dealtE)}), il mio carro sì (${Math.round(res.dealtP)})`; }
        else if (mode === 'defend') { ok = mv < 8 && res.dealtE > 0; what = `restano lì (${mv.toFixed(1)} px) e sparano (danni fatti ${Math.round(res.dealtE)})`; }
        else { ok = mv > 64 && res.d1 < res.d0 - 64 && res.orders.every(o => o === 'amove'); what = `marciano sulla base (${mv.toFixed(0)} px, ordini ${[...new Set(res.orders)].join(',')}, distanza dalla base ${(res.d0 / 32).toFixed(1)} → ${(res.d1 / 32).toFixed(1)} caselle)`; }
        check(ui.m === mode && ui.on === mode && ok, `${name}: «${label}» → nel motore ${ui.m}; i nemici ${what}`);
      }
      await press(page, touch, '#tabbody [data-act="foebeh"][data-v="hold"]');
      await ev(page, () => { const E = window.__wz.engine; E.sandboxClear(1); E.sandboxClear(0); E.sandboxResetStats(); });
    }

    // 5. Interruttori.
    {
      let box = await openPoly(page, touch);
      const sel = a => `${box} [data-act="${a[0]}"][data-v="${a[1]}"]`;
      const vis = await ev(page, b => ['polygod', 'polyhero', 'polylvl', 'polywx', 'polynight', 'polyfog'].filter(a => !__pg.shown(document.querySelector(`${b} [data-act="${a}"]`))), box);
      check(!vis.length, `${name}: «Poligono» apre gli interruttori (${box === '#polyBox' ? 'pannellino sopra la mappa' : 'cassetto'})${vis.length ? ', mancano: ' + vis.join(', ') : ''}`);
      await noScroll('interruttori');
      await shot('interruttori');
      const steps = [
        [['polygod', 1], S => S.sandbox.baseGod === true, 'base invincibile'],
        [['polyhero', 1], S => S.sandbox.hero === 8 && !!S.hero && S.ents.some(e => e.hero && !e.dead), 'Macchina di Villo accesa (livello 8)'],
        [['polylvl', 3], S => S.sandbox.hero === 3 && S.hero.lvl === 3, 'livello 3'],
        [['polywx', 'rain'], S => S.weather === 'rain', 'pioggia'],
        [['polynight', 1], S => S.night === true, 'notte'],
        [['polyfog', 0], (S, ex) => S.sandbox.fog === false && ex, 'nebbia di guerra spenta, mappa tutta esplorata'],
      ];
      const bad = [];
      for (const [a, okFn, label] of steps) {
        box = await openPoly(page, touch);
        await press(page, touch, sel(a));
        const r = await ev(page, ([b, a]) => { const E = window.__wz.engine, S = E.S; return { sb: { ...S.sandbox, stats: null, dps10: null, win: null, gone: null }, w: S.weather, n: S.night, h: S.hero && S.hero.lvl, ex: Array.from(E.explored).every(v => v), on: !!document.querySelector(`${b} [data-act="${a[0]}"][data-v="${a[1]}"].on`) }; }, [box, a]);
        const S = await ev(page, () => { const S = window.__wz.engine.S; return { sandbox: { baseGod: S.sandbox.baseGod, hero: S.sandbox.hero, fog: S.sandbox.fog }, hero: S.hero && { lvl: S.hero.lvl }, ents: S.ents.filter(e => e.hero && !e.dead).map(e => ({ hero: true, dead: false })), weather: S.weather, night: S.night }; });
        if (!okFn(S, r.ex) || !r.on) bad.push(`${label} (${JSON.stringify(S.sandbox)}, meteo ${S.weather}, notte ${S.night}, pulsante acceso ${r.on})`);
      }
      check(!bad.length, `${name}: interruttori base invincibile, Villo, livello, meteo, notte e nebbia cambiano il motore${bad.length ? ': non va ' + bad.join('; ') : ''}`);
      await page.waitForTimeout(300);
      await shot('notte-pioggia');
      // di nuovo come all'inizio
      for (const a of [['polyhero', 0], ['polywx', 'clear'], ['polynight', 0], ['polyfog', 1], ['polygod', 0]]) { box = await openPoly(page, touch); await press(page, touch, sel(a)); }
      const back = await ev(page, () => { const S = window.__wz.engine.S; return { god: S.sandbox.baseGod, hero: S.sandbox.hero, w: S.weather, n: S.night, fog: S.sandbox.fog, villo: S.ents.filter(e => e.hero && !e.dead).length }; });
      check(!back.god && back.hero === false && back.villo === 0 && back.w === 'clear' && !back.n && back.fog === true, `${name}: gli interruttori tornano indietro (${JSON.stringify(back)})`);
      if (!touch) { await press(page, touch, '#polyBox [data-act="polyopen"]'); }
      await closeDrawer(page, touch);
    }

    // 6. Misure.
    {
      await openMeas(page, touch);
      const empty = await ev(page, () => ({ vis: __pg.shown(document.getElementById('measBox')), txt: document.querySelector('#measBox .mbody')?.textContent || '' }));
      check(empty.vis && /Nessuna misura ancora/.test(empty.txt), `${name}: «Misure» si apre, vuoto all'inizio («${empty.txt.slice(0, 40)}…»)`);
      await ev(page, () => {
        const E = window.__wz.engine, T = E.TILE;
        E.sandboxSet({ enemyMode: 'defend' });
        for (const id of E.sandboxSpawn(0, { design: { c: 'H', p: 'T', w: 'CN75' }, n: 3 }, 24.5 * T, 26.5 * T)) { const u = E.ent(id); u.hp = u.max = 1e6; }
        for (const id of E.sandboxSpawn(1, { design: { c: 'M', p: 'HT', w: 'HMG' }, n: 3 }, 29.5 * T, 26.5 * T)) { const u = E.ent(id); u.hp = u.max = 1e6; }
        __pg.center(27 * T, 26.5 * T);
        __pg.run(4);
      });
      await page.waitForTimeout(600);
      const read = () => ev(page, () => {
        const b = document.getElementById('measBox');
        const rows = [...b.querySelectorAll('.mrow:not(.mh)')].map(r => ({ side: r.classList.contains('p') ? 0 : 1, name: r.querySelector('.mn')?.textContent, dealt: r.querySelector('[data-m$=":dealt"]')?.textContent, taken: r.querySelector('[data-m$=":taken"]')?.textContent }));
        return { sides: [...b.querySelectorAll('.mside')].map(e => e.className), rows };
      });
      const num = s => +String(s || '0').replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '') || 0;
      const m1 = await read();
      await ev(page, () => __pg.run(4));
      await page.waitForTimeout(600);
      const m2 = await read();
      const p1 = m1.rows.find(r => r.side === 0), p2 = m2.rows.find(r => r.side === 0), e1 = m1.rows.find(r => r.side === 1), e2 = m2.rows.find(r => r.side === 1);
      check(m1.sides.some(c => / p/.test(c)) && m1.sides.some(c => / e/.test(c)) && p1 && e1, `${name}: le misure hanno le righe dei due lati (${m1.rows.map(r => `${r.side ? 'nemico' : 'mio'} ${r.name}: ${r.dealt}`).join(' · ')})`);
      check(p1 && p2 && e1 && e2 && num(p2.dealt) > num(p1.dealt) && num(e2.dealt) > num(e1.dealt), `${name}: in battaglia i danni fatti crescono (miei ${p1 && p1.dealt} → ${p2 && p2.dealt}, nemici ${e1 && e1.dealt} → ${e2 && e2.dealt})`);
      await noScroll('misure');
      await shot('misure');
      await press(page, touch, '#measBox [data-act="measreset"]');
      await page.waitForTimeout(200);
      const z = await ev(page, () => ({ stats: JSON.stringify(window.__wz.engine.S.sandbox.stats), txt: document.querySelector('#measBox .mbody')?.textContent || '' }));
      check(z.stats === '[{},{}]' && /Nessuna misura ancora/.test(z.txt), `${name}: «Azzera» svuota le misure (motore ${z.stats})`);
      await ev(page, () => { const E = window.__wz.engine; E.sandboxClear(1); E.sandboxClear(0); E.sandboxSet({ enemyMode: 'hold' }); });
    }

    // 7. Salvataggio e ricarica di un poligono.
    {
      const before = await ev(page, k => {
        const E = window.__wz.engine, T = E.TILE;
        E.sandboxSet({ enemyMode: 'attack', baseGod: true, hero: 5, weather: 'fog' });
        E.sandboxSpawn(1, { design: { c: 'H', p: 'T', w: 'CN75' }, n: 5 }, 40.5 * T, 40.5 * T);
        window.__wz.ui.overlay = null;
        const s = window.__snapFn(); sessionStorage.setItem(k, JSON.stringify(s));
        return { foes: E.S.ents.filter(e => e.owner === 1 && !e.dead).length, time: E.S.time, snap: JSON.stringify(s) };
      }, SNAP);
      // Il salvataggio arriva alla pagina ricaricata con un secondo script d'avvio (dopo initScript): scritto in
      // sessionStorage subito prima di page.reload() a volte si perde (circa una volta su due in orizzontale).
      await page.addInitScript(raw => { window.claude.hot.data = JSON.parse(raw); }, before.snap);
      await page.reload(); await page.waitForTimeout(900);
      await ev(page, installHelpers);
      const re = await ev(page, () => {
        const W = window.__wz, E = W.engine, S = E.S, d = document;
        return { ov: W.ui.overlay, sb: S.sandbox ? { m: S.sandbox.enemyMode, god: S.sandbox.baseGod, hero: S.sandbox.hero } : null, w: S.weather, foes: S.ents.filter(e => e.owner === 1 && !e.dead).length, villo: S.ents.filter(e => e.hero && !e.dead).length, sbx: d.documentElement.classList.contains('sbx'), res: d.getElementById('roRes').textContent.trim(), foeTab: __pg.shown(d.querySelector('#tabs [data-tab="foe"]')), toasts: __pg.toasts().join(' | ') };
      });
      if (re.ov) {
        // diagnosi: perché il salvataggio non si è ripreso
        const why = await ev(page, k => {
          const raw = JSON.stringify(window.claude.hot.data); if (!raw || raw === '{}') return 'salvataggio assente';
          let d; try { d = JSON.parse(raw); } catch (e) { return 'JSON non valido: ' + e.message; }
          try { window.__wz.engine.loadState(d.S); return `loadState riuscito a mano (${raw.length} caratteri)`; } catch (e) { return `loadState: ${e.name}: ${e.message} @ ${String(e.stack).split('\n').slice(1, 4).join(' ')}`; }
        }, SNAP);
        console.log(`  (ricarica: schermata «${re.ov}»; ${why}; avvisi: ${warns.filter(w => /Salvataggio/.test(w)).map(w => w.split('\n').slice(0, 4).join(' ')).join(' | ') || 'nessuno'})`);
        const raw = before.snap;
        if (raw) { writeFileSync(path.join(outDir, `${name}-poligono-salvataggio-fallito.json`), raw); console.log(`  (salvataggio in tests/e2e/out/${name}-poligono-salvataggio-fallito.json)`); }
      }
      check(!re.ov && re.sb && re.sb.m === 'attack' && re.sb.god && re.sb.hero === 5 && re.w === 'fog' && re.foes === before.foes && re.villo === 1,
        `${name}: un poligono salvato si riprende com'era (schermata ${re.ov}, ${JSON.stringify(re.sb)}, meteo ${re.w}, nemici ${re.foes}/${before.foes}, Villo ${re.villo})`);
      check(re.sbx && re.res === '∞' && re.foeTab && !/Salvataggio non ripreso/.test(re.toasts), `${name}: dopo la ricarica l'interfaccia è quella del poligono (classe sbx ${re.sbx}, gasolio «${re.res}», scheda Nemici ${re.foeTab})`);
      await shot('ricaricato');
      await ev(page, k => sessionStorage.removeItem(k), SNAP);
    }

    // 8. Uscita da Menu con conferma, poi schermaglia normale.
    {
      await closeDrawer(page, touch);
      await page.waitForFunction(() => document.getElementById('overlay').hidden);
      await openMenu(page);
      await press(page, touch, '#btnExit');
      const ask = await ev(page, () => ({ ov: window.__wz.ui.overlay, title: document.getElementById('ovt')?.textContent, stay: !!document.getElementById('ovStay') }));
      check(ask.ov === 'exit' && ask.title === 'Lasciare il poligono?' && ask.stay, `${name}: «Esci» dal poligono chiede conferma («${ask.title}»)`);
      await noScroll('conferma d’uscita');
      await press(page, touch, '#ovStay');
      await page.waitForFunction(() => document.getElementById('overlay').hidden && !window.__wz.ui.overlay);
      await page.waitForTimeout(300);
      const stay = await ev(page, () => ({ ov: window.__wz.ui.overlay, sb: !!window.__wz.engine.S.sandbox }));
      await openMenu(page);
      await press(page, touch, '#btnExit');
      await press(page, touch, '#ovLeave');
      await page.waitForFunction(() => window.__wz.ui.overlay === 'start');
      check(stay.ov === null && stay.sb, `${name}: «Resta al poligono» chiude la conferma e si resta (schermata ${stay.ov})`);
      await press(page, touch, '#ovStart');
      await page.waitForTimeout(500);
      await ev(page, installHelpers);
      if (touch) await openTab(page, touch, 'build'); else await press(page, touch, '#tabs [data-tab="build"]');
      const sk = await ev(page, () => {
        const W = window.__wz, E = W.engine, S = E.S, d = document;
        return {
          sb: 'sandbox' in S, sbx: d.documentElement.classList.contains('sbx'), res: d.getElementById('roRes').textContent.trim(), resN: S.res[0],
          pumps: __pg.shown(d.getElementById('roPumps')), foeTab: __pg.shown(d.querySelector('#tabs [data-tab="foe"]')), sbxBar: __pg.shown(d.getElementById('btnPoly')) || __pg.shown(d.getElementById('btnMeas')),
          costs: [...d.querySelectorAll('#tabbody .cost')].filter(e => __pg.shown(e)).length, foes: S.ents.filter(e => e.owner === 1 && !e.dead).length, spawn: W.ui.spawn,
        };
      });
      check(!sk.sb && !sk.sbx && sk.res !== '∞' && sk.resN < 100000 && sk.pumps && !sk.foeTab && !sk.sbxBar && sk.costs > 0 && sk.foes > 0 && !sk.spawn,
        `${name}: la schermaglia dopo il poligono non ha nulla del poligono (S.sandbox ${sk.sb}, sbx ${sk.sbx}, gasolio «${sk.res}», Pompe ${sk.pumps}, Nemici ${sk.foeTab}, pulsanti ${sk.sbxBar}, costi visibili ${sk.costs}, nemici ${sk.foes})`);
      await shot('schermaglia-dopo');
    }

    if (touch) check(!scroll.length, `${name}: nessuno scorrimento orizzontale nel poligono${scroll.length ? ' (' + scroll.join(', ') + ')' : ''}`);
    check(errors.length === 0, `${name}: nessun errore JavaScript né di console nel poligono${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await ctx.close();
  }
}

// Da sola: node tests/e2e/poligono.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
  const failures = [], known = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const todo = (ok, msg) => { if (!ok) known.push(msg); console.log(`${ok ? 'ok  ' : 'TODO'} ${msg}`); };
  const landscape = { ...devices['Pixel 7'], viewport: { width: 851, height: 393 }, screen: { width: 851, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']], ['telefono-orizzontale', landscape]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runPolyChecks({ browser, url, check, todo, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (known.length) console.log(`\n${known.length} problemi noti (TODO):\n- ${known.join('\n- ')}`);
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli del poligono sono passati.');
}
