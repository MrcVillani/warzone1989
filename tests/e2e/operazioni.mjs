// Operazioni speciali con superboss (piano 11, fase C) nel browser, su computer, telefono e telefono in orizzontale.
//   1. Menu principale con quattro riquadri (Campagna, Schermaglia, Operazioni speciali, Poligono di prova).
//   2. «Scegli l’operazione»: le cinque operazioni in ordine, «Da giocare», difficoltà ricordata in wz.operazioni.
//   3. Per ogni operazione: briefing (testo del motore, boss, «Inizia l’operazione»), presentazione del boss con le
//      barre da cinema e il titolo, saltata con un tocco; barra del boss con fasi (tacche), parti (pallini), scudo della
//      Fortezza e «sott’acqua» del Leviatano; parti distrutte che si spengono; una fase.
//      Binario morto: niente battute di Latina.
//   4. Vittoria completa di «Ferro sul Serra»: tutte le fasi, morte con la sequenza e il rallentatore, rapporto con il
//      tempo, record salvato in wz.operazioni, cartella «Vinta · miglior tempo».
//   5. Con «riduci movimento»: niente rallentatore, ma il rapporto arriva; «Tempo» e «Miglior tempo» arrotondati allo
//      stesso modo (100,6 s → 01:41 e 01:41; poi 99,5 s → 01:40 e 01:40).
//   6. Poligono: il Treno rifiutato con l'avviso, il Colosso che compare con la sua barra.
// Sempre: nessuno scorrimento orizzontale sul telefono, nessun errore JavaScript né di console.
// I danni al boss si fanno dal motore (engine.damage con l'arma null: un quarto del danno, sulle parti come ogni colpo).
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/operazioni.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { openMenu } from './layoutb.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const KEY = 'wz.operazioni';
const IDS = ['ferro-sul-serra', 'binario-morto', 'acque-nere', 'cuore-d-acciaio', 'ali-nere'];

// Strumenti dentro la pagina.
export function installHelpers() {
  const W = window.__wz, E = W.engine, T = E.TILE, cv = document.getElementById('view');
  const boss = () => E.S.ents.find(e => e.boss && !e.dead) || null;
  window.__op = {
    boss,
    center(x, y) { W.cam.x = x - cv.clientWidth / W.cam.z / 2; W.cam.y = y - cv.clientHeight / W.cam.z / 2; },
    scr(wx, wy) {
      const r = cv.getBoundingClientRect();
      const x = r.left + (wx - W.cam.x) * W.cam.z, y = r.top + (wy - W.cam.y) * W.cam.z;
      const el = document.elementFromPoint(x, y);
      return { x, y, onMap: el === cv };
    },
    run(secs) { for (let i = 0; i < secs / 0.05 && E.S.phase === 'play'; i++) E.step(0.05); },
    // Mezzi del giocatore accanto al boss, robusti e che non sparano: danno la vista sul boss.
    sight() {
      const b = boss(); if (!b) return 0;
      let n = 0;
      for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
        const x = Math.max(T, Math.min(E.MW * T - T, b.x + dx * T)), y = Math.max(T, Math.min(E.MH * T - T, b.y + dy * T));
        const u = E.makeUnit(0, { c: 'H', p: 'V', w: 'RP' }, x, y); u.hp = u.max = 1e9; u.cd = 1e9; n++;
      }
      E.updateFog();
      return n;
    },
    // Distrugge la parte intera più vicina al centro del boss (un colpo enorme senza arma); restituisce il suo id.
    killPart() {
      const b = boss(); const alive = b.parts.filter(p => !p.dead);
      if (!alive.length) return null;
      E.damage(b, 1e9, 0, null, null);
      const p = b.parts.find(q => q.dead && alive.includes(q));
      return p ? p.id : null;
    },
    hit(n) { const b = boss(); if (b) E.damage(b, n, 0, null, null); },
    life() { const b = boss(); return b ? E.bossLife(b).frac : 0; },
    toasts: () => [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent.trim()),
    clearToasts: () => { for (const el of document.querySelectorAll('#toasts > *')) el.remove(); },
    shown(el) {
      if (!el || el.hidden) return false;
      for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false;
      const b = el.getBoundingClientRect();
      return getComputedStyle(el).visibility !== 'hidden' && b.width > 0 && b.height > 0;
    },
    free(tx, ty) {
      for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = tx + dx, y = ty + dy; if (x < 0 || y < 0 || x >= E.MW || y >= E.MH) continue;
        if (E.passable(x, y, false) && !E.occ[x + y * E.MW]) return [(x + 0.5) * T, (y + 0.5) * T];
      }
      return null;
    },
  };
}

export async function press(page, touch, sel, force = false) {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  if (touch) await l.tap({ force }); else await l.click({ force });
  await page.waitForTimeout(140);
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const isLb = page => ev(page, () => document.documentElement.classList.contains('lb'));
const hScroll = page => ev(page, () => document.documentElement.scrollWidth > window.innerWidth + 0.5);
export async function openTab(page, touch, t) {
  if (await isLb(page)) {
    if (await ev(page, () => window.__wz.ui.drawer) === t) return;
    await press(page, touch, `#tabs [data-tab="${t}"]`);
    await page.waitForFunction(x => window.__wz.ui.drawer === x, t);
    await page.waitForTimeout(350);
  } else { await press(page, touch, `#tabs [data-tab="${t}"]`); await page.waitForTimeout(250); }
}
export async function tapWorld(page, touch, wx, wy) {
  let at = await ev(page, ([x, y]) => __op.scr(x, y), [wx, wy]);
  if (!at.onMap) { await ev(page, ([x, y]) => __op.center(x, y), [wx, wy]); await page.waitForTimeout(150); at = await ev(page, ([x, y]) => __op.scr(x, y), [wx, wy]); }
  if (!at.onMap) return at;
  if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(150);
  return at;
}
// Stato della barra del boss, letto dal DOM.
const barState = page => ev(page, () => {
  const h = document.getElementById('bossHud'), b = window.__wz.boss().bar;
  const after = h ? getComputedStyle(h.querySelector('.bh-name'), '::after').content : '';
  return { ...b, sub: !!h && h.classList.contains('sub'), shielded: !!h && h.classList.contains('shielded'), after, name: h?.querySelector('.bh-name')?.textContent, inside: b.visible && b.rect.x >= -0.5 && b.rect.x + b.rect.w <= window.innerWidth + 0.5 };
});

// Dalla lista delle operazioni: briefing, avvio, presentazione saltata con un tocco. Restituisce i controlli fatti.
export async function startOp(page, touch, name, id, check, shot) {
  await press(page, touch, `[data-op="${id}"]`);
  const br = await ev(page, id => {
    const E = window.__wz.engine, O = E.OPERATION_BY[id], B = E.BOSSES[O.boss];
    return {
      ov: window.__wz.ui.overlay, op: window.__wz.S.operation, title: document.getElementById('ovt')?.textContent.replace(/\s+/g, ' ').trim(),
      brief: document.querySelector('#overlay .brief')?.textContent, want: O.brief, bn: document.querySelector('#overlay .bboss .bn')?.textContent, bossName: B.name, oname: O.name,
      go: !!document.getElementById('ovGo'), diff: document.querySelectorAll('#overlay [data-obdiff]').length,
    };
  }, id);
  check(br.ov === 'opbrief' && br.op === id && br.title.endsWith(br.oname) && br.brief === br.want && br.bn === br.bossName && br.go && br.diff === 3,
    `${name}: ${id}: briefing con il testo del motore, il boss «${br.bn}», la difficoltà e «Inizia l’operazione» («${br.title}»)`);
  if (shot) await shot(`${id}-briefing`);
  await ev(page, installHelpers);
  await press(page, touch, '#ovGo');
  await page.waitForFunction(() => window.__wz.boss().cinema, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(250);
  const ci = await ev(page, () => {
    const c = document.getElementById('cinema'), W = window.__wz, bars = [...c.querySelectorAll('.cb')].filter(e => __op.shown(e));
    return { cinema: W.boss().cinema, shown: __op.shown(c), bars: bars.length, h2: c.querySelector('h2').textContent, nick: c.querySelector('.cn').textContent, name: W.boss().name, bossNick: W.boss().nick, t: W.S.time };
  });
  check(ci.cinema && ci.shown && ci.bars === 2 && ci.h2 === ci.name && ci.nick === `«${ci.bossNick}»`,
    `${name}: ${id}: presentazione con le barre da cinema (${ci.bars}) e il titolo «${ci.h2}» ${ci.nick}`);
  if (shot) await shot(`${id}-presentazione`);
  const t0 = Date.now();
  await press(page, touch, '#cinema', true);
  await page.waitForFunction(() => !window.__wz.boss().cinema, null, { timeout: 2000 }).catch(() => {});
  const after = await ev(page, () => ({ cinema: window.__wz.boss().cinema, hidden: document.getElementById('cinema').hidden }));
  check(!after.cinema && Date.now() - t0 < 1500, `${name}: ${id}: un ${touch ? 'tocco' : 'clic'} salta la presentazione (in ${Date.now() - t0} ms)`);
  await page.waitForTimeout(450);
  await ev(page, installHelpers);
  await ev(page, () => __op.sight());
  await page.waitForTimeout(250);
}
export async function backToOps(page, touch) {
  await openMenu(page);
  await press(page, touch, '#btnExit');
  await press(page, touch, '#ovLeave');
  await page.waitForFunction(() => window.__wz.ui.overlay === 'start');
  await press(page, touch, '#ovOps');
  await page.waitForFunction(() => window.__wz.ui.overlay === 'ops');
}

export async function runOpsChecks({ browser, url, check, todo = check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch;
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = [], scroll = [];
    page.on('pageerror', e => { errors.push(e.message); if (process.env.E2E_STACK) console.log(e.stack); });
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(url);
    await ev(page, k => localStorage.removeItem(k), KEY);
    await page.reload(); await page.waitForTimeout(400);
    const noScroll = async where => { if (touch && await hScroll(page)) scroll.push(where); };
    const shot = n => page.screenshot({ path: path.join(outDir, `${name}-operazioni-${n}.png`) });

    // 1. Menu principale.
    {
      const m = await ev(page, () => ({ ov: window.__wz.ui.overlay, kinds: [...document.querySelectorAll('#overlay .mode .mk')].map(e => e.textContent.trim()), btn: document.getElementById('ovOps')?.textContent.trim(), mp: document.querySelector('#overlay .mode.ops .mp')?.textContent }));
      check(m.ov === 'start' && m.kinds.join(',') === 'Campagna,Schermaglia,Operazioni speciali,Poligono di prova' && m.btn === 'Scegli l’operazione' && m.mp === 'Nessuna operazione vinta',
        `${name}: il menu ha quattro riquadri (${m.kinds.join(', ')}) e «${m.btn}» («${m.mp}»)`);
      await noScroll('menu');
      await shot('menu');
    }

    // 2. Elenco delle operazioni e difficoltà.
    {
      await press(page, touch, '#ovOps');
      const l = await ev(page, () => ({
        ov: window.__wz.ui.overlay, ids: [...document.querySelectorAll('#overlay [data-op]')].map(b => b.dataset.op),
        st: [...document.querySelectorAll('#overlay [data-op] .fst')].map(e => e.textContent.trim()),
        names: [...document.querySelectorAll('#overlay [data-op] .fboss b')].map(e => e.textContent), diffs: [...document.querySelectorAll('#overlay [data-odiff]')].map(b => b.dataset.odiff + (b.classList.contains('on') ? '*' : '')),
        sil: [...document.querySelectorAll('#overlay [data-op] canvas[data-boss]')].length,
      }));
      check(l.ov === 'ops' && l.ids.join(',') === IDS.join(',') && l.st.every(s => s === 'Da giocare') && l.sil === 5 && l.names.length === 5,
        `${name}: «Scegli l’operazione» mostra le cinque operazioni in ordine, «Da giocare», con il boss disegnato (${l.names.join(', ')})`);
      check(l.diffs.join(',') === 'facile,normale*,difficile', `${name}: difficoltà nell’elenco, «Veterano» scelta (${l.diffs.join(', ')})`);
      await press(page, touch, '#overlay [data-odiff="difficile"]');
      const d1 = await ev(page, k => ({ st: window.__wz.opsState().diff, ls: JSON.parse(localStorage.getItem(k) || '{}').diff }), KEY);
      await press(page, touch, '#overlay [data-odiff="normale"]');
      const d2 = await ev(page, () => window.__wz.opsState().diff);
      check(d1.st === 'difficile' && d1.ls === 'difficile' && d2 === 'normale', `${name}: la difficoltà scelta si ricorda in wz.operazioni (${d1.st}/${d1.ls}, poi ${d2})`);
      await noScroll('elenco delle operazioni');
      await shot('elenco');
    }

    // 3. Presentazione, barra e una fase per quattro operazioni.
    {
      // Binario morto: Treno con cinque vagoni, una fase (corre più veloce), niente battute di Latina.
      await startOp(page, touch, name, 'binario-morto', check, shot);
      let b = await barState(page);
      const t0 = await ev(page, () => ({ cars: window.__wz.boss().cars, parts: window.__wz.boss().parts.length }));
      check(b.visible && b.inside && b.ticks === 1 && b.dots === 5 && b.dotsOff === 0 && b.phase === 'Fase 1/2' && b.hp === 100,
        `${name}: binario-morto: barra del boss dentro lo schermo con una tacca, cinque pallini e «${b.phase}» (vita ${b.hp}%)`);
      check(t0.cars === 5, `${name}: binario-morto: cinque vagoni disegnati sulla ferrovia (${t0.cars})`);
      const k1 = await ev(page, () => __op.killPart());
      await page.waitForTimeout(300);
      b = await barState(page);
      check(k1 === 'vagone-1' && b.dotsOff === 1, `${name}: binario-morto: un vagone distrutto spegne un pallino (${k1}, spenti ${b.dotsOff})`);
      for (let i = 0; i < 4; i++) await ev(page, () => __op.killPart());
      await page.waitForTimeout(300);
      b = await barState(page);
      const tr = await ev(page, () => ({ phase: window.__wz.boss().phase, speedK: __op.boss().speedK }));
      check(b.dotsOff === 5 && tr.phase === 2 && b.phase === 'Fase 2/2' && tr.speedK === 1.5, `${name}: binario-morto: tutti i vagoni giù, fase 2 (barra «${b.phase}», velocità ×${tr.speedK})`);
      // battute di Latina: non escono nell'operazione (fabbrica nemica distrutta, città, strade)
      await ev(page, () => {
        const E = window.__wz.engine, f = E.S.ents.find(e => e.owner === 1 && e.type === 'factory');
        if (f) E.kill(f, 0);
        __op.run(30);
      });
      await page.waitForTimeout(1500);
      const lt = await ev(page, () => window.__wz.latina());
      check(lt.done.length === 0 && lt.pending.length === 0, `${name}: binario-morto: niente battute di Latina (dette ${lt.done.length}, in attesa ${lt.pending.length})`);
      await noScroll('binario morto');
      await shot('binario-morto');
      await backToOps(page, touch);

      // Acque nere: il Leviatano si immerge sotto metà vita, «sott’acqua» sulla barra.
      await startOp(page, touch, name, 'acque-nere', check, null);
      b = await barState(page);
      check(b.visible && b.ticks === 1 && b.dots === 4 && !b.sub, `${name}: acque-nere: barra con una tacca e quattro pallini (${b.phase})`);
      for (let i = 0; i < 4; i++) await ev(page, () => __op.killPart());
      await page.waitForTimeout(400);
      b = await barState(page);
      const lv = await ev(page, () => ({ sub: window.__wz.boss().sub, phase: window.__wz.boss().phase }));
      check(lv.sub && lv.phase === 2 && b.sub && /sott’acqua/.test(b.after) && b.dotsOff === 4, `${name}: acque-nere: sotto metà si immerge e la barra dice «sott’acqua» (${b.after}, fase ${lv.phase})`);
      await shot('acque-nere-immerso');
      await ev(page, () => __op.run(11));
      await page.waitForTimeout(400);
      b = await barState(page);
      check(!b.sub && !(await ev(page, () => window.__wz.boss().sub)), `${name}: acque-nere: dopo 10 s riemerge e la barra torna normale`);
      await backToOps(page, touch);

      // Il cuore d'acciaio: scudo della Fortezza sulla barra finché girano i generatori.
      await startOp(page, touch, name, 'cuore-d-acciaio', check, null);
      b = await barState(page);
      check(b.visible && b.shield > 99 && b.shielded && b.dots === 3 && b.ticks === 1, `${name}: cuore-d-acciaio: barra con lo scudo pieno (${b.shield}%), tre generatori e una tacca (${b.phase})`);
      await ev(page, () => __op.killPart());
      await page.waitForTimeout(300);
      const b1 = await barState(page);
      await ev(page, () => { __op.killPart(); __op.killPart(); });
      await page.waitForTimeout(400);
      const b2 = await barState(page);
      check(b1.shield > 60 && b1.shield < 70 && b1.dotsOff === 1 && b2.shield === 0 && !b2.shielded && b2.dotsOff === 3,
        `${name}: cuore-d-acciaio: lo scudo cala a ogni generatore (${b1.shield.toFixed(0)}%) e sparisce con l'ultimo (${b2.shield}%)`);
      await ev(page, () => __op.hit(60000));
      await page.waitForTimeout(300);
      const fz = await ev(page, () => ({ phase: window.__wz.boss().phase }));
      b = await barState(page);
      check(fz.phase === 2 && b.phase === 'Fase 2/2', `${name}: cuore-d-acciaio: sotto il 35% passa alla fase 2 («${b.phase}»)`);
      await shot('cuore-d-acciaio');
      await backToOps(page, touch);

      // Ali nere: l'Avvoltoio, motori e mitragliere come pallini; prima fase sotto metà vita.
      await startOp(page, touch, name, 'ali-nere', check, null);
      b = await barState(page);
      check(b.visible && b.ticks === 2 && b.dots === 4, `${name}: ali-nere: barra con due tacche e quattro pallini (${b.phase})`);
      for (let i = 0; i < 4; i++) await ev(page, () => __op.killPart());
      await ev(page, () => __op.hit(140000));
      await page.waitForTimeout(400);
      const av = await ev(page, () => ({ phase: window.__wz.boss().phase, life: __op.life(), nukes: window.__wz.S.nukes.length }));
      b = await barState(page);
      check(av.phase === 2 && b.phase === 'Fase 2/3' && av.nukes === 0 && b.dotsOff === 4, `${name}: ali-nere: sotto metà vita fase 2 («${b.phase}», vita ${(av.life * 100).toFixed(0)}%), niente atomica`);
      await noScroll('ali nere');
      await shot('ali-nere');
      await backToOps(page, touch);
    }

    // 4. Vittoria completa di Ferro sul Serra.
    {
      await startOp(page, touch, name, 'ferro-sul-serra', check, shot);
      let b = await barState(page);
      check(b.visible && b.ticks === 2 && b.dots === 4 && b.phase === 'Fase 1/3', `${name}: ferro-sul-serra: barra con due tacche, quattro torrette e «${b.phase}»`);
      await shot('barra');
      const nE0 = await ev(page, () => window.__wz.engine.S.ents.filter(e => !e.dead && e.owner === 1 && e.kind === 'unit' && !e.boss).length);
      for (let i = 0; i < 4; i++) await ev(page, () => __op.killPart());
      await page.waitForTimeout(400);
      b = await barState(page);
      const p2 = await ev(page, () => ({ phase: window.__wz.boss().phase, nE: window.__wz.engine.S.ents.filter(e => !e.dead && e.owner === 1 && e.kind === 'unit' && !e.boss).length }));
      check(b.dotsOff === 4 && p2.phase === 2 && b.phase === 'Fase 2/3' && p2.nE >= nE0 + 4, `${name}: ferro-sul-serra: torrette giù, fase 2 con i rinforzi (mezzi nemici ${nE0} → ${p2.nE})`);
      await ev(page, () => __op.hit(4 * 70000)); // scafo da 100 000 a circa 30 000: sotto un quinto
      await page.waitForTimeout(300);
      b = await barState(page);
      check(b.phase === 'Fase 3/3' && (await ev(page, () => window.__wz.boss().phase)) === 3, `${name}: ferro-sul-serra: sotto un quinto fase 3 («${b.phase}»)`);
      // morte: sequenza, rallentatore, poi il rapporto
      await ev(page, () => __op.hit(1e9));
      const d0 = await ev(page, () => ({ dying: window.__wz.boss().dying, present: window.__wz.boss().present }));
      const slow = await page.waitForFunction(() => window.__wz.boss().slow, null, { timeout: 5000 }).then(() => true, () => false);
      await page.waitForTimeout(200);
      await shot('morte');
      const hold = await ev(page, () => ({ end: !!document.getElementById('ovOpsBack'), phase: window.__wz.S.phase }));
      check(d0.dying && !d0.present && slow, `${name}: ferro-sul-serra: alla morte parte la sequenza con il rallentatore (sequenza ${d0.dying}, rallentatore ${slow})`);
      check(hold.phase === 'won' && !hold.end, `${name}: ferro-sul-serra: il rapporto aspetta la fine della sequenza (vinta ${hold.phase === 'won'}, rapporto già aperto ${hold.end})`);
      await page.waitForFunction(() => !!document.getElementById('ovOpsBack'), null, { timeout: 8000 }).catch(() => {});
      const r = await ev(page, k => {
        const W = window.__wz, s = W.opsState();
        return {
          title: document.getElementById('ovt')?.textContent.replace(/\s+/g, ' ').trim(), stats: [...document.querySelectorAll('#overlay .stats > div')].map(d => d.textContent.replace(/\s+/g, ' ').trim()),
          rec: !!document.querySelector('#overlay .stats .rec'), time: Math.round(W.S.time), op: s.ops['ferro-sul-serra'], ls: JSON.parse(localStorage.getItem(k) || '{}'),
        };
      }, KEY);
      const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      check(r.title === 'Operazione compiuta' && r.rec && r.stats[0].includes('record') && r.op.done && r.op.best === r.time,
        `${name}: ferro-sul-serra: rapporto «${r.title}» con il tempo e il record (${r.stats.slice(0, 2).join(' · ')}; salvato ${JSON.stringify(r.op)})`);
      const lsOp = r.ls.ops ? r.ls.ops['ferro-sul-serra'] : r.ls['ferro-sul-serra'];
      check(lsOp && lsOp.done === true && lsOp.best === r.time, `${name}: ferro-sul-serra: vittoria e miglior tempo in localStorage wz.operazioni (${JSON.stringify(lsOp)})`);
      await noScroll('rapporto');
      await shot('rapporto');
      await press(page, touch, '#ovOpsBack');
      const f = await ev(page, () => ({ ov: window.__wz.ui.overlay, st: document.querySelector('#overlay [data-op="ferro-sul-serra"] .fst')?.textContent.trim(), done: document.querySelector('#overlay [data-op="ferro-sul-serra"]')?.classList.contains('done'), won: document.querySelector('#overlay .cstat b')?.textContent }));
      check(f.ov === 'ops' && f.done && f.st === `Vinta · miglior tempo ${mmss(r.time)}` && f.won === '1/5',
        `${name}: ferro-sul-serra: la cartella dice «${f.st}» e il conto «${f.won}»`);
      await shot('elenco-vinta');
      // il menu principale conta le operazioni vinte
      await press(page, touch, '#ovBack');
      const mp = await ev(page, () => document.querySelector('#overlay .mode.ops .mp')?.textContent);
      check(mp === '1/5 operazioni vinte', `${name}: il menu principale conta le operazioni vinte («${mp}»)`);
    }

    // 5. Poligono: il Treno rifiutato con l'avviso, il Colosso che compare con la sua barra.
    {
      await press(page, touch, '#ovPoly');
      await page.waitForTimeout(400);
      await ev(page, installHelpers);
      await openTab(page, touch, 'foe');
      await press(page, touch, '#tabbody [data-act="foemode"][data-v="boss"]');
      const tiles = await ev(page, () => [...document.querySelectorAll('#tabbody [data-act="foeboss"]')].map(b => b.dataset.v));
      check([...tiles].sort().join(',') === 'avvoltoio,colosso,fortezza,leviatano,treno',
        `${name}: poligono: la scheda «Nemici» → «Boss» elenca i cinque superboss (${tiles.join(', ')})`);
      await press(page, touch, '#tabbody [data-act="foeboss"][data-v="treno"]');
      const hint = await ev(page, () => document.querySelector('#tabbody .bosst + .hint')?.textContent || '');
      await ev(page, () => __op.clearToasts());
      const pt = await ev(page, () => __op.free(30, 24));
      await press(page, touch, '#tabbody [data-act="foego"]');
      await tapWorld(page, touch, pt[0], pt[1]);
      if (touch) await press(page, touch, '#btnPlaceOk');
      await page.waitForTimeout(250);
      const tr = await ev(page, () => ({ boss: !!__op.boss(), toasts: __op.toasts().join(' | ') }));
      check(!tr.boss && /Il Treno corazzato corre solo sulla ferrovia/.test(tr.toasts) && /ferrovia/.test(hint),
        `${name}: poligono: il Treno non compare e c’è l’avviso («${tr.toasts}»; suggerimento «${hint}»)`);
      if (touch) await press(page, touch, '#btnPlaceNo'); else { await page.keyboard.press('Escape'); await page.waitForTimeout(450); }
      await openTab(page, touch, 'foe');
      await press(page, touch, '#tabbody [data-act="foeboss"][data-v="colosso"]');
      await press(page, touch, '#tabbody [data-act="foego"]');
      await tapWorld(page, touch, pt[0], pt[1]);
      if (touch) await press(page, touch, '#btnPlaceOk');
      await page.waitForTimeout(500);
      if (touch) await press(page, touch, '#btnPlaceNo'); else { await page.keyboard.press('Escape'); await page.waitForTimeout(450); }
      const co = await ev(page, () => ({ b: __op.boss() ? __op.boss().boss : null, awake: __op.boss()?.awake, cinema: window.__wz.boss().cinema }));
      const pb = await barState(page);
      check(co.b === 'colosso' && co.awake && !co.cinema && pb.visible && pb.dots === 4, `${name}: poligono: il Colosso compare dove si tocca, senza presentazione, con la sua barra (${pb.phase}, pallini ${pb.dots})`);
      await noScroll('poligono');
      await shot('poligono-boss');
    }

    if (touch) check(!scroll.length, `${name}: nessuno scorrimento orizzontale nelle operazioni${scroll.length ? ' (' + scroll.join(', ') + ')' : ''}`);
    check(errors.length === 0, `${name}: nessun errore JavaScript né di console nelle operazioni${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await ctx.close();

    // 6. «Riduci movimento»: niente rallentatore alla morte del boss, ma il rapporto arriva.
    {
      const rctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
      const rp = await rctx.newPage();
      const rerr = [];
      rp.on('pageerror', e => rerr.push(e.message));
      rp.on('console', m => { if (m.type() === 'error') rerr.push('console: ' + m.text()); });
      await rp.goto(url);
      await ev(rp, k => localStorage.removeItem(k), KEY);
      await rp.reload(); await rp.waitForTimeout(400);
      await press(rp, touch, '#ovOps');
      await startOp(rp, touch, `${name} (riduci movimento)`, 'ali-nere', check, null);
      // Vittoria con S.time a t0 (secondi con i decimali); restituisce rapporto e stato.
      const winAt = async t0 => {
        await ev(rp, t0 => {
          window.__slow = false;
          const tick = () => { if (window.__wz.boss().slow) window.__slow = true; if (!document.getElementById('ovOpsBack')) requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
          while (__op.killPart()) { /* tutte le parti */ }
          __op.boss().phase = 9; // senza l'atomica dell'ultima fase
          window.__wz.S.time = t0; // tempo con i decimali: il rapporto deve mostrarlo come il record salvato
          __op.hit(1e9);
        }, t0);
        const got = await rp.waitForFunction(() => !!document.getElementById('ovOpsBack'), null, { timeout: 9000 }).then(() => true, () => false);
        const rr = await ev(rp, () => ({ stats: [...document.querySelectorAll('#overlay .stats > div b')].slice(0, 2).map(e => e.textContent), rec: !!document.querySelector('#overlay .stats .rec'), best: window.__wz.opsState().ops['ali-nere'].best, t: window.__wz.S.time, slow: window.__slow, title: document.getElementById('ovt')?.textContent.replace(/\s+/g, ' ').trim(), rm: matchMedia('(prefers-reduced-motion: reduce)').matches, op: window.__wz.opsState().ops['ali-nere'] }));
        return { got, ...rr };
      };
      const rn = `${name} (riduci movimento)`;
      const r1 = await winAt(100.6);
      check(r1.rm && r1.got && !r1.slow && r1.title === 'Operazione compiuta' && r1.op.done,
        `${rn}: niente rallentatore alla morte del boss (${r1.slow ? 'rallentatore acceso' : 'nessuno'}), ma il rapporto arriva («${r1.title}»)`);
      // «Tempo» e «Miglior tempo» arrotondati allo stesso modo (opTime in client/operations.js, come finishOperation)
      check(r1.stats[0] === '01:41' && r1.stats[1] === '01:41' && r1.best === 101 && r1.rec,
        `${rn}: al primo record «Tempo» e «Miglior tempo» coincidono (${r1.stats.join(' e ')}; S.time ${r1.t.toFixed(2)} s, salvato ${r1.best} s)`);
      await rp.screenshot({ path: path.join(outDir, `${name}-operazioni-riduci-movimento.png`) });
      // di nuovo, con 99,5 s: nuovo record, 01:40 tutti e due
      await press(rp, touch, '#ovOpsBack');
      await rp.waitForFunction(() => window.__wz.ui.overlay === 'ops');
      await startOp(rp, touch, rn, 'ali-nere', check, null);
      const r2 = await winAt(99.5);
      check(r2.got && r2.stats[0] === '01:40' && r2.stats[1] === '01:40' && r2.best === 100 && r2.rec && r2.t < 100.5,
        `${rn}: con ${r2.t.toFixed(2)} s il nuovo record dice «Tempo» e «Miglior tempo» uguali (${r2.stats.join(' e ')}; salvato ${r2.best} s)`);
      await rp.screenshot({ path: path.join(outDir, `${name}-operazioni-riduci-movimento.png`) });
      check(rerr.length === 0, `${name} (riduci movimento): nessun errore JavaScript né di console${rerr.length ? ': ' + rerr.slice(0, 3).join(' | ') : ''}`);
      await rctx.close();
    }
  }
}

// Da sola: node tests/e2e/operazioni.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
  const failures = [], known = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const todo = (ok, msg) => { if (!ok) known.push(msg); console.log(`${ok ? 'ok  ' : 'TODO'} ${msg}`); };
  const landscape = { ...devices['Pixel 7'], viewport: { width: 851, height: 393 }, screen: { width: 851, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']], ['telefono-orizzontale', landscape]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runOpsChecks({ browser, url, check, todo, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (known.length) console.log(`\n${known.length} problemi noti (TODO):\n- ${known.join('\n- ')}`);
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli delle operazioni sono passati.');
}
