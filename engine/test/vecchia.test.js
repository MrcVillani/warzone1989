// La Vecchia di Villo (piano 11, «La Vecchia di Villo», al posto della moto): solo nelle operazioni speciali (e nel
// poligono con sandboxSet({ vecchia })). Arrivo al passo dopo la distruzione della Macchina, punti e danno
// ×HERO.vecchia.power, velocità; Clacson a palla (niente danno ai boss, ×500 ai nemici normali); il colpo finale
// (portata 4 caselle, attesa del Leviatano immerso, megalaser che non toglie punti, poi cazzotto; ferma e invulnerabile
// anche all'atomica; boss stordito; boss distrutto con by: 'punch' e vittoria); ordini; ciclo Vecchia → Macchina →
// Vecchia; interruttore del poligono; salvataggi; campagna, schermaglia e poligono senza Vecchia identici a prima.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  TILE, MW, MH, P, E, HERO, HERO_W, HERO_POWER, VECCHIA_W, WEAPONS, CHASSIS, NUKE, MISSIONS, BOSSES, isHeroDesign,
  S, ent, newGame, step, serialize, loadState, makeUnit, kill, damage, fire, hitDamage, heroLevel, canHit, cmdAttack,
  passable, homeOf, bossOf, bossLife, sandboxSet, sandboxSpawn, sandboxClear, mulberry32, onEvent, weaponOf,
} from '../index.js';
import * as ENGINE from '../index.js';
import { punchGap, punchReach } from '../boss.js';
import { recordEvents, seedRandom } from './helpers.js';

const C = t => (t + 0.5) * TILE;
const OPS = { 'ferro-sul-serra': 'colosso', 'binario-morto': 'treno', 'acque-nere': 'leviatano', 'cuore-d-acciaio': 'fortezza', 'ali-nere': 'avvoltoio' };
const TANK = { c: 'H', p: 'T', w: 'CN75' }, L_MG = { c: 'L', p: 'W', w: 'MG' };
const STRIKE = 1.8 + 2.8; // megalaser più cazzotto
const heroEnt = () => (S.hero && S.hero.id ? ent(S.hero.id) : null);
const fingerprint = () => JSON.stringify(serialize());
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} invece di ${b}`);

// Operazione nuova (Math.random a seme fisso); restituisce chi rimette Math.random.
function op(id, seed = 7) {
  const undo = seedRandom(seed);
  newGame('normale', 1, { operation: id });
  return undo;
}
// Poligono con Villo al livello 3 e il comportamento dei nemici indicato.
function sandbox(mode = 'hold', seed = 7) {
  const undo = seedRandom(seed);
  newGame('normale', 12345, { sandbox: true });
  sandboxSet({ hero: 3, enemyMode: mode });
  return undo;
}
// Distrugge la Macchina di Villo e fa un passo: restituisce la Vecchia di Villo comparsa.
function toVecchia() {
  const h = heroEnt();
  assert.ok(h && !h.vecchia, 'in campo c’è la Macchina');
  kill(h, E, 0);
  step(0.05);
  const v = heroEnt();
  assert.ok(v && v.vecchia, 'al passo dopo c’è la Vecchia');
  return v;
}
// Mette la Vecchia su una casella di terra libera la cui distanza dal bordo del boss (punchGap) sta tra lo e hi caselle.
function placeGap(u, b, lo, hi) {
  const bx = Math.floor(b.x / TILE), by = Math.floor(b.y / TILE);
  let best = null;
  for (let r = 0; r <= 16 && !best; r++)
    for (let ty = by - r; ty <= by + r; ty++) for (let tx = bx - r; tx <= bx + r; tx++) {
      if (best || Math.max(Math.abs(tx - bx), Math.abs(ty - by)) !== r) continue;
      if (tx < 1 || ty < 1 || tx >= MW - 1 || ty >= MH - 1 || !passable(tx, ty, false)) continue;
      const g = punchGap({ x: C(tx), y: C(ty) }, b) / TILE;
      if (g >= lo && g <= hi) best = [tx, ty];
    }
  assert.ok(best, `una casella di terra a ${lo}–${hi} caselle dal bordo del boss`);
  u.x = u.gx = C(best[0]); u.y = u.gy = C(best[1]); u.path = null;
  return punchGap(u, b) / TILE;
}
// Ferma il boss (né si muove né spara): le prove di portata sono pulite.
function freezeBoss(b) { b.speedK = 0; for (const a of b.arms || []) a.cd = 1e9; for (const p of b.parts) p.cd = 1e9; }
// Passi fino a quando la Vecchia comincia il colpo finale (al massimo secs secondi).
function untilStrike(u, secs = 30) {
  for (let i = 0; i < secs / 0.05 && !u.punch && S.phase === 'play'; i++) step(0.05);
  assert.ok(u.punch, 'la Vecchia comincia il colpo finale');
}

/* ---------- dati ---------- */

test('dati: HERO.vecchia (×500, velocità 130, laser 1,8 s, cazzotto 2,8 s, portata 4) e Clacson a palla; niente moto', () => {
  const V = HERO.vecchia;
  assert.equal(V.name, 'La Vecchia di Villo');
  assert.equal(V.label, 'Vecchia');
  assert.deepEqual(V.design, { c: 'VECCHIA', p: 'W', w: 'VECCHIA' });
  assert.deepEqual([V.power, V.speed, V.laser, V.punch, V.reach, V.jump, V.rad], [500, 130, 1.8, 2.8, 4, 4, 9]);
  assert.deepEqual(V.size, [17, 10]);
  assert.equal(V.arrive, 'Villo è nei guai: arriva la Vecchia!');
  assert.equal(V.gone, 'La Vecchia è andata: la macchina torna tra 60 secondi.');
  assert.equal(V.weapon, VECCHIA_W);
  assert.ok(isHeroDesign(V.design), 'il progetto della Vecchia è un progetto eroe (non si produce)');
  assert.equal(HERO.respawn, 60);
  assert.equal(VECCHIA_W.name, 'Clacson a palla');
  assert.equal(VECCHIA_W.short, 'Clacson');
  assert.equal(VECCHIA_W.vecchia, true);
  assert.equal(VECCHIA_W.aa, 1);
  assert.equal(VECCHIA_W.bigEvery, 0, 'niente colpo grosso');
  // voci nascoste: non si progettano
  assert.ok(CHASSIS.VECCHIA && WEAPONS.VECCHIA === VECCHIA_W);
  assert.ok(!Object.keys(CHASSIS).includes('VECCHIA') && !Object.keys(WEAPONS).includes('VECCHIA'));
  // la moto è sparita dal motore
  assert.equal(HERO.moto, undefined, 'HERO.moto non esiste più');
  assert.equal(CHASSIS.MOTO, undefined);
  assert.equal(WEAPONS.MOTO, undefined);
  assert.equal(ENGINE.MOTO_W, undefined, 'MOTO_W non è più esportata');
});

/* ---------- esistenza ---------- */

test('campagna: la Macchina distrutta torna dopo HERO.respawn, mai la Vecchia', () => {
  for (const m of [0, MISSIONS.length - 1]) {
    const undo = seedRandom(3);
    try {
      newGame('normale', 12345, { mission: m });
      const ev = recordEvents();
      kill(heroEnt(), E, 0);
      step(0.05);
      assert.equal(heroEnt(), null, `missione ${m}: nessun mezzo di Villo subito dopo`);
      assert.equal(S.hero.next, undefined);
      assert.equal(ev.of('hero').filter(d => d.state === 'vecchia').length, 0);
      assert.ok(ev.of('toast').some(t => /dal carrozziere: torna tra 60 secondi/.test(t.text)));
      for (let i = 0; i < 61 / 0.05 && !heroEnt() && S.phase === 'play'; i++) step(0.05);
      const h = heroEnt();
      assert.ok(h && !h.vecchia && h.d.c === HERO.design.c, `missione ${m}: torna la Macchina, non la Vecchia`);
      ev.stop();
    } finally { undo(); }
  }
});

test('poligono: senza l’interruttore la Macchina distrutta non diventa la Vecchia', () => {
  const undo = sandbox();
  try {
    assert.equal(S.sandbox.vecchia, undefined);
    kill(heroEnt(), E, 0);
    step(0.05);
    assert.equal(heroEnt(), null);
    assert.equal(S.hero.next, undefined);
  } finally { undo(); }
});

/* ---------- arrivo ---------- */

test('operazioni: la Macchina distrutta lascia il posto alla Vecchia al passo dopo (evento, avviso, ping, punti ×500, velocità)', () => {
  for (const id of Object.keys(OPS)) {
    const undo = op(id);
    try {
      const h = heroEnt(), macMax = h.max;
      const ev = recordEvents();
      kill(h, E, 0);
      assert.equal(S.hero.next, 'vecchia', `${id}: la Vecchia è annunciata`);
      assert.equal(heroEnt(), null, `${id}: nello stesso istante non c’è ancora`);
      assert.deepEqual(ev.of('hero').map(d => [d.state, !!d.vecchia]), [['down', false]]);
      assert.ok(!ev.of('toast').some(t => /carrozziere/.test(t.text)), `${id}: niente «dal carrozziere»`);
      step(0.05);
      const v = heroEnt();
      assert.ok(v && !v.dead, `${id}: la Vecchia è in campo`);
      assert.equal(v.hero, 'villo');
      assert.equal(v.vecchia, true);
      assert.equal(v.moto, undefined, 'nessun campo moto');
      assert.equal(v.punch, null);
      assert.deepEqual(v.d, HERO.vecchia.design);
      assert.equal(v.max, macMax * 500, `${id}: punti ×500 rispetto alla Macchina dello stesso livello`);
      assert.equal(v.max, heroLevel().hp * 500);
      assert.equal(v.hp, v.max);
      assert.equal(v.speed, 130);
      assert.equal(S.hero.down, false);
      assert.equal(S.hero.next, undefined);
      const arr = ev.of('hero').filter(d => d.state === 'vecchia');
      assert.equal(arr.length, 1, `${id}: un evento hero vecchia`);
      assert.equal(arr[0].eid, v.id);
      assert.ok(Number.isFinite(arr[0].x) && Number.isFinite(arr[0].y));
      assert.equal(ev.of('toast').filter(t => t.text === 'Villo è nei guai: arriva la Vecchia!').length, 1);
      assert.ok(ev.of('ping').some(p => p.x === arr[0].x && p.y === arr[0].y), `${id}: ping sul punto d’arrivo`);
      const hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq');
      if (hq) assert.ok(Math.hypot(arr[0].x - hq.x, arr[0].y - hq.y) < 6 * TILE, `${id}: compare accanto al comando`);
      ev.stop();
    } finally { undo(); }
  }
});

test('operazioni: la Vecchia compare anche senza comando (al centro della base)', () => {
  const undo = op('ferro-sul-serra');
  try {
    for (const s of S.ents) if (!s.dead && s.owner === P && s.type === 'hq') kill(s, E, 0, true);
    kill(heroEnt(), E, 0);
    step(0.05);
    const v = heroEnt(), home = homeOf(P);
    assert.equal(S.phase, 'play');
    assert.ok(v && v.vecchia, 'la Vecchia c’è anche senza comando');
    assert.ok(Math.hypot(v.x - C(home.x), v.y - C(home.y)) <= 13 * TILE, 'vicino al centro della base (homeOf è in caselle)');
  } finally { undo(); }
});

/* ---------- Clacson a palla ---------- */

test('Clacson a palla: ×500 rispetto alla Macchina contro i nemici normali; gli fx portano vecchia: true', () => {
  const undo = op('ferro-sul-serra');
  try {
    const mac = heroEnt();
    mac.shots = 0; // primo colpo: niente colpo grosso
    const t1 = makeUnit(E, TANK, mac.x + 4 * TILE, mac.y); t1.hp = t1.max = 1e15;
    fire(mac.x, mac.y, 0, t1, HERO_W, P, 0, mac);
    const dMac = 1e15 - t1.hp;
    t1.dead = true;
    const v = toVecchia();
    const t2 = makeUnit(E, TANK, v.x + 4 * TILE, v.y); t2.hp = t2.max = 1e15;
    const ev = recordEvents();
    fire(v.x, v.y, 0, t2, VECCHIA_W, P, 0, v);
    const dV = 1e15 - t2.hp;
    assert.ok(dMac > 0 && dV > 0);
    const k = dV / dMac;
    assert.ok(k > 495 && k < 505, `Clacson contro Bassi a palla: ×${k.toFixed(1)} invece di ×500`);
    const fx = ev.of('fx').filter(f => f.k === 'flash' || f.k === 'boom');
    assert.ok(fx.length >= 2 && fx.every(f => f.vecchia === true && f.hero === true && !f.big), 'flash e boom con vecchia: true');
    ev.stop();
    t2.dead = true;
    const t3 = makeUnit(E, TANK, v.x + 4 * TILE, v.y);
    fire(v.x, v.y, 0, t3, VECCHIA_W, P, 0, v);
    assert.ok(t3.dead || t3.hp <= 0, 'il carro nemico salta al primo colpo');
  } finally { undo(); }
});

test('Clacson a palla: nessun danno ai boss (né colpo diretto né area); la Vecchia non li prende di mira', () => {
  for (const id of Object.keys(OPS)) {
    const undo = op(id);
    try {
      const v = toVecchia(), b = bossOf();
      assert.equal(canHit(VECCHIA_W, b, v), false, `${id}: il Clacson non colpisce il boss`);
      assert.equal(canHit(weaponOf(v), b, v), false);
      const before = bossLife(b).hp, parts = b.parts.map(p => p.hp);
      fire(b.x - 3 * TILE, b.y, 0, b, VECCHIA_W, P, 0, v);
      damage(b, 1e12, P, VECCHIA_W, v.id);
      assert.equal(bossLife(b).hp, before, `${id}: vita del boss invariata`);
      assert.deepEqual(b.parts.map(p => p.hp), parts);
      // in campo: per 3 s la Vecchia non sceglie mai il boss come bersaglio
      v.order = { t: 'move' }; v.gx = v.x; v.gy = v.y; v.path = null;
      for (let i = 0; i < 60 && S.phase === 'play' && !v.punch; i++) { step(0.05); assert.notEqual(v.tgt, b.id, `${id}: il boss non è un bersaglio`); }
    } finally { undo(); }
  }
});

test('i colpi dei boss sulla Vecchia non valgono HERO_POWER volte (sulla Macchina sì)', () => {
  const undo = op('ferro-sul-serra');
  try {
    const b = bossOf(), w = WEAPONS.CN75;
    const mac = heroEnt(), h0 = mac.hp;
    damage(mac, 1000, E, w, b.id);
    assert.equal(h0 - mac.hp, hitDamage(mac, 1000 * HERO_POWER, w));
    const v = toVecchia(), v0 = v.hp;
    damage(v, 1000, E, w, b.id);
    assert.equal(v0 - v.hp, hitDamage(v, 1000, w));
  } finally { undo(); }
});

/* ---------- colpo finale ---------- */

test('colpo finale: parte a 4 caselle dal bordo del boss (tutti e cinque), non oltre; evento laser con t 1,8', () => {
  for (const [id, key] of Object.entries(OPS)) {
    const undo = op(id);
    try {
      step(0.05);
      const v = toVecchia(), b = bossOf();
      assert.equal(b.boss, key);
      freezeBoss(b);
      assert.equal(punchReach(b), 4 * TILE, `${id}: portata 4 caselle`);
      // fuori portata: niente
      placeGap(v, b, 4.6, 6.5);
      v.order = { t: 'move' }; v.path = null; // niente ricerca automatica del boss in questo passo
      const ev = recordEvents();
      step(0.05);
      assert.equal(v.punch, null, `${id}: oltre 4 caselle nessun colpo finale`);
      assert.equal(ev.of('hero').filter(d => d.state === 'laser').length, 0);
      // a 3–3,9 caselle (oltre la vecchia portata di 1): parte il megalaser
      const g = placeGap(v, b, 3, 3.9);
      const x0 = v.x, y0 = v.y;
      step(0.05);
      assert.ok(v.punch, `${id}: colpo finale a ${g.toFixed(2)} caselle`);
      assert.equal(v.punch.id, b.id);
      assert.equal(v.punch.stage, 'laser');
      near(v.punch.t, 1.8, 1e-9, `${id}: durata del laser`);
      const le = ev.of('hero').filter(d => d.state === 'laser');
      assert.equal(le.length, 1);
      assert.deepEqual(le[0], { state: 'laser', boss: key, eid: b.id, x: x0, y: y0, t: 1.8 });
      assert.equal(ev.of('hero').filter(d => d.state === 'punch').length, 0, 'il cazzotto non è ancora partito');
      ev.stop();
    } finally { undo(); }
  }
});

test('colpo finale: il Leviatano immerso si aspetta; appena riemerge, megalaser', () => {
  const undo = op('acque-nere');
  try {
    step(0.05);
    const v = toVecchia(), b = bossOf();
    freezeBoss(b);
    placeGap(v, b, 1, 3.5);
    v.order = { t: 'move' }; v.path = null; v.gx = v.x; v.gy = v.y; // resta lì
    b.sub = true; b.diveEnd = S.time + 2;
    const ev = recordEvents();
    let n = 0;
    while (b.sub && n++ < 60) {
      step(0.05);
      if (b.sub) assert.equal(v.punch, null, `immerso (a ${(punchGap(v, b) / TILE).toFixed(2)} caselle): niente colpo finale`);
    }
    assert.equal(b.sub, false, 'il Leviatano riemerge');
    assert.equal(v.punch, null, 'nel passo della riemersione ancora niente (riemerge lontano, ad almeno 10 caselle)');
    placeGap(v, b, 2.2, 3.8);
    step(0.05);
    assert.ok(v.punch && v.punch.id === b.id && v.punch.stage === 'laser', 'riemerso a portata: megalaser subito');
    assert.equal(ev.of('hero').filter(d => d.state === 'laser').length, 1);
    ev.stop();
  } finally { undo(); }
});

test('colpo finale: laser 1,8 s poi cazzotto 2,8 s, ferma e invulnerabile (anche all’atomica), boss giù con by: punch e vittoria', () => {
  for (const [id, key] of Object.entries(OPS)) {
    const undo = op(id);
    try {
      step(0.05);
      const v = toVecchia(), b = bossOf();
      const ev = recordEvents();
      untilStrike(v, 60);
      const t0 = S.time, x0 = v.x, y0 = v.y, hp0 = v.hp;
      assert.equal(v.punch.stage, 'laser');
      damage(v, 1e15, E, WEAPONS.CN75, b.id);
      damage(v, 1e15, E, null, 0);
      assert.equal(v.hp, hp0, `${id}: durante il colpo finale nessun danno`);
      const tank = makeUnit(P, TANK, v.x + TILE, v.y);
      S.nukes.push({ state: 'fall', owner: E, x: v.x, y: v.y, t: S.time + 0.04, r: NUKE.radius, bomber: 0 });
      let boomed = false, tPunch = null;
      while (v.punch && S.phase === 'play') {
        step(0.05);
        if (S.nukes.some(n => n.state === 'zone')) boomed = true;
        if (v.punch) {
          if (v.punch.stage === 'punch' && tPunch == null) tPunch = S.time;
          assert.equal(v.x, x0, `${id}: ferma (x)`);
          assert.equal(v.y, y0, `${id}: ferma (y)`);
          assert.equal(v.hp, hp0, `${id}: invulnerabile (${v.punch.stage})`);
          assert.ok(!b.dead, `${id}: il boss resiste fino alla fine del cazzotto`);
        }
        assert.ok(S.time - t0 < STRIKE + 0.4, `${id}: il colpo finale dura 4,6 s`);
      }
      assert.ok(boomed, `${id}: l’atomica è esplosa durante il colpo finale`);
      assert.ok(tank.dead || tank.hp < tank.max, `${id}: l’atomica ha colpito il resto`);
      assert.ok(!v.dead, `${id}: la Vecchia è ancora in campo`);
      near(tPunch - t0, 1.8, 0.06, `${id}: il cazzotto parte dopo 1,8 s di laser`);
      near(S.time - t0, STRIKE, 0.06, `${id}: durata del colpo finale`);
      const hs = ev.of('hero').filter(d => d.state === 'laser' || d.state === 'punch');
      assert.deepEqual(hs.map(d => [d.state, d.boss, d.eid, d.t, d.x, d.y]), [['laser', key, b.id, 1.8, x0, y0], ['punch', key, b.id, 2.8, x0, y0]]);
      assert.ok(b.dead, `${id}: boss distrutto`);
      assert.ok(b.parts.every(p => p.dead && p.hp === 0), `${id}: tutte le parti distrutte`);
      const downs = ev.of('boss').filter(d => d.state === 'down');
      assert.equal(downs.length, 1);
      assert.equal(downs[0].by, 'punch');
      assert.equal(downs[0].id, key);
      const tEnd = S.time;
      for (let i = 0; i < 20 && S.phase === 'play'; i++) step(0.05); // l'obiettivo si controlla a intervalli
      assert.ok(S.time - tEnd <= 1, `${id}: vittoria entro 1 s dal cazzotto`);
      assert.equal(S.phase, 'won', `${id}: vittoria`);
      assert.deepEqual(ev.of('end').map(e => e.won), [true]);
      ev.stop();
    } finally { undo(); }
  }
});

test('megalaser: non toglie punti al boss né alle parti', () => {
  const undo = op('ferro-sul-serra');
  try {
    step(0.05);
    // nessun altro tira al boss: i mezzi del giocatore via, gli edifici non sparano
    for (const e of S.ents) if (!e.dead && e.owner === P && !e.hero) { if (e.kind === 'unit') { e.dead = true; } else e.cd = 1e9; }
    const v = toVecchia(), b = bossOf();
    untilStrike(v, 60);
    const life0 = bossLife(b).hp, parts0 = b.parts.map(p => p.hp), hull0 = b.hp;
    while (v.punch && v.punch.stage === 'laser') step(0.05);
    assert.equal(v.punch.stage, 'punch');
    assert.equal(bossLife(b).hp, life0, 'vita invariata dopo il megalaser');
    assert.equal(b.hp, hull0);
    assert.deepEqual(b.parts.map(p => p.hp), parts0);
  } finally { undo(); }
});

// Colpi sparati vicino al punto (x, y) entro r pixel: gli fx flash del motore (uno a colpo).
const shotsNear = (ev, x, y, r) => ev.of('fx').filter(f => f.k === 'flash' && Math.hypot(f.x - x, f.y - y) <= r).length;

test('boss stordito: durante il colpo finale né lo scafo né le parti sparano; gli altri nemici sì', () => {
  const undo = sandbox('defend');
  try {
    const id = sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24));
    assert.ok(id, 'il Colosso compare');
    const b = bossOf();
    // un bersaglio robusto a tiro del boss e un carro nemico normale lontano dal boss, con il suo bersaglio
    const bait = makeUnit(P, TANK, b.x - 5 * TILE, b.y); bait.hp = bait.max = 1e12; bait.cd = 1e9;
    const foe = makeUnit(E, L_MG, b.x + 14 * TILE, b.y + 10 * TILE);
    const bait2 = makeUnit(P, TANK, foe.x - 3 * TILE, foe.y); bait2.hp = bait2.max = 1e12; bait2.cd = 1e9;
    const R = b.rad + 2 * TILE;
    // prima: il boss spara
    let ev = recordEvents();
    for (let i = 0; i < 80; i++) step(0.05);
    const before = shotsNear(ev, b.x, b.y, R);
    ev.stop();
    assert.ok(before > 0, `senza colpo finale il Colosso spara (${before} colpi in 4 s)`);
    // la Vecchia a portata: colpo finale
    sandboxSet({ vecchia: true });
    const v = heroEnt();
    placeGap(v, b, 2.5, 3.8);
    cmdAttack([v], b);
    step(0.05);
    assert.ok(v.punch, 'colpo finale iniziato');
    ev = recordEvents();
    let foeShots = 0, cd = foe.cd;
    const t0 = S.time;
    while (v.punch && S.time - t0 < STRIKE + 0.3) {
      step(0.05);
      if (foe.cd > cd) foeShots++;
      cd = foe.cd;
      if (v.punch) for (const p of b.parts) assert.ok(!p.dead || p.hp <= 0);
    }
    const during = shotsNear(ev, b.x, b.y, R);
    ev.stop();
    assert.equal(during, 0, 'stordito: nessun colpo dal boss né dalle sue parti per tutto il colpo finale');
    assert.ok(foeShots > 0, `gli altri nemici continuano a sparare (${foeShots} colpi del carro)`);
    assert.ok(b.dead, 'alla fine il Colosso è distrutto');
  } finally { undo(); }
});

test('boss stordito: la Fortezza non fa decollare bombardieri durante il colpo finale', () => {
  // prova di controllo: senza colpo finale, all'ora giusta il bombardiere decolla
  {
    const undo = op('cuore-d-acciaio');
    try {
      step(0.05);
      bossOf().nextNuke = S.time + 0.5;
      const ev = recordEvents();
      for (let i = 0; i < 40; i++) step(0.05);
      assert.equal(ev.of('nuke').filter(n => n.state === 'launch').length, 1, 'controllo: il bombardiere decolla');
      ev.stop();
    } finally { undo(); }
  }
  const undo = op('cuore-d-acciaio');
  try {
    step(0.05);
    const v = toVecchia(), b = bossOf();
    placeGap(v, b, 2, 3.8);
    step(0.05);
    assert.ok(v.punch, 'colpo finale iniziato');
    b.nextNuke = S.time + 0.5; // sarebbe l'ora del bombardiere
    const bomber0 = b.bomberId;
    const ev = recordEvents();
    while (v.punch && S.phase === 'play') step(0.05);
    assert.equal(ev.of('nuke').filter(n => n.state === 'launch').length, 0, 'nessun bombardiere in volo');
    assert.equal(b.bomberId, bomber0);
    assert.equal(S.ents.filter(e => !e.dead && e.bomber && e.owner === E).length, 0);
    ev.stop();
  } finally { undo(); }
});

test('boss stordito: l’Avvoltoio non sgancia bombe a tappeto; quelle già in caduta esplodono', () => {
  // prova di controllo: senza colpo finale, sopra il comando bombarda subito
  {
    const undo = op('ali-nere');
    try {
      step(0.05);
      const b = bossOf(), hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq');
      b.x = hq.x; b.y = hq.y; b.awake = true; b.goal = { id: hq.id, x: hq.x, y: hq.y }; b.retgt = 30; b.nextBomb = 0;
      const ev = recordEvents();
      for (let i = 0; i < 40; i++) step(0.05);
      assert.ok(ev.of('toast').some(t => /bombarda a tappeto/.test(t.text)), 'controllo: bombarda a tappeto');
      ev.stop();
    } finally { undo(); }
  }
  const undo = op('ali-nere');
  try {
    step(0.05);
    const v = toVecchia(), b = bossOf();
    // l'Avvoltoio sopra il comando del giocatore, pronto a bombardare
    const hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq');
    b.x = hq.x; b.y = hq.y; b.awake = true; b.goal = { id: hq.id, x: hq.x, y: hq.y }; b.retgt = 30; b.nextBomb = 1e9;
    placeGap(v, b, 1, 3.8);
    step(0.05);
    assert.ok(v.punch, 'colpo finale iniziato');
    b.nextBomb = 0; b.goal = { id: hq.id, x: hq.x, y: hq.y }; b.retgt = 30;
    b.drops = [{ x: hq.x + 3 * TILE, y: hq.y, t: S.time + 0.5 }]; // una bomba già in caduta
    const ev = recordEvents();
    let bombsAdded = 0;
    while (v.punch && S.phase === 'play') { const n = b.drops.length; step(0.05); if (!b.dead && b.drops.length > n) bombsAdded++; }
    assert.equal(bombsAdded, 0, 'nessuna nuova bomba a tappeto');
    assert.ok(!ev.of('toast').some(t => /bombarda a tappeto/.test(t.text)), 'nessun avviso di bombardamento');
    assert.equal(ev.of('fx').filter(f => f.k === 'boom' && f.bomb).length, 1, 'la bomba già in caduta esplode');
    ev.stop();
  } finally { undo(); }
});

test('ordini: senza ordini la Vecchia va da sola verso il boss; cmdAttack su un boss è accettato', () => {
  const undo = op('ferro-sul-serra');
  try {
    const v = toVecchia(), b = bossOf();
    const d0 = punchGap(v, b);
    for (let i = 0; i < 100; i++) step(0.05);
    const d1 = punchGap(v, b);
    assert.ok(d1 < d0 - 3 * TILE, `si avvicina da sola: ${Math.round(d0)} → ${Math.round(d1)} px`);
    assert.equal(v.order.t, 'idle', 'senza ordini');
    cmdAttack([v], b);
    assert.deepEqual(v.order, { t: 'attack', id: b.id });
    assert.equal(v.tgt, b.id);
  } finally { undo(); }
});

test('ordini nel poligono: senza ordini la Vecchia resta ferma; con cmdAttack sul boss arriva e lo distrugge', () => {
  const undo = sandbox('hold');
  try {
    sandboxSet({ vecchia: true });
    const v = heroEnt();
    assert.ok(v.vecchia);
    const b = sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24));
    const boss = bossOf();
    assert.ok(boss, `il Colosso compare (${JSON.stringify(b)})`);
    const x0 = v.x, y0 = v.y;
    for (let i = 0; i < 60; i++) step(0.05);
    assert.ok(Math.hypot(v.x - x0, v.y - y0) < TILE, 'nel poligono senza ordini non va a cercare il boss');
    assert.equal(v.punch, null);
    const ev = recordEvents();
    cmdAttack([v], boss);
    assert.equal(v.order.t, 'attack');
    untilStrike(v, 40);
    for (let i = 0; i < 110 && !boss.dead; i++) step(0.05);
    assert.ok(boss.dead, 'il Colosso è distrutto dal colpo finale');
    assert.equal(ev.of('boss').filter(d => d.state === 'down')[0].by, 'punch');
    assert.equal(S.phase, 'play', 'il poligono non finisce');
    step(0.05);
    assert.equal(v.punch, null);
    assert.equal(v.order.t, 'idle');
    ev.stop();
  } finally { undo(); }
});

/* ---------- ciclo ---------- */

test('ciclo: Vecchia distrutta → avviso e Macchina dopo 60 s; alla Macchina distrutta torna la Vecchia', () => {
  const undo = op('ferro-sul-serra');
  try {
    const v = toVecchia();
    const ev = recordEvents();
    kill(v, E, 0);
    const down = ev.of('hero').filter(d => d.state === 'down');
    assert.equal(down.length, 1);
    assert.equal(down[0].vecchia, true);
    assert.ok(ev.of('toast').some(t => t.text === 'La Vecchia è andata: la macchina torna tra 60 secondi.'));
    assert.equal(S.hero.down, true);
    assert.equal(S.hero.next, undefined, 'dopo la Vecchia non torna la Vecchia');
    near(S.hero.backAt, S.time + 60, 1e-9, 'ritorno tra 60 s');
    const tDown = S.time;
    while (S.time < tDown + 59.9) { step(0.05); assert.equal(heroEnt(), null, 'ancora dal carrozziere'); }
    for (let i = 0; i < 10 && !heroEnt(); i++) step(0.05);
    const mac = heroEnt();
    assert.ok(mac && !mac.vecchia, 'torna la Macchina');
    assert.equal(mac.max, heroLevel().hp);
    assert.equal(ev.of('hero').filter(d => d.state === 'back').length, 1);
    kill(mac, E, 0);
    step(0.05);
    const v2 = heroEnt();
    assert.ok(v2 && v2.vecchia, 'alla distruzione successiva della Macchina torna la Vecchia');
    assert.equal(ev.of('hero').filter(d => d.state === 'vecchia').length, 1);
    ev.stop();
  } finally { undo(); }
});

/* ---------- poligono ---------- */

test('poligono: sandboxSet({ vecchia }) con Villo; errori senza Villo o con un valore non booleano', () => {
  const undo = seedRandom(7);
  try {
    newGame('normale', 12345, { sandbox: true });
    assert.throws(() => sandboxSet({ vecchia: true }), /serve Villo/);
    assert.doesNotThrow(() => sandboxSet({ vecchia: false }), 'spegnere senza Villo non è un errore');
    sandboxSet({ hero: 3 });
    for (const val of [1, 0, 'si', null, {}]) assert.throws(() => sandboxSet({ vecchia: val }), /non valido/, JSON.stringify(val));
    const mac = heroEnt(), x = mac.x, y = mac.y, L3 = heroLevel().hp;
    const ev = recordEvents();
    sandboxSet({ vecchia: true });
    const v = heroEnt();
    assert.ok(v.vecchia && v.id !== mac.id && mac.dead, 'la Vecchia prende il posto della Macchina');
    assert.deepEqual([v.x, v.y], [x, y], 'nello stesso punto');
    assert.equal(v.max, L3 * 500, 'al livello di Villo, punti ×500');
    assert.equal(S.sandbox.vecchia, true);
    assert.equal(S.sandbox.moto, undefined);
    assert.equal(ev.of('hero').filter(d => d.state === 'vecchia').length, 1);
    assert.ok(ev.of('toast').some(t => t.text === HERO.vecchia.arrive));
    sandboxSet({ vecchia: true });
    assert.equal(heroEnt(), v, 'di nuovo true: nessun cambio');
    sandboxSet({ hero: 5 });
    assert.ok(heroEnt().vecchia && heroEnt().max === heroLevel().hp * 500, 'cambiando livello resta la Vecchia');
    sandboxSet({ vecchia: false });
    assert.ok(!heroEnt().vecchia && S.sandbox.vecchia === undefined, 'false rimette la Macchina');
    sandboxSet({ vecchia: true });
    sandboxSet({ hero: false });
    assert.equal(S.sandbox.vecchia, undefined, 'spegnendo Villo si spegne anche la Vecchia');
    assert.throws(() => sandboxSet({ vecchia: true }), /serve Villo/);
    sandboxSet({ hero: 2, vecchia: true });
    assert.ok(heroEnt().vecchia, 'hero e vecchia insieme: prima hero, poi vecchia');
    kill(heroEnt(), E, 0);
    assert.equal(S.sandbox.vecchia, false, 'Vecchia distrutta: l’interruttore torna spento');
    assert.ok(ev.of('toast').some(t => t.text === HERO.vecchia.gone));
    for (let i = 0; i < 62 / 0.05 && !heroEnt(); i++) step(0.05);
    assert.ok(heroEnt() && !heroEnt().vecchia, 'torna la Macchina');
    ev.stop();
  } finally { undo(); }
});

/* ---------- salvataggi ---------- */

for (const stage of ['laser', 'punch']) {
  test(`salvataggio durante il colpo finale (${stage === 'laser' ? 'megalaser' : 'cazzotto'}): dopo il caricamento la partita procede identica fino alla vittoria`, () => {
    const undo = op('ferro-sul-serra');
    try {
      step(0.05);
      const v = toVecchia();
      untilStrike(v, 60);
      for (let i = 0; i < 10; i++) step(0.05);
      if (stage === 'punch') { while (v.punch.stage === 'laser') step(0.05); for (let i = 0; i < 10; i++) step(0.05); }
      assert.ok(v.punch && v.punch.stage === stage && v.punch.t > 0.3, `a metà ${stage}`);
      const saved = fingerprint(), left = { ...v.punch };
      let u2 = seedRandom(77);
      for (let i = 0; i < 140 && S.phase === 'play'; i++) step(0.05);
      u2();
      const a = { fp: fingerprint(), phase: S.phase, time: S.time };
      loadState(JSON.parse(saved));
      const v2 = heroEnt();
      assert.ok(v2 && v2.vecchia, 'dopo il caricamento c’è la Vecchia');
      assert.deepEqual(v2.punch, { id: bossOf().id, t: left.t, stage }, 'il colpo finale riprende dal punto salvato');
      u2 = seedRandom(77);
      for (let i = 0; i < 140 && S.phase === 'play'; i++) step(0.05);
      u2();
      const b = { fp: fingerprint(), phase: S.phase, time: S.time };
      assert.deepEqual([b.phase, b.time], [a.phase, a.time]);
      assert.equal(a.phase, 'won');
      assert.ok(a.fp === b.fp, 'stato identico');
    } finally { undo(); }
  });
}

test('salvataggio fra la distruzione della Macchina e l’arrivo della Vecchia: la Vecchia arriva dopo il caricamento', () => {
  const undo = op('ferro-sul-serra');
  try {
    kill(heroEnt(), E, 0);
    assert.equal(S.hero.next, 'vecchia');
    loadState(JSON.parse(fingerprint()));
    assert.equal(S.hero.next, 'vecchia', 'l’arrivo resta annunciato');
    const ev = recordEvents();
    step(0.05);
    assert.ok(heroEnt() && heroEnt().vecchia);
    assert.equal(ev.of('hero').filter(d => d.state === 'vecchia').length, 1);
    ev.stop();
  } finally { undo(); }
});

test('boss distrutto da altro durante il colpo finale: un solo boss down (senza by), niente cazzotto a vuoto', () => {
  // durante il megalaser, in operazione: si vince una volta sola e il cazzotto non parte
  {
    const undo = op('ferro-sul-serra');
    try {
      step(0.05);
      const v = toVecchia(), b = bossOf();
      untilStrike(v, 60);
      const ev = recordEvents();
      for (let i = 0; i < 10; i++) step(0.05);
      assert.equal(v.punch.stage, 'laser');
      for (const p of b.parts) if (!p.dead) p.hp = 1;
      b.hp = 1; b.phase = BOSSES[b.boss].phases.length + 1;
      for (let i = 0; i <= b.parts.length && !b.dead; i++) damage(b, 1e4, P, WEAPONS.CN75, 0);
      assert.ok(b.dead);
      for (let i = 0; i < 120; i++) step(0.05);
      const downs = ev.of('boss').filter(d => d.state === 'down');
      assert.equal(downs.length, 1, 'un solo boss down');
      assert.equal(downs[0].by, undefined, 'non è del cazzotto');
      assert.equal(ev.of('hero').filter(d => d.state === 'punch').length, 0, 'niente cazzotto dopo il laser');
      assert.equal(S.phase, 'won');
      assert.deepEqual(ev.of('end').map(e => e.won), [true]);
      ev.stop();
    } finally { undo(); }
  }
  // durante il cazzotto, nel poligono: il colpo finisce a vuoto e la Vecchia torna libera
  {
    const undo = sandbox('hold');
    try {
      sandboxSet({ vecchia: true });
      const v = heroEnt();
      assert.ok(sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24)), 'il Colosso compare');
      const b = bossOf();
      cmdAttack([v], b);
      untilStrike(v, 40);
      while (v.punch && v.punch.stage === 'laser') step(0.05);
      const ev = recordEvents();
      step(0.05);
      assert.equal(v.punch.stage, 'punch');
      sandboxClear(E);
      assert.ok(b.dead || !S.ents.includes(b), 'il boss non c’è più');
      for (let i = 0; i < 70; i++) step(0.05);
      assert.equal(v.punch, null, 'il colpo finale finisce');
      assert.equal(ev.of('boss').filter(d => d.state === 'down' && d.by === 'punch').length, 0, 'nessun boss down del cazzotto');
      assert.equal(ev.of('hero').filter(d => d.state === 'laser' || d.state === 'punch').length, 0, 'nessun nuovo colpo finale');
      assert.equal(v.order.t, 'idle', 'la Vecchia è di nuovo libera');
      assert.ok(!v.dead);
      ev.stop();
    } finally { undo(); }
  }
});

/* ---------- campagna, schermaglia e poligono senza Vecchia: identici a prima ---------- */

// Partita con Math.random a seme fisso, la Macchina di Villo distrutta a killAt secondi (se c'è), simulata a passi di
// 0,05 s per secs secondi; impronta dello stato finale (mezzi ed edifici, risorse, stato di Villo).
function campaignPrint(opts, killAt, secs) {
  const orig = Math.random; Math.random = mulberry32(7);
  try {
    newGame('normale', 12345, opts);
    if (opts.sandbox) sandboxSet({ hero: 3 });
    let killed = 0, back = 0;
    const stop = onEvent((t, d) => { if (t === 'hero' && d.state === 'back') back++; });
    for (let i = 0, n = Math.round(secs / 0.05); i < n && S.phase === 'play'; i++) {
      if (killAt != null && !killed && S.time >= killAt && S.hero && S.hero.id) { kill(ent(S.hero.id), E, 0); killed++; }
      step(0.05);
    }
    stop();
    // e.moto resta nell'impronta (sempre 0) perché le impronte sono quelle calcolate prima della moto
    const ents = S.ents.filter(e => !e.dead).map(e => [e.id, e.owner, e.type || 'u', e.kind, Math.round(e.x), Math.round(e.y), Math.round(e.hp), e.d ? `${e.d.c}${e.d.p}${e.d.w}` : '', e.moto || e.vecchia ? 1 : 0]);
    const str = JSON.stringify({ t: Math.round(S.time * 100), ph: S.phase, res: S.res.map(Math.round), ents, hero: S.hero && { ...S.hero } });
    return { hash: createHash('sha256').update(str).digest('hex').slice(0, 16), phase: S.phase, time: +S.time.toFixed(1), killed, back };
  } finally { Math.random = orig; }
}
// Impronte calcolate con il motore del commit bf2ebd1 (prima della fase C): le missioni con la Macchina distrutta a
// 20 s (torna dopo 60 s), la schermaglia, il poligono con Villo distrutto e la mappa disegnata di Latina.
const PRINTS = [
  ...['27fab6d115f6c27c', '216db25986d2020c', 'edc5820c8efaa31a', 'cb492ebca2b5b6ef', 'd25312279dd8bf46', '88bff7a618eabcaf', 'eafce4031fdedc27', '38eed7552de84698']
    .map((hash, m) => ({ name: `missione ${m + 1}`, opts: { mission: m }, killAt: 20, secs: 200, want: { hash, phase: 'play', time: 200, killed: 1, back: 1 } })),
  { name: 'schermaglia', opts: {}, killAt: null, secs: 300, want: { hash: 'e6941e7cd725fea0', phase: 'lost', time: 276.1, killed: 0, back: 0 } },
  { name: 'poligono', opts: { sandbox: true }, killAt: 20, secs: 120, want: { hash: '42c3f886afbedef9', phase: 'play', time: 120, killed: 1, back: 1 } },
  { name: 'Latina', opts: { map: 'latina' }, killAt: null, secs: 200, want: { hash: '70b669cde4626d22', phase: 'play', time: 200, killed: 0, back: 0 } },
];
test('impronte invariate rispetto a prima della fase C: campagna (Macchina distrutta e tornata), schermaglia, poligono, Latina', () => {
  assert.equal(MISSIONS.length, 8);
  for (const c of PRINTS) assert.deepEqual(campaignPrint(c.opts, c.killAt, c.secs), c.want, c.name);
});
