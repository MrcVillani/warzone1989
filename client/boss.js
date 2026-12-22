// Superboss delle operazioni speciali, lato client (le regole sono del motore: BOSSES, entità con boss: id, parts,
// phase, shield; evento «boss» { id, state: 'intro' | 'phase' | 'part' | 'shield' | 'down', phase, part, x, y }).
// Qui:
//   - disegno sulla mappa (boss-art.js): scafo e parti vive, cingoli e ruote, cannoni che rinculano verso il bersaglio,
//     fumo dei motori, luci rosse di notte; binari e vagoni del Treno (i vagoni distrutti si staccano e fumano);
//     scia e immersione del Leviatano; cupola dello scudo della Fortezza che tremola e si incrina, generatori con i
//     cavi di energia; ombra enorme e rotori dell'Avvoltoio; torrette che saltano in aria;
//   - presentazione di 3 s all'evento «intro»: la visuale va sul boss, barre nere da cinema, titolo, rombo;
//   - barra della vita grande in alto con le fasi, le parti come pallini e lo scudo come strato blu; avvisi di fase;
//   - musica: profilo «boss» al culmine durante lo scontro;
//   - morte: esplosioni a catena, scoppio enorme a più fasi, rallentatore di 1 s (tempo di gioco e effetti insieme,
//     così niente si scolla), scossa, poi il rapporto di vittoria.
// Rispetta «riduci movimento» (niente scossa né panoramica, niente rallentatore) e i livelli di qualità.
// Campi che il motore non ha: si usano valori di riserva, senza errori.
import * as engine from '../engine/index.js';
import { P, E, TILE, MW, MH, S, ent, canSee, vis, clamp, ftile } from '../engine/index.js';
import { ui, cam, view, fxs, reducedMotion } from './state.js';
import { fxq } from './quality.js';
import { addP, shake, dens, nearView, clock, blast } from './effects.js';
import { makeFireball, unitPose, poseOf } from './anim.js';
import { craterMark, scorchMark } from './decals.js';
import { sfx, bigSfx, uiSfx } from './audio.js';
import { musicSting, musicHit, musicDuck } from './music.js';
import { isWaterAt } from './terrain.js';
import { glow, GLOW, GLOW_W } from './light.js';
import { WIND } from './look.js';
import {
  artKey, NOMINAL, DEFAULT_PARTS, partClass, drawBossBody, drawWagon, drawDive, drawShield, drawGenerator,
  drawAvvoltoioShadow, drawRedLights, drawPart, drawBossIcon,
} from './boss-art.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- dati del motore, letti con prudenza ---------- */
// Nomi e soprannomi di riserva (se BOSSES manca o non li ha): gli stessi del piano.
const FALLBACK = {
  colosso: { name: 'Il Colosso', nick: 'Il carro che non si ferma', phases: [0.5, 0.2] },
  treno: { name: 'Il Treno corazzato', nick: 'Ferro sui binari di Latina Scalo', phases: [] },
  leviatano: { name: 'Il Leviatano', nick: 'L’ombra sotto il lago', phases: [0.5] },
  fortezza: { name: 'La Fortezza ferrea', nick: 'Il cuore d’acciaio del Direttorio', phases: [] },
  avvoltoio: { name: 'L’Avvoltoio', nick: 'Ali nere sopra la valle', phases: [0.25] },
};
// Avvisi di fase di riserva, per boss e numero di fase (1 = prima soglia superata).
const PHASE_TEXT = {
  colosso: ['Il Colosso chiama rinforzi!', 'Il Colosso accelera: è allo stremo!'],
  treno: ['Il Treno corazzato accelera!'],
  leviatano: ['Il Leviatano si immerge!'],
  fortezza: ['La Fortezza è scoperta: colpisci il cuore!'],
  avvoltoio: ['L’Avvoltoio prepara l’atomica!'],
};
export const bossTable = () => (engine.BOSSES && typeof engine.BOSSES === 'object' ? engine.BOSSES : {});
export function bossDef(id) {
  const T = bossTable(); let d = T[id];
  if (!d && Array.isArray(T)) d = T.find(b => b && b.id === id);
  return d && typeof d === 'object' ? d : null;
}
// Elenco dei boss per il poligono e il menu: { id, key, name, nick }.
export function bossList() {
  const T = bossTable(), ids = Array.isArray(T) ? T.map(b => b && b.id).filter(Boolean) : Object.keys(T);
  return ids.map(id => { const d = bossDef(id) || {}, key = artKey(id, d.name); return { id, key, name: d.name || FALLBACK[key].name, nick: nickOf(d, key) }; });
}
const nickOf = (d, key) => (d && (d.nick || d.soprannome || d.nickname || d.title)) || FALLBACK[key].nick;
const num = v => (Number.isFinite(+v) ? +v : null);
// Dimensioni in caselle dal motore (size [w, h], w/h, dims), altrimenti quelle del disegno.
function tilesOf(d, key) {
  const N = NOMINAL[key];
  if (d) {
    const s = d.size || d.dims;
    if (Array.isArray(s) && s.length >= 2 && num(s[0])) return [+s[0], +s[1]];
    if (s && typeof s === 'object' && num(s.w)) return [+s.w, +(s.h || s.w)];
    if (num(d.w)) return [+d.w, +(d.h || d.w)];
    if (num(s)) return [+s, +s];
  }
  return [N.L / TILE, N.W / TILE];
}
// Soglie delle fasi (frazioni della vita, decrescenti) per la barra.
function phaseMarks(d, key) {
  const ph = d && (d.phases || d.fasi);
  if (Array.isArray(ph) && ph.length) {
    const out = ph.map(p => (typeof p === 'number' ? p : p && (num(p.at) ?? num(p.hp) ?? num(p.below) ?? num(p.under) ?? num(p.t)))).filter(v => v != null && v > 0 && v < 1);
    if (out.length) return out.sort((a, b) => b - a);
  }
  return FALLBACK[key].phases;
}
// n: fase in cui il boss è appena entrato (dalla 1): la soglia superata è la n − 1.
function phaseText(d, key, n) {
  const ph = d && (d.phases || d.fasi), p = Array.isArray(ph) ? ph[n - 2] : null;
  const t = p && typeof p === 'object' && (p.text || p.toast || p.msg || p.name);
  return t || (PHASE_TEXT[key] && PHASE_TEXT[key][n - 2]) || `${(d && d.name) || FALLBACK[key].name}: fase ${n}.`;
}
// Scudo come frazione 0–1 (numero con il massimo nel boss o nella tabella, oggetto { hp, max }, vero/falso).
function shieldK(e, d, gens) {
  const s = e.shield;
  if (s == null || s === false) return gens && gens.total ? gens.alive / gens.total : 0;
  if (s === true) return gens && gens.total ? Math.max(0.15, gens.alive / gens.total) : 1;
  if (typeof s === 'object') { const h = num(s.hp ?? s.v ?? s.value), m = num(s.max); return h != null && m ? clamp(h / m, 0, 1) : (s.on ? 1 : 0); }
  const max = num(e.shieldMax) || num(d && (d.shield && typeof d.shield === 'object' ? d.shield.max : d.shield)) || null;
  if (max) return clamp(s / max, 0, 1);
  return s > 0 ? (s <= 1 ? s : 1) : 0;
}
const isSub = e => !!(e.submerged || e.dive || e.diving || e.under || e.sub);
export const isBoss = e => !!(e && e.boss && e.kind === 'unit');
export function bossOf() { if (!S) return null; for (const e of S.ents) if (isBoss(e) && !e.dead) return e; return null; }

/* ---------- vista normalizzata di un boss ---------- */
// Posizione di una parte nel riferimento del boss (muso verso +x). Il motore le dà relative al centro del boss nel suo
// riferimento (ruotano con lo scafo); se mancano, quelle del disegno.
const defaults = new Map();
function partsOf(e, key) {
  const raw = Array.isArray(e.parts) && e.parts.length ? e.parts : null;
  if (raw) return raw;
  let d = defaults.get(e.id);
  if (!d) { d = DEFAULT_PARTS[key].map(p => ({ ...p, hp: 1, max: 1, dead: false })); defaults.set(e.id, d); }
  return d;
}
const st = new Map(); // stato del solo disegno, per boss: rinculi, mira, immersione, vagoni, colpi sullo scudo…
function stateOf(e) {
  let s = st.get(e.id);
  if (!s) { s = { rec: new Map(), aim: new Map(), sub: isSub(e) ? 1 : 0, wasSub: isSub(e), hatch: 0, bay: 0, bayT: 0, hits: [], trail: [], cars: new Map(), gone: new Map(), smokeQ: 0, dead: new Set(), flick: 0, lastHp: e.hp, hurtT: -9, shieldK: null, cracks: 0 }; st.set(e.id, s); }
  return s;
}
export function viewOf(e) {
  const d = bossDef(e.boss), key = artKey(e.boss, d && d.name), N = NOMINAL[key], [tw, th] = tilesOf(d, key);
  const parts = partsOf(e, key);
  const gens = parts.filter(p => partClass(p.kind, p.id) === 'gen');
  const g = gens.length ? { total: gens.length, alive: gens.filter(p => !p.dead && !(p.hp <= 0)).length } : null;
  // scala del disegno sulle dimensioni del motore (la lunghezza lungo il muso), entro limiti ragionevoli
  const sc = key === 'treno' ? 1 : clamp((tw * TILE) / N.L, 0.6, 1.8);
  // vita della barra: bossLife del motore ({ hp, max, frac }); senza, solo lo scafo
  const life = engine.bossLife ? engine.bossLife(e) : null;
  const hp = life ? Math.max(0, life.hp) : Math.max(0, e.hp || 0), max = life ? life.max || 1 : e.max || 1;
  // armi dello scafo (BOSSES[].arms con lx, ly e l'arma; e.arms con la mira): si disegnano come le parti
  const arms = d && Array.isArray(d.arms) ? d.arms.map((A, i) => ({ id: A.id || `arm${i}`, kind: (A.w && A.w.key) || 'CN', lx: A.lx || 0, ly: A.ly || 0, ang: e.arms && e.arms[i] ? e.arms[i].ang : null, arm: true, hp: 1, max: 1 })) : [];
  return {
    e, d, key, sc, name: (d && d.name) || FALLBACK[key].name, nick: nickOf(d, key), parts, gens: g, arms,
    hp, max, phase: e.phase || 0, marks: phaseMarks(d, key), shield: key === 'fortezza' ? shieldK(e, d, g) : 0, sub: isSub(e), air: !!e.air || key === 'avvoltoio',
  };
}

/* ---------- presentazione, barra, morte: stato della partita ---------- */
const fight = { id: null, intro: false, key: null, name: '', nick: '', down: false, musicT: 0, lastPhase: 0, seenAt: -1 };
let cinema = null, dying = null, pendingEnd = null, slowUntil = 0, wreck = null;
const flyers = [], shards = [], gone = []; // torrette in volo, schegge dello scudo, vagoni staccati (anche dopo la morte)
export function resetBoss() {
  st.clear(); defaults.clear(); flyers.length = 0; shards.length = 0; gone.length = 0;
  Object.assign(fight, { id: null, intro: false, key: null, name: '', nick: '', down: false, musicT: 0, lastPhase: 0, seenAt: -1 });
  endCinema(true); dying = null; pendingEnd = null; slowUntil = 0; wreck = null; knock = null; zap = null;
  hudKey = ''; const h = $('bossHud'); if (h) h.hidden = true; syncStage(false);
}
// Rallentatore: fattore del tempo di gioco e degli effetti (1 = normale).
export function bossTimeScale() { return performance.now() < slowUntil ? 0.25 : 1; }
// La presentazione ferma la simulazione per 3 s (come una pausa breve).
export const bossCinema = () => !!cinema;
// Quanto la presentazione schiarisce la nebbia attorno al boss (0..1): il giocatore lo deve vedere arrivare.
export function cinemaFog() {
  if (!cinema) return 0;
  const a = clock() - cinema.t0;
  return cinema.rm ? 1 : clamp(Math.min(a / 0.6, (cinema.dur - a) / 0.4 + 0.2), 0, 1);
}
// Il rapporto finale aspetta che finisca la morte del boss: true se l'evento «end» è stato messo in attesa.
export function bossHoldEnd(won, reason, show) {
  if (!dying || dying.done) return false;
  pendingEnd = { won, reason, show }; return true;
}
// Profilo musicale: durante lo scontro «boss», nel resto dell'operazione «operazione».
export function bossMusic() { if (fight.id != null && fight.intro && !fight.down) return 'boss'; return S && S.operation ? 'operazione' : null; }

/* ---------- eventi ---------- */
export function bossEvent(d) {
  // id: chiave di BOSSES; eid: id dell'entità (il motore lo dà; se manca, il boss in campo)
  const byId = d && d.eid != null ? ent(d.eid) : null;
  const e = (byId && isBoss(byId) ? byId : null) || bossOf() || (d && d.eid != null ? S.ents.find(u => u.id === d.eid) : null);
  const v = e ? viewOf(e) : null;
  if (d.state === 'intro') startIntro(e, v, d);
  else if (d.state === 'phase') phaseUp(e, v, d);
  else if (d.state === 'part') partDown(e, v, d);
  else if (d.state === 'shield') shieldHit(e, v, d);
  else if (d.state === 'down') startDeath(e, v, d);
}
function remember(e, v) { fight.id = e.id; fight.key = v.key; fight.name = v.name; fight.nick = v.nick; }
function startIntro(e, v, d) {
  if (!e || !v) return;
  remember(e, v); fight.intro = true; fight.lastPhase = e.phase || 0;
  const x = d.x != null ? d.x : e.x, y = d.y != null ? d.y : e.y, rm = reducedMotion();
  // nel poligono niente presentazione (si piazzano boss a ripetizione): solo rombo e segnale
  if (S.sandbox) { bigSfx('bossRumble', x, y, 0.7); fxs.pings.push({ x, y, t: S.time }); return; }
  cinema = { t0: clock(), dur: 3, from: { x: cam.x, y: cam.y, z: cam.z }, zTo: clamp(cam.z * 1.3, 1, 1.6), to: null, x, y, rm };
  const c = $('cinema');
  if (c) {
    c.querySelector('.ct h2').textContent = v.name; c.querySelector('.cn').textContent = `«${v.nick}»`;
    c.querySelector('.ci').textContent = (v.d && v.d.intro) || '';
    c.hidden = false; c.classList.remove('out'); void c.offsetWidth; c.classList.add('in');
  }
  const stg = $('stage'); if (stg) stg.classList.add('cine'); document.documentElement.classList.add('cine');
  bigSfx('bossRumble', x, y, 1); musicDuck(0.5, 1.5);
  if (!rm) shake(cam.x + view.cw / cam.z / 2, cam.y + view.ch / cam.z / 2, 4);
  fxs.pings.push({ x, y, t: S.time });
}
function endCinema(silent) {
  if (!cinema) return;
  const back = cinema.from; cinema = null;
  const stg = $('stage'); if (stg) stg.classList.remove('cine'); document.documentElement.classList.remove('cine');
  const c = $('cinema'); if (c) { c.classList.remove('in'); c.classList.add('out'); setTimeout(() => { if (!cinema) c.hidden = true; }, silent ? 0 : 400); }
  if (back) cam.z = back.z;
  if (!silent && back) { cam.x = back.x; cam.y = back.y; clampCam(); }
  if (!silent) musicSting('phase');
}
export function skipCinema() { if (cinema) endCinema(false); }
function phaseUp(e, v, d) {
  if (!v) return;
  const n = d.phase != null ? d.phase : (e.phase || 0);
  fight.lastPhase = n;
  // l'avviso con il testo della fase lo manda il motore; qui allarme, musica e barra
  void phaseText;
  uiSfx('alarm'); musicSting('phase'); musicHit(0.5);
  pulseHud('phase');
}
function partDown(e, v, d) {
  if (!e || !v) return;
  const s = stateOf(e), p = v.parts.find(q => q.id === d.part) || null;
  const w = p ? partWorld(e, v, p) : { x: d.x, y: d.y, a: e.ang };
  const x = d.x != null ? d.x : w.x, y = d.y != null ? d.y : w.y, cls = p ? partClass(p.kind, p.id) : 'cannon';
  if (p) s.dead.add(p.id);
  const big = cls === 'gen' ? 2.6 : cls === 'loco' ? 3 : 2;
  if (nearView(x, y, 200)) {
    // lo scoppio di base arriva dal motore (fx boom); qui il cratere grande, la scossa e i pezzi
    if (!v.air && !v.sub) craterMark(x, y, 12 * big);
    shake(x, y, cls === 'gen' ? 6 : 4);
    if (cls === 'gen') sparks(x, y, 26, true);
    // la torretta salta in aria girando e ricade fumando (non per vagoni e generatori)
    else if (cls !== 'loco' && v.key !== 'treno' && !reducedMotion() && fxq.q.glow) flyers.push({ x, y, z: 0, vz: 220 + Math.random() * 80, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, a: (w.a || 0) + (p && p.a ? p.a : 0), spin: (Math.random() - 0.5) * 10, cls, s: v.sc, owner: e.owner, t: 0 });
  }
  sfx('boomBig', x, y); musicHit(0.4);
  const alive = v.parts.filter(q => !q.dead && !s.dead.has(q.id) && partClass(q.kind, q.id) !== 'hull' && partClass(q.kind, q.id) !== 'loco').length;
  void alive; // l'avviso della parte lo manda il motore
  pulseHud('part');
}
function shieldHit(e, v, d) {
  if (!e || !v) return;
  if (d.dive) return; // immersione del Leviatano: la segue updBoss (e.sub)
  const s = stateOf(e); s.flick = 1;
  const down = d.on === false || d.down === true || (d.on == null && v.shield <= 0.01);
  if (down && v.key !== 'fortezza') {
    // tutte le parti distrutte: lo scafo è scoperto
    uiSfx('objStep'); // l'avviso «scafo scoperto» lo manda il motore
  } else if (down) {
    // lo scudo va in frantumi: schegge azzurre che volano via dal bordo della cupola
    const R = shieldR(v);
    for (let i = 0, n = Math.round(28 * Math.max(0.4, dens())); i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 120; shards.push({ x: e.x + Math.cos(a) * R, y: e.y + Math.sin(a) * R, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, a: Math.random() * 7, va: (Math.random() - 0.5) * 12, t: 0, life: 0.9 + Math.random() * 0.5 }); }
    bigSfx('shieldBreak', e.x, e.y, 0.9); shake(e.x, e.y, 5);
  } else sfx('shieldHum', e.x, e.y);
  pulseHud('shield');
}
function startDeath(e, v, d) {
  if (dying) return;
  const snap = lastSnap || (e && v ? snapOf(e, v) : null);
  const x = d.x != null ? d.x : snap ? snap.x : e ? e.x : 0, y = d.y != null ? d.y : snap ? snap.y : e ? e.y : 0;
  fight.down = true;
  // Treno: i vagoni (anche quelli ancora attaccati) restano sulla ferrovia come rottami
  if (e && v && v.key === 'treno' && !knock) { const s = stateOf(e); for (const p of v.parts) { const c = s.cars.get(p.id); if (c) gone.push({ x: c.x, y: c.y, a: c.a, cls: partClass(p.kind, p.id), t: 0, owner: e.owner }); } }
  dying = { t0: clock(), x, y, key: snap ? snap.key : fight.key || 'colosso', snap, stage: 0, done: false, pops: 0, air: !!(snap && snap.air) && !knock, punch: !!knock };
  endCinema(true);
  musicDuck(0.6, 2.5);
}
let notify = null;
// Chi mostra gli avvisi (ui.toast con il punto): lo imposta main.js.
export function setBossNotify(fn) { notify = fn; }

/* ---------- avanzamento (ogni fotogramma, tempo vero e tempo scalato) ---------- */
let lastSnap = null;
function snapOf(e, v) {
  const p = poseOf(e.id);
  return { x: p ? p.x : e.x, y: p ? p.y : e.y, a: p ? p.a : e.ang || 0, key: v.key, sc: v.sc, owner: e.owner, air: v.air, alt: altOf(e, v), parts: v.parts.map(q => ({ ...q, cls: partClass(q.kind, q.id), dead: q.dead || q.hp <= 0 })), w: v.e.rad };
}
export function updBoss(dt, realDt) {
  const now = clock(), rm = reducedMotion();
  // presentazione: panoramica sul boss (subito con «riduci movimento»), poi ritorno
  if (cinema) {
    const a = now - cinema.t0, e = fight.id != null ? ent(fight.id) : null;
    if (e && !e.dead) { cinema.x = e.x; cinema.y = e.y; }
    // il boss nel terzo alto della visuale (sotto c'è il titolo), con un leggero avvicinamento
    const k = cinema.rm ? 1 : clamp(a / 0.8, 0, 1), ease = 1 - (1 - k) ** 3;
    cam.z = cinema.from.z + (cinema.zTo - cinema.from.z) * ease;
    const tx = cinema.x - view.cw / cam.z / 2, ty = cinema.y - view.ch / cam.z * 0.36;
    const fx = cinema.from.x + view.cw / cinema.from.z / 2 - view.cw / cam.z / 2, fy = cinema.from.y + view.ch / cinema.from.z / 2 - view.ch / cam.z / 2;
    cam.x = fx + (tx - fx) * ease; cam.y = fy + (ty - fy) * ease; clampCam();
    if (a >= cinema.dur) endCinema(false);
  }
  const e = bossOf();
  if (e) {
    const v = viewOf(e), s = stateOf(e);
    if (fight.id !== e.id) { remember(e, v); fight.lastPhase = e.phase || 0; }
    // il boss nella visuale o colpito di recente: musica in battaglia
    if (e.hp < s.lastHp) s.hurtT = now;
    s.lastHp = e.hp;
    lastSnap = snapOf(e, v);
    // parti distrutte senza evento (salvataggio ripreso, motore che non lo manda): si segnano e basta
    for (const p of v.parts) if ((p.dead || p.hp <= 0) && !s.dead.has(p.id)) s.dead.add(p.id);
    // immersione del Leviatano: passaggio graduale, avviso e spruzzi
    const sub = v.sub;
    if (sub !== s.wasSub) {
      s.wasSub = sub;
      if (nearView(e.x, e.y, 200)) for (let i = 0, n = Math.round(30 * dens()); i < n; i++) { const a = Math.random() * 7, sp = 30 + Math.random() * 80; addP('spray', e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 30, Math.cos(a) * sp, Math.sin(a) * sp, 1 + Math.random() * 0.6, 3 + Math.random() * 3, 60 + Math.random() * 90); }
      // l'immersione la annuncia la fase del motore; qui solo il ritorno a galla
      // (gli avvisi di immersione e riemersione li manda il motore)
      sfx(sub ? 'splashBig' : 'boomBig', e.x, e.y);
    }
    s.sub += ((sub ? 1 : 0) - s.sub) * Math.min(1, realDt * 2.2);
    s.flick = Math.max(0, s.flick - realDt * 2.5);
    s.hatch += ((hatchOpen(e) ? 1 : 0) - s.hatch) * Math.min(1, realDt * 1.5);
    s.bayT -= realDt; s.bay += ((s.bayT > 0 ? 1 : 0) - s.bay) * Math.min(1, realDt * 4);
    for (const h of s.hits) h.k -= realDt * 2.2;
    s.hits = s.hits.filter(h => h.k > 0);
    // scarichi, fumo dei danni, scia sull'acqua
    if (nearView(e.x, e.y, 160) && (canSee(P, e) || e.owner === P)) emitSmoke(e, v, s, dt);
    if (v.key === 'treno') trainCars(e, v, s);
    // musica: lo scontro tiene alta l'intensità finché il boss è in vista o ferito da poco
    if (fight.intro && !fight.down && (fight.musicT -= realDt) <= 0) { fight.musicT = 0.25; if (canSee(P, e) || now - s.hurtT < 8) musicHit((e.phase || 1) >= 2 || e.shield === 0 ? 0.3 : 0.1); } // culmine dalla fase 2 o a scafo scoperto
  }
  // torrette in volo, schegge, vagoni staccati
  for (const f of flyers) {
    f.t += dt; f.vz -= 340 * dt; f.z += f.vz * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.a += f.spin * dt;
    if (Math.random() < dt * 30 * dens()) addP('dsmoke', f.x, f.y - f.z, (Math.random() - 0.5) * 6, -6, 1.2, 2.6);
    if (f.z <= 0 && f.t > 0.2) { f.done = true; blast(f.x, f.y, 1.2, 'shot'); craterMark(f.x, f.y, 10); }
  }
  for (let i = flyers.length - 1; i >= 0; i--) if (flyers[i].done) flyers.splice(i, 1);
  knockTick(dt);
  for (const sh of shards) { sh.t += dt; sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.vx *= Math.exp(-dt * 1.5); sh.vy *= Math.exp(-dt * 1.5); sh.a += sh.va * dt; }
  for (let i = shards.length - 1; i >= 0; i--) if (shards[i].t >= shards[i].life) shards.splice(i, 1);
  const q = dens() * fxq.q.dmg;
  for (const w of gone) {
    w.t += dt;
    if (w.t < 40 && nearView(w.x, w.y, 60) && Math.random() < dt * (w.t < 12 ? 7 : 2) * q) addP('dsmoke', w.x + (Math.random() - 0.5) * 30, w.y + (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, -20 - Math.random() * 12, 2.6, 4 + Math.random() * 2);
    if (w.t < 10 && nearView(w.x, w.y, 60) && Math.random() < dt * 8 * q) addP('fire', w.x + (Math.random() - 0.5) * 24, w.y + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, -12, 0.5, 2.6);
  }
  if (dying) deathTick(dt, now, rm);
  hudTick(e);
}
const hatchOpen = e => !!(e.hatch || e.launching || (S.nukes || []).some(n => n && n.owner === e.owner && n.state === 'launch' && Math.hypot((n.x0 ?? n.x) - e.x, (n.y0 ?? n.y) - e.y) < TILE * 4));
function sparks(x, y, n, blue) {
  for (let i = 0, m = Math.round(n * dens()); i < m; i++) { const a = Math.random() * 7, v = 60 + Math.random() * 160; addP(blue ? 'rspark' : 'spark', x, y, Math.cos(a) * v, Math.sin(a) * v, 0.35 + Math.random() * 0.3, 1.5); }
}
// Scarichi dei motori (sbuffi grigi dai tubi), fumo nero e fuoco dalle zone ferite, scia del Leviatano.
function emitSmoke(e, v, s, dt) {
  const pose = poseOf(e.id), x = pose ? pose.x : e.x, y = pose ? pose.y : e.y, a = pose ? pose.a : e.ang || 0, c = Math.cos(a), sn = Math.sin(a), sc = v.sc, q = dens() * fxq.q.exhaust;
  const W = (lx, ly) => [x + (c * lx - sn * ly) * sc, y + (sn * lx + c * ly) * sc];
  const mv = pose && pose.spd > 5;
  if (v.key === 'colosso' && Math.random() < dt * (mv ? 9 : 4) * q) for (const sd of [-1, 1]) { const [px, py] = W(-46, sd * 25); addP('exh', px, py, -c * 16 + (Math.random() - 0.5) * 8, -sn * 16 - 6, 1.1 + Math.random() * 0.5, 3 + Math.random()); }
  if (v.key === 'treno' && Math.random() < dt * 8 * q) { const [px, py] = W(-17, 0); addP('dsmoke', px, py, -c * 10 + WIND.x * 0.3, -sn * 10 - 14, 1.6, 3.4); }
  if (v.key === 'leviatano' && !v.sub && mv && Math.random() < dt * 20 * dens()) for (const sd of [-1, 1]) { const [px, py] = W(-66, sd * 20); addP('wake', px, py, -c * 30 - sn * sd * 18, -sn * 30 + c * sd * 18, 1.6, 3); addP('spray', px, py, -c * 24 + (Math.random() - 0.5) * 20, -sn * 24 + (Math.random() - 0.5) * 20, 0.7, 2.6, 30); }
  if (v.key === 'leviatano' && !v.sub && Math.random() < dt * 10 * dens()) { const b = Math.random() * 7, [px, py] = [x + Math.cos(b) * 62 * sc, y + Math.sin(b) * 48 * sc]; addP('spray', px, py, Math.cos(b) * 20, Math.sin(b) * 20, 0.8, 2.4, 20); }
  if (v.key === 'avvoltoio' && Math.random() < dt * 6 * q) for (const [lx, ly] of [[18, -58], [18, 58], [-40, -56], [-40, 56]]) { const [px, py] = W(lx - 10, ly); addP('exh', px, py - altOf(e, v), -c * 20, -sn * 20, 0.6, 2); }
  // ferite: fumo nero sotto metà, fuoco sotto un quarto, dai punti delle parti distrutte e dallo scafo
  const f = v.hp / v.max, dq = dens() * fxq.q.dmg;
  if (f < 0.6 && Math.random() < dt * (f < 0.3 ? 9 : 4) * dq) { const [px, py] = W((Math.random() - 0.5) * 70, (Math.random() - 0.5) * 50); addP('dsmoke', px, py - (v.air ? altOf(e, v) : 0), (Math.random() - 0.5) * 8, -20 - Math.random() * 10, 2.4, 4 + Math.random() * 2); }
  if (f < 0.3 && Math.random() < dt * 10 * dq) { const [px, py] = W((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 40); addP('fire', px, py - (v.air ? altOf(e, v) : 0), (Math.random() - 0.5) * 8, -12, 0.5, 3); }
  for (const p of v.parts) if ((p.dead || p.hp <= 0) && Math.random() < dt * (v.key === 'treno' ? 5 : 3) * dq) { const w = partWorld(e, v, p); addP('dsmoke', w.x, w.y - (v.air ? altOf(e, v) : 0), (Math.random() - 0.5) * 6, -18, 2, 3.2); }
  void s;
}

/* ---------- geometria ---------- */
// Quota dell'Avvoltoio in pixel (il motore può darla in alt/z), con un leggero ondeggiamento.
function altOf(e, v) { if (!v.air) return 0; const a = num(e.alt) ?? num(e.z); return a != null ? a : 92; }
// Punto del mondo di una parte (e angolo dello scafo nel punto). Treno: i vagoni seguono la locomotiva sui binari.
export function partWorld(e, v, p) {
  if (v.key === 'treno' && !p.arm) {
    const s = stateOf(e), car = s.cars.get(p.id); if (car) return car;
    return { x: e.x + (p.x || 0), y: e.y + (p.y || 0), a: Number.isFinite(p.rot) ? p.rot : e.ang || 0 };
  }
  const pose = poseOf(e.id), x = pose ? pose.x : e.x, y = pose ? pose.y : e.y, a = pose ? pose.a : e.ang || 0;
  const L = localOf(v, p), c = Math.cos(a), s = Math.sin(a);
  return { x: x + (c * L[0] - s * L[1]) * v.sc, y: y + (s * L[0] + c * L[1]) * v.sc, a };
}
// Posizione nel riferimento del boss, in unità del disegno (scala 1).
function localOf(v, p) {
  if (p.arm) return [p.lx / v.sc, p.ly / v.sc];
  // il motore dà x, y già ruotati con lo scafo (rispetto al centro): si riportano nel riferimento del boss
  if (Number.isFinite(p.x) && Number.isFinite(p.y) && (p.x || p.y)) { const a = -(v.e.ang || 0), c = Math.cos(a), s = Math.sin(a); return [(p.x * c - p.y * s) / v.sc, (p.x * s + p.y * c) / v.sc]; }
  const P0 = v.d && Array.isArray(v.d.parts) ? v.d.parts.find(q => q.id === p.id) : null;
  if (P0 && Number.isFinite(P0.lx)) return [P0.lx / v.sc, (P0.ly || 0) / v.sc];
  const dp = DEFAULT_PARTS[v.key].find(q => q.id === p.id) || DEFAULT_PARTS[v.key][v.parts.indexOf(p) % DEFAULT_PARTS[v.key].length];
  return dp ? [dp.x || 0, dp.y || 0] : [0, 0];
}
// Treno: i vagoni stanno dietro la locomotiva lungo la strada fatta (traccia delle sue posizioni, quindi sui binari).
// Se il motore dà ai vagoni posizioni proprie che cambiano, si usano quelle.
const CAR = 70;
function trainCars(e, v, s) {
  const tr = s.trail, l = tr[tr.length - 1];
  if (!l || Math.hypot(e.x - l[0], e.y - l[1]) > 4) { tr.push([e.x, e.y]); if (tr.length > 600) tr.shift(); }
  const own = v.parts.filter(p => partClass(p.kind, p.id) !== 'loco' && partClass(p.kind, p.id) !== 'hull');
  // il motore mette i vagoni sulla ferrovia (x, y rispetto alla locomotiva, rot la direzione del binario; i vagoni
  // staccati restano fermi dove si sono staccati)
  if (own.some(p => Number.isFinite(p.x) && (p.x || p.y))) {
    for (const p of own) s.cars.set(p.id, { x: e.x + p.x, y: e.y + p.y, a: Number.isFinite(p.rot) ? p.rot : e.ang || 0 });
    return;
  }
  const moving = false;
  let i = tr.length - 1, acc = 0, need = CAR * 0.5 + 40 / 2;
  own.forEach((p, k) => {
    if (moving && p.x != null) {
      const x = e.x + p.x, y = e.y + p.y, prev = s.cars.get(p.id), a = prev ? Math.atan2(prev.y0 - y, prev.x0 - x) : e.ang || 0;
      const ang = prev && Math.hypot(prev.x0 - x, prev.y0 - y) > 0.5 ? Math.atan2(y - prev.y0, x - prev.x0) : prev ? prev.a : e.ang || 0;
      s.cars.set(p.id, { x, y, a: ang, x0: x, y0: y }); void a; return;
    }
    if (s.dead.has(p.id) && s.cars.has(p.id)) return; // staccato: resta dov'era
    need = 44 + k * CAR;
    // cammina indietro sulla traccia fino alla distanza voluta
    let px = e.x, py = e.y, d = 0, j = tr.length - 1, ax = e.x, ay = e.y;
    while (j > 0 && d < need) { const [x0, y0] = tr[j - 1], seg = Math.hypot(px - x0, py - y0); if (d + seg >= need) { const f = (need - d) / (seg || 1); ax = px + (x0 - px) * f; ay = py + (y0 - py) * f; d = need; break; } d += seg; px = x0; py = y0; ax = px; ay = py; j--; }
    if (d < need) { const a = e.ang || 0; ax = e.x - Math.cos(a) * need; ay = e.y - Math.sin(a) * need; }
    const prev = s.cars.get(p.id), ang = prev && Math.hypot(ax - prev.x, ay - prev.y) > 0.3 ? Math.atan2(ay - prev.y, ax - prev.x) : prev ? prev.a : e.ang || 0;
    s.cars.set(p.id, { x: ax, y: ay, a: prev ? prev.a + Math.atan2(Math.sin(ang - prev.a), Math.cos(ang - prev.a)) * 0.25 : ang });
  });
  void i; void acc;
}
function shieldR(v) { const [tw, th] = tilesOf(v.d, v.key); return Math.max(tw, th) * TILE * 0.5 + 22; }
// Mira delle parti: verso il bersaglio del motore (p.tang, p.ang o p.target), altrimenti verso il mezzo del
// giocatore più vicino in vista entro la gittata; ammorbidita.
function aimOf(e, v, p, s, w, dt) {
  let tgt = null;
  if (num(p.ang) != null) tgt = p.ang; else if (num(p.tang) != null) tgt = p.tang; else if (num(p.aim) != null) tgt = p.aim;
  else if (p.target != null) { const t = ent(p.target); if (t) tgt = Math.atan2(t.y - w.y, t.x - w.x); }
  if (tgt == null) {
    let bd = (TILE * 9) ** 2, best = null;
    for (const u of S.ents) { if (u.dead || u.owner === e.owner || u.kind !== 'unit') continue; const d2 = (u.x - w.x) ** 2 + (u.y - w.y) ** 2; if (d2 < bd) { bd = d2; best = u; } }
    tgt = best ? Math.atan2(best.y - w.y, best.x - w.x) : (num(e.tang) ?? w.a);
  }
  const rel = tgt - w.a, cur = s.aim.get(p.id) ?? rel;
  const nx = cur + Math.atan2(Math.sin(rel - cur), Math.cos(rel - cur)) * Math.min(1, dt * 5);
  s.aim.set(p.id, nx); return nx;
}

/* ---------- colpi: vampe nel punto della parte, colpi sullo scudo, morte ---------- */
// Dagli eventi fx del motore: true se l'evento è stato gestito qui (al posto di quello di serie).
export function bossFx(ev) {
  const e = bossOf();
  if (ev.k === 'boom' && ev.kind === 'unit' && dying && Math.hypot(ev.x - dying.x, ev.y - dying.y) < TILE * 3) return true;
  // dopo il cazzotto le parti non scoppiano dov'era il boss (volano con lui)
  if (knock && ev.k === 'boom' && ev.boss) return true;
  if (ev.k === 'boom' && ev.kind === 'unit') {
    for (const u of S.ents) if (u.dead && isBoss(u) && u.x === ev.x && u.y === ev.y) { if (!dying) startDeath(u, viewOf(u), { x: ev.x, y: ev.y }); return true; }
  }
  if (!e) return false;
  const v = viewOf(e);
  if (ev.k === 'flash' && ev.owner === e.owner) {
    const R = shieldR(v) + (v.key === 'avvoltoio' ? 40 : 0);
    if (Math.hypot(ev.x - e.x, ev.y - e.y) > R) return false;
    // la parte più vicina alla bocca: rinculo e vampa sulla sua canna
    const s = stateOf(e); let best = null, bd = 1e9, bw = null;
    for (const p of v.parts.concat(v.arms)) { if (!p.arm && (p.dead || p.hp <= 0)) continue; const cls = partClass(p.kind, p.id); if (cls === 'gen' || cls === 'engine' || cls === 'hull' || cls === 'loco') continue; const w = partWorld(e, v, p), d2 = (w.x - ev.x) ** 2 + (w.y - ev.y) ** 2; if (d2 < bd) { bd = d2; best = p; bw = w; } }
    if (!best) return false;
    const cls = partClass(best.kind, best.id), aim = (s.aim.get(best.id) ?? 0) + bw.a, reach = (cls === 'cannon' ? 40 : cls === 'artillery' ? 45 : cls === 'aa' ? 19 : cls === 'flamer' ? 18 : 13) * v.sc;
    s.rec.set(best.id, { t0: clock(), amp: cls === 'cannon' || cls === 'artillery' ? 5 : cls === 'rockets' ? 2 : 1.4 });
    if (v.key === 'avvoltoio') { s.bayT = 2.5; }
    const alt = v.air ? altOf(e, v) : 0;
    import_spawn({ ...ev, x: bw.x + Math.cos(aim) * reach, y: bw.y - alt + Math.sin(aim) * reach, dir: aim });
    return true;
  }
  // colpi sulla cupola dello scudo: lampo sul velo nel punto d'impatto
  if ((ev.k === 'hit' || (ev.k === 'boom' && ev.kind === 'shot')) && v.shield > 0.01 && v.key === 'fortezza') {
    const R = shieldR(v), dx = ev.x - e.x, dy = ev.y - e.y, d = Math.hypot(dx, dy);
    if (d < R + 10) { const s = stateOf(e); if (s.hits.length < 8) s.hits.push({ x: dx / (d || 1) * Math.min(d, R * 0.95), y: dy / (d || 1) * Math.min(d, R * 0.95), k: 1 }); s.flick = Math.min(1, s.flick + 0.25); }
  }
  return false;
}
// spawnFx si importa tardi (render.js ↔ boss.js): lo passa main.js.
let import_spawn = () => {};
export function setBossSpawn(fn) { import_spawn = fn; }
function kickOf(s, id, now) {
  const r = s.rec.get(id); if (!r) return 0;
  const a = now - r.t0; if (a > 0.4 || a < 0) { s.rec.delete(id); return 0; }
  if (a < 0.04) return r.amp * a / 0.04;
  const k = 1 - (a - 0.04) / 0.36; return r.amp * k * k;
}
// Morte a fasi: scoppi a catena sulle parti e sullo scafo (1,4 s; l'Avvoltoio precipita girando), poi lo scoppio
// enorme con il rallentatore di 1 s, la scossa e il lampo; dopo 3,6 s il rapporto di vittoria.
function deathTick(dt, now, rm) {
  const D = dying, a = now - D.t0, sn = D.snap;
  // dopo il cazzotto la morte segue il pezzo che vola e scoppia dove atterra
  if (D.punch && knock && D.stage === 0) { const m = knock.main; if (knock.key === 'fortezza') { D.x = knock.x0; D.y = knock.y0; } else { D.x = m.x; D.y = m.y - m.z * m.zk; } }
  if (D.stage === 0) {
    const every = 0.16;
    while (D.pops * every < Math.min(a, 1.4)) {
      D.pops++;
      const pts = sn ? sn.parts.filter(p => p.cls !== 'gen' && p.cls !== 'hull') : [];
      let x = D.x + (Math.random() - 0.5) * 70, y = D.y + (Math.random() - 0.5) * 60;
      if (pts.length && D.pops % 2) { const p = pts[D.pops % pts.length], L = p.x != null ? [p.x / sn.sc, p.y / sn.sc] : [0, 0], c = Math.cos(sn.a), s = Math.sin(sn.a); x = D.x + (c * L[0] - s * L[1]) * sn.sc; y = D.y + (s * L[0] + c * L[1]) * sn.sc; }
      const alt = D.air ? fallAlt(a) : 0;
      blast(x, y - alt, 1.3 + Math.random() * 0.9, 'shot'); shake(D.x, D.y, 2.5);
      if (D.pops % 3 === 1) sfx('boomBig', x, y);
    }
    if (D.punch ? (knock ? knock.landed : true) || a >= 3 : a >= 1.4) {
      D.stage = 1;
      // lo scoppio enorme
      const x = D.x, y = D.y, { fx } = fxs;
      if (!rm) slowUntil = performance.now() + 1000;
      bigSfx('bossDown', x, y, 1); musicDuck(0.7, 2);
      fx.push({ k: 'light', x, y, life: 0.9, max: 0.9, s: 140 });
      if (fxq.q.glow) fx.push({ k: 'flashW', x, y, life: 0.6, max: 0.6, s: 90 });
      for (let i = 0; i < 3; i++) fx.push({ k: 'shock', x, y, life: 0.6 + i * 0.25, max: 0.6 + i * 0.25, s: 70 + i * 40 });
      fx.push({ k: 'ring', x, y, life: 1, max: 1, s: 110 });
      fx.push(makeFireball(x, y, 70, 2.2, fxq.level <= 1 ? 6 : 14));
      for (let i = 0; i < 4; i++) { const b = i * 1.6, d = 30; fx.push(makeFireball(x + Math.cos(b) * d, y + Math.sin(b) * d, 34, 1.6 + Math.random() * 0.6, fxq.level <= 1 ? 3 : 6)); }
      if (fxq.q.mush && !rm) fx.push({ k: 'mush', x, y, life: 6, max: 6, s: 3, ph: Math.random() * 7 });
      const q = dens();
      for (let i = 0, n = Math.round(60 * q); i < n; i++) { const b = Math.random() * 7, v = 80 + Math.random() * 220; addP('debris', x, y, Math.cos(b) * v, Math.sin(b) * v, 1.6 + Math.random(), 2 + Math.random() * 3, 80 + Math.random() * 160); }
      for (let i = 0, n = Math.round(40 * q); i < n; i++) { const b = i / 40 * Math.PI * 2, v = 140 + Math.random() * 60; addP('dust', x + Math.cos(b) * 20, y + Math.sin(b) * 16, Math.cos(b) * v, Math.sin(b) * v * 0.8, 1.4 + Math.random() * 0.6, 7 + Math.random() * 5); }
      for (let i = 0, n = Math.round(30 * q); i < n; i++) addP('dsmoke', x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 20, -20 - Math.random() * 20, 4 + Math.random() * 2, 6 + Math.random() * 4);
      if (isWaterAt(x, y)) for (let i = 0, n = Math.round(50 * q); i < n; i++) { const b = Math.random() * 7, v = 40 + Math.random() * 120; addP('spray', x, y, Math.cos(b) * v, Math.sin(b) * v, 1.4, 4, 100 + Math.random() * 160); }
      craterMark(x, y, 46); scorchMark(x, y, 90, 0.7);
      shake(x, y, 9); flashA = rm ? 0 : 1;
      wreck = sn && !D.punch ? { ...sn, t: 0 } : null;
      if (wreck && wreck.air) { wreck.air = false; wreck.alt = 0; }
    }
  } else if (D.stage === 1 && a >= 3.6) {
    D.stage = 2; D.done = true; dying = null;
    uiSfx('objDone');
    if (pendingEnd) { const p = pendingEnd; pendingEnd = null; p.show(p.won, p.reason); }
  }
  if (wreck) wreck.t += dt;
}
const fallAlt = a => Math.max(0, 92 * (1 - (a / 1.4) ** 2));
let flashA = 0;

/* ---------- disegno sulla mappa ---------- */
const visAt = (x, y) => { const tx = ftile(x), ty = ftile(y); return tx >= 0 && ty >= 0 && tx < MW && ty < MH && vis && vis[tx + ty * MW] === 1; };
// Boss da disegnare in questo fotogramma (vivi e in vista, o con una parte in vista).
export function bossesInView(inView) {
  const out = [];
  if (!S) return out;
  for (const e of S.ents) if (isBoss(e) && !e.dead && !(knock && knock.eid === e.id) && inView(e.x, e.y, 320) && (e.owner === P || (cinema && e.id === fight.id) || canSee(P, e) || visAt(e.x, e.y))) out.push(e);
  return out;
}
// Assetto del boss una volta per fotogramma (unitPose fa avanzare la molla: chiamarla due volte la accelererebbe).
let poseO = null; const poseC = new Map();
function poseFor(e, o) { if (poseO !== o) { poseO = o; poseC.clear(); } let p = poseC.get(e.id); if (!p) { p = unitPose(e, o.dt, o.ct, 0, o.rm); poseC.set(e.id, p); } return p; }
// o: { t, ct, dt, rm, lite, night, TF, run }
function bodyB(e, v, s, o, pose) {
  const now = o.ct;
  const parts = v.parts.concat(v.arms).map(p => {
    const cls = partClass(p.kind, p.id), w = partWorld(e, v, p), dead = !p.arm && (p.dead || p.hp <= 0 || s.dead.has(p.id));
    const L = localOf(v, p);
    return { id: p.id, cls, x: L[0], y: L[1], a: dead ? 0 : aimOf(e, v, p, s, w, o.dt), rec: kickOf(s, p.id, now), dead, arm: !!p.arm };
  });
  return { owner: e.owner, a: pose.a, ph: pose.dist || 0, t: o.rm ? 0 : o.ct, rm: o.rm, parts, dmg: 1 - v.hp / v.max, lite: o.lite, night: o.night, hatch: s.hatch, bay: s.bay };
}
// Strato a terra (sotto i mezzi): binari del Treno, vagoni staccati, generatori e cavi, immersione, ombra dell'Avvoltoio.
export function drawBossGround(g, list, o, inView) {
  // binari: con il Treno in campo, o nell'operazione del Treno anche dopo
  const lb = bossOf(), tr = (lb && artKey(lb.boss) === 'treno' ? lb : null) || (S && S.operation && gone.length ? { boss: 'treno', x: 0, y: 0, ang: 0 } : null);
  if (tr) drawRails(g, tr, tr.id != null ? stateOf(tr) : { trail: [] }, inView);
  for (const w of gone) if (inView(w.x, w.y, 60)) { g.save(); g.translate(w.x, w.y); g.rotate(w.a); drawWagon(g, w.cls, { owner: w.owner, dead: true, lite: o.lite, hullA: w.a }); g.restore(); }
  if (wreck && inView(wreck.x, wreck.y, 160)) drawWreck(g, wreck, o);
  drawKnockGround(g, o, inView);
  for (const e of list) {
    const v = viewOf(e), s = stateOf(e), pose = poseFor(e, o);
    if (v.key === 'fortezza') for (const p of v.parts) {
      if (partClass(p.kind, p.id) !== 'gen') continue;
      const w = partWorld(e, v, p), dead = p.dead || p.hp <= 0 || s.dead.has(p.id);
      if (!inView(w.x, w.y, 40)) continue;
      // cavo di energia verso la fortezza, che sfrigola
      if (!dead) {
        g.strokeStyle = `rgba(110,200,255,${0.35 + 0.25 * Math.sin(o.ct * 13 + w.x)})`; g.lineWidth = 2.2; g.beginPath(); g.moveTo(w.x, w.y);
        const n = 7; for (let i = 1; i <= n; i++) { const k = i / n, jx = i < n ? (Math.random() - 0.5) * (o.rm ? 0 : 6) : 0; g.lineTo(w.x + (pose.x - w.x) * k + jx, w.y + (pose.y - w.y) * k + jx); }
        g.stroke(); g.strokeStyle = 'rgba(230,248,255,0.5)'; g.lineWidth = 0.8; g.stroke();
      }
      g.save(); g.translate(w.x, w.y); g.scale(v.sc, v.sc);
      if (dead) drawPart(g, 'gen', { dead: true }); else drawGenerator(g, o.rm ? 0 : o.ct, o.lite, true);
      g.restore();
    }
    if (v.key === 'leviatano' && s.sub > 0.02) { g.save(); g.translate(pose.x, pose.y); g.rotate(pose.a); g.scale(v.sc, v.sc); drawDive(g, s.sub, o.ct, o.rm, o.lite); g.restore(); }
    if (v.air) { g.save(); g.translate(pose.x, pose.y); g.scale(v.sc, v.sc); drawAvvoltoioShadow(g, altOf(e, v), pose.a); g.restore(); }
  }
}
// Binari sotto il Treno: la strada fatta dalla locomotiva (e quella del motore, se c'è) con traversine e rotaie.
function drawRails(g, e, s, inView) {
  const path = railPath(e, s); if (path.length < 2) return;
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = 'rgba(96,84,66,0.75)'; g.lineWidth = 22; strokePath(g, path, inView);
  g.strokeStyle = '#3b2e22'; g.lineWidth = 18; g.setLineDash([3, 4]); strokePath(g, path, inView); g.setLineDash([]);
  for (const off of [-5.5, 5.5]) { g.strokeStyle = '#8e8f88'; g.lineWidth = 1.6; strokeOffset(g, path, off, inView); }
  g.restore();
}
let railC = null;
function railPath(e, s) {
  if (typeof engine.railTrack === 'function') { if (!railC || railC.S !== S) railC = { S, pts: engine.railTrack() || [] }; if (railC.pts.length > 1) return railC.pts; }
  const d = bossDef(e.boss), r = (e.rail || e.track || (d && (d.rail || d.track))) || null;
  if (Array.isArray(r) && r.length > 1) return r.map(p => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y])).map(([x, y]) => (x < MW + 1 && y < MH + 1 ? [(x + 0.5) * TILE, (y + 0.5) * TILE] : [x, y]));
  // senza binari dal motore: la traccia della locomotiva, prolungata un poco davanti
  const a = e.ang || 0, tr = s.trail.slice();
  tr.push([e.x + Math.cos(a) * 120, e.y + Math.sin(a) * 120]);
  return tr;
}
function strokePath(g, pts, inView) { g.beginPath(); let on = false; for (const [x, y] of pts) { if (!on) { g.moveTo(x, y); on = true; } else g.lineTo(x, y); } g.stroke(); void inView; }
function strokeOffset(g, pts, off, inView) {
  g.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const x = pts[i][0] - dy / l * off, y = pts[i][1] + dx / l * off;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.stroke(); void inView;
}
// Boss a terra (prima dei mezzi): scafo, parti, vagoni del Treno.
export function drawBossUnits(g, list, o) {
  for (const e of list) {
    const v = viewOf(e); if (v.air) continue;
    const s = stateOf(e), pose = poseFor(e, o), B = bodyB(e, v, s, o, pose);
    if (v.key === 'treno') {
      for (const p of B.parts) {
        if (p.cls === 'loco' || p.cls === 'hull' || p.arm) continue;
        const car = s.cars.get(p.id); if (!car) continue;
        // i vagoni distrutti restano fermi dove si sono staccati (posizione del motore), anneriti e fumanti
        g.save(); g.translate(car.x, car.y); g.rotate(car.a); drawWagon(g, p.cls, { owner: e.owner, lite: o.lite, rec: p.rec, a: p.a, t: B.t, hullA: car.a, dead: p.dead }); g.restore();
      }
    }
    if (v.key === 'leviatano' && s.sub > 0.6) continue; // sott'acqua si vede solo l'ombra (drawBossGround)
    const zo = zapOff(e, o);
    g.save(); g.translate(pose.x + (zo ? zo[0] : 0), pose.y + (zo ? zo[1] : 0)); g.rotate(pose.a); g.scale(v.sc, v.sc);
    if (v.key === 'leviatano' && s.sub > 0.02) g.globalAlpha = 1 - s.sub / 0.6;
    drawBossBody(g, v.key, B);
    g.globalAlpha = 1;
    if (o.night || cinema) drawRedLights(g, v.key, o.ct, o.rm, o.night ? 1 : 0.6);
    g.restore();
  }
}
// Sopra i mezzi e il fumo: cupola dello scudo, schegge, torrette in volo (con l'ombra).
export function drawBossAbove(g, list, o, inView) {
  for (const e of list) {
    const v = viewOf(e); if (v.key !== 'fortezza') continue;
    const s = stateOf(e), k = v.shield, lost = v.gens ? v.gens.total - v.gens.alive : Math.round((1 - k) * 3);
    if (k <= 0.01) continue;
    g.save(); g.translate(e.x, e.y);
    drawShield(g, shieldR(v), { k: Math.max(0.35, k), cracks: lost, t: o.ct, rm: o.rm, lite: o.lite, hits: s.hits, seed: e.id * 31 + 7, flick: Math.min(1, s.flick + lost * 0.18) });
    g.restore();
  }
  for (const sh of shards) {
    if (!inView(sh.x, sh.y, 20)) continue;
    const k = 1 - sh.t / sh.life; g.save(); g.translate(sh.x, sh.y); g.rotate(sh.a); g.globalAlpha = k;
    if (sh.big) g.scale(2, 2); g.fillStyle = 'rgba(170,225,255,0.8)'; g.beginPath(); g.moveTo(-5, -2); g.lineTo(6, 0); g.lineTo(-3, 3); g.closePath(); g.fill(); g.restore(); g.globalAlpha = 1;
  }
  for (const f of flyers) {
    if (!inView(f.x, f.y, 60)) continue;
    g.fillStyle = `rgba(0,0,0,${0.35 * Math.max(0.2, 1 - f.z / 200)})`; g.beginPath(); g.ellipse(f.x + f.z * 0.3, f.y + f.z * 0.4, 12 * f.s, 9 * f.s, 0, 0, 7); g.fill();
    g.save(); g.translate(f.x, f.y - f.z); g.rotate(f.a); const z = f.s * (1 + f.z / 300); g.scale(z, z);
    drawPart(g, f.cls, { a: 0, owner: f.owner, lite: o.lite, t: o.ct }); g.restore();
  }
}
// In aria, sopra la nebbia: l'Avvoltoio (e mentre precipita), il lampo della morte.
export function drawBossAir(g, list, o) {
  for (const e of list) {
    const v = viewOf(e); if (!v.air) continue;
    const s = stateOf(e), pose = poseFor(e, o), B = bodyB(e, v, s, o, pose), alt = altOf(e, v);
    const bob = o.rm ? 0 : Math.sin(o.ct * 1.3 + e.id) * 2;
    const zo = zapOff(e, o);
    g.save(); g.translate(pose.x + (zo ? zo[0] : 0), pose.y - alt * 0.15 + bob + (zo ? zo[1] : 0)); g.rotate(pose.a); const z = v.sc * (1 + alt / 900); g.scale(z, z);
    drawBossBody(g, v.key, B);
    if (o.night || cinema) drawRedLights(g, v.key, o.ct, o.rm, o.night ? 1 : 0.6);
    g.restore();
  }
  if (dying && dying.air && dying.stage === 0 && dying.snap) {
    // l'Avvoltoio precipita girando, con il fumo
    const D = dying, a = clock() - D.t0, sn = D.snap, alt = fallAlt(a);
    g.save(); g.translate(D.x, D.y - alt * 0.15); g.rotate(sn.a + (o.rm ? 0 : a * a * 1.6)); g.scale(sn.sc * (1 + alt / 900), sn.sc * (1 + alt / 900));
    drawBossBody(g, sn.key, { owner: sn.owner, a: sn.a, ph: 0, t: o.ct, rm: o.rm, parts: sn.parts.map(p => ({ ...p, x: p.x != null ? p.x / sn.sc : 0, y: p.y != null ? p.y / sn.sc : 0, a: 0, rec: 0 })), dmg: 1, lite: o.lite, night: o.night });
    g.restore();
  }
  drawKnockAir(g, o, (x, y, m) => nearView(x, y, m));
}
// Rottame del boss dopo la morte: la sagoma annerita (cotta una volta), che fuma e sbiadisce piano.
function drawWreck(g, w, o) {
  if (w.t > 45) return;
  if (!w.img) {
    const N = NOMINAL[w.key], R = Math.ceil(Math.hypot(N.L, N.W) * 0.6 * w.sc) + 8, k = 1.5, c = document.createElement('canvas');
    c.width = c.height = R * 2 * k; const q = c.getContext('2d'); q.setTransform(k, 0, 0, k, R * k, R * k); q.rotate(w.a); q.scale(w.sc, w.sc);
    drawBossBody(q, w.key, { owner: w.owner, a: w.a, ph: 0, t: 0, rm: true, parts: w.parts.map(p => ({ ...p, x: p.x != null ? p.x / w.sc : 0, y: p.y != null ? p.y / w.sc : 0, a: 0, rec: 0, dead: true })), dmg: 1, lite: true });
    q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(22,16,12,0.78)'; q.fillRect(0, 0, c.width, c.height);
    w.img = { c, R };
  }
  g.globalAlpha = w.t > 30 ? Math.max(0, 1 - (w.t - 30) / 15) : 1;
  g.drawImage(w.img.c, w.x - w.img.R, w.y - w.img.R, w.img.R * 2, w.img.R * 2);
  g.globalAlpha = 1;
  if (w.t < 30 && Math.random() < 0.3 * dens()) addP('dsmoke', w.x + (Math.random() - 0.5) * 60, w.y + (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 8, -22, 3, 5);
  if (w.t < 12 && Math.random() < 0.4 * dens()) addP('fire', w.x + (Math.random() - 0.5) * 50, w.y + (Math.random() - 0.5) * 36, 0, -14, 0.5, 3);
  void o;
}
// Lampo della morte sopra tutto (spento con «riduci movimento»).
export function drawBossFlash(g, w, h, dt) {
  if (flashA <= 0.01) { flashA = 0; return; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgba(255,244,220,${(flashA * 0.85).toFixed(3)})`; g.fillRect(0, 0, w, h);
  flashA *= Math.exp(-dt * 3.2);
}
// Luci della notte (per la tela della luce): fari e lampade del boss.
export function bossLights() {
  const out = [], e = bossOf(); if (!e || !S || !S.night) return out;
  const v = viewOf(e); out.push([e.x, e.y, (NOMINAL[v.key].L * v.sc) * 0.9, 0.45]);
  if (v.key === 'fortezza' && v.shield > 0.01) out.push([e.x, e.y, shieldR(v) * 1.3, 0.5 * v.shield]);
  return out;
}
// Minimappa: rombo grande rosso che pulsa (e il cerchio dello scudo).
export function miniBoss(g, sx, sy, scale) {
  const e = bossOf(); if (!e || !(canSee(P, e) || fight.intro)) return;
  const x = e.x / TILE * sx, y = e.y / TILE * sy, r = 6 * scale, k = (performance.now() / 700) % 1;
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
  g.fillStyle = '#ff4a3a'; g.fill(); g.strokeStyle = '#120c0a'; g.lineWidth = Math.max(1, r * 0.25); g.stroke();
  g.strokeStyle = `rgba(255,74,58,${(1 - k).toFixed(2)})`; g.lineWidth = r * 0.3; g.beginPath(); g.arc(x, y, r + k * r * 2, 0, 7); g.stroke();
}

/* ---------- barra della vita ---------- */
let hudKey = '', hudPulseT = 0;
function pulseHud(cls) {
  const h = $('bossHud'); if (!h) return;
  h.classList.remove('p-phase', 'p-part', 'p-shield'); void h.offsetWidth; h.classList.add('p-' + cls);
  clearTimeout(hudPulseT); hudPulseT = setTimeout(() => h.classList.remove('p-' + cls), 900);
}
function syncStage(on) {
  const st = $('stage'); if (!st) return;
  st.classList.toggle('has-boss', !!on);
  const h = $('bossHud'); if (on && h) st.style.setProperty('--bossh', h.offsetHeight + 'px');
}
function hudTick(e) {
  const h = $('bossHud'); if (!h) return;
  const show = !!e && !e.dead && (fight.intro || !!(S && S.sandbox) || canSee(P, e)) && !(ui.overlay && ui.overlay !== 'ended' && ui.overlay !== 'help' && ui.overlay !== 'exit');
  if (!show) { if (!h.hidden) { h.hidden = true; syncStage(false); } return; }
  const v = viewOf(e), s = stateOf(e);
  const key = [v.name, v.marks.join(','), v.parts.length].join('|');
  if (key !== hudKey) {
    hudKey = key;
    h.querySelector('.bh-name').textContent = v.name;
    h.querySelector('.bh-nick').textContent = `«${v.nick}»`;
    h.querySelector('.bh-ticks').innerHTML = v.marks.map(m => `<i style="left:${(m * 100).toFixed(1)}%"></i>`).join('');
    h.querySelector('.bh-parts').innerHTML = v.parts.filter(p => { const c = partClass(p.kind, p.id); return c !== 'hull' && c !== 'loco'; }).map(p => `<i data-p="${esc(p.id)}" class="${partClass(p.kind, p.id) === 'gen' ? 'gen' : ''}" title="${esc(partLabel(v.key, partClass(p.kind, p.id)))}"></i>`).join('');
  }
  const hp = clamp(v.hp / v.max, 0, 1), shk = v.key === 'fortezza' || v.shield > 0 ? v.shield : 0;
  const bar = h.querySelector('.bh-hp'); bar.style.width = (hp * 100).toFixed(2) + '%';
  const lag = h.querySelector('.bh-lag'); if (lag) lag.style.width = (hp * 100).toFixed(2) + '%';
  h.querySelector('.bh-sh').style.width = (shk * 100).toFixed(2) + '%';
  h.classList.toggle('shielded', shk > 0.01);
  h.classList.toggle('low', hp < 0.25);
  h.classList.toggle('sub', !!v.sub);
  const passed = v.marks.filter(m => hp < m).length;
  h.querySelector('.bh-phase').textContent = v.marks.length ? `Fase ${Math.min(v.marks.length + 1, passed + 1)}/${v.marks.length + 1}` : shk > 0.01 ? 'Scudo attivo' : '';
  h.querySelectorAll('.bh-parts i').forEach(el => { const p = v.parts.find(q => String(q.id) === el.dataset.p); const dead = !p || p.dead || p.hp <= 0 || s.dead.has(p.id); el.classList.toggle('off', dead); });
  h.querySelector('.bh-bar').setAttribute('aria-valuenow', Math.round(hp * 100));
  if (h.hidden) { h.hidden = false; syncStage(true); }
  else if ((hudPulseT2 -= 1) <= 0) { hudPulseT2 = 30; syncStage(true); }
}
let hudPulseT2 = 0;
const partLabel = (key, cls) => (cls === 'gen' ? 'Generatore dello scudo' : key === 'treno' ? 'Vagone' : cls === 'engine' ? 'Motore' : 'Torretta');

/* ---------- avvio e test ---------- */
// Crea la barra del boss e le barre da cinema dentro la mappa (una volta).
export function initBoss() {
  const stage = $('stage'); if (!stage || $('bossHud')) return;
  const h = document.createElement('div'); h.id = 'bossHud'; h.className = 'bosshud'; h.hidden = true; h.setAttribute('role', 'status');
  h.innerHTML = `<div class="bh-top"><span class="bh-k">Superboss</span><b class="bh-name"></b><span class="bh-nick"></span><span class="bh-phase"></span></div>
    <div class="bh-bar" role="meter" aria-label="Vita del boss" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i class="bh-lag"></i><i class="bh-hp"></i><i class="bh-sh"></i><span class="bh-ticks"></span></div>
    <div class="bh-parts" aria-label="Parti del boss"></div>`;
  stage.appendChild(h);
  const c = document.createElement('div'); c.id = 'cinema'; c.hidden = true; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Presentazione del boss');
  c.innerHTML = `<i class="cb t"></i><i class="cb b"></i><div class="ct"><p class="ck">Superboss in arrivo</p><h2></h2><p class="cn"></p><p class="ci"></p><p class="cs">Tocca per continuare</p></div>`;
  c.addEventListener('click', skipCinema);
  stage.appendChild(c);
}
// Stato per i test end-to-end: boss in campo, barra, presentazione, morte.
export function bossState() {
  const e = bossOf(), h = $('bossHud');
  const bar = h && !h.hidden ? {
    visible: true, hp: parseFloat(h.querySelector('.bh-hp').style.width) || 0, shield: parseFloat(h.querySelector('.bh-sh').style.width) || 0,
    phase: h.querySelector('.bh-phase').textContent, ticks: h.querySelectorAll('.bh-ticks i').length, dots: h.querySelectorAll('.bh-parts i').length, dotsOff: h.querySelectorAll('.bh-parts i.off').length,
    rect: (r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }))(h.getBoundingClientRect()),
  } : { visible: false };
  const out = { present: !!e, fight: { id: fight.id, intro: fight.intro, down: fight.down, key: fight.key, name: fight.name }, cinema: !!cinema, dying: !!dying, slow: bossTimeScale() < 1, pendingEnd: !!pendingEnd, wreck: !!wreck, knock: knock ? { key: knock.key, t: +knock.t.toFixed(2), pieces: knock.pieces.length, flying: knock.pieces.filter(q => !q.landed).length, landed: knock.landed } : null, shards: shards.length, flyers: flyers.length, gone: gone.length, bar };
  if (e) {
    const v = viewOf(e), s = stateOf(e);
    Object.assign(out, { id: e.boss, eid: e.id, key: v.key, name: v.name, nick: v.nick, hp: v.hp, max: v.max, phase: v.phase, shield: +v.shield.toFixed(3), sub: v.sub, subK: +s.sub.toFixed(2), air: v.air, scale: +v.sc.toFixed(2), x: Math.round(e.x), y: Math.round(e.y), parts: v.parts.map(p => ({ id: p.id, kind: p.kind, cls: partClass(p.kind, p.id), hp: p.hp, max: p.max, dead: !!(p.dead || p.hp <= 0) })), cars: s.cars.size });
  }
  return out;
}
/* ---------- il cazzotto di Villo (Vecchia di Villo): finale per ogni boss ----------
   All'impatto (vecchia.js chiama bossPunch) il boss vivo smette di disegnarsi e al suo posto volano dei «pezzi» cotti
   una volta (sagoma del boss, locomotiva e vagoni, quarti della Fortezza): il Colosso si ribalta in aria e si
   schianta a pancia in su con le torrette sparse; il Treno deraglia, la locomotiva si accartoccia e i vagoni volano uno
   dopo l'altro; il Leviatano esce dal lago su una colonna d'acqua con l'onda che attraversa il lago; la cupola della
   Fortezza va in mille pezzi e la Fortezza si spacca in quattro; l'Avvoltoio vola via lontano con la scia di fumo.
   La morte del motore (boss 'down', by: 'punch') arriva poco dopo e prosegue con la sequenza di sempre sul punto in cui
   il pezzo principale atterra. Solo disegno. */
let knock = null, zap = null;
const G_K = 340;
// Il megalaser fa vibrare il boss colpito (vecchia.js): amp in pixel, 0 per smettere.
export function bossZap(eid, amp) { zap = amp > 0 && eid ? { eid, amp } : null; }
const zapOff = (e, o) => zap && zap.eid === e.id && !o.rm ? [(Math.random() - 0.5) * 2 * zap.amp, (Math.random() - 0.5) * 2 * zap.amp] : null;
// Il boss da colpire (per vecchia.js): centro, raggio, quota, chiave del disegno.
export function bossTarget(eid) {
  const byId = eid != null ? ent(eid) : null, e = (byId && isBoss(byId) && !byId.dead ? byId : null) || bossOf();
  if (!e) return null;
  const v = viewOf(e), p = poseOf(e.id), N = NOMINAL[v.key];
  return { id: e.id, x: p ? p.x : e.x, y: p ? p.y : e.y, a: p ? p.a : e.ang || 0, key: v.key, sc: v.sc, R: Math.min(N.L, N.W) * v.sc * 0.5, air: v.air, alt: v.air ? altOf(e, v) : 0, water: !!e.water || v.key === 'leviatano' };
}
export const bossKnocked = () => !!knock;
// Centro del pezzo principale (per la visuale di vecchia.js).
export function knockFocus() { if (!knock) return null; const m = knock.main; if (knock.key === 'fortezza') return { x: knock.x0, y: knock.y0, landed: knock.landed, t: knock.t }; return { x: m.x, y: m.y - m.z * m.zk, landed: knock.landed, t: knock.t }; }
function bakeImg(R, k, fn) {
  const c = document.createElement('canvas'); c.width = c.height = Math.ceil(R * 2 * k); const q = c.getContext('2d');
  q.setTransform(k, 0, 0, k, R * k, R * k); fn(q); return { c, R };
}
function darkOf(img, col = 'rgba(22,16,12,0.78)') {
  const c = document.createElement('canvas'); c.width = img.c.width; c.height = img.c.height; const q = c.getContext('2d');
  q.drawImage(img.c, 0, 0); q.globalCompositeOperation = 'source-atop'; q.fillStyle = col; q.fillRect(0, 0, c.width, c.height);
  return { c, R: img.R };
}
// Pancia del Colosso (si vede quando è ribaltato): la sagoma scura con i cingoli e le traverse.
function bellyOf(img, sc) {
  const d = darkOf(img, 'rgba(38,34,30,0.94)'), q = d.c.getContext('2d'), k = d.c.width / (img.R * 2);
  q.setTransform(k, 0, 0, k, img.R * k, img.R * k); q.globalCompositeOperation = 'source-atop';
  const L = NOMINAL.colosso.L * sc, W = NOMINAL.colosso.W * sc;
  q.fillStyle = 'rgba(12,11,10,0.9)'; for (const s of [-1, 1]) q.fillRect(-L / 2, s * W * 0.36 - W * 0.09, L, W * 0.18);
  q.strokeStyle = 'rgba(90,84,76,0.7)'; q.lineWidth = 1.2; q.beginPath();
  for (let x = -L / 2 + 4; x < L / 2; x += 7) for (const s of [-1, 1]) { q.moveTo(x, s * W * 0.36 - W * 0.09); q.lineTo(x, s * W * 0.36 + W * 0.09); }
  q.stroke(); q.fillStyle = 'rgba(70,64,58,0.8)'; q.fillRect(-L * 0.3, -W * 0.18, L * 0.6, W * 0.36);
  return d;
}
const pieceOf = (img, x, y, a, o = {}) => ({ img, x, y, z: 0, a, vx: 0, vy: 0, vz: 0, va: 0, roll: 0, vroll: 0, rdir: 0, sq: 1, zk: 1, zs: 300, delay: 0, t: 0, landed: false, dark: null, clip: null, wreck: true, ...o });
// All'impatto. fx, fy: dove sta Villo (il colpo spinge il boss via da lì).
export function bossPunch(eid, fx, fy) {
  if (knock) return false;
  const byId = eid != null ? ent(eid) : null, e = (byId && isBoss(byId) && !byId.dead ? byId : null) || bossOf();
  if (!e) return false;
  const v = viewOf(e), s = stateOf(e), p = poseOf(e.id), x = p ? p.x : e.x, y = p ? p.y : e.y, a = p ? p.a : e.ang || 0;
  const o = { ct: clock(), dt: 0, rm: true, lite: false, night: !!S.night }, B = bodyB(e, v, s, o, { x, y, a, dist: 0 });
  const dir = Math.atan2(y - fy, x - fx), c = Math.cos(dir), sn = Math.sin(dir), N = NOMINAL[v.key], R = Math.ceil(Math.hypot(N.L, N.W) * 0.6 * v.sc) + 10;
  const rm = reducedMotion(), q = dens(), k = 1.5;
  const body = (dead) => bakeImg(R, k, g => { g.scale(v.sc, v.sc); drawBossBody(g, v.key, { ...B, t: 0, a, parts: B.parts.map(P0 => ({ ...P0, a: 0, rec: 0, dead: dead && !P0.arm && P0.cls !== 'gen' && P0.cls !== 'hull' && P0.cls !== 'loco' ? true : P0.dead })), dmg: 0.7 }); });
  const K = { eid: e.id, key: v.key, t: 0, dir, x0: x, y0: y, a0: a, sc: v.sc, owner: e.owner, pieces: [], waves: [], landed: false, col: 0, main: null, gone: false, fade: 0 };
  if (v.key === 'colosso') {
    // ribaltato: vola in aria girando su sé stesso e ricade a pancia in su; le torrette volano via sparse
    const img = body(true), m = pieceOf(img, x, y, a, { vx: c * 90, vy: sn * 90, vz: 330, va: (Math.random() < 0.5 ? -1 : 1) * 0.9, vroll: Math.PI * 3 / 1.94, rdir: dir, belly: bellyOf(img, v.sc) });
    K.pieces.push(m); K.main = m;
    if (!rm) for (const P0 of B.parts) { if (P0.dead || P0.arm || P0.cls === 'hull' || P0.cls === 'gen') continue; const ca = Math.cos(a), sa = Math.sin(a), wx = x + (ca * P0.x - sa * P0.y) * v.sc, wy = y + (sa * P0.x + ca * P0.y) * v.sc, b = dir + (Math.random() - 0.5) * 2.4, sp = 90 + Math.random() * 120; flyers.push({ x: wx, y: wy, z: 0, vz: 300 + Math.random() * 160, vx: Math.cos(b) * sp, vy: Math.sin(b) * sp, a: a + (P0.a || 0), spin: (Math.random() - 0.5) * 14, cls: P0.cls, s: v.sc, owner: e.owner, t: 0 }); }
  } else if (v.key === 'treno') {
    // deraglia: la locomotiva salta di lato e si accartoccia, i vagoni volano in aria uno dopo l'altro
    const loco = body(false), m = pieceOf(loco, x, y, a, { vx: c * 60 - Math.sin(a) * 30, vy: sn * 60 + Math.cos(a) * 30, vz: 150, va: 1.1, crumple: true });
    K.pieces.push(m); K.main = m;
    const cars = B.parts.filter(P0 => P0.cls !== 'loco' && P0.cls !== 'hull' && !P0.arm).map(P0 => ({ P0, car: s.cars.get(P0.id) })).filter(r => r.car);
    cars.sort((A, Bq) => Math.hypot(A.car.x - x, A.car.y - y) - Math.hypot(Bq.car.x - x, Bq.car.y - y));
    cars.forEach(({ P0, car }, i) => {
      const img = bakeImg(44, k, g => drawWagon(g, P0.cls, { owner: e.owner, lite: false, a: 0, t: 0, hullA: car.a, dead: P0.dead }));
      const side = Math.sin(car.a) * c - Math.cos(car.a) * sn > 0 ? -1 : 1, nx = -Math.sin(car.a) * side, ny = Math.cos(car.a) * side, sp = 70 + Math.random() * 50;
      K.pieces.push(pieceOf(img, car.x, car.y, car.a, { delay: 0.12 + i * 0.17, vx: nx * sp + c * 20, vy: ny * sp + sn * 20, vz: 300 + Math.random() * 60, va: (Math.random() - 0.5) * 5, vroll: (Math.random() < 0.5 ? -1 : 1) * Math.PI * 2 / 1.8, rdir: car.a + Math.PI / 2, wagon: P0.cls }));
    });
  } else if (v.key === 'leviatano') {
    // sollevato dal lago su una colonna d'acqua, con l'onda che attraversa il lago
    const m = pieceOf(body(false), x, y, a, { vx: c * 30, vy: sn * 30, vz: 290, va: 0.5, vroll: Math.PI / 1.7, rdir: dir, wet: true });
    K.pieces.push(m); K.main = m; K.col = 1.6;
    for (let i = 0; i < (rm ? 1 : 3); i++) K.waves.push({ r: 20, d: i * 0.35, life: 3.2 });
    if (nearView(x, y, 300)) for (let i = 0, n = Math.round(90 * q); i < n; i++) { const b = Math.random() * 7, sp = 20 + Math.random() * 120; addP('spray', x + Math.cos(b) * 30, y + Math.sin(b) * 24, Math.cos(b) * sp, Math.sin(b) * sp, 1.4 + Math.random(), 4 + Math.random() * 4, 180 + Math.random() * 260); }
    sfx('splashBig', x, y);
  } else if (v.key === 'fortezza') {
    // la cupola va in mille pezzi di vetro blu, la fortezza si spacca in quattro
    const img = body(false), Rr = shieldR(v);
    for (let i = 0; i < 4; i++) {
      const qx = i & 1 ? 1 : -1, qy = i & 2 ? 1 : -1, ca = Math.cos(a), sa = Math.sin(a), ox = ca * qx - sa * qy, oy = sa * qx + ca * qy, sp = 55 + Math.random() * 25;
      K.pieces.push(pieceOf(img, x, y, a, { clip: [qx, qy], vx: ox * sp + c * 25, vy: oy * sp + sn * 25, vz: 120 + Math.random() * 40, va: qx * qy * 0.35 }));
    }
    K.main = K.pieces[0]; K.main.isMain = true;
    const n = Math.round((rm ? 60 : 220) * Math.max(0.35, q));
    for (let i = 0; i < n; i++) { const b = Math.random() * Math.PI * 2, r = Rr * Math.sqrt(Math.random()), sp = 80 + Math.random() * 260; shards.push({ x: x + Math.cos(b) * r, y: y + Math.sin(b) * r * 0.9, vx: Math.cos(b) * sp, vy: Math.sin(b) * sp, a: Math.random() * 7, va: (Math.random() - 0.5) * 16, t: 0, life: 1 + Math.random() * 1.2, big: Math.random() < 0.3 }); }
    bigSfx('shieldBreak', x, y, 1);
  } else {
    // Avvoltoio: colpito in volo, vola via lontano girando con la scia di fumo e si schianta
    const alt = altOf(e, v), m = pieceOf(body(false), x, y, a, { z: alt, zk: 0.15, zs: 900, fly: { x0: x, y0: y, x1: x + c * 460, y1: y + sn * 460, z0: alt, dur: 2.15 }, va: 3.2, air: true });
    K.pieces.push(m); K.main = m;
  }
  knock = K;
  return true;
}
// Avanza i pezzi (tempo degli effetti).
function knockTick(dt) {
  const K = knock; if (!K) return;
  K.t += dt; K.col = Math.max(0, K.col - dt);
  const q = dens(), rm = reducedMotion();
  for (const w of K.waves) { if (K.t < w.d) continue; w.r += dt * 260; w.life -= dt; }
  for (const P0 of K.pieces) {
    if (P0.landed) continue;
    if (P0.delay > 0) { P0.delay -= dt; if (P0.delay <= 0) { sfx('boomBig', P0.x, P0.y); blast(P0.x, P0.y, 1.4, 'shot'); } continue; }
    P0.t += dt;
    if (P0.fly) {
      // Avvoltoio: traiettoria lunga, quota che scende sempre più in fretta
      const f = P0.fly, u = Math.min(1, P0.t / f.dur), e2 = u * (2 - u);
      P0.x = f.x0 + (f.x1 - f.x0) * e2; P0.y = f.y0 + (f.y1 - f.y0) * e2; P0.z = f.z0 * (1 - u * u); P0.a += P0.va * (0.4 + u) * dt;
      if (nearView(P0.x, P0.y, 200)) for (let i = 0, n = Math.round(4 * q); i < n; i++) { addP('dsmoke', P0.x + (Math.random() - 0.5) * 30, P0.y - P0.z * 0.15 + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 10, -10, 2.4 + Math.random() * 1.5, 6 + Math.random() * 5); if (Math.random() < 0.5) addP('fire', P0.x + (Math.random() - 0.5) * 24, P0.y - P0.z * 0.15, 0, -6, 0.5, 4); }
      if (u >= 1) land(K, P0);
      continue;
    }
    P0.vz -= G_K * dt; P0.z += P0.vz * dt; P0.x += P0.vx * dt; P0.y += P0.vy * dt; P0.a += P0.va * dt; P0.roll += P0.vroll * dt;
    if (P0.crumple) P0.sq = Math.max(0.6, P0.sq - dt * 1.4);
    if (P0.z > 8 && nearView(P0.x, P0.y, 200) && Math.random() < dt * 30 * q) addP(P0.wet ? 'spray' : 'dsmoke', P0.x + (Math.random() - 0.5) * 20, P0.y - P0.z + (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10, 6, 1.2, 3 + Math.random() * 3, P0.wet ? 40 : 0);
    if (P0.z <= 0 && P0.t > 0.15) { P0.z = 0; land(K, P0); }
  }
  // l'acqua che sale sotto il Leviatano
  if (K.col > 0 && !rm && nearView(K.x0, K.y0, 200)) for (let i = 0, n = Math.round(10 * q); i < n; i++) { const b = Math.random() * 7, sp = 10 + Math.random() * 40; addP('spray', K.x0 + Math.cos(b) * 24, K.y0 + Math.sin(b) * 18, Math.cos(b) * sp, Math.sin(b) * sp, 1 + Math.random() * 0.6, 3 + Math.random() * 4, 220 + Math.random() * 200); }
  // il boss non è morto (motore che non lo manda): dopo qualche secondo torna a vedersi
  if (K.t > 5 && !dying && !fight.down) { const e = ent(K.eid); if (e && !e.dead) { knock = null; return; } }
  if (K.t > 46) knock = null;
}
function land(K, P0) {
  P0.landed = true; P0.vz = 0;
  // ribaltato: si ferma a pancia in su (o dritto, il più vicino)
  if (P0.vroll) P0.roll = Math.round(P0.roll / Math.PI) * Math.PI;
  P0.dark = darkOf(P0.belly && Math.cos(P0.roll) < 0 ? P0.belly : P0.img);
  const x = P0.x, y = P0.y, main = P0 === K.main || P0.isMain, wet = isWaterAt(x, y);
  if (nearView(x, y, 240)) {
    if (wet) { for (let i = 0, n = Math.round((main ? 70 : 25) * dens()); i < n; i++) { const b = Math.random() * 7, sp = 30 + Math.random() * 130; addP('spray', x, y, Math.cos(b) * sp, Math.sin(b) * sp, 1.3, 4, 120 + Math.random() * 200); } sfx('splashBig', x, y); }
    else { craterMark(x, y, main ? 40 : 18); scorchMark(x, y, main ? 70 : 30, 0.6); for (let i = 0, n = Math.round((main ? 36 : 12) * dens()); i < n; i++) { const b = i / 36 * 7, sp = 120 + Math.random() * 60; addP('dust', x + Math.cos(b) * 16, y + Math.sin(b) * 12, Math.cos(b) * sp, Math.sin(b) * sp * 0.8, 1.3, 7 + Math.random() * 4); } }
    blast(x, y, main ? 2 : 1.3, 'shot');
    if (!main) sfx('boomBig', x, y);
  }
  shake(x, y, main ? 9 : 3);
  if (P0.wagon) { gone.push({ x, y, a: P0.a, cls: P0.wagon, t: 0, owner: K.owner }); P0.gone = true; }
  if (main) K.landed = true;
}
function drawPiece(g, P0, o, dark) {
  const img = dark && P0.dark ? P0.dark : P0.belly && Math.cos(P0.roll) < 0 ? P0.belly : P0.img, zz = P0.z;
  g.save(); g.translate(P0.x, P0.y - zz * P0.zk); const z = 1 + zz / P0.zs; g.scale(z, z);
  if (P0.vroll || P0.roll) { g.rotate(P0.rdir); g.scale(Math.abs(Math.cos(P0.roll)) * 0.92 + 0.08, 1); g.rotate(-P0.rdir); }
  g.rotate(P0.a);
  if (P0.crumple) g.scale(P0.sq, 1 + (1 - P0.sq) * 0.25);
  if (P0.clip) { const [qx, qy] = P0.clip, R = img.R, k = img.c.width / (R * 2); g.drawImage(img.c, qx > 0 ? R * k : 0, qy > 0 ? R * k : 0, R * k, R * k, qx > 0 ? 0 : -R, qy > 0 ? 0 : -R, R, R); }
  else g.drawImage(img.c, -img.R, -img.R, img.R * 2, img.R * 2);
  g.restore(); void o;
}
// A terra: ombre dei pezzi in volo, rottami atterrati, onda sul lago.
function drawKnockGround(g, o, inView) {
  const K = knock; if (!K) return;
  const fade = K.t > 32 ? Math.max(0, 1 - (K.t - 32) / 14) : 1;
  for (const w of K.waves) {
    if (K.t < w.d || w.life <= 0) continue;
    // l'onda corre solo sull'acqua: archi chiari dove il cerchio passa sul lago
    const a0 = Math.min(1, w.life / 1.2), n = 72; g.lineWidth = 5; g.strokeStyle = `rgba(220,244,255,${(0.6 * a0).toFixed(3)})`; g.beginPath();
    let on = false;
    for (let i = 0; i <= n; i++) { const b = i / n * Math.PI * 2, px = K.x0 + Math.cos(b) * w.r, py = K.y0 + Math.sin(b) * w.r * 0.9, wet = isWaterAt(px, py); if (wet && on) g.lineTo(px, py); else if (wet) { g.moveTo(px, py); on = true; } else on = false; }
    g.stroke(); g.lineWidth = 12; g.strokeStyle = `rgba(150,210,235,${(0.22 * a0).toFixed(3)})`; g.stroke();
  }
  for (const P0 of K.pieces) {
    if (P0.gone || P0.delay > 0 && !P0.wagon) continue;
    if (!P0.landed && P0.delay <= 0 && P0.z > 2 && inView(P0.x, P0.y, 200)) {
      if (P0.air) { g.save(); g.translate(P0.x, P0.y); g.scale(K.sc, K.sc); drawAvvoltoioShadow(g, P0.z, P0.a); g.restore(); continue; }
      const r = P0.img.R * 0.55 * (P0.clip ? 0.5 : 1); g.fillStyle = `rgba(0,0,0,${(0.4 * Math.max(0.25, 1 - P0.z / 260)).toFixed(3)})`; g.beginPath(); g.ellipse(P0.x + P0.z * 0.3, P0.y + P0.z * 0.4, r, r * 0.8, P0.a, 0, 7); g.fill();
    }
    if (P0.landed && inView(P0.x, P0.y, 160)) { g.globalAlpha = fade; drawPiece(g, P0, o, true); g.globalAlpha = 1; if (K.t < 30 && Math.random() < 0.25 * dens()) addP('dsmoke', P0.x + (Math.random() - 0.5) * 40, P0.y + (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 8, -22, 3, 5); }
    else if (P0.delay > 0 && inView(P0.x, P0.y, 80)) drawPiece(g, P0, o, false); // vagoni che aspettano il loro turno
  }
}
// In aria (sopra la nebbia): i pezzi in volo e la colonna d'acqua.
function drawKnockAir(g, o, inView) {
  const K = knock; if (!K) return;
  if (K.col > 0 && inView(K.x0, K.y0, 200)) {
    const k = Math.min(1, K.col / 0.8), h = 190 * Math.min(1, (1.6 - K.col) / 0.3 + 0.2);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 10; i++) { const u = i / 9; g.globalAlpha = k * (0.5 - 0.3 * u); g.fillStyle = 'rgb(120,190,230)'; g.beginPath(); g.ellipse(K.x0 + Math.sin(o.ct * 9 + i) * 3, K.y0 - h * u, 30 - 12 * u, 16 - 6 * u, 0, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  for (const P0 of K.pieces) if (!P0.landed && P0.delay <= 0 && inView(P0.x, P0.y - P0.z, 240)) drawPiece(g, P0, o, false);
}
function clampCam() {
  const vw = view.cw / cam.z, vh = view.ch / cam.z, m = 64;
  cam.x = vw > MW * TILE + 2 * m ? (MW * TILE - vw) / 2 : clamp(cam.x, -m, MW * TILE - vw + m);
  cam.y = vh > MH * TILE + 2 * m ? (MH * TILE - vh) / 2 : clamp(cam.y, -m, MH * TILE - vh + m);
}
export { drawBossIcon, artKey };
void GLOW; void GLOW_W; void glow; void E;
