// Bomba atomica: volo del bombardiere strategico, sgancio, esplosione e zone radioattive (dati in NUKE, data.js).
// Stato in S.nukes, una voce per bomba: {state, owner, x, y, t, r} con x, y in pixel e owner il lato che l'ha usata;
//   state 'fall': la bomba cade; t = secondo di gioco dell'esplosione; r = raggio dell'esplosione (NUKE.radius, caselle);
//   state 'zone': zona radioattiva; t = secondo di gioco in cui finisce; r = raggio (NUKE.fallout.r, caselle);
//   bomber: id del bombardiere che l'ha sganciata (immune alla sua bomba; 0 o assente nei salvataggi di prima).
// S.nukeReady[lato]: secondo di gioco da cui il lato può mettere in coda un altro bombardiere (NUKE.cooldown dopo lo
// sgancio). Il bombardiere è un mezzo con bomber: true; quando ha sganciato ha spent: true e rientra da solo.
import { TILE, MW, MH, P, E, NUKE } from './data.js';
import { S, idx, emit, homeOf, speedMul } from './world.js';
import { edist, hitDamage, kill } from './combat.js';
import { sbHit, sbGod, NUKE_KEY } from './sandbox.js';
import { bossDamage } from './boss.js';
import { flyTo, followPath } from './sim.js';
import { setIdle } from './orders.js';
import { ftile, gridRef, turnToward, angDiff } from './util.js';

const sector = (x, y) => gridRef(ftile(x), ftile(y));

// Il bombardiere esce dall'aeroporto s: resta fermo lì sopra in attesa dell'ordine «Sgancia». Evento nuke 'launch'.
export function bomberOut(u, s) {
  setIdle(u);
  emit('nuke', { state: 'launch', owner: u.owner, x: u.x, y: u.y, t: S.time, id: u.id });
  if (u.owner === E) {
    emit('toast', { text: `Allarme: un bombardiere atomico nemico è decollato nel settore ${sector(u.x, u.y)}!`, kind: 'bad' });
    emit('ping', { x: u.x, y: u.y });
  } else emit('toast', { text: `Bombardiere strategico pronto nel settore ${sector(s.x, s.y)}: scegli dove sganciare.`, kind: '' });
}

// Dove atterra il bombardiere che rientra: l'aeroporto finito più vicino del lato, altrimenti il comando, altrimenti
// il centro della base di partenza.
function landing(u) {
  let best = null, bd = 1e18;
  for (const type of ['airfield', 'hq']) {
    for (const e of S.ents) {
      if (e.dead || e.owner !== u.owner || e.type !== type || e.built < 1) continue;
      const d = (e.x - u.x) ** 2 + (e.y - u.y) ** 2; if (d < bd) { bd = d; best = e; }
    }
    if (best) return { x: best.x, y: best.y };
  }
  const h = homeOf(u.owner);
  return { x: (h.x + 0.5) * TILE, y: (h.y + 0.5) * TILE };
}

// Un passo del bombardiere strategico: vola dritto, con l'ordine 'nuke' sgancia sul punto; dopo lo sgancio tira dritto
// per NUKE.fall secondi (si allontana dall'esplosione) e poi rientra e atterra (sparisce, senza contare come perso).
export function bomberTick(u, dt) {
  const o = u.order;
  if (u.spent) {
    if (S.time < (u.egress || 0)) {
      if (u.egressAng != null) u.ang = turnToward(u.ang, u.egressAng, 6 * dt);
      const st = u.speed * speedMul(u.owner) * dt;
      u.x = Math.max(0, Math.min(MW * TILE - 1, u.x + Math.cos(u.ang) * st));
      u.y = Math.max(0, Math.min(MH * TILE - 1, u.y + Math.sin(u.ang) * st));
      u.moving = true;
      return;
    }
    const h = landing(u);
    if (flyTo(u, h.x, h.y, dt, 12)) {
      u.dead = true; idx.delete(u.id);
      if (u.owner === P) emit('toast', { text: 'Il bombardiere strategico è rientrato alla base.', kind: '' });
    }
    return;
  }
  if (o.t === 'nuke') { if (flyTo(u, o.x, o.y, dt, 6)) drop(u, o.x, o.y); return; }
  if (o.t === 'move' || o.t === 'amove') { if (followPath(u, dt)) setIdle(u); return; }
  if (o.t !== 'idle') { setIdle(u); return; }
  if (Math.hypot(u.x - u.gx, u.y - u.gy) > TILE * 1.2) flyTo(u, u.gx, u.gy, dt, 3);
}

// Direzione di fuga dopo lo sgancio: tra 32 direzioni quella che, volando dritto per NUKE.fall secondi e fermandosi al
// bordo della mappa, porta più lontano dal punto d'impatto; a parità (entro mezza casella) quella più vicina alla rotta.
function egressAngle(u, x, y) {
  const L = u.speed * speedMul(u.owner) * NUKE.fall, X = MW * TILE - 1, Y = MH * TILE - 1;
  let best = u.ang, bd = -1, bt = 0;
  for (let k = 0; k < 32; k++) {
    const a = u.ang + k * Math.PI / 16;
    const ex = Math.max(0, Math.min(X, u.x + Math.cos(a) * L)), ey = Math.max(0, Math.min(Y, u.y + Math.sin(a) * L));
    const d = Math.hypot(ex - x, ey - y), turn = Math.abs(angDiff(u.ang, a));
    if (d > bd + TILE / 2 || (Math.abs(d - bd) <= TILE / 2 && turn < bt)) { if (d > bd) bd = d; best = a; bt = turn; }
  }
  return best;
}
// Sgancio: la bomba cade per NUKE.fall secondi; parte l'attesa del lato. Evento nuke 'drop' e conto alla rovescia.
// La voce di S.nukes ricorda il bombardiere (campo bomber, id): la sua bomba non lo danneggia, né l'esplosione né la
// radiazione.
function drop(u, x, y) {
  u.spent = true; u.egress = S.time + NUKE.fall; u.egressAng = egressAngle(u, x, y); u.order = { t: 'home' }; u.path = null;
  S.nukeReady[u.owner] = S.time + NUKE.cooldown;
  nukeDrop(u.owner, x, y, u.id);
}
// Bomba sganciata sul punto (x, y) dal lato owner: cade per NUKE.fall secondi, poi esplode; bomberId: chi l'ha
// sganciata (immune alla sua bomba). Evento nuke 'drop', segnale e conto alla rovescia. La usano il bombardiere
// strategico e l'Avvoltoio (boss.js); l'attesa del lato (S.nukeReady) la mette solo il bombardiere.
export function nukeDrop(owner, x, y, bomberId) {
  S.nukes.push({ state: 'fall', owner, x, y, t: S.time + NUKE.fall, r: NUKE.radius, bomber: bomberId || 0 });
  emit('nuke', { state: 'drop', owner, x, y, t: S.time, impact: S.time + NUKE.fall });
  emit('ping', { x, y });
  emit('toast', owner === E
    ? { text: `Bomba atomica nemica sganciata sul settore ${sector(x, y)}: ${NUKE.fall} secondi all’impatto!`, kind: 'bad' }
    : { text: `Bomba atomica sganciata sul settore ${sector(x, y)}: ${NUKE.fall} secondi all’impatto.`, kind: 'warn' });
}

// Esplosione: danno NUKE.dmg al centro, lineare fino a 0 a NUKE.radius caselle (dal bordo per gli edifici), a tutto
// ciò che c'è, di entrambi i lati e anche in volo; la corazza conta come per ogni colpo. Le distruzioni non mandano
// un avviso ciascuna: un solo riepilogo al giocatore.
function boom(n) {
  const R = NUKE.radius * TILE, lost = { struct: 0, unit: 0 }, killed = { struct: 0, unit: 0 };
  emit('nuke', { state: 'boom', owner: n.owner, x: n.x, y: n.y, t: S.time, r: NUKE.radius });
  for (const e of S.ents) {
    if (e.dead || e.punch || e.id === n.bomber || Math.abs(e.x - n.x) > R + 100 || Math.abs(e.y - n.y) > R + 100) continue;
    const d = edist({ x: n.x, y: n.y }, e); if (d >= R) continue;
    // I boss prendono la loro quota (BOSS_RULES.nuke), sulle parti come ogni colpo.
    if (e.boss) { bossDamage(e, NUKE.dmg * (1 - d / R), n.owner, null, 0, NUKE_KEY); continue; }
    const h = hitDamage(e, NUKE.dmg * (1 - d / R), null);
    // Poligono di prova: misure e «Base invincibile».
    if (S.sandbox) sbHit(e, h, n.owner, 0, NUKE_KEY);
    if (!sbGod(e)) e.hp -= h;
    if (e.kind === 'unit') e.fought = S.time;
    if (e.hp <= 0) { kill(e, n.owner, 0, true, NUKE_KEY); (e.owner === P ? lost : killed)[e.kind === 'struct' ? 'struct' : 'unit']++; }
  }
  const parts = [], pl = (k, one, many) => `${k} ${k === 1 ? one : many}`, what = c => `${pl(c.struct, 'edificio', 'edifici')}, ${pl(c.unit, 'mezzo', 'mezzi')}`;
  if (killed.struct + killed.unit) parts.push(`nemici distrutti: ${what(killed)}`);
  if (lost.struct + lost.unit) parts.push(`nostre perdite: ${what(lost)}`);
  emit('toast', { text: `Esplosione atomica nel settore ${sector(n.x, n.y)}${parts.length ? ` · ${parts.join(' · ')}` : ''}.`, kind: n.owner === P ? 'warn' : 'bad' });
  n.state = 'zone'; n.t = S.time + NUKE.fallout.time; n.r = NUKE.fallout.r;
}

// Zona radioattiva: NUKE.fallout.dps punti al secondo a ogni mezzo dentro il raggio (senza corazza), di entrambi i lati.
function radiation(n, dt) {
  const R = n.r * TILE;
  for (const e of S.ents) {
    if (e.dead || e.kind !== 'unit' || e.boss || e.punch || e.id === n.bomber || Math.abs(e.x - n.x) > R || Math.abs(e.y - n.y) > R || Math.hypot(e.x - n.x, e.y - n.y) > R) continue;
    if (S.sandbox) sbHit(e, NUKE.fallout.dps * dt, n.owner, 0, NUKE_KEY);
    e.hp -= NUKE.fallout.dps * dt; e.fought = S.time;
    if (e.hp <= 0) kill(e, n.owner, 0, false, NUKE_KEY);
  }
}

// Da step: bombe che cadono, esplosioni, zone radioattive e loro fine (evento nuke 'fallout_end').
export function nukeTick(dt) {
  for (const n of S.nukes) {
    if (n.state === 'fall') { if (S.time >= n.t) boom(n); }
    else if (S.time >= n.t) { n.done = true; emit('nuke', { state: 'fallout_end', owner: n.owner, x: n.x, y: n.y, t: S.time }); }
    else radiation(n, dt);
  }
  if (S.nukes.some(n => n.done)) S.nukes = S.nukes.filter(n => !n.done);
}
