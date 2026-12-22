// La «Moto di Villo» (solo operazioni, e nel poligono per provarla): quando la Macchina di Villo viene distrutta Villo
// si incazza e compare alla base in moto. Disegno originale, senza marchi: una moto sportiva grigio metallizzato vista
// dall'alto, con Villo in sella (casco bianco a strisce rossa e azzurra, giubbotto di pelle), le livree del grado come
// la berlina (strisce, fiamme e cromature, bordi dorati e neon), impennata in partenza, scie luminose, fumo dello
// scarico, faro di notte e l'aura rossa e azzurra dell'incazzatura.
// Arrivo (evento hero 'moto'): scritta grande «VILLO SI È INCAZZATO», colonna di energia, sgommata in tondo con la
// polvere, rombo del motore, scossa leggera.
// «Sgasata» (eventi fx con moto: true): onde rosse seghettate dalla moto al bersaglio, poi uno scoppio rosso con
// anelli, fulmini cremisi, scintille e stelle.
// Il cazzotto (evento hero 'punch', t secondi): frenata con sgommata, Villo scende, scatta (o salta: boss in volo o in
// acqua), carica il pugno con l'aura e le scintille (avvicinamento della visuale e rallentatore degli effetti), impatto
// con lampo bianco, anelli di energia, crepe nel terreno, scossa forte e la scritta «CAZZOTTO!»; poi torna in sella. Il
// finale di ogni boss lo disegna boss.js (bossPunch). Con «riduci movimento» niente lampo, scossa né zoom; in qualità
// minima meno particelle e niente bagliori. Solo disegno: danni e tempi li fa il motore.
import { P, S, ent, clamp } from '../engine/index.js';
import { fxs, PAL, cam, view, reducedMotion } from './state.js';
import { fxq } from './quality.js';
import { roundRect as rr, shade, localLight } from './vehicles.js';
import { flame, chromePipe, STYLE, drawNeon, drawSparkle } from './livery.js';
import { addP, shake, dens, nearView, seenAt, clock } from './effects.js';
import { makeFireball, poseOf } from './anim.js';
import { craterMark, scorchMark, skidMark } from './decals.js';
import { glow, GLOW, GLOW_W, FB, RED, makeGlow } from './light.js';
import { SUN } from './look.js';
import { sfx, bigSfx } from './audio.js';
import { musicHit, musicDuck } from './music.js';
import { bossTarget, bossPunch, knockFocus } from './boss.js';

export const MOTO_L = 22, MOTO_W = 9;
const GREY = '#9aa1a7', SLEEVE = '#6a462f';
const BLUE = makeGlow([[0, 'rgba(200,240,255,1)'], [0.3, 'rgba(90,190,255,0.7)'], [0.7, 'rgba(40,110,255,0.2)'], [1, 'rgba(30,80,255,0)']]);
const CRIM = makeGlow([[0, 'rgba(255,230,220,1)'], [0.3, 'rgba(255,60,50,0.8)'], [0.7, 'rgba(190,10,30,0.25)'], [1, 'rgba(140,0,20,0)']]);
// aura: anello rosso e anello azzurro (centro trasparente, così la figura di Villo si legge)
const AURA_R = makeGlow([[0, 'rgba(255,60,40,0)'], [0.32, 'rgba(255,50,40,0.15)'], [0.55, 'rgba(255,40,30,0.75)'], [0.75, 'rgba(220,20,40,0.35)'], [1, 'rgba(160,0,20,0)']]);
const AURA_B = makeGlow([[0, 'rgba(90,200,255,0)'], [0.4, 'rgba(90,200,255,0.12)'], [0.62, 'rgba(110,215,255,0.7)'], [0.8, 'rgba(60,140,255,0.3)'], [1, 'rgba(30,80,255,0)']]);
// colori della furia: bianco, rosso vivo, cremisi, azzurro
const FURY = ['255,244,236', '255,58,46', '210,16,40', '110,210,255'];

const motoUnit = () => { if (!S) return null; const h = S.hero && S.hero.id ? ent(S.hero.id) : null; const u = h && !h.dead ? h : S.ents.find(e => e.hero && !e.dead); return u && u.moto ? u : null; };
export { motoUnit };

/* ---------- stato ---------- */
const M = { id: 0, arrivals: 0, shots: 0, booms: 0, punches: 0, impacts: 0, wheelie: 0, slowT: 1, lx: 0, ly: 0, steer: 0, trail: [], trailT: 0, lastMoto: false, wasMoto: false, banners: 0 };
const mfx = [], pend = [];
const MAX_FX = 90;
let punch = null, zoom = null, flashA = 0, banner = null, bannerT = 0;
export function resetMoto() {
  mfx.length = 0; pend.length = 0; punch = null; flashA = 0; endZoom(true);
  Object.assign(M, { id: 0, arrivals: 0, shots: 0, booms: 0, punches: 0, impacts: 0, wheelie: 0, slowT: 1, steer: 0, trail: [], lastMoto: false, wasMoto: false, banners: 0 });
  hideBanner();
}
const push = f => { if (mfx.length < MAX_FX) mfx.push(f); };

/* ---------- disegno della moto ---------- */
// Moto rivolta verso +x (in sella o no). o: { rank, lite, steer, pitch (impennata 0–1), rider, lean, ct, rm, night }.
function drawBike(g, owner, o) {
  const st = STYLE[owner === P ? 0 : 1], col = PAL[owner], rank = o.rank || 0, coat = rank > 0 && !o.lite, ll = localLight(o.a || 0);
  const p = o.pitch || 0;
  // ombra: con l'impennata si allunga davanti
  g.fillStyle = 'rgba(0,0,0,0.32)'; g.beginPath(); g.ellipse(SUN.sx * 3 + p * 3, SUN.sy * 3, 11.5 + p * 3, 4.2, 0, 0, 7); g.fill();
  g.save(); g.scale(1 - 0.08 * p, 1);
  // ruota dietro, forcellone
  g.fillStyle = '#141517'; rr(g, -11.2, -1.7, 7.4, 3.4, 1.5); g.fill();
  g.strokeStyle = 'rgba(80,84,90,0.8)'; g.lineWidth = 0.35; g.beginPath(); for (let x = -10.4; x < -4; x += 1.3) { g.moveTo(x, -1.6); g.lineTo(x, 1.6); } g.stroke();
  g.fillStyle = '#3a3e43'; g.fillRect(-7.8, -0.5, 6, 1);
  // ruota davanti (sterza; con l'impennata più grande, più vicina all'occhio)
  g.save(); g.translate(7.9 + p * 0.8, 0); g.rotate(o.steer || 0); const fw = 1 + 0.28 * p; g.scale(fw, fw);
  g.fillStyle = '#141517'; rr(g, -3.3, -1.35, 6.6, 2.7, 1.2); g.fill();
  g.fillStyle = '#2c3034'; g.fillRect(-2.6, -0.35, 5.2, 0.7);
  g.restore();
  // forcella
  g.strokeStyle = '#c9ced3'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(5, -1.6); g.lineTo(8, -1.5); g.moveTo(5, 1.6); g.lineTo(8, 1.5); g.stroke();
  // motore con le alette e lo scarico (cromato dal secondo grado, doppio con il puntale dorato per l'asso)
  g.fillStyle = '#25282c'; rr(g, -3.4, -3.3, 6.4, 6.6, 1.2); g.fill();
  g.strokeStyle = rank >= 2 && !o.lite ? '#e7ebee' : '#5a6066'; g.lineWidth = 0.35; g.beginPath(); for (let x = -2.6; x < 2.6; x += 1) { g.moveTo(x, -3.2); g.lineTo(x, -2.2); g.moveTo(x, 3.2); g.lineTo(x, 2.2); } g.stroke();
  const pipe = (s) => { if (rank >= 2 && !o.lite) chromePipe(g, -11.6, s * 3.2 - 0.75, 8.6, 1.5); else { g.fillStyle = '#4b5056'; rr(g, -11.4, s * 3.2 - 0.7, 8.4, 1.4, 0.7); g.fill(); g.fillStyle = '#0e0d0c'; g.beginPath(); g.ellipse(-11.3, s * 3.2, 0.35, 0.55, 0, 0, 7); g.fill(); } if (rank >= 3 && !o.lite) { g.fillStyle = st.trim; g.fillRect(-11.9, s * 3.2 - 0.8, 0.9, 1.6); } };
  pipe(1); if (rank >= 3) pipe(-1);
  // codone con il fanale
  const kt = 0.8 - 0.2 * ll[1], kb = 0.8 + 0.2 * ll[1];
  const tg = g.createLinearGradient(0, -3, 0, 3); tg.addColorStop(0, shade(GREY, kt)); tg.addColorStop(0.5, shade(GREY, 1.12)); tg.addColorStop(1, shade(GREY, kb));
  g.fillStyle = tg; g.beginPath(); g.moveTo(-4.5, -2.6); g.lineTo(-10.2, -1.3); g.quadraticCurveTo(-11.2, 0, -10.2, 1.3); g.lineTo(-4.5, 2.6); g.closePath(); g.fill();
  g.fillStyle = '#c1261c'; rr(g, -11, -1, 0.9, 2, 0.4); g.fill(); g.fillStyle = '#ff6a52'; g.fillRect(-10.85, -0.45, 0.4, 0.9);
  if (coat) { g.fillStyle = shade(col.body, 1.15); g.fillRect(-9.6, -0.35, 5, 0.7); }
  // sella
  g.fillStyle = '#1b1817'; rr(g, -6.6, -2.4, 5.6, 4.8, 1.8); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.12)'; rr(g, -6, -1.7 + ll[1] * 0.6, 4.2, 1.2, 0.6); g.fill();
  // serbatoio a goccia, grigio metallizzato, con la livrea
  const tank = () => { g.beginPath(); g.moveTo(-1.2, -3); g.quadraticCurveTo(3.2, -3.8, 6.2, -1.7); g.quadraticCurveTo(7, 0, 6.2, 1.7); g.quadraticCurveTo(3.2, 3.8, -1.2, 3); g.quadraticCurveTo(-1.9, 0, -1.2, -3); g.closePath(); };
  const gr = g.createLinearGradient(0, -3.6, 0, 3.6); gr.addColorStop(0, shade(GREY, kt * 0.85)); gr.addColorStop(0.2, shade(GREY, kt * 1.25)); gr.addColorStop(0.5, shade(GREY, 1.05)); gr.addColorStop(0.8, shade(GREY, kb * 1.25)); gr.addColorStop(1, shade(GREY, kb * 0.85));
  tank(); g.fillStyle = gr; g.fill();
  g.save(); tank(); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.32)'; g.beginPath(); g.ellipse(2.8 + ll[0], -1.2 + ll[1] * 0.8, 2.6, 0.8, -0.15, 0, 7); g.fill();
  if (coat) {
    g.fillStyle = 'rgba(24,20,14,0.8)'; g.fillRect(-2, -1.35, 9, 2.7);
    g.fillStyle = shade(col.body, 1.18); g.fillRect(-2, -1.15, 9, 0.9); g.fillRect(-2, 0.25, 9, 0.9);
    if (rank >= 2) {
      const pal = rank >= 3 ? st.ace : st.flame;
      for (const s of [1, -1]) { const fg = g.createLinearGradient(6.5, 0, -1, 0); fg.addColorStop(0, pal[0]); fg.addColorStop(0.5, pal[1]); fg.addColorStop(1, pal[2]); flame(g, 6.6, 7.4, s * 3.1, s, 1.9); g.fillStyle = fg; g.fill(); g.strokeStyle = rank >= 3 ? st.aceEdge : st.flameEdge; g.lineWidth = 0.3; g.stroke(); }
    }
  }
  g.restore();
  if (rank >= 3 && !o.lite) { tank(); g.strokeStyle = st.trimLo; g.lineWidth = 0.6; g.stroke(); g.strokeStyle = st.trim; g.lineWidth = 0.3; g.stroke(); }
  // cupolino col parabrezza e il faro tondo
  g.fillStyle = shade(GREY, 1.08); g.beginPath(); g.moveTo(5.8, -2.8); g.quadraticCurveTo(10.4, -2.2, 11, 0); g.quadraticCurveTo(10.4, 2.2, 5.8, 2.8); g.closePath(); g.fill();
  g.fillStyle = '#1f2a33'; g.beginPath(); g.moveTo(6.3, -2); g.quadraticCurveTo(8.6, -1.6, 8.9, 0); g.quadraticCurveTo(8.6, 1.6, 6.3, 2); g.closePath(); g.fill();
  g.fillStyle = 'rgba(214,232,242,0.45)'; g.fillRect(6.7, -1.4, 1, 1);
  g.fillStyle = '#f5f1dc'; g.beginPath(); g.ellipse(10.3, 0, 0.7, 1.3, 0, 0, 7); g.fill();
  if (rank > 0 && !o.lite) for (const s of [-1, 1]) { g.fillStyle = st.fog; g.beginPath(); g.arc(9.6, s * 1.8, 0.45, 0, 7); g.fill(); }
  // manubrio con le manopole e gli specchietti
  g.strokeStyle = '#1e2124'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(5, -4.6); g.lineTo(5.6, 0); g.lineTo(5, 4.6); g.stroke();
  g.fillStyle = '#0f0f10'; for (const s of [-1, 1]) g.fillRect(4.3, s * 4.4 - 0.5, 1.4, 1);
  g.fillStyle = rank >= 2 && !o.lite ? '#e9edf0' : '#2a2e33'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(6.4, s * 3.7, 0.7, 0.45, 0, 0, 7); g.fill(); }
  g.restore();
  if (o.rider) drawRider(g, owner, o);
}
// Villo in sella: gambe piegate, giubbotto di pelle con le spalline del colore del lato, braccia al manubrio, casco.
function drawRider(g, owner, o) {
  const col = PAL[owner], lean = (o.lean || 0) * 1.1;
  g.save(); g.translate(0, lean);
  g.fillStyle = '#23324b'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(-0.6, s * 3.4, 2.4, 1.1, s * 0.25, 0, 7); g.fill(); }
  g.fillStyle = '#16110e'; for (const s of [-1, 1]) g.fillRect(-3.8, s * 3.9 - 0.6, 1.6, 1.2);
  g.strokeStyle = '#2b2522'; g.lineWidth = 1.5; g.lineCap = 'round'; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(-0.6, s * 3); g.quadraticCurveTo(2.6, s * 4.6, 4.9, s * 4.3 - lean * 0.3); } g.stroke(); g.lineCap = 'butt';
  g.fillStyle = '#0d0c0c'; for (const s of [-1, 1]) { g.beginPath(); g.arc(5, s * 4.3 - lean * 0.3, 0.8, 0, 7); g.fill(); }
  const jg = g.createLinearGradient(0, -3.6, 0, 3.6); jg.addColorStop(0, '#1d1917'); jg.addColorStop(0.45, '#3a322d'); jg.addColorStop(1, '#171412');
  g.fillStyle = jg; g.beginPath(); g.ellipse(-1.8, 0, 3, 3.6, 0, 0, 7); g.fill();
  g.fillStyle = shade(col.body, 1.1); for (const s of [-1, 1]) { g.beginPath(); g.ellipse(-0.9, s * 2.9, 1.1, 0.8, 0, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 0.3; g.beginPath(); g.moveTo(-4.6, 0); g.lineTo(0.8, 0); g.stroke();
  drawHelmet(g, 0.9, 0, 2.35, 0);
  g.restore();
}
// Casco visto dall'alto (rivolto verso +x): bianco con una striscia rossa e una azzurra, visiera scura davanti.
function drawHelmet(g, x, y, r, a) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(0.5, 0.5, r, 0, 7); g.fill();
  const hg = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.2, 0, 0, r); hg.addColorStop(0, '#ffffff'); hg.addColorStop(1, '#c9c6bf');
  g.fillStyle = hg; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip();
  g.fillStyle = '#d8231c'; g.fillRect(-r, -r * 0.38, r * 2, r * 0.32); g.fillStyle = '#2b8fe8'; g.fillRect(-r, r * 0.06, r * 2, r * 0.32);
  g.restore();
  g.fillStyle = '#141a20'; g.beginPath(); g.arc(0, 0, r, -0.85, 0.85); g.arc(0, 0, r * 0.55, 0.85, -0.85, true); g.closePath(); g.fill();
  g.fillStyle = 'rgba(200,230,255,0.5)'; g.beginPath(); g.arc(0, 0, r * 0.86, -0.5, -0.1); g.arc(0, 0, r * 0.7, -0.1, -0.5, true); g.closePath(); g.fill();
  g.restore();
}
// Villo a piedi visto dall'alto, rivolto verso +x: gambe in posa (pose: 'stand', 'run', 'punch'), giubbotto,
// braccio del pugno (arm: −1 tirato indietro, 0 in guardia, 1 disteso) e pugno ben leggibile, casco.
function drawVilloFoot(g, owner, o) {
  const col = PAL[owner], arm = o.arm || 0, run = o.pose === 'run', ph = o.ph || 0;
  // gambe: affondo per il pugno, passo per la corsa
  const leg = (x0, y0, x1, y1) => { g.strokeStyle = '#23324b'; g.lineWidth = 2.3; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.fillStyle = '#16110e'; g.beginPath(); g.ellipse(x1 + 0.6, y1, 1.5, 1, 0, 0, 7); g.fill(); };
  if (run) { const s = Math.sin(ph) * 4.2; leg(-0.5, -1.6, s, -2); leg(-0.5, 1.6, -s, 2); }
  else if (arm !== 0 || o.pose === 'punch') { leg(-0.5, -1.5, 4.6, -2.8); leg(-0.5, 1.6, -4.8, 2.6); }
  else { leg(-0.3, -1.6, 0.6, -2.6); leg(-0.3, 1.6, 0.6, 2.6); }
  // braccio di guardia (destro, verso +y)
  const shR = [0.2, 3.6], fR = run ? [Math.sin(ph + Math.PI) * 3, 4.4] : [3.4, 2.4];
  g.lineCap = 'round'; g.beginPath(); g.moveTo(shR[0], shR[1]); g.quadraticCurveTo(shR[0] + 1, shR[1] + 2, fR[0], fR[1]);
  g.strokeStyle = 'rgba(8,6,5,0.85)'; g.lineWidth = 2.9; g.stroke(); g.strokeStyle = SLEEVE; g.lineWidth = 2.1; g.stroke();
  g.fillStyle = '#0f0d0c'; g.beginPath(); g.arc(fR[0], fR[1], 1.3, 0, 7); g.fill();
  // giubbotto
  const jg = g.createLinearGradient(0, -4.6, 0, 4.6); jg.addColorStop(0, '#3a2418'); jg.addColorStop(0.45, '#7a5136'); jg.addColorStop(1, '#2e1d13');
  g.beginPath(); g.ellipse(-0.6, 0, 2.9, 4.6, 0, 0, 7); g.fillStyle = jg; g.fill(); g.strokeStyle = 'rgba(8,6,5,0.85)'; g.lineWidth = 0.5; g.stroke();
  g.fillStyle = shade(col.body, 1.1); for (const s of [-1, 1]) { g.beginPath(); g.ellipse(0, s * 3.6, 1.2, 0.9, 0, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 0.35; g.beginPath(); g.moveTo(-3.2, -0.3); g.lineTo(2, -0.3); g.stroke();
  // braccio del pugno (sinistro, verso −y): da tirato indietro a disteso
  const shL = [0.2, -3.6];
  const fist = arm < 0 ? [3.2 + arm * 7.4, -2.4 + arm * 3.4] : [3.2 + arm * 9.6, -2.4 + arm * 1.6];
  const el = arm < 0 ? [-2.6 + arm, -6.4] : [shL[0] + (fist[0] - shL[0]) * 0.5, shL[1] + (fist[1] - shL[1]) * 0.5 - 1.6 * (1 - arm)];
  g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(shL[0], shL[1]); g.lineTo(el[0], el[1]); g.lineTo(fist[0], fist[1]);
  g.strokeStyle = 'rgba(8,6,5,0.85)'; g.lineWidth = 3.1; g.stroke(); g.strokeStyle = SLEEVE; g.lineWidth = 2.3; g.stroke(); g.lineCap = 'butt'; g.lineJoin = 'miter';
  // pugno: guanto nero con le nocche rosse, grande perché si legga
  const fr = 1.9 + 0.5 * Math.max(0, arm);
  g.fillStyle = '#0d0c0c'; g.beginPath(); g.arc(fist[0], fist[1], fr, 0, 7); g.fill(); g.strokeStyle = '#f4e9dc'; g.lineWidth = 0.35; g.stroke();
  g.fillStyle = '#d8231c'; g.beginPath(); g.arc(fist[0] + fr * 0.35, fist[1], fr * 0.62, -1.2, 1.2); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.3; g.beginPath(); for (let i = -1; i <= 1; i++) { g.moveTo(fist[0] + fr * 0.75, fist[1] + i * fr * 0.36 - 0.2); g.lineTo(fist[0] + fr * 0.95, fist[1] + i * fr * 0.36 + 0.2); } g.stroke();
  drawHelmet(g, 0.5, 0, 2.6, 0);
  return fist;
}

// Moto in campo. tf: trasformazione del mondo; v: assetto; o: { k, aq, night, lite, rm, run, dt, ct }.
export function drawMoto(g, u, v, tf, o) {
  const sc = tf[0], rank = u.rank || 0, ca = Math.cos(v.a), sa = Math.sin(v.a), ex = sc * v.x + tf[1], ey = sc * v.y + tf[2];
  if (M.id !== u.id) { M.id = u.id; M.trail.length = 0; }
  let da = u.ang - v.a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  M.steer += (clamp(da * 2.2, -0.5, 0.5) - M.steer) * Math.min(1, o.dt * 10);
  if (o.run) motion(u, v, o);
  // scie luminose: il fanale rosso e i fianchi lasciano due strisce, rossa e azzurra, che svaniscono
  if (!o.lite && M.trail.length > 1) {
    g.setTransform(sc, 0, 0, sc, tf[1], tf[2]); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    const T = M.trail, now = o.ct;
    for (const [side, c] of [[-1.6, '255,60,50'], [1.6, '90,200,255']]) {
      for (let i = 1; i < T.length; i++) {
        const A = T[i - 1], B = T[i], k = clamp(1 - (now - B.t) / 0.45, 0, 1); if (k <= 0) continue;
        const nx = -Math.sin(B.a) * side, ny = Math.cos(B.a) * side;
        g.globalAlpha = k * 0.75; g.strokeStyle = `rgb(${c})`; g.lineWidth = 1.2 + 2.2 * k;
        g.beginPath(); g.moveTo(A.x - Math.sin(A.a) * side, A.y + Math.cos(A.a) * side); g.lineTo(B.x + nx, B.y + ny); g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.lineCap = 'butt';
  }
  g.setTransform(ca * sc, sa * sc, -sa * sc, ca * sc, ex, ey);
  // aura rossa e azzurra (Villo incazzato), sotto la moto
  const riding = !(punch && punch.off);
  if (!o.lite && fxq.q.glow && riding) {
    const pu = o.rm ? 0.7 : 0.7 + 0.3 * Math.sin(o.ct * 11);
    g.globalCompositeOperation = 'lighter'; glow(g, -1, 0, 17 * pu, 0.35, CRIM); glow(g, -1, 0, 10, 0.3 * pu, BLUE); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  if (rank >= 3 && !o.lite) drawNeon(g, u.owner, MOTO_L - 4, MOTO_W - 2, o.night ? 1 : 0.6);
  drawBike(g, u.owner, { rank, lite: o.lite, steer: o.rm ? 0 : M.steer, pitch: o.rm ? 0 : wheelieK(), rider: riding, lean: o.rm ? 0 : -M.steer, ct: o.ct, rm: o.rm, night: o.night, a: v.a });
  if (rank >= 3 && !o.lite && !o.rm) { const ph = (o.ct * 0.6) % 1; if (ph < 0.18) { const i = Math.floor(o.ct * 0.6) % 3; drawSparkle(g, [3, -8, 8][i], [-2.5, 1.5, 2][i], 3.6, Math.sin(ph / 0.18 * Math.PI)); } }
}
const wheelieK = () => { const w = M.wheelie; if (w <= 0) return 0; const a = 1 - w / 1.1; return a < 0.25 ? a / 0.25 : Math.max(0, (1 - a) / 0.75); };
// Partenza da ferma: impennata, sgommata con il fumo, segni di gomma; scarico e scie in corsa.
function motion(u, v, o) {
  const c = Math.cos(v.a), s = Math.sin(v.a), q = dens();
  if (v.spd < 5) M.slowT += o.dt;
  else if (M.slowT > 0.4 && v.acc > 20) { M.slowT = 0; M.wheelie = 1.1; M.lx = v.x; M.ly = v.y; sfx('skid', v.x, v.y, u.owner); sfx('motoRev', v.x, v.y, u.owner); }
  else if (v.spd > 20) M.slowT = 0;
  if (M.wheelie > 0) {
    M.wheelie -= o.dt;
    if (Math.hypot(v.x - M.lx, v.y - M.ly) > 1.5) { skidMark(M.lx - c * 8, M.ly - s * 8, v.x - c * 8, v.y - s * 8, v.a, 0, 0); M.lx = v.x; M.ly = v.y; }
    if (!o.rm && Math.random() < o.dt * 60 * q) addP('exh', v.x - c * 9, v.y - s * 9, -c * 30 + (Math.random() - 0.5) * 20, -s * 30 + (Math.random() - 0.5) * 20 - 4, 0.7 + Math.random() * 0.5, 2.6 + Math.random() * 2);
  }
  // fumo dello scarico
  if (v.spd > 3 && Math.random() < o.dt * (v.acc > 10 ? 18 : 6) * q) addP('exh', v.x - c * 11.5 - s * 3.2, v.y - s * 11.5 + c * 3.2, -c * 12, -s * 12 - 3, 0.5 + Math.random() * 0.3, 1.4 + Math.random());
  // scia: un punto ogni 25 ms quando corre
  M.trailT -= o.dt;
  if (M.trailT <= 0) { M.trailT = 0.025; if (v.spd > 25) M.trail.push({ x: v.x - c * 10.5, y: v.y - s * 10.5, a: v.a, t: o.ct }); }
  while (M.trail.length && (M.trail.length > 22 || o.ct - M.trail[0].t > 0.5)) M.trail.shift();
}
// Moto distrutta: telaio annerito steso di lato, ruote sciolte, braci.
export function drawMotoWreck(g, w, t, TF, lo) {
  const S0 = TF[0], fade = w.t > w.life * 0.6 ? 1 - (w.t - w.life * 0.6) / (w.life * 0.4) : 1;
  const ca = Math.cos(w.a + 0.5), sa = Math.sin(w.a + 0.5);
  g.setTransform(S0 * ca, S0 * sa, -S0 * sa, S0 * ca, S0 * w.x + TF[1], S0 * w.y + TF[2]); g.globalAlpha = fade;
  if (!lo) { g.fillStyle = 'rgba(10,9,7,0.5)'; g.beginPath(); g.ellipse(1, 1, 13, 7, 0, 0, 7); g.fill(); }
  g.fillStyle = '#121110'; rr(g, -11, -2, 7, 3.6, 1.4); g.fill(); rr(g, 5, -1.2, 6.5, 3, 1.2); g.fill();
  g.fillStyle = '#2b2622'; g.beginPath(); g.moveTo(-6, -3); g.lineTo(6, -2.4); g.lineTo(7, 2.6); g.lineTo(-5, 3.4); g.closePath(); g.fill();
  g.fillStyle = '#3c342e'; g.beginPath(); g.ellipse(1.6, 0, 3.6, 2.6, 0.2, 0, 7); g.fill();
  g.strokeStyle = '#1a1716'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(4.6, -5); g.lineTo(5.8, 4); g.stroke();
  const bf = w.life * (w.burn || 0.3);
  if (w.t < bf) { g.fillStyle = '#ff8a3a'; g.globalAlpha = fade * (1 - w.t / bf) * (0.6 + 0.4 * Math.sin(t * 9 + (w.ph || 0))); g.beginPath(); g.arc(1, 0, 1.6, 0, 7); g.arc(-4, 1, 1, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.setTransform(S0, 0, 0, S0, TF[1], TF[2]);
}
// Icona della moto (pannello, poligono, pulsante): moto con Villo in sella.
export function drawMotoIcon(g, owner, ang, rank = 0) {
  g.save(); g.rotate(ang); drawBike(g, owner, { rank, lite: false, rider: true, a: ang }); g.restore();
}

/* ---------- arrivo ---------- */
// Evento hero del motore: 'moto' (arrivo), 'punch' (cazzotto), 'down' con moto: true (moto distrutta).
export function motoEvent(d) {
  if (!d) return;
  if (d.state === 'moto') arrive(d);
  else if (d.state === 'punch') startPunch(d);
  else if (d.state === 'down') { M.wasMoto = !!d.moto; if (d.moto) { punch = null; endZoom(false); } }
  else if (d.state === 'back') M.wasMoto = false;
}
function arrive(d) {
  const x = d.x, y = d.y, rm = reducedMotion(), q = dens();
  M.arrivals++; M.wheelie = 1.1; M.wasMoto = false;
  showBanner('VILLO SI È INCAZZATO', 'rage', 1.6);
  bigSfx('motoRoar', x, y, 1); musicHit(0.6);
  shake(x, y, 5);
  if (!nearView(x, y, 300)) return;
  // colonna di energia rossa e azzurra, anelli, sgommata in tondo con la polvere
  push({ k: 'pillar', x, y, life: 1.1, max: 1.1 });
  for (let i = 0; i < 3; i++) push({ k: 'ering', x, y, life: 0.7 + i * 0.15, max: 0.7 + i * 0.15, d: i * 0.12, s: 70 - i * 10, c: FURY[[1, 3, 0][i]] });
  fxs.fx.push({ k: 'light', x, y, life: 0.8, max: 0.8, s: 80 });
  for (let i = 0; i < 18; i++) { const a0 = i / 18 * Math.PI * 2, a1 = a0 + Math.PI / 9; skidMark(x + Math.cos(a0) * 14, y + Math.sin(a0) * 11, x + Math.cos(a1) * 14, y + Math.sin(a1) * 11, a0, 0, 0); }
  scorchMark(x, y, 26, 0.35);
  for (let i = 0, n = Math.round(34 * q); i < n; i++) { const a = i / 34 * Math.PI * 2, v = 90 + Math.random() * 60; addP('dust', x + Math.cos(a) * 14, y + Math.sin(a) * 11, Math.cos(a) * v, Math.sin(a) * v * 0.8, 1.2 + Math.random() * 0.6, 6 + Math.random() * 4); }
  if (!rm) for (let i = 0, n = Math.round(26 * q); i < n; i++) { const a = Math.random() * 7, v = 100 + Math.random() * 200; addP('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, 0.4 + Math.random() * 0.4, 1.4); }
  for (let i = 0, n = Math.round(16 * q); i < n; i++) { const a = Math.random() * 7; addP('exh', x + Math.cos(a) * 12, y + Math.sin(a) * 10, Math.cos(a) * 20, Math.sin(a) * 20 - 6, 1 + Math.random() * 0.8, 3 + Math.random() * 2.5); }
  stars(x, y - 6, 8, 40);
}
function stars(x, y, n, r) { if (fxq.level === 0) return; for (let i = 0; i < n; i++) { const a = Math.random() * 7, d = r * (0.3 + Math.random() * 0.7), L = 0.5 + Math.random() * 0.5; push({ k: 'star', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, life: L, max: L, s: 4 + Math.random() * 5, d: Math.random() * 0.3 }); } }

/* ---------- scritta grande ---------- */
function showBanner(text, cls, dur) {
  const host = document.getElementById('stage'); if (!host) return;
  if (!banner) { banner = document.createElement('div'); banner.id = 'motoBanner'; banner.className = 'mbanner'; banner.setAttribute('aria-hidden', 'true'); banner.innerHTML = '<span></span>'; host.appendChild(banner); }
  banner.querySelector('span').textContent = text;
  banner.className = `mbanner ${cls}${reducedMotion() ? ' rm' : ''}`; banner.hidden = false; void banner.offsetWidth; banner.classList.add('in');
  bannerT = dur; M.banners++;
}
function hideBanner() { if (banner) { banner.hidden = true; banner.classList.remove('in'); } bannerT = 0; }

/* ---------- Sgasata ---------- */
const WAVE_S = 0.1;
// Eventi fx con moto: true. true se gestito qui.
export function motoFx(e) {
  if (!e || !e.moto) return false;
  if (e.k === 'flash') {
    const u = motoUnit(), v = u && poseOf(u.id), x = v ? v.x : u ? u.x : e.x, y = v ? v.y : u ? u.y : e.y;
    M.shots++;
    if (e.tx != null && nearView((x + e.tx) / 2, (y + e.ty) / 2, 300)) { push({ k: 'wave', x1: x, y1: y, x2: e.tx, y2: e.ty, life: 0.3, max: 0.3, seed: Math.random() * 9 }); }
    return true;
  }
  if (e.k === 'boom') {
    M.booms++;
    if (!(e.owner === P || seenAt(e.x, e.y))) return true;
    if (pend.length < 16) pend.push({ t: WAVE_S, x: e.x, y: e.y });
    return true;
  }
  return false;
}
// Scoppio della Sgasata: anelli rossi, fulmini cremisi, palla di fuoco, scintille, stelle.
function furyBlast(x, y) {
  const lvl = fxq.level, q = dens(), fx = fxs.fx;
  shake(x, y, 3.5);
  if (!nearView(x, y, 220)) return;
  craterMark(x, y, 20); scorchMark(x, y, 30, 0.45);
  for (let i = 0; i < 3; i++) push({ k: 'ering', x, y, life: 0.45 + i * 0.08, max: 0.45 + i * 0.08, d: i * 0.07, s: 64 * (1 - i * 0.14), c: FURY[i] });
  for (let i = 0, n = lvl === 0 ? 2 : 6; i < n; i++) { const L = 0.22 + Math.random() * 0.16; push({ k: 'bolt', x, y, a: i / n * 6.283 + Math.random() * 0.5, r: 56 * (0.6 + Math.random() * 0.5), life: L, max: L, c: FURY[1 + (i % 2)] }); }
  fx.push({ k: 'light', x, y, life: 0.3, max: 0.3, s: 48 });
  fx.push(makeFireball(x, y, 15, 1, lvl === 0 ? 3 : 8));
  if (lvl === 0) return;
  for (let i = 0, n = Math.round(22 * q); i < n; i++) { const a = Math.random() * 7, v = 140 + Math.random() * 240; addP('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.35, 1.5); }
  for (let i = 0, n = Math.round(10 * q); i < n; i++) { const a = Math.random() * 7, v = 40 + Math.random() * 130; addP('debris', x, y, Math.cos(a) * v, Math.sin(a) * v, 1.2 + Math.random() * 0.6, 1.6 + Math.random() * 2, 80 + Math.random() * 140); addP('fire', x, y, Math.cos(a) * v * 0.6, Math.sin(a) * v * 0.6, 0.4, 3 + Math.random() * 3); }
  for (let i = 0, n = Math.round(6 * q); i < n; i++) addP('dsmoke', x + (Math.random() - 0.5) * 18, y + (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 12, -16, 2 + Math.random(), 5 + Math.random() * 3);
  stars(x, y, 3, 26);
}

/* ---------- il cazzotto ---------- */
// Fasi in frazione della durata: frenata, scende, scatta (o salta), carica, impatto, tiene, torna, risale.
const PH = { off: 0.08, go: 0.2, charge: 0.45, hit: 0.68, back: 0.8, mount: 0.95 };
function startPunch(d) {
  const u = motoUnit(), v = u && poseOf(u.id);
  // posizione della moto: quella del motore (ferma per tutto il cazzotto); l'assetto disegnato solo se coincide
  const ux = d.x != null ? d.x : u ? u.x : 0, uy = d.y != null ? d.y : u ? u.y : 0, near = v && Math.hypot(v.x - ux, v.y - uy) < 12;
  const mx = near ? v.x : ux, my = near ? v.y : uy, ma = near ? v.a : u ? u.ang || 0 : 0;
  const T0 = bossTarget(d.eid);
  punch = { st: S.time, T: d.t > 0 ? d.t : 2.8, eid: d.eid, key: (T0 && T0.key) || d.boss || 'colosso', mx, my, ma, tgt: T0, hit: false, off: false, charged: false, stage: '', ph: 0, fist: null, vx: mx, vy: my, vz: 0, va: ma };
  M.punches++;
  // frenata con sgommata
  const c = Math.cos(ma), s = Math.sin(ma);
  skidMark(mx - c * 16, my - s * 16, mx - c * 7, my - s * 7, ma, 0, 0);
  sfx('skid', mx, my, P);
  for (let i = 0, n = Math.round(12 * dens()); i < n; i++) addP('exh', mx - c * 9, my - s * 9, -c * 20 + (Math.random() - 0.5) * 30, -s * 20 + (Math.random() - 0.5) * 30, 0.8 + Math.random() * 0.5, 3 + Math.random() * 2);
}
// Dove sta Villo durante il cazzotto, e come (posa, braccio). f: frazione 0–1.
function villoAt(f) {
  const p = punch, T0 = p.tgt || { x: p.mx + Math.cos(p.ma) * 60, y: p.my + Math.sin(p.ma) * 60, R: 20, air: false, alt: 0, water: false };
  const dir = Math.atan2(T0.y - p.my, T0.x - p.mx), c = Math.cos(dir), s = Math.sin(dir);
  // scende dal lato del boss
  const side = Math.sin(dir - p.ma) >= 0 ? 1 : -1, sx = p.mx - Math.sin(p.ma) * side * -9, sy = p.my + Math.cos(p.ma) * side * 9;
  const jump = T0.air || T0.water;
  const R = T0.R * (T0.key === 'treno' ? 1 : 0.92) + 6;
  let cx = T0.x - c * R, cy = T0.y - s * R, cz = 0;
  if (T0.air) { cz = 46; cx = T0.x - c * R * 0.75; cy = T0.y - T0.alt * 0.15 - s * R * 0.75 + cz; }
  else if (T0.water) cz = 12;
  const lerp = (a, b, k) => a + (b - a) * k, ease = k => k * k * (3 - 2 * k);
  if (f < PH.off) return { x: p.mx, y: p.my, z: 0, a: p.ma, pose: 'ride', arm: 0, off: false };
  if (f < PH.go) { const k = ease((f - PH.off) / (PH.go - PH.off)); return { x: lerp(p.mx, sx, k), y: lerp(p.my, sy, k), z: Math.sin(k * Math.PI) * 5, a: lerp(p.ma, dir, k), pose: 'stand', arm: 0, off: true }; }
  if (f < PH.charge) {
    const k = (f - PH.go) / (PH.charge - PH.go), e = jump ? ease(k) : k * k;
    const z = jump ? lerp(0, cz, e) + Math.sin(k * Math.PI) * (T0.air ? 60 : 50) : 0;
    return { x: lerp(sx, cx, e), y: lerp(sy, cy, e), z, a: dir, pose: jump ? 'stand' : 'run', arm: 0, off: true, dash: true, ph: k * 26 };
  }
  if (f < PH.hit) { const k = (f - PH.charge) / (PH.hit - PH.charge); return { x: cx, y: cy, z: cz + (jump ? Math.sin(k * 9) * 1.5 : 0), a: dir, pose: 'punch', arm: -Math.min(1, k * 1.6), off: true, charge: k }; }
  if (f < PH.back) return { x: cx, y: cy, z: cz, a: dir, pose: 'punch', arm: 1, off: true, hold: (f - PH.hit) / (PH.back - PH.hit) };
  if (f < PH.mount) {
    const k = ease((f - PH.back) / (PH.mount - PH.back));
    return { x: lerp(cx, sx, k), y: lerp(cy, sy, k), z: jump ? lerp(cz, 0, k) + Math.sin(k * Math.PI) * 40 : 0, a: dir + Math.PI, pose: jump ? 'stand' : 'run', arm: 0, off: true, dash: true, ph: k * 26 };
  }
  const k = ease((f - PH.mount) / (1 - PH.mount));
  return { x: lerp(sx, p.mx, k), y: lerp(sy, p.my, k), z: Math.sin(k * Math.PI) * 5, a: p.ma, pose: 'stand', arm: 0, off: k < 0.95 };
}
function punchTick(rdt) {
  const p = punch; if (!p || !S) return;
  const el = S.time - p.st, f = el / p.T, rm = reducedMotion(), q = dens();
  // il boss si muove (Treno): fino all'impatto si segue
  if (!p.hit) { const T0 = bossTarget(p.eid); if (T0) p.tgt = T0; }
  if (f >= 1.15 || (f > 1 && p.hit)) { punch = null; return; }
  const V = villoAt(Math.min(f, 0.9999));
  p.off = V.off; p.V = V;
  // carica: aura, scintille che vanno al pugno, sibilo che sale, visuale che si avvicina
  if (f >= PH.charge && !p.charged) {
    p.charged = true; sfx('punchCharge', V.x, V.y, P); musicDuck(0.3, 1);
    if (!rm) startZoom(V.x, V.y, p.tgt);
  }
  if (V.charge != null && !rm && Math.random() < rdt * 40 * q) { const a = Math.random() * 7, r = 26 + Math.random() * 20; push({ k: 'spk', x: V.x, y: V.y - V.z, a, r, life: 0.35, max: 0.35 }); }
  if (V.dash && nearView(V.x, V.y, 60) && Math.random() < rdt * 40 * q && V.z < 4) addP('dust', V.x, V.y, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.6, 3 + Math.random() * 2);
  if (V.dash) { p.ghosts = p.ghosts || []; p.ghosts.push({ x: V.x, y: V.y, z: V.z, a: V.a, ph: V.ph, t: clock() }); while (p.ghosts.length > 5) p.ghosts.shift(); } else if (p.ghosts) p.ghosts.length = 0;
  if (f >= PH.hit && !p.hit) impact(p, V);
}
// L'impatto: il finale del boss (boss.js), lampo, anelli di energia, crepe, scossa, scritta.
function impact(p, V) {
  p.hit = true; M.impacts++;
  const rm = reducedMotion(), q = dens(), lvl = fxq.level, fist = p.fist || { x: V.x + Math.cos(V.a) * 14, y: V.y - V.z + Math.sin(V.a) * 14 };
  bossPunch(p.eid, V.x, V.y);
  showBanner('CAZZOTTO!', 'punch', 1.1);
  bigSfx('punchHit', fist.x, fist.y, 1); musicHit(1); musicDuck(0.6, 1.6);
  shake(fist.x, fist.y, 14);
  if (!rm) flashA = 1;
  const gx = V.x + Math.cos(V.a) * 12, gy = V.y + Math.sin(V.a) * 12;
  for (let i = 0; i < 5; i++) push({ k: 'ering', x: fist.x, y: fist.y, life: 0.7 + i * 0.12, max: 0.7 + i * 0.12, d: i * 0.08, s: (150 - i * 18) * (rm ? 0.7 : 1), c: FURY[[0, 1, 3, 2, 0][i]], dash: i % 2 === 1 });
  push({ k: 'shock', x: fist.x, y: fist.y, life: 0.9, max: 0.9, s: 260 });
  // crepe nel terreno (non in aria né sull'acqua: lì basta l'onda)
  if (!p.tgt || !(p.tgt.air || p.tgt.water)) {
    push({ k: 'crack', x: gx, y: gy, life: 12, max: 12, lines: cracks(gx, gy, (p.tgt ? p.tgt.R : 40) * 1.6) });
    craterMark(gx, gy, 30); scorchMark(gx, gy, 50, 0.5);
  }
  fxs.fx.push({ k: 'light', x: fist.x, y: fist.y, life: 1, max: 1, s: 160 });
  if (fxq.q.glow) fxs.fx.push({ k: 'flashW', x: fist.x, y: fist.y, life: 0.4, max: 0.4, s: 60 });
  for (let i = 0, n = lvl === 0 ? 3 : 10; i < n; i++) { const L = 0.35 + Math.random() * 0.3; push({ k: 'bolt', x: fist.x, y: fist.y, a: i / n * 6.283 + Math.random() * 0.4, r: 90 * (0.6 + Math.random() * 0.6), life: L, max: L, c: FURY[[1, 3][i % 2]] }); }
  stars(fist.x, fist.y, 14, 80);
  if (lvl > 0) {
    for (let i = 0, n = Math.round(50 * q); i < n; i++) { const a = Math.random() * 7, v = 160 + Math.random() * 320; addP('spark', fist.x, fist.y, Math.cos(a) * v, Math.sin(a) * v, 0.4 + Math.random() * 0.4, 1.7); }
    for (let i = 0, n = Math.round(44 * q); i < n; i++) { const a = i / 44 * 7, v = 160 + Math.random() * 80; addP('dust', gx + Math.cos(a) * 10, gy + Math.sin(a) * 8, Math.cos(a) * v, Math.sin(a) * v * 0.8, 1.3 + Math.random() * 0.6, 7 + Math.random() * 5); }
    for (let i = 0, n = Math.round(20 * q); i < n; i++) { const a = Math.random() * 7, v = 50 + Math.random() * 160; addP('debris', gx, gy, Math.cos(a) * v, Math.sin(a) * v, 1.4 + Math.random() * 0.8, 2 + Math.random() * 2.5, 100 + Math.random() * 160); }
  }
}
// Crepe nel terreno: spezzate che partono dal punto d'impatto, con qualche ramo.
function cracks(x, y, R) {
  const out = [];
  for (let i = 0, n = 11; i < n; i++) {
    let a = i / n * Math.PI * 2 + Math.random() * 0.4, px = x, py = y; const pts = [[px, py]], L = R * (0.6 + Math.random() * 0.7), steps = 6;
    for (let j = 1; j <= steps; j++) { a += (Math.random() - 0.5) * 0.7; px += Math.cos(a) * L / steps; py += Math.sin(a) * L / steps * 0.86; pts.push([px, py]); if (j === 3 && Math.random() < 0.6) { const b = a + (Math.random() < 0.5 ? 0.7 : -0.7); out.push({ pts: [[px, py], [px + Math.cos(b) * L * 0.25, py + Math.sin(b) * L * 0.22], [px + Math.cos(b + 0.2) * L * 0.4, py + Math.sin(b + 0.2) * L * 0.34]], w: 1.2 }); } }
    out.push({ pts, w: 2.4 });
  }
  return out;
}

/* ---------- visuale del cazzotto ---------- */
// Avvicinamento leggero tra Villo e il boss durante la carica, poi ritorno; dopo l'impatto segue il pezzo che vola.
function startZoom(x, y, T0) {
  if (zoom) return;
  const cx = T0 ? (x + T0.x) / 2 : x, cy = T0 ? (y + T0.y) / 2 : y;
  zoom = { t: 0, z0: cam.z, z1: clamp(cam.z * 1.2, 0.6, 1.9), cx, cy, back: false };
}
function endZoom(now) { if (!zoom) return; if (now) { cam.z = zoom.z0; zoom = null; } else zoom.back = true; }
function zoomTick(rdt) {
  const Z = zoom; if (!Z) return;
  Z.t += rdt;
  const kf = knockFocus();
  if (kf && !kf.landed) { Z.cx += (kf.x - Z.cx) * Math.min(1, rdt * 1.6); Z.cy += (kf.y - Z.cy) * Math.min(1, rdt * 1.6); }
  if (punch && punch.hit && S.time - punch.st > punch.T * PH.hit + 0.6) Z.back = true;
  if (!punch && !kf) Z.back = true;
  const target = Z.back ? Z.z0 : Z.z1, oldZ = cam.z;
  cam.z += (target - cam.z) * Math.min(1, rdt * (Z.back ? 2.5 : 5));
  // centro sul punto della scena
  const cx = cam.x + view.cw / oldZ / 2, cy = cam.y + view.ch / oldZ / 2, k = Math.min(1, rdt * 4);
  const nx = cx + (Z.cx - cx) * k, ny = cy + (Z.cy - cy) * k;
  cam.x = nx - view.cw / cam.z / 2; cam.y = ny - view.ch / cam.z / 2;
  if (Z.back && Math.abs(cam.z - Z.z0) < 0.01 && (!kf || kf.landed)) { cam.z = Z.z0; zoom = null; }
}

/* ---------- avanzamento ---------- */
// Rallentatore solo degli effetti attorno all'impatto (il gioco va avanti com'è).
export function motoFxScale() {
  if (!punch || reducedMotion() || !S) return 1;
  const el = S.time - punch.st, hit = punch.T * PH.hit;
  return el > hit - 0.28 && el < hit + 0.4 ? 0.35 : 1;
}
export function updMoto(dt, rdt) {
  const u = motoUnit();
  M.lastMoto = !!u;
  // cazzotto già in corso senza il suo evento (partita ripresa): si riparte da qui con il tempo che resta
  if (u && u.punch && !punch && S && u.punch.t > 0.4) startPunch({ eid: u.punch.id, t: u.punch.t, x: u.x, y: u.y });
  if (punch && !u) punch = null;
  punchTick(rdt);
  zoomTick(rdt);
  let j = 0; for (const f of mfx) { f.life -= dt; if (f.life > 0) mfx[j++] = f; } mfx.length = j;
  j = 0; for (const p of pend) { p.t -= dt; if (p.t > 0) pend[j++] = p; else furyBlast(p.x, p.y); } pend.length = j;
  flashA *= Math.exp(-rdt * 4);
  if (bannerT > 0) { bannerT -= rdt; if (bannerT <= 0) hideBanner(); }
}

/* ---------- disegno degli effetti ---------- */
// A terra (prima dei mezzi): le crepe dell'impatto, con il bagliore rosso nei primi secondi.
export function drawMotoGround(g, inView) {
  for (const f of mfx) {
    if (f.k !== 'crack' || !inView(f.x, f.y, 200)) continue;
    const age = f.max - f.life, a = Math.min(1, f.life / 3), grow = Math.min(1, age / 0.18);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const L of f.lines) {
      const n = Math.max(2, Math.round(L.pts.length * grow));
      g.beginPath(); for (let i = 0; i < n; i++) (i ? g.lineTo : g.moveTo).call(g, L.pts[i][0], L.pts[i][1]);
      g.strokeStyle = `rgba(16,11,8,${(0.85 * a).toFixed(3)})`; g.lineWidth = L.w + 1.4; g.stroke();
      if (age < 4) { g.globalCompositeOperation = 'lighter'; g.strokeStyle = `rgba(255,${80 + 60 * Math.max(0, 1 - age / 4) | 0},40,${(0.7 * Math.max(0, 1 - age / 4)).toFixed(3)})`; g.lineWidth = L.w * 0.6; g.stroke(); g.globalCompositeOperation = 'source-over'; }
    }
    g.lineCap = 'butt'; g.lineJoin = 'miter';
  }
}
// Fusione additiva (dopo il fumo): onde, anelli, fulmini, colonna d'arrivo, stelle, scintille della carica.
export function drawMotoFx(g, inView, t) {
  if (!mfx.length) return;
  g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  for (const f of mfx) {
    const k = f.life / f.max, p = 1 - k;
    if (f.k === 'wave') {
      // onde rosse seghettate: archi a zig-zag che corrono dalla moto al bersaglio
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
      for (let i = 0; i < 5; i++) {
        const q = p * 1.5 - i * 0.12; if (q <= 0.04 || q >= 1) continue;
        const r = d * q, sp = 0.34 * (1 - 0.4 * q) + 3 / r, al = Math.min(1, (1 - q) * 1.6) * Math.min(1, q * 6), n = 9;
        g.beginPath();
        for (let j = 0; j <= n; j++) { const b = a - sp + (2 * sp) * j / n, rr2 = r + (j % 2 ? 3.2 : -3.2) * (1 - q * 0.5); const px = f.x1 + Math.cos(b) * rr2, py = f.y1 + Math.sin(b) * rr2; if (j) g.lineTo(px, py); else g.moveTo(px, py); }
        g.globalAlpha = al * 0.6; g.strokeStyle = `rgb(${FURY[2]})`; g.lineWidth = 4.4; g.stroke();
        g.globalAlpha = al; g.strokeStyle = `rgb(${FURY[1]})`; g.lineWidth = 1.8; g.stroke();
        g.strokeStyle = '#fff2ea'; g.lineWidth = 0.6; g.stroke();
      }
      if (fxq.level > 0 && Math.random() < 0.5) { const u = Math.random() * Math.min(1, p * 1.5); addP('spark', f.x1 + dx * u, f.y1 + dy * u, (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 80, 0.25, 1.2); }
    } else if (f.k === 'ering' || f.k === 'shock') {
      const d0 = f.d || 0, q = (f.max - f.life - d0) / (f.max - d0); if (q <= 0 || !inView(f.x, f.y, f.s * 1.3)) continue;
      const e = 1 - (1 - q) * (1 - q), R = f.s * (0.12 + 1.05 * e);
      if (f.k === 'shock') { g.globalAlpha = (1 - q) * 0.5; g.strokeStyle = '#ffffff'; g.lineWidth = 10 * (1 - q) + 1; g.beginPath(); g.ellipse(f.x, f.y, R, R * 0.86, 0, 0, 7); g.stroke(); continue; }
      g.globalAlpha = (1 - q) * 0.95; g.strokeStyle = `rgb(${f.c})`; g.lineWidth = 1.2 + 5 * (1 - q);
      if (f.dash) { g.setLineDash([10, 7]); g.lineDashOffset = -t * 60; }
      g.beginPath(); g.ellipse(f.x, f.y, R, R * 0.86, f.dash ? t * 2 : 0, 0, 7); g.stroke();
      if (f.dash) g.setLineDash([]);
      g.globalAlpha = (1 - q) * 0.3; g.lineWidth = 10 * (1 - q) + 2; g.stroke();
    } else if (f.k === 'bolt') {
      if (!inView(f.x, f.y, f.r)) continue;
      const c = Math.cos(f.a), s = Math.sin(f.a), n = 6, len = f.r * Math.min(1, p * 5 + 0.3);
      g.beginPath(); g.moveTo(f.x, f.y); let bx = f.x, by = f.y;
      for (let i = 1; i <= n; i++) { const dd = len * i / n, j = (Math.random() - 0.5) * 14; bx = f.x + c * dd - s * j; by = f.y + s * dd * 0.86 + c * j; g.lineTo(bx, by); if (i === 3) { g.lineTo(bx + c * 12 - s * 14, by + s * 10 + c * 14); g.moveTo(bx, by); } }
      g.globalAlpha = k * 0.65; g.strokeStyle = `rgb(${f.c})`; g.lineWidth = 3.4; g.stroke();
      g.globalAlpha = Math.min(1, k * 1.5); g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.stroke();
      glow(g, bx, by, 7, k * 0.8, GLOW_W);
    } else if (f.k === 'pillar') {
      if (!inView(f.x, f.y - 80, 160)) continue;
      // colonna di energia dell'arrivo: due fasci intrecciati, rosso e azzurro, che scendono e si allargano
      const h = 220 * Math.min(1, p / 0.15), w = 10 + 14 * p;
      for (let i = 0; i < 10; i++) { const u = i / 9, wob = Math.sin(t * 20 + i * 1.3) * 3; glow(g, f.x + wob, f.y - h * u, w * (1.2 - 0.5 * u), k * (0.9 - 0.5 * u), i % 2 ? BLUE : CRIM); }
      glow(g, f.x, f.y, 40 * (0.6 + p), k, GLOW_W);
    } else if (f.k === 'star') {
      const q = (f.max - f.life - f.d) / (f.max - f.d); if (q <= 0) continue;
      g.globalCompositeOperation = 'source-over'; drawSparkle(g, f.x, f.y, f.s, Math.sin(q * Math.PI)); g.globalCompositeOperation = 'lighter';
    } else if (f.k === 'spk') {
      // scintille della carica: girano verso il pugno
      const r = f.r * k, a = f.a + p * 3, P0 = punch && punch.fist ? punch.fist : { x: f.x, y: f.y };
      const x = P0.x + Math.cos(a) * r, y = P0.y + Math.sin(a) * r * 0.8;
      g.globalAlpha = Math.min(1, p * 3); g.strokeStyle = Math.random() < 0.5 ? `rgb(${FURY[1]})` : `rgb(${FURY[3]})`; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a + 1.6) * 4, y + Math.sin(a + 1.6) * 4); g.stroke();
    }
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.lineCap = 'butt';
}
// Villo a piedi durante il cazzotto (sopra tutto, anche quando salta), con l'aura, le scie del salto e il pugno.
export function drawPunch(g, o) {
  const p = punch; if (!p || !p.V || !p.off) { if (p) p.fist = null; return; }
  const V = p.V, sz = 1.9 * (1 + V.z / 160), owner = P, rm = o.rm;
  // ombra a terra
  g.fillStyle = `rgba(0,0,0,${(0.32 / (1 + V.z / 60)).toFixed(3)})`; g.beginPath(); g.ellipse(V.x + 2, V.y + 2, 7 / (1 + V.z / 120), 5 / (1 + V.z / 120), 0, 0, 7); g.fill();
  // copie che svaniscono dietro lo scatto
  if (p.ghosts && !rm && !o.lite) for (let i = 0; i < p.ghosts.length - 1; i++) {
    const G = p.ghosts[i]; g.save(); g.globalAlpha = 0.12 + i * 0.07; g.translate(G.x, G.y - G.z); g.rotate(G.a); g.scale(sz, sz);
    g.globalCompositeOperation = 'lighter'; glow(g, 0, 0, 9, 0.5, i % 2 ? CRIM : BLUE); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.2 + i * 0.06;
    drawVilloFoot(g, owner, { pose: 'run', ph: G.ph, arm: 0 }); g.restore();
  }
  g.globalAlpha = 1;
  const x = V.x, y = V.y - V.z, ch = V.charge != null ? V.charge : V.hold != null ? 1 - V.hold : 0;
  // aura: rossa fuori, azzurra dentro, con le lingue che salgono; più forte nella carica
  if (!o.lite) {
    g.globalCompositeOperation = 'lighter';
    const pu = rm ? 0.8 : 0.8 + 0.2 * Math.sin(o.ct * 17);
    glow(g, x, y, (17 + 12 * ch) * sz * pu, 0.7 + 0.3 * ch, AURA_R); glow(g, x, y, (12 + 6 * ch) * sz, 0.6 + 0.4 * ch, AURA_B);
    if (fxq.q.glow && !rm) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + o.ct * 3, fl = (o.ct * 2.4 + i * 0.37) % 1; glow(g, x + Math.cos(a) * 8 * sz, y + Math.sin(a) * 6 * sz - fl * 26 * sz, (6 - 4 * fl) * sz, (1 - fl) * (0.5 + 0.4 * ch), i % 2 ? BLUE : CRIM); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  g.save(); g.translate(x, y); g.rotate(V.a); g.scale(sz, sz);
  // tremito della carica
  if (V.charge != null && !rm) g.translate((Math.random() - 0.5) * 0.6 * ch, (Math.random() - 0.5) * 0.6 * ch);
  const fl = drawVilloFoot(g, owner, { pose: V.pose, ph: V.ph, arm: V.arm });
  // pugno incandescente (carica e impatto) e linee di velocità del pugno disteso
  if (!o.lite && (ch > 0 || V.arm > 0)) {
    g.globalCompositeOperation = 'lighter';
    glow(g, fl[0], fl[1], 4 + 4 * ch, 0.45 + 0.35 * ch, CRIM); glow(g, fl[0], fl[1], 1.5 + 1.5 * ch, 0.45, GLOW_W);
    if (V.arm > 0 && V.hold != null && V.hold < 0.6) { g.strokeStyle = 'rgba(255,240,230,0.8)'; g.lineWidth = 0.5; g.beginPath(); for (let i = -2; i <= 2; i++) { g.moveTo(fl[0] - 4, fl[1] + i * 1.3); g.lineTo(fl[0] - 12 - Math.abs(i) * 2, fl[1] + i * 1.6); } g.stroke(); }
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
  // punto del pugno nel mondo (per gli effetti dell'impatto e le scintille)
  const c = Math.cos(V.a), s = Math.sin(V.a);
  p.fist = { x: x + (c * fl[0] - s * fl[1]) * sz, y: y + (s * fl[0] + c * fl[1]) * sz };
  // stelle che girano attorno al casco nella carica
  if (V.charge != null && !o.lite && !rm) for (let i = 0; i < 3; i++) { const a = o.ct * 5 + i * 2.1; drawSparkle(g, x + Math.cos(a) * 11 * sz, y + Math.sin(a) * 8 * sz - 4, 3, 0.8); }
}
// Lampo bianco dell'impatto (a tutto schermo; spento con «riduci movimento»).
export function drawMotoFlash(g, w, h) {
  if (flashA <= 0.01) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgba(255,255,255,${(0.85 * flashA).toFixed(3)})`; g.fillRect(0, 0, w, h);
}
// Luci della notte: aura, onde, anelli, colonna, pugno.
export function motoLights() {
  const out = [], u = motoUnit();
  if (u) { const v = poseOf(u.id); out.push([v ? v.x : u.x, v ? v.y : u.y, 46, 0.5]); }
  for (const f of mfx) { const k = f.life / f.max; if (f.k === 'ering' && !f.d) out.push([f.x, f.y, f.s * 2, k]); else if (f.k === 'pillar') out.push([f.x, f.y - 40, 200, k]); else if (f.k === 'wave') out.push([f.x1, f.y1, 40, k * 0.6]); }
  if (punch && punch.V && punch.off) out.push([punch.V.x, punch.V.y - punch.V.z, 60, 0.8]);
  return out;
}

/* ---------- per l'interfaccia e i test ---------- */
// La moto c'era quando Villo è andato giù (il pulsante mostra «Macchina tra N s»).
export const motoWasDown = () => M.wasMoto;
export function motoState() {
  const u = motoUnit(), p = punch, el = p && S ? S.time - p.st : 0, f = p ? el / p.T : 0;
  const stage = !p ? null : f < PH.off ? 'frenata' : f < PH.go ? 'scende' : f < PH.charge ? 'scatto' : f < PH.hit ? 'carica' : f < PH.back ? 'impatto' : f < PH.mount ? 'torna' : 'risale';
  return {
    present: !!u, id: u ? u.id : 0, x: u ? u.x : null, y: u ? u.y : null, rank: u ? u.rank || 0 : 0, punching: !!(u && u.punch),
    punch: p ? { key: p.key, eid: p.eid, stage, f: +f.toFixed(2), hit: p.hit, off: p.off, villo: p.V ? { x: Math.round(p.V.x), y: Math.round(p.V.y), z: Math.round(p.V.z), pose: p.V.pose } : null, moto: [Math.round(p.mx), Math.round(p.my)], tgt: p.tgt ? [Math.round(p.tgt.x), Math.round(p.tgt.y), Math.round(p.tgt.R)] : null } : null,
    arrivals: M.arrivals, punches: M.punches, impacts: M.impacts, shots: M.shots, booms: M.booms, wasDown: M.wasMoto,
    fx: mfx.length, kinds: [...new Set(mfx.map(q => q.k))], pending: pend.length, banner: banner && !banner.hidden ? banner.textContent : null, banners: M.banners,
    wheelie: +wheelieK().toFixed(2), trail: M.trail.length, zoom: !!zoom, slow: motoFxScale() < 1, flash: +flashA.toFixed(2),
  };
}
void GLOW; void FB; void RED;
