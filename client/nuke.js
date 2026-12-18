// Bomba atomica, solo disegno e suono: nasce dagli eventi «nuke» del motore ({ state: 'launch' | 'drop' | 'boom' |
// 'fallout_end', owner, x, y, t }) e, dopo un salvataggio, dallo stato S.nukes.
//   Sgancio: cerchio rosso che lampeggia sul punto d'impatto, conto alla rovescia 4-3-2-1 sulla mappa, la bomba che
//   cade con la sua ombra che si stringe.
//   Esplosione, a fasi: lampo bianco a tutto schermo (~0,6 s), palla di fuoco che si espande e passa dal bianco
//   all'arancio e al rosso, onda d'urto ad anello che corre sul terreno (piega gli alberi, alza la polvere, abbatte
//   gli alberi nel raggio e li lascia bruciati), fungo che sale per una decina di secondi (colonna, cappello che si
//   allarga e si arrotola, anello di condensazione) con la sua ombra sul terreno, cenere che ricade, cratere e
//   terreno bruciato che restano, zona radioattiva (alone verdastro che pulsa, simboli di pericolo sul bordo).
//   Luce: illumina tutta la scena, di notte tutta la mappa, per qualche secondo; boato lungo, scossa forte (spegnibile,
//   niente con «riduci movimento»), musica abbassata.
// Tutto segue i livelli di qualità (quality.js) e «riduci movimento». Qui anche il mirino dell'ordine «Sgancia».
import { TILE, P, S, NUKE } from '../engine/index.js';
import { fxs, view, cam, reducedMotion } from './state.js';
import { fxq } from './quality.js';
import { SUN, WIND } from './look.js';
import { addP, dens, shakeAllowed, nearView } from './effects.js';
import { glow, GLOW, GLOW_W, FB, FB2, makeGlow } from './light.js';
import { nukeScar, scarTree } from './decals.js';
import { mapObjs } from './terrain.js';
import { bigSfx } from './audio.js';
import { musicDuck } from './music.js';

/* ---------- numeri del motore ---------- */
// NUKE del motore (data.js): servono solo al disegno, il client non decide nulla.
const NK = () => NUKE || {};
export const nukeRadius = () => (NK().radius || 7) * TILE;
export const falloutRadius = () => ((NK().fallout && NK().fallout.r) || 4) * TILE;
const falloutTime = () => (NK().fallout && NK().fallout.time) || 60;
const fallTime = () => NK().fall || 4;

/* ---------- stato ---------- */
const blasts = [], drops = [], zones = [];
const st = { booms: 0, drops: 0, trees: 0, lastPhase: '' };
export function resetNuke() { blasts.length = 0; drops.length = 0; zones.length = 0; st.booms = st.drops = st.trees = 0; st.lastPhase = ''; }
const near = (a, x, y) => Math.hypot(a.x - x, a.y - y) < TILE * 2;
// Dopo un caricamento: bombe in caduta e zone radioattive dallo stato del motore (S.nukes: {state 'fall' | 'zone',
// owner, x, y, t, r}; t = secondo di gioco dell'esplosione o della fine della zona).
export function syncNukes() {
  if (!S || !Array.isArray(S.nukes)) return;
  for (const n of S.nukes) {
    if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.t)) continue;
    if (n.state === 'fall') {
      if (!drops.some(d => near(d, n.x, n.y))) drops.push({ x: n.x, y: n.y, owner: n.owner, t0: n.t - fallTime(), at: n.t, a: Math.random() * 7 });
    } else if (n.state === 'zone') {
      if (!zones.some(z => near(z, n.x, n.y))) zones.push({ x: n.x, y: n.y, owner: n.owner, t0: n.t - falloutTime(), until: n.t, ph: Math.random() * 7 });
    }
  }
}

/* ---------- eventi ---------- */
// Evento «nuke» del motore (o dell'aggancio di prova, test: true).
export function nukeEvent(d) {
  if (!S || !d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return;
  if (d.state === 'drop') {
    if (drops.some(x => near(x, d.x, d.y))) return;
    drops.push({ x: d.x, y: d.y, owner: d.owner, t0: S.time, at: Number.isFinite(d.impact) ? d.impact : S.time + fallTime(), a: Math.random() * 7, test: !!d.test });
    st.drops++;
    bigSfx('nukeFall', d.x, d.y, 0.7);
  } else if (d.state === 'boom') {
    for (let i = drops.length - 1; i >= 0; i--) if (near(drops[i], d.x, d.y)) drops.splice(i, 1);
    boom(d.x, d.y, d.owner);
  } else if (d.state === 'fallout_end') {
    for (const z of zones) if (near(z, d.x, d.y)) z.until = Math.min(z.until, S.time + 2);
  }
}
function boom(x, y, owner) {
  st.booms++;
  const R = nukeRadius(), lvl = fxq.level;
  // alberi nel raggio, dal più vicino al più lontano: cadono quando passa l'onda d'urto
  const ob = mapObjs(), trees = [];
  if (ob) for (const tr of ob.trees) { const dd = Math.hypot(tr.cx - x, tr.cy - y); if (dd < R && !tr.dead) trees.push([dd, tr]); }
  trees.sort((a, b) => a[0] - b[0]);
  const scar = nukeScar(x, y, R);
  // sbuffi del fungo con le loro fasi (fissi per esplosione: il fungo non sfarfalla)
  const rnd = () => Math.random();
  const cap = [], n = lvl === 0 ? 10 : lvl === 1 ? 14 : 20;
  for (let i = 0; i < n; i++) cap.push({ a: i / n * Math.PI * 2 + rnd() * 0.25, r: 0.85 + rnd() * 0.3, s: 0.8 + rnd() * 0.4, d: rnd() });
  blasts.push({ x, y, owner, t: 0, trees, ti: 0, scar, cap, lvl, seed: rnd() * 7, rm: reducedMotion() });
  zones.push({ x, y, owner, t0: S.time, until: S.time + falloutTime(), ph: rnd() * 7 });
  // suono, musica, scossa
  const d = Math.hypot(x - (cam.x + view.cw / cam.z / 2), y - (cam.y + view.ch / cam.z / 2));
  setTimeout(() => { bigSfx('nukeBoom', x, y, 1); bigSfx('nukeRumble', x, y, 0.9); }, Math.min(600, d / 2.5));
  musicDuck(0.85, 7);
  if (shakeAllowed()) fxs.shake = Math.max(fxs.shake, 16 * Math.max(0.35, 1 - d / 2400));
  // detriti e fiamme subito, nei livelli che li hanno
  const q = dens();
  for (let i = 0, m = Math.round(46 * q); i < m; i++) { const a = rnd() * 7, v = 60 + rnd() * 220; addP('debris', x + Math.cos(a) * 20, y + Math.sin(a) * 20, Math.cos(a) * v, Math.sin(a) * v, 1.6 + rnd(), 1.8 + rnd() * 2.6, 90 + rnd() * 160); }
  for (let i = 0, m = Math.round(30 * q); i < m; i++) { const a = rnd() * 7, v = 40 + rnd() * 160; addP('fire', x, y, Math.cos(a) * v, Math.sin(a) * v, 0.6 + rnd() * 0.6, 4 + rnd() * 6); }
}

/* ---------- avanzamento ---------- */
// Raggio del fronte dell'onda d'urto a t secondi: corre veloce e rallenta, fino a quasi il doppio del raggio del danno.
const SHOCK_T = 2.4;
const frontAt = t => nukeRadius() * 1.9 * (1 - Math.pow(1 - Math.min(1, t / SHOCK_T), 2.2));
const LIFE = 19;
export function updNuke(dt) {
  if (!S) return;
  const rm = reducedMotion(), q = dens(), lvl = fxq.level;
  let j = 0;
  for (const b of blasts) {
    const t0 = b.t; b.t += dt; if (b.t > LIFE) continue;
    blasts[j++] = b;
    const t = b.t, R = nukeRadius(), fr = frontAt(t);
    // alberi abbattuti al passaggio del fronte, sostituiti da tronchi bruciati
    while (b.ti < b.trees.length && b.trees[b.ti][0] <= fr) { const tr = b.trees[b.ti++][1]; if (!tr.dead) { tr.dead = true; st.trees++; scarTree(b.scar, tr); } }
    // scossa che continua mentre passa l'onda
    if (t < 3 && shakeAllowed()) fxs.shake = Math.max(fxs.shake, 5 * (1 - t / 3));
    const vis = nearView(b.x, b.y, R * 2.4);
    if (!vis) continue;
    // polvere sollevata dal fronte che corre sul terreno
    if (t < SHOCK_T && lvl > 0) for (let i = 0, m = Math.round(dt * 160 * q); i < m; i++) {
      const a = Math.random() * 7, r = fr * (0.92 + Math.random() * 0.08), v = 50 + Math.random() * 60;
      addP('dust', b.x + Math.cos(a) * r, b.y + Math.sin(a) * r * 0.9, Math.cos(a) * v, Math.sin(a) * v * 0.9, 1.4 + Math.random(), 7 + Math.random() * 6);
    }
    // incendi sparsi nell'area per una decina di secondi, con il fumo
    if (t < 10) for (let i = 0, m = Math.round(dt * (lvl === 0 ? 8 : 22) * q * (1 - t / 10) + Math.random()); i < m; i++) {
      const a = Math.random() * 7, r = Math.sqrt(Math.random()) * R * 0.8, px = b.x + Math.cos(a) * r, py = b.y + Math.sin(a) * r;
      addP('fire', px, py, (Math.random() - 0.5) * 10, -10 - Math.random() * 14, 0.6, 2.4 + Math.random() * 2);
      if (Math.random() < 0.5) addP('dsmoke', px, py, (Math.random() - 0.5) * 8, -16 - Math.random() * 10, 3 + Math.random(), 5 + Math.random() * 4);
    }
    // cenere che ricade (non in minima né con «riduci movimento» se già in tanti)
    if (t > 2.5 && t < 16 && lvl > 0 && !(rm && fxs.parts.length > 200)) for (let i = 0, m = Math.round(dt * 30 * q + Math.random() * 0.6); i < m; i++) {
      const a = Math.random() * 7, r = Math.sqrt(Math.random()) * R * 1.5, drift = WIND.x * t * 0.6;
      addP('ash', b.x + drift + Math.cos(a) * r, b.y + Math.sin(a) * r, WIND.x * 0.5 + (Math.random() - 0.5) * 6, WIND.y * 0.5 + (Math.random() - 0.5) * 4, 4 + Math.random() * 3, 1 + Math.random() * 0.8, -(14 + Math.random() * 12));
    }
    if (t0 < 0.05 && t >= 0.05 && lvl > 0) for (let i = 0, m = Math.round(26 * q); i < m; i++) {
      const a = i / m * 6.283, v = 140 + Math.random() * 60;
      addP('dust', b.x + Math.cos(a) * 30, b.y + Math.sin(a) * 27, Math.cos(a) * v, Math.sin(a) * v * 0.9, 1.8, 9 + Math.random() * 5);
    }
  }
  blasts.length = j;
  // bombe in caduta: quelle di prova esplodono da sole; quelle del motore aspettano l'evento (poi si tolgono)
  j = 0;
  for (const d of drops) {
    if (S.time >= d.at) { if (d.test) { boom(d.x, d.y, d.owner); continue; } if (S.time > d.at + 1.5) continue; }
    drops[j++] = d;
  }
  drops.length = j;
  j = 0; for (const z of zones) if (S.time < z.until && S.time >= z.t0 - 1) zones[j++] = z; zones.length = j;
}
// Fronti dell'onda per gli alberi vivi (atmos.js): { x, y, r, a } (a: forza, cala man mano che si allarga).
export function nukeFronts() {
  const out = [];
  for (const b of blasts) if (b.t < SHOCK_T + 0.6 && !b.rm) out.push({ x: b.x, y: b.y, r: frontAt(b.t), a: Math.max(0, 1 - b.t / (SHOCK_T + 0.6)) });
  return out;
}

/* ---------- materiali ---------- */
// Sbuffo con volume (tre grumi, chiaro verso il sole) di un colore; cache per colore.
const puffs = new Map();
function puff(rgb) {
  let c = puffs.get(rgb); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), col = rgb.split(',').map(Number);
  for (const [x, y, r, f] of [[26, 34, 18, 0.9], [38, 32, 16, 0.85], [32, 24, 17, 1]]) {
    const gr = g.createRadialGradient(x - 6, y - 7, 2, x, y, r);
    gr.addColorStop(0, `rgba(${col.map(v => Math.min(255, v * 1.35 * f) | 0)},0.97)`); gr.addColorStop(0.6, `rgba(${col.map(v => v * f | 0)},0.85)`); gr.addColorStop(1, `rgba(${col.map(v => v * 0.6 | 0)},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  puffs.set(rgb, c); return c;
}
const pf = (g, img, x, y, r, a) => { if (a <= 0.01 || r <= 0) return; g.globalAlpha = a > 1 ? 1 : a; g.drawImage(img, x - r, y - r, r * 2, r * 2); };
const HOT = makeGlow([[0, 'rgba(255,255,240,1)'], [0.3, 'rgba(255,230,150,0.95)'], [0.65, 'rgba(255,140,50,0.6)'], [1, 'rgba(220,70,20,0)']], 128);
const RADG = makeGlow([[0, 'rgba(170,240,90,0.34)'], [0.55, 'rgba(140,220,70,0.26)'], [0.9, 'rgba(120,200,60,0.12)'], [1, 'rgba(110,190,60,0)']], 128);
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
// Colore della palla di fuoco nel tempo: bianco, giallo, arancio, rosso, bruno.
const FBC = [[0, [255, 255, 246]], [0.3, [255, 238, 160]], [0.9, [255, 160, 60]], [2.2, [214, 72, 34]], [4, [96, 40, 28]]];
function fbColor(t) {
  for (let i = 1; i < FBC.length; i++) if (t < FBC[i][0]) return mix(FBC[i - 1][1], FBC[i][1], (t - FBC[i - 1][0]) / (FBC[i][0] - FBC[i - 1][0]));
  return FBC[FBC.length - 1][1];
}
const ease = (x, p = 2.2) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), p);
// Geometria del fungo al tempo t: altezza della colonna, raggio del cappello, larghezza della colonna, deriva, opacità.
function mushGeo(b) {
  const t = b.t, u = b.rm ? Math.min(1, 0.6 + t / 6) : ease((t - 0.25) / 9, 2.4);
  const H = 250 * u, capR = 36 + 118 * u, w = 20 + 24 * u, bend = WIND.x * t * 0.55;
  const a = t < 11 ? 1 : Math.max(0, 1 - (t - 11) / (LIFE - 11));
  return { u, H, capR, w, bend, a, hot: Math.max(0, 1 - t / 6) };
}

/* ---------- disegno: a terra ---------- */
// Sotto i mezzi: alone della zona radioattiva, terreno illuminato dalla palla di fuoco, onda d'urto, ombra del fungo.
export function drawNukeGround(g, inView, t, rm) {
  if (!zones.length && !blasts.length) return;
  const FR = falloutRadius();
  for (const z of zones) {
    if (!inView(z.x, z.y, FR * 1.3)) continue;
    const age = S.time - z.t0, left = z.until - S.time, a = Math.min(1, Math.max(0, age - 0.8) / 1.5) * Math.min(1, left / 4);
    const pu = rm ? 0.85 : 0.72 + 0.28 * Math.sin(t * 2.4 + z.ph);
    glow(g, z.x, z.y, FR * 1.12, a * pu, RADG);
  }
  for (const b of blasts) {
    const R = nukeRadius();
    if (!inView(b.x, b.y, R * 2.6)) continue;
    const bt = b.t;
    // il terreno attorno si illumina (fusione additiva), poi resta il bagliore degli incendi
    g.globalCompositeOperation = 'lighter';
    const L = bt < 0.35 ? 1 : Math.exp(-(bt - 0.35) / 1.4);
    // nei livelli bassi un solo alone più piccolo (riempire mezzo schermo in fusione additiva costa)
    if (fxq.level >= 2) glow(g, b.x, b.y, R * 2.6, L * 0.9, GLOW_W);
    else if (L > 0.05) glow(g, b.x, b.y, R * 1.9, L * 0.7, GLOW_W);
    glow(g, b.x, b.y, R * 1.3, Math.min(1, L * 1.4) + 0.25 * Math.max(0, 1 - bt / 9), GLOW);
    g.globalCompositeOperation = 'source-over';
    // onda d'urto: anello chiaro sottile davanti, anello di polvere spesso dietro
    if (bt < SHOCK_T + 0.6) {
      const fr = frontAt(bt), p = Math.min(1, bt / (SHOCK_T + 0.6)), k = 1 - p;
      g.strokeStyle = `rgba(150,128,92,${(0.45 * k).toFixed(3)})`; g.lineWidth = 10 + 34 * k; g.beginPath(); g.ellipse(b.x, b.y, Math.max(1, fr * 0.93), Math.max(1, fr * 0.84), 0, 0, 7); g.stroke();
      g.strokeStyle = `rgba(255,250,232,${(0.75 * k).toFixed(3)})`; g.lineWidth = 2 + 5 * k; g.beginPath(); g.ellipse(b.x, b.y, Math.max(1, fr), Math.max(1, fr * 0.9), 0, 0, 7); g.stroke();
      if (b.lvl >= 2) { g.strokeStyle = `rgba(255,255,255,${(0.25 * k).toFixed(3)})`; g.lineWidth = 16 * k + 2; g.stroke(); }
    }
    // ombra del fungo: cappello e colonna, spostati dal sole di quanto sono alti
    const m = mushGeo(b);
    if (m.H > 10 && m.a > 0.02) {
      const sx = SUN.sx * m.H * 0.9, sy = SUN.sy * m.H * 0.9;
      // l'ombra arriva quando il fungo si è alzato (prima c'è solo la luce della palla di fuoco)
      g.globalAlpha = 0.26 * m.a * Math.min(1, Math.max(0, (bt - 2) / 2.5)); g.fillStyle = '#000';
      g.beginPath(); g.ellipse(b.x + sx + m.bend, b.y + sy, m.capR * 1.05, m.capR * 0.9, 0, 0, 7); g.fill();
      g.lineCap = 'round'; g.strokeStyle = '#000'; g.lineWidth = m.w * 1.6; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + sx * 0.92 + m.bend * 0.8, b.y + sy * 0.92); g.stroke(); g.lineCap = 'butt';
      g.globalAlpha = 1;
    }
  }
}

/* ---------- disegno: in aria (sopra tutto) ---------- */
// colori del fumo del fungo: di giorno bruno chiaro; di notte scuro (lo illumina solo il fuoco sotto)
const SM_DAY = { SMOKE: '116,98,84', SMOKE_L: '160,140,118', SMOKE_D: '64,54,48', COND: '226,230,232' };
const SM_NIGHT = { SMOKE: '66,58,58', SMOKE_L: '98,86,82', SMOKE_D: '38,34,36', COND: '128,136,152' };
// Palla di fuoco, fungo, anello di condensazione; bombe che cadono con il conto alla rovescia; bordo della zona
// radioattiva con i simboli di pericolo. Dopo la nebbia di guerra: un'atomica si vede da tutta la mappa.
export function drawNukeAir(g, inView, t, rm, tf) {
  const FR = falloutRadius(), R = nukeRadius(), { SMOKE, SMOKE_L, SMOKE_D, COND } = S.night ? SM_NIGHT : SM_DAY;
  for (const z of zones) {
    if (!inView(z.x, z.y, FR + 20)) continue;
    const age = S.time - z.t0, left = z.until - S.time, a = Math.min(1, Math.max(0, age - 0.8) / 1.5) * Math.min(1, left / 4);
    if (a <= 0.02) continue;
    g.globalAlpha = 0.7 * a; g.strokeStyle = '#c4ef62'; g.lineWidth = 1.6; g.setLineDash([9, 6]); g.lineDashOffset = rm ? 0 : -t * 8;
    g.beginPath(); g.arc(z.x, z.y, FR, 0, 7); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2 + 0.26; hazard(g, z.x + Math.cos(an) * FR, z.y + Math.sin(an) * FR, 7.5, a); }
    g.globalAlpha = 1;
  }
  for (const d of drops) drawDrop(g, d, inView, t, rm, tf);
  for (const b of blasts) {
    if (!inView(b.x, b.y - 260, R * 2.2)) continue;
    const m = mushGeo(b), lvl = b.lvl, bt = b.t;
    const top = { x: b.x + m.bend, y: b.y - m.H };
    // colonna: sbuffi dalla base alla cima, piegati dal vento
    const ns = lvl === 0 ? 6 : 10;
    if (m.H > 6) for (let i = 0; i < ns; i++) {
      const u = i / ns, x = b.x + m.bend * u * u, y = b.y - m.H * u, r = m.w * (1.35 - 0.45 * u) * (1 + 0.08 * Math.sin(bt * 1.3 + i));
      pf(g, puff(i % 2 ? SMOKE : SMOKE_L), x, y, r, m.a * 0.95 * Math.min(1, Math.max(0, (bt - 0.4) / 1.4)));
    }
    // anello di condensazione attorno alla colonna, a metà altezza: compare e svanisce
    const cq = (bt - 1.2) / 4.5;
    if (cq > 0 && cq < 1 && !b.rm) {
      const rc = 44 + 120 * ease(cq), ca = Math.sin(cq * Math.PI) * 0.75 * m.a, cy = b.y - m.H * 0.5, cx = b.x + m.bend * 0.25, nc = fxq.level <= 1 ? 8 : 16;
      for (let i = 0; i < nc; i++) { const an = i / nc * Math.PI * 2; pf(g, puff(COND), cx + Math.cos(an) * rc, cy + Math.sin(an) * rc * 0.3, 9 + rc * 0.09, ca); }
    }
    // cappello: un anello di sbuffi che si arrotola (gli sbuffi davanti scendono, quelli dietro salgono), cupola sopra
    if (m.H > 30) {
      const ca = m.a * Math.min(1, Math.max(0, (bt - 0.8) / 2.2));
      const roll = b.rm ? 0 : bt * 0.55, list = [];
      for (const p of b.cap) {
        const an = p.a + (b.rm ? 0 : bt * 0.05), cx = top.x + Math.cos(an) * m.capR * 0.78 * p.r, cy = top.y + Math.sin(an) * m.capR * 0.34 * p.r, dz = Math.sin(an + roll + p.d * 3) * m.capR * 0.12;
        list.push([cy, cx, cy + dz, m.capR * 0.42 * p.s, Math.cos(an) * -SUN.sx + Math.sin(an) * -SUN.sy]);
      }
      list.sort((a, b2) => a[0] - b2[0]);
      for (const [, x, y, r, lit] of list) pf(g, puff(lit > 0.3 ? SMOKE_L : lit < -0.3 ? SMOKE_D : SMOKE), x, y, r, ca);
      const nd = lvl === 0 ? 3 : 6;
      for (let i = 0; i < nd; i++) { const an = i / nd * Math.PI * 2 + b.seed; pf(g, puff(i % 3 ? SMOKE_L : SMOKE), top.x + Math.cos(an) * m.capR * 0.3, top.y - m.capR * 0.22 + Math.sin(an) * m.capR * 0.12, m.capR * 0.45, ca); }
      // il cuore del cappello brucia ancora per qualche secondo
      if (m.hot > 0.02) { g.globalCompositeOperation = 'lighter'; glow(g, top.x, top.y, m.capR * 0.95, m.hot * 0.9 * ca, FB); glow(g, b.x + m.bend * 0.2, b.y - m.H * 0.3, m.w * 2.4, m.hot * 0.7, FB2); g.globalCompositeOperation = 'source-over'; }
    }
    // palla di fuoco: si espande, sale con il fungo, passa dal bianco all'arancio al rosso e si spegne nel bruno
    if (bt < 5.5) {
      const fr = 86 * ease(bt / 0.7, 3) * (1 + 0.15 * Math.min(1, bt / 3)), c = fbColor(bt), fa = bt < 4 ? 1 : 1 - (bt - 4) / 1.5;
      const fx = top.x, fy = b.y - m.H * 0.98, nl = fxq.level <= 1 ? 5 : 10;
      const grad = (x, y, r, al) => {
        const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.05, x, y, r);
        gr.addColorStop(0, `rgba(${mix(c, [255, 255, 250], 0.5)},${al})`); gr.addColorStop(0.55, `rgba(${c},${al})`); gr.addColorStop(1, `rgba(${mix(c, [60, 30, 20], 0.5)},0)`);
        g.globalAlpha = 1; g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      };
      if (fr > 2) {
        for (let i = 0; i < nl; i++) { const an = i / nl * Math.PI * 2 + b.seed + (b.rm ? 0 : bt * 0.4); grad(fx + Math.cos(an) * fr * 0.62, fy + Math.sin(an) * fr * 0.5, fr * 0.5, fa * 0.95); }
        grad(fx, fy, fr, fa);
        g.globalCompositeOperation = 'lighter';
        glow(g, fx, fy, fr * (fxq.level <= 1 ? 1.7 : 2.2), fa * m.hot * 1.1, HOT);
        if (bt < 1) glow(g, fx, fy, fr * 1.4, (1 - bt), GLOW_W);
        g.globalCompositeOperation = 'source-over';
      }
    }
    g.globalAlpha = 1;
  }
}
// Simbolo di pericolo: disco giallo con il bordo scuro e i tre settori neri.
function hazard(g, x, y, r, a) {
  g.globalAlpha = a; g.fillStyle = '#f2d23a'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.strokeStyle = '#1b1a14'; g.lineWidth = r * 0.14; g.stroke();
  g.fillStyle = '#1b1a14';
  for (const c of [-90, 30, 150]) {
    const a0 = (c - 30) * Math.PI / 180, a1 = (c + 30) * Math.PI / 180;
    g.beginPath(); g.arc(x, y, r * 0.78, a0, a1); g.arc(x, y, r * 0.26, a1, a0, true); g.closePath(); g.fill();
  }
  g.beginPath(); g.arc(x, y, r * 0.15, 0, 7); g.fill();
}
// Bomba che cade: cerchio rosso del raggio che lampeggia, mirino, conto alla rovescia sopra il punto, la bomba che
// scende (più piccola man mano) con l'ombra che la raggiunge.
function drawDrop(g, d, inView, t, rm, tf) {
  const R = nukeRadius(), left = Math.max(0, d.at - S.time), fall = Math.max(0.1, d.at - d.t0), q = 1 - left / fall;
  if (!inView(d.x, d.y, R + 40)) return;
  const pu = rm ? 0.7 : 0.5 + 0.5 * Math.abs(Math.sin(t * Math.PI * 2));
  g.fillStyle = `rgba(224,60,40,${(0.06 + 0.08 * pu).toFixed(3)})`; g.beginPath(); g.arc(d.x, d.y, R, 0, 7); g.fill();
  g.strokeStyle = `rgba(255,90,72,${(0.45 + 0.5 * pu).toFixed(3)})`; g.lineWidth = 3; g.beginPath(); g.arc(d.x, d.y, R, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(255,120,100,0.5)'; g.lineWidth = 1.2; g.setLineDash([6, 6]); g.beginPath(); g.arc(d.x, d.y, falloutRadius(), 0, 7); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(255,200,190,0.8)'; g.lineWidth = 1.4; g.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(d.x + dx * 10, d.y + dy * 10); g.lineTo(d.x + dx * 26, d.y + dy * 26); }
  g.stroke();
  // la bomba: ombra che si stringe verso il punto, corpo con le alette, sempre più piccola
  const z = 110 * Math.pow(1 - q, 1.3), s = 1 + z / 120;
  g.fillStyle = `rgba(0,0,0,${(0.2 + 0.25 * q).toFixed(3)})`; g.beginPath(); g.ellipse(d.x + SUN.sx * z, d.y + SUN.sy * z, 5, 3, d.a, 0, 7); g.fill();
  g.save(); g.translate(d.x, d.y); g.rotate(d.a + (rm ? 0 : t * 0.6)); g.scale(s, s);
  g.fillStyle = '#4a4d3c'; g.beginPath(); g.ellipse(0, 0, 6, 2.6, 0, 0, 7); g.fill();
  g.fillStyle = '#d8b440'; g.fillRect(1.5, -2.4, 1, 4.8);
  g.fillStyle = '#2a2b22'; g.beginPath(); g.moveTo(-5, 0); g.lineTo(-8.5, -3.2); g.lineTo(-8.5, 3.2); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-3, -1.8, 6, 0.7);
  g.restore();
  // conto alla rovescia in grande, sullo schermo sopra il punto d'impatto
  const n = Math.max(1, Math.ceil(left)), fr = left - Math.floor(left), sc = rm ? 1 : 1 + 0.35 * Math.max(0, fr - 0.65) / 0.35;
  const sx = d.x * tf[0] + tf[1], sy = d.y * tf[0] + tf[2], dpr = view.dpr;
  g.save(); g.setTransform(dpr * sc, 0, 0, dpr * sc, sx, sy - 6 * dpr);
  g.font = '700 54px "Stardos Stencil", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(14,10,8,0.85)'; g.strokeText(String(n), 0, 0);
  g.fillStyle = d.owner === P ? '#ffd27a' : '#ff6a54'; g.fillText(String(n), 0, 0);
  g.restore(); tfHome(g, tf);
}
const tfHome = (g, tf) => g.setTransform(tf[0], 0, 0, tf[0], tf[1], tf[2]);

/* ---------- lampo e luce ---------- */
// Lampo a tutto schermo: bianco pieno che si spegne in ~0,6 s, poi un velo caldo che dura qualche secondo. Niente con
// «riduci movimento»; attenuato in minima.
export function nukeFlash() {
  let a = 0;
  for (const b of blasts) if (b.t < 0.6) a = Math.max(a, Math.pow(1 - b.t / 0.6, 1.5));
  return a;
}
export function drawNukeFlash(g, w, h) {
  if (!blasts.length || reducedMotion()) return;
  const k = fxq.level === 0 ? 0.35 : 1, a = nukeFlash() * k;
  let warm = 0; for (const b of blasts) if (b.t < 3.5) warm = Math.max(warm, 0.22 * (1 - b.t / 3.5));
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (warm > 0.005) { g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,190,120,${(warm * k).toFixed(3)})`; g.fillRect(0, 0, w, h); }
  g.globalCompositeOperation = 'source-over';
  if (a > 0.005) { g.fillStyle = `rgba(255,255,250,${Math.min(1, a).toFixed(3)})`; g.fillRect(0, 0, w, h); }
}
// Per la tela della luce di notte: intensità del lampo (rischiara tutta la mappa) e luci [x, y, raggio, intensità].
export function nukeLight() {
  let a = 0;
  for (const b of blasts) a = Math.max(a, b.t < 0.5 ? 1 : Math.exp(-(b.t - 0.5) / 1.8));
  return a > 0.01 ? a : 0;
}
export function nukeLights() {
  const out = [], R = nukeRadius();
  for (const b of blasts) {
    const m = mushGeo(b);
    if (b.t < 8) out.push([b.x + m.bend, b.y - m.H, R * 3, Math.min(1, 1.6 - b.t / 5)]);
    if (b.t < 12) out.push([b.x, b.y, R * 1.6, 0.8 * (1 - b.t / 12)]);
  }
  for (const d of drops) out.push([d.x, d.y, R * 0.9, 0.35]);
  return out;
}

/* ---------- mirino dell'ordine «Sgancia» ---------- */
// Che cosa del giocatore sta nel raggio del punto (x, y): edifici (centro dentro il raggio o sovrapposti) e mezzi.
export function aimInfo(x, y) {
  const R = nukeRadius(), structs = [];
  let units = 0;
  if (S) for (const e of S.ents) {
    if (e.dead || e.owner !== P) continue;
    if (e.kind === 'struct') {
      const cx = Math.max(e.tx * TILE, Math.min(x, (e.tx + e.w) * TILE)), cy = Math.max(e.ty * TILE, Math.min(y, (e.ty + e.h) * TILE));
      if (Math.hypot(cx - x, cy - y) < R) structs.push(e);
    } else if (!e.bomber && Math.hypot(e.x - x, e.y - y) < R) units++;
  }
  return { structs, units, mine: structs.length > 0 };
}
// Cerchio del raggio del danno e dell'area radioattiva sul punto scelto: ambra, rosso se dentro ci sono tuoi edifici
// (con i loro angoli evidenziati e la scritta «Colpirai anche i tuoi»).
export function drawNukeAim(g, x, y, t, rm, label) {
  const R = nukeRadius(), FR = falloutRadius(), info = aimInfo(x, y), bad = info.mine;
  const c = bad ? '255,92,72' : '240,194,122', pu = rm ? 0.8 : 0.7 + 0.3 * Math.sin(t * 4);
  g.fillStyle = `rgba(${c},0.08)`; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(8,8,6,0.55)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, R, 0, 7); g.stroke();
  g.strokeStyle = `rgba(${c},${pu.toFixed(2)})`; g.lineWidth = 2; g.stroke();
  g.fillStyle = 'rgba(170,230,90,0.12)'; g.beginPath(); g.arc(x, y, FR, 0, 7); g.fill();
  g.strokeStyle = 'rgba(196,239,98,0.85)'; g.lineWidth = 1.4; g.setLineDash([7, 5]); g.lineDashOffset = rm ? 0 : -t * 10; g.beginPath(); g.arc(x, y, FR, 0, 7); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
  g.strokeStyle = `rgba(${c},0.95)`; g.lineWidth = 1.6; g.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + dx * 8, y + dy * 8); g.lineTo(x + dx * 22, y + dy * 22); }
  g.stroke(); g.beginPath(); g.arc(x, y, 4, 0, 7); g.stroke();
  for (let i = 0; i < 3; i++) hazard(g, x + Math.cos(i * 2.09 - 1.57) * FR, y + Math.sin(i * 2.09 - 1.57) * FR, 6, 0.9);
  g.globalAlpha = 1;
  for (const s of info.structs) { g.strokeStyle = 'rgba(255,92,72,0.9)'; g.lineWidth = 1.6; g.setLineDash([4, 3]); g.strokeRect(s.tx * TILE + 1.5, s.ty * TILE + 1.5, s.w * TILE - 3, s.h * TILE - 3); g.setLineDash([]); }
  if (label && bad) {
    g.font = '600 13px "IBM Plex Sans Condensed", sans-serif'; g.textAlign = 'center';
    const txt = 'Colpirai anche i tuoi', tw = g.measureText(txt).width + 14;
    g.fillStyle = 'rgba(40,10,8,0.85)'; g.fillRect(x - tw / 2, y - R - 26, tw, 20);
    g.fillStyle = '#ffb3a6'; g.fillText(txt, x, y - R - 12); g.textAlign = 'left';
  }
  return info;
}

/* ---------- prove e stato ---------- */
// Aggancio di prova (window.__wz.nuke): fa partire l'effetto in un punto senza il motore. state 'drop' fa cadere la
// bomba con il conto alla rovescia (poi esplode da sola); 'boom' (predefinito) esplode subito.
export function nukeTest(x, y, o = {}) {
  if (!S) return null;
  const px = Number.isFinite(x) ? x : cam.x + view.cw / cam.z / 2, py = Number.isFinite(y) ? y : cam.y + view.ch / cam.z / 2;
  nukeEvent({ state: o.state || 'boom', owner: o.owner == null ? P : o.owner, x: px, y: py, t: S.time, test: true });
  return { x: px, y: py };
}
const phaseOf = t => (t < 0.6 ? 'lampo' : t < 2.6 ? 'palla di fuoco' : t < 11 ? 'fungo' : 'cenere');
export function nukeState() {
  return {
    blasts: blasts.map(b => { const m = mushGeo(b); return { x: b.x, y: b.y, t: +b.t.toFixed(2), phase: phaseOf(b.t), front: Math.round(b.t < SHOCK_T + 0.6 ? frontAt(b.t) : 0), H: Math.round(m.H), capR: Math.round(m.capR), trees: b.ti }; }),
    drops: drops.map(d => ({ x: d.x, y: d.y, owner: d.owner, left: +Math.max(0, d.at - S.time).toFixed(2) })),
    zones: zones.map(z => ({ x: z.x, y: z.y, left: +Math.max(0, z.until - S.time).toFixed(1) })),
    flash: +nukeFlash().toFixed(2), light: +nukeLight().toFixed(2), booms: st.booms, dropped: st.drops, treesDown: st.trees,
    radius: nukeRadius(), fallout: falloutRadius(),
  };
}
