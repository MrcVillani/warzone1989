// Superboss delle operazioni speciali (piano 11, fase C): comparsa, movimento, armi, danni alle parti, fasi e fine.
// Dati in BOSSES e BOSS_RULES (data.js); l'entità si crea con makeBoss (world.js). Un boss è un mezzo del Direttorio
// (kind 'unit') con boss: id; i campi sono descritti in makeBoss. In più, secondo il boss:
//   Colosso: goal ({id, x, y}: edificio del giocatore verso cui avanza), retgt (secondi al prossimo cambio di meta);
//   Treno: s (posizione della locomotiva sulla ferrovia, pixel dall'inizio), dir (1 o −1), wait (sosta al capolinea);
//     le parti distrutte (vagoni staccati) hanno wx, wy: punto in cui si sono fermate;
//   Leviatano: wp ([x, y] meta in acqua), diveEnd (secondo di gioco della riemersione, con sub: true);
//   Fortezza: tx, ty, w, h, fixed (occupa le caselle), nextNuke (secondo di gioco del prossimo bombardiere), bomberId,
//     nukeK (moltiplicatore dell'attesa);
//   Avvoltoio: goal, lastGoal, nextBomb, drops ([{x, y, t}]: bombe a tappeto in caduta, esplodono al secondo t).
// Ogni parte ha anche rot: direzione del suo scafo (per il treno quella del binario; per gli altri quella del boss).
// Il comportamento non usa Math.random se in partita non c'è un boss, così le altre partite restano identiche.
import { TILE, MW, MH, N, P, E, WATER, WALKABLE, BUILDABLE, BOSSES, BOSS_RULES, HERO, HERO_POWER, NUKE, UNIT_CAP } from './data.js';
import { S, terr, occ, depIdx, emit, ent, canSee, canHit, bossReach, makeBoss, makeUnit, markOcc, homeOf, railAt, railLength, railNearest } from './world.js';
import { findPath, passable, formation } from './path.js';
import { fire, edist, kill, damageAfterArmor, explodeAt } from './combat.js';
import { followPath, flyTo } from './sim.js';
import { cmdMove, unitCount, orderNuke } from './orders.js';
import { aiDesign, nukeTarget } from './ai.js';
import { bomberOut, nukeDrop } from './nuke.js';
import { sbHit, sbHold, sbStay } from './sandbox.js';
import { turnToward, angDiff, ftile, gridRef } from './util.js';

const sector = (x, y) => gridRef(ftile(x), ftile(y));
const ev = (b, state, extra) => Object.assign({ id: b.boss, eid: b.id, state, phase: b.phase, x: b.x, y: b.y }, extra);

/* ---------- vita ---------- */
// Vita del boss per la barra: punti dello scafo più quelli delle parti intere; max = scafo più tutte le parti.
export function bossLife(b) {
  let hp = Math.max(0, b.hp), max = b.max;
  for (const p of b.parts) { max += p.max; if (!p.dead) hp += Math.max(0, p.hp); }
  return { hp, max, frac: max > 0 ? hp / max : 0 };
}
// Il boss vivo della partita (il primo, se ce n'è più d'uno, come nel poligono); null se non c'è.
export function bossOf() { return (S && S.ents.find(e => e.boss && !e.dead)) || null; }

/* ---------- mappe di supporto (fuori da S: si ricalcolano dopo un caricamento) ---------- */
let wideFor = null, wideG = null, deepFor = null, deepG = null;
// Caselle in cui il Colosso (3×3) non passa: quelle con terreno non percorribile a meno di una casella.
function wideAvoid() {
  if (wideFor === terr) return wideG;
  wideFor = terr; wideG = new Uint8Array(N);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    let bad = 0;
    for (let dy = -1; dy <= 1 && !bad; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= MW || Y >= MH || !WALKABLE[terr[X + Y * MW]]) { bad = 1; break; }
    }
    wideG[x + y * MW] = bad;
  }
  return wideG;
}
// Acqua profonda (per il Leviatano): acqua con tutte le caselle attorno d'acqua.
function deepWater() {
  if (deepFor === terr) return deepG;
  deepFor = terr; deepG = new Uint8Array(N);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    let ok = 1;
    for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) if (terr[x + dx + (y + dy) * MW] !== WATER) { ok = 0; break; }
    deepG[x + y * MW] = ok;
  }
  return deepG;
}
const deepAt = (x, y) => { const tx = ftile(x), ty = ftile(y); return tx >= 0 && ty >= 0 && tx < MW && ty < MH && deepWater()[tx + ty * MW] === 1; };
// Il segmento tra due punti resta tutto in acqua profonda.
function deepLine(x0, y0, x1, y1) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12);
  for (let i = 0; i <= n; i++) if (!deepAt(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
  return true;
}
// Caselle d'acqua profonda collegate a quella del punto (x, y).
function deepComponent(x, y) {
  const D = deepWater(), s = ftile(x) + ftile(y) * MW, out = [];
  if (!D[s]) return out;
  const seen = new Uint8Array(N), q = [s]; seen[s] = 1;
  while (q.length) {
    const c = q.pop(); out.push(c);
    const cx = c % MW, cy = (c / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = cx + dx, Y = cy + dy, k = X + Y * MW;
      if (X < 0 || Y < 0 || X >= MW || Y >= MH || seen[k] || !D[k]) continue;
      seen[k] = 1; q.push(k);
    }
  }
  return out;
}

/* ---------- comparsa ---------- */
// Casella a `k` caselle dalla base b verso f.
function ahead(b, f, k) { const dx = f.x - b.x, dy = f.y - b.y, dl = Math.hypot(dx, dy) || 1; return [Math.round(b.x + dx / dl * k), Math.round(b.y + dy / dl * k)]; }
function spiral(cx, cy, maxR, ok) {
  for (let r = 0; r <= maxR; r++) for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
    if (x >= 0 && y >= 0 && x < MW && y < MH && ok(x, y)) return [x, y];
  }
  return null;
}
const wideOk = (x, y) => !wideAvoid()[x + y * MW] && passable(x, y, false);
// La Fortezza ferrea ci sta: 4×4 caselle edificabili e libere, senza giacimenti, con una casella di margine.
function fortOk(B, tx, ty, margin) {
  const w = B.size[0], h = B.size[1];
  for (let y = ty - margin; y < ty + h + margin; y++) for (let x = tx - margin; x < tx + w + margin; x++) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) return false;
    const i = x + y * MW;
    if (!BUILDABLE[terr[i]] || occ[i] || depIdx[i] >= 0) return false;
  }
  return true;
}
// Fa comparire il boss `id` del Direttorio. Senza punto: al suo posto nell'operazione (Colosso davanti alla base
// nemica, Treno sulla ferrovia accanto alla base nemica, Leviatano nell'acqua profonda più vicina al centro, Fortezza
// a 14 caselle dalla base nemica, verso il giocatore; Avvoltoio sopra la base nemica). Con il punto (x, y) in pixel (poligono): lì, se il posto è
// valido per quel boss (il Treno sul punto più vicino della ferrovia, che deve esserci; il Leviatano in acqua profonda;
// la Fortezza su 4×4 caselle libere; il Colosso su una casella percorribile). Restituisce il boss, oppure null.
export function spawnBoss(id, x, y) {
  const B = BOSSES[id];
  if (!B) return null;
  const free = x == null, he = homeOf(E), hp = homeOf(P);
  let at = null, s = null;
  if (id === 'treno') {
    const L = railLength(); if (!L) return null;
    const lo = (B.parts.length + 0.6) * B.gap, hi = L - 0.6 * B.gap;
    s = Math.max(lo, Math.min(hi, free ? railNearest((he.x + 0.5) * TILE, (he.y + 0.5) * TILE) + B.gap * 2 : railNearest(x, y)));
    const q = railAt(s); at = [q.x, q.y];
  } else if (id === 'leviatano') {
    if (free) {
      const D = deepWater(); let best = -1, bd = 1e18;
      for (let i = 0; i < N; i++) if (D[i]) { const d = (i % MW - MW / 2) ** 2 + (((i / MW) | 0) - MH / 2) ** 2; if (d < bd) { bd = d; best = i; } }
      if (best < 0) return null;
      at = [(best % MW + 0.5) * TILE, (((best / MW) | 0) + 0.5) * TILE];
    } else { if (!deepAt(x, y)) return null; at = [x, y]; }
  } else if (B.fixed) {
    const w = B.size[0], h = B.size[1];
    let t;
    if (free) { const [cx, cy] = ahead(he, hp, 14); t = spiral(cx - w / 2, cy - h / 2, 12, (X, Y) => fortOk(B, X, Y, 1)); }
    else { const X = Math.round(x / TILE - w / 2), Y = Math.round(y / TILE - h / 2); t = fortOk(B, X, Y, 0) ? [X, Y] : null; }
    if (!t) return null;
    at = [(t[0] + w / 2) * TILE, (t[1] + h / 2) * TILE];
  } else if (B.prop === 'AIR') {
    if (free) { const [cx, cy] = ahead(he, hp, 4); at = [(cx + 0.5) * TILE, (cy + 0.5) * TILE]; }
    else at = [Math.max(0, Math.min(MW * TILE - 1, x)), Math.max(0, Math.min(MH * TILE - 1, y))];
  } else {
    if (free) { const [cx, cy] = ahead(he, hp, 7); const t = spiral(cx, cy, 12, wideOk) || spiral(cx, cy, 12, (X, Y) => passable(X, Y, false)); if (!t) return null; at = [(t[0] + 0.5) * TILE, (t[1] + 0.5) * TILE]; }
    else { if (!passable(ftile(x), ftile(y), false)) return null; at = [x, y]; }
  }
  const b = makeBoss(id, at[0], at[1]);
  // verso la base del giocatore
  if (!b.fixed) b.ang = b.tang = Math.atan2((hp.y + 0.5) * TILE - b.y, (hp.x + 0.5) * TILE - b.x);
  for (const p of b.parts) p.ang = b.ang;
  for (const a of b.arms) a.ang = b.ang;
  if (id === 'treno') { b.s = s; b.dir = 1; b.wait = 0; const q = railAt(s); b.ang = b.tang = q.ang; }
  if (id === 'avvoltoio') { b.drops = []; b.nextBomb = 0; b.goal = null; b.lastGoal = 0; }
  if (B.nukeEvery) b.nextNuke = S.sandbox ? S.time + 30 : B.nukeFirst;
  if (S.sandbox) b.awake = true;
  layout(b, B);
  return b;
}

/* ---------- passo ---------- */
// Da updUnit (sim.js) per ogni boss vivo: presentazione, movimento, posizione delle parti, armi, azioni speciali.
// Nel poligono: «Fermi» = né si muove né spara; «Difendono» = spara ma non si muove né lancia bombardieri.
export function bossTick(b, dt) {
  const B = BOSSES[b.boss];
  if (!b.intro) {
    b.intro = true;
    emit('boss', ev(b, 'intro'));
    emit('toast', { text: `${B.name}, ${B.nick}. ${B.intro}`, kind: 'bad' });
    emit('ping', { x: b.x, y: b.y });
  }
  if (b.drops && b.drops.length) bombs(b, B);
  if (S.sandbox && sbHold(b)) { b.path = null; layout(b, B); return; }
  const still = !!S.sandbox && sbStay(b);
  if (!b.awake && B.wake != null && S.time >= B.wake) b.awake = true;
  if (!B.wake) b.awake = true;
  if (b.boss === 'colosso') { if (b.awake && !still) moveTank(b, B, dt); }
  else if (b.boss === 'treno') moveTrain(b, B, dt, still);
  else if (b.boss === 'leviatano') moveHover(b, B, dt, still);
  else if (b.boss === 'avvoltoio') moveAir(b, B, dt, still);
  layout(b, B);
  // Stordito dal colpo finale della Vecchia di Villo (megalaser e cazzotto): né lo scafo né le parti sparano, e non
  // sgancia né fa decollare nulla; le bombe già in caduta esplodono lo stesso.
  if (stunned(b)) return;
  if (!b.sub) shoot(b, B, dt);
  if (B.nukeEvery && !still) fortNuke(b, B);
}
// Il boss è il bersaglio del colpo finale di una Vecchia di Villo in campo.
export function stunned(b) { return S.ents.some(e => e.vecchia && !e.dead && e.punch && e.punch.id === b.id); }

// Posizione delle parti rispetto al centro (già ruotata) e scudo (punti rimasti delle parti).
function layout(b, B) {
  if (b.boss === 'treno') {
    let k = 0;
    for (const p of b.parts) {
      if (p.dead) { p.x = p.wx - b.x; p.y = p.wy - b.y; continue; }
      k++;
      const q = railAt(b.s - k * B.gap); p.x = q.x - b.x; p.y = q.y - b.y; p.rot = q.ang;
    }
  } else {
    const c = Math.cos(b.ang), s = Math.sin(b.ang);
    B.parts.forEach((P0, i) => { const p = b.parts[i]; p.x = P0.lx * c - P0.ly * s; p.y = P0.lx * s + P0.ly * c; p.rot = b.ang; });
  }
  let hp = 0, max = 0;
  for (const p of b.parts) { max += p.max; if (!p.dead) hp += Math.max(0, p.hp); }
  b.shield = max ? hp / max : 0;
}

/* ---------- movimento ---------- */
// Edificio del giocatore verso cui andare: il più vicino al punto (escluso `skip`); senza edifici, un suo mezzo.
function nearestFoe(b, x, y, skip) {
  let best = null, bd = 1e18;
  for (const pass of ['struct', 'unit']) {
    for (const e of S.ents) {
      if (e.dead || e.owner === b.owner || e.kind !== pass || e.id === skip || (pass === 'unit' && e.air)) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; }
    }
    if (best) return best;
  }
  return null;
}
function widePath(b, x, y) {
  const sx = ftile(b.x), sy = ftile(b.y), gx = ftile(x), gy = ftile(y);
  let p = findPath(sx, sy, gx, gy, false, 1, wideAvoid());
  const end = p && p.length ? p[p.length - 1] : [sx, sy];
  if (!p || !p.length || Math.hypot(end[0] - gx, end[1] - gy) > 5) p = findPath(sx, sy, gx, gy, false, 1);
  b.path = p && p.length ? p : null; b.pi = 0; b.stk = 0; b.sx0 = b.x; b.sy0 = b.y;
}
// Colosso: avanza sull'edificio del giocatore più vicino e si ferma a tiro per demolirlo; si ferma anche finché una
// sua arma ha nel mirino un mezzo (combatte l'esercito che lo affronta prima di andare avanti).
function moveTank(b, B, dt) {
  if (b.parts.some(p => !p.dead && p.tgt && (ent(p.tgt) || {}).kind === 'unit')) { b.path = null; return; }
  b.retgt = (b.retgt ?? 0) - dt;
  if (b.retgt <= 0) {
    b.retgt = 4;
    const t = nearestFoe(b, b.x, b.y);
    if (!t) { b.goal = null; b.path = null; }
    else if (!b.goal || b.goal.id !== t.id) { b.goal = { id: t.id, x: t.x, y: t.y }; b.path = null; }
  }
  const g = b.goal && ent(b.goal.id);
  if (!g || g.dead) { b.goal = null; b.path = null; b.retgt = 0; return; }
  if (edist(b, g) <= B.rad + 1.5 * TILE) { b.path = null; return; }
  if (!b.path) widePath(b, g.x, g.y);
  if (b.path) followPath(b, dt, b.speedK);
}
// Treno: avanti e indietro sulla ferrovia, con una sosta a ogni capolinea; i vagoni staccati restano dove sono.
function moveTrain(b, B, dt, still) {
  const L = railLength(); if (!L) return;
  const alive = b.parts.filter(p => !p.dead).length;
  const lo = (alive + 0.6) * B.gap, hi = L - 0.6 * B.gap;
  if (!still) {
    if (b.wait > 0) b.wait -= dt;
    else {
      b.s += b.dir * B.speed * b.speedK * dt; b.moving = true;
      if (b.s >= hi) { b.s = hi; b.dir = -1; b.wait = B.wait; } else if (b.s <= lo) { b.s = lo; b.dir = 1; b.wait = B.wait; }
    }
  }
  b.s = Math.max(lo, Math.min(hi, b.s));
  const q = railAt(b.s); b.x = q.x; b.y = q.y; b.ang = b.tang = q.ang;
}
// Leviatano: gira nel lago da una meta all'altra in acqua profonda; immerso aspetta la riemersione.
function moveHover(b, B, dt, still) {
  if (b.sub) { if (S.time >= b.diveEnd) resurface(b, B); return; }
  if (still) return;
  if (!b.wp || Math.hypot(b.wp[0] - b.x, b.wp[1] - b.y) < 10) b.wp = pickWaypoint(b);
  if (b.wp) {
    flyTo(b, b.wp[0], b.wp[1], dt, 8, b.speedK);
    if (Math.random() < dt * 8) emit('fx', { k: 'spray', x: b.x - Math.cos(b.ang) * 40, y: b.y - Math.sin(b.ang) * 40 });
  }
}
function pickWaypoint(b) {
  const C = deepComponent(b.x, b.y);
  if (!C.length) return null;
  for (let k = 0; k < 40; k++) {
    const i = C[Math.floor(Math.random() * C.length)], x = (i % MW + 0.5) * TILE, y = (((i / MW) | 0) + 0.5) * TILE;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d >= 4 * TILE && d <= 16 * TILE && deepLine(b.x, b.y, x, y)) return [x, y];
  }
  return null;
}
function resurface(b, B) {
  const C = deepComponent(b.x, b.y);
  let pick = null;
  if (C.length) {
    const far = C.filter(i => Math.hypot((i % MW + 0.5) * TILE - b.x, (((i / MW) | 0) + 0.5) * TILE - b.y) >= 10 * TILE);
    const list = far.length ? far : C, i = list[Math.floor(Math.random() * list.length)];
    pick = [(i % MW + 0.5) * TILE, (((i / MW) | 0) + 0.5) * TILE];
  }
  if (pick) { b.x = pick[0]; b.y = pick[1]; }
  b.sub = false; b.diveEnd = null; b.wp = null;
  emit('boss', ev(b, 'shield', { on: false, dive: true }));
  emit('toast', { text: `${B.name} riemerge nel settore ${sector(b.x, b.y)}!`, kind: 'bad' });
  emit('ping', { x: b.x, y: b.y });
}
// Avvoltoio: vola sull'edificio del giocatore con più valore attorno, lo bombarda a tappeto e passa al successivo.
// Ogni motore distrutto toglie un quarto della velocità.
function moveAir(b, B, dt, still) {
  if (still || !b.awake) return;
  const dead = b.parts.filter(p => p.kind === 'motore' && p.dead).length, sk = b.speedK * (1 - 0.25 * dead);
  b.retgt = (b.retgt ?? 0) - dt;
  let g = b.goal && ent(b.goal.id);
  if (!g || g.dead || b.retgt <= 0) { g = airGoal(b); b.goal = g ? { id: g.id, x: g.x, y: g.y } : null; b.retgt = 30; }
  if (!g) return;
  const d = Math.hypot(g.x - b.x, g.y - b.y);
  if (d > TILE) flyTo(b, g.x, g.y, dt, 6, sk);
  if (d < 2.5 * TILE && S.time >= (b.nextBomb || 0) && !stunned(b)) {
    carpet(b, B, g);
    b.nextBomb = S.time + B.bomb.every * b.rofK;
    b.lastGoal = g.id; b.goal = null; b.retgt = 0;
  }
}
// Meta dell'Avvoltoio: l'edificio del giocatore (diverso dall'ultima meta) con più valore entro 3 caselle; senza
// edifici, il mezzo a terra più vicino.
function airGoal(b) {
  let best = null, bv = -1;
  const mine = S.ents.filter(e => !e.dead && e.owner !== b.owner && !e.air);
  for (const s of mine) {
    if (s.kind !== 'struct' || s.id === b.lastGoal) continue;
    let v = 0;
    for (const e of mine) if (Math.abs(e.x - s.x) < 3 * TILE && Math.abs(e.y - s.y) < 3 * TILE) v += e.kind === 'struct' ? 100 : e.hero ? 300 : 60;
    if (v > bv) { bv = v; best = s; }
  }
  return best || nearestFoe(b, b.x, b.y, b.lastGoal) || nearestFoe(b, b.x, b.y);
}
function carpet(b, B, g) {
  const K = B.bomb, c = Math.cos(b.ang), s = Math.sin(b.ang);
  for (let i = 0; i < K.n; i++) {
    const k = (i - (K.n - 1) / 2) * K.step;
    b.drops.push({ x: Math.max(0, Math.min(MW * TILE - 1, g.x + c * k)), y: Math.max(0, Math.min(MH * TILE - 1, g.y + s * k)), t: S.time + K.delay + i * K.gap });
  }
  if (b.owner === E) emit('toast', { text: `${B.name} bombarda a tappeto il settore ${sector(g.x, g.y)}!`, kind: 'bad' });
}
const BOMB_W = { key: 'HW', family: 'boss', name: 'Bomba', dmg: 0, rof: 1, range: 0, splash: 1, proj: 'mortar', cost: 0, req: null };
function bombs(b, B) {
  const K = B.bomb;
  for (const d of b.drops) if (S.time >= d.t) { d.done = true; explodeAt(d.x, d.y, K.splash, K.dmg, b.owner, 1.5, BOMB_W, b.id, { bomb: true }); }
  b.drops = b.drops.filter(d => !d.done);
}

/* ---------- armi ---------- */
function pickTarget(b, x, y, w) {
  const R = w.range * TILE, mR = (w.minRange || 0) * TILE;
  let best = null, bd = 1e18;
  for (const e of S.ents) {
    if (e.dead || e.owner === b.owner) continue;
    if (Math.abs(e.x - x) > R + 100 || Math.abs(e.y - y) > R + 100) continue;
    if (!canHit(w, e)) continue;
    const d = edist({ x, y }, e); if (d > R || d < mR) continue;
    if (!canSee(b.owner, e)) continue;
    const armed = (e.kind === 'unit' && !e.builder) || e.type === 'tower' || e.type === 'bunker' || e.type === 'aatower';
    // La Macchina di Villo è il bersaglio preferito.
    const sc = d * (e.hero ? 0.35 : armed ? 1 : 1.35) * (e.bomber ? 0.4 : e.air && w.aa >= 1 ? 0.5 : 1);
    if (sc < bd) { bd = sc; best = e; }
  }
  return best;
}
function shoot(b, B, dt) {
  const c = Math.cos(b.ang), s = Math.sin(b.ang);
  const slots = [];
  B.parts.forEach((P0, i) => { const p = b.parts[i]; if (!p.dead && P0.w) slots.push([p, P0.w, b.x + p.x, b.y + p.y]); });
  (B.arms || []).forEach((A, i) => slots.push([b.arms[i], A.w, b.x + A.lx * c - A.ly * s, b.y + A.lx * s + A.ly * c]));
  for (const [st, w, x, y] of slots) {
    if (st.cd > 0) st.cd -= dt;
    st.scan = (st.scan || 0) - dt;
    let t = ent(st.tgt);
    if (t && (t.dead || !canHit(w, t) || !canSee(b.owner, t) || edist({ x, y }, t) > w.range * TILE || (w.minRange && edist({ x, y }, t) < w.minRange * TILE))) { t = null; st.tgt = 0; }
    if (!t && st.scan <= 0) { st.scan = 0.4; t = pickTarget(b, x, y, w); st.tgt = t ? t.id : 0; }
    if (!t) { st.ang = turnToward(st.ang, b.ang, 2 * dt); continue; }
    const a = Math.atan2(t.y - y, t.x - x);
    st.ang = turnToward(st.ang, a, 4 * dt);
    if (st.cd > 0 || Math.abs(angDiff(st.ang, a)) > 0.25) continue;
    fire(x, y, st.ang, t, w, b.owner, 16, b);
    st.cd = w.rof * b.rofK * (0.9 + Math.random() * 0.2);
  }
}
// Fortezza ferrea: ogni BOSSES[].nukeEvery secondi (dal secondo nukeFirst) fa decollare un bombardiere atomico verso
// il giocatore, se il precedente non è più in volo (stessi eventi e allarmi del bombardiere dell'aeroporto).
function fortNuke(b, B) {
  if (S.time < b.nextNuke) return;
  b.nextNuke = S.time + B.nukeEvery * (b.nukeK || 1);
  const cur = b.bomberId ? ent(b.bomberId) : null;
  if (cur && !cur.dead) return;
  const u = makeUnit(b.owner, NUKE.design, b.x, Math.min(MH * TILE - TILE, b.y + B.rad + 20));
  u.bossNuke = true; b.bomberId = u.id;
  bomberOut(u, b);
  const foe = 1 - b.owner, tg = nukeTarget(b.owner), hq = S.ents.find(e => !e.dead && e.owner === foe && e.type === 'hq'), h = homeOf(foe);
  const x = tg ? tg.x : hq ? hq.x : (h.x + 0.5) * TILE, y = tg ? tg.y : hq ? hq.y : (h.y + 0.5) * TILE;
  orderNuke(b.owner, u.id, x, y);
}

/* ---------- danni, parti, fasi ---------- */
// Da damage (combat.js) e dall'esplosione atomica (w null): il colpo al boss. Regole (BOSS_RULES): mai mentre è
// immerso; chi non lo può raggiungere (bossReach) non fa danno; la bomba atomica fa la quota BOSS_RULES.nuke; contro un
// boss in volo vale il fattore aa dell'arma (BOSS_RULES.air per le armi senza aa sparate da un aereo); la Macchina di
// Villo fa il suo danno diviso per HERO_POWER. La corazza è quella del boss (BOSSES[].armor), con le regole speciali
// dell'arma. Finché c'è una parte intera il colpo va alla parte intera più vicina a chi spara e lo scafo non perde punti.
export function bossDamage(b, dmg, owner, w, src, sk) {
  if (!b || b.dead || b.sub || (w && owner === b.owner)) return;
  const B = BOSSES[b.boss], by = src ? ent(src) : null;
  if (w && !bossReach(w, b, by)) return;
  let k = 1;
  if (!w) k = BOSS_RULES.nuke;
  else if (b.air) k = w.aa || BOSS_RULES.air;
  else if (w.ground != null) k = w.ground;
  if (w && (w.hero || (by && by.hero))) k /= HERO_POWER;
  let raw = dmg * k, a = B.armor;
  if (w) {
    if (w.armorK != null) a *= w.armorK;
    if (w.vsStruct && B.fixed) raw *= w.vsStruct;
    if (w.antiArmor) raw *= 1 + w.antiArmor * B.armor;
  }
  const h = damageAfterArmor(raw, a);
  if (!(h > 0)) return;
  b.awake = true; b.fought = S.time;
  if (b.owner === E) S.ai.alert = { x: b.x, y: b.y, t: S.time };
  const sx = by ? by.x : b.x, sy = by ? by.y : b.y;
  let part = null, pd = 1e18;
  for (const p of b.parts) { if (p.dead) continue; const d = (b.x + p.x - sx) ** 2 + (b.y + p.y - sy) ** 2; if (d < pd) { pd = d; part = p; } }
  if (part) {
    if (S.sandbox) sbHit({ owner: b.owner, kind: 'unit', boss: b.boss, d: b.d, hp: part.hp }, h, owner, src, sk);
    part.hp -= h;
    if (part.hp <= 0) partDown(b, B, part);
  } else {
    if (S.sandbox) sbHit(b, h, owner, src, sk);
    b.hp -= h;
  }
  checkPhase(b, B);
  if (b.hp <= 0) kill(b, owner, src, false, sk);
}
function partDown(b, B, p) {
  p.dead = true; p.hp = 0; p.tgt = 0;
  const x = b.x + p.x, y = b.y + p.y, P0 = B.parts.find(q => q.id === p.id) || {};
  if (b.boss === 'treno') { p.wx = x; p.wy = y; }
  emit('fx', { k: 'boom', x, y, size: 1.8, owner: b.owner, kind: 'shot', boss: b.boss, part: p.id, air: !!b.air });
  if (!b.air && !b.sub) emit('fx', { k: 'scorch', x, y, r: 18 });
  emit('boss', ev(b, 'part', { part: p.id, kind: p.kind, x, y }));
  emit('toast', { text: `${B.name}: ${P0.name || p.kind} ${b.boss === 'treno' ? 'distrutto, si stacca e si ferma' : 'fuori uso'}.`, kind: 'warn' });
  if (b.parts.every(q => q.dead)) {
    b.shield = 0;
    emit('boss', ev(b, 'shield', { on: false }));
    emit('toast', { text: B.exposed, kind: 'warn' });
  }
}
function checkPhase(b, B) {
  const f = bossLife(b).frac;
  while (b.phase <= B.phases.length && f < B.phases[b.phase - 1].at && b.hp > 0) {
    const ph = B.phases[b.phase - 1];
    b.phase++;
    emit('boss', ev(b, 'phase'));
    emit('toast', { text: ph.text, kind: 'bad' });
    act(b, B, ph);
  }
}
function act(b, B, ph) {
  if (ph.act === 'rage') { b.speedK = ph.speed || 1; b.rofK = ph.rof || 1; if (ph.nuke) b.nukeK = ph.nuke; }
  else if (ph.act === 'reinforce') reinforce(b, ph.n || 4);
  else if (ph.act === 'dive') {
    b.sub = true; b.diveEnd = S.time + (ph.time || 10); b.wp = null; b.tgt = 0;
    emit('boss', ev(b, 'shield', { on: true, dive: true }));
  } else if (ph.act === 'nuke') {
    const t = armyTarget(b);
    nukeDrop(b.owner, t ? t.x : b.x, t ? t.y : b.y, b.id);
  }
}
// Bersaglio della bomba dell'Avvoltoio: il mezzo avversario a terra (non la Macchina di Villo) con più valore di mezzi
// avversari entro il raggio della bomba, tra quelli entro 12 caselle dal boss (l'esercito che lo combatte); null se
// non ce ne sono.
function armyTarget(b) {
  const R = NUKE.radius * TILE, foes = S.ents.filter(e => !e.dead && e.owner !== b.owner && e.kind === 'unit' && !e.air && !e.hero && !e.builder);
  let best = null, bv = 0;
  for (const c of foes) {
    if (Math.hypot(c.x - b.x, c.y - b.y) > 12 * TILE) continue;
    let v = 0; for (const e of foes) { const d = Math.hypot(e.x - c.x, e.y - c.y); if (d < R) v += 1 - d / R; }
    if (v > bv) { bv = v; best = c; }
  }
  return best;
}
// Rinforzi: fino a n mezzi del Direttorio (progetti dell'IA) accanto al boss, all'attacco sul giocatore.
function reinforce(b, n) {
  const k = Math.min(n, UNIT_CAP - unitCount(b.owner));
  if (k <= 0) return;
  const tiles = formation(ftile(b.x), ftile(b.y) + 2, k, false), grp = [];
  for (const [x, y] of tiles) {
    const u = makeUnit(b.owner, aiDesign(b.owner), (x + 0.5) * TILE, (y + 0.5) * TILE);
    u.role = 'atk'; S.stats.made[b.owner]++; grp.push(u);
    emit('unit', { owner: b.owner, id: u.id, x: u.x, y: u.y });
  }
  const t = nearestFoe(b, b.x, b.y);
  if (t && grp.length) cmdMove(grp, t.x, t.y, true);
  emit('ping', { x: b.x, y: b.y });
}
// Da kill (combat.js) quando muore un boss: libera le caselle (Fortezza), esplosioni sulle parti, evento e avviso.
export function bossDown(b) {
  const B = BOSSES[b.boss];
  if (b.fixed) markOcc(b, 0);
  b.drops = [];
  for (const p of b.parts) if (!p.dead) emit('fx', { k: 'boom', x: b.x + p.x, y: b.y + p.y, size: 1.6, owner: b.owner, kind: 'shot', boss: b.boss, air: !!b.air });
  emit('boss', ev(b, 'down', b.punched ? { by: 'punch' } : undefined));
  emit('toast', { text: `${B.name} ${B.m ? 'è distrutto' : 'è distrutta'}!`, kind: 'warn' });
}

/* ---------- Vecchia di Villo: il colpo finale (megalaser, poi cazzotto) ----------
   Stato sul mezzo: punch { id, t, stage } (id del boss, secondi che mancano alla fine della fase, stage 'laser' o
   'punch'), null fuori dal colpo finale. Per tutta la durata la Vecchia è ferma e invulnerabile. */
// Distanza in pixel dalla Vecchia al bordo del boss (scafo o parte intera più vicina; per il boss fisso il suo rettangolo).
export function punchGap(u, b) {
  if (b.fixed) {
    const x0 = b.tx * TILE, y0 = b.ty * TILE, x1 = x0 + b.w * TILE, y1 = y0 + b.h * TILE;
    return Math.hypot(Math.max(x0 - u.x, 0, u.x - x1), Math.max(y0 - u.y, 0, u.y - y1));
  }
  let g = Math.hypot(u.x - b.x, u.y - b.y) - b.rad;
  for (const p of b.parts) if (!p.dead) g = Math.min(g, Math.hypot(u.x - b.x - p.x, u.y - b.y - p.y) - TILE / 2);
  return Math.max(0, g);
}
// Portata del colpo finale in pixel: HERO.vecchia.reach caselle, HERO.vecchia.jump se il boss vola o sta sull'acqua (salto).
export function punchReach(b) { return (b.air || b.water ? HERO.vecchia.jump : HERO.vecchia.reach) * TILE; }
// Da updUnit (sim.js) per la Vecchia di Villo. true: il passo è tutto qui (colpo finale in corso, ferma); altrimenti il
// boss da raggiungere (ordine «attacca» su un boss, oppure in operazione senza ordini) o null, e il resto del passo è
// quello di ogni mezzo.
export function vecchiaTick(u, dt) {
  if (u.punch) {
    u.path = null; u.tgt = 0;
    u.punch.t -= dt;
    if (u.punch.t > 0) return true;
    const b = ent(u.punch.id), alive = !!(b && !b.dead && b.boss);
    if (u.punch.stage === 'laser' && alive) {
      // Finito il megalaser (solo spettacolo, non toglie punti) Villo scende e tira il cazzotto.
      u.punch = { id: b.id, t: HERO.vecchia.punch, stage: 'punch' };
      emit('hero', { state: 'punch', boss: b.boss, eid: b.id, x: u.x, y: u.y, t: HERO.vecchia.punch });
      return true;
    }
    u.punch = null; u.order = { t: 'idle' }; u.gx = u.x; u.gy = u.y;
    if (alive) bossPunched(b, u);
    return true;
  }
  const b = S.ents.find(e => e.boss && !e.dead);
  if (!b) return null;
  if (!b.sub && punchGap(u, b) <= punchReach(b)) {
    u.punch = { id: b.id, t: HERO.vecchia.laser, stage: 'laser' }; u.path = null; u.tgt = 0;
    emit('hero', { state: 'laser', boss: b.boss, eid: b.id, x: u.x, y: u.y, t: HERO.vecchia.laser });
    return true;
  }
  const o = u.order, ot = o.t === 'attack' ? ent(o.id) : null;
  if (ot && ot.boss && !ot.dead) return ot;
  return o.t === 'idle' && S.operation ? b : null;
}
// Fine del cazzotto: il boss è distrutto del tutto (scafo e parti), con l'evento boss 'down' e by: 'punch'.
function bossPunched(b, u) {
  b.punched = true; b.hp = 0;
  kill(b, u.owner, u.id, false);
  for (const p of b.parts) { p.hp = 0; p.dead = true; }
}
