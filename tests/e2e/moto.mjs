// Moto di Villo (piano 11, «Villo in moto») nel browser, su computer, telefono e telefono in orizzontale.
//   1. In operazione la Macchina distrutta lascia il posto alla moto: scritta «VILLO SI È INCAZZATO», avviso, pulsante
//      di Villo con la moto.
//   2. Moto distrutta: il pulsante dice «Macchina tra N s» (e un tocco lo ricorda con un avviso); dopo 60 s torna la
//      Macchina, alla distruzione successiva di nuovo la moto.
//   3. Il cazzotto su almeno due boss per profilo (i cinque boss, sui tre profili), con le fasi dell'animazione, il
//      lampo, lo zoom, il rallentatore, il boss che vola via (knock), l'evento boss down con by: 'punch' e la vittoria.
//   4. Poligono: l'interruttore «In moto» (accende anche Villo se è spento), il cazzotto al Colosso, «No» rimette la
//      Macchina.
//   5. «Riduci movimento»: niente lampo, niente zoom, niente rallentatore; il rapporto arriva.
//   6. Le scritte grandi («VILLO SI È INCAZZATO», «CAZZOTTO!») restano dentro lo schermo a ogni fotogramma
//      dell’animazione; sul telefono in orizzontale «CAZZOTTO!» non copre l’indicatore dell’obiettivo.
// Sempre: nessuno scorrimento orizzontale sul telefono, nessun errore JavaScript né di console.
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/moto.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { installHelpers, press, startOp, backToOps } from './operazioni.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const KEY = 'wz.operazioni';
// Boss del cazzotto per profilo: il Colosso ovunque (con il ciclo moto → Macchina → moto), poi gli altri quattro
// divisi tra i profili, così ogni boss prende il suo cazzotto almeno una volta.
const PUNCH = { desktop: ['ferro-sul-serra', 'ali-nere', 'cuore-d-acciaio'], telefono: ['ferro-sul-serra', 'acque-nere'], 'telefono-orizzontale': ['ferro-sul-serra', 'binario-morto'] };
const BOSS = { 'ferro-sul-serra': 'colosso', 'binario-morto': 'treno', 'acque-nere': 'leviatano', 'cuore-d-acciaio': 'fortezza', 'ali-nere': 'avvoltoio' };

// Strumenti dentro la pagina (dopo installHelpers di operazioni.mjs).
function installMoto() {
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
  window.__moPrev = window.__mo;
  const st = window.__mo = {
    downs: [], heroEv: [],
    hero, boss,
    killHero() { const h = hero(); if (h) E.kill(h, 1, 0); return !!h; },
    // Porta la moto su una casella di terra a portata di cazzotto (1 casella; 3 se il boss vola o sta in acqua).
    nearBoss() {
      const u = hero(), b = boss(); if (!u || !b) return null;
      const lim = (b.air || b.water ? 3 : 0.6) * T, bx = Math.floor(b.x / T), by = Math.floor(b.y / T);
      for (let r = 0; r <= 14; r++) for (let ty = by - r; ty <= by + r; ty++) for (let tx = bx - r; tx <= bx + r; tx++) {
        if (Math.max(Math.abs(tx - bx), Math.abs(ty - by)) !== r || tx < 1 || ty < 1 || tx >= E.MW - 1 || ty >= E.MH - 1 || !E.passable(tx, ty, false)) continue;
        const x = (tx + 0.5) * T, y = (ty + 0.5) * T, g = gap(x, y, b);
        if (g <= lim) { u.x = u.gx = x; u.y = u.gy = y; u.path = null; u.order = { t: 'idle' }; __op.center(x, y); return +(g / T).toFixed(2); }
      }
      return null;
    },
    // Registra a ogni fotogramma lo stato della moto e del boss colpito.
    watch() {
      const w = st.w = { flash: 0, zoom: false, slow: false, stages: [], banners: [], knock: null, knockMax: 0, shards: 0, punching: false, frames: 0, bannerRm: false };
      const tick = () => {
        if (st.w !== w) return;
        const m = W.moto(), bs = W.boss();
        w.frames++;
        w.flash = Math.max(w.flash, m.flash); w.zoom ||= m.zoom; w.slow ||= m.slow; w.punching ||= m.punching;
        if (m.punch && m.punch.stage && !w.stages.includes(m.punch.stage)) w.stages.push(m.punch.stage);
        if (m.banner && !w.banners.includes(m.banner)) w.banners.push(m.banner);
        const bn = document.getElementById('motoBanner'); if (bn && !bn.hidden && bn.classList.contains('rm')) w.bannerRm = true;
        if (bs.knock) { w.knock = w.knock || bs.knock.key; w.knockMax = Math.max(w.knockMax, bs.knock.pieces); }
        w.shards = Math.max(w.shards, bs.shards);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    stop() { const w = st.w; st.w = null; return w; },
    heroBtn() {
      const b = document.getElementById('btnHero');
      return b ? { text: b.querySelector('span')?.textContent, moto: b.classList.contains('moto'), down: b.classList.contains('down'), long: b.classList.contains('long'), icon: b.querySelector('svg')?.dataset.k, label: b.getAttribute('aria-label'), shown: __op.shown(b) } : null;
    },
  };
  E.onEvent((t, d) => { if (t === 'boss' && d.state === 'down') st.downs.push(d.by || null); if (t === 'hero') st.heroEv.push(d.state); });
  // Scritte grandi: a ogni fotogramma in cui si vedono (opacità > 0,05) il riquadro della scritta, con la sua
  // animazione, rispetto allo schermo e all'indicatore dell'obiettivo. Per testo: fotogrammi, estremi, sovrapposizioni.
  st.bn = (window.__moPrev && window.__moPrev.bn) || {};
  const sample = () => {
    const bn = document.getElementById('motoBanner'), sp = bn && !bn.hidden && bn.querySelector('span');
    if (sp && +getComputedStyle(sp).opacity > 0.05) {
      const r = sp.getBoundingClientRect(), k = sp.textContent, o = document.getElementById('objective');
      const B = window.__mo.bn, b = B[k] ||= { frames: 0, minL: 1e9, maxR: -1e9, minT: 1e9, maxB: -1e9, vw: innerWidth, vh: innerHeight, objFrames: 0, overlap: 0 };
      b.frames++; b.minL = Math.min(b.minL, Math.round(r.left)); b.maxR = Math.max(b.maxR, Math.round(r.right)); b.minT = Math.min(b.minT, Math.round(r.top)); b.maxB = Math.max(b.maxB, Math.round(r.bottom));
      if (o && __op.shown(o)) {
        const q = o.getBoundingClientRect(); b.objFrames++;
        if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) b.overlap++;
      }
    }
    requestAnimationFrame(sample);
  };
  if (!window.__moSampling) { window.__moSampling = true; requestAnimationFrame(sample); }
}
// Controlli sulle scritte grandi campionate (installMoto): dentro lo schermo; con obj anche lontane dall'obiettivo.
async function checkBanners(page, name, check, obj) {
  const bn = await ev(page, () => window.__mo.bn);
  for (const k of ['VILLO SI È INCAZZATO', 'CAZZOTTO!']) {
    const b = bn[k];
    check(b && b.frames >= 5 && b.minL >= 0 && b.maxR <= b.vw && b.minT >= 0 && b.maxB <= b.vh,
      `${name}: la scritta «${k}» resta dentro lo schermo durante l’animazione (${b ? `${b.frames} fotogrammi, x ${b.minL}–${b.maxR} su ${b.vw}, y ${b.minT}–${b.maxB} su ${b.vh}` : 'mai vista'})`);
  }
  if (obj) {
    const b = bn['CAZZOTTO!'];
    check(b && b.objFrames >= 5 && b.overlap === 0, `${name}: «CAZZOTTO!» non copre l’indicatore dell’obiettivo (${b ? `${b.overlap} fotogrammi sovrapposti su ${b.objFrames} con l’obiettivo in vista` : 'mai vista'})`);
  }
}

const ev = (page, fn, arg) => page.evaluate(fn, arg);
const hScroll = page => ev(page, () => document.documentElement.scrollWidth > window.innerWidth + 0.5);
const isLb = page => ev(page, () => document.documentElement.classList.contains('lb'));

// Arrivo della moto dopo la distruzione della Macchina (scritta, avviso, pulsante). Restituisce lo stato letto.
async function motoArrives(page, name, id, check, n = 1) {
  await ev(page, () => { __op.clearToasts(); __mo.killHero(); });
  const ok = await page.waitForFunction(() => window.__wz.moto().present, null, { timeout: 3000 }).then(() => true, () => false);
  // il pulsante si aggiorna con l'interfaccia (al più qualche fotogramma dopo)
  await page.waitForFunction(() => { const b = __mo.heroBtn(); return b && b.moto && b.icon === 'moto'; }, null, { timeout: 1500 }).catch(() => {});
  const a = await ev(page, () => {
    const m = window.__wz.moto(), bn = document.getElementById('motoBanner');
    return { m: { arrivals: m.arrivals, banner: m.banner, present: m.present }, bannerShown: !!bn && __op.shown(bn), hero: window.__wz.hero().moto, toasts: __op.toasts(), btn: __mo.heroBtn() };
  });
  check(ok && a.m.present && a.hero === true && a.m.arrivals === n && a.m.banner === 'VILLO SI È INCAZZATO' && a.bannerShown && a.toasts.some(t => t.includes('Villo si è incazzato! Arriva in moto alla base.')),
    `${name}: ${id}: la Macchina distrutta lascia il posto alla moto${n > 1 ? ' (di nuovo)' : ''}: scritta «${a.m.banner}», avviso, arrivi ${a.m.arrivals}`);
  check(a.btn && a.btn.shown && a.btn.moto && a.btn.icon === 'moto' && a.btn.text === 'Villo' && /Moto di Villo/.test(a.btn.label),
    `${name}: ${id}: il pulsante di Villo mostra la moto («${a.btn && a.btn.label}»)`);
  return a;
}
// Cazzotto al boss dell'operazione fino alla vittoria. rm: con «riduci movimento».
async function punchToWin(page, name, id, check, shot, rm = false) {
  const key = BOSS[id];
  await ev(page, () => { __mo.downs.length = 0; __mo.watch(); });
  const g = await ev(page, () => __mo.nearBoss());
  const started = await page.waitForFunction(() => window.__wz.moto().punching, null, { timeout: 4000 }).then(() => true, () => false);
  const p0 = await ev(page, () => { const m = window.__wz.moto(); return { punches: m.punches, key: m.punch && m.punch.key, x: m.x, y: m.y }; });
  check(g != null && started && p0.punches >= 1 && p0.key === key, `${name}: ${id}: a ${g} caselle dal bordo del boss (${key}) la moto si ferma e Villo tira il cazzotto (${p0.key})`);
  // a metà: Villo scende e carica; poi l'impatto
  await page.waitForFunction(() => window.__wz.moto().impacts > 0, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(rm ? 120 : 60);
  if (shot) await shot(`${id}-cazzotto`);
  const mid = await ev(page, () => { const m = window.__wz.moto(); return { x: m.x, y: m.y, impacts: m.impacts, knock: window.__wz.boss().knock }; });
  check(mid.impacts >= 1 && mid.x === p0.x && mid.y === p0.y, `${name}: ${id}: impatto del pugno con la moto ferma (impatti ${mid.impacts})`);
  const got = await page.waitForFunction(() => !!document.getElementById('ovOpsBack'), null, { timeout: 15000 }).then(() => true, () => false);
  const w = await ev(page, () => __mo.stop());
  const r = await ev(page, id => ({ title: document.getElementById('ovt')?.textContent.replace(/\s+/g, ' ').trim(), op: window.__wz.opsState().ops[id], phase: window.__wz.S.phase, downs: __mo.downs.slice() }), id);
  check(w.stages.includes('carica') && w.stages.includes('impatto') && w.banners.includes('CAZZOTTO!') && w.knock === key && w.knockMax > 0,
    `${name}: ${id}: animazione del cazzotto (fasi ${w.stages.join(' → ')}; scritte ${w.banners.join(', ')}; ${w.knock} in ${w.knockMax} pezzi, schegge ${w.shards})`);
  if (rm) check(w.flash === 0 && !w.zoom && !w.slow && w.bannerRm, `${name}: ${id}: con «riduci movimento» niente lampo (${w.flash}), niente zoom (${w.zoom}), niente rallentatore (${w.slow}); scritta ferma`);
  else check(w.flash > 0.5 && w.zoom && w.slow, `${name}: ${id}: lampo (${w.flash}), zoom (${w.zoom}) e rallentatore (${w.slow}) al pugno`);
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
  await ev(page, installMoto);
}

export async function runMotoChecks({ browser, url, check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch;
    const { ctx, page, errors } = await fresh(browser, opts, url);
    const scroll = [];
    const noScroll = async where => { if (touch && await hScroll(page)) scroll.push(where); };
    const shot = n => page.screenshot({ path: path.join(outDir, `${name}-moto-${n}.png`) });
    await press(page, touch, '#ovOps');
    const list = PUNCH[name] || PUNCH.desktop;
    for (const id of list) {
      await begin(page, touch, name, id, check);
      await motoArrives(page, name, id, check);
      await page.waitForTimeout(250);
      await noScroll(`${id}: arrivo`);
      if (id === 'ferro-sul-serra') {
        await shot('arrivo');
        // moto distrutta: «Macchina tra N s», poi la Macchina, poi di nuovo la moto
        await ev(page, () => { __op.clearToasts(); __mo.killHero(); });
        await page.waitForTimeout(400);
        const d = await ev(page, () => ({ btn: __mo.heroBtn(), was: window.__wz.moto().wasDown, present: window.__wz.moto().present, toasts: __op.toasts() }));
        check(!d.present && d.was && d.btn.down && d.btn.long && /^Macchina\s+tra (60|59) s$/.test(d.btn.text) && /Moto di Villo a pezzi: la macchina torna tra (60|59) secondi/.test(d.btn.label) && d.toasts.some(t => t.includes('La moto di Villo è a pezzi: la macchina torna tra 60 secondi.')),
          `${name}: moto distrutta: il pulsante dice «${(d.btn.text || '').replace(/\s+/g, ' ')}» e c’è l’avviso`);
        await noScroll('Macchina tra N s');
        await shot('macchina-tra');
        await ev(page, () => __op.clearToasts());
        await press(page, touch, '#btnHero');
        const tt = await ev(page, () => __op.toasts());
        check(tt.some(t => t.includes('La moto di Villo è a pezzi: la macchina sta tornando.')), `${name}: un ${touch ? 'tocco' : 'clic'} sul pulsante lo ricorda («${tt.join(' | ')}»)`);
        await ev(page, () => __op.run(61));
        await page.waitForTimeout(250);
        const back = await ev(page, () => ({ btn: __mo.heroBtn(), h: __mo.hero() && { moto: !!__mo.hero().moto }, present: window.__wz.moto().present, ev: __mo.heroEv.slice() }));
        check(back.h && !back.h.moto && !back.present && back.btn.text === 'Villo' && !back.btn.moto && back.btn.icon === 'car' && back.ev.includes('back'),
          `${name}: dopo 60 s torna la Macchina (pulsante «${back.btn.text}», icona ${back.btn.icon})`);
        await motoArrives(page, name, id, check, 2);
      }
      await punchToWin(page, name, id, check, id === list[1] || name === 'desktop' ? shot : null);
      await noScroll(`${id}: rapporto`);
      if (await ev(page, () => !!document.getElementById('ovOpsBack'))) { await press(page, touch, '#ovOpsBack'); await page.waitForFunction(() => window.__wz.ui.overlay === 'ops'); }
      else await backToOps(page, touch);
    }

    // Scritte grandi: dentro lo schermo (telefono in verticale compreso); in orizzontale lontane dall'obiettivo.
    await checkBanners(page, name, check, name === 'telefono-orizzontale');

    // Poligono: «In moto» accende anche Villo, cazzotto al Colosso, «No» rimette la Macchina.
    {
      await press(page, touch, '#ovBack');
      await press(page, touch, '#ovPoly');
      await page.waitForTimeout(400);
      await ev(page, installHelpers);
      await ev(page, installMoto);
      let box = await openPoly(page, touch);
      const row = await ev(page, b => ({ shown: __op.shown(document.querySelector(`${b} [data-act="polymoto"][data-v="1"]`)), label: [...document.querySelectorAll(`${b} .prow .lbl`)].map(e => e.textContent), hero: window.__wz.S.sandbox.hero }), box);
      check(row.shown && row.label.includes('In moto'), `${name}: poligono: l’interruttore «In moto» c’è (${row.label.join(', ')})`);
      await ev(page, () => __op.clearToasts());
      await press(page, touch, `${box} [data-act="polymoto"][data-v="1"]`);
      await page.waitForTimeout(300);
      box = await openPoly(page, touch);
      const on = await ev(page, b => ({ sb: { moto: window.__wz.S.sandbox.moto, hero: window.__wz.S.sandbox.hero }, h: __mo.hero() && !!__mo.hero().moto, present: window.__wz.moto().present, banner: window.__wz.moto().banner, chip: !!document.querySelector(`${b} [data-act="polymoto"][data-v="1"].on`), toasts: __op.toasts() }), box);
      check(on.sb.moto === true && !!on.sb.hero && on.h && on.present && on.chip && on.banner === 'VILLO SI È INCAZZATO' && on.toasts.some(t => t.includes('Villo si è incazzato!')),
        `${name}: poligono: «In moto» → Sì accende Villo (livello ${on.sb.hero}) in moto, con la scritta e l’avviso`);
      await noScroll('poligono in moto');
      await shot('poligono');
      await closePoly(page, touch);
      // il Colosso nel poligono: comando di attacco e cazzotto, la partita continua
      const sp = await ev(page, () => {
        const E = window.__wz.engine, at = __op.free(30, 24); E.sandboxSet({ enemyMode: 'hold' });
        const id = E.sandboxSpawn(1, { boss: 'colosso' }, at[0], at[1]); __mo.downs.length = 0; __mo.watch();
        const b = __mo.boss(); if (b) { E.cmdAttack([__mo.hero()], b); __mo.nearBoss(); }
        return { id: id && id[0], b: b && b.boss };
      });
      const pg = await page.waitForFunction(() => window.__mo.downs.length > 0, null, { timeout: 8000 }).then(() => true, () => false);
      await page.waitForTimeout(500);
      const w = await ev(page, () => __mo.stop());
      const after = await ev(page, () => ({ downs: __mo.downs.slice(), phase: window.__wz.S.phase, boss: !!__mo.boss(), moto: !!(__mo.hero() && __mo.hero().moto) }));
      check(sp.b === 'colosso' && pg && after.downs[0] === 'punch' && after.phase === 'play' && !after.boss && after.moto && w.knock === 'colosso',
        `${name}: poligono: cazzotto al Colosso (by ${after.downs[0]}), il poligono continua e la moto resta`);
      box = await openPoly(page, touch);
      await press(page, touch, `${box} [data-act="polymoto"][data-v="0"]`);
      await page.waitForTimeout(250);
      const off = await ev(page, () => ({ moto: window.__wz.S.sandbox.moto, h: __mo.hero() && { moto: !!__mo.hero().moto }, present: window.__wz.moto().present }));
      check(off.moto === undefined && off.h && !off.h.moto && !off.present, `${name}: poligono: «In moto» → No rimette la Macchina`);
      await closePoly(page, touch);
    }
    if (touch) check(!scroll.length, `${name}: nessuno scorrimento orizzontale con la moto${scroll.length ? ' (' + scroll.join(', ') + ')' : ''}`);
    check(errors.length === 0, `${name}: nessun errore JavaScript né di console con la moto${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await ctx.close();

    // «Riduci movimento»: niente lampo, zoom né rallentatore.
    {
      const { ctx: rctx, page: rp, errors: rerr } = await fresh(browser, { ...opts, reducedMotion: 'reduce' }, url);
      const rn = `${name} (riduci movimento)`;
      await press(rp, touch, '#ovOps');
      await begin(rp, touch, rn, 'ferro-sul-serra', check);
      await motoArrives(rp, rn, 'ferro-sul-serra', check);
      await punchToWin(rp, rn, 'ferro-sul-serra', check, null, true);
      await rp.screenshot({ path: path.join(outDir, `${name}-moto-riduci-movimento.png`) });
      await checkBanners(rp, rn, check, name === 'telefono-orizzontale');
      check(rerr.length === 0, `${rn}: nessun errore JavaScript né di console con la moto${rerr.length ? ': ' + rerr.slice(0, 3).join(' | ') : ''}`);
      await rctx.close();
    }
  }
}

// Da sola: node tests/e2e/moto.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
  const failures = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const landscape = { ...devices['Pixel 7'], viewport: { width: 851, height: 393 }, screen: { width: 851, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']], ['telefono-orizzontale', landscape]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runMotoChecks({ browser, url, check, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli della moto sono passati.');
}
