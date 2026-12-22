// Disegno dei cinque superboss del Direttorio Ferreo (operazioni speciali), da zero e visti dall'alto, nello stile dei
// mezzi («Rilievo»: lamiere smussate con il filo di luce verso il sole, ombre morbide) ma enormi e più dettagliati.
// Livrea dei boss: ferro brunito, fasce rosso Direttorio, strisce di pericolo, rivetti, insegna del rombo con la barra.
//   Colosso: carro 3×3 con due cingoli larghi, quattro torrette (due cannoni pesanti, lanciarazzi, lanciafiamme).
//   Treno corazzato: locomotiva blindata e vagoni (artiglieria, contraerea, mitraglie) sui binari.
//   Leviatano: hovercraft-fortezza con gonna a dita, due eliche intubate, ponte di comando con il radar.
//   Fortezza ferrea: bastione ottagonale con cupola, quattro torri d'angolo, portellone dell'hangar; generatori a parte.
//   Avvoltoio: cannoniera volante con quattro rotori su due ali, cannoni di fiancata, coda doppia.
// Tutto nel riferimento del boss (muso verso +x, pixel del mondo alla scala 1); chi chiama sistema la trasformazione.
// Solo disegno: parti, fasi, scudo e danni sono del motore.
import { P, clamp } from '../engine/index.js';
import { PAL } from './state.js';
import { shade, localLight, drawBlob, roundRect as rr, insignia } from './vehicles.js';
import { SUN } from './look.js';
import { glow, RED, GLOW_W } from './light.js';

/* ---------- chi è chi ---------- */
export const BOSS_KEYS = ['colosso', 'treno', 'leviatano', 'fortezza', 'avvoltoio'];
// Chiave del disegno dall'id o dal nome del motore (accetta varianti: «colossus», «train», «Il Leviatano»…).
export function artKey(id, name) {
  const s = `${id || ''} ${name || ''}`.toLowerCase();
  if (/coloss/.test(s)) return 'colosso';
  if (/tren|train|binar/.test(s)) return 'treno';
  if (/levia/.test(s)) return 'leviatano';
  if (/fort|cuore|ferre/.test(s)) return 'fortezza';
  if (/avvolt|vult|ali|gunship/.test(s)) return 'avvoltoio';
  const i = BOSS_KEYS.indexOf(String(id)); return i >= 0 ? BOSS_KEYS[i] : 'colosso';
}
// Ingombro del disegno alla scala 1 (lunghezza lungo il muso, larghezza): serve a scalare sulle dimensioni del motore.
export const NOMINAL = {
  colosso: { L: 104, W: 92 }, treno: { L: 80, W: 28 }, leviatano: { L: 124, W: 96 }, fortezza: { L: 128, W: 128 }, avvoltoio: { L: 118, W: 144 },
};
// Parti di riserva (se il motore non le dà): id, tipo, posizione nel riferimento del boss.
export const DEFAULT_PARTS = {
  colosso: [{ id: 'c1', kind: 'cannon', x: 8, y: -17 }, { id: 'c2', kind: 'cannon', x: 8, y: 17 }, { id: 'rk', kind: 'rockets', x: -30, y: 0 }, { id: 'fl', kind: 'flamer', x: 40, y: 0 }],
  treno: [{ id: 'w1', kind: 'artillery' }, { id: 'w2', kind: 'aa' }, { id: 'w3', kind: 'mg' }, { id: 'w4', kind: 'artillery' }, { id: 'w5', kind: 'mg' }],
  leviatano: [{ id: 'g1', kind: 'cannon', x: 30, y: -20 }, { id: 'g2', kind: 'cannon', x: 30, y: 20 }, { id: 'm1', kind: 'artillery', x: -6, y: -30 }, { id: 'm2', kind: 'artillery', x: -6, y: 30 }],
  fortezza: [{ id: 'gen1', kind: 'gen', x: 0, y: -118 }, { id: 'gen2', kind: 'gen', x: 102, y: 59 }, { id: 'gen3', kind: 'gen', x: -102, y: 59 }],
  avvoltoio: [{ id: 'e1', kind: 'engine', x: 22, y: -56 }, { id: 'e2', kind: 'engine', x: 22, y: 56 }, { id: 'e3', kind: 'engine', x: -34, y: -50 }, { id: 'e4', kind: 'engine', x: -34, y: 50 }, { id: 'g1', kind: 'cannon', x: 6, y: -16 }, { id: 'g2', kind: 'aa', x: -14, y: 14 }],
};
// Tipo di disegno di una parte dal suo «kind» (o dall'id) del motore.
export function partClass(kind, id) {
  const s = `${kind || ''} ${id || ''}`.toLowerCase();
  if (/gen/.test(s)) return 'gen';
  if (/loco|motric|engine_?car/.test(s)) return 'loco';
  if (/rotor|engine|motor|elica|prop/.test(s)) return 'engine';
  if (/\baa\b|contr|flak|anti.?a/.test(s)) return 'aa';
  if (/art|batt|hw|obic|mort|how|mo\b/.test(s)) return 'artillery';
  if (/fl|fiam|flam/.test(s)) return 'flamer';
  if (/rk|razz|rocket|mrl|miss/.test(s)) return 'rockets';
  if (/mg|mitr|gun\b|hmg/.test(s)) return 'mg';
  if (/hull|scafo|core|nucleo|body/.test(s)) return 'hull';
  if (/cn|cann|gun|heavy|pesant/.test(s)) return 'cannon';
  return 'cannon';
}

/* ---------- livrea ---------- */
const IRON = '#4b4e4c', IRON_D = '#2b2d2c', IRON_L = '#737773', RUST = '#5a3a2c', HAZ = '#d7ab36', HAZ_D = '#1c1a18';
const col = owner => PAL[owner === P ? 0 : 1];
const facet = (ll, nx, ny) => clamp(0.55 + 0.52 * (nx * ll[0] + ny * ll[1]) + 0.35 * ll[2], 0.35, 1.4);
// Poligono smussato: ogni lato è una faccia inclinata illuminata secondo la luce, poi il piano interno.
function slab(g, pts, inset, c, ll, top) {
  const n = pts.length; let cx = 0, cy = 0; for (const [x, y] of pts) { cx += x; cy += y; } cx /= n; cy /= n;
  const inn = pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [x - dx / d * inset * 1.3, y - dy / d * inset * 1.3]; });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1], el = Math.hypot(ex, ey) || 1;
    g.fillStyle = shade(c, facet(ll, ey / el, -ex / el));
    g.beginPath(); g.moveTo(pts[i][0], pts[i][1]); g.lineTo(pts[j][0], pts[j][1]); g.lineTo(inn[j][0], inn[j][1]); g.lineTo(inn[i][0], inn[i][1]); g.closePath(); g.fill();
  }
  g.fillStyle = top || shade(c, 0.85 + 0.3 * ll[2]); g.beginPath(); inn.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
  // filo di luce sugli spigoli verso il sole
  g.strokeStyle = 'rgba(255,248,225,0.32)'; g.lineWidth = 0.6; g.beginPath();
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1], el = Math.hypot(ex, ey) || 1; if ((ey / el) * ll[0] + (-ex / el) * ll[1] > 0.2) { g.moveTo(pts[i][0], pts[i][1]); g.lineTo(pts[j][0], pts[j][1]); } }
  g.stroke();
  return inn;
}
const boxPts = (x, y, w, h, c = 0) => (c ? [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]] : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
function rivets(g, x0, y0, x1, y1, step) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
  g.fillStyle = 'rgba(20,18,16,0.55)';
  for (let i = 0; i <= n; i++) { const k = i / n; g.fillRect(x0 + (x1 - x0) * k - 0.5, y0 + (y1 - y0) * k - 0.5, 1, 1); }
  g.fillStyle = 'rgba(255,245,220,0.25)';
  for (let i = 0; i <= n; i++) { const k = i / n; g.fillRect(x0 + (x1 - x0) * k - 0.5, y0 + (y1 - y0) * k - 0.6, 0.6, 0.45); }
}
// Strisce di pericolo gialle e nere in diagonale dentro un rettangolo.
function hazard(g, x, y, w, h, step = 4) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = HAZ_D; g.fillRect(x, y, w, h); g.fillStyle = HAZ;
  for (let k = -h; k < w + h; k += step * 2) { g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + k + step, y); g.lineTo(x + k + step - h, y + h); g.lineTo(x + k - h, y + h); g.closePath(); g.fill(); }
  g.restore();
}
// Fascia rossa del Direttorio con il filo scuro.
function redBand(g, x, y, w, h, owner) { const c = col(owner); g.fillStyle = c.dark; g.fillRect(x - 0.5, y - 0.5, w + 1, h + 1); g.fillStyle = c.body; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,220,200,0.18)'; g.fillRect(x, y, w, Math.min(0.8, h)); }
function grille(g, x, y, w, h, step = 1.6) { g.fillStyle = 'rgba(12,11,9,0.65)'; for (let yy = y; yy < y + h - 0.5; yy += step) g.fillRect(x, yy, w, step * 0.45); }
// Cingolo largo: nastro scuro con le maglie che scorrono (ph in pixel percorsi), ruota motrice e tenditore.
function track(g, x0, y0, len, w, ph, lite) {
  g.fillStyle = '#1f201b'; rr(g, x0, y0, len, w, w * 0.35); g.fill();
  if (!lite) {
    const s = 3.2, off = ((ph % s) + s) % s;
    for (let x = x0 + 1 + off; x < x0 + len - 2; x += s) { g.fillStyle = '#4d4e43'; g.fillRect(x, y0 + 0.6, 2, w - 1.2); g.fillStyle = 'rgba(255,250,230,0.14)'; g.fillRect(x, y0 + 0.6, 0.5, w - 1.2); }
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x0 + 1, y0 + w / 2 - 0.6, len - 2, 1.2);
  }
  for (const [cx, r] of [[x0 + len - w * 0.45, w * 0.42], [x0 + w * 0.45, w * 0.36]]) { g.fillStyle = '#5a5a4e'; g.beginPath(); g.arc(cx, y0 + w / 2, r, 0, 7); g.fill(); g.fillStyle = '#26251f'; g.beginPath(); g.arc(cx, y0 + w / 2, r * 0.4, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(96,78,52,0.35)'; g.fillRect(x0 + 2, y0 + w - 1.2, len - 4, 1);
}
function shadowOf(g, w, h, r, sh, a = 0.5) {
  drawBlob(g, -w / 2 + sh[0], -h / 2 + sh[1], w, h, r, 4, a);
  drawBlob(g, -w / 2 - 1, -h / 2 - 1, w + 2, h + 2, r, 1.2, 0.5);
}
// Fumo di danno: la lamiera annerita sotto le zone colpite (dmg 0–1, quanto è ferito il boss).
function scorch(g, dmg, spots) {
  if (dmg < 0.15) return;
  for (let i = 0; i < spots.length; i++) {
    if (dmg < 0.15 + i * 0.17) break;
    const [x, y, r] = spots[i], gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(14,12,10,0.75)'); gr.addColorStop(0.6, 'rgba(30,24,18,0.35)'); gr.addColorStop(1, 'rgba(30,24,18,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
}

/* ---------- torrette e parti ---------- */
// Ogni parte si disegna nel suo punto, ruotata verso il bersaglio (a, relativo allo scafo); rec: rinculo in pixel;
// s: scala; dead: distrutta (resta l'anello annerito con i rottami).
function turretBase(g, r, c, ll) {
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(0.8, 1, r + 1.2, 0, 7); g.fill();
  const gr = g.createRadialGradient(-ll[0] * r * 0.4, -ll[1] * r * 0.4, r * 0.1, 0, 0, r);
  gr.addColorStop(0, shade(c, 1.25)); gr.addColorStop(0.7, shade(c, 0.95)); gr.addColorStop(1, shade(c, 0.6));
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.strokeStyle = 'rgba(15,13,11,0.6)'; g.lineWidth = 0.6; g.stroke();
}
function barrel(g, x0, len, w, rec, brake) {
  const x = x0 - rec;
  g.fillStyle = '#2a2b27'; g.fillRect(x, -w / 2, len, w);
  g.fillStyle = 'rgba(255,248,225,0.22)'; g.fillRect(x, -w / 2, len, w * 0.3);
  g.fillStyle = '#3a3b35'; g.fillRect(x, -w * 0.7, len * 0.22, w * 1.4); // manicotto
  if (brake) { g.fillStyle = '#1d1e1a'; g.fillRect(x + len - 4, -w * 0.85, 4, w * 1.7); g.fillStyle = '#4a4b44'; g.fillRect(x + len - 3, -w * 0.85, 0.8, w * 1.7); }
}
function deadPart(g, r) {
  g.fillStyle = 'rgba(10,9,8,0.8)'; g.beginPath(); g.arc(0, 0, r * 1.05, 0, 7); g.fill();
  g.strokeStyle = '#3b2a20'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, r * 0.8, 0, 7); g.stroke();
  // lamiere strappate
  g.fillStyle = '#26231f';
  for (let i = 0; i < 5; i++) { const a = i * 1.37, d = r * 0.6; g.beginPath(); g.moveTo(Math.cos(a) * d, Math.sin(a) * d); g.lineTo(Math.cos(a + 0.3) * r * 1.15, Math.sin(a + 0.3) * r * 1.15); g.lineTo(Math.cos(a + 0.5) * d * 0.9, Math.sin(a + 0.5) * d * 0.9); g.closePath(); g.fill(); }
  g.fillStyle = 'rgba(255,120,40,0.55)'; g.beginPath(); g.arc(0, 0, r * 0.25, 0, 7); g.fill();
}
export function drawPart(g, cls, o) {
  const { a = 0, rec = 0, s = 1, dead, owner = 1, ll, lite, t = 0, alive = true } = o, c = col(owner);
  g.save(); g.scale(s, s);
  if (dead) { deadPart(g, cls === 'cannon' ? 12 : cls === 'gen' ? 13 : 9); g.restore(); return; }
  if (cls === 'gen') { drawGenerator(g, t, lite, alive); g.restore(); return; }
  g.rotate(a);
  const L = localLight(a + (o.hullA || 0));
  if (cls === 'cannon') {
    // torretta pesante: scafo esagonale smussato, canna lunga con il freno di bocca, cupola del capocarro
    barrel(g, 6, 34, 4.6, rec, true);
    slab(g, [[13, -7], [13, 7], [4, 12], [-10, 11], [-13, 4], [-13, -4], [-10, -11], [4, -12]], 2.4, IRON, L);
    redBand(g, -9.5, -11, 3, 22, owner);
    g.fillStyle = shade(IRON, 1.1); g.beginPath(); g.arc(-3, -5, 3.6, 0, 7); g.fill(); g.strokeStyle = IRON_D; g.lineWidth = 0.7; g.stroke();
    if (!lite) { g.fillStyle = '#1a1a17'; g.fillRect(-5, -5.6, 4, 1.2); rivets(g, 10, -8, 10, 8, 3.2); g.fillStyle = '#20211d'; g.fillRect(-8, 5, 6, 2.6); g.fillStyle = '#d23b2a'; g.fillRect(-7.4, 5.6, 1.3, 1.3); }
  } else if (cls === 'rockets') {
    // lanciarazzi: cassone con 4×3 tubi, alette di protezione
    slab(g, boxPts(-11, -10, 22, 20, 2), 2, IRON, L);
    g.fillStyle = IRON_D; g.fillRect(-9, -8.5, 18, 17);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const x = -6.5 + i * 4.4 - rec * 0.3, y = -5.2 + j * 5.2;
      g.fillStyle = '#111'; g.beginPath(); g.arc(x + 4, y, 1.7, 0, 7); g.fill();
      g.fillStyle = (i + j + Math.floor(t * 0.5)) % 5 ? '#8a3a2c' : '#c9c2a8'; g.beginPath(); g.arc(x + 4, y, 1.05, 0, 7); g.fill();
    }
    redBand(g, -11, -10, 22, 2, owner);
  } else if (cls === 'flamer') {
    // lanciafiamme: cupola bassa, ugello con la fiammella pilota, serbatoi dietro
    g.fillStyle = '#3a2c22'; rr(g, -11, -5, 7, 10, 2); g.fill();
    g.fillStyle = '#7a3a26'; g.fillRect(-10.4, -4, 5.8, 2.2); g.fillRect(-10.4, 1.8, 5.8, 2.2);
    g.fillStyle = '#2a2b27'; g.fillRect(4 - rec, -1.6, 12, 3.2); g.fillStyle = '#4c3a2a'; g.fillRect(14 - rec, -2.2, 3, 4.4);
    turretBase(g, 7, IRON, L);
    g.fillStyle = '#ff9a3c'; g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 17); g.beginPath(); g.arc(17.5 - rec, 0, 1.2, 0, 7); g.fill(); g.globalAlpha = 1;
  } else if (cls === 'aa') {
    // contraerea quadrinata: piattaforma rotonda, quattro canne sottili, mirino
    turretBase(g, 9, IRON, L);
    for (const y of [-4.6, -1.6, 1.6, 4.6]) { g.fillStyle = '#25261f'; g.fillRect(2 - rec * (Math.abs(y) > 3 ? 1 : 0.6), y - 0.7, 17, 1.4); }
    g.fillStyle = IRON_D; rr(g, -5, -6.5, 9, 13, 2); g.fill();
    g.fillStyle = shade(c.body, 1); g.fillRect(-4, -6.5, 2, 13);
    if (!lite) { g.fillStyle = '#9fc4c9'; g.fillRect(-1, -1, 2.4, 2); g.fillStyle = '#3c3a2c'; g.fillRect(-9, -9, 4, 3); g.fillRect(-9, 6, 4, 3); }
  } else if (cls === 'mg') {
    // nido di mitragliatrici binate con lo scudo
    turretBase(g, 6.5, IRON, L);
    g.fillStyle = '#25261f'; g.fillRect(3 - rec, -2.4, 10, 1.3); g.fillRect(3 - rec, 1.1, 10, 1.3);
    g.fillStyle = IRON_L; g.beginPath(); g.arc(0, 0, 6.5, -1.1, 1.1); g.lineTo(2, 0); g.closePath(); g.fill();
  } else if (cls === 'artillery') {
    // obice o mortaio pesante: cassa larga, canna lunghissima, vanghe
    barrel(g, 5, 40, 5.6, rec, true);
    slab(g, boxPts(-12, -10, 22, 20, 4), 2.6, IRON, L);
    redBand(g, -12, -2, 22, 4, owner);
    if (!lite) { g.fillStyle = '#5b5b4c'; g.fillRect(-14, -12, 6, 3); g.fillRect(-14, 9, 6, 3); rivets(g, -9, -7, 7, -7, 3); rivets(g, -9, 7, 7, 7, 3); }
  } else if (cls === 'engine') {
    // gondola del motore (Avvoltoio): si disegna con il rotore in drawAvvoltoio
    g.fillStyle = IRON; rr(g, -8, -5, 16, 10, 4); g.fill();
  } else if (cls === 'hull') {
    // nucleo dello scafo: nessun disegno in più
  }
  g.restore();
}
// Generatore dello scudo (Fortezza): basamento quadrato, bobina ad anelli, nucleo azzurro che pulsa, cavi.
export function drawGenerator(g, t, lite, alive = true) {
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(-15, -13, 32, 32);
  slab(g, boxPts(-16, -16, 32, 32, 5), 3, '#5c5f58', localLight(0));
  hazard(g, -12, 11, 24, 3, 3);
  g.fillStyle = '#2b2d2b'; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill();
  for (let i = 0; i < 4; i++) { g.strokeStyle = i % 2 ? '#a76a3a' : '#c88a4a'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, 9.5 - i * 1.8, 0, 7); g.stroke(); }
  const p = alive ? 0.65 + 0.35 * Math.sin(t * 6) : 0;
  if (alive) {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 6); gr.addColorStop(0, `rgba(230,250,255,${p})`); gr.addColorStop(0.5, `rgba(90,190,255,${0.8 * p})`); gr.addColorStop(1, 'rgba(40,120,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill();
  }
  if (!lite) for (const [x, y] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) { g.fillStyle = '#1f201d'; g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
}

/* ---------- 1 · Il Colosso ---------- */
// B: { owner, a (angolo dello scafo nel mondo), ph (maglie), t, parts [{ cls, x, y, a, rec, dead, s }], dmg, lite,
// night }
function drawColosso(g, B) {
  const ll = localLight(B.a), owner = B.owner, lite = B.lite;
  shadowOf(g, 100, 94, 10, [SUN.sx * 9, SUN.sy * 9]);
  for (const sy of [-1, 1]) track(g, -53, sy > 0 ? 30 : -46, 106, 16, B.ph * (sy > 0 ? 1 : 1), lite);
  // parafanghi sopra i cingoli, rossi con il bordo di pericolo davanti
  for (const sy of [-1, 1]) {
    const y = sy > 0 ? 31 : -40; slab(g, boxPts(-46, y, 88, 9, 2), 1.6, IRON, ll);
    if (!lite) { hazard(g, 36, y + 1.6, 6, 5.8, 2.5); redBand(g, -30, y + 2.2, 50, 3.2, owner); }
  }
  // scafo con lo spiovente davanti
  slab(g, [[-47, -31], [32, -31], [48, -17], [48, 17], [32, 31], [-47, 31]], 3.2, IRON, ll);
  // ponte del motore dietro: griglie, scarichi
  g.fillStyle = IRON_D; g.fillRect(-44, -20, 18, 40);
  grille(g, -43, -19, 16, 38, 2);
  for (const sy of [-1, 1]) { g.fillStyle = '#1b1b18'; g.beginPath(); g.arc(-45, sy * 25, 3.4, 0, 7); g.fill(); g.fillStyle = '#6a3a22'; g.beginPath(); g.arc(-45, sy * 25, 1.8, 0, 7); g.fill(); }
  redBand(g, -24, -29, 4, 58, owner);
  if (!lite) {
    rivets(g, -46, -29.5, 31, -29.5, 4); rivets(g, -46, 29.5, 31, 29.5, 4); rivets(g, 46.5, -16, 46.5, 16, 4);
    // portelli, taniche, catene di traino, faro
    g.fillStyle = shade(IRON, 1.15); rr(g, 22, -26, 8, 6, 1.5); g.fill(); rr(g, 22, 20, 8, 6, 1.5); g.fill();
    g.fillStyle = '#4f5a3a'; for (let i = 0; i < 3; i++) { g.fillRect(-20 + i * 5, -29, 4, 3); g.fillRect(-20 + i * 5, 26, 4, 3); }
    g.strokeStyle = '#26251f'; g.lineWidth = 1; g.beginPath(); g.moveTo(44, -12); g.quadraticCurveTo(50, 0, 44, 12); g.stroke();
    g.fillStyle = '#f4ead0'; g.fillRect(46.6, -12, 1.4, 3); g.fillRect(46.6, 9, 1.4, 3);
    insignia(g, owner, 38, 0, 3.6);
  }
  scorch(g, B.dmg, [[-8, -18, 14], [12, 20, 12], [-30, 10, 13], [30, -8, 10], [-16, 4, 16]]);
  for (const p of B.parts) partAt(g, p, B);
}

/* ---------- 2 · Il Treno corazzato ---------- */
// La locomotiva è il boss; i vagoni (parti) si disegnano a parte con drawWagon, ciascuno nel suo punto dei binari.
function drawLoco(g, B) {
  const ll = localLight(B.a), owner = B.owner, lite = B.lite, c = col(owner);
  shadowOf(g, 82, 30, 4, [SUN.sx * 7, SUN.sy * 7]);
  // carrelli e ruote
  for (const x of [-26, 22]) { g.fillStyle = '#1d1d19'; g.fillRect(x - 10, -15, 20, 30); for (const xx of [-6, 6]) for (const y of [-14, 12]) { g.fillStyle = '#3e3d35'; g.fillRect(x + xx - 3, y, 6, 2); } }
  // muso blindato a cuneo con lo spazzaneve rosso
  g.fillStyle = c.body; g.beginPath(); g.moveTo(38, -14); g.lineTo(46, 0); g.lineTo(38, 14); g.closePath(); g.fill();
  hazard(g, 38, -3, 5, 6, 2);
  slab(g, [[-40, -12], [26, -12], [38, -6], [38, 6], [26, 12], [-40, 12]], 2.4, IRON, ll);
  // cofano lungo con le griglie dei radiatori e due ventole che girano
  g.fillStyle = IRON_D; g.fillRect(-14, -8, 36, 16);
  for (const x of [-4, 12]) {
    g.fillStyle = '#151513'; g.beginPath(); g.arc(x, 0, 6.4, 0, 7); g.fill();
    g.save(); g.translate(x, 0); g.rotate(B.rm ? 0 : B.t * 9);
    g.fillStyle = '#55564d'; for (let i = 0; i < 5; i++) { g.rotate(Math.PI * 2 / 5); g.beginPath(); g.moveTo(0, 0); g.lineTo(5.6, -1.6); g.lineTo(5.6, 1.6); g.closePath(); g.fill(); }
    g.restore(); g.fillStyle = '#2a2a26'; g.beginPath(); g.arc(x, 0, 1.6, 0, 7); g.fill();
  }
  // cabina dietro con le feritoie e il comignolo dello scarico
  slab(g, boxPts(-38, -11, 20, 22, 3), 2.2, shade(IRON, 1.05), ll);
  g.fillStyle = '#121414'; g.fillRect(-35, -9.6, 3, 1.2); g.fillRect(-28, -9.6, 3, 1.2); g.fillRect(-35, 8.4, 3, 1.2); g.fillRect(-28, 8.4, 3, 1.2);
  g.fillStyle = '#1b1b18'; g.beginPath(); g.arc(-17, 0, 3, 0, 7); g.fill(); g.fillStyle = '#5a3020'; g.beginPath(); g.arc(-17, 0, 1.6, 0, 7); g.fill();
  redBand(g, 24, -11.5, 3, 23, owner);
  if (!lite) { rivets(g, -39, -11, 25, -11, 4); rivets(g, -39, 11, 25, 11, 4); insignia(g, owner, -28, 0, 3.4); g.fillStyle = '#f4ead0'; g.fillRect(42, -1, 2, 2); }
  scorch(g, B.dmg, [[0, -4, 10], [-26, 4, 9], [18, 2, 8]]);
}
// Vagone (o rottame di vagone staccato): kind = classe della parte; a: angolo dell'arma relativo al vagone.
export function drawWagon(g, cls, o) {
  const { owner = 1, dead, lite, rec = 0, a = 0, t = 0, hullA = 0 } = o, ll = localLight(hullA), c = col(owner);
  shadowOf(g, 66, 30, 4, [SUN.sx * 6, SUN.sy * 6], dead ? 0.35 : 0.5);
  for (const x of [-22, 22]) { g.fillStyle = '#1d1d19'; g.fillRect(x - 9, -15, 18, 30); }
  // gancio di traino
  g.fillStyle = '#2a2a24'; g.fillRect(31, -2, 5, 4); g.fillRect(-36, -2, 5, 4);
  if (dead) {
    slab(g, boxPts(-32, -12, 64, 24, 3), 2, '#3a3431', ll, '#2a2522');
    g.fillStyle = 'rgba(10,8,6,0.75)'; g.beginPath(); g.ellipse(4, 0, 18, 9, 0.3, 0, 7); g.fill();
    g.strokeStyle = '#4a3326'; g.lineWidth = 1.2; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(-14 + i * 9, -9); g.lineTo(-10 + i * 9, 0); g.lineTo(-16 + i * 9, 9); g.stroke(); }
    g.fillStyle = 'rgba(255,110,40,0.5)'; g.beginPath(); g.arc(2, 1, 3, 0, 7); g.fill();
    return;
  }
  slab(g, boxPts(-32, -12, 64, 24, 3), 2.2, IRON, ll);
  hazard(g, -32, -12, 3, 24, 2.4); hazard(g, 29, -12, 3, 24, 2.4);
  redBand(g, -26, -12, 52, 2.2, owner); redBand(g, -26, 9.8, 52, 2.2, owner);
  if (!lite) { rivets(g, -28, -9, 28, -9, 4); rivets(g, -28, 9, 28, 9, 4); }
  g.save();
  if (cls === 'artillery') { g.fillStyle = '#6b6450'; for (let i = 0; i < 6; i++) { rr(g, -27 + i * 3.2, -8, 3, 4, 1.2); g.fill(); rr(g, -27 + i * 3.2, 4, 3, 4, 1.2); g.fill(); } g.translate(6, 0); drawPart(g, 'artillery', { a, rec, owner, lite, t, hullA }); }
  else if (cls === 'aa') { g.fillStyle = '#3c3a2c'; for (const x of [-24, -18, 18, 24]) { g.fillRect(x - 2, -8, 4, 5); g.fillRect(x - 2, 3, 4, 5); } drawPart(g, 'aa', { a, rec, owner, lite, t, hullA, s: 1.25 }); }
  else {
    // vagone delle mitraglie: casamatta con le feritoie e due nidi in cima
    slab(g, boxPts(-24, -9, 48, 18, 3), 1.8, shade(IRON, 1.08), ll);
    g.fillStyle = '#0f1010'; for (let i = 0; i < 5; i++) { g.fillRect(-20 + i * 9, -9.4, 4, 1.2); g.fillRect(-20 + i * 9, 8.2, 4, 1.2); }
    for (const x of [-12, 12]) { g.save(); g.translate(x, 0); drawPart(g, 'mg', { a, rec, owner, lite, t, hullA }); g.restore(); }
  }
  g.restore();
  void c;
}

/* ---------- 3 · Il Leviatano ---------- */
function drawLeviatano(g, B) {
  const ll = localLight(B.a), owner = B.owner, lite = B.lite, c = col(owner);
  // gonna di gomma a dita, con l'ombra e la schiuma che la circonda quando corre
  if (!B.sub) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(SUN.sx * 5, SUN.sy * 5, 64, 50, 0, 0, 7); g.fill(); }
  g.fillStyle = '#1a1b1a'; rr(g, -62, -48, 124, 96, 34); g.fill();
  if (!lite) {
    g.strokeStyle = '#2c2d2b'; g.lineWidth = 1;
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); g.beginPath(); g.moveTo(x * 56, y * 41); g.lineTo(x * 62, y * 47); g.stroke(); }
  }
  // scafo galleggiante
  slab(g, [[-52, -36], [34, -36], [54, -18], [54, 18], [34, 36], [-52, 36]], 3, IRON, ll);
  redBand(g, -50, -35, 84, 3, owner); redBand(g, -50, 32, 84, 3, owner);
  hazard(g, 46, -10, 6, 20, 2.6);
  // eliche intubate dietro: anello, pale che girano, timoni
  for (const sy of [-1, 1]) {
    const y = sy * 20;
    g.fillStyle = '#242522'; g.beginPath(); g.arc(-50, y, 15, 0, 7); g.fill();
    slab(g, boxPts(-66, y - 15, 6, 30, 1), 1, IRON_L, ll);
    g.save(); g.translate(-52, y); g.scale(0.32, 1); g.rotate(B.rm ? 0 : B.t * 26 * sy);
    if (!lite) { g.globalAlpha = 0.35; g.fillStyle = '#9aa09a'; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = '#5a5c55'; for (let i = 0; i < 3; i++) { g.rotate(Math.PI * 2 / 3); g.fillRect(-1.6, 0, 3.2, 13); }
    g.restore();
    g.fillStyle = c.body; g.fillRect(-69, y - 2, 4, 4);
  }
  // ponte di comando con i vetri e il radar che gira
  slab(g, boxPts(-30, -15, 30, 30, 5), 2.4, shade(IRON, 1.1), ll);
  g.fillStyle = '#1b2a33'; g.fillRect(-2.6, -10, 2, 20);
  g.fillStyle = 'rgba(160,210,230,0.35)'; g.fillRect(-2.4, -9, 0.8, 6);
  g.save(); g.translate(-16, 0); g.rotate(B.rm ? 0.6 : B.t * 2.2);
  g.fillStyle = '#d0cbb6'; g.fillRect(-1, -9, 2, 18); g.fillStyle = '#3a3b35'; g.fillRect(-2.2, -1.2, 4.4, 2.4);
  g.restore();
  if (!lite) {
    rivets(g, -51, -32, 33, -32, 4); rivets(g, -51, 32, 33, 32, 4);
    // scialuppe, bitte, antenne
    g.fillStyle = '#a14a2e'; rr(g, 10, -32, 14, 5, 2.4); g.fill(); rr(g, 10, 27, 14, 5, 2.4); g.fill();
    g.fillStyle = '#2a2a24'; for (const x of [-40, -36, 40, 44]) { g.fillRect(x, -30, 2, 2); g.fillRect(x, 28, 2, 2); }
    insignia(g, owner, 44, 0, 4);
  }
  scorch(g, B.dmg, [[18, -10, 14], [-40, 14, 12], [4, 22, 12], [-10, -26, 10], [30, 6, 14]]);
  for (const p of B.parts) partAt(g, p, B);
}
// Immersione (sub 0–1): sagoma scura sotto il pelo dell'acqua, bolle e mulinello che gira attorno al punto.
export function drawDive(g, k, t, rm, lite) {
  if (k <= 0) return;
  const spin = rm ? 0 : t * 1.8;
  g.save();
  g.globalAlpha = 0.45 * k; g.fillStyle = '#0a1a22'; rr(g, -62, -48, 124, 96, 34); g.fill();
  g.globalAlpha = 1;
  // mulinello: archi di schiuma che girano stringendosi
  for (let i = 0; i < (lite ? 3 : 6); i++) {
    const r = 30 + i * 11 + (rm ? 0 : ((t * 14) % 11)), a0 = spin * (1 + i * 0.12) + i * 1.1;
    g.strokeStyle = `rgba(220,236,240,${(0.5 - i * 0.07) * k})`; g.lineWidth = 2.2 - i * 0.25;
    g.beginPath(); g.arc(0, 0, r, a0, a0 + 2.2); g.stroke();
    g.beginPath(); g.arc(0, 0, r * 0.92, a0 + Math.PI, a0 + Math.PI + 1.6); g.stroke();
  }
  // bolle che salgono e scoppiano
  for (let i = 0; i < (lite ? 6 : 16); i++) {
    const ph = ((rm ? 0.5 : t * 0.9) + i * 0.137) % 1, a = i * 2.39, d = 8 + (i * 13) % 46;
    const x = Math.cos(a) * d, y = Math.sin(a) * d * 0.8, r = 1.2 + 3.4 * ph;
    g.strokeStyle = `rgba(230,245,250,${(1 - ph) * 0.8 * k})`; g.lineWidth = 0.9; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
  }
  g.restore();
}

/* ---------- 4 · La Fortezza ferrea ---------- */
function drawFortezza(g, B) {
  const ll = localLight(0), owner = B.owner, lite = B.lite, c = col(owner);
  shadowOf(g, 132, 132, 30, [SUN.sx * 14, SUN.sy * 14], 0.55);
  // bastione ottagonale in cemento con le pareti inclinate
  slab(g, boxPts(-64, -64, 128, 128, 26), 8, '#6c6a60', ll);
  // fossato di ferro e corona rossa
  const oct = r => boxPts(-r, -r, r * 2, r * 2, r * 0.42);
  slab(g, oct(50), 4, IRON, ll);
  if (!lite) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; g.save(); g.rotate(a); hazard(g, 46, -6, 4, 12, 2.6); g.restore(); }
  // portellone dell'hangar dei bombardieri: due ante che si aprono (B.hatch 0–1)
  const h = clamp(B.hatch || 0, 0, 1);
  g.fillStyle = '#0d0d0c'; g.fillRect(-40, -12, 30, 24);
  g.fillStyle = shade(IRON, 0.9); g.fillRect(-40, -12, 15 - 13 * h, 24); g.fillRect(-25 + 13 * h, -12, 15 - 13 * h, 24);
  g.strokeStyle = HAZ; g.lineWidth = 1; g.strokeRect(-40.5, -12.5, 31, 25);
  if (h > 0.05) { g.fillStyle = `rgba(255,80,50,${0.6 * h})`; g.fillRect(-38, -11, 2, 2); g.fillRect(-14, 9, 2, 2); }
  // cittadella centrale con la cupola del radar
  slab(g, oct(26), 3, shade(IRON, 1.12), ll);
  const gr = g.createRadialGradient(-6, -6, 2, 0, 0, 18); gr.addColorStop(0, '#9ea3a0'); gr.addColorStop(0.6, '#5f635f'); gr.addColorStop(1, '#2e302e');
  g.fillStyle = gr; g.beginPath(); g.arc(4, 0, 17, 0, 7); g.fill();
  g.save(); g.translate(4, 0); g.rotate(B.rm ? 0.4 : B.t * 0.8); g.fillStyle = '#2a2b27'; g.fillRect(-1, -15, 2, 30); g.fillStyle = c.body; g.fillRect(-3, -15, 6, 3); g.restore();
  redBand(g, -50, -2, 10, 4, owner); redBand(g, 40, -2, 10, 4, owner);
  if (!lite) { insignia(g, owner, 30, 30, 5); insignia(g, owner, 30, -30, 5); rivets(g, -38, -50, 38, -50, 5); rivets(g, -38, 50, 38, 50, 5); }
  // quattro torri d'angolo (decoro: i cannoni veri sono le parti, se il motore li dà)
  for (const [x, y] of [[-50, -50], [50, -50], [50, 50], [-50, 50]]) {
    g.save(); g.translate(x, y); slab(g, boxPts(-11, -11, 22, 22, 6), 2.4, shade(IRON, 1.05), ll);
    g.rotate(Math.atan2(y, x)); barrel(g, 4, 18, 3.4, 0, true); turretBase(g, 6, IRON, ll); g.restore();
  }
  scorch(g, B.dmg, [[-20, 30, 18], [30, -10, 16], [-40, -30, 14], [10, 40, 16], [-10, -10, 18]]);
  for (const p of B.parts) if (p.cls !== 'gen') partAt(g, p, B);
}
// Cupola dello scudo: velo azzurro con l'esagono che tremola, riflesso che gira, crepe (cracks 0–3) e lampi dove è
// colpita (hits: [{ x, y, k }] nel riferimento del boss). k: forza dello scudo (0 spento … 1 pieno); R raggio.
export function drawShield(g, R, o) {
  const { k = 1, cracks = 0, t = 0, rm, lite, hits = [], seed = 7, flick = 0 } = o;
  if (k <= 0.01) return;
  const fl = rm ? 1 : 1 - flick * (0.5 + 0.5 * Math.sin(t * 37)) * 0.6;
  const a = clamp((0.4 + 0.6 * k) * fl, 0, 1); // il velo si vede finché c'è, anche debole
  g.save();
  const gr = g.createRadialGradient(-R * 0.25, -R * 0.3, R * 0.1, 0, 0, R);
  gr.addColorStop(0, `rgba(160,210,255,${0.05 * a})`); gr.addColorStop(0.75, `rgba(90,170,255,${0.16 * a})`); gr.addColorStop(0.96, `rgba(150,215,255,${0.5 * a})`); gr.addColorStop(1, 'rgba(150,215,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  g.beginPath(); g.arc(0, 0, R * 0.985, 0, 7); g.clip();
  if (!lite) {
    // rete di esagoni che scorre piano
    const s = 13, off = rm ? 0 : (t * 4) % (s * 1.732);
    g.strokeStyle = `rgba(170,220,255,${0.13 * a * (0.7 + 0.3 * Math.sin(t * 3))})`; g.lineWidth = 0.7; g.beginPath();
    for (let yy = -R - s * 2; yy < R + s; yy += s * 1.5) for (let xx = -R - s * 2, j = 0; xx < R + s; xx += s * 1.732, j++) {
      const cx = xx + (Math.round((yy + R) / (s * 1.5)) % 2 ? s * 0.866 : 0) + off, cy = yy;
      for (let i = 0; i < 6; i++) { const a1 = i * Math.PI / 3 + Math.PI / 6, a2 = a1 + Math.PI / 3; if (i === 0) g.moveTo(cx + Math.cos(a1) * s * 0.58, cy + Math.sin(a1) * s * 0.58); g.lineTo(cx + Math.cos(a2) * s * 0.58, cy + Math.sin(a2) * s * 0.58); }
    }
    g.stroke();
  }
  // riflesso che gira sul bordo
  const ra = rm ? -2.2 : t * 0.7;
  g.strokeStyle = `rgba(235,248,255,${0.45 * a})`; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, R * 0.9, ra, ra + 0.9); g.stroke();
  g.strokeStyle = `rgba(235,248,255,${0.2 * a})`; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, R * 0.82, ra + 0.1, ra + 0.6); g.stroke();
  // crepe: zig-zag dal bordo verso il centro, più rami a ogni generatore perso
  let rs = seed;
  const rnd = () => { rs = (rs * 16807) % 2147483647; return (rs - 1) / 2147483646; };
  for (let c = 0; c < cracks * 3; c++) {
    const a0 = rnd() * Math.PI * 2; let x = Math.cos(a0) * R, y = Math.sin(a0) * R, ang = a0 + Math.PI;
    g.strokeStyle = `rgba(240,250,255,${0.8 * Math.max(a, 0.7)})`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y);
    const n = 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) { ang += (rnd() - 0.5) * 1.1; const l = R * (0.08 + rnd() * 0.1); x += Math.cos(ang) * l; y += Math.sin(ang) * l; g.lineTo(x, y); if (rnd() < 0.4) { const bx = x + Math.cos(ang + 0.9) * l * 0.7, by = y + Math.sin(ang + 0.9) * l * 0.7; g.lineTo(bx, by); g.moveTo(x, y); } }
    g.stroke();
  }
  g.restore();
  // lampi d'impatto sul velo
  for (const h of hits) {
    const r = 10 + (1 - h.k) * 18;
    g.strokeStyle = `rgba(200,235,255,${h.k * 0.9 * a})`; g.lineWidth = 2; g.beginPath(); g.arc(h.x, h.y, r, 0, 7); g.stroke();
    g.fillStyle = `rgba(160,220,255,${h.k * 0.3 * a})`; g.beginPath(); g.arc(h.x, h.y, r * 0.8, 0, 7); g.fill();
  }
}

/* ---------- 5 · L'Avvoltoio ---------- */
// alt: quota in pixel (l'ombra a terra la disegna drawAvvoltoioShadow).
function rotor(g, x, y, R, ph, lite, dead, sy) {
  g.save(); g.translate(x, y);
  if (dead) { g.fillStyle = '#1a1816'; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); g.strokeStyle = '#3a2a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, -2); g.lineTo(R * 0.5, 3); g.moveTo(2, 4); g.lineTo(-R * 0.4, R * 0.3); g.stroke(); g.restore(); return; }
  if (!lite) { const gr = g.createRadialGradient(0, 0, R * 0.2, 0, 0, R); gr.addColorStop(0, 'rgba(160,165,160,0.05)'); gr.addColorStop(0.85, 'rgba(170,175,170,0.22)'); gr.addColorStop(1, 'rgba(170,175,170,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill(); }
  g.rotate(ph * sy);
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    g.fillStyle = 'rgba(40,40,36,0.85)'; g.fillRect(-1.4, 2, 2.8, R - 2);
    if (!lite) { g.fillStyle = 'rgba(40,40,36,0.25)'; g.beginPath(); g.moveTo(1.4, 2); g.lineTo(R * 0.45, R - 1); g.lineTo(1.4, R - 1); g.closePath(); g.fill(); }
    g.fillStyle = HAZ; g.fillRect(-1.4, R - 3, 2.8, 2);
  }
  g.restore();
  g.fillStyle = '#2b2c28'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
}
function drawAvvoltoio(g, B) {
  const ll = localLight(B.a), owner = B.owner, lite = B.lite, c = col(owner);
  // ali alte: due coppie, con le gondole dei motori alle estremità
  for (const [x, w] of [[14, 20], [-40, 16]]) slab(g, [[x - w / 2, -60], [x + w / 2, -60], [x + w / 2 + 4, 0], [x + w / 2, 60], [x - w / 2, 60], [x - w / 2 - 2, 0]], 2.4, IRON, ll);
  redBand(g, 18, -58, 4, 116, owner);
  // fusoliera lunga con la cabina vetrata, coda doppia
  slab(g, [[-58, -9], [30, -14], [52, -8], [60, 0], [52, 8], [30, 14], [-58, 9]], 2.6, shade(IRON, 1.06), ll);
  for (const sy of [-1, 1]) { slab(g, boxPts(-62, sy * 18 - 3, 30, 6, 1), 1.2, IRON, ll); g.fillStyle = c.body; g.fillRect(-64, sy * 18 - 5, 8, 10); }
  g.fillStyle = IRON; g.fillRect(-62, -18, 4, 36);
  // cabina: vetri a nastro
  g.fillStyle = '#16222a'; g.beginPath(); g.moveTo(44, -6); g.lineTo(55, -3); g.lineTo(55, 3); g.lineTo(44, 6); g.closePath(); g.fill();
  g.fillStyle = 'rgba(170,215,235,0.4)'; g.fillRect(46, -4.4, 6, 1.2);
  hazard(g, 34, -12, 4, 24, 2.4);
  if (!lite) {
    rivets(g, -56, -8.4, 30, -13, 4); rivets(g, -56, 8.4, 30, 13, 4);
    // portelli della stiva delle bombe (si aprono durante il bombardamento)
    const bay = clamp(B.bay || 0, 0, 1);
    g.fillStyle = '#121211'; g.fillRect(-30, -6, 34, 12);
    g.fillStyle = shade(IRON, 0.85); g.fillRect(-30, -6, 34, 6 - 5 * bay); g.fillRect(-30, 0 + 5 * bay, 34, 6 - 5 * bay);
    if (bay > 0.3) { g.fillStyle = '#5a5a4c'; for (let i = 0; i < 4; i++) { rr(g, -27 + i * 8, -1.4, 6, 2.8, 1.2); g.fill(); } }
    insignia(g, owner, -46, 0, 4); insignia(g, owner, 14, -44, 4); insignia(g, owner, 14, 44, 4);
  }
  scorch(g, B.dmg, [[0, 6, 10], [-30, -4, 10], [14, -30, 9], [-40, 30, 9], [20, 30, 10]]);
  // armi (cannoni di fiancata, contraerea di coda) prima, poi i rotori sopra tutto
  for (const p of B.parts) if (p.cls !== 'engine') partAt(g, p, B);
  // quattro rotori; i motori del motore (uno per lato, o uno per rotore) li spengono dal loro lato
  const slots = [[18, -58, 1], [18, 58, -1], [-40, -56, -1], [-40, 56, 1]];
  const engs = B.parts.filter(p => p.cls === 'engine');
  slots.forEach(([x, y, sy], i) => {
    const p = engs.length >= 4 ? engs[i] : engs.find(q => Math.sign(q.y || 0) === Math.sign(y)) || engs[i], dead = p ? p.dead : false;
    g.fillStyle = dead ? '#1c1a18' : IRON_D; rr(g, x - 9, y - 5, 18, 10, 4); g.fill();
    if (!dead && !lite) { g.fillStyle = 'rgba(255,140,60,0.5)'; g.fillRect(x - 10, y - 2, 2, 4); }
    rotor(g, x, y, 24, (B.rm ? 0.3 : B.t * 21) + i, lite, dead, sy);
  });
}
export function drawAvvoltoioShadow(g, alt, a) {
  g.save(); g.translate(SUN.sx * alt, SUN.sy * alt); g.rotate(a);
  const k = clamp(0.45 - alt / 500, 0.18, 0.45);
  drawBlob(g, -60, -10, 120, 20, 8, 4, k);
  drawBlob(g, -2, -62, 26, 124, 8, 4, k * 0.9); drawBlob(g, -48, -58, 20, 116, 8, 4, k * 0.9);
  g.globalAlpha = k * 0.4; g.fillStyle = '#000';
  for (const [x, y] of [[18, -58], [18, 58], [-40, -56], [-40, 56]]) { g.beginPath(); g.arc(x, y, 24, 0, 7); g.fill(); }
  g.restore(); g.globalAlpha = 1;
}

/* ---------- parte nel suo punto ---------- */
function partAt(g, p, B) {
  if (p.cls === 'hull' || p.cls === 'engine' || p.cls === 'loco') return;
  g.save(); g.translate(p.x, p.y);
  drawPart(g, p.cls, { a: p.a || 0, rec: p.rec || 0, s: p.s || 1, dead: p.dead, owner: B.owner, lite: B.lite, t: B.t, hullA: B.a, alive: !p.dead });
  g.restore();
}

/* ---------- ingresso ---------- */
// Corpo del boss (scafo e parti) nel riferimento locale. key: chiave del disegno.
export function drawBossBody(g, key, B) {
  if (key === 'colosso') drawColosso(g, B);
  else if (key === 'treno') drawLoco(g, B);
  else if (key === 'leviatano') drawLeviatano(g, B);
  else if (key === 'fortezza') drawFortezza(g, B);
  else drawAvvoltoio(g, B);
}
// Luci rosse di posizione del boss (di notte e nella presentazione): punti nel riferimento locale [x, y, raggio].
export const RED_LIGHTS = {
  colosso: [[-47, -30, 9], [-47, 30, 9], [47, -14, 7], [47, 14, 7]],
  treno: [[45, 0, 9], [-40, -11, 6], [-40, 11, 6]],
  leviatano: [[-60, -36, 9], [-60, 36, 9], [-16, 0, 8], [52, 0, 8]],
  fortezza: [[-60, -60, 12], [60, -60, 12], [60, 60, 12], [-60, 60, 12], [4, 0, 10]],
  avvoltoio: [[14, -60, 9], [14, 60, 9], [-62, -18, 7], [-62, 18, 7], [58, 0, 6]],
};
export function drawRedLights(g, key, t, rm, k = 1) {
  const blink = rm ? 1 : 0.55 + 0.45 * Math.max(0, Math.sin(t * 4.2));
  g.globalCompositeOperation = 'lighter';
  for (const [x, y, r] of RED_LIGHTS[key] || []) { g.globalAlpha = 1; g.fillStyle = '#ff4a30'; g.beginPath(); g.arc(x, y, 1.4, 0, 7); g.fill(); glow(g, x, y, r * 1.6, blink * 0.8 * k, RED); }
  if (key === 'avvoltoio' || key === 'treno') glow(g, key === 'treno' ? 50 : 66, 0, 22, 0.5 * k, GLOW_W);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
}

/* ---------- sagome per il menu ---------- */
// Sagoma piena del boss in un riquadro w×h (cartelle delle operazioni, poligono): colore c, muso a destra.
export function drawBossIcon(g, key, w, h, c = '#e0564a') {
  const N = NOMINAL[key] || NOMINAL.colosso, wide = key === 'treno' ? 304 : N.L + 8, tall = key === 'treno' ? 34 : N.W + 8;
  const s = Math.min(w / wide, h / tall);
  g.save(); g.translate(w / 2, h / 2); g.scale(s, s); g.fillStyle = c; g.strokeStyle = c;
  if (key === 'colosso') {
    rr(g, -53, -46, 106, 16, 6); g.fill(); rr(g, -53, 30, 106, 16, 6); g.fill();
    g.beginPath(); for (const [x, y] of [[-47, -31], [32, -31], [48, -17], [48, 17], [32, 31], [-47, 31]]) g.lineTo(x, y); g.closePath(); g.fill();
    for (const y of [-17, 17]) g.fillRect(14, y - 2.3, 40, 4.6);
    g.globalCompositeOperation = 'destination-out'; for (const [x, y, r] of [[8, -17, 12.5], [8, 17, 12.5], [-30, 0, 10]]) { g.beginPath(); g.arc(x, y, r + 1.5, 0, 7); g.stroke(); }
  } else if (key === 'treno') {
    // locomotiva a destra (da 64 a 150), tre vagoni dietro con i ganci
    g.beginPath(); for (const [x, y] of [[64, -12], [142, -12], [150, 0], [142, 12], [64, 12]]) g.lineTo(x, y); g.closePath(); g.fill();
    g.beginPath(); for (let i = 0; i < 3; i++) g.rect(-6 - i * 70, -12, 64, 24); g.fill();
    g.fillRect(-150, -2, 214, 4);
  } else if (key === 'leviatano') {
    rr(g, -62, -48, 124, 96, 34); g.fill();
    for (const y of [-20, 20]) g.fillRect(30, y - 2, 38, 4);
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2.5; for (const y of [-20, 20]) { g.beginPath(); g.arc(-50, y, 12, 0, 7); g.stroke(); } g.beginPath(); g.arc(-16, 0, 9, 0, 7); g.stroke();
  } else if (key === 'fortezza') {
    g.beginPath(); for (const [x, y] of boxPts(-64, -64, 128, 128, 26)) g.lineTo(x, y); g.closePath(); g.fill();
    for (const [x, y] of [[-56, -56], [56, -56], [56, 56], [-56, 56]]) { g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 4; g.beginPath(); g.arc(4, 0, 22, 0, 7); g.stroke();
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.35; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 76, 0, 7); g.stroke();
  } else {
    for (const [x, w] of [[14, 20], [-40, 16]]) { g.beginPath(); for (const [px, py] of [[x - w / 2, -60], [x + w / 2, -60], [x + w / 2 + 4, 0], [x + w / 2, 60], [x - w / 2, 60], [x - w / 2 - 2, 0]]) g.lineTo(px, py); g.closePath(); g.fill(); }
    g.beginPath(); for (const [x, y] of [[-58, -9], [30, -14], [52, -8], [60, 0], [52, 8], [30, 14], [-58, 9]]) g.lineTo(x, y); g.closePath(); g.fill();
    g.fillRect(-64, -23, 10, 46);
    g.globalAlpha = 0.45; for (const [x, y] of [[18, -58], [18, 58], [-40, -56], [-40, 56]]) { g.beginPath(); g.arc(x, y, 22, 0, 7); g.fill(); }
  }
  g.restore();
}
export { IRON, IRON_D, HAZ };
