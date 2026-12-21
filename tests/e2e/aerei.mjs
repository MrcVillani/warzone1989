// Piano 11, fase A nel browser: aerei e bomba atomica su computer e telefono.
//   1. Costruisci e Ricerca: aeroporto e torre contraerea bloccati senza ricerca, poi disponibili; l'aeroporto si
//      piazza con un clic (computer) o tocco e ✓ (telefono); Contraerea, Rotori e Programma Atomo nella Ricerca.
//   2. Progetta: Rotori e Contraerea «da ricercare», poi un progetto con i rotori; il bombardiere non è progettabile.
//   3. Produzione: le fabbriche non offrono i progetti con i rotori, l'aeroporto solo quelli; la voce «Bombardiere
//      strategico» bloccata con il motivo del motore (bomberBlockReason), poi disponibile, poi «uno alla volta».
//   4. Un elicottero che vola ed è disegnato con la sua ombra (renderState().air / __wz.air()).
//   5. «Sgancia»: pulsante della barra, tasto B, scheda del bombardiere; Esc, clic destro e ✕ annullano; sul computer
//      clic sul punto, sul telefono mirino spostato con un tocco e ✓; «Colpirai anche i tuoi» sopra la propria base;
//      conto alla rovescia 4-3-2-1 ed esplosione vera del motore, con le sue fasi, fino alla fine dell'effetto.
//   6. Salvataggio (snapshot di claude.ai) e ricarica con la zona radioattiva attiva: zona ridisegnata, radiazione
//      che continua, fine della zona.
//   7. Bombardiere nemico: avviso toccabile, freccia al bordo, segno sulla minimappa, sirena; sgancio con il conto
//      alla rovescia sul punto d'impatto.
//   8. Con «riduci movimento»: effetto atomico senza lampo a tutto schermo né scossa, che parte e finisce.
// Nessun errore JavaScript né di console in tutto.
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/aerei.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const SNAP = 'wz.e2e.snap';

// Prima del gioco: finto «window.claude.hot» (la partita si salva con snapshot e si riprende da data, come
// nell'anteprima di claude.ai) e registro delle scritte disegnate sulle tele (conto alla rovescia, «Colpirai anche i
// tuoi», scritta d'aiuto di «Sgancia»), che non sono nel DOM.
function initScript(snapKey) {
  let data = {};
  try { data = JSON.parse(sessionStorage.getItem(snapKey) || '{}'); } catch (e) { data = {}; }
  window.claude = { hot: { data, snapshot(fn) { window.__snapFn = fn; } } };
  window.__texts = [];
  const orig = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) {
    const a = window.__texts; a.push({ t: String(t), f: this.font, c: String(this.fillStyle) }); if (a.length > 4000) a.splice(0, 2000);
    return orig.call(this, t, ...rest);
  };
}

// Strumenti dentro la pagina.
function installHelpers() {
  const W = window.__wz, E = W.engine, T = E.TILE, cv = document.getElementById('view');
  const spot = (type, cx, cy, owner = 0) => {
    for (let r = 0; r < 16; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (E.canPlace(owner, type, cx + dx, cy + dy)) return [cx + dx, cy + dy];
    return null;
  };
  const center = (x, y) => { W.cam.x = x - cv.clientWidth / W.cam.z / 2; W.cam.y = y - cv.clientHeight / W.cam.z / 2; };
  window.__ae = {
    reset(seed = 12345) {
      E.newGame('normale', seed); W.fxs.pings.length = 0;
      Object.assign(W.ui, { sel: [], placing: null, ghost: null, amove: false, paused: true, mode: 'select', key: '', tab: 'build', resFold: {}, draft: { c: 'L', p: 'W', w: 'MG' }, producer: 0, nuke: 0, aim: null });
      W.fxs.shake = 0;
      E.S.res[0] = 20000;
      for (let y = 0; y < E.MH; y++) for (let x = 0; x < E.MW; x++) if (Math.hypot(x - E.B0.x, y - E.B0.y) < 14) E.explored[x + y * E.MW] = 1;
      center((E.B0.x + 0.5) * T, (E.B0.y + 0.5) * T);
    },
    struct(type, owner = 0, near) { const b = near || (owner ? E.B1 : E.B0); const p = spot(type, b.x + (owner ? -4 : 4), b.y + (owner ? -2 : 2), owner); return E.makeStruct(type, owner, p[0], p[1], true).id; },
    spot, center,
    builder: () => E.S.ents.find(e => e.kind === 'unit' && e.owner === 0 && !e.dead && e.builder),
    hq: (o = 0) => E.S.ents.find(e => e.owner === o && e.type === 'hq' && !e.dead),
    lab: () => E.S.ents.find(e => e.owner === 0 && e.type === 'lab' && !e.dead),
    txt: sel => { const el = document.querySelector(sel); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; },
    item: sel => { const b = document.querySelector(sel); return b ? { dis: b.disabled, ds: (b.querySelector('.ds') || b.querySelector('.stl') || b).textContent.replace(/\s+/g, ' ').trim(), st: b.querySelector('.stl') ? b.querySelector('.stl').textContent.trim() : null, why: !!b.querySelector('.ds.why'), aria: b.getAttribute('aria-label') } : null; },
    scr(wx, wy) {
      const r = cv.getBoundingClientRect();
      const x = r.left + (wx - W.cam.x) * W.cam.z, y = r.top + (wy - W.cam.y) * W.cam.z;
      const el = document.elementFromPoint(x, y);
      return { x, y, onMap: el === cv, under: el ? (el.id || el.className || el.tagName) : null };
    },
    // Avanza la simulazione: secs secondi di gioco, oppure finché until() è vero.
    run(secs, until) { for (let i = 0; i < secs / 0.05; i++) { if (until && until()) return true; E.step(0.05); } return until ? !!until() : true; },
    // Scritte disegnate dopo l'ultimo azzeramento.
    texts() { return window.__texts.map(x => x.t); },
    clearTexts() { window.__texts.length = 0; },
    // Quota della tela principale vicina al bianco (lampo a tutto schermo): griglia 9×9 sull'intera tela.
    whiteShare() {
      const g = cv.getContext('2d'), w = cv.width, h = cv.height; let n = 0, k = 0;
      for (let i = 1; i <= 9; i++) for (let j = 1; j <= 9; j++) {
        const d = g.getImageData(Math.floor(w * i / 10), Math.floor(h * j / 10), 1, 1).data; k++;
        if (d[0] > 225 && d[1] > 220 && d[2] > 205) n++;
      }
      return n / k;
    },
    // Pixel rossi (segno del bombardiere nemico, cerchio dello sgancio) sulla minimappa vicino al punto (x, y) del mondo.
    miniRed(x, y, rad = 12) {
      const m = document.getElementById('mini'), g = m.getContext('2d'), sx = m.width / E.MW, sy = m.height / E.MH;
      const cx = Math.round(x / T * sx), cy = Math.round(y / T * sy), r = Math.round(rad * m.width / (m.clientWidth || m.width));
      const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r), d = g.getImageData(x0, y0, Math.min(m.width - x0, 2 * r), Math.min(m.height - y0, 2 * r)).data;
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 120 && d[i + 2] < 110) n++;
      return n;
    },
    frame: () => new Promise(r => requestAnimationFrame(() => r())),
  };
}

async function press(page, touch, sel) {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  if (touch) await l.tap(); else await l.click();
  await page.waitForTimeout(120);
}
async function tab(page, touch, t) { await press(page, touch, `#tabs button[data-tab="${t}"]`); await page.waitForTimeout(250); }
// Clic o tocco su un punto del mondo (pixel). Se il punto è coperto da altro, prima la visuale ci si centra.
async function tapWorld(page, touch, wx, wy) {
  let at = await page.evaluate(([x, y]) => __ae.scr(x, y), [wx, wy]);
  if (!at.onMap) { await page.evaluate(([x, y]) => __ae.center(x, y), [wx, wy]); await page.waitForTimeout(150); at = await page.evaluate(([x, y]) => __ae.scr(x, y), [wx, wy]); }
  if (!at.onMap) return at;
  if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(120);
  return at;
}
const toasts = page => page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(e => ({ t: e.textContent.trim(), go: e.classList.contains('go'), x: +e.dataset.x, y: +e.dataset.y })));

// Effetto atomico che parte e finisce: fasi viste, poi nessuna esplosione in corso (al più maxMs di tempo reale).
// shot: funzione chiamata una volta quando l'esplosione è nella fase del fungo (per lo screenshot).
async function watchBlast(page, maxMs = 26000, shot = null) {
  const phases = [], t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = await page.evaluate(() => window.__wz.nukeFx());
    for (const b of last.blasts) if (!phases.includes(b.phase)) phases.push(b.phase);
    if (shot && last.blasts.some(b => b.phase === 'fungo' && b.t > 3.5)) { await shot(); shot = null; }
    if (!last.blasts.length && phases.length) break;
    await page.waitForTimeout(400);
  }
  return { phases, ended: !!last && !last.blasts.length, ms: Date.now() - t0, last };
}

export async function runAirChecks({ browser, url, check, todo = check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch, how = touch ? 'tocco' : 'clic';
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); if (process.env.E2E_STACK) console.log(e.stack); });
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(initScript, SNAP);
    await page.goto(url);
    await page.evaluate(k => { sessionStorage.removeItem(k); try { localStorage.removeItem('wz.effetti'); } catch (e) { /* niente */ } }, SNAP);
    await page.reload(); await page.waitForTimeout(300);
    await page.locator('#ovStart').click();
    await page.evaluate(installHelpers);
    const lb = await page.evaluate(() => document.documentElement.classList.contains('lb'));

    // 1. Costruisci: torre contraerea e aeroporto bloccati senza ricerca, poi disponibili; l'aeroporto si piazza.
    {
      await page.evaluate(() => { __ae.reset(); window.__wz.ui.sel = [__ae.builder().id]; });
      await tab(page, touch, 'build');
      const it = () => page.evaluate(() => ({ aa: __ae.item('#tabbody [data-act="place"][data-type="aatower"]'), af: __ae.item('#tabbody [data-act="place"][data-type="airfield"]'), names: [...document.querySelectorAll('#tabbody [data-act="place"] .nm')].map(e => e.textContent) }));
      const a = await it();
      check(a.aa && a.af && a.aa.dis && a.af.dis && /Richiede la ricerca Contraerea \(livello II\)/.test(a.aa.ds) && /Richiede la ricerca Rotori \(livello III\)/.test(a.af.ds) && a.names.includes('Torre contraerea') && a.names.includes('Aeroporto'),
        `${name}: in Costruisci «Torre contraerea» e «Aeroporto» ci sono e senza ricerca sono spenti con il motivo («${a.aa && a.aa.ds}» · «${a.af && a.af.ds}»)`);
      const p = await page.evaluate(() => {
        const W = window.__wz, E = W.engine, T = E.TILE; E.S.tech[0].wAA = true; E.S.tech[0].prAIR = true;
        const sp = __ae.spot('airfield', E.B0.x + 5, E.B0.y + 5); __ae.center((sp[0] + 1.5) * T, (sp[1] + 1.5) * T);
        return { tx: sp[0], ty: sp[1], wx: (sp[0] + 1.5) * T, wy: (sp[1] + 1.5) * T };
      });
      await page.waitForTimeout(350);
      const b = await it();
      check(b.aa && b.af && !b.aa.dis && !b.af.dis && /Spara solo agli aerei/.test(b.aa.ds) && /Produce i mezzi con i rotori/.test(b.af.ds),
        `${name}: con Contraerea e Rotori la torre e l'aeroporto si possono costruire («${b.aa && b.aa.ds}» · «${b.af && b.af.ds}»)`);
      if (b.af && !b.af.dis) await press(page, touch, '#tabbody [data-act="place"][data-type="airfield"]');
      const placing = await page.evaluate(() => window.__wz.ui.placing);
      if (lb) await page.waitForTimeout(300);
      const at = await tapWorld(page, touch, p.wx, p.wy);
      if (lb) await press(page, touch, '#btnPlaceOk');
      const r = await page.evaluate(() => { const E = window.__wz.engine, s = E.S.ents.find(e => e.type === 'airfield' && e.owner === 0 && !e.dead), b = __ae.builder(); return { s: s ? { tx: s.tx, ty: s.ty, id: s.id, built: s.built } : null, order: b.order }; });
      check(placing === 'airfield' && at.onMap && r.s && r.s.tx === p.tx && r.s.ty === p.ty && r.order.t === 'build' && r.order.id === r.s.id,
        `${name}: l'aeroporto si sceglie e si piazza con un ${how} sulla mappa${lb ? ' e ✓' : ''} (cantiere ${r.s ? `in ${r.s.tx},${r.s.ty}` : 'assente'}, geniere: ${r.order.t}${at.onMap ? '' : ', punto coperto da ' + at.under})`);
      await page.evaluate(() => { const W = window.__wz; W.ui.placing = null; W.ui.ghost = null; });
    }

    // 1b. Ricerca: Contraerea (II), Rotori (III) e Programma Atomo (IV, dopo i Rotori).
    {
      const labId = await page.evaluate(() => { __ae.reset(); const E = window.__wz.engine; for (const t of E.TECH) if (!['wAA', 'prAIR', 'nuke'].includes(t.id)) E.S.tech[0][t.id] = true; return __ae.struct('lab'); });
      await tab(page, touch, 'res');
      const rs = await page.evaluate(() => Object.fromEntries(['wAA', 'prAIR', 'nuke'].map(id => [id, __ae.item(`#tabbody [data-act="research"][data-id="${id}"]`)])));
      check(rs.wAA && rs.prAIR && rs.nuke && !rs.wAA.dis && !rs.prAIR.dis && rs.nuke.dis && /^Bloccata|Serve Rotori/.test(rs.nuke.st || ''),
        `${name}: in Ricerca ci sono Contraerea e Rotori (attive) e Programma Atomo (bloccato: «${rs.nuke && rs.nuke.st}»)`);
      if (rs.prAIR && !rs.prAIR.dis) await press(page, touch, '#tabbody [data-act="research"][data-id="prAIR"]');
      const r1 = await page.evaluate(id => { const l = window.__wz.engine.ent(id); const id0 = l.rs && l.rs.id; if (l.rs) { l.rs.t = l.rs.total; window.__wz.engine.step(0.05); } return { id0, done: !!window.__wz.engine.S.tech[0].prAIR }; }, labId);
      await page.waitForTimeout(400);
      const n2 = await page.evaluate(() => __ae.item('#tabbody [data-act="research"][data-id="nuke"]'));
      if (n2 && !n2.dis) await press(page, touch, '#tabbody [data-act="research"][data-id="nuke"]');
      const r2 = await page.evaluate(id => { const l = window.__wz.engine.ent(id); return l.rs ? l.rs.id : null; }, labId);
      check(r1.id0 === 'prAIR' && r1.done && n2 && !n2.dis && r2 === 'nuke',
        `${name}: la ricerca Rotori parte con un ${how}; finita, Programma Atomo si sblocca e parte (in corso: ${r1.id0}, poi ${r2})`);
    }

    // 2. Progetta: Rotori e Contraerea da ricercare, poi un progetto con i rotori. Il bombardiere non è progettabile.
    {
      await page.evaluate(() => __ae.reset());
      await tab(page, touch, 'des');
      const d0 = await page.evaluate(() => ({
        air: __ae.item('#tabbody [data-act="dpart"][data-k="p"][data-v="AIR"]'), aa: __ae.item('#tabbody [data-act="dpart"][data-k="w"][data-v="AA"]'),
        airTxt: __ae.txt('#tabbody [data-act="dpart"][data-k="p"][data-v="AIR"]'),
        bomber: document.querySelectorAll('#tabbody [data-act="dpart"][data-v="BMB"], #tabbody [data-act="dpart"][data-v="NUKE"]').length,
      }));
      check(d0.air && d0.aa && d0.air.dis && d0.aa.dis && /Rotori/.test(d0.airTxt) && /da ricercare/.test(d0.airTxt) && d0.bomber === 0,
        `${name}: in Progetta «Rotori» e «Contraerea» sono spenti «da ricercare», il bombardiere non c'è («${d0.airTxt}»)`);
      await page.evaluate(() => { const E = window.__wz.engine; for (const t of E.TECH) E.S.tech[0][t.id] = true; });
      await page.waitForTimeout(350);
      for (const [k, v] of [['c', 'M'], ['p', 'AIR'], ['w', 'AA']]) await press(page, touch, `#tabbody [data-act="dpart"][data-k="${k}"][data-v="${v}"]`);
      const d1 = await page.evaluate(() => ({ draft: window.__wz.ui.draft, pn: __ae.txt('#tabbody .pn') }));
      await press(page, touch, '#tabbody [data-act="dsave"]');
      const saved = await page.evaluate(() => window.__wz.engine.S.designs.map(d => d.c + d.p + d.w));
      check(d1.draft.p === 'AIR' && d1.draft.w === 'AA' && /Rotori/.test(d1.pn || '') && saved.includes('MAIRAA'),
        `${name}: con la ricerca si compone e si salva un progetto con i rotori e la contraerea («${d1.pn}», progetti ${saved.join(', ')})`);
    }

    // 3. Produzione: fabbrica senza i progetti con i rotori, aeroporto solo con quelli, voce del bombardiere.
    let ids = {};
    {
      ids = await page.evaluate(() => {
        __ae.reset(); const E = window.__wz.engine;
        for (const t of E.TECH) if (t.id !== 'nuke') E.S.tech[0][t.id] = true;
        E.S.designs.push({ c: 'M', p: 'AIR', w: 'RK' }, { c: 'H', p: 'T', w: 'CN75' }, { c: 'L', p: 'AIR', w: 'MG' });
        const fac = __ae.struct('factory'), af = __ae.struct('airfield');
        return { fac, af, flies: E.S.designs.map((d, i) => E.PROPS[d.p].air ? i : -1).filter(i => i >= 0), ground: E.S.designs.map((d, i) => E.PROPS[d.p].air ? -1 : i).filter(i => i >= 0) };
      });
      await tab(page, touch, 'prod');
      const list = () => page.evaluate(() => ({ items: [...document.querySelectorAll('#tabbody [data-act="prod"]')].map(b => +b.dataset.i), bomb: __ae.item('#tabbody [data-act="bomb"]'), chip: +(document.querySelector('#tabbody .chip.on') || {}).dataset?.id, hint: __ae.txt('#tabbody .hint.small:last-child') }));
      await press(page, touch, `#tabbody [data-act="producer"][data-id="${ids.fac}"]`);
      const f = await list();
      check(f.chip === ids.fac && f.items.length === ids.ground.length && f.items.every(i => ids.ground.includes(i)) && !f.bomb,
        `${name}: la fabbrica offre solo i progetti a terra (${f.items.length} di ${ids.ground.length + ids.flies.length}), niente rotori né bombardiere`);
      await press(page, touch, `#tabbody [data-act="producer"][data-id="${ids.af}"]`);
      await page.waitForTimeout(250);
      const a = await list();
      const why0 = await page.evaluate(af => window.__wz.engine.bomberBlockReason(0, window.__wz.engine.ent(af)), ids.af);
      check(a.chip === ids.af && a.items.length === ids.flies.length && a.items.every(i => ids.flies.includes(i)),
        `${name}: l'aeroporto offre solo i progetti con i rotori (${a.items.length}/${ids.flies.length})`);
      check(a.bomb && a.bomb.dis && why0 && a.bomb.ds === why0,
        `${name}: «Bombardiere strategico» spento con il motivo del motore («${a.bomb && a.bomb.ds}», motore «${why0}»)`);
      await page.evaluate(() => { window.__wz.engine.S.tech[0].nuke = true; });
      await page.waitForTimeout(450);
      const b = await list();
      // computer: la voce descrive la bomba; telefono (tessere): costo e tempo, senza il riquadro del motivo
      check(b.bomb && !b.bomb.dis && (lb ? !b.bomb.why && /1500 di gasolio, 120 secondi$/.test(b.bomb.aria || '') : /^Porta la bomba atomica/.test(b.bomb.ds)),
        `${name}: dopo il Programma Atomo il bombardiere è disponibile («${b.bomb && (lb ? b.bomb.aria : b.bomb.ds)}»)`);
      if (b.bomb && !b.bomb.dis) await press(page, touch, '#tabbody [data-act="bomb"]');
      await press(page, touch, `#tabbody [data-act="prod"][data-i="${ids.flies[0]}"]`);
      await page.waitForTimeout(400);
      const c = await list();
      const q = await page.evaluate(af => window.__wz.engine.ent(af).queue.map(x => (x.bomber ? 'B:' : '') + x.d.c + x.d.p + x.d.w), ids.af);
      check(q.length === 2 && q[0] === 'B:BMBAIRNUKE' && /AIR/.test(q[1]) && c.bomb && c.bomb.dis && /Un solo bombardiere/.test(c.bomb.ds),
        `${name}: con un ${how} il bombardiere e un elicottero vanno in coda all'aeroporto; poi la voce dice «${c.bomb && c.bomb.ds}» (coda ${q.join(', ')})`);
      const refuse = await page.evaluate(([fac, i]) => { const E = window.__wz.engine; return E.enqueue(E.ent(fac), E.S.designs[i], 0); }, [ids.fac, ids.flies[0]]);
      check(refuse === false, `${name}: il motore rifiuta un progetto con i rotori in fabbrica`);
      // fine della produzione
      const made = await page.evaluate(af => {
        const E = window.__wz.engine, s = E.ent(af);
        for (let k = 0; k < 3 && s.queue.length; k++) { s.queue[0].t = s.queue[0].total - 0.01; __ae.run(1); }
        const us = E.S.ents.filter(e => e.kind === 'unit' && e.owner === 0 && !e.dead && e.air);
        return { heli: (us.find(u => !u.bomber) || {}).id, bomber: (us.find(u => u.bomber) || {}).id, n: us.length, left: s.queue.length };
      }, ids.af);
      ids.heli = made.heli; ids.bomber = made.bomber;
      await page.waitForTimeout(300);
      const ts = await toasts(page);
      check(made.heli && made.bomber && made.left === 0, `${name}: l'aeroporto produce l'elicottero e il bombardiere (aerei in campo ${made.n})`);
      todo(ts.some(t => /Bombardiere strategico pronto/.test(t.t)), `${name}: avviso «Bombardiere strategico pronto» (${JSON.stringify(ts.map(t => t.t).slice(-3))})`);
    }

    // 4. L'elicottero vola ed è disegnato, con l'ombra; il bombardiere anche.
    if (ids.heli) {
      const st = await page.evaluate(id => {
        const W = window.__wz, E = W.engine, u = E.ent(id), T = E.TILE;
        const x0 = u.x, y0 = u.y; E.cmdMove([u], u.x + 8 * T, u.y + 3 * T);
        __ae.run(2); __ae.center(u.x, u.y); W.air();
        return { x0, y0, x: u.x, y: u.y, air: u.air };
      }, ids.heli);
      await page.waitForTimeout(600);
      const g = await page.evaluate(() => ({ air: window.__wz.air(), gfx: window.__wz.gfx().air }));
      check(st.air && Math.hypot(st.x - st.x0, st.y - st.y0) > 40 && g.air.drawn > 0 && g.air.shadows > 0 && g.air.maxAlt > 0,
        `${name}: l'elicottero vola (${Math.round(Math.hypot(st.x - st.x0, st.y - st.y0))} px in 2 s) ed è disegnato con l'ombra (${JSON.stringify(g.air)})`);
      check(g.gfx && typeof g.gfx.drawn === 'number', `${name}: renderState().air riporta gli aerei disegnati (${JSON.stringify(g.gfx)})`);
      await page.evaluate(id => { const u = window.__wz.engine.ent(id); __ae.center(u.x, u.y); }, ids.bomber);
      await page.waitForTimeout(500);
      const gb = await page.evaluate(() => window.__wz.air());
      check(gb.bombers > 0, `${name}: il bombardiere strategico è disegnato (${JSON.stringify(gb)})`);
      await page.screenshot({ path: path.join(outDir, `${name}-aerei-volo.png`) });
    }

    // 5. «Sgancia».
    let target = null;
    if (ids.bomber) {
      const base = await page.evaluate(() => { const h = __ae.hq(); return { x: h.x, y: h.y }; });
      // pulsante della barra visibile con un bombardiere pronto
      await page.evaluate(() => { window.__wz.ui.sel = []; __ae.center(__ae.hq().x, __ae.hq().y); });
      await page.waitForTimeout(400);
      const vis = await page.locator('#btnNuke').isVisible();
      check(vis, `${name}: con un bombardiere pronto c'è il pulsante «Sgancia» nella barra`);
      if (vis) await press(page, touch, '#btnNuke');
      const on1 = await page.evaluate(() => ({ nuke: window.__wz.ui.nuke, sel: window.__wz.ui.sel.slice(), aim: window.__wz.ui.aim, pressed: document.getElementById('btnNuke').getAttribute('aria-pressed') }));
      check(on1.nuke === ids.bomber && on1.sel.includes(ids.bomber) && on1.pressed === 'true' && (!lb || !!on1.aim),
        `${name}: «Sgancia» dalla barra accende la mira sul bombardiere${lb ? ' con il mirino al centro' : ''} (mira ${on1.nuke}, selezione ${on1.sel.join(',')})`);
      if (!lb) {
        // Esc annulla; B la riaccende; il clic destro annulla
        await page.keyboard.press('Escape'); await page.waitForTimeout(100);
        const e1 = await page.evaluate(() => window.__wz.ui.nuke);
        await page.keyboard.press('b'); await page.waitForTimeout(100);
        const e2 = await page.evaluate(() => window.__wz.ui.nuke);
        const at = await page.evaluate(([x, y]) => __ae.scr(x, y), [base.x + 200, base.y + 120]);
        await page.mouse.click(at.x, at.y, { button: 'right' }); await page.waitForTimeout(100);
        const e3 = await page.evaluate(() => ({ nuke: window.__wz.ui.nuke, order: window.__wz.engine.ent(window.__wz.ui.sel[0] || 0)?.order?.t }));
        check(e1 === 0 && e2 === ids.bomber && e3.nuke === 0, `${name}: Esc annulla «Sgancia», il tasto B la riaccende, il clic destro la annulla (${e1} → ${e2} → ${e3.nuke})`);
        // sopra la propria base: cerchio rosso e «Colpirai anche i tuoi»
        await page.keyboard.press('b'); await page.waitForTimeout(80);
        const hq = await page.evaluate(([x, y]) => __ae.scr(x, y), [base.x, base.y]);
        await page.mouse.move(hq.x, hq.y); await page.waitForTimeout(80);
        await page.evaluate(() => __ae.clearTexts()); await page.waitForTimeout(400);
        const tx1 = await page.evaluate(() => __ae.texts());
        check(tx1.includes('Colpirai anche i tuoi') && tx1.includes('Sgancia: scegli il punto (Esc annulla)'),
          `${name}: col puntatore sulla propria base il mirino avvisa «Colpirai anche i tuoi» e la scritta d'aiuto dice «Esc annulla»`);
        await page.screenshot({ path: path.join(outDir, `${name}-sgancia-sui-tuoi.png`) });
        // lontano dalla base: niente avviso, il clic sgancia
        target = await page.evaluate(() => { const E = window.__wz.engine, T = E.TILE; const x = 34 * T, y = 30 * T; __ae.center(x, y); return { x, y }; });
        await page.waitForTimeout(150);
        const tp = await page.evaluate(([x, y]) => __ae.scr(x, y), [target.x, target.y]);
        await page.mouse.move(tp.x, tp.y); await page.waitForTimeout(80);
        await page.evaluate(() => __ae.clearTexts()); await page.waitForTimeout(350);
        const tx2 = await page.evaluate(() => __ae.texts());
        await page.screenshot({ path: path.join(outDir, `${name}-sgancia-mira.png`) });
        await page.mouse.click(tp.x, tp.y); await page.waitForTimeout(150);
        const o = await page.evaluate(id => ({ order: window.__wz.engine.ent(id).order, nuke: window.__wz.ui.nuke }), ids.bomber);
        check(!tx2.includes('Colpirai anche i tuoi') && o.nuke === 0 && o.order.t === 'nuke' && Math.hypot(o.order.x - target.x, o.order.y - target.y) < 40,
          `${name}: lontano dalla base niente avviso e il clic sgancia sul punto (ordine ${o.order.t} su ${Math.round(o.order.x)},${Math.round(o.order.y)})`);
      } else {
        // telefono: il mirino si sposta con un tocco sulla propria base → avviso nella barra; ✕ annulla
        await page.waitForTimeout(250);
        await tapWorld(page, true, base.x, base.y);
        await page.waitForTimeout(300);
        const pb = await page.evaluate(() => ({ hidden: document.getElementById('placebar').hidden, nuke: document.getElementById('placebar').classList.contains('nuke'), bad: document.getElementById('placebar').classList.contains('bad'), why: __ae.txt('#pbInfo .pbw'), head: __ae.txt('#pbInfo b'), aim: window.__wz.ui.aim }));
        check(!pb.hidden && pb.nuke && pb.bad && pb.head === 'Sgancia' && /^Colpirai anche i tuoi: \d+ edific(io|i)( e \d+ mezz[oi])?$/.test(pb.why || '') && Math.hypot(pb.aim.x - base.x, pb.aim.y - base.y) < 40,
          `${name}: un tocco sulla propria base porta lì il mirino e la barra dice «${pb.why}» in rosso`);
        await page.screenshot({ path: path.join(outDir, `${name}-sgancia-sui-tuoi.png`) });
        await press(page, true, '#btnPlaceNo'); await page.waitForTimeout(200);
        const x1 = await page.evaluate(() => ({ nuke: window.__wz.ui.nuke, bar: document.getElementById('placebar').hidden, order: window.__wz.engine.S.ents.find(e => e.bomber).order.t }));
        check(x1.nuke === 0 && x1.bar && x1.order !== 'nuke', `${name}: ✕ annulla «Sgancia» senza sganciare (barra ${x1.bar ? 'chiusa' : 'aperta'})`);
        // dalla scheda del bombardiere: selezione, cassetto, «Sgancia»
        await page.evaluate(id => { window.__wz.ui.sel = [id]; }, ids.bomber);
        await page.waitForTimeout(350);
        if (!(await page.locator('#sel [data-act="nuke"]').isVisible())) { await press(page, true, '#selCount'); await page.waitForTimeout(400); }
        const card = await page.locator('#sel [data-act="nuke"]').isVisible();
        if (card) await press(page, true, '#sel [data-act="nuke"]');
        await page.waitForTimeout(400);
        const c1 = await page.evaluate(() => ({ nuke: window.__wz.ui.nuke, aim: !!window.__wz.ui.aim, drawer: window.__wz.ui.drawer }));
        check(card && c1.nuke === ids.bomber && c1.aim, `${name}: «Sgancia» anche dalla scheda del bombardiere (mira ${c1.nuke}, cassetto ${c1.drawer || 'chiuso'})`);
        // lontano dalla base: tocco, nessun avviso, ✓ sgancia
        target = await page.evaluate(() => { const E = window.__wz.engine, T = E.TILE; const x = 34 * T, y = 30 * T; __ae.center(x, y); return { x, y }; });
        await page.waitForTimeout(250);
        await tapWorld(page, true, target.x, target.y);
        await page.waitForTimeout(300);
        const pb2 = await page.evaluate(() => ({ bad: document.getElementById('placebar').classList.contains('bad'), why: __ae.txt('#pbInfo .pbw'), aim: window.__wz.ui.aim, order: window.__wz.engine.S.ents.find(e => e.bomber).order.t }));
        await page.screenshot({ path: path.join(outDir, `${name}-sgancia-mira.png`) });
        check(!pb2.bad && !/Colpirai/.test(pb2.why || '') && pb2.order !== 'nuke', `${name}: lontano dalla base il mirino non avvisa e il tocco non sgancia prima di ✓ («${pb2.why}»)`);
        await press(page, true, '#btnPlaceOk'); await page.waitForTimeout(200);
        const o = await page.evaluate(id => ({ order: window.__wz.engine.ent(id).order, nuke: window.__wz.ui.nuke, bar: document.getElementById('placebar').hidden }), ids.bomber);
        check(o.nuke === 0 && o.bar && o.order.t === 'nuke' && Math.hypot(o.order.x - target.x, o.order.y - target.y) < 40,
          `${name}: ✓ sgancia sul mirino (ordine ${o.order.t} su ${Math.round(o.order.x)},${Math.round(o.order.y)}, barra ${o.bar ? 'chiusa' : 'aperta'})`);
      }

      // volo, sgancio, conto alla rovescia 4-3-2-1, esplosione del motore
      const fly = await page.evaluate(id => { const E = window.__wz.engine, u = E.ent(id); const ok = __ae.run(120, () => u.spent || u.dead); return { ok, spent: !!u.spent, nukes: E.S.nukes.map(n => n.state), t: E.S.time }; }, ids.bomber);
      check(fly.ok && fly.spent && fly.nukes.includes('fall'), `${name}: il bombardiere raggiunge il punto e sgancia (bombe ${fly.nukes.join(', ')})`);
      const digits = [];
      if (target) {
        await page.evaluate(([x, y]) => __ae.center(x, y), [target.x, target.y]);
        for (let s = 0; s < 4; s++) {
          await page.evaluate(() => __ae.clearTexts()); await page.waitForTimeout(220);
          const d = await page.evaluate(() => window.__texts.filter(x => /54px/.test(x.f) && /^\d$/.test(x.t)).map(x => x.t));
          const fx = await page.evaluate(() => window.__wz.nukeFx().drops.map(d => d.left));
          digits.push({ d: [...new Set(d)].join(''), left: fx.join(',') });
          if (s === 0) await page.screenshot({ path: path.join(outDir, `${name}-atomica-conto.png`) });
          await page.evaluate(() => __ae.run(1));
        }
      }
      check(digits.map(x => x.d).join('-') === '4-3-2-1', `${name}: conto alla rovescia 4-3-2-1 sul punto d'impatto (${digits.map(x => `${x.d || '·'} [${x.left}]`).join(' ')})`);
      const boom = await page.evaluate(() => { const E = window.__wz.engine; __ae.run(1.5, () => E.S.nukes.some(n => n.state === 'zone')); return { zone: E.S.nukes.find(n => n.state === 'zone'), fx: window.__wz.nukeFx() }; });
      check(!!boom.zone && boom.fx.booms >= 1 && boom.fx.blasts.length === 1 && boom.fx.zones.length === 1,
        `${name}: la bomba esplode (esplosioni ${boom.fx.booms}, fasi in corso ${boom.fx.blasts.map(b => b.phase).join(',')}, zone ${boom.fx.zones.length})`);

      // 6a. Salvataggio con la zona radioattiva attiva (prima di far andare l'effetto)
      const snap = await page.evaluate(k => { window.__wz.ui.overlay = null; const s = window.__snapFn(); sessionStorage.setItem(k, JSON.stringify(s)); return { n: s.S.nukes.length, zone: s.S.nukes.find(n => n.state === 'zone'), time: s.S.time, raw: JSON.stringify(s) }; }, SNAP);
      // Il salvataggio arriva alla pagina ricaricata anche con un secondo script d'avvio (dopo initScript): quello in
      // sessionStorage a volte si perde con page.reload() (visto in orizzontale nella prova completa: «salvataggio assente»).
      await page.addInitScript(raw => { window.claude.hot.data = JSON.parse(raw); }, snap.raw);
      // l'effetto vero parte con il lampo e finisce, passando per le sue fasi
      await page.evaluate(() => { window.__wz.ui.paused = false; });
      await page.evaluate(() => __ae.frame());
      const fl = await page.evaluate(() => ({ white: __ae.whiteShare(), shake: window.__wz.fxs.shake, flash: window.__wz.nukeFx().flash }));
      check(fl.white > 0.6 && fl.shake > 0, `${name}: l'esplosione parte con il lampo a tutto schermo e la scossa (bianco ${Math.round(fl.white * 100)}% della tela, scossa ${fl.shake.toFixed(1)})`);
      const w = await watchBlast(page, 26000, () => page.screenshot({ path: path.join(outDir, `${name}-atomica-fungo.png`) }));
      check(w.ended && ['lampo', 'palla di fuoco', 'fungo', 'cenere'].every(p => w.phases.includes(p)),
        `${name}: l'effetto atomico passa per le sue fasi e finisce (${w.phases.join(' → ')}, ${(w.ms / 1000).toFixed(1)} s)`);
      await page.screenshot({ path: path.join(outDir, `${name}-atomica-dopo.png`) });

      // 6b. Ricarica dal salvataggio: zona radioattiva di nuovo nello stato e nel disegno, radiazione che continua.
      await page.reload(); await page.waitForTimeout(800);
      await page.evaluate(installHelpers);
      const re = await page.evaluate(() => { const W = window.__wz, E = W.engine; return { ov: W.ui.overlay, paused: W.ui.paused, nukes: E.S.nukes.map(n => ({ state: n.state, x: n.x, y: n.y, t: n.t })), time: E.S.time, fx: W.nukeFx() }; });
      const z = re.nukes.find(n => n.state === 'zone');
      if (re.ov) {
        // diagnosi: perché la partita salvata non si è ripresa (il client ricomincia dal menu se loadState fallisce)
        const why = await page.evaluate(k => {
          const raw = sessionStorage.getItem(k) || (window.claude.hot.data && window.claude.hot.data.S ? JSON.stringify(window.claude.hot.data) : null); if (!raw) return 'salvataggio assente';
          let d; try { d = JSON.parse(raw); } catch (e) { return 'JSON non valido: ' + e.message; }
          try { window.__wz.engine.loadState(d.S); return `loadState riuscito a mano (${raw.length} caratteri)`; } catch (e) { return `loadState: ${e.name}: ${e.message} @ ${String(e.stack).split('\n').slice(1, 3).join(' ')}`; }
        }, SNAP);
        console.log(`  (ricarica: schermata «${re.ov}»; ${why})`);
        const raw = await page.evaluate(k => sessionStorage.getItem(k), SNAP);
        if (raw) { writeFileSync(path.join(outDir, `${name}-aerei-salvataggio-fallito.json`), raw); console.log(`  (salvataggio in tests/e2e/out/${name}-aerei-salvataggio-fallito.json)`); }
      }
      check(!re.ov && re.paused && z && snap.zone && z.x === snap.zone.x && z.y === snap.zone.y && z.t === snap.zone.t && re.fx.zones.length === 1 && re.fx.zones[0].left > 50,
        `${name}: dopo la ricarica la partita riprende in pausa con la zona radioattiva (resta ${re.fx.zones[0] ? re.fx.zones[0].left : '–'} s) ridisegnata`);
      const rad = await page.evaluate(() => {
        const E = window.__wz.engine, z = E.S.nukes.find(n => n.state === 'zone'); if (!z) return null;
        const u = E.makeUnit(0, { c: 'H', p: 'T', w: 'MG' }, z.x + 10, z.y), h0 = u.hp; __ae.center(z.x, z.y);
        __ae.run(2); return { lost: h0 - u.hp };
      });
      check(rad && rad.lost > 10 && rad.lost < 25, `${name}: nella zona radioattiva ricaricata un mezzo perde punti (${rad ? rad.lost.toFixed(1) : '–'} in 2 s, attesi 16)`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(outDir, `${name}-atomica-zona-ricaricata.png`) });
      const endZ = await page.evaluate(() => { const E = window.__wz.engine; const ok = __ae.run(70, () => !E.S.nukes.length); return { ok, left: E.S.nukes.length }; });
      await page.evaluate(() => { window.__wz.ui.paused = false; });
      await page.waitForTimeout(2800);
      const fz = await page.evaluate(() => window.__wz.nukeFx().zones.length);
      check(endZ.ok && fz === 0, `${name}: la zona radioattiva finisce dopo 60 s e sparisce dal disegno (bombe ${endZ.left}, zone disegnate ${fz})`);
      await page.evaluate(k => sessionStorage.removeItem(k), SNAP);
    }

    // 7. Bombardiere nemico: allarme al decollo, freccia, minimappa, sirena; sgancio con il conto alla rovescia.
    {
      // dopo la ricarica l'audio riparte solo con un gesto (un tasto qualsiasi)
      await page.keyboard.press('Shift'); await page.waitForTimeout(150);
      const en = await page.evaluate(() => {
        __ae.reset(); const W = window.__wz, E = W.engine;
        E.S.tech[1].nuke = true; E.S.tech[1].prAIR = true; E.S.res[1] = 20000;
        const af = __ae.struct('airfield', 1);
        const ok = E.queueBomber(1, af); E.ent(af).queue[0].t = E.ent(af).queue[0].total - 0.01;
        __ae.center(__ae.hq().x, __ae.hq().y); __ae.clearTexts();
        return { af, ok, played: W.audio().played };
      });
      await page.waitForTimeout(200);
      const out = await page.evaluate(() => { __ae.run(0.5); const u = window.__wz.engine.S.ents.find(e => e.bomber && e.owner === 1 && !e.dead); return u ? { id: u.id, x: u.x, y: u.y } : null; });
      await page.waitForTimeout(500);
      const al = await page.evaluate(b => ({ arrows: [...document.querySelectorAll('.nukearrow')].map(e => ({ hidden: e.hidden, vis: e.getBoundingClientRect().width > 0 })), red: b ? __ae.miniRed(b.x, b.y) : 0, played: window.__wz.audio().played, ctx: window.__wz.audio().ctx }), out);
      const ts = await toasts(page);
      const alarm = ts.find(t => /Allarme: un bombardiere atomico nemico è decollato/.test(t.t));
      check(en.ok && out && alarm && alarm.go, `${name}: al decollo del bombardiere nemico l'avviso «${alarm ? alarm.t : 'assente'}» è toccabile`);
      check(al.arrows.length === 1 && !al.arrows[0].hidden && al.arrows[0].vis, `${name}: freccia al bordo verso il bombardiere nemico fuori vista (${JSON.stringify(al.arrows)})`);
      check(al.red > 3, `${name}: segno rosso del bombardiere nemico sulla minimappa (${al.red} pixel rossi)`);
      check(al.ctx === 'running' && al.played > en.played, `${name}: sirena al decollo (suoni ${en.played} → ${al.played}, audio ${al.ctx})`);
      await page.screenshot({ path: path.join(outDir, `${name}-allarme-bombardiere.png`) });
      if (alarm) {
        const loc = page.locator('#toasts .toast.go', { hasText: 'Allarme: un bombardiere atomico' }).first();
        const ov = await page.evaluate(() => window.__wz.ui.overlay);
        check(!ov, `${name}: nessuna schermata aperta sopra la partita prima del ${how} sull'avviso (${ov || 'nessuna'})`);
        try { if (touch) await loc.tap({ timeout: 3000 }); else await loc.click({ timeout: 3000 }); } catch (e) { console.log(`  (${how} sull'avviso non riuscito: ${e.message.split('\n')[0]})`); }
        await page.waitForTimeout(250);
        // la visuale si centra sul punto, ma vicino al bordo della mappa si ferma al bordo: basta che il punto sia sulla
        // mappa visibile (non coperto da barre o cassetti)
        const at = await page.evaluate(([x, y]) => __ae.scr(x, y), [alarm.x, alarm.y]);
        check(at.onMap && Math.hypot(alarm.x - out.x, alarm.y - out.y) < 200,
          `${name}: un ${how} sull'avviso porta in vista il bombardiere (punto dell'avviso ${at.onMap ? 'sulla mappa' : 'coperto da ' + at.under}, a ${Math.round(Math.hypot(alarm.x - out.x, alarm.y - out.y))} px dal bombardiere)`);
        await page.waitForTimeout(300);
        const hide = await page.evaluate(() => [...document.querySelectorAll('.nukearrow')].map(e => e.hidden));
        check(hide.length === 1 && hide[0] === true, `${name}: con il bombardiere in vista la freccia si nasconde`);
      }
      // sgancio sulla base del giocatore
      const dr = await page.evaluate(id => {
        const E = window.__wz.engine, h = __ae.hq(), u = E.ent(id);
        const ok = E.orderNuke(1, id, h.x, h.y); __ae.run(200, () => u.spent || u.dead);
        __ae.center(h.x, h.y); __ae.clearTexts();
        return { ok, spent: !!u.spent, x: h.x, y: h.y, hp: h.hp };
      }, out && out.id);
      await page.waitForTimeout(400);
      const cd = await page.evaluate(([x, y]) => ({ d: [...new Set(window.__texts.filter(t => /54px/.test(t.f) && /^\d$/.test(t.t)).map(t => t.t + ':' + t.c))], drops: window.__wz.nukeFx().drops, arrows: document.querySelectorAll('.nukearrow').length, red: __ae.miniRed(x, y, 20) }), [dr.x, dr.y]);
      const ts2 = await toasts(page);
      check(dr.ok && dr.spent && cd.drops.length === 1 && cd.drops[0].owner === 1 && cd.d.some(s => /^4:#ff6a54$/i.test(s)),
        `${name}: sgancio nemico sulla base: conto alla rovescia rosso sul punto d'impatto (${cd.d.join(' ')}, resta ${cd.drops[0] ? cd.drops[0].left : '–'} s)`);
      check(ts2.some(t => /Bomba atomica nemica sganciata.*4 secondi all’impatto/.test(t.t)), `${name}: avviso «Bomba atomica nemica sganciata… 4 secondi all’impatto!» (${JSON.stringify(ts2.map(t => t.t).slice(-2))})`);
      check(cd.arrows === 0 && cd.red > 10, `${name}: dopo lo sgancio la freccia del bombardiere sparisce e la minimappa segna il punto d'impatto (${cd.red} pixel rossi)`);
      await page.screenshot({ path: path.join(outDir, `${name}-allarme-conto.png`) });
      const hit = await page.evaluate(() => { const E = window.__wz.engine, h = __ae.hq(); __ae.run(5); return { hp: h ? h.hp : 0, dead: !h || h.dead, max: h ? h.max : 0, phase: E.S.phase }; });
      check(hit.dead || hit.hp < dr.hp, `${name}: la bomba nemica colpisce il comando (punti ${Math.round(dr.hp)} → ${Math.round(hit.hp)}${hit.dead ? ', distrutto' : ''})`);
      await page.evaluate(() => { window.__wz.ui.paused = false; });
      const w = await watchBlast(page);
      check(w.ended, `${name}: l'effetto della bomba nemica finisce (${w.phases.join(' → ')})`);
    }

    check(errors.length === 0, `${name}: nessun errore JavaScript né di console nelle prove di aerei e atomica${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
    await ctx.close();

    // 8. «riduci movimento»: niente lampo a tutto schermo né scossa; l'effetto parte e finisce.
    {
      const rctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
      const rp = await rctx.newPage();
      const rerr = [];
      rp.on('pageerror', e => rerr.push(e.message));
      rp.on('console', m => { if (m.type() === 'error') rerr.push('console: ' + m.text()); });
      await rp.addInitScript(initScript, SNAP);
      await rp.goto(url); await rp.waitForTimeout(300);
      await rp.locator('#ovStart').click();
      await rp.evaluate(installHelpers);
      await rp.evaluate(() => { __ae.reset(); window.__wz.ui.paused = false; window.__wz.fxs.shake = 0; });
      await rp.waitForTimeout(400);
      const r0 = await rp.evaluate(async () => {
        const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const p = window.__wz.nuke(); await __ae.frame();
        return { rm, p, white: __ae.whiteShare(), shake: window.__wz.fxs.shake, fx: window.__wz.nukeFx() };
      });
      await rp.waitForTimeout(250);
      const r1 = await rp.evaluate(() => ({ white: __ae.whiteShare(), shake: window.__wz.fxs.shake }));
      check(r0.rm && r0.fx.blasts.length === 1 && r0.white < 0.3 && r1.white < 0.3 && r0.shake === 0 && r1.shake === 0,
        `${name} (riduci movimento): l'atomica parte senza lampo a tutto schermo né scossa (bianco ${Math.round(r0.white * 100)}% e ${Math.round(r1.white * 100)}% della tela, scossa ${r0.shake}/${r1.shake})`);
      await rp.waitForTimeout(2500);
      await rp.screenshot({ path: path.join(outDir, `${name}-atomica-riduci-movimento.png`) });
      const w = await watchBlast(rp);
      check(w.ended && w.phases.includes('fungo'), `${name} (riduci movimento): l'effetto atomico finisce (${w.phases.join(' → ')})`);
      // anche con la caduta: conto alla rovescia e poi l'esplosione di prova
      await rp.evaluate(() => { __ae.clearTexts(); window.__wz.nuke(undefined, undefined, { state: 'drop', owner: 1 }); });
      await rp.waitForTimeout(400);
      const dd = await rp.evaluate(() => ({ drops: window.__wz.nukeFx().drops.length, d: window.__texts.filter(t => /54px/.test(t.f) && /^\d$/.test(t.t)).length }));
      const w2 = await watchBlast(rp, 32000);
      check(dd.drops === 1 && dd.d > 0 && w2.ended && w2.phases.length > 0, `${name} (riduci movimento): bomba di prova con il conto alla rovescia che poi esplode e finisce (${w2.phases.join(' → ')})`);
      check(rerr.length === 0, `${name} (riduci movimento): nessun errore JavaScript né di console${rerr.length ? ': ' + rerr.slice(0, 3).join(' | ') : ''}`);
      await rctx.close();
    }
  }
}

// Da sola: node tests/e2e/aerei.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
  const failures = [], known = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const todo = (ok, msg) => { if (!ok) known.push(msg); console.log(`${ok ? 'ok  ' : 'TODO'} ${msg}`); };
  const landscape = { ...devices['Pixel 7'], viewport: { width: 851, height: 393 }, screen: { width: 851, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']], ['telefono-orizzontale', landscape]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runAirChecks({ browser, url, check, todo, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (known.length) console.log(`\n${known.length} problemi noti (TODO):\n- ${known.join('\n- ')}`);
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli di aerei e atomica sono passati.');
}
