// La Vecchia di Villo (solo operazioni, e nel poligono per provarla): quando la Macchina di Villo viene distrutta arriva
// a salvarlo la sua vecchia utilitaria degli anni Ottanta. Disegno originale, senza marchi né modelli veri: tre porte,
// squadrata, rosso bordeaux sbiadito, con le ammaccature, la ruggine, la portiera di un altro colore, il paraurti
// legato con il fil di ferro, lo scarico che fuma nero, l'antenna storta e Villo alla guida con il gomito fuori. Sul
// portapacchi una cassa di legno: dentro c'è il cannone improvvisato del megalaser. Le livree del grado vanno dal
// «rattoppo» (ruggine e nastro adesivo) alla «Vecchia tirata a lucido» (cromature, fiamme, bordi d'oro e neon).
// Arrivo (evento hero 'vecchia'): scritta grande «ARRIVA LA VECCHIA DI VILLO», clacson stonato, abbaglianti,
// sgommata in tondo con il fumo delle gomme e il fumo nero dello scarico.
// «Clacson a palla» (eventi fx con vecchia: true): onde sonore gialle seghettate dalla Vecchia al bersaglio, poi uno
// scoppio con anelli, fulmini, scintille e stelle.
// Colpo finale: il megalaser (evento hero 'laser', t secondi) e poi il cazzotto (evento hero 'punch', t secondi).
// Megalaser: la cassa si apre, sale il cannone e si gira verso il boss, carica (anelli di energia e particelle
// risucchiate, sibilo che sale), poi il raggio enorme e pulsante (centro bianco, bordi rosso e azzurro, eliche,
// scintille, terreno bruciato lungo la linea, boss che vibra e si illumina) con la scritta «MEGALASER!»; il cannone
// fuma e rientra. Cazzotto: Villo scende, scatta (o salta: boss in volo o in acqua), carica il pugno, impatto con
// lampo bianco, anelli, crepe, scossa forte e «CAZZOTTO!»; il finale di ogni boss lo disegna boss.js (bossPunch).
// Con «riduci movimento» niente lampi, scosse, zoom né vibrazioni; in qualità minima meno particelle e niente
// bagliori. Solo disegno: danni e tempi li fa il motore.
import { P, S, HERO, ent, clamp, terr, MW, MH, WATER, ftile } from '../engine/index.js';
import { fxs, PAL, cam, view, reducedMotion } from './state.js';
import { fxq } from './quality.js';
import { roundRect as rr, shade, localLight } from './vehicles.js';
import { flame, chromePipe, STYLE, CHROME, drawNeon, drawSparkle } from './livery.js';
import { addP, shake, dens, nearView, seenAt, clock } from './effects.js';
import { makeFireball, poseOf } from './anim.js';
import { craterMark, scorchMark, skidMark } from './decals.js';
import { glow, GLOW_W, makeGlow } from './light.js';
import { SUN } from './look.js';
import { sfx, bigSfx } from './audio.js';
import { musicHit, musicDuck } from './music.js';
import { bossTarget, bossPunch, knockFocus, bossZap } from './boss.js';

export const VEC_L = 21, VEC_W = 11;
const SLEEVE = '#6a462f';
// carrozzeria per grado: bordeaux sbiadito → rosso lucido; portiera spaiata azzurro-grigia; ruggine
const BODY = ['#8a3c3a', '#8d3638', '#962d34', '#a8172b'];
const DOOR = '#6c8c9e';
const RUST = ['#6e3618', '#94501f', '#b5672c'];
const GLASS = '#1a232b';
const BLUE = makeGlow([[0, 'rgba(200,240,255,1)'], [0.3, 'rgba(90,190,255,0.7)'], [0.7, 'rgba(40,110,255,0.2)'], [1, 'rgba(30,80,255,0)']]);
const CRIM = makeGlow([[0, 'rgba(255,230,220,1)'], [0.3, 'rgba(255,60,50,0.8)'], [0.7, 'rgba(190,10,30,0.25)'], [1, 'rgba(140,0,20,0)']]);
const BEAM = makeGlow([[0, 'rgba(255,250,220,1)'], [0.35, 'rgba(255,240,190,0.45)'], [1, 'rgba(255,230,160,0)']]);
// aura: anello rosso e anello azzurro (centro trasparente, così la figura di Villo si legge)
const AURA_R = makeGlow([[0, 'rgba(255,60,40,0)'], [0.32, 'rgba(255,50,40,0.15)'], [0.55, 'rgba(255,40,30,0.75)'], [0.75, 'rgba(220,20,40,0.35)'], [1, 'rgba(160,0,20,0)']]);
const AURA_B = makeGlow([[0, 'rgba(90,200,255,0)'], [0.4, 'rgba(90,200,255,0.12)'], [0.62, 'rgba(110,215,255,0.7)'], [0.8, 'rgba(60,140,255,0.3)'], [1, 'rgba(30,80,255,0)']]);
// colori della furia: bianco, rosso vivo, cremisi, azzurro; del clacson: giallo, arancio, bianco caldo
const FURY = ['255,244,236', '255,58,46', '210,16,40', '110,210,255'];
const HORN = ['255,226,110', '255,150,40', '255,250,228'];

export const vecchiaUnit = () => { if (!S) return null; const h = S.hero && S.hero.id ? ent(S.hero.id) : null; const u = h && !h.dead ? h : S.ents.find(e => e.hero && !e.dead); return u && u.vecchia ? u : null; };

/* ---------- stato ---------- */
const M0 = () => ({ id: 0, arrivals: 0, shots: 0, booms: 0, lasers: 0, beams: 0, punches: 0, impacts: 0, burn: 0, hib: 0, slowT: 1, steer: 0, trail: [], trailT: 0, rl: [null, null], wasVecchia: false, banners: 0 });
const M = M0();
const mfx = [], pend = [];
const MAX_FX = 110;
let punch = null, laser = null, zoom = null, flashA = 0, banner = null, bannerT = 0;
export function resetVecchia() {
  mfx.length = 0; pend.length = 0; punch = null; laser = null; flashA = 0; endZoom(true); bossZap(0, 0);
  Object.assign(M, M0());
  hideBanner();
}
const push = f => { if (mfx.length < MAX_FX) mfx.push(f); };

/* ---------- disegno della Vecchia ---------- */
// Vecchia rivolta verso +x. o: { rank, lite, a, steer, wob (sbandata della coda), villo (alla guida), cannon, night, ct }.
function drawCar(g, owner, o) {
  const st = STYLE[owner === P ? 0 : 1], col = PAL[owner], rank = o.lite ? Math.min(1, o.rank || 0) : o.rank || 0, ll = localLight(o.a || 0);
  const body = BODY[rank], kt = 0.82 - 0.2 * ll[1], kb = 0.82 + 0.2 * ll[1], shiny = rank >= 2;
  // ombra
  g.fillStyle = 'rgba(0,0,0,0.34)'; rr(g, -10.2 + SUN.sx * 3, -5.4 + SUN.sy * 3, 20.6, 10.8, 2.4); g.fill();
  if (rank >= 3 && !o.lite) drawNeon(g, owner, VEC_L - 3, VEC_W - 1, o.night ? 1 : 0.6);
  g.save();
  if (o.wob) { g.translate(6.5, 0); g.rotate(o.wob); g.translate(-6.5, 0); }
  // ruote (quelle davanti sterzano): cerchi neri, cromati dal Veterano, d'oro per l'asso
  const hub = rank >= 3 ? st.trim : rank >= 2 ? '#dfe3e6' : '#3b3e41';
  for (const [x, sd, a] of [[6.5, -1, o.steer || 0], [6.5, 1, o.steer || 0], [-6.3, -1, 0], [-6.3, 1, 0]]) {
    g.save(); g.translate(x, sd * 4.85); g.rotate(a);
    g.fillStyle = '#111213'; rr(g, -1.95, -1.05, 3.9, 2.1, 0.7); g.fill();
    g.fillStyle = hub; g.fillRect(-0.75, sd * 0.35 - 0.35, 1.5, 0.7);
    g.restore();
  }
  // scocca: scatola con gli spigoli appena smussati
  const shell = () => rr(g, -10, -5.1, 20, 10.2, 1.9);
  const gr = g.createLinearGradient(0, -5.1, 0, 5.1);
  gr.addColorStop(0, shade(body, kt * 0.82)); gr.addColorStop(0.16, shade(body, kt * 1.14)); gr.addColorStop(0.5, shade(body, 1.02)); gr.addColorStop(0.84, shade(body, kb * 1.14)); gr.addColorStop(1, shade(body, kb * 0.82));
  shell(); g.fillStyle = gr; g.fill();
  g.save(); shell(); g.clip();
  // portiera spaiata, lato guida (−y): azzurro-grigio sbiadito, con la maniglia
  g.fillStyle = shade(DOOR, kt * 1.1); g.beginPath(); g.moveTo(-3.5, -5.2); g.lineTo(2.7, -5.2); g.lineTo(2.4, -3.6); g.lineTo(-3.5, -3.6); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(16,10,8,0.6)'; g.lineWidth = 0.25; g.stroke();
  if (rank >= 3) { g.strokeStyle = st.trim; g.lineWidth = 0.22; g.beginPath(); g.moveTo(-3.2, -4.75); g.lineTo(2.3, -4.75); g.stroke(); }
  g.fillStyle = '#23272b'; g.fillRect(-2.9, -5.05, 1.1, 0.34);
  // l'altra portiera, del colore giusto: solo le fessure
  g.strokeStyle = 'rgba(16,10,8,0.5)'; g.beginPath(); g.moveTo(-3.5, 5.2); g.lineTo(-3.5, 3.6); g.lineTo(2.4, 3.6); g.lineTo(2.7, 5.2); g.stroke();
  // ruggine e ammaccature (spariscono dal Veterano in su)
  if (rank < 2) {
    const spots = rank === 0 ? [[6.6, 4.7, 1.1], [7.6, 5, 0.7], [-7.2, -4.8, 1.2], [-6.2, -5, 0.6], [-9.4, 2.6, 0.9], [5.4, -4.9, 0.7], [-9.6, -1.4, 0.5], [8.8, -2.6, 0.4]] : [[6.8, 4.8, 0.8], [-7, -4.9, 0.8], [-9.5, 2.5, 0.6]];
    for (const [x, y, r] of spots) for (let i = 0; i < 3; i++) { g.fillStyle = RUST[i]; g.beginPath(); g.ellipse(x + (i - 1) * r * 0.35, y + (i % 2 ? 0.2 : -0.15) * r, r * (1 - i * 0.22), r * (0.7 - i * 0.12), 0.4 * i, 0, 7); g.fill(); }
    // ammaccature: ombra e luce a mezzaluna
    for (const [x, y, r] of rank === 0 ? [[7, 2.3, 1.3], [-8.6, -3, 1.1], [-1, 4.4, 1]] : [[7, 2.3, 1.1]]) {
      g.fillStyle = 'rgba(20,8,8,0.35)'; g.beginPath(); g.ellipse(x, y, r, r * 0.7, 0.3, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,230,220,0.35)'; g.lineWidth = 0.3; g.beginPath(); g.ellipse(x + 0.2, y + 0.2, r * 0.9, r * 0.6, 0.3, 2.2, 4.4); g.stroke();
    }
  }
  g.restore();
  // cofano: bordo verso il parabrezza e due nervature
  g.strokeStyle = 'rgba(20,8,8,0.45)'; g.lineWidth = 0.3; g.beginPath(); g.moveTo(9.4, -4.3); g.lineTo(9.4, 4.3); g.stroke();
  g.strokeStyle = `rgba(255,235,225,${shiny ? 0.35 : 0.18})`; g.beginPath(); g.moveTo(4.4, -2.5); g.lineTo(9.1, -2.6); g.moveTo(4.4, 2.5); g.lineTo(9.1, 2.6); g.stroke();
  // fiamme sul cofano (Veterano; dorate per l'asso)
  if (rank >= 2 && !o.lite) {
    const pal = rank >= 3 ? st.ace : st.flame;
    for (const s of [1, -1]) { const fg = g.createLinearGradient(9.4, 0, 3, 0); fg.addColorStop(0, pal[0]); fg.addColorStop(0.5, pal[1]); fg.addColorStop(1, pal[2]); flame(g, 9.3, 6.4, s * 4.6, s, 2.6); g.fillStyle = fg; g.fill(); g.strokeStyle = rank >= 3 ? st.aceEdge : st.flameEdge; g.lineWidth = 0.25; g.stroke(); }
  }
  // parabrezza, con Villo alla guida (casco e mani sul volante)
  const ws = () => { g.beginPath(); g.moveTo(1.3, -3.9); g.lineTo(4, -4.3); g.lineTo(4, 4.3); g.lineTo(1.3, 3.9); g.closePath(); };
  ws(); g.fillStyle = GLASS; g.fill();
  if (o.villo) {
    g.save(); ws(); g.clip();
    g.strokeStyle = '#0b0b0c'; g.lineWidth = 0.5; g.beginPath(); g.arc(3.1, -2, 1.25, 0, 7); g.stroke();
    g.fillStyle = '#0d0c0c'; g.beginPath(); g.arc(3.2, -3, 0.55, 0, 7); g.arc(3.2, -1, 0.55, 0, 7); g.fill();
    drawHelmet(g, 1.6, -2, 1.75, 0);
    g.restore();
  }
  g.fillStyle = 'rgba(214,232,242,0.28)'; g.beginPath(); g.moveTo(2.2, 2.2); g.lineTo(3.6, 1.2); g.lineTo(3.6, 2.4); g.lineTo(2.4, 3.2); g.closePath(); g.fill();
  // finestrini laterali (quello di Villo abbassato) e lunotto
  g.fillStyle = GLASS; g.fillRect(-6.1, 3.2, 7.4, 0.45); g.fillStyle = '#0c0e10'; g.fillRect(-6.1, -3.65, 7.4, 0.45);
  g.beginPath(); g.moveTo(-6.3, -3.9); g.lineTo(-8.2, -3.6); g.lineTo(-8.2, 3.6); g.lineTo(-6.3, 3.9); g.closePath(); g.fillStyle = GLASS; g.fill();
  g.fillStyle = 'rgba(214,232,242,0.22)'; g.fillRect(-7.7, -2.6, 0.5, 2.2);
  // tetto: più sbiadito dal sole, con le grondaie
  const rg = g.createLinearGradient(0, -4, 0, 4); rg.addColorStop(0, shade(body, kt * 1.05)); rg.addColorStop(0.5, shade(body, 1.14)); rg.addColorStop(1, shade(body, kb * 1.05));
  g.fillStyle = rg; rr(g, -6.3, -3.2, 7.6, 6.4, 0.9); g.fill();
  if (rank < 2) { g.fillStyle = 'rgba(255,228,214,0.13)'; g.beginPath(); g.ellipse(-2.6, -1.4, 2.6, 1.6, 0.3, 0, 7); g.ellipse(0, 2.2, 1.4, 0.9, 0, 0, 7); g.fill(); }
  if (shiny) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.ellipse(-2.2 + ll[0], -1.6 + ll[1], 3.4, 0.7, -0.08, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(16,8,8,0.4)'; g.lineWidth = 0.25; g.strokeRect(-6.1, -3, 7.2, 6);
  // strisce da corsa del lato (dall'Esperto): cofano, tetto, portellone
  if (rank >= 1) {
    g.fillStyle = shade(col.body, 1.15);
    for (const sd of [-1, 1]) { g.fillRect(4.1, sd * 1.05 - 0.4, 5.2, 0.8); g.fillRect(-6.2, sd * 1.05 - 0.4, 7.4, 0.8); g.fillRect(-9.9, sd * 1.05 - 0.4, 1.6, 0.8); }
  }
  // portapacchi con la cassa (e il cannone del megalaser)
  drawRoof(g, owner, o, st);
  // gomito di Villo fuori dal finestrino
  if (o.villo) { g.fillStyle = SLEEVE; g.strokeStyle = 'rgba(8,6,5,0.85)'; g.lineWidth = 0.3; g.beginPath(); g.ellipse(0.3, -5.15, 1.6, 0.75, 0.15, 0, 7); g.fill(); g.stroke(); }
  // fanali dietro (uno rattoppato con il nastro), portellone
  for (const sd of [-1, 1]) { g.fillStyle = '#b3241c'; rr(g, -10.15, sd * 3.8 - 0.9, 0.8, 1.8, 0.3); g.fill(); g.fillStyle = '#e8b03a'; g.fillRect(-10.1, sd * 2.6 - 0.35, 0.6, 0.7); }
  if (rank === 0) { g.strokeStyle = '#cfc8a8'; g.lineWidth = 0.45; g.beginPath(); g.moveTo(-10.4, 2.7); g.lineTo(-9.4, 4.8); g.moveTo(-10.4, 4.8); g.lineTo(-9.4, 2.7); g.stroke(); }
  // calandra, fari tondi
  g.fillStyle = '#16181a'; g.fillRect(9.25, -2.3, 0.7, 4.6);
  g.strokeStyle = shiny ? '#c9ced3' : '#3a3e42'; g.lineWidth = 0.2; g.beginPath(); for (let y = -1.8; y <= 1.9; y += 0.9) { g.moveTo(9.3, y); g.lineTo(9.9, y); } g.stroke();
  for (const sd of [-1, 1]) {
    g.fillStyle = shiny ? '#e6eaee' : '#6c7176'; g.beginPath(); g.arc(9.25, sd * 3.6, 1.3, 0, 7); g.fill();
    g.fillStyle = '#f2ecd2'; g.beginPath(); g.arc(9.3, sd * 3.6, 0.95, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(9.05, sd * 3.6 - 0.35, 0.3, 0, 7); g.fill();
  }
  // paraurti: storto e legato con il fil di ferro, cromati dal Veterano (con i puntali d'oro per l'asso)
  if (shiny && !o.lite) { chromeBar(g, 9.9, -5.1, 0.95, 10.2); chromeBar(g, -10.75, -5, 0.85, 10); if (rank >= 3) { g.fillStyle = st.trim; for (const sd of [-1, 1]) { g.fillRect(9.9, sd * 4.6 - 0.5, 0.95, 1); g.fillRect(-10.75, sd * 4.5 - 0.5, 0.85, 1); } } }
  else {
    g.save(); g.translate(10.3, 0); g.rotate(0.07); g.fillStyle = '#2a2b2d'; rr(g, -0.5, -5.1, 1, 10.2, 0.4); g.fill(); g.restore();
    g.strokeStyle = '#8f8d84'; g.lineWidth = 0.16; g.beginPath(); g.moveTo(9.6, 3); for (let i = 0; i < 4; i++) { g.lineTo(10.75, 3.25 + i * 0.35); g.lineTo(9.6, 3.4 + i * 0.35); } g.stroke();
    g.fillStyle = '#2a2b2d'; rr(g, -10.75, -5, 0.85, 10, 0.4); g.fill();
  }
  if (rank >= 1 && !o.lite) for (const sd of [-1, 1]) { g.fillStyle = st.fog; g.beginPath(); g.arc(10.35, sd * 1.9, 0.42, 0, 7); g.fill(); }
  // scarico (cromato dal Veterano, doppio per l'asso), specchietti (a quello di destra ci si arriva dall'Esperto), antenna storta
  const pipe = sd => { if (shiny && !o.lite) chromePipe(g, -12, sd * 3 - 0.45, 1.6, 0.9); else { g.fillStyle = '#4b5056'; rr(g, -11.7, sd * 3 - 0.4, 1.2, 0.8, 0.3); g.fill(); g.fillStyle = '#0e0d0c'; g.beginPath(); g.arc(-11.65, sd * 3, 0.32, 0, 7); g.fill(); } };
  pipe(1); if (rank >= 3) pipe(-1);
  g.fillStyle = '#1c1e20'; g.fillRect(2.2, -5.9, 0.9, 0.9); if (rank >= 1) g.fillRect(2.2, 5, 0.9, 0.9);
  g.strokeStyle = '#2a2c2e'; g.lineWidth = 0.22; g.beginPath(); g.moveTo(-8.7, 3.4); g.lineTo(-10.6, 4.1); g.lineTo(-12.4, 5.3); g.stroke();
  // bordo d'oro dell'asso
  if (rank >= 3 && !o.lite) { shell(); g.strokeStyle = st.trimLo; g.lineWidth = 0.55; g.stroke(); g.strokeStyle = st.trim; g.lineWidth = 0.25; g.stroke(); }
  g.restore();
}
// Paraurti cromato (sbarra verticale nel riferimento della Vecchia, riflesso lungo x).
function chromeBar(g, x, y, w, h) { const cg = g.createLinearGradient(x, 0, x + w, 0); cg.addColorStop(0, CHROME[2]); cg.addColorStop(0.45, CHROME[0]); cg.addColorStop(1, CHROME[1]); g.fillStyle = cg; rr(g, x, y, w, h, 0.4); g.fill(); }
// Portapacchi con la cassa di legno; nel colpo finale la cassa si apre a libro, sale il cannone improvvisato (canna
// con le bobine di rame e il nastro adesivo, piatto che si accende) e si gira verso il boss.
// o.cannon: { open, ext, rel, glow, hot } (0–1, rel: angolo del boss nel riferimento della Vecchia).
function drawRoof(g, owner, o, st) {
  const c = o.cannon, rank = o.lite ? 0 : o.rank || 0, open = c ? c.open : 0;
  g.strokeStyle = rank >= 3 ? st.trimLo : '#26282a'; g.lineWidth = 0.5;
  g.beginPath(); for (const sd of [-1, 1]) { g.moveTo(-5.7, sd * 2.75); g.lineTo(0.7, sd * 2.75); } for (const x of [-5.3, 0.3]) { g.moveTo(x, -2.85); g.lineTo(x, 2.85); } g.stroke();
  // cassa
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-4.7, -1.9, 4, 4.3);
  if (open > 0) { g.fillStyle = '#16130f'; g.fillRect(-4.9, -2.1, 3.8, 4.2); }
  const wood = rank >= 2 ? '#7a6340' : '#6a5838';
  for (const sd of [-1, 1]) {
    const w = 2.1 * Math.cos(open * Math.PI * 0.62);
    if (Math.abs(w) < 0.05) continue;
    const y0 = sd * 2.1, y1 = sd * (2.1 - w);
    g.fillStyle = w > 0 ? wood : shade(wood, 0.6); g.fillRect(-4.9, Math.min(y0, y1), 3.8, Math.abs(w));
    g.strokeStyle = 'rgba(30,22,12,0.7)'; g.lineWidth = 0.18; g.beginPath(); for (const x of [-3.9, -2.9, -2]) { g.moveTo(x, y0); g.lineTo(x, y1); } g.stroke();
  }
  if (open < 0.1) { g.strokeStyle = '#2b241c'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-4.1, -2.2); g.lineTo(-4.1, 2.2); g.moveTo(-1.8, -2.2); g.lineTo(-1.8, 2.2); g.stroke(); g.strokeStyle = 'rgba(30,22,12,0.7)'; g.lineWidth = 0.2; g.strokeRect(-4.9, -2.1, 3.8, 4.2); }
  if (!c || c.ext <= 0) return;
  g.save(); g.translate(-3, 0); g.rotate(c.rel);
  const len = 3 + 10 * c.ext, k = c.glow;
  g.fillStyle = 'rgba(0,0,0,0.35)'; rr(g, 0.6, -0.6, len, 2.1, 0.6); g.fill();
  g.fillStyle = '#3a3f44'; g.beginPath(); g.arc(0, 0, 2, 0, 7); g.fill(); g.strokeStyle = '#7d858c'; g.lineWidth = 0.3; g.stroke();
  const bg = g.createLinearGradient(0, -1.05, 0, 1.05); bg.addColorStop(0, '#3c4247'); bg.addColorStop(0.4, '#b4bcc3'); bg.addColorStop(1, '#2f3438');
  g.fillStyle = bg; rr(g, 0, -1.05, len, 2.1, 0.6); g.fill();
  if (c.hot > 0) { g.fillStyle = `rgba(255,110,40,${(0.55 * c.hot).toFixed(3)})`; rr(g, len * 0.4, -1.05, len * 0.6, 2.1, 0.6); g.fill(); }
  g.fillStyle = '#a4aaae'; g.fillRect(len * 0.18, -1.15, 0.9, 2.3);
  for (let i = 1; i <= 3; i++) { const x = len * (0.3 + i * 0.15); g.fillStyle = '#b8692b'; g.fillRect(x - 0.35, -1.35, 0.7, 2.7); g.fillStyle = 'rgba(255,214,160,0.6)'; g.fillRect(x - 0.35, -1.35, 0.7, 0.5); }
  g.strokeStyle = '#b81f1f'; g.lineWidth = 0.3; g.beginPath(); g.moveTo(-1, 1.4); g.quadraticCurveTo(len * 0.3, 2.4, len * 0.45, 1.2); g.stroke();
  g.fillStyle = '#25292d'; g.beginPath(); g.arc(len, 0, 1.7, 0, 7); g.fill(); g.strokeStyle = '#9aa2a8'; g.lineWidth = 0.3; g.stroke();
  g.fillStyle = `rgba(255,255,255,${(0.25 + 0.75 * k).toFixed(3)})`; g.beginPath(); g.arc(len, 0, 0.9, 0, 7); g.fill();
  if (k > 0.02 && !o.lite) { g.globalCompositeOperation = 'lighter'; glow(g, len, 0, 3 + 7 * k, 0.5 + 0.5 * k, k > 0.6 && Math.floor(o.ct * 24) % 2 ? BLUE : CRIM); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
  g.restore();
}
// Casco di Villo visto dall'alto (rivolto verso +x): bianco con una striscia rossa e una azzurra, visiera scura davanti.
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


// Vecchia in campo. tf: trasformazione del mondo; v: assetto; o: { k, aq, night, lite, rm, run, dt, ct }.
export function drawVecchia(g, u, v, tf, o) {
  const sc = tf[0], rank = u.rank || 0, ca = Math.cos(v.a), sa = Math.sin(v.a), ex = sc * v.x + tf[1], ey = sc * v.y + tf[2];
  if (M.id !== u.id) { M.id = u.id; M.trail.length = 0; }
  let da = u.ang - v.a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  M.steer += (clamp(da * 2.2, -0.5, 0.5) - M.steer) * Math.min(1, o.dt * 10);
  if (o.run) motion(u, v, o);
  // scie dei fanali: rossa e azzurra, svaniscono in mezzo secondo
  if (!o.lite && M.trail.length > 1) {
    g.setTransform(sc, 0, 0, sc, tf[1], tf[2]); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    const T = M.trail, now = o.ct;
    for (const [side, c] of [[-3.8, '255,60,50'], [3.8, '90,200,255']]) {
      for (let i = 1; i < T.length; i++) {
        const A = T[i - 1], B = T[i], k = clamp(1 - (now - B.t) / 0.45, 0, 1); if (k <= 0) continue;
        g.globalAlpha = k * 0.7; g.strokeStyle = `rgb(${c})`; g.lineWidth = 1 + 2 * k;
        g.beginPath(); g.moveTo(A.x - Math.sin(A.a) * side, A.y + Math.cos(A.a) * side); g.lineTo(B.x - Math.sin(B.a) * side, B.y + Math.cos(B.a) * side); g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.lineCap = 'butt';
  }
  g.setTransform(ca * sc, sa * sc, -sa * sc, ca * sc, ex, ey);
  const inside = !(punch && punch.off);
  // aura rossa e azzurra (Villo incazzato), sotto la Vecchia
  if (!o.lite && fxq.q.glow) {
    const pu = o.rm ? 0.7 : 0.7 + 0.3 * Math.sin(o.ct * 11);
    g.globalCompositeOperation = 'lighter'; glow(g, 0, 0, 19 * pu, 0.3, CRIM); glow(g, 0, 0, 12, 0.25 * pu, BLUE); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  const C = cannonOf();
  const wob = o.rm || M.burn <= 0 ? 0 : Math.sin(o.ct * 22) * 0.07 * Math.min(1, M.burn);
  drawCar(g, u.owner, { rank, lite: o.lite, a: v.a, steer: o.rm ? 0 : M.steer, wob, villo: inside, night: o.night, ct: o.ct, cannon: C ? { ...C, rel: C.ang - v.a } : null });
  // abbaglianti dell'arrivo: due lampi
  if (M.hib > 0 && !o.lite) {
    const p = 1 - M.hib, on = p < 0.22 || (p > 0.4 && p < 0.62);
    if (on) { g.globalCompositeOperation = 'lighter'; for (const sd of [-1, 1]) { glow(g, 9.6, sd * 3.6, 5, 1, GLOW_W); glow(g, 24, sd * 6, 18, 0.55, BEAM); } g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
  }
  if (rank >= 3 && !o.lite && !o.rm) { const ph = (o.ct * 0.6) % 1; if (ph < 0.18) { const i = Math.floor(o.ct * 0.6) % 3; drawSparkle(g, [6, -3, -8.5][i], [-2.8, 2.4, -2][i], 3.6, Math.sin(ph / 0.18 * Math.PI)); } }
}
// Partenza da ferma e arrivo: sgommata (segni delle ruote dietro, fumo bianco delle gomme, coda che sbanda, fumo nero
// dallo scarico); in corsa lo scarico fuma sempre (nero quando accelera) e i fanali lasciano le scie.
function motion(u, v, o) {
  const c = Math.cos(v.a), s = Math.sin(v.a), q = dens();
  const W = (lx, ly) => [v.x + c * lx - s * ly, v.y + s * lx + c * ly];
  if (v.spd < 5) M.slowT += o.dt;
  else if (M.slowT > 0.4 && v.acc > 20) { M.slowT = 0; M.burn = Math.max(M.burn, 0.9); sfx('skid', v.x, v.y, u.owner); sfx('vecchiaRev', v.x, v.y, u.owner); }
  else if (v.spd > 20) M.slowT = 0;
  const [xe, ye] = W(-11.8, 3);
  if (M.burn > 0) {
    M.burn -= o.dt;
    for (const i of [0, 1]) {
      const [x, y] = W(-6.3, i ? 4.85 : -4.85), L = M.rl[i];
      if (L && Math.hypot(x - L[0], y - L[1]) > 1.2) { skidMark(L[0], L[1], x, y, v.a, 0, 0); M.rl[i] = [x, y]; } else if (!L) M.rl[i] = [x, y];
      if (!o.rm && Math.random() < o.dt * 26 * q) addP('smoke', x, y, -c * 18 + (Math.random() - 0.5) * 24, -s * 18 + (Math.random() - 0.5) * 24 - 4, 0.9 + Math.random() * 0.6, 4 + Math.random() * 3);
    }
    if (Math.random() < o.dt * 28 * q) addP('dsmoke', xe, ye, -c * 26 + (Math.random() - 0.5) * 14, -s * 26 + (Math.random() - 0.5) * 14 - 4, 0.9 + Math.random() * 0.5, 3 + Math.random() * 2.5);
  } else M.rl[0] = M.rl[1] = null;
  if (Math.random() < o.dt * (v.acc > 10 ? 16 : v.spd > 3 ? 7 : 2.5) * q) addP(v.acc > 10 ? 'dsmoke' : 'exh', xe, ye, -c * 12 + (Math.random() - 0.5) * 6, -s * 12 - 3, 0.7 + Math.random() * 0.5, 1.6 + Math.random() * 1.4);
  M.trailT -= o.dt;
  if (M.trailT <= 0) { M.trailT = 0.025; if (v.spd > 25) { const [x, y] = W(-10.2, 0); M.trail.push({ x, y, a: v.a, t: o.ct }); } }
  while (M.trail.length && (M.trail.length > 22 || o.ct - M.trail[0].t > 0.5)) M.trail.shift();
}
// Vecchia distrutta: scocca annerita con il tetto sfondato, la portiera spaiata staccata per terra, una ruota via, braci.
export function drawVecchiaWreck(g, w, t, TF, lo) {
  const S0 = TF[0], fade = w.t > w.life * 0.6 ? 1 - (w.t - w.life * 0.6) / (w.life * 0.4) : 1;
  const ca = Math.cos(w.a + 0.2), sa = Math.sin(w.a + 0.2);
  g.setTransform(S0 * ca, S0 * sa, -S0 * sa, S0 * ca, S0 * w.x + TF[1], S0 * w.y + TF[2]); g.globalAlpha = fade;
  if (!lo) { g.fillStyle = 'rgba(10,9,7,0.5)'; g.beginPath(); g.ellipse(0.5, 1, 14, 8, 0, 0, 7); g.fill(); }
  g.fillStyle = '#111'; for (const [x, y] of [[6.5, -4.9], [-6.3, -4.9], [-6.3, 4.9]]) { rr(g, x - 1.9, y - 1, 3.8, 2, 0.6); g.fill(); }
  g.fillStyle = '#241c19'; rr(g, -10, -5.1, 20, 10.2, 1.9); g.fill();
  g.fillStyle = '#3a2a24'; g.beginPath(); g.moveTo(-6.2, -3.8); g.lineTo(1.2, -3.4); g.lineTo(0.6, 3.9); g.lineTo(-6, 3.6); g.closePath(); g.fill();
  g.fillStyle = '#0c0a09'; g.beginPath(); g.ellipse(-2.6, 0.2, 2.6, 2, 0.3, 0, 7); g.fill();
  g.fillStyle = '#1a1412'; g.fillRect(4, -4.2, 5.2, 8.4);
  g.save(); g.translate(1, -8.4); g.rotate(-0.5); g.fillStyle = '#3d4a52'; g.fillRect(-3, -0.8, 6, 1.6); g.restore();
  g.save(); g.translate(9, 6.6); g.rotate(0.9); g.fillStyle = '#111'; rr(g, -1.9, -1, 3.8, 2, 0.6); g.fill(); g.restore();
  const bf = w.life * (w.burn || 0.3);
  if (w.t < bf) { g.fillStyle = '#ff8a3a'; g.globalAlpha = fade * (1 - w.t / bf) * (0.6 + 0.4 * Math.sin(t * 9 + (w.ph || 0))); g.beginPath(); g.arc(-2.6, 0.2, 1.6, 0, 7); g.arc(6, -1, 1.1, 0, 7); g.arc(-8, 2, 0.8, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.setTransform(S0, 0, 0, S0, TF[1], TF[2]);
}
// Icona della Vecchia (pannello, poligono): la Vecchia con Villo alla guida.
export function drawVecchiaIcon(g, owner, ang, rank = 0) {
  g.save(); g.rotate(ang); drawCar(g, owner, { rank, lite: false, villo: true, a: ang, ct: 0 }); g.restore();
}

/* ---------- arrivo ---------- */
// Eventi hero del motore: 'vecchia' (arrivo), 'laser' (megalaser), 'punch' (cazzotto), 'down' con vecchia: true.
export function vecchiaEvent(d) {
  if (!d) return;
  if (d.state === 'vecchia') arrive(d);
  else if (d.state === 'laser') startLaser(d);
  else if (d.state === 'punch') startPunch(d);
  else if (d.state === 'down') { M.wasVecchia = !!d.vecchia; if (d.vecchia) { punch = null; laser = null; bossZap(0, 0); endZoom(false); } }
  else if (d.state === 'back') M.wasVecchia = false;
}
function arrive(d) {
  const x = d.x, y = d.y, rm = reducedMotion(), q = dens(), u = d.eid ? ent(d.eid) : vecchiaUnit();
  M.arrivals++; M.burn = 1.5; M.hib = 1; M.wasVecchia = false; M.rl[0] = M.rl[1] = null;
  showBanner('ARRIVA LA VECCHIA DI VILLO', 'rage', 2);
  bigSfx('vecchiaHorn', x, y, 1); musicHit(0.6);
  shake(x, y, 4);
  if (!nearView(x, y, 300)) return;
  const a0 = u ? u.ang || 0 : 0;
  // sgommata in tondo: segni di gomma, fumo bianco delle gomme e nero dello scarico, un po' di polvere
  for (let i = 0; i < 20; i++) { const b0 = a0 + i / 20 * Math.PI * 2, b1 = b0 + Math.PI / 10; skidMark(x + Math.cos(b0) * 15, y + Math.sin(b0) * 12, x + Math.cos(b1) * 15, y + Math.sin(b1) * 12, b0 + Math.PI / 2, 0, 0); }
  for (let i = 0, n = Math.round(30 * q); i < n; i++) { const a = i / 30 * Math.PI * 2, v = 50 + Math.random() * 50; addP('smoke', x + Math.cos(a) * 14, y + Math.sin(a) * 11, Math.cos(a) * v, Math.sin(a) * v * 0.8 - 6, 1.4 + Math.random() * 0.8, 6 + Math.random() * 4); }
  for (let i = 0, n = Math.round(18 * q); i < n; i++) { const a = a0 + Math.PI + (Math.random() - 0.5) * 1.2, v = 30 + Math.random() * 50; addP('dsmoke', x + Math.cos(a) * 12, y + Math.sin(a) * 12, Math.cos(a) * v, Math.sin(a) * v - 8, 1.6 + Math.random() * 0.9, 4 + Math.random() * 4); }
  for (let i = 0, n = Math.round(14 * q); i < n; i++) { const a = Math.random() * 7, v = 70 + Math.random() * 60; addP('dust', x + Math.cos(a) * 14, y + Math.sin(a) * 11, Math.cos(a) * v, Math.sin(a) * v * 0.8, 1 + Math.random() * 0.5, 5 + Math.random() * 3); }
  for (let i = 0; i < 2; i++) push({ k: 'ering', x, y, life: 0.7 + i * 0.15, max: 0.7 + i * 0.15, d: i * 0.12, s: 60 - i * 10, c: FURY[[1, 3][i]] });
  if (!rm) fxs.fx.push({ k: 'light', x, y, life: 0.6, max: 0.6, s: 70 });
  stars(x, y - 6, 6, 36);
}
function stars(x, y, n, r) { if (fxq.level === 0) return; for (let i = 0; i < n; i++) { const a = Math.random() * 7, d = r * (0.3 + Math.random() * 0.7), L = 0.5 + Math.random() * 0.5; push({ k: 'star', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, life: L, max: L, s: 4 + Math.random() * 5, d: Math.random() * 0.3 }); } }

/* ---------- scritta grande ---------- */
function showBanner(text, cls, dur) {
  const host = document.getElementById('stage'); if (!host) return;
  if (!banner) { banner = document.createElement('div'); banner.id = 'vecchiaBanner'; banner.className = 'mbanner'; banner.setAttribute('aria-hidden', 'true'); banner.innerHTML = '<span></span>'; host.appendChild(banner); }
  banner.querySelector('span').textContent = text;
  banner.className = `mbanner ${cls}${reducedMotion() ? ' rm' : ''}`; banner.hidden = false; void banner.offsetWidth; banner.classList.add('in');
  bannerT = dur; M.banners++;
}
function hideBanner() { if (banner) { banner.hidden = true; banner.classList.remove('in'); } bannerT = 0; }

/* ---------- Clacson a palla ---------- */
const WAVE_S = 0.1;
// Eventi fx con vecchia: true. true se gestito qui.
export function vecchiaFx(e) {
  if (!e || !e.vecchia) return false;
  if (e.k === 'flash') {
    const u = vecchiaUnit(), v = u && poseOf(u.id), x = v ? v.x : u ? u.x : e.x, y = v ? v.y : u ? u.y : e.y;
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
// Scoppio del Clacson: anelli rossi, fulmini cremisi, palla di fuoco, scintille, stelle.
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
const PH = { off: 0.08, go: 0.2, charge: 0.45, hit: 0.68, back: 0.77, mount: 0.95 };
function startPunch(d) {
  const u = vecchiaUnit(), v = u && poseOf(u.id);
  // posizione della Vecchia: quella del motore (ferma per tutto il colpo finale); l'assetto disegnato solo se coincide
  const ux = d.x != null ? d.x : u ? u.x : 0, uy = d.y != null ? d.y : u ? u.y : 0, near = v && Math.hypot(v.x - ux, v.y - uy) < 12;
  // dopo il megalaser la Vecchia è già ferma lì: stessa posizione, niente seconda frenata
  const after = laser && laser.eid === d.eid && Math.hypot(laser.mx - ux, laser.my - uy) < 12;
  const mx = after ? laser.mx : near ? v.x : ux, my = after ? laser.my : near ? v.y : uy, ma = after ? laser.ma : near ? v.a : u ? u.ang || 0 : 0;
  const T0 = bossTarget(d.eid);
  punch = { st: S.time, T: d.t > 0 ? d.t : 2.8, eid: d.eid, key: (T0 && T0.key) || d.boss || 'colosso', mx, my, ma, tgt: T0, hit: false, off: false, charged: false, stage: '', ph: 0, fist: null, vx: mx, vy: my, vz: 0, va: ma };
  M.punches++;
  if (after) return;
  // frenata con sgommata
  const c = Math.cos(ma), s = Math.sin(ma);
  skidMark(mx - c * 16, my - s * 16, mx - c * 7, my - s * 7, ma, 0, 0);
  sfx('skid', mx, my, P);
  for (let i = 0, n = Math.round(12 * dens()); i < n; i++) addP('dsmoke', mx - c * 11, my - s * 9, -c * 20 + (Math.random() - 0.5) * 30, -s * 20 + (Math.random() - 0.5) * 30, 0.8 + Math.random() * 0.5, 3 + Math.random() * 2);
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
  if (!punch && !laserLive() && !kf) Z.back = true;
  const target = Z.back ? Z.z0 : Z.z1, oldZ = cam.z;
  cam.z += (target - cam.z) * Math.min(1, rdt * (Z.back ? 2.5 : 5));
  // centro sul punto della scena
  const cx = cam.x + view.cw / oldZ / 2, cy = cam.y + view.ch / oldZ / 2, k = Math.min(1, rdt * 4);
  const nx = cx + (Z.cx - cx) * k, ny = cy + (Z.cy - cy) * k;
  cam.x = nx - view.cw / cam.z / 2; cam.y = ny - view.ch / cam.z / 2;
  if (Z.back && Math.abs(cam.z - Z.z0) < 0.01 && (!kf || kf.landed)) { cam.z = Z.z0; zoom = null; }
}

/* ---------- il megalaser ---------- */
// Fasi in frazione della durata (HERO.vecchia.laser): la cassa si apre e il cannone sale, carica, fuoco, raffredda.
const LZ = { open: 0.2, charge: 0.55, fire: 0.97 };
// il raggio passa attraverso il boss e prosegue per BEYOND pixel, sempre più sottile
const BEYOND = 300;
const LASER_T = () => (HERO && HERO.vecchia && HERO.vecchia.laser) || 1.8;
const isWater = (x, y) => { const tx = ftile(x), ty = ftile(y); return tx < 0 || ty < 0 || tx >= MW || ty >= MH || terr[tx + ty * MW] === WATER; };
// d: evento hero 'laser' { boss, eid, x, y, t }. Con d.left (partita ripresa) si riparte dal punto giusto.
function startLaser(d) {
  const u = vecchiaUnit(), v = u && poseOf(u.id);
  const ux = d.x != null ? d.x : u ? u.x : 0, uy = d.y != null ? d.y : u ? u.y : 0, near = v && Math.hypot(v.x - ux, v.y - uy) < 12;
  const T = LASER_T(), T0 = bossTarget(d.eid), left = d.left != null ? clamp(d.left, 0, T) : d.t > 0 ? d.t : T;
  laser = { st: S.time - (T - left), T, eid: d.eid, key: (T0 && T0.key) || d.boss || 'colosso', mx: near ? v.x : ux, my: near ? v.y : uy, ma: near ? v.a : u ? u.ang || 0 : 0, tgt: T0, ang: 0, mz: null, tp: null, suck: [], ringT: 0, charged: false, fired: false, ended: false };
  aimLaser(laser);
  punch = null; M.lasers++;
  sfx('laserOpen', laser.mx, laser.my, P);
  // frenata: sgommata corta e fumo
  const c = Math.cos(laser.ma), s = Math.sin(laser.ma);
  if (!d.left) { for (const sd of [-1, 1]) skidMark(laser.mx - c * 14 - s * sd * 4.8, laser.my - s * 14 + c * sd * 4.8, laser.mx - c * 6 - s * sd * 4.8, laser.my - s * 6 + c * sd * 4.8, laser.ma, 0, 0); sfx('skid', laser.mx, laser.my, P); }
}
// Punti del raggio: perno del cannone sul tetto, bocca, bersaglio (il boss in volo si disegna più in alto).
function aimLaser(L) {
  const T0 = L.tgt || { x: L.mx + Math.cos(L.ma) * 80, y: L.my + Math.sin(L.ma) * 80, R: 24, air: false, alt: 0 };
  const px = L.mx - Math.cos(L.ma) * 3, py = L.my - Math.sin(L.ma) * 3;
  const tp = { x: T0.x, y: T0.y - (T0.air ? T0.alt * 0.15 : 0) };
  L.ang = Math.atan2(tp.y - py, tp.x - px);
  L.mz = { x: px + Math.cos(L.ang) * 13, y: py + Math.sin(L.ang) * 13 };
  L.tp = tp; L.R = T0.R || 24;
}
// Il cannone sul tetto (per drawCar): aperto, fuori, acceso, rovente. null se non c'è.
function cannonOf() {
  const L = laser; if (!L || !S) return null;
  const el = S.time - L.st, f = el / L.T, after = el - L.T;
  const ext = f <= 1 ? clamp((f - 0.06) / 0.12, 0, 1) : clamp(1 - after / 0.45, 0, 1);
  const open = f <= 1 ? clamp(f / 0.1, 0, 1) : clamp(1 - (after - 0.4) / 0.3, 0, 1);
  const glw = f < LZ.open ? 0 : f < LZ.charge ? (f - LZ.open) / (LZ.charge - LZ.open) : f < LZ.fire ? 1 : clamp(1 - (el - L.T * LZ.fire) / 0.3, 0, 1);
  const hot = f < LZ.charge ? 0 : clamp(1 - (el - L.T * LZ.charge) / 2.6, 0, 1);
  return { open, ext, ang: L.ang, glow: glw, hot };
}
const laserLive = id => !!(laser && S && (id == null || laser.eid === id) && S.time - laser.st < laser.T);
function laserTick(rdt) {
  const L = laser; if (!L || !S) return;
  const el = S.time - L.st, f = el / L.T, rm = reducedMotion(), q = dens(), lvl = fxq.level;
  if (el > L.T + 1.2) { laser = null; return; }
  if (f < LZ.charge) { const T0 = bossTarget(L.eid); if (T0) L.tgt = T0; aimLaser(L); }
  const mz = L.mz, tp = L.tp;
  // carica: sibilo che sale, anelli che si stringono sulla bocca, particelle risucchiate
  if (f >= LZ.open && !L.charged) { L.charged = true; sfx('laserCharge', mz.x, mz.y, P); musicDuck(0.35, 1.4); if (!rm) startZoom(L.mx, L.my, L.tgt); }
  if (f >= LZ.open && f < LZ.charge) {
    L.ringT -= rdt;
    if (L.ringT <= 0) { L.ringT = 0.11; push({ k: 'cring', x: mz.x, y: mz.y, life: 0.32, max: 0.32, s: 40, c: FURY[M.lasers + mfx.length & 1 ? 1 : 3] }); }
    if (lvl > 0) for (let i = 0, n = Math.min(4, Math.round(rdt * 70 * q + Math.random())); i < n && L.suck.length < 48; i++) L.suck.push({ a: Math.random() * 7, r0: 30 + Math.random() * 44, t0: el, life: 0.3 + Math.random() * 0.2, c: Math.random() < 0.5 ? 1 : 3 });
  }
  L.suck = L.suck.filter(p => el - p.t0 < p.life);
  if (f >= LZ.charge && !L.fired) fireLaser(L);
  // fuoco: il boss vibra, scintille e fumo dove colpisce
  if (L.fired && !L.ended) {
    bossZap(L.eid, rm ? 0 : 1.4 + Math.sin(el * 50) * 0.6);
    if (lvl > 0 && nearView(tp.x, tp.y, 120)) {
      for (let i = 0, n = Math.round(rdt * 140 * q + Math.random()); i < n; i++) { const a = L.ang + Math.PI + (Math.random() - 0.5) * 2.6, v = 120 + Math.random() * 260; addP('spark', tp.x, tp.y, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.35, 1.6); }
      if (Math.random() < rdt * 24 * q) addP('dsmoke', tp.x + (Math.random() - 0.5) * L.R, tp.y + (Math.random() - 0.5) * L.R, (Math.random() - 0.5) * 16, -18, 1.4 + Math.random(), 6 + Math.random() * 4);
      if (Math.random() < rdt * 30 * q) { const u = Math.random(); addP('spark', mz.x + (tp.x - mz.x) * u, mz.y + (tp.y - mz.y) * u, (Math.random() - 0.5) * 90, (Math.random() - 0.5) * 90, 0.25, 1.3); }
    }
  }
  if (f >= LZ.fire && L.fired && !L.ended) { L.ended = true; bossZap(0, 0); }
  // il cannone fuma mentre rientra
  if (L.ended && lvl > 0 && Math.random() < rdt * 16 * q) addP('smoke', mz.x, mz.y, (Math.random() - 0.5) * 8, -12, 1 + Math.random() * 0.6, 2.5 + Math.random() * 2);
}
function fireLaser(L) {
  L.fired = true; M.beams++;
  const rm = reducedMotion(), mz = L.mz, tp = L.tp, T0 = L.tgt;
  showBanner('MEGALASER!', 'laser', 1.2);
  bigSfx('laserBeam', tp.x, tp.y, 1); musicHit(0.8);
  shake(tp.x, tp.y, 9);
  if (!rm) flashA = Math.max(flashA, 0.3);
  fxs.fx.push({ k: 'light', x: tp.x, y: tp.y, life: 0.6, max: 0.6, s: 90 });
  // terreno bruciato lungo la linea, fino al boss (o fino all'acqua)
  const bx = T0 ? T0.x : tp.x, by = T0 ? T0.y : tp.y, ca = Math.cos(L.ang), sa = Math.sin(L.ang);
  const gx = bx + ca * BEYOND, gy = by + sa * BEYOND, d = Math.hypot(gx - mz.x, gy - mz.y), n = Math.max(1, Math.floor(d / 6));
  let ex = gx, ey = gy;
  for (let i = 1; i <= n; i++) { const x = mz.x + (gx - mz.x) * i / n, y = mz.y + (gy - mz.y) * i / n; if (isWater(x, y)) { ex = mz.x + (gx - mz.x) * (i - 1) / n; ey = mz.y + (gy - mz.y) * (i - 1) / n; break; } if (i % 2 === 0) scorchMark(x, y, 6 + Math.random() * 3, 0.4); }
  if (Math.hypot(ex - mz.x, ey - mz.y) > 6) push({ k: 'burn', x1: mz.x, y1: mz.y, x2: ex, y2: ey, life: 10, max: 10 });
  if (T0 && !T0.air && !T0.water) craterMark(bx, by, 18);
}
// Il raggio (sopra tutto, anche sopra il boss in volo): carica sulla bocca, raggio pulsante, bagliore sul boss.
function drawLaser(g, o) {
  const L = laser; if (!L || !L.mz || !S) return;
  const el = S.time - L.st, f = el / L.T, rm = o.rm, lite = o.lite || !fxq.q.glow, t = o.ct, M1 = L.mz, T = L.tp;
  g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  if (f >= LZ.open && f < LZ.charge + 0.03) {
    const k = clamp((f - LZ.open) / (LZ.charge - LZ.open), 0, 1);
    if (!lite) { glow(g, M1.x, M1.y, 8 + 22 * k, 0.5 + 0.5 * k, k > 0.5 && Math.floor(t * 20) % 2 ? BLUE : CRIM); glow(g, M1.x, M1.y, 3 + 7 * k, 0.9, GLOW_W); }
    else { g.globalAlpha = 0.9; g.fillStyle = '#fff'; g.beginPath(); g.arc(M1.x, M1.y, 1.5 + 2.5 * k, 0, 7); g.fill(); }
    for (const p of L.suck) {
      const a = (el - p.t0) / p.life; if (a >= 1) continue;
      const r = p.r0 * Math.pow(1 - a, 1.4), b = p.a + a * 1.4, x = M1.x + Math.cos(b) * r, y = M1.y + Math.sin(b) * r, dl = 3 + 6 * a;
      g.globalAlpha = Math.min(1, a * 3); g.strokeStyle = `rgb(${FURY[p.c]})`; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - Math.cos(b) * dl, y - Math.sin(b) * dl); g.stroke();
    }
  }
  if (L.fired) {
    const fe = el - L.T * LZ.charge, dur = L.T * (LZ.fire - LZ.charge), k = Math.min(1, fe / 0.06) * clamp((dur + 0.06 - fe) / 0.14, 0, 1);
    if (k > 0) {
      const front = Math.min(1, fe / 0.07), Ex = M1.x + (T.x - M1.x) * front, Ey = M1.y + (T.y - M1.y) * front;
      // oltre il boss: il raggio lo trapassa e prosegue, più sottile, fino a svanire
      if (front >= 1) {
        const far = Math.min(1, (fe - 0.07) / 0.12) * BEYOND, ux = Math.cos(L.ang), uy = Math.sin(L.ang), Fx = T.x + ux * far, Fy = T.y + uy * far;
        const pw = 12 * k * (rm ? 1 : 1 + 0.22 * Math.sin(t * 46));
        for (const [w, c, a] of [[pw * 2.2, '255,50,80', lite ? 0 : 0.1], [pw * 0.9, '255,120,150', 0.45], [pw * 0.4, '255,255,255', 0.9]]) {
          if (a <= 0) continue;
          const lg = g.createLinearGradient(T.x, T.y, Fx, Fy); lg.addColorStop(0, `rgba(${c},${a})`); lg.addColorStop(1, `rgba(${c},0)`);
          g.globalAlpha = 1; g.strokeStyle = lg; g.lineWidth = w; g.beginPath(); g.moveTo(T.x, T.y); g.lineTo(Fx, Fy); g.stroke();
        }
      }
      const pu = rm ? 1 : 1 + 0.22 * Math.sin(t * 46) + 0.1 * Math.sin(t * 17), W = 12 * pu * k;
      const dx = Ex - M1.x, dy = Ey - M1.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
      const line = (off, w, c, a) => { g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(M1.x + nx * off, M1.y + ny * off); g.lineTo(Ex + nx * off, Ey + ny * off); g.stroke(); };
      if (!lite) line(0, W * 3.4, 'rgb(255,50,80)', 0.12);
      line(W * 0.55, W * 0.9, 'rgb(255,46,40)', 0.6);
      line(-W * 0.55, W * 0.9, 'rgb(60,150,255)', 0.6);
      line(0, W * 1.1, 'rgb(255,190,215)', 0.6);
      line(0, W * 0.48, '#ffffff', 1);
      // eliche rossa e azzurra attorno al raggio
      if (!lite) for (const [ph, c] of [[0, '255,80,60'], [Math.PI, '110,200,255']]) {
        g.globalAlpha = 0.85; g.strokeStyle = `rgb(${c})`; g.lineWidth = 1.6; g.beginPath();
        for (let s = 0; s <= d; s += 5) { const off = Math.sin(s * 0.11 - (rm ? 0 : t * 30) + ph) * W * 0.8, x = M1.x + dx / d * s + nx * off, y = M1.y + dy / d * s + ny * off; if (s) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      }
      if (!lite) { glow(g, M1.x, M1.y, W * 1.4, 0.7 * k, GLOW_W); glow(g, M1.x, M1.y, W * 2.2, 0.35 * k, CRIM); }
      if (front >= 1) {
        const R = Math.max(L.R, 20);
        if (!lite) {
          // il boss si illumina: bagliore bianco e rosso/azzurro che si alternano
          glow(g, T.x, T.y, R * 1.5 * pu, 0.3 * k, Math.floor(t * 14) % 2 && !rm ? BLUE : CRIM);
          glow(g, T.x, T.y, W * 2 * pu, 0.55 * k, GLOW_W);
        }
        g.globalAlpha = 0.8 * k; g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); g.ellipse(T.x, T.y, W * 2.2 * (1 + (rm ? 0 : 0.3 * Math.sin(t * 30))), W * 1.9, 0, 0, 7); g.stroke();
      }
    }
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.lineCap = 'butt';
}

/* ---------- avanzamento ---------- */
// Rallentatore solo degli effetti attorno all'impatto (il gioco va avanti com'è).
export function vecchiaFxScale() {
  if (!punch || reducedMotion() || !S) return 1;
  const el = S.time - punch.st, hit = punch.T * PH.hit;
  return el > hit - 0.28 && el < hit + 0.4 ? 0.35 : 1;
}
export function updVecchia(dt, rdt) {
  const u = vecchiaUnit();
  // colpo finale già in corso senza il suo evento (partita ripresa): si riparte da qui con il tempo che resta
  if (u && u.punch && S) {
    const stg = u.punch.stage || 'punch';
    if (stg === 'laser' && !laserLive(u.punch.id) && u.punch.t > 0.3) startLaser({ eid: u.punch.id, left: u.punch.t, x: u.x, y: u.y });
    else if (stg === 'punch' && !punch && u.punch.t > 0.4) startPunch({ eid: u.punch.id, t: u.punch.t, x: u.x, y: u.y });
  }
  if (!u) { if (punch) punch = null; if (laser) { laser = null; bossZap(0, 0); } }
  if (M.hib > 0) M.hib = Math.max(0, M.hib - rdt);
  laserTick(rdt);
  punchTick(rdt);
  zoomTick(rdt);
  let j = 0; for (const f of mfx) { f.life -= dt; if (f.life > 0) mfx[j++] = f; } mfx.length = j;
  j = 0; for (const p of pend) { p.t -= dt; if (p.t > 0) pend[j++] = p; else furyBlast(p.x, p.y); } pend.length = j;
  flashA *= Math.exp(-rdt * 4);
  if (bannerT > 0) { bannerT -= rdt; if (bannerT <= 0) hideBanner(); }
}

/* ---------- disegno degli effetti ---------- */
// A terra (prima dei mezzi): le crepe dell'impatto, con il bagliore rosso nei primi secondi.
export function drawVecchiaGround(g, inView) {
  for (const f of mfx) {
    if (f.k === 'burn') {
      // solco bruciato del megalaser: nero, con la brace arancione nei primi secondi
      const age = f.max - f.life, a = Math.min(1, f.life / 3), grow = Math.min(1, age / 0.07), x2 = f.x1 + (f.x2 - f.x1) * grow, y2 = f.y1 + (f.y2 - f.y1) * grow;
      if (!inView((f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2, Math.hypot(f.x2 - f.x1, f.y2 - f.y1) / 2 + 20)) continue;
      g.lineCap = 'round'; g.beginPath(); g.moveTo(f.x1, f.y1); g.lineTo(x2, y2);
      g.strokeStyle = `rgba(14,10,8,${(0.55 * a).toFixed(3)})`; g.lineWidth = 9; g.stroke();
      g.strokeStyle = `rgba(30,20,14,${(0.6 * a).toFixed(3)})`; g.lineWidth = 4; g.stroke();
      if (age < 4) { const e = 1 - age / 4; g.globalCompositeOperation = 'lighter'; g.strokeStyle = `rgba(255,${90 + 80 * e | 0},40,${(0.8 * e).toFixed(3)})`; g.lineWidth = 1.6 + 1.6 * e; g.stroke(); g.globalCompositeOperation = 'source-over'; }
      g.lineCap = 'butt'; continue;
    }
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
// Fusione additiva (dopo il fumo): onde del clacson, anelli, fulmini, anelli della carica, stelle, scintille del pugno.
export function drawVecchiaFx(g, inView, t) {
  if (!mfx.length) return;
  g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  for (const f of mfx) {
    const k = f.life / f.max, p = 1 - k;
    if (f.k === 'wave') {
      // onde del clacson: archi a zig-zag gialli che corrono dalla Vecchia al bersaglio
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
      for (let i = 0; i < 5; i++) {
        const q = p * 1.5 - i * 0.12; if (q <= 0.04 || q >= 1) continue;
        const r = d * q, sp = 0.34 * (1 - 0.4 * q) + 3 / r, al = Math.min(1, (1 - q) * 1.6) * Math.min(1, q * 6), n = 9;
        g.beginPath();
        for (let j = 0; j <= n; j++) { const b = a - sp + (2 * sp) * j / n, rr2 = r + (j % 2 ? 3.2 : -3.2) * (1 - q * 0.5); const px = f.x1 + Math.cos(b) * rr2, py = f.y1 + Math.sin(b) * rr2; if (j) g.lineTo(px, py); else g.moveTo(px, py); }
        g.globalAlpha = al * 0.6; g.strokeStyle = `rgb(${HORN[1]})`; g.lineWidth = 4.4; g.stroke();
        g.globalAlpha = al; g.strokeStyle = `rgb(${HORN[0]})`; g.lineWidth = 1.8; g.stroke();
        g.strokeStyle = `rgb(${HORN[2]})`; g.lineWidth = 0.6; g.stroke();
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
    } else if (f.k === 'cring') {
      // anelli della carica del megalaser: si stringono sulla bocca del cannone
      if (!inView(f.x, f.y, f.s)) continue;
      const R = f.s * k + 2; g.globalAlpha = Math.min(1, p * 3) * 0.9; g.strokeStyle = `rgb(${f.c})`; g.lineWidth = 1 + 2.4 * p;
      g.beginPath(); g.ellipse(f.x, f.y, R, R * 0.86, 0, 0, 7); g.stroke();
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
// Sopra tutto (anche sopra il boss in volo): il raggio del megalaser e Villo a piedi durante il cazzotto.
export function drawVecchiaTop(g, o) {
  drawLaser(g, o);
  drawPunch(g, o);
}
// Villo a piedi durante il cazzotto, con l'aura, le scie del salto e il pugno.
function drawPunch(g, o) {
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
export function drawVecchiaFlash(g, w, h) {
  if (flashA <= 0.01) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgba(255,255,255,${(0.85 * flashA).toFixed(3)})`; g.fillRect(0, 0, w, h);
}
// Luci della notte: aura, onde, anelli, carica e raggio del megalaser, pugno.
export function vecchiaLights() {
  const out = [], u = vecchiaUnit();
  if (u) { const v = poseOf(u.id); out.push([v ? v.x : u.x, v ? v.y : u.y, 46, 0.5]); }
  for (const f of mfx) { const k = f.life / f.max; if (f.k === 'ering' && !f.d) out.push([f.x, f.y, f.s * 2, k]); else if (f.k === 'wave') out.push([f.x1, f.y1, 40, k * 0.6]); else if (f.k === 'burn' && f.max - f.life < 4) out.push([(f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2, 60, 0.4]); }
  const L = laser;
  if (L && L.mz && S) {
    const f = (S.time - L.st) / L.T;
    if (f >= LZ.open && f < LZ.charge) out.push([L.mz.x, L.mz.y, 50, 0.4 + 0.5 * (f - LZ.open) / (LZ.charge - LZ.open)]);
    else if (L.fired && !L.ended) { const n = 4; for (let i = 0; i <= n; i++) out.push([L.mz.x + (L.tp.x - L.mz.x) * i / n, L.mz.y + (L.tp.y - L.mz.y) * i / n, 90, 0.9]); }
  }
  if (punch && punch.V && punch.off) out.push([punch.V.x, punch.V.y - punch.V.z, 60, 0.8]);
  return out;
}

/* ---------- per l'interfaccia e i test ---------- */
// La Vecchia c'era quando Villo è andato giù (il pulsante mostra «Macchina tra N s»).
export const vecchiaWasDown = () => M.wasVecchia;
export function vecchiaState() {
  const u = vecchiaUnit(), p = punch, el = p && S ? S.time - p.st : 0, f = p ? el / p.T : 0;
  const stage = !p ? null : f < PH.off ? 'frenata' : f < PH.go ? 'scende' : f < PH.charge ? 'scatto' : f < PH.hit ? 'carica' : f < PH.back ? 'impatto' : f < PH.mount ? 'torna' : 'risale';
  const L = laser, lf = L && S ? (S.time - L.st) / L.T : 0;
  const lstage = !L ? null : lf < LZ.open ? 'apre' : lf < LZ.charge ? 'carica' : lf < LZ.fire ? 'fuoco' : 'raffredda';
  const C = cannonOf();
  return {
    present: !!u, id: u ? u.id : 0, x: u ? u.x : null, y: u ? u.y : null, rank: u ? u.rank || 0 : 0, punching: !!(u && u.punch), engineStage: u && u.punch ? u.punch.stage || null : null,
    laser: L ? { key: L.key, eid: L.eid, stage: lstage, f: +lf.toFixed(2), fired: L.fired, beam: !!(L.fired && !L.ended), muzzle: L.mz ? [Math.round(L.mz.x), Math.round(L.mz.y)] : null, tgt: L.tp ? [Math.round(L.tp.x), Math.round(L.tp.y)] : null, cannon: C ? { open: +C.open.toFixed(2), ext: +C.ext.toFixed(2), glow: +C.glow.toFixed(2) } : null } : null,
    punch: p ? { key: p.key, eid: p.eid, stage, f: +f.toFixed(2), hit: p.hit, off: p.off, villo: p.V ? { x: Math.round(p.V.x), y: Math.round(p.V.y), z: Math.round(p.V.z), pose: p.V.pose } : null, car: [Math.round(p.mx), Math.round(p.my)], tgt: p.tgt ? [Math.round(p.tgt.x), Math.round(p.tgt.y), Math.round(p.tgt.R)] : null } : null,
    arrivals: M.arrivals, lasers: M.lasers, beams: M.beams, punches: M.punches, impacts: M.impacts, shots: M.shots, booms: M.booms, wasDown: M.wasVecchia,
    fx: mfx.length, kinds: [...new Set(mfx.map(q => q.k))], pending: pend.length, banner: banner && !banner.hidden ? banner.textContent : null, banners: M.banners,
    burnout: +Math.max(0, M.burn).toFixed(2), highBeams: M.hib > 0, trail: M.trail.length, zoom: !!zoom, slow: vecchiaFxScale() < 1, flash: +flashA.toFixed(2),
  };
}
