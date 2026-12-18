// Versione di prova (piano 11): la build con WZ_TUTTO_SBLOCCATO=1 completa la campagna salvata una sola volta
// (chiave wz.provaSbloccata) e lo dice («Versione di prova…»); la build normale no.
//   1. Build di prova in una cartella temporanea: si costruisce dist/ con la variabile, si copia dist/index.html fuori e
//      si ricostruisce subito dist/ normale (alla fine dist/ è identico a prima: stessa impronta SHA-256).
//   2. Build di prova, dispositivo nuovo: avviso «Versione di prova», riga nel menu, «Missioni» con 8 missioni vinte,
//      campagna salvata con tutte le ricerche; «Ricomincia la campagna» resta valida dopo il ricaricamento (una volta sola).
//   3. Build di prova con una campagna a metà: diventa completa e i migliori tempi già fatti restano.
//   4. Build normale: campagna nuova con una sola missione sbloccata, niente avviso né riga di prova, e la chiave
//      wz.provaSbloccata non cambia nulla.
// La richiama smoke.mjs (npm run e2e); da sola: npm run build && node tests/e2e/prova.mjs
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
const CAMP = 'wz.campagna', TRIAL = 'wz.provaSbloccata';
const NOTE = 'Versione di prova: campagna completata, tutte le missioni sbloccate.';
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16);
const build = env => execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, env: { ...process.env, ...env }, stdio: 'pipe' }).toString();

async function press(page, touch, sel) {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  if (touch) await l.tap(); else await l.click();
  await page.waitForTimeout(200);
}
// Stato del menu principale e della campagna salvata.
const menuState = page => page.evaluate(([c, t]) => {
  let camp = null; try { camp = JSON.parse(localStorage.getItem(c)); } catch (e) { camp = null; }
  return {
    ov: window.__wz.ui.overlay, trialRow: document.querySelector('#overlay .mp.trial')?.textContent.trim() || null,
    missions: !!document.getElementById('ovMissions'), campBtn: document.getElementById('ovCamp')?.textContent.trim(),
    toasts: [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent.trim()),
    key: localStorage.getItem(t), camp: camp && { unlocked: camp.unlocked, done: (camp.done || []).length, tech: Object.keys(camp.tech || {}).length, best: camp.best || {}, hero: camp.hero && camp.hero.rank },
    nMissions: window.__wz.engine.MISSIONS.length, nTech: window.__wz.engine.TECH.length,
  };
}, [CAMP, TRIAL]);

export async function runTrialChecks({ browser, check, profiles }) {
  mkdirSync(outDir, { recursive: true });
  const dist = path.join(root, 'dist/index.html');
  // 1. Le due build: quella di prova copiata fuori da dist/, poi dist/ di nuovo normale.
  const before = sha(dist);
  const tmp = mkdtempSync(path.join(tmpdir(), 'wz-prova-'));
  let trialUrl = null, log = '';
  try {
    log = build({ WZ_TUTTO_SBLOCCATO: '1' });
    copyFileSync(dist, path.join(tmp, 'index.html'));
    trialUrl = pathToFileURL(path.join(tmp, 'index.html')).href;
  } finally {
    build({ WZ_TUTTO_SBLOCCATO: '' });
  }
  const after = sha(dist), trialSha = sha(path.join(tmp, 'index.html'));
  check(/Versione di prova/.test(log) && trialSha !== after, `build di prova: WZ_TUTTO_SBLOCCATO=1 produce un gioco diverso (${trialSha} contro ${after})`);
  check(before === after, `build di prova: alla fine dist/ è di nuovo la build normale (impronta ${before} → ${after})`);
  const normalUrl = pathToFileURL(dist).href;

  for (const [name, opts] of profiles) {
    const touch = !!opts.hasTouch;
    // 2. Build di prova su un dispositivo nuovo.
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
      await page.goto(trialUrl); await page.waitForTimeout(1100);
      const m = await menuState(page);
      check(m.ov === 'start' && m.trialRow === NOTE && m.missions && m.camp && m.camp.unlocked === m.nMissions && m.camp.done === m.nMissions && m.camp.tech === m.nTech && m.key === '1',
        `${name} (prova): al primo avvio la campagna è completata (vinte ${m.camp && m.camp.done}/${m.nMissions}, ricerche ${m.camp && m.camp.tech}/${m.nTech}, chiave ${m.key}) e il menu dice «${m.trialRow}»`);
      check(m.toasts.includes(NOTE), `${name} (prova): avviso «${NOTE}» (${JSON.stringify(m.toasts)})`);
      await page.screenshot({ path: path.join(outDir, `${name}-prova-menu.png`) });
      if (m.missions) {
        await press(page, touch, '#ovMissions');
        const f = await page.evaluate(() => ({ ov: window.__wz.ui.overlay, all: document.querySelectorAll('#overlay .folder').length, done: document.querySelectorAll('#overlay .folder.done').length, locked: document.querySelectorAll('#overlay .folder:disabled').length, stat: document.querySelector('#overlay .cstat b')?.textContent }));
        check(f.ov === 'campaign' && f.all === 8 && f.done === 8 && f.locked === 0 && f.stat === '8/8', `${name} (prova): «Missioni» mostra ${f.done} missioni completate su ${f.all}, nessuna bloccata («${f.stat}»)`);
        await page.screenshot({ path: path.join(outDir, `${name}-prova-missioni.png`) });
        // «Ricomincia la campagna» e ricaricamento: lo sblocco non si ripete
        await press(page, touch, '#ovReset');
        await press(page, touch, '#ovResetYes');
        await page.reload(); await page.waitForTimeout(1100);
        const r = await menuState(page);
        check(r.camp && r.camp.unlocked === 1 && r.camp.done === 0 && !r.missions && !r.toasts.includes(NOTE) && r.key === '1',
          `${name} (prova): dopo «Ricomincia la campagna» e il ricaricamento lo sblocco non si ripete (sbloccate ${r.camp && r.camp.unlocked}, vinte ${r.camp && r.camp.done}, avviso ${r.toasts.includes(NOTE) ? 'sì' : 'no'})`);
      }
      check(errors.length === 0, `${name} (prova): nessun errore JavaScript né di console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
      await ctx.close();
    }
    // 3. Build di prova con una campagna a metà: completata, il miglior tempo resta.
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(normalUrl); await page.waitForTimeout(300);
      const half = await page.evaluate(k => {
        const E = window.__wz.engine, ms = E.MISSIONS;
        const c = E.normalizeCampaign({ unlocked: 3, done: [ms[0].id, ms[1].id], best: { [ms[0].id]: 321 } });
        localStorage.setItem(k, JSON.stringify(c)); return { id: ms[0].id };
      }, CAMP);
      await page.goto(trialUrl); await page.waitForTimeout(1100);
      const m = await menuState(page);
      check(m.camp && m.camp.done === m.nMissions && m.camp.best[half.id] === 321 && m.toasts.includes(NOTE),
        `${name} (prova): una campagna a metà diventa completa e il miglior tempo già fatto resta (vinte ${m.camp && m.camp.done}, tempo ${m.camp && m.camp.best[half.id]})`);
      await ctx.close();
    }
    // 4. Build normale: campagna nuova con una sola missione sbloccata, niente prova.
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(normalUrl); await page.waitForTimeout(1100);
      const m = await menuState(page);
      await press(page, touch, '#ovCamp');
      const brief = await page.evaluate(k => ({ ov: window.__wz.ui.overlay, camp: JSON.parse(localStorage.getItem(k) || 'null') }), CAMP);
      const sum = await page.evaluate(() => { const E = window.__wz.engine; let c = null; try { c = JSON.parse(localStorage.getItem('wz.campagna')); } catch (e) { c = null; } return E.campaignSummary(E.normalizeCampaign(c)).missions.filter(x => x.unlocked).length; });
      check(!m.trialRow && !m.missions && m.key === null && !m.toasts.includes(NOTE) && m.campBtn === 'Inizia la campagna' && brief.ov === 'brief' && sum === 1,
        `${name} (normale): campagna nuova con 1 sola missione sbloccata (${sum}), niente «Versione di prova» né «Missioni»`);
      // la chiave della prova lasciata da una build di prova non cambia nulla nella build normale
      await page.evaluate(k => { localStorage.setItem(k, '1'); localStorage.removeItem('wz.campagna'); }, TRIAL);
      await page.reload(); await page.waitForTimeout(1100);
      const m2 = await menuState(page);
      check(!m2.trialRow && !m2.missions && (!m2.camp || m2.camp.unlocked === 1), `${name} (normale): con la chiave «${TRIAL}» già presente la campagna resta nuova`);
      await ctx.close();
    }
  }
  rmSync(tmp, { recursive: true, force: true });
}

// Da sola: node tests/e2e/prova.mjs (dopo npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  const all = [['desktop', { viewport: { width: 1280, height: 800 } }], ['telefono', devices['Pixel 7']]];
  const only = process.env.E2E_PROFILE;
  const browser = await chromium.launch();
  try { await runTrialChecks({ browser, check, profiles: all.filter(([n]) => !only || n === only) }); } finally { await browser.close(); }
  if (failures.length) { console.error(`\n${failures.length} controlli falliti.`); process.exit(1); }
  console.log('\nTutti i controlli della versione di prova sono passati.');
}
