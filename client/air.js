// Aerei: elicotteri dei progetti con i rotori (propulsione PROPS.AIR del motore) e bombardiere strategico (mezzo con
// bomber: true). Tutto disegnato da zero, visto dall'alto.
//   Elicottero: fusoliera a goccia del colore del lato sul telaio del progetto (più grande per i telai più pesanti),
//   cabina vetrata con il riflesso, pattini, alette con i contenitori dei razzi per le armi a razzo, trave di coda con
//   lo stabilizzatore, l'arma del progetto sul muso (la stessa sagoma delle torrette), rotore principale vivo (disco
//   sfumato e pale con la scia) e rotore di coda; livree dei gradi come i mezzi di terra.
//   Bombardiere: ala a freccia scura con quattro motori ed eliche vive, deriva con la fascia del lato.
// La fusoliera si cuoce per direzione nella stessa cache delle sagome dei mezzi (vehicles.js); le parti vive si
// disegnano a ogni fotogramma. Gli aerei volano sopra tutto (render.js li disegna dopo la nebbia): quota di volo,
// leggero ondeggiamento, ombra a terra spostata dal sole in proporzione alla quota, polvere o spruzzi sotto quando
// decollano o volano bassi. Solo disegno: rotta, quota di gioco e danni sono del motore.
import { PROPS, CHASSIS, P, S, TILE, MW, MH, clamp, ftile } from '../engine/index.js';
import { PAL } from './state.js';
import { fxq } from './quality.js';
import { SUN } from './look.js';
import { bakeSprite, bucket, drawBlob, roundRect as rr, localLight, shade, liveryRoom, spriteBusy, hasSprite, turretSprite, insignia, TURRET_SC, WEAPON_REACH } from './vehicles.js';
import { flame, STYLE, drawNeon, drawSparkle, CHROME } from './livery.js';
import { addP, dens } from './effects.js';
import { isWaterAt } from './terrain.js';

/* ---------- chi vola ---------- */
// Progetto con i rotori (propulsione con air: true nel motore).
export const isAirDesign = d => !!(d && PROPS[d.p] && PROPS[d.p].air);
export const isBomber = u => !!(u && u.bomber);
export const isAir = u => !!(u && u.kind === 'unit' && (u.air || u.bomber || isAirDesign(u.d)));
// Scala dell'elicottero per telaio (Leggero 1 … Superpesante 1,8): dalla lunghezza dello scafo di terra.
const hs = d => { const C = d && CHASSIS[d.c]; return C ? C.size[0] / 15 : 1; };
const ROCKETS = new Set(['RK', 'MRL', 'AT']);
// Quota di volo in pixel del mondo (per l'ombra): elicotteri in crociera, in hovering, bombardiere.
export const ALT = { heli: 26, hover: 19, bomber: 74 };
// Raggio del rotore principale (pale), per i telai: anche per l'ingombro nelle icone.
export const rotorR = d => 13.6 * hs(d);
// Ingombro del disegno nel riferimento dell'elicottero (muso verso +x): coda, muso, mezza larghezza (rotore compreso).
export function heliExtent(d) { const k = hs(d), R = rotorR(d); return { back: Math.max(18.5 * k, R), front: Math.max(10.5 * k, R), half: R }; }
// Ingombro per relitti, scarichi e luci (unitDims).
export function airDims(u) { if (isBomber(u)) return { L: 58, W: 84 }; const k = hs(u && u.d); return { L: 28 * k, W: 10 * k }; }

/* ---------- elicottero: fusoliera ---------- */
function heliPath(g, k) {
  // goccia: muso tondo a +x, più larga dietro la cabina, si stringe verso la trave di coda
  g.beginPath(); g.moveTo(9.4 * k, 0);
  g.bezierCurveTo(9.4 * k, -3 * k, 6.5 * k, -4.4 * k, 2.5 * k, -4.4 * k);
  g.bezierCurveTo(-2 * k, -4.4 * k, -5 * k, -3.6 * k, -6.4 * k, -1.7 * k);
  g.lineTo(-6.4 * k, 1.7 * k);
  g.bezierCurveTo(-5 * k, 3.6 * k, -2 * k, 4.4 * k, 2.5 * k, 4.4 * k);
  g.bezierCurveTo(6.5 * k, 4.4 * k, 9.4 * k, 3 * k, 9.4 * k, 0); g.closePath();
}
// Elicottero rivolto verso +x, senza rotore né arma (si disegnano vivi). ll: luce locale.
function drawHeliBody(g, d, owner, ll, rank, lite) {
  const k = hs(d), col = PAL[owner], st = STYLE[owner === P ? 0 : 1], chrome = rank >= 2 && !lite;
  // pattini con le traverse (cromati dal grado di Veterano)
  g.fillStyle = chrome ? CHROME[1] : '#2b2c27';
  for (const s of [-1, 1]) rr(g, -5.4 * k, s * 4.9 * k - 0.45 * k, 13 * k, 0.9 * k, 0.4 * k), g.fill();
  g.fillRect(-3.4 * k, -4.9 * k, 0.7 * k, 9.8 * k); g.fillRect(4.4 * k, -4.9 * k, 0.7 * k, 9.8 * k);
  if (chrome) { g.fillStyle = CHROME[0]; for (const s of [-1, 1]) g.fillRect(-5 * k, s * 4.9 * k - 0.4 * k, 12 * k, 0.25 * k); }
  // alette con i piloni; per le armi a razzo i contenitori alle estremità
  const wing = d && ROCKETS.has(d.w);
  g.fillStyle = shade(col.body, 0.7); rr(g, -2.6 * k, -7.4 * k, 2.8 * k, 14.8 * k, 0.8 * k); g.fill();
  g.fillStyle = shade(col.body, 1.05 + 0.15 * ll[1] * -1); g.fillRect(-2.3 * k, -7.1 * k, 2.2 * k, 14.2 * k);
  if (wing) for (const s of [-1, 1]) {
    g.fillStyle = '#4a4b42'; rr(g, -4 * k, s * 6.6 * k - 1.3 * k, 6 * k, 2.6 * k, 1 * k); g.fill();
    g.fillStyle = '#17160f'; for (const o of [-0.55, 0.55]) { g.beginPath(); g.arc(2 * k, s * 6.6 * k + o * k, 0.45 * k, 0, 7); g.fill(); }
  }
  // trave di coda: si assottiglia; stabilizzatore e deriva in fondo
  const bg = g.createLinearGradient(0, -1.6 * k, 0, 1.6 * k);
  bg.addColorStop(0, shade(col.body, 0.8 - 0.25 * ll[1])); bg.addColorStop(0.5, shade(col.body, 1.08)); bg.addColorStop(1, shade(col.body, 0.8 + 0.25 * ll[1]));
  g.fillStyle = bg; g.beginPath(); g.moveTo(-5.5 * k, -1.6 * k); g.lineTo(-17.6 * k, -0.75 * k); g.lineTo(-17.6 * k, 0.75 * k); g.lineTo(-5.5 * k, 1.6 * k); g.closePath(); g.fill();
  g.fillStyle = shade(col.body, 0.85); rr(g, -16.4 * k, -3.6 * k, 2 * k, 7.2 * k, 0.7 * k); g.fill();
  g.fillStyle = shade(col.body, 0.6); g.fillRect(-18.4 * k, -0.4 * k, 3.6 * k, 0.8 * k);
  // fascia di riconoscimento e insegna sulla trave
  g.fillStyle = owner === P ? 'rgba(246,231,192,0.9)' : 'rgba(30,26,24,0.9)'; g.fillRect(-12.8 * k, -1.1 * k, 1.4 * k, 2.2 * k);
  // fusoliera: gradiente secondo la luce (fianco illuminato più chiaro), macchie mimetiche
  const fg = g.createLinearGradient(0, -4.4 * k, 0, 4.4 * k);
  fg.addColorStop(0, shade(col.body, 0.7 - 0.3 * ll[1])); fg.addColorStop(0.25, shade(col.body, 1.12 - 0.15 * ll[1])); fg.addColorStop(0.5, shade(col.body, 1.1));
  fg.addColorStop(0.75, shade(col.body, 1.12 + 0.15 * ll[1])); fg.addColorStop(1, shade(col.body, 0.7 + 0.3 * ll[1]));
  heliPath(g, k); g.fillStyle = fg; g.fill();
  g.save(); heliPath(g, k); g.clip();
  g.fillStyle = shade(col.body, 0.7); g.globalAlpha = 0.45; g.beginPath(); g.ellipse(-2.6 * k, -2.2 * k, 3 * k, 1.5 * k, 0.4, 0, 7); g.ellipse(1.2 * k, 2.6 * k, 2.6 * k, 1.3 * k, -0.3, 0, 7); g.fill(); g.globalAlpha = 1;
  if (rank > 0 && !lite) heliLivery(g, k, owner, ll, rank, st);
  // vano motori: griglie e scarichi
  g.fillStyle = 'rgba(16,14,10,0.6)'; for (let x = -5.2; x < -1.2; x += 0.9) g.fillRect(x * k, -1.6 * k, 0.45 * k, 3.2 * k);
  g.restore();
  g.strokeStyle = 'rgba(20,14,6,0.45)'; g.lineWidth = 0.35 * k; heliPath(g, k); g.stroke();
  for (const s of [-1, 1]) { g.fillStyle = '#26251f'; rr(g, -6.9 * k, s * 2.3 * k - 0.55 * k, 2.2 * k, 1.1 * k, 0.4 * k); g.fill(); g.fillStyle = '#7a4a2a'; g.fillRect(-6.9 * k, s * 2.3 * k - 0.3 * k, 0.4 * k, 0.6 * k); }
  // cabina vetrata in tandem, con il riflesso verso il sole e i montanti
  const cg = g.createLinearGradient(4 * k, -3 * k, 9 * k, 3 * k); cg.addColorStop(0, '#17222b'); cg.addColorStop(1, '#3a4d5a');
  g.fillStyle = cg; g.beginPath(); g.moveTo(8.9 * k, 0); g.bezierCurveTo(8.9 * k, -2.2 * k, 7 * k, -3.2 * k, 4.2 * k, -3.2 * k); g.lineTo(1.6 * k, -2.6 * k); g.lineTo(1.6 * k, 2.6 * k); g.lineTo(4.2 * k, 3.2 * k); g.bezierCurveTo(7 * k, 3.2 * k, 8.9 * k, 2.2 * k, 8.9 * k, 0); g.closePath(); g.fill();
  g.strokeStyle = shade(col.body, 0.8); g.lineWidth = 0.4 * k; g.beginPath(); g.moveTo(4.6 * k, -3.1 * k); g.lineTo(4.6 * k, 3.1 * k); g.moveTo(1.6 * k, 0); g.lineTo(8.9 * k, 0); g.stroke();
  const rx = ll[0] > 0 ? 6.6 : 3.4, ry = ll[1] > 0 ? 1.4 : -1.6;
  g.fillStyle = 'rgba(220,236,246,0.55)'; g.beginPath(); g.ellipse(rx * k, ry * k, 1.6 * k, 0.75 * k, -0.5, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect((rx - 0.4) * k, (ry - 0.2) * k, 0.6 * k, 0.4 * k);
  // insegna sul dorso, dietro la cabina; luci di posizione
  insignia(g, owner, -3.4 * k, 2.6 * k, 1.1 * k);
  g.fillStyle = '#e0473a'; g.beginPath(); g.arc(-1.3 * k, -7.2 * k, 0.45 * k, 0, 7); g.fill();
  g.fillStyle = '#58d27a'; g.beginPath(); g.arc(-1.3 * k, 7.2 * k, 0.45 * k, 0, 7); g.fill();
  if (rank >= 3) {
    // bordo dorato (cromato per il Direttorio) della fusoliera
    g.strokeStyle = st.trimLo; g.lineWidth = 0.9 * k; heliPath(g, k); g.stroke(); g.strokeStyle = st.trim; g.lineWidth = 0.45 * k; heliPath(g, k); g.stroke();
  }
  if (rank > 0 && !lite) for (const s of [-1, 1]) { g.fillStyle = '#2a2925'; g.beginPath(); g.arc(9.1 * k, s * 1.3 * k, 0.6 * k, 0, 7); g.fill(); g.fillStyle = st.fog; g.beginPath(); g.arc(9.1 * k, s * 1.3 * k, 0.42 * k, 0, 7); g.fill(); }
}
// Livrea sulla fusoliera (dentro il suo contorno): strisce da corsa, poi fiamme, poi vernice metallizzata d'oro.
function heliLivery(g, k, owner, ll, rank, st) {
  if (rank >= 3) {
    g.fillStyle = st.metal; g.fillRect(-7 * k, -5 * k, 17 * k, 10 * k);
    const mg = g.createLinearGradient(-ll[0] * 6 * k, -ll[1] * 4 * k, ll[0] * 6 * k, ll[1] * 4 * k);
    mg.addColorStop(0, 'rgba(0,0,0,0.2)'); mg.addColorStop(0.45, 'rgba(255,255,255,0)'); mg.addColorStop(0.62, 'rgba(255,255,255,0.42)'); mg.addColorStop(1, 'rgba(255,255,255,0.06)');
    g.fillStyle = mg; g.fillRect(-7 * k, -5 * k, 17 * k, 10 * k);
  }
  g.fillStyle = st.edge; g.fillRect(-7 * k, -1.55 * k, 17 * k, 3.1 * k);
  g.fillStyle = st.stripe; g.fillRect(-7 * k, -1.3 * k, 17 * k, 1.05 * k); g.fillRect(-7 * k, 0.25 * k, 17 * k, 1.05 * k);
  if (rank >= 2) {
    const pal = rank >= 3 ? st.ace : st.flame;
    for (const s of [1, -1]) {
      const gr = g.createLinearGradient(9 * k, 0, -5 * k, 0); gr.addColorStop(0, pal[0]); gr.addColorStop(0.45, pal[1]); gr.addColorStop(1, pal[2]);
      flame(g, 8 * k, 13 * k, s * 4.4 * k, s, 1.9 * k); g.fillStyle = gr; g.fill(); g.strokeStyle = rank >= 3 ? st.aceEdge : st.flameEdge; g.lineWidth = 0.4; g.stroke();
    }
  }
}
// Sagoma cotta della fusoliera per direzione (luce per una di aq direzioni), stessa cache dei mezzi.
const lvKey = (rank, lite) => (!(rank > 0) || (lite && rank < 3) ? '' : `:r${Math.min(3, rank)}${lite ? 'l' : ''}`);
function heliSprite(d, owner, ang, k, aq, night, rank, lite) {
  const b = bucket(ang, aq), L0 = lvKey(rank, lite), base = `A${d.c}${d.w}${owner}:${aq}.${b}:${k}:${night ? 1 : 0}`, key = base + L0;
  if (!hasSprite(key)) {
    if (L0 && spriteBusy() && hasSprite(base)) return heliSprite(d, owner, ang, k, aq, night, 0, lite);
    if (L0) liveryRoom(key);
  }
  const s = hs(d), ll = localLight(aq > 1 ? b / aq * Math.PI * 2 : 0), m = 1;
  return bakeSprite(key, [-18.8 * s - m, -8 * s - m, 9.8 * s + m, 8 * s + m], k, night, owner, g => drawHeliBody(g, d, owner, ll, L0 ? rank : 0, lite));
}

/* ---------- rotori ---------- */
// Disco del rotore: velatura grigia sfumata con il bordo più chiaro (le punte delle pale che girano).
const discs = new Map();
function discImg(tint) {
  let c = discs.get(tint); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
  const gr = g.createRadialGradient(48, 48, 4, 48, 48, 47);
  gr.addColorStop(0, `rgba(${tint},0.55)`); gr.addColorStop(0.25, `rgba(${tint},0.18)`); gr.addColorStop(0.82, `rgba(${tint},0.22)`); gr.addColorStop(0.95, `rgba(${tint},0.5)`); gr.addColorStop(1, `rgba(${tint},0)`);
  g.fillStyle = gr; g.beginPath(); g.arc(48, 48, 48, 0, 7); g.fill();
  discs.set(tint, c); return c;
}
// Rotore principale nel riferimento dell'elicottero: disco, pale con la scia (tre passate sempre più tenui), mozzo.
// ph: angolo delle pale; nb: numero di pale; R: raggio; tips: colore delle punte (asso) o null; lo: versione semplice.
function mainRotor(g, x, R, ph, nb, tips, lo, dark) {
  g.globalAlpha = dark ? 0.45 : 0.7; g.drawImage(discImg(dark ? '150,160,175' : '30,32,30'), x - R, -R, 2 * R, 2 * R);
  const w = Math.max(0.8, R * 0.06);
  for (let pass = lo ? 2 : 0; pass < 3; pass++) {
    const a0 = ph - (2 - pass) * 0.16;
    // pale in rotazione: velate, così sotto si legge la fusoliera
    g.globalAlpha = [0.12, 0.24, 0.58][pass] * (dark ? 0.8 : 1);
    g.fillStyle = dark ? '#8a929c' : '#1e1f1c';
    for (let i = 0; i < nb; i++) {
      const a = a0 + i * Math.PI * 2 / nb, c = Math.cos(a), s = Math.sin(a);
      g.beginPath(); g.moveTo(x - s * w * 0.5, c * w * 0.5); g.lineTo(x + c * R - s * w * 0.4, s * R + c * w * 0.4); g.lineTo(x + c * R + s * w * 0.4, s * R - c * w * 0.4); g.lineTo(x + s * w * 0.5, -c * w * 0.5); g.closePath(); g.fill();
      if (pass === 2 && tips) { g.fillStyle = tips; g.fillRect(x + c * R * 0.9 - 0.5, s * R * 0.9 - 0.5, 1, 1); g.fillStyle = dark ? '#8a929c' : '#1e1f1c'; }
    }
  }
  g.globalAlpha = 1; g.fillStyle = '#3c3d37'; g.beginPath(); g.arc(x, 0, Math.max(1.1, R * 0.1), 0, 7); g.fill();
  g.fillStyle = '#6d6e66'; g.beginPath(); g.arc(x - 0.3, -0.3, Math.max(0.5, R * 0.045), 0, 7); g.fill();
}
// Rotore di coda: di taglio, visto dall'alto è un'ellisse stretta che sfarfalla accanto alla deriva.
function tailRotor(g, k, ph, lo) {
  const x = -16.8 * k, y = 1.7 * k, r = 2.9 * k;
  g.globalAlpha = 0.35; g.fillStyle = '#2a2b27'; g.beginPath(); g.ellipse(x, y, r, 0.7 * k, 0, 0, 7); g.fill();
  if (!lo) { g.globalAlpha = 0.85; g.fillStyle = '#1b1c19'; const c = Math.cos(ph * 1.7) * r; g.fillRect(x - Math.abs(c), y - 0.25 * k, Math.max(0.4, Math.abs(c) * 2), 0.5 * k); }
  g.globalAlpha = 1;
}

/* ---------- bombardiere ---------- */
const BOMB_GREY = '#3b3f42';
// Ala a freccia (punti nel riferimento del bombardiere, muso verso +x), simmetrica.
const WING = [[7, 3], [-7, 42], [-13, 42], [-11, 3]];
const NAC = [12, 24];
function bomberPath(g) {
  // fusoliera lunga e stretta, muso arrotondato
  g.beginPath(); g.moveTo(31, 0); g.bezierCurveTo(31, -2.6, 27, -3.6, 22, -3.6); g.lineTo(-22, -3); g.lineTo(-29, -1.4); g.lineTo(-29, 1.4); g.lineTo(-22, 3); g.lineTo(22, 3.6); g.bezierCurveTo(27, 3.6, 31, 2.6, 31, 0); g.closePath();
}
function drawBomberBody(g, owner, ll) {
  const col = PAL[owner];
  // ali e piani di coda
  for (const s of [-1, 1]) {
    const wg = g.createLinearGradient(0, 0, 0, s * 42); wg.addColorStop(0, shade(BOMB_GREY, 1.02 - 0.12 * s * ll[1])); wg.addColorStop(1, shade(BOMB_GREY, 0.86 - 0.12 * s * ll[1]));
    g.fillStyle = wg; g.beginPath(); WING.forEach(([x, y], i) => (i ? g.lineTo(x, s * y) : g.moveTo(x, s * y))); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,248,230,0.16)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(7, s * 3); g.lineTo(-7, s * 42); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.35; g.beginPath(); g.moveTo(-1, s * 8); g.lineTo(-11.5, s * 34); g.moveTo(-4, s * 20); g.lineTo(-12, s * 20); g.stroke();
    // flap e alettoni più scuri sul bordo d'uscita
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.moveTo(-10.4, s * 8); g.lineTo(-12.8, s * 40); g.lineTo(-13, s * 42); g.lineTo(-10.6, s * 3.5); g.closePath(); g.fill();
    // piani di coda
    g.fillStyle = shade(BOMB_GREY, 0.95 - 0.1 * s * ll[1]); g.beginPath(); g.moveTo(-21, s * 2.4); g.lineTo(-27, s * 14); g.lineTo(-30, s * 14); g.lineTo(-28.6, s * 1.6); g.closePath(); g.fill();
    // bande del lato sulle estremità delle ali
    g.fillStyle = owner === P ? 'rgba(240,176,74,0.9)' : 'rgba(224,86,74,0.9)'; g.beginPath(); g.moveTo(-6.2, s * 38.5); g.lineTo(-7, s * 42); g.lineTo(-13, s * 42); g.lineTo(-12.7, s * 38.5); g.closePath(); g.fill();
    insignia(g, owner, -3, s * 27, 3.2);
  }
  // gondole dei motori sul bordo d'attacco
  for (const s of [-1, 1]) for (const y of NAC) {
    const x0 = 7 - (y - 3) * 14 / 39;
    g.fillStyle = shade(BOMB_GREY, 0.75); rr(g, x0 - 12, s * y - 2.4, 16, 4.8, 2); g.fill();
    g.fillStyle = shade(BOMB_GREY, 1.15); g.fillRect(x0 - 11, s * y - 1.6 - 0.4 * ll[1], 14, 1.2);
    g.fillStyle = '#141412'; g.beginPath(); g.ellipse(x0 - 12, s * y, 0.8, 1.6, 0, 0, 7); g.fill();
  }
  // fusoliera
  const fg = g.createLinearGradient(0, -3.6, 0, 3.6); fg.addColorStop(0, shade(BOMB_GREY, 0.75 - 0.25 * ll[1])); fg.addColorStop(0.5, shade(BOMB_GREY, 1.25)); fg.addColorStop(1, shade(BOMB_GREY, 0.75 + 0.25 * ll[1]));
  bomberPath(g); g.fillStyle = fg; g.fill(); g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.4; g.stroke();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.3; g.beginPath(); for (const x of [16, 6, -6, -16]) { g.moveTo(x, -3.3); g.lineTo(x, 3.3); } g.stroke();
  // deriva vista dall'alto: lama sottile con la fascia del colore del lato
  g.fillStyle = shade(BOMB_GREY, 0.7); rr(g, -31, -0.9, 13, 1.8, 0.8); g.fill();
  g.fillStyle = col.body; g.fillRect(-29, -0.9, 4, 1.8);
  // cabina vetrata nel muso e finestrini
  const cg = g.createLinearGradient(24, -2, 31, 2); cg.addColorStop(0, '#16202a'); cg.addColorStop(1, '#4a6170');
  g.fillStyle = cg; g.beginPath(); g.moveTo(30.6, 0); g.bezierCurveTo(30.6, -1.8, 28, -2.6, 24.6, -2.5); g.lineTo(24.6, 2.5); g.bezierCurveTo(28, 2.6, 30.6, 1.8, 30.6, 0); g.closePath(); g.fill();
  g.fillStyle = 'rgba(220,236,246,0.6)'; g.fillRect(ll[0] > 0 ? 28 : 25.4, ll[1] > 0 ? 0.4 : -1.4, 1.6, 0.8);
  g.fillStyle = '#e0473a'; g.beginPath(); g.arc(-12.5, -41.6, 0.6, 0, 7); g.fill(); g.fillStyle = '#58d27a'; g.beginPath(); g.arc(-12.5, 41.6, 0.6, 0, 7); g.fill();
}
function bomberSprite(owner, ang, k, aq, night) {
  const b = bucket(ang, aq), ll = localLight(aq > 1 ? b / aq * Math.PI * 2 : 0);
  return bakeSprite(`B${owner}:${aq}.${b}:${k}:${night ? 1 : 0}`, [-32, -43.5, 32, 43.5], k, night, owner, g => drawBomberBody(g, owner, ll));
}
// Ombra del bombardiere: la sagoma piena, sfumata (una per direzione cotta, lato del mondo fisso).
const shadows = new Map();
function bomberShadow(b) {
  let c = shadows.get(b); if (c) return c;
  c = document.createElement('canvas'); c.width = 72; c.height = 96; const g = c.getContext('2d');
  if ('filter' in g) g.filter = 'blur(1.6px)';
  g.translate(36, 48); g.fillStyle = '#000';
  g.beginPath(); for (const s of [-1, 1]) { WING.forEach(([x, y], i) => (i ? g.lineTo(x, s * y) : g.moveTo(x, s * y))); g.closePath(); } g.fill();
  bomberPath(g); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-21, s * 2.4); g.lineTo(-27, s * 14); g.lineTo(-30, s * 14); g.lineTo(-28.6, s * 1.6); g.closePath(); g.fill(); }
  shadows.set(b, c); return c;
}
function propellers(g, ph, lo) {
  for (const s of [-1, 1]) for (const y of NAC) {
    const x = 7 - (y - 3) * 14 / 39 + 4.4;
    g.globalAlpha = 0.3; g.fillStyle = '#9aa0a6'; g.beginPath(); g.ellipse(x, s * y, 0.9, 4.6, 0, 0, 7); g.fill();
    if (!lo) { g.globalAlpha = 0.8; g.fillStyle = '#1a1a18'; const c = Math.cos(ph + y) * 4.4; g.fillRect(x - 0.35, s * y - Math.abs(c), 0.7, Math.max(0.5, Math.abs(c) * 2)); }
    g.globalAlpha = 1; g.fillStyle = '#5a5e62'; g.beginPath(); g.arc(x, s * y, 0.8, 0, 7); g.fill();
  }
}

/* ---------- stato del volo (solo disegno) ---------- */
// Per ogni aereo: quota disegnata (0 a terra, 1 in crociera), fase delle pale, orbita del bombardiere in attesa.
const fly = new WeakMap();
const stats = { drawn: 0, shadows: 0, dust: 0, bombers: 0, maxAlt: 0 };
function stateOf(u, now, fresh) {
  let s = fly.get(u);
  if (!s) { s = { alt: fresh ? 0 : 1, ph: Math.random() * 7, orb: Math.random() * 7, ox: 0, oy: 0, t: now, dq: 0 }; fly.set(u, s); }
  return s;
}
// Sopra un aeroporto del lato (il bombardiere fermo lì sta a terra, sulla pista).
function onAirfield(u) {
  if (!S) return false;
  for (const e of S.ents) if (!e.dead && e.kind === 'struct' && e.type === 'airfield' && e.owner === u.owner && u.x >= e.tx * TILE && u.x < (e.tx + e.w) * TILE && u.y >= e.ty * TILE && u.y < (e.ty + e.h) * TILE) return true;
  return false;
}
// Assetto del volo per il fotogramma: posizione disegnata (v da anim.js), quota in pixel, angolo, ondeggiamento.
// o: { dt, ct, rm, spawnAge }
export function airPose(u, v, o) {
  const fresh = o.spawnAge < 1.5, s = stateOf(u, o.ct, fresh), bomb = isBomber(u), moving = v.spd > 6;
  // quota voluta: il bombardiere fermo sulla pista sta a terra; gli elicotteri fermi restano in hovering più bassi
  const parked = bomb && !moving && onAirfield(u);
  const tgt = parked ? 0 : bomb ? 1 : moving ? 1 : ALT.hover / ALT.heli;
  s.alt += (tgt - s.alt) * Math.min(1, o.dt * (fresh ? 1.6 : 1.2));
  let x = v.x, y = v.y, a = v.a;
  if (bomb && !moving && !parked && !o.rm) {
    // bombardiere in attesa in volo: gira largo attorno al suo punto (solo disegno: il mezzo è lì)
    s.orb += o.dt * 0.55; const R = 30 * Math.min(1, s.alt * 1.5);
    x += Math.cos(s.orb) * R; y += Math.sin(s.orb) * R * 0.9; a = s.orb + Math.PI / 2;
  }
  const bob = o.rm || bomb ? 0 : Math.sin(o.ct * 1.9 + u.id) * 0.8 + Math.sin(o.ct * 0.7 + u.id * 3) * 0.6;
  const alt = s.alt * (bomb ? ALT.bomber : ALT.heli);
  s.ph += o.dt * (bomb ? (parked ? 6 : 26) : o.rm ? 3 : 19);
  return { x, y: y + bob * 0.4, a, alt: alt + bob, s, parked, bob };
}

/* ---------- ombre a terra ---------- */
// Ombra spostata nella direzione del sole di quanto l'aereo è alto, più tenue e più morbida in alto.
export function drawAirShadow(g, u, p) {
  const dx = SUN.sx * p.alt, dy = SUN.sy * p.alt;
  stats.shadows++;
  if (isBomber(u)) {
    const img = bomberShadow(0), k = 1 - Math.min(0.45, p.alt / 180);
    g.save(); g.translate(p.x + dx, p.y + dy); g.rotate(p.a); g.globalAlpha = 0.38 * k; g.drawImage(img, -36, -48); g.restore(); g.globalAlpha = 1;
    return;
  }
  const d = u.d, k = hs(d), R = rotorR(d), al = 0.42 - Math.min(0.2, p.alt / 140);
  g.save(); g.translate(p.x + dx, p.y + dy); g.rotate(p.a);
  drawBlob(g, -6.5 * k, -4.4 * k, 16 * k, 8.8 * k, 4 * k, 1.4, al);
  drawBlob(g, -18 * k, -1 * k, 12.5 * k, 2 * k, 1, 1, al * 0.9);
  g.globalAlpha = al * 0.28; g.fillStyle = '#000'; g.beginPath(); g.arc(0.5 * k, 0, R, 0, 7); g.fill();
  g.restore(); g.globalAlpha = 1;
}

/* ---------- aerei in volo ---------- */
// Disegna l'aereo nel riferimento del mondo del fotogramma (tf). o: { k, aq, night, lite, rm, run, dt, ct }.
export function drawAir(g, u, p, tf, o) {
  const sc = tf[0], ca = Math.cos(p.a), sa = Math.sin(p.a), ex = sc * p.x + tf[1], ey = sc * p.y + tf[2];
  stats.drawn++; stats.maxAlt = Math.max(stats.maxAlt, p.alt);
  if (isBomber(u)) {
    stats.bombers++;
    // un po' più grande in alto: è più vicino a chi guarda
    const z = sc * (1 + p.alt / 900);
    g.setTransform(ca * z, sa * z, -sa * z, ca * z, ex, ey);
    const b = bomberSprite(u.owner, p.a, o.k, o.aq, o.night);
    g.drawImage(b.c, b.x, b.y, b.w, b.h);
    propellers(g, p.s.ph, o.lite);
    return;
  }
  const d = u.d, k = hs(d), rank = u.rank || 0, z = sc * (1 + p.alt / 400);
  g.setTransform(ca * z, sa * z, -sa * z, ca * z, ex, ey);
  if (rank >= 3 && !o.lite) drawNeon(g, u.owner, 16 * k, 9 * k, o.night ? 1 : 0.55);
  const h = heliSprite(d, u.owner, p.a, o.k, o.aq, o.night, rank, o.lite);
  g.drawImage(h.c, h.x, h.y, h.w, h.h);
  // l'arma del progetto sul muso, rivolta verso il bersaglio
  if (d && d.w) {
    const tang = u.tang != null ? u.tang : p.a, tsc = 0.62, nx = 7.2 * k, tw = turretSprite(d.w, d.c, u.owner, tang, o.k, o.aq, o.night, rank, o.lite);
    const ta = tang - p.a, tc = Math.cos(ta) * tsc, ts = Math.sin(ta) * tsc;
    g.transform(1, 0, 0, 1, nx, 0); g.transform(tc, ts, -ts, tc, 0, 0);
    g.drawImage(tw.c, tw.x, tw.y, tw.w, tw.h);
    g.setTransform(ca * z, sa * z, -sa * z, ca * z, ex, ey);
  }
  tailRotor(g, k, p.s.ph, o.lite);
  const tips = rank >= 3 && !o.lite ? STYLE[u.owner === P ? 0 : 1].trim : null;
  mainRotor(g, 0.5 * k, rotorR(d), p.s.ph, CHASSIS[d.c] && CHASSIS[d.c].wt >= 3 ? 5 : 4, tips, o.lite, o.night);
  if (rank >= 3 && !o.lite && !o.rm) { const ph = (o.ct * 0.45 + u.id * 0.37) % 1; if (ph < 0.15) drawSparkle(g, 4 * k, -2.5 * k, 3.4, Math.sin(ph / 0.15 * Math.PI)); }
}
// Polvere (o spruzzi sull'acqua) sotto il rotore quando l'elicottero è basso: decollo, hovering.
export function airWash(u, p, dt, run) {
  if (!run || isBomber(u) || fxq.level === 0 || p.alt > ALT.hover + 3) return;
  const R = rotorR(u.d), q = dens() * (p.alt < 10 ? 2.4 : 1);
  p.s.dq += dt * 14 * q;
  while (p.s.dq >= 1) {
    p.s.dq -= 1; stats.dust++;
    const a = Math.random() * 7, x = p.x + Math.cos(a) * R * 0.55, y = p.y + Math.sin(a) * R * 0.5, v = 34 + Math.random() * 26;
    if (isWaterAt(x, y)) addP('spray', x, y, Math.cos(a) * v * 0.6, Math.sin(a) * v * 0.6, 0.6, 2.2, 20);
    else addP('vdust', x, y, Math.cos(a) * v, Math.sin(a) * v * 0.85, 0.8 + Math.random() * 0.4, 2.6 + Math.random() * 1.6);
  }
}

/* ---------- icone ---------- */
// L'elicottero disegnato direttamente (tessere, anteprima di Progetta): con il rotore fermo, pale ben visibili.
export function drawHeliIcon(g, d, owner, ang, tang, t = 0) {
  const k = hs(d), ll = localLight(ang);
  g.save(); g.rotate(ang);
  g.save(); g.globalAlpha = 0.3; g.translate(SUN.sx * 6, SUN.sy * 6); g.fillStyle = '#000'; heliPath(g, k); g.fill(); g.fillRect(-18 * k, -1 * k, 12.5 * k, 2 * k); g.restore();
  drawHeliBody(g, d, owner, ll, 0, false);
  if (d.w) { const tw = 0.62; g.save(); g.translate(7.2 * k, 0); g.rotate((tang == null ? ang : tang) - ang); g.scale(tw, tw); const s = turretSprite(d.w, d.c, owner, 0, 2, 1, false); g.drawImage(s.c, s.x, s.y, s.w, s.h); g.restore(); }
  tailRotor(g, k, t * 20, false);
  mainRotor(g, 0.5 * k, rotorR(d), 0.5 + t * 2, CHASSIS[d.c] && CHASSIS[d.c].wt >= 3 ? 5 : 4, null, true, false);
  g.restore();
}
// Il bombardiere per la tessera della produzione (tela già scalata dal chiamante).
export function drawBomberIcon(g, owner, ang) {
  g.save(); g.rotate(ang);
  g.save(); g.translate(SUN.sx * 8, SUN.sy * 8); g.globalAlpha = 0.3; g.drawImage(bomberShadow(0), -36, -48); g.restore();
  drawBomberBody(g, owner, localLight(ang)); propellers(g, 0.6, false);
  g.restore();
}
// Bocca dell'arma di un elicottero (per la vampa): dal centro (x, y) con la prua ang, muso più la canna nella
// direzione di tiro a.
export function airMuzzle(u, x, y, ang, a) {
  const k = hs(u.d), nx = x + Math.cos(ang) * 7.2 * k, ny = y + Math.sin(ang) * 7.2 * k, r = (WEAPON_REACH[u.d && u.d.w] || 11) * (TURRET_SC[u.d && u.d.c] || 1) * 0.62;
  return [nx + Math.cos(a) * r, ny + Math.sin(a) * r];
}

/* ---------- relitti ---------- */
// Un aereo abbattuto precipita: scende girando su sé stesso con una scia di fumo e fuoco, poi resta a terra il
// relitto bruciato (fusoliera spezzata e pale piegate; per il bombardiere ali e motori sparsi). w: relitto di
// effects.js con air: { alt0, dur, spin, bomber }.
export function drawAirWreck(g, w, t, TF, lo) {
  const S0 = TF[0], f = w.air, q = Math.min(1, w.t / f.dur), z = f.alt0 * (1 - q * q), a = w.a + f.spin * Math.min(w.t, f.dur);
  const fade = w.t > w.life * 0.6 ? 1 - (w.t - w.life * 0.6) / (w.life * 0.4) : 1;
  const c = clamp((w.t - f.dur) / (w.life * 0.4), 0, 1), v = Math.round(70 - 46 * c);
  const x = w.x, y = w.y;
  if (z > 1) {
    // ombra che si stringe mentre cade
    g.setTransform(S0, 0, 0, S0, TF[1], TF[2]); g.globalAlpha = 0.3 * fade; g.fillStyle = '#000';
    g.beginPath(); g.ellipse(x + SUN.sx * z, y + SUN.sy * z, f.bomber ? 30 : 9, f.bomber ? 20 : 5, a, 0, 7); g.fill();
  }
  const ca = Math.cos(a), sa = Math.sin(a), zz = S0 * (1 + z / (f.bomber ? 900 : 400));
  g.setTransform(ca * zz, sa * zz, -sa * zz, ca * zz, S0 * x + TF[1], S0 * y + TF[2]); g.globalAlpha = fade;
  const hex = `rgb(${v},${v * 0.86 | 0},${v * 0.72 | 0})`;
  if (f.bomber) {
    g.fillStyle = hex;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(5, s * 3); g.lineTo(-6, s * (q >= 1 ? 30 : 42)); g.lineTo(-12, s * (q >= 1 ? 31 : 42)); g.lineTo(-10, s * 3); g.closePath(); g.fill(); }
    bomberPath(g); g.fill();
    if (q >= 1) { g.fillStyle = '#121110'; for (const [px, py] of [[-14, 38], [-2, -36], [-26, 12]]) g.fillRect(px, py, 5, 3); }
  } else {
    const k = (w.L || 28) / 28;
    g.fillStyle = hex; heliPath(g, k); g.fill();
    g.fillRect(-15 * k, -0.7 * k, 9 * k, 1.4 * k);
    if (q >= 1) { g.save(); g.rotate(0.5); g.fillRect(-19 * k, 0.4 * k, 4 * k, 1.2 * k); g.restore(); }
    g.strokeStyle = '#141311'; g.lineWidth = 0.9 * k; g.beginPath();
    for (let i = 0; i < 4; i++) { const b = i * Math.PI / 2 + 0.4, L = q >= 1 ? 7 + i * 2 : 13; g.moveTo(0.5 * k, 0); g.quadraticCurveTo(Math.cos(b) * L * 0.6 * k, Math.sin(b) * L * 0.6 * k + (q >= 1 ? 2 * k : 0), Math.cos(b + 0.3) * L * k, Math.sin(b + 0.3) * L * k); }
    g.stroke();
  }
  const bf = w.life * (w.burn || 0.3);
  if (w.t < bf && !lo) { g.fillStyle = '#ff8a3a'; g.globalAlpha = fade * (1 - w.t / bf) * (0.6 + 0.4 * Math.sin(t * 9 + w.ph)); g.beginPath(); g.arc(0, 0, f.bomber ? 4 : 1.8, 0, 7); g.arc(-4, 1, f.bomber ? 3 : 1.2, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.setTransform(S0, 0, 0, S0, TF[1], TF[2]);
}
// Mentre precipita: fumo e fuoco dalla quota del relitto (chiamata da updParts per i relitti con air).
export function airWreckTrail(w, dt, q) {
  const f = w.air; if (w.t >= f.dur) return;
  const p = Math.min(1, w.t / f.dur), z = f.alt0 * (1 - p * p);
  if (Math.random() < dt * 30 * q) addP('dsmoke', w.x + (Math.random() - 0.5) * 4, w.y + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, -6, 1.6, 3 + Math.random() * 2 + z / 30);
  if (Math.random() < dt * 30 * q) addP('fire', w.x, w.y, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.35, 2.4);
}

/* ---------- aerei vicino a un punto ---------- */
// L'esplosione o il colpo nel punto (x, y) sono in aria? Sì se l'evento lo dice (air: true) o se lì c'è un aereo
// (anche appena abbattuto): allora niente crateri né anelli di polvere a terra.
export function airAt(x, y, e) {
  if (e && (e.air === true || e.flak)) return true;
  if (e && e.air === false) return false;
  if (!S) return false;
  for (const u of S.ents) if (u.kind === 'unit' && isAir(u) && Math.abs(u.x - x) < 22 && Math.abs(u.y - y) < 22) return true;
  return false;
}
export function airStats() { const o = { ...stats }; stats.drawn = stats.shadows = stats.bombers = 0; return o; }
export const inMap = (x, y) => { const tx = ftile(x), ty = ftile(y); return tx >= 0 && ty >= 0 && tx < MW && ty < MH; };
