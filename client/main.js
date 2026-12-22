// Avvio del client: collega gli eventi del motore al disegno e all'interfaccia, poi fa girare il ciclo.
import { P, S, ent, onEvent, step, loadState, serialize } from '../engine/index.js';
import { ui, fxs } from './state.js';
import { initRender, resize, renderTerrain, updateFogImage, spawnFx, updParts, updHero, render, renderMini, resetFx, unitSpawned, structPlaced, structBuilt, renderState } from './render.js';
import { heroFx, heroState, heroUnit } from './hero.js';
import { rankUp, resetVeterans, veteransState, nicksDump, nicksLoad } from './veterans.js';
import { initAudio, fxSound, uiSfx, audioState, onAudioReady, heard, weatherAudio } from './audio.js';
import { wx } from './weather.js';
import { attachMusic, musicMode, musicMission, musicHit, musicDuck, musicState } from './music.js';
import { fxq, frameTick, unitsTick, onQualityChange, qualityState, setPref, qualityNewMap } from './quality.js';
const fxPref = () => fxq.pref;
import { initInput, camScroll } from './input.js';
import { initUI, renderPanel, updateBar, updateSelCount, toast, toastGo, startGame, randomSeed } from './ui.js';
import { alertFx, alertPing, alertBuilt, alertToast, alertNuke, updateArrows, resetAlerts } from './alerts.js';
import { TRIAL, TRIAL_NOTE, trialJustApplied } from './campaign.js';
import { nukeEvent, updNuke, syncNukes, nukeTest, nukeState } from './nuke.js';
import { isAir, isBomber, airStats } from './air.js';
import { airAudio, airHeard } from './audio.js';
import { initLayout } from './layout.js';
import { setMapPref, setWeatherPref } from './prefs.js';
import { resetLatina, latinaFx, latinaBuilt, latinaTick, latinaState } from './latina.js';
import { initDrawer, updatePlacebar } from './drawer.js';
import { initScreens, showStart, showEnd, showCampaign, showBrief, refreshObjective, resetObjectiveHud, limitText, missionIndex } from './screens.js';
import { initSandbox, sandboxTick } from './poligono.js';
import { initBoss, bossEvent, bossFx, updBoss, resetBoss, bossTimeScale, bossCinema, bossHoldEnd, bossMusic, bossState, setBossNotify, setBossSpawn } from './boss.js';
import { opsState } from './operations.js';
import { vecchiaFx, vecchiaEvent, updVecchia, vecchiaState, vecchiaFxScale } from './vecchia.js';
import { showOps, showOpBrief } from './screens.js';

const cv = document.getElementById('view'), mini = document.getElementById('mini');
initRender(cv, mini);

initAudio();
onAudioReady((ac, master) => attachMusic(ac, master));
// cambio del livello di qualità: la tela della mappa prende la risoluzione del nuovo livello all'inizio del fotogramma
// dopo, prima di disegnare (cambiare la misura della tela la svuota: fatto dopo il disegno, si vedrebbe un fotogramma
// vuoto)
let resizeDue = false;
onQualityChange(() => { resizeDue = true; });

// Un errore in una parte del fotogramma non deve fermare il ciclo: la parte salta quel fotogramma e le altre
// vanno avanti. L'errore resta visibile: si segnala come errore non gestito (console e test end-to-end),
// una sola volta per tipo, così un errore che si ripete non riempie la console a ogni fotogramma.
const reported = new Set();
function guard(part, fn) {
  try { fn(); } catch (err) {
    const key = `${part}|${err && err.name}|${String(err && err.message).replace(/[-\d.]+/g, '#')}`;
    if (reported.has(key)) return;
    reported.add(key);
    console.error(`Errore nel fotogramma (${part}); il gioco continua.`);
    if (typeof reportError === 'function') reportError(err); else setTimeout(() => { throw err; });
  }
}
onEvent((type, d) => {
  // Nuova mappa o partita caricata: l'evento arriva da dentro loadState, quindi un errore del solo disegno non deve
  // risalire fino a loadState (la partita salvata andrebbe persa): ogni parte è protetta da sola e l'errore resta
  // visibile in console.
  if (type === 'world') { guard('mondo: effetti', resetFx); guard('mondo: boss', resetBoss); guard('mondo: avvisi', () => { resetAlerts(); resetLatina(); resetVeterans(); qualityNewMap(); }); guard('mondo: terreno', () => renderTerrain(S.seed)); guard('mondo: atomica', syncNukes); }
  else if (type === 'fog') updateFogImage();
  // i colpi della Macchina di Villo (hero: true) hanno i loro effetti (hero.js) al posto di quelli di serie
  else if (type === 'fx') { let own = false; guard('boss: colpi', () => { own = bossFx(d); }); if (!own && !vecchiaFx(d) && !heroFx(d)) spawnFx(d); fxSound(d); musicFx(d); alertFx(d); latinaFx(d); }
  else if (type === 'toast') {
    // avvisi con una posizione (contatto, edificio pronto o perso, reparti in arrivo): toccandoli si va lì
    alertToast(toast(d.text, d.kind), d);
    if (d.kind === 'bad') musicHit(/^Contatto nemico/.test(d.text) ? 0.3 : 0.1);
    // allarme radio sul contatto nemico; i toast di «pronto» e «ricerca» fanno da riserva agli eventi dedicati
    // (i suoni hanno un intervallo minimo, quindi non si sentono due volte)
    if (d.kind === 'bad' && /^Contatto nemico/.test(d.text)) uiSfx('alarm');
    else if (/^Ricerca completata/.test(d.text)) uiSfx('research');
    else if (/ (pronto|pronta) nel settore/.test(d.text)) uiSfx('built');
  }
  else if (type === 'ping') { fxs.pings.push({ x: d.x, y: d.y, t: S.time }); alertPing(d); }
  else if (type === 'unit') { unitSpawned(d); if (d.owner === P) uiSfx('unitReady'); }
  else if (type === 'built') { structBuilt(d); alertBuilt(d); latinaBuilt(d); if (d.owner === P) uiSfx('built'); }
  else if (type === 'research') { if (d.owner === P) uiSfx('research'); }
  else if (type === 'placed') structPlaced(d);
  else if (type === 'objective') refreshObjective(d);
  // promozione: lampo e suono; per gli assi del giocatore un avviso con il soprannome, che porta sul mezzo
  else if (type === 'rank') rankUp(d, (text, x, y) => { const el = toast(text); if (el) toastGo(el, x, y); });
  // Macchina di Villo distrutta o di ritorno: gli avvisi li manda il motore; qui il segnale sulla minimappa
  // Vecchia di Villo (vecchia.js): arrivo, megalaser, cazzotto, Vecchia distrutta
  else if (type === 'hero') { if (d.x != null) fxs.pings.push({ x: d.x, y: d.y, t: S.time }); if (d.state === 'back') uiSfx('unitReady'); guard('vecchia', () => vecchiaEvent(d)); }
  // superboss (boss.js): presentazione, fasi, parti, scudo, morte
  else if (type === 'boss') guard('boss', () => bossEvent(d || {}));
  // la morte di un superboss finisce prima del rapporto (esplosione a fasi e rallentatore)
  else if (type === 'end') { if (!bossHoldEnd(d.won, d.reason, showEnd)) showEnd(d.won, d.reason); }
  // bomba atomica: decollo del bombardiere nemico (sirena, freccia e segno sulla minimappa che lo seguono), sgancio
  // (conto alla rovescia sul punto), esplosione e fine della zona radioattiva (nuke.js)
  else if (type === 'nuke') {
    nukeEvent(d); alertNuke(d);
    if (d.state === 'launch' && d.owner !== P) { uiSfx('siren'); musicHit(0.4); }
    else if (d.state === 'drop' && d.owner !== P) uiSfx('siren');
  }
});
// Voci dei motori degli aerei (ogni 0,2 s): rotori degli elicotteri e rombo del bombardiere, dal più vicino.
function airSound() {
  let r = 0, pr = 0, b = 0, pb = 0;
  if (S && (!ui.overlay || ui.overlay === 'help' || ui.overlay === 'exit')) for (const e of S.ents) {
    if (e.dead || e.kind !== 'unit' || !isAir(e)) continue;
    const h = airHeard(e.x, e.y, e.owner); if (!h) continue;
    if (isBomber(e)) { if (h.g > b) { b = h.g; pb = h.pan; } } else { r = Math.min(1, r + h.g * 0.55); if (h.g * 0.55 >= r * 0.5) pr = h.pan; }
  }
  airAudio(r, pr, b, pb);
}

// Musica: vampe ed esplosioni che il giocatore vede (o che lo riguardano) alzano l'intensità del combattimento;
// le esplosioni grandi vicine abbassano per un attimo la musica.
function musicFx(e) {
  if (e.k === 'flash') { const w = heard(e.x, e.y, e.owner); if (w) musicHit(0.03 * w); }
  else if (e.k === 'boom') {
    const kind = e.kind || (e.size >= 2 ? 'struct' : Math.abs(e.size - 0.9) < 0.01 ? 'unit' : 'shot');
    const w = heard(e.x, e.y, kind === 'shot' ? undefined : e.owner), mine = kind !== 'shot' && e.owner === P;
    if (kind === 'struct') { const v = Math.max(w, mine ? 0.6 : 0); if (v) musicHit(0.3 * v); if (w > 0.3) musicDuck(0.4); }
    else if (kind === 'unit') { const v = Math.max(w, mine ? 0.5 : 0); if (v) musicHit(0.15 * v); }
    else if (w) { musicHit(0.02 * w); if (e.size >= 1.5 && w > 0.5) musicDuck(0.2); }
  }
}
// Momento musicale secondo la schermata: menu, partita, vittoria o sconfitta; alla fine della campagna «Valle
// liberata». Il manuale e la conferma d'uscita lasciano la musica com'è.
function musicFor() {
  const o = ui.overlay;
  if (o === 'final') return 'finale';
  if (o === 'start' || o === 'campaign' || o === 'brief' || o === 'ops' || o === 'opbrief') return 'menu';
  if (o === 'help' || o === 'exit' || !S) return null;
  if (S.phase === 'won') return 'win';
  if (S.phase === 'lost') return 'lose';
  return o ? null : 'game';
}

let last = performance.now(), uiT = 0, mmT = 0;
function frame(now) {
  requestAnimationFrame(frame); // prima del lavoro: anche un errore non previsto non ferma il ciclo
  const iv = now - last, rdt = Math.min(0.05, iv / 1000), t0 = performance.now(); last = now;
  // rallentatore della morte di un superboss: gioco ed effetti insieme (boss.js); presentazione: gioco fermo
  const dt = rdt * bossTimeScale();
  guard('simulazione', () => { if (S && !ui.paused && !ui.overlay && S.phase === 'play' && !bossCinema()) for (let k = 0; k < ui.speed; k++) step(dt); });
  // cazzotto della Vecchia di Villo: rallentatore dei soli effetti attorno all'impatto (la simulazione va avanti)
  const fdt = dt * vecchiaFxScale();
  guard('effetti', () => { if (S && (!ui.paused || ui.overlay === 'ended')) { updParts(fdt); updHero(fdt); updNuke(fdt); updVecchia(fdt, ui.paused ? 0 : rdt); } });
  guard('boss', () => { if (S && (!ui.paused || ui.overlay === 'ended' || bossCinema())) updBoss(fdt, rdt); });
  if (ui.sel.length && ui.sel.some(id => !ent(id))) ui.sel = ui.sel.filter(id => ent(id));
  if (resizeDue) { resizeDue = false; guard('misure', resize); }
  guard('camera', () => camScroll(dt));
  // qualità adattiva: conta i mezzi in campo prima di disegnare (una battaglia grande parte subito dal livello giusto)
  // e misura il fotogramma solo a partita in corso
  const running = !!S && !ui.paused && !ui.overlay && S.phase === 'play';
  if (running && fxPref() === 'auto') { let units = 0; for (const e of S.ents) if (e.kind === 'unit' && !e.dead) units++; guard('qualità', () => unitsTick(units)); }
  guard('disegno', () => render(now));
  guard('frecce', () => { updateArrows(); updateSelCount(); updatePlacebar(); });
  guard('poligono', () => sandboxTick(iv / 1000));
  if ((mmT -= dt) <= 0) { mmT = 0.1; guard('minimappa', renderMini); }
  if ((uiT -= dt) <= 0) { uiT = 0.2; guard('pannello', () => { renderPanel(false); updateBar(); if (S && S.timeLimit) limitText(); if (S && !ui.overlay) latinaTick(t => toast(t)); }); guard('musica', () => { const m = musicFor(); if (m) { musicMission((S && bossMusic()) || (S && S.mission), S && S.objective && S.objective.stage); musicMode(m); } });
    // pioggia e suoni ovattati dalla nebbia solo a partita aperta (non sotto menu e briefing)
    guard('aerei', airSound); guard('meteo', () => { const inGame = !!S && (!ui.overlay || ui.overlay === 'help' || ui.overlay === 'exit' || ui.overlay === 'ended'); weatherAudio(inGame ? wx.rain : 0, inGame ? wx.fog : 0); }); }
  if (running) guard('qualità', () => frameTick(iv, performance.now() - t0, null));
}

function start(data) {
  initLayout();
  // versione di prova: avviso alla prima apertura dopo che la campagna è stata completata (client/campaign.js)
  if (TRIAL && trialJustApplied()) setTimeout(() => toast(TRIAL_NOTE), 600);
  new ResizeObserver(resize).observe(cv);
  new ResizeObserver(resize).observe(mini);
  resize();
  initInput(cv, mini);
  initUI(cv);
  initDrawer();
  initScreens();
  initSandbox();
  initBoss();
  setBossSpawn(spawnFx);
  setBossNotify((text, kind, x, y) => { const el = toast(text, kind); if (el && x != null) toastGo(el, x, y); });
  let restored = false;
  const ctx = (data && data.ctx) || {};
  try {
    if (data && data.S && data.S.ents) { loadState(data.S); if (data.cam) Object.assign(window.__wz.cam, data.cam); if (!S.mission && !S.sandbox && !S.operation) { ui.diff = data.S.diff; setMapPref(S.map || 'casuale'); setWeatherPref(S.weatherMode || 'clear'); } restored = true; }
  } catch (err) {
    // salvataggio non ripreso: si dice perché (console, con lo stack) e si avvisa il giocatore
    restored = false;
    console.warn('Salvataggio non ripreso:', err && err.stack ? err.stack : err);
    setTimeout(() => toast('Salvataggio non ripreso: si riparte dal menu.', 'warn'), 700);
  }
  if (restored) { ui.techBefore = Array.isArray(ctx.techBefore) ? ctx.techBefore : []; nicksLoad(ctx.nicks); resetObjectiveHud(); }
  // schermate fuori dalla partita: si torna alla stessa (il briefing riprepara la missione da capo)
  if (!restored || ctx.ov === 'start') { if (!restored) startGame(ui.diff, randomSeed()); showStart(); }
  else if (ctx.ov === 'campaign') showCampaign();
  else if (ctx.ov === 'brief' && missionIndex() >= 0) showBrief(missionIndex());
  else if (ctx.ov === 'ops') showOps();
  else if (ctx.ov === 'opbrief' && S.operation) showOpBrief(S.operation);
  else if (S.phase === 'play') {
    ui.overlay = null; ui.paused = true;
    document.getElementById('overlay').hidden = true;
    document.getElementById('btnPause').textContent = 'Riprendi'; document.getElementById('btnPause').classList.add('on');
  } else showEnd(S.phase === 'won');
  // Dentro l'anteprima di claude.ai la partita (anche una missione) sopravvive agli aggiornamenti della pagina.
  window.claude?.hot?.snapshot?.(() => S ? { S: serialize(), cam: { ...window.__wz.cam }, ctx: { ov: ui.overlay, techBefore: ui.techBefore || [], nicks: nicksDump() } } : {});
  requestAnimationFrame(frame);
}

// Aggancio per i test end-to-end (Playwright): permette di avanzare la simulazione senza aspettare; gfx() dice come
// si sta cuocendo il terreno (worker o filo principale) e se la visuale è pronta.
import * as engine from '../engine/index.js';
import { cam } from './state.js';
// Piano 10: gfx() riporta anche il meteo disegnato e le livree in cache; vets() i soprannomi; hero() la Macchina di
// Villo (posizione, grado, bagagliaio, effetti in corso); heroFire({ big, x, y, from }) fa partire un colpo dei «Bassi
// a palla» solo disegnato e suonato (gli stessi eventi fx del motore, senza danni): normale, o grosso con big: true.
function heroFire(o = {}) {
  const u = heroUnit(), from = o.from || (u ? [u.x, u.y] : [cam.x + 200, cam.y + 200]);
  const a = u ? u.ang : 0, x = o.x != null ? o.x : from[0] + Math.cos(a) * 150, y = o.y != null ? o.y : from[1] + Math.sin(a) * 150;
  const extra = o.big ? { hero: true, big: true } : { hero: true };
  for (const e of [{ k: 'flash', x: from[0], y: from[1], s: o.big ? 9 : 6, w: 'VILLO', owner: P, tx: x, ty: y, ...extra }, { k: 'boom', x, y, size: o.big ? 2.4 : 1.5, owner: P, kind: 'shot', ...extra }]) { heroFx(e); fxSound(e); musicFx(e); }
  return { x, y, big: !!o.big };
}
window.__wz = { engine, ui, cam, fxs, get S() { return S; }, step: dt => step(dt), P, audio: audioState, music: musicState, fxq: qualityState, setFx: setPref, gfx: renderState, latina: latinaState, vets: veteransState, hero: () => ({ ...heroState(), vecchia: vecchiaState().present }), heroFire, vecchia: vecchiaState,
  // Piano 11: nuke(x, y, { state, owner }) fa partire solo l'effetto di una bomba atomica (sgancio con conto alla
  // rovescia, o subito 'boom'), senza il motore; nukeFx() lo stato degli effetti; air() gli aerei disegnati.
  nuke: (x, y, o) => nukeTest(x, y, o), nukeFx: nukeState, air: airStats,
  // Fase C: boss() lo stato del superboss e della sua barra (presentazione, morte, rallentatore); opsState() le
  // operazioni speciali salvate sul dispositivo.
  boss: bossState, opsState };

window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
