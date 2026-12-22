// La Vecchia di Villo (piano 11, «La Vecchia di Villo», al posto della moto) nel browser, su computer, telefono e
// telefono in orizzontale.
//   1. In operazione la Macchina distrutta lascia il posto alla Vecchia: scritta «ARRIVA LA VECCHIA DI VILLO», avviso,
//      pulsante di Villo con la Vecchia.
//   2. Vecchia distrutta: il pulsante dice «Macchina tra N s» (e un tocco lo ricorda con un avviso); dopo 60 s torna la
//      Macchina, alla distruzione successiva di nuovo la Vecchia.
//   3. Il colpo finale su almeno due boss per profilo (i cinque boss, sui tre profili): megalaser (fasi, raggio, scritta
//      «MEGALASER!»), poi cazzotto («CAZZOTTO!», impatto, boss che vola via), Vecchia ferma per tutto il colpo, lampo,
//      zoom e rallentatore, evento boss down con by: 'punch' e la vittoria.
//   4. Poligono: l'interruttore «La Vecchia» (accende anche Villo se è spento), il colpo finale al Colosso, «No» rimette
//      la Macchina.
//   5. «Riduci movimento»: niente lampo, niente zoom, niente rallentatore; il rapporto arriva.
//   6. Le scritte grandi restano dentro lo schermo a ogni fotogramma dell’animazione; sul telefono in orizzontale
//      «MEGALASER!» e «CAZZOTTO!» non coprono l’indicatore dell’obiettivo.
// Fasi disegnate: megalaser apre → carica → fuoco → raffredda; cazzotto frenata → scende → scatto → carica → impatto →
// torna → risale; engineStage (dal motore) laser → punch.
// Sempre: nessuno scorrimento orizzontale sul telefono, nessun errore JavaScript né di console.
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/vecchia.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { installHelpers, press, startOp, backToOps } from './operazioni.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const KEY = 'wz.operazioni';
const RAGE = 'ARRIVA LA VECCHIA DI VILLO', LASER = 'MEGALASER!', PUNCH_T = 'CAZZOTTO!';
// Boss del colpo finale per profilo: il Colosso ovunque (con il ciclo Vecchia → Macchina → Vecchia), poi gli altri
// quattro divisi tra i profili, così ogni boss prende il suo colpo finale almeno una volta.
const PUNCH = { desktop: ['ferro-sul-serra', 'ali-nere', 'cuore-d-acciaio'], telefono: ['ferro-sul-serra', 'acque-nere'], 'telefono-orizzontale': ['ferro-sul-serra', 'binario-morto'] };
const BOSS = { 'ferro-sul-serra': 'colosso', 'binario-morto': 'treno', 'acque-nere': 'leviatano', 'cuore-d-acciaio': 'fortezza', 'ali-nere': 'avvoltoio' };

// Strumenti dentro la pagina (dopo installHelpers di operazioni.mjs).
function installVecchia() {
  const W = window.__wz, E = W.engine, T = E.TILE;
  const hero = () => (E.S.hero && E.S.hero.id ? E.ent(E.S.hero.id) : null);
  const boss = () => E.S.ents.find(e => e.boss && !e.dead) || null;
  // distanza dal bordo del boss come nel motore: rettangolo per il boss fisso, scafo e parti per gli altri
  const gap = (x, y, b) => {
    if (b.fixed) { const x0 = b.tx * T, y0 = b.ty * T, x1 = x0 + b.w * T, y1 = y0 + b.h * T; return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)); }
    let g = Math.hypot(x - b.x, y - b.y) - b.rad;
    for (const p of b.parts) if (!p.dead) g = Math.min(g, Math.hypot(x - b.x - p.x, y - b.y - p.y) - T / 2);
    return Math.max(0, g);
  };
  window.__vePrev = window.__ve;
  const st = window.__ve = {
    downs: [], heroEv: [],
    hero, boss,
    killHero() { const h = hero(); if (h) E.kill(h, 1, 0); return !!h; },
    // Porta la Vecchia su una casella di terra a portata del colpo finale (portata 4 caselle: si sta tra 2 e 3,5).
    nearBoss() {
      const u = hero(), b = boss(); if (!u || !b) return null;
      const bx = Math.floor(b.x / T), by = Math.floor(b.y / T);
      for (let r = 0; r <= 16; r++) for (let ty = by - r; ty <= by + r; ty++) for (let tx = bx - r; tx <= bx + r; tx++) {
        if (Math.max(Math.abs(tx - bx), Math.abs(ty - by)) !== r || tx < 1 || ty < 1 || tx >= E.MW - 1 || ty >= E.MH - 1 || !E.passable(tx, ty, false)) continue;
        const x = (tx + 0.5) * T, y = (ty + 0.5) * T, g = gap(x, y, b) / T;
        if (g >= 2 && g <= 3.5) { u.x = u.gx = x; u.y = u.gy = y; u.path = null; u.order = { t: 'idle' }; __op.center(x, y); return +g.toFixed(2); }
      }
      return null;
    },
    // Registra a ogni fotogramma lo stato della Vecchia e del boss colpito.
    watch() {
      const w = st.w = { flash: 0, zoom: false, slow: false, lstages: [], pstages: [], engine: [], fired: false, beam: false, hit: false, banners: [], knock: null, knockMax: 0, shards: 0, frames: 0, bannerRm: false, moved: 0, x: null, y: null };
      const tick = () => {
        if (st.w !== w) return;
        const m = W.vecchia(), bs = W.boss();
        w.frames++;
        w.flash = Math.max(w.flash, m.flash); w.zoom ||= m.zoom; w.slow ||= m.slow;
        if (m.punching) { if (w.x == null) { w.x = m.x; w.y = m.y; } else w.moved = Math.max(w.moved, Math.hypot(m.x - w.x, m.y - w.y)); }
        if (m.engineStage && !w.engine.includes(m.engineStage)) w.engine.push(m.engineStage);
        if (m.laser) { if (m.laser.stage && !w.lstages.includes(m.laser.stage)) w.lstages.push(m.laser.stage); w.fired ||= !!m.laser.fired; w.beam ||= !!m.laser.beam; }
        if (m.punch) { if (m.punch.stage && !w.pstages.includes(m.punch.stage)) w.pstages.push(m.punch.stage); w.hit ||= !!m.punch.hit; }
        if (m.banner && !w.banners.includes(m.banner)) w.banners.push(m.banner);
        const bn = document.getElementById('vecchiaBanner'); if (bn && !bn.hidden && bn.classList.contains('rm')) w.bannerRm = true;
        if (bs.knock) { w.knock = w.knock || bs.knock.key; w.knockMax = Math.max(w.knockMax, bs.knock.pieces); }
        w.shards = Math.max(w.shards, bs.shards);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    stop() { const w = st.w; st.w = null; return w; },
    heroBtn() {
      const b = document.getElementById('btnHero');
      return b ? { text: b.querySelector('span')?.textContent, vecchia: b.classList.contains('vecchia'), hero: b.classList.contains('hero'), down: b.classList.contains('down'), long: b.classList.contains('long'), icon: b.querySelector('svg')?.dataset.k, label: b.getAttribute('aria-label'), shown: __op.shown(b) } : null;
    },
  };
  E.onEvent((t, d) => { if (t === 'boss' && d.state === 'down') st.downs.push(d.by || null); if (t === 'hero') st.heroEv.push(d.state); });
  // Scritte grandi: a ogni fotogramma in cui si vedono (opacità > 0,05) il riquadro della scritta, con la sua
  // animazione, rispetto allo schermo e all'indicatore dell'obiettivo. Per testo: fotogrammi, estremi, sovrapposizioni.
  st.bn = (window.__vePrev && window.__vePrev.bn) || {};
  const sample = () => {
    const bn = document.getElementById('vecchiaBanner'), sp = bn && !bn.hidden && bn.querySelector('span');
    if (sp && +getComputedStyle(sp).opacity > 0.05) {
      const r = sp.getBoundingClientRect(), k = sp.textContent, o = document.getElementById('objective');
      const B = window.__ve.bn, b = B[k] ||= { frames: 0, minL: 1e9, maxR: -1e9, minT: 1e9, maxB: -1e9, vw: innerWidth, vh: innerHeight, objFrames: 0, overlap: 0, cls: [] };
      b.frames++; b.minL = Math.min(b.minL, Math.round(r.left)); b.maxR = Math.max(b.maxR, Math.round(r.right)); b.minT = Math.min(b.minT, Math.round(r.top)); b.maxB = Math.max(b.maxB, Math.round(r.bottom));
      for (const c of ['rage', 'laser', 'punch']) if (bn.classList.contains(c) && !b.cls.includes(c)) b.cls.push(c);
      if (o && __op.shown(o)) {
        const q = o.getBoundingClientRect(); b.objFrames++;
        if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) b.overlap++;
      }
    }
    requestAnimationFrame(sample);
  };
  if (!window.__veSampling) { window.__veSampling = true; requestAnimationFrame(sample); }
}
// Controlli sulle scritte grandi campionate (installVecchia): dentro lo schermo, con la classe giusta; con obj anche
// lontane dall'obiettivo («MEGALASER!» e «CAZZOTTO!»).
async function checkBanners(page, name, check, obj) {
  const bn = await ev(page, () => window.__ve.bn);
  for (const [k, cls] of [[RAGE, 'rage'], [LASER, 'laser'], [PUNCH_T, 'punch']]) {
    const b = bn[k];
    check(b && b.frames >= 5 && b.minL >= 0 && b.maxR <= b.vw && b.minT >= 0 && b.maxB <= b.vh && b.cls.join() === cls,
      `${name}: la scritta «${k}» (classe ${b ? b.cls.join(',') : '-'}) resta dentro lo schermo durante l’animazione (${b ? `${b.frames} fotogrammi, x ${b.minL}–${b.maxR} su ${b.vw}, y ${b.minT}–${b.maxB} su ${b.vh}` : 'mai vista'})`);
  }
  if (obj) for (const k of [LASER, PUNCH_T]) {
    const b = bn[k];
    check(b && b.objFrames >= 5 && b.overlap === 0, `${name}: «${k}» non copre l’indicatore dell’obiettivo (${b ? `${b.overlap} fotogrammi sovrapposti su ${b.objFrames} con l’obiettivo in vista` : 'mai vista'})`);
  }
}

const ev = (page, fn, arg) => page.evaluate(fn, arg);
const hScroll = page => ev(page, () => document.documentElement.scrollWidth > window.innerWidth + 0.5);
const isLb = page => ev(page, () => document.documentElement.classList.contains('lb'));

// Arrivo della Vecchia dopo la distruzione della Macchina (scritta, avviso, pulsante). Restituisce lo stato letto.
async function vecchiaArrives(page, name, id, check, n = 1) {
  await ev(page, () => { __op.clearToasts(); __ve.killHero(); });
  const ok = await page.waitForFunction(() => window.__wz.vecchia().present, null, { timeout: 3000 }).then(() => true, () => false);
  // il pulsante si aggiorna con l'interfaccia (al più qualche fotogramma dopo)
  await page.waitForFunction(() => { const b = __ve.heroBtn(); return b && b.vecchia && b.icon === 'vecchia'; }, null, { timeout: 1500 }).catch(() => {});
  const a = await ev(page, () => {
    const m = window.__wz.vecchia(), bn = document.getElementById('vecchiaBanner');
    return { m: { arrivals: m.arrivals, banner: m.banner, present: m.present }, bannerShown: !!bn && __op.shown(bn), rage: !!bn && bn.classList.contains('rage'), hero: window.__wz.hero().vecchia, toasts: __op.toasts(), btn: __ve.heroBtn() };
  });
  check(ok && a.m.present && a.hero === true && a.m.arrivals === n && a.m.banner === RAGE && a.bannerShown && a.rage && a.toasts.some(t => t.includes('Villo è nei guai: arriva la Vecchia!')),
    `${name}: ${id}: la Macchina distrutta lascia il posto alla Vecchia${n > 1 ? ' (di nuovo)' : ''}: scritta «${a.m.banner}», avviso, arrivi ${a.m.arrivals}`);
  check(a.btn && a.btn.shown && a.btn.hero && a.btn.vecchia && a.btn.icon === 'vecchia' && a.btn.text === 'Villo' && /La Vecchia di Villo/.test(a.btn.label),
    `${name}: ${id}: il pulsante di Villo mostra la Vecchia («${a.btn && a.btn.label}»)`);
  return a;
}
// Colpo finale (megalaser e cazzotto) al boss dell'operazione fino alla vittoria. rm: con «riduci movimento».
async function strikeToWin(page, name, id, check, shot, rm = false) {
  const key = BOSS[id];
  await ev(page, () => { __ve.downs.length = 0; __ve.watch(); });
  const g = await ev(page, () => __ve.nearBoss());
  const started = await page.waitForFunction(() => window.__wz.vecchia().punching, null, { timeout: 4000 }).then(() => true, () => false);
  const p0 = await ev(page, () => { const m = window.__wz.vecchia(); return { lasers: m.lasers, key: m.laser && m.laser.key, engine: m.engineStage }; });
  check(g != null && started && p0.lasers >= 1 && p0.key === key && p0.engine === 'laser',
    `${name}: ${id}: a ${g} caselle dal bordo del boss (${key}) la Vecchia si ferma e parte il megalaser (fase del motore ${p0.engine})`);
  // il raggio
  await page.waitForFunction(() => window.__wz.vecchia().laser?.beam, null, { timeout: 3000 }).catch(() => {});
  if (shot) await shot(`${id}-megalaser`);
  // poi l'impatto del cazzotto
  await page.waitForFunction(() => window.__wz.vecchia().impacts > 0, null, { timeout: 7000 }).catch(() => {});
  await page.waitForTimeout(rm ? 120 : 60);
  if (shot) await shot(`${id}-cazzotto`);
  const mid = await ev(page, () => { const m = window.__wz.vecchia(); return { impacts: m.impacts, punches: m.punches, beams: m.beams }; });
  const got = await page.waitForFunction(() => !!document.getElementById('ovOpsBack'), null, { timeout: 15000 }).then(() => true, () => false);
  const w = await ev(page, () => __ve.stop());
  const r = await ev(page, id => ({ title: document.getElementById('ovt')?.textContent.replace(/\s+/g, ' ').trim(), op: window.__wz.opsState().ops[id], phase: window.__wz.S.phase, downs: __ve.downs.slice(), hev: __ve.heroEv.slice(-3) }), id);
  check(w.lstages.join() === 'apre,carica,fuoco,raffredda' && w.fired && w.beam && mid.beams >= 1 && w.banners.includes(LASER),
    `${name}: ${id}: megalaser (fasi ${w.lstages.join(' → ')}; raggio ${w.beam}, raggi ${mid.beams}; scritta ${LASER})`);
  check(mid.impacts >= 1 && mid.punches >= 1 && w.hit && w.engine.join() === 'laser,punch' && w.pstages.join() === 'frenata,scende,scatto,carica,impatto,torna,risale' && w.moved < 1 && w.banners.includes(PUNCH_T) && w.knock === key && w.knockMax > 0,
    `${name}: ${id}: cazzotto dopo il laser con la Vecchia ferma (spostamento ${w.moved.toFixed(1)} px; fasi del motore ${w.engine.join(' → ')}; fasi disegnate ${w.pstages.join(' → ')}; ${w.knock} in ${w.knockMax} pezzi, schegge ${w.shards})`);
  if (rm) check(w.flash === 0 && !w.zoom && !w.slow && w.bannerRm, `${name}: ${id}: con «riduci movimento» niente lampo (${w.flash}), niente zoom (${w.zoom}), niente rallentatore (${w.slow}); scritte ferme`);
  else check(w.flash > 0.5 && w.zoom && w.slow, `${name}: ${id}: lampo (${w.flash}), zoom (${w.zoom}) e rallentatore (${w.slow}) nel colpo finale`);
  check(got && r.phase === 'won' && r.downs.length === 1 && r.downs[0] === 'punch' && r.title === 'Operazione compiuta' && r.op && r.op.done,
    `${name}: ${id}: il boss va giù con by: punch (${JSON.stringify(r.downs)}) e arriva «${r.title}»`);
  if (shot) await shot(`${id}-vinta`);
}
// Interruttori del poligono: pannellino #polyBox sul computer, cassetto «Poligono» sul telefono.
async function openPoly(page, touch) {
  if (await isLb(page)) {
    if (await ev(page, () => window.__wz.ui.drawer === 'poly')) return '#tabbody';
    if (await ev(page, () => !!window.__wz.ui.drawer)) { await press(page, touch, '#drawClose'); await page.waitForTimeout(350); }
    await press(page, touch, '#btnPoly');
    await page.waitForFunction(() => window.__wz.ui.drawer === 'poly');
    await page.waitForTimeout(350);
    return '#tabbody';
  }
  if (await ev(page, () => document.getElementById('polyBox').hidden)) { await press(page, touch, '#btnPoly'); await page.waitForTimeout(150); }
  return '#polyBox';
}
async function closePoly(page, touch) {
  if (await isLb(page)) { if (await ev(page, () => !!window.__wz.ui.drawer)) { await press(page, touch, '#drawClose'); await page.waitForTimeout(350); } }
  else if (!(await ev(page, () => document.getElementById('polyBox').hidden))) await press(page, touch, '#polyBox [data-act="polyopen"]');
}
async function fresh(browser, opts, url) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); if (process.env.E2E_STACK) console.log(e.stack); });
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(url);
  await ev(page, k => localStorage.removeItem(k), KEY);
  await page.reload(); await page.waitForTimeout(400);
  return { ctx, page, errors };
}
async function begin(page, touch, name, id, check) {
  await startOp(page, touch, name, id, check, null);
  await ev(page, installHelpers);
  await ev(page, installVecchia);
}

export async function runVecchiaChecks({ browser, url, check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch;
    const { ctx, page, errors } = await fresh(browser, opts, url);
    const scroll = [];
    const noScroll = async where => { if (touch && await hScroll(page)) scroll.push(where); };
    const shot = n => page.screenshot({ path: path.join(outDir, `${name}-vecchia-${n}.png`) });
    await press(page, touch, '#ovOps');
    const list = PUNCH[name] || PUNCH.desktop;
    for (const id of list) {
      await begin(page, touch, name, id, check);
      await vecchiaArrives(page, name, id, check);
      await page.waitForTimeout(250);
      await noScroll(`${id}: arrivo`);
      if (id === 'ferro-sul-serra') {
        await shot('arrivo');
        // Vecchia distrutta: «Macchina tra N s», poi la Macchina, poi di nuovo la Vecchia
        await ev(page, () => { __op.clearToasts(); __ve.killHero(); });
        await page.waitForTimeout(400);
        const d = await ev(page, () => ({ btn: __ve.heroBtn(), was: window.__wz.vecchia().wasDown, present: window.__wz.vecchia().present, toasts: __op.toasts() }));
        check(!d.present && d.was && d.btn.down && d.btn.long && /^Macchina\s+tra (60|59) s$/.test(d.btn.text) && /La Vecchia di Villo è andata: la macchina torna tra (60|59) secondi/.test(d.btn.label) && d.toasts.some(t => t.includes('La Vecchia è andata: la macchina torna tra 60 secondi.')),
          `${name}: Vecchia distrutta: il pulsante dice «${(d.btn.text || '').replace(/\s+/g, ' ')}» e c’è l’avviso`);
        await noScroll('Macchina tra N s');
        await shot('macchina-tra');
        await ev(page, () => __op.clearToasts());
        await press(page, touch, '#btnHero');
        const tt = await ev(page, () => __op.toasts());
        check(tt.some(t => t.includes('La Vecchia è andata: la macchina sta tornando.')), `${name}: un ${touch ? 'tocco' : 'clic'} sul pulsante lo ricorda («${tt.join(' | ')}»)`);
        await ev(page, () => __op.run(61));
        await page.waitForTimeout(250);
        const back = await ev(page, () => ({ btn: __ve.heroBtn(), h: __ve.hero() && { vecchia: !!__ve.hero().vecchia }, present: window.__wz.vecchia().present, ev: __ve.heroEv.slice() }));
        check(back.h && !back.h.vecchia && !back.present && back.btn.text === 'Villo' && !back.btn.vecchia && back.btn.icon === 'car' && back.ev.includes('back'),
          `${name}: dopo 60 s torna la Macchina (pulsante «${back.btn.text}», icona ${back.btn.icon})`);
        await vecchiaArrives(page, name, id, check, 2);
      }
      await strikeToWin(page, name, id, check, id === list[1] || name === 'desktop' ? shot : null);
      await noScroll(`${id}: rapporto`);
      if (await ev(page, () => !!document.getElementById('ovOpsBack'))) { await press(page, touch, '#ovOpsBack'); await page.waitForFunction(() => window.__wz.ui.overlay === 'ops'); }
      else await backToOps(page, touch);
    }
    // Scritte grandi: dentro lo schermo (telefono in verticale compreso); in orizzontale lontane dall'obiettivo.
    await checkBanners(page, name, check, name === 'telefono-orizzontale');

    // Poligono: «La Vecchia» accende anche Villo, colpo finale al Colosso, «No» rimette la Macchina.
    {
      await press(page, touch, '#ovBack');
      await press(page, touch, '#ovPoly');
      await page.waitForTimeout(400);
      await ev(page, installHelpers);
      await ev(page, installVecchia);
      let box = await openPoly(page, touch);
      const row = await ev(page, b => ({ shown: __op.shown(document.querySelector(`${b} [data-act="polyvecchia"][data-v="1"]`)), label: [...document.querySelectorAll(`${b} .prow .lbl`)].map(e => e.textContent), hero: window.__wz.S.sandbox.hero }), box);
      check(row.shown && row.label.includes('La Vecchia'), `${name}: poligono: l’interruttore «La Vecchia» c’è (${row.label.join(', ')})`);
      await ev(page, () => __op.clearToasts());
      await press(page, touch, `${box} [data-act="polyvecchia"][data-v="1"]`);
      await page.waitForTimeout(300);
      box = await openPoly(page, touch);
      const on = await ev(page, b => ({ sb: { vecchia: window.__wz.S.sandbox.vecchia, hero: window.__wz.S.sandbox.hero }, h: __ve.hero() && !!__ve.hero().vecchia, present: window.__wz.vecchia().present, banner: window.__wz.vecchia().banner, chip: !!document.querySelector(`${b} [data-act="polyvecchia"][data-v="1"].on`), toasts: __op.toasts() }), box);
      check(on.sb.vecchia === true && !!on.sb.hero && on.h && on.present && on.chip && on.banner === RAGE && on.toasts.some(t => t.includes('Villo è nei guai: arriva la Vecchia!')),
        `${name}: poligono: «La Vecchia» → Sì accende Villo (livello ${on.sb.hero}) con la Vecchia, la scritta e l’avviso`);
      await noScroll('poligono con la Vecchia');
      await shot('poligono');
      await closePoly(page, touch);
      // il Colosso nel poligono: comando di attacco e colpo finale, la partita continua
      const sp = await ev(page, () => {
        const E = window.__wz.engine, at = __op.free(30, 24); E.sandboxSet({ enemyMode: 'hold' });
        const id = E.sandboxSpawn(1, { boss: 'colosso' }, at[0], at[1]); __ve.downs.length = 0; __ve.watch();
        const b = __ve.boss(); if (b) { E.cmdAttack([__ve.hero()], b); __ve.nearBoss(); }
        return { id: id && id[0], b: b && b.boss };
      });
      const pg = await page.waitForFunction(() => window.__ve.downs.length > 0, null, { timeout: 10000 }).then(() => true, () => false);
      await page.waitForTimeout(500);
      const w = await ev(page, () => __ve.stop());
      const after = await ev(page, () => ({ downs: __ve.downs.slice(), phase: window.__wz.S.phase, boss: !!__ve.boss(), vecchia: !!(__ve.hero() && __ve.hero().vecchia) }));
      check(sp.b === 'colosso' && pg && after.downs[0] === 'punch' && after.phase === 'play' && !after.boss && after.vecchia && w.beam && w.knock === 'colosso',
        `${name}: poligono: megalaser e cazzotto al Colosso (by ${after.downs[0]}), il poligono continua e la Vecchia resta`);
      box = await openPoly(page, touch);
      await press(page, touch, `${box} [data-act="polyvecchia"][data-v="0"]`);
      await page.waitForTimeout(250);
      const off = await ev(page, () => ({ vecchia: window.__wz.S.sandbox.vecchia, h: __ve.hero() && { vecchia: !!__ve.hero().vecchia }, present: window.__wz.vecchia().present }));
      check(off.vecchia === undefined && off.h && !off.h.vecchia && !off.present, `${name}: poligono: «La Vecchia» → No rimette la Macchina`);
      await closePoly(page, touch);
    }
    if (touch) check(!scroll.length, `${name}: nessuno scorrimento orizzontale con la Vecchia${scroll.length ? ' (' + scroll.join(', ') + ')' : ''}`);
    check(errors.length === 0, `${name}: nessun errore JavaScript né di console con la Vecchia${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await ctx.close();

    // «Riduci movimento»: niente lampo, zoom né rallentatore.
    {
      const { ctx: rctx, page: rp, errors: rerr } = await fresh(browser, { ...opts, reducedMotion: 'reduce' }, url);
      const rn = `${name} (riduci movimento)`;
      await press(rp, touch, '#ovOps');
      await begin(rp, touch, rn, 'ferro-sul-serra', check);
      await vecchiaArrives(rp, rn, 'ferro-sul-serra', check);
      await strikeToWin(rp, rn, 'ferro-sul-serra', check, null, true);
      await rp.screenshot({ path: path.join(outDir, `${name}-vecchia-riduci-movimento.png`) });
      await checkBanners(rp, rn, check, name === 'telefono-orizzontale');
      check(rerr.length === 0, `${rn}: nessun errore JavaScript né di console con la Vecchia${rerr.length ? ': ' + rerr.slice(0, 3).join(' | ') : ''}`);
      await rctx.close();
    }
  }
}

// Da sola: node tests/e2e/vecchia.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
  const failures = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const landscape = { ...devices['Pixel 7'], viewport: { width: 851, height: 393 }, screen: { width: 851, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']], ['telefono-orizzontale', landscape]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runVecchiaChecks({ browser, url, check, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli della Vecchia sono passati.');
}
