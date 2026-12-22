// Segni che restano sul terreno. Crateri e bruciature si timbrano una volta sui pezzi di terreno già cotti (nessun
// costo per fotogramma) e si ricordano, fino a un tetto, per ritimbrarli sui pezzi cotti di nuovo (cambio di livello).
// Impronte dei cingoli e solchi delle ruote stanno su una tela a metà risoluzione grande quanto la mappa, che sbiadisce
// piano (minuti) e si disegna con un solo drawImage, solo nei livelli che hanno le impronte. Solo disegno.
import { TILE, MW, MH, WATER, ROAD, CITY, CHASSIS, PROPS, P, S, terr, ent, canSee, ftile, mulberry32 } from '../engine/index.js';
import { SUN } from './look.js';
import { unitDims } from './dims.js';
import { paintChunks, setChunkPainter } from './terrain.js';

const DK = 0.5, FADE_S = 2, FADE_A = 0.03, MAX_MARKS = 220;
let dc = null, dg = null, used = false, fadeT = 0, pruneT = 0, seq = 1;
const last = new Map(), marks = [];
const soft = t => t !== WATER && t !== ROAD && t !== CITY;
const terrAt = (x, y) => { const tx = ftile(x), ty = ftile(y); return tx >= 0 && ty >= 0 && tx < MW && ty < MH ? terr[tx + ty * MW] : WATER; };

/* ---------- crateri e bruciature ---------- */
// Bruciatura: chiazza scura sfumata (a: intensità). Cratere: in più fondo scuro, bordo rialzato chiaro dal lato del
// sole, bordo in ombra dall'altro, terra smossa attorno (numeri casuali dal seme del segno: si ridisegna uguale).
function paint(g, m) {
  const gr = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 1.2);
  gr.addColorStop(0, `rgba(16,12,8,${m.a + 0.15})`); gr.addColorStop(0.55, `rgba(26,20,14,${m.a * 0.8})`); gr.addColorStop(1, 'rgba(26,20,14,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(m.x, m.y, m.r * 1.2, 0, 7); g.fill();
  if (!m.crater) return;
  const R = m.r * 0.45, sa = Math.atan2(SUN.sy, SUN.sx), r = mulberry32(m.seed);
  g.fillStyle = 'rgba(10,8,6,0.8)'; g.beginPath(); g.arc(m.x, m.y, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(150,126,92,0.6)'; g.lineWidth = 2; g.beginPath(); g.arc(m.x, m.y, R + 1, sa - 2, sa + 0.6); g.stroke();
  g.strokeStyle = 'rgba(20,16,10,0.5)'; g.lineWidth = 1.4; g.beginPath(); g.arc(m.x, m.y, R + 0.6, sa + 0.9, sa + 3.6); g.stroke();
  for (let i = 0; i < 12; i++) { const a = r() * 7, d = R + 2 + r() * R * 1.6; g.fillStyle = r() < 0.5 ? 'rgba(120,98,70,0.6)' : 'rgba(30,24,16,0.6)'; g.fillRect(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, 1.6, 1.6); }
}
function add(m) {
  if (marks.length >= MAX_MARKS) marks.shift();
  marks.push(m);
  paintChunks(m.x, m.y, m.r * 1.2, g => paint(g, m));
}
// Ritimbra i segni su un pezzo appena cotto (x0..x1, y0..y1 in coordinate del mondo).
setChunkPainter((g, x0, y0, x1, y1) => {
  for (const sc of scars) if (sc.x + sc.R * 1.15 > x0 && sc.x - sc.R * 1.15 < x1 && sc.y + sc.R * 1.15 > y0 && sc.y - sc.R * 1.15 < y1) { paintScar(g, sc); for (const tr of sc.trees) paintTrunk(g, sc, tr); }
  for (const m of marks) if (m.x + m.r * 1.2 > x0 && m.x - m.r * 1.2 < x1 && m.y + m.r * 1.2 > y0 && m.y - m.r * 1.2 < y1) paint(g, m);
});

/* ---------- cicatrici dell'atomica ---------- */
// Terreno bruciato nel raggio del danno (più scuro verso il centro, con i raggi delle bruciature che partono dal centro),
// cratere grande con il bordo rialzato e crateri minori, alberi abbattuti (tronchi carbonizzati stesi verso l'esterno,
// cenere al posto della chioma). Fuori dal tetto dei segni normali: restano tutta la partita (al più MAX_SCARS).
const scars = [], MAX_SCARS = 12;
function paintScar(g, sc) {
  const { x, y, R } = sc, r = mulberry32(sc.seed);
  let gr = g.createRadialGradient(x, y, 0, x, y, R * 1.12);
  gr.addColorStop(0, 'rgba(14,11,8,0.9)'); gr.addColorStop(0.4, 'rgba(26,19,12,0.8)'); gr.addColorStop(0.8, 'rgba(44,32,20,0.55)'); gr.addColorStop(1, 'rgba(52,40,26,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, R * 1.12, 0, 7); g.fill();
  // raggi: strisce scure dal centro verso il bordo, come lasciate dal soffio
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const a = r() * 7, r0 = R * (0.25 + r() * 0.2), r1 = R * (0.7 + r() * 0.4);
    g.strokeStyle = `rgba(10,8,6,${(0.12 + r() * 0.16).toFixed(3)})`; g.lineWidth = 2 + r() * 6;
    g.beginPath(); g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); g.stroke();
  }
  g.lineCap = 'butt';
  // anello di terra chiara rovesciata attorno al cratere
  const C = Math.min(70, R * 0.3), sa = Math.atan2(SUN.sy, SUN.sx);
  gr = g.createRadialGradient(x, y, C * 0.8, x, y, C * 1.9); gr.addColorStop(0, 'rgba(128,104,74,0.55)'); gr.addColorStop(1, 'rgba(128,104,74,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, C * 1.9, 0, 7); g.fill();
  gr = g.createRadialGradient(x - C * 0.2, y - C * 0.2, C * 0.1, x, y, C);
  gr.addColorStop(0, 'rgba(6,5,4,0.95)'); gr.addColorStop(0.7, 'rgba(20,16,12,0.92)'); gr.addColorStop(1, 'rgba(40,32,24,0.85)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, C, 0, 7); g.fill();
  g.strokeStyle = 'rgba(160,134,98,0.7)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, C + 2, sa - 2, sa + 0.6); g.stroke();
  g.strokeStyle = 'rgba(12,10,6,0.6)'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, C + 1.5, sa + 0.9, sa + 3.6); g.stroke();
  // vetro fuso sul fondo e crateri minori sparsi
  g.fillStyle = 'rgba(70,110,90,0.25)'; g.beginPath(); g.ellipse(x + C * 0.15, y + C * 0.1, C * 0.35, C * 0.25, 0.5, 0, 7); g.fill();
  for (let i = 0; i < 9; i++) {
    const a = r() * 7, d = C * 1.6 + r() * R * 0.55, cr = 5 + r() * 9, cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d;
    g.fillStyle = 'rgba(10,8,6,0.75)'; g.beginPath(); g.arc(cx, cy, cr, 0, 7); g.fill();
    g.strokeStyle = 'rgba(140,116,84,0.5)'; g.lineWidth = 1.4; g.beginPath(); g.arc(cx, cy, cr + 1, sa - 2, sa + 0.6); g.stroke();
  }
}
// Albero abbattuto: cenere grigia dove c'era la chioma, tronco carbonizzato steso nella direzione del soffio.
function paintTrunk(g, sc, tr) {
  const a = Math.atan2(tr.cy - sc.y, tr.cx - sc.x), L = tr.R * 1.6 + 3, c = Math.cos(a), s = Math.sin(a);
  g.fillStyle = 'rgba(58,54,48,0.85)'; g.beginPath(); g.arc(tr.cx, tr.cy, tr.R * 1.05, 0, 7); g.fill();
  g.fillStyle = 'rgba(110,104,96,0.45)'; g.beginPath(); g.arc(tr.cx - 1, tr.cy - 1, tr.R * 0.6, 0, 7); g.fill();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 3; g.beginPath(); g.moveTo(tr.cx + 1, tr.cy + 1.5); g.lineTo(tr.cx + c * L + 1, tr.cy + s * L + 1.5); g.stroke();
  g.strokeStyle = '#1a1612'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(tr.cx, tr.cy); g.lineTo(tr.cx + c * L, tr.cy + s * L); g.stroke();
  g.strokeStyle = '#3a2e24'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(tr.cx + c * L * 0.5, tr.cy + s * L * 0.5); g.lineTo(tr.cx + c * L * 0.7 - s * 3, tr.cy + s * L * 0.7 + c * 3); g.stroke();
  g.fillStyle = 'rgba(255,120,40,0.5)'; g.fillRect(tr.cx + c * L * 0.3 - 0.6, tr.cy + s * L * 0.3 - 0.6, 1.2, 1.2);
  g.lineCap = 'butt';
}
// Nuova cicatrice: si timbra subito e si ricorda (per i pezzi ricotti); gli alberi si aggiungono con scarTree.
export function nukeScar(x, y, R) {
  const sc = { x, y, R, trees: [], seed: (seq++ * 104729) >>> 0 };
  if (scars.length >= MAX_SCARS) scars.shift();
  scars.push(sc);
  paintChunks(x, y, R * 1.15, g => paintScar(g, sc));
  return sc;
}
export function scarTree(sc, tr) { if (!sc) return; sc.trees.push(tr); paintChunks(tr.cx, tr.cy, tr.R * 2, g => paintTrunk(g, sc, tr)); }
export const scarCount = () => scars.length;
export function scorchMark(x, y, r, a = 0.55) { if (terrAt(x, y) !== WATER) add({ x, y, r, a, crater: false, seed: seq++ }); }
// Su strade e città solo la bruciatura (l'asfalto si annerisce ma non si buca); sull'acqua niente.
export function craterMark(x, y, r) { const t = terrAt(x, y); if (t !== WATER) add({ x, y, r, a: 0.5, crater: soft(t), seed: (seq++ * 7919) >>> 0 }); }

/* ---------- impronte ---------- */
export function resetDecals() {
  marks.length = 0; scars.length = 0;
  if (!dc) { dc = document.createElement('canvas'); dc.width = MW * TILE * DK; dc.height = MH * TILE * DK; dg = dc.getContext('2d'); }
  dg.setTransform(1, 0, 0, 1, 0, 0); dg.globalCompositeOperation = 'source-over'; dg.clearRect(0, 0, dc.width, dc.height);
  used = false; fadeT = pruneT = 0; last.clear();
}
// Per ogni mezzo in vista che si è spostato di almeno step pixel, un tratto di cingoli (con le maglie) o di ruote
// dietro di lui. Sull'acqua solo la scia (wake, per gli hovercraft); su asfalto e città niente. step 0: niente impronte
// (e la tela si svuota, così non si disegna più).
function bossTracks(u, len) {
  const c = Math.cos(u.ang), s = Math.sin(u.ang);
  dg.setTransform(c * DK, s * DK, -s * DK, c * DK, u.x * DK, u.y * DK);
  dg.fillStyle = 'rgba(30,24,14,0.24)';
  for (const sd of [-1, 1]) dg.fillRect(-len / 2, sd * 38 - 7, len, 14);
  used = true;
}
export function stampTracks(dt, step, wake) {
  if (!dg || !S) return;
  if (!step) { if (used) { used = false; dg.setTransform(1, 0, 0, 1, 0, 0); dg.clearRect(0, 0, dc.width, dc.height); } return; }
  if ((fadeT += dt) > FADE_S && used) {
    fadeT = 0; dg.setTransform(1, 0, 0, 1, 0, 0);
    dg.globalCompositeOperation = 'destination-out'; dg.fillStyle = `rgba(0,0,0,${FADE_A})`;
    dg.fillRect(0, 0, dc.width, dc.height); dg.globalCompositeOperation = 'source-over';
  }
  if ((pruneT += dt) > 5) { pruneT = 0; for (const id of last.keys()) if (!ent(id)) last.delete(id); }
  for (const u of S.ents) {
    if (u.kind !== 'unit' || u.dead) continue;
    const l = last.get(u.id);
    if (!l) { last.set(u.id, [u.x, u.y]); continue; }
    const dx = u.x - l[0], dy = u.y - l[1], d2 = dx * dx + dy * dy;
    if (d2 < step * step) continue;
    l[0] = u.x; l[1] = u.y;
    if (d2 > 1600 || (u.owner !== P && !canSee(P, u))) continue;
    // gli aerei non lasciano impronte (né scia sull'acqua)
    if (u.air || u.bomber || (u.d && PROPS[u.d.p] && PROPS[u.d.p].air)) continue;
    // superboss: solo il Colosso lascia due solchi larghi (il treno corre sui binari, il Leviatano sull'acqua)
    if (u.boss) { if (/coloss/i.test(String(u.boss)) && soft(terrAt(u.x, u.y))) bossTracks(u, Math.min(Math.sqrt(d2), 2 * step) + 1); continue; }
    if (!u.d) continue;
    const p = u.builder ? 'W' : u.d.p, t = terrAt(u.x, u.y);
    if (p === 'V') { if (t === WATER && wake) wake(u); continue; }
    if (!soft(t)) continue;
    const c = Math.cos(u.ang), s = Math.sin(u.ang), W = u.builder ? 12 : unitDims(u).W, len = Math.min(Math.sqrt(d2), 2 * step) + 1;
    const off = W / 2 + (p === 'TR' ? 1.5 : 0.5), w = p === 'W' ? 2.2 : p === 'TR' ? 5.5 : p === 'T' ? 4 : 3.4;
    dg.setTransform(c * DK, s * DK, -s * DK, c * DK, u.x * DK, u.y * DK);
    dg.fillStyle = p === 'W' ? 'rgba(30,24,14,0.16)' : 'rgba(30,24,14,0.2)';
    dg.fillRect(-len + 3, -off - w / 2, len, w); dg.fillRect(-len + 3, off - w / 2, len, w);
    if (p !== 'W') { dg.fillStyle = 'rgba(20,16,10,0.18)'; for (let x = -len + 3; x < 3; x += 2.4) { dg.fillRect(x, -off - w / 2, 0.8, w); dg.fillRect(x, off - w / 2, 0.8, w); } }
    used = true;
  }
}
// Segni di gomma di una sgommata (Macchina di Villo): due strisce scure dietro le ruote motrici, dal punto di prima
// (x0, y0) a quello di adesso; restano anche sull'asfalto. a: direzione della macchina; wx, wy: posizione delle ruote
// dietro nel suo riferimento. Solo nei livelli che hanno le impronte (la tela si svuota negli altri).
export function skidMark(x0, y0, x1, y1, a, wx, wy) {
  if (!dg || terrAt(x1, y1) === WATER) return;
  const c = Math.cos(a), s = Math.sin(a);
  dg.setTransform(DK, 0, 0, DK, 0, 0); dg.strokeStyle = 'rgba(12,11,10,0.5)'; dg.lineWidth = 2.1; dg.lineCap = 'round'; dg.beginPath();
  for (const sd of [-1, 1]) { const ox = c * wx - s * sd * wy, oy = s * wx + c * sd * wy; dg.moveTo(x0 + ox, y0 + oy); dg.lineTo(x1 + ox, y1 + oy); }
  dg.stroke(); dg.lineCap = 'butt'; used = true;
}
// Disegna la parte della tela delle impronte nel rettangolo del mondo x0..x1, y0..y1 (niente se è vuota).
export function drawDecals(g, x0, y0, x1, y1) {
  if (!used || x1 <= x0 || y1 <= y0) return;
  g.drawImage(dc, x0 * DK, y0 * DK, (x1 - x0) * DK, (y1 - y0) * DK, x0, y0, x1 - x0, y1 - y0);
}
