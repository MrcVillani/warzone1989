// Moto di Villo (piano 11, «Villo in moto»): solo nelle operazioni speciali (e nel poligono con sandboxSet({ moto })).
// Arrivo al passo dopo la distruzione della Macchina, punti e danno ×HERO.moto.power, velocità; Sgasata (niente danno
// ai boss, ×1000 ai nemici normali); il cazzotto (portata, salto sui boss in volo o in acqua, attesa del Leviatano
// immerso, invulnerabilità anche all'atomica, boss distrutto con by: 'punch' e vittoria); ordini; ciclo moto →
// Macchina → moto; interruttore del poligono; salvataggi; campagna, schermaglia e poligono senza moto identici a prima.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  TILE, MW, MH, P, E, HERO, HERO_W, HERO_POWER, MOTO_W, WEAPONS, CHASSIS, NUKE, MISSIONS, BOSSES, isHeroDesign,
  S, ent, newGame, step, serialize, loadState, makeUnit, kill, damage, fire, hitDamage, heroLevel, canHit, cmdAttack,
  passable, homeOf, bossOf, bossLife, sandboxSet, sandboxSpawn, sandboxClear, mulberry32, onEvent, weaponOf,
} from '../index.js';
import { punchGap, punchReach } from '../boss.js';
import { recordEvents, seedRandom } from './helpers.js';

const C = t => (t + 0.5) * TILE;
const OPS = { 'ferro-sul-serra': 'colosso', 'binario-morto': 'treno', 'acque-nere': 'leviatano', 'cuore-d-acciaio': 'fortezza', 'ali-nere': 'avvoltoio' };
const TANK = { c: 'H', p: 'T', w: 'CN75' };
const heroEnt = () => (S.hero && S.hero.id ? ent(S.hero.id) : null);
const fingerprint = () => JSON.stringify(serialize());

// Operazione nuova (Math.random a seme fisso); restituisce chi rimette Math.random.
function op(id, seed = 7) {
  const undo = seedRandom(seed);
  newGame('normale', 1, { operation: id });
  return undo;
}
// Distrugge la Macchina di Villo e fa un passo: restituisce la Moto di Villo comparsa.
function toMoto() {
  const h = heroEnt();
  assert.ok(h && !h.moto, 'in campo c’è la Macchina');
  kill(h, E, 0);
  step(0.05);
  const m = heroEnt();
  assert.ok(m && m.moto, 'al passo dopo c’è la moto');
  return m;
}
// Mette la moto su una casella di terra libera la cui distanza dal bordo del boss (punchGap) sta tra lo e hi caselle.
function placeGap(u, b, lo, hi) {
  const bx = Math.floor(b.x / TILE), by = Math.floor(b.y / TILE);
  let best = null;
  for (let r = 0; r <= 14 && !best; r++)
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
// Ferma il mondo attorno alla moto: senza boss che si muovono e sparano (cd) le prove di portata sono pulite.
function freezeBoss(b) { b.speedK = 0; b.cd = 1e9; if (b.arms) b.arms.cd = 1e9; for (const p of b.parts) p.cd = 1e9; }
// Passi fino a quando la moto comincia il cazzotto (al massimo secs secondi).
function untilPunch(u, secs = 30) {
  for (let i = 0; i < secs / 0.05 && !u.punch && S.phase === 'play'; i++) step(0.05);
  assert.ok(u.punch, 'la moto tira il cazzotto');
}

/* ---------- dati ---------- */

test('dati: HERO.moto (potenza 1000, velocità 165, cazzotto 2,8 s, portata 1 casella, salto 4) e arma Sgasata', () => {
  const M = HERO.moto;
  assert.deepEqual([M.power, M.speed, M.punch, M.reach, M.jump], [1000, 165, 2.8, 1, 4]);
  assert.equal(M.rage, 'Villo si è incazzato! Arriva in moto alla base.');
  assert.equal(M.weapon, MOTO_W);
  assert.deepEqual(M.design, { c: 'MOTO', p: 'W', w: 'MOTO' });
  assert.ok(isHeroDesign(M.design), 'il progetto della moto è un progetto eroe (non si produce)');
  assert.equal(HERO.respawn, 60);
  assert.equal(MOTO_W.moto, true);
  assert.equal(MOTO_W.aa, 1);
  assert.equal(MOTO_W.bigEvery, 0, 'niente colpo grosso');
  // la moto non compare tra telai e armi elencabili (non si progetta)
  assert.ok(CHASSIS.MOTO && WEAPONS.MOTO === MOTO_W);
  assert.ok(!Object.keys(CHASSIS).includes('MOTO') && !Object.keys(WEAPONS).includes('MOTO'));
});

/* ---------- esistenza ---------- */

test('campagna: la Macchina distrutta torna dopo HERO.respawn, mai la moto', () => {
  for (const m of [0, MISSIONS.length - 1]) {
    const undo = seedRandom(3);
    try {
      newGame('normale', 12345, { mission: m });
      const ev = recordEvents();
      kill(heroEnt(), E, 0);
      step(0.05);
      assert.equal(heroEnt(), null, `missione ${m}: nessun mezzo di Villo subito dopo`);
      assert.equal(S.hero.next, undefined);
      assert.equal(ev.of('hero').filter(d => d.state === 'moto').length, 0);
      assert.ok(ev.of('toast').some(t => /dal carrozziere: torna tra 60 secondi/.test(t.text)));
      for (let i = 0; i < 61 / 0.05 && !heroEnt() && S.phase === 'play'; i++) step(0.05);
      const h = heroEnt();
      assert.ok(h && !h.moto && h.d.c === HERO.design.c, `missione ${m}: torna la Macchina, non la moto`);
      ev.stop();
    } finally { undo(); }
  }
});

test('poligono: senza l’interruttore la Macchina distrutta non diventa moto', () => {
  const undo = seedRandom(7);
  try {
    newGame('normale', 12345, { sandbox: true });
    sandboxSet({ hero: 4 });
    assert.equal(S.sandbox.moto, undefined);
    kill(heroEnt(), E, 0);
    step(0.05);
    assert.equal(heroEnt(), null);
    assert.equal(S.hero.next, undefined);
  } finally { undo(); }
});

/* ---------- arrivo ---------- */

test('operazioni: la Macchina distrutta lascia il posto alla moto al passo dopo (evento, avviso, punti ×1000, velocità)', () => {
  for (const id of Object.keys(OPS)) {
    const undo = op(id);
    try {
      const h = heroEnt(), macMax = h.max, rank = 0;
      assert.equal(h.rank || 0, rank);
      const ev = recordEvents();
      kill(h, E, 0);
      assert.equal(S.hero.next, 'moto', `${id}: la moto è annunciata`);
      assert.equal(heroEnt(), null, `${id}: nello stesso istante non c’è ancora`);
      const down = ev.of('hero');
      assert.deepEqual(down.map(d => [d.state, !!d.moto]), [['down', false]]);
      assert.ok(!ev.of('toast').some(t => /carrozziere/.test(t.text)), `${id}: niente «dal carrozziere»`);
      step(0.05);
      const m = heroEnt();
      assert.ok(m && !m.dead, `${id}: la moto è in campo`);
      assert.equal(m.hero, 'villo');
      assert.equal(m.moto, true);
      assert.equal(m.punch, null);
      assert.deepEqual(m.d, HERO.moto.design);
      assert.equal(m.max, macMax * HERO.moto.power, `${id}: punti ×1000 rispetto alla Macchina dello stesso livello`);
      assert.equal(m.max, heroLevel().hp * 1000);
      assert.equal(m.hp, m.max);
      assert.equal(m.speed, 165);
      assert.equal(S.hero.down, false);
      assert.equal(S.hero.next, undefined);
      const arr = ev.of('hero').filter(d => d.state === 'moto');
      assert.equal(arr.length, 1, `${id}: un evento hero moto`);
      assert.equal(arr[0].eid, m.id);
      assert.ok(Number.isFinite(arr[0].x) && Number.isFinite(arr[0].y));
      assert.equal(ev.of('toast').filter(t => t.text === 'Villo si è incazzato! Arriva in moto alla base.').length, 1);
      // vicino al comando del giocatore
      const hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq');
      if (hq) assert.ok(Math.hypot(arr[0].x - hq.x, arr[0].y - hq.y) < 6 * TILE, `${id}: compare accanto al comando`);
      ev.stop();
    } finally { undo(); }
  }
});

test('operazioni: la moto compare anche senza comando (al centro della base)', () => {
  const undo = op('ferro-sul-serra');
  try {
    for (const s of S.ents) if (!s.dead && s.owner === P && s.type === 'hq') kill(s, E, 0, true);
    kill(heroEnt(), E, 0);
    step(0.05);
    const m = heroEnt(), home = homeOf(P);
    assert.equal(S.phase, 'play');
    assert.ok(m && m.moto, 'la moto c’è anche senza comando');
    assert.ok(Math.hypot(m.x - C(home.x), m.y - C(home.y)) <= 13 * TILE, 'vicino al centro della base (homeOf è in caselle)');
  } finally { undo(); }
});

/* ---------- Sgasata ---------- */

test('Sgasata: ×1000 rispetto alla Macchina contro i nemici normali; ogni nemico che tocca salta', () => {
  const undo = op('ferro-sul-serra');
  try {
    const mac = heroEnt();
    mac.shots = 0; // primo colpo: niente colpo grosso
    const t1 = makeUnit(E, TANK, mac.x + 4 * TILE, mac.y); t1.hp = t1.max = 1e15;
    fire(mac.x, mac.y, 0, t1, HERO_W, P, 0, mac);
    const dMac = 1e15 - t1.hp;
    t1.dead = true;
    const m = toMoto();
    const t2 = makeUnit(E, TANK, m.x + 4 * TILE, m.y); t2.hp = t2.max = 1e15;
    fire(m.x, m.y, 0, t2, MOTO_W, P, 0, m);
    const dMoto = 1e15 - t2.hp;
    assert.ok(dMac > 0 && dMoto > 0);
    const k = dMoto / dMac;
    assert.ok(k > 990 && k < 1010, `Sgasata contro Bassi a palla: ×${k.toFixed(1)} invece di ×1000`);
    t2.dead = true;
    // un carro pesante con i suoi punti salta al primo colpo
    const t3 = makeUnit(E, TANK, m.x + 4 * TILE, m.y);
    fire(m.x, m.y, 0, t3, MOTO_W, P, 0, m);
    assert.ok(t3.dead || t3.hp <= 0, 'il carro nemico salta al primo colpo');
  } finally { undo(); }
});

test('Sgasata: nessun danno ai boss (né colpo diretto né area); la moto non li prende di mira', () => {
  for (const id of Object.keys(OPS)) {
    const undo = op(id);
    try {
      const m = toMoto(), b = bossOf();
      assert.equal(canHit(MOTO_W, b, m), false, `${id}: Sgasata non colpisce il boss`);
      assert.equal(canHit(weaponOf(m), b, m), false);
      const before = bossLife(b).hp, parts = b.parts.map(p => p.hp);
      fire(b.x - 3 * TILE, b.y, 0, b, MOTO_W, P, 0, m);
      damage(b, 1e12, P, MOTO_W, m.id);
      assert.equal(bossLife(b).hp, before, `${id}: vita del boss invariata`);
      assert.deepEqual(b.parts.map(p => p.hp), parts);
    } finally { undo(); }
  }
});

test('i colpi dei boss sulla moto non valgono HERO_POWER volte (sulla Macchina sì)', () => {
  const undo = op('ferro-sul-serra');
  try {
    const b = bossOf(), w = WEAPONS.CN75;
    const mac = heroEnt(), h0 = mac.hp;
    damage(mac, 1000, E, w, b.id);
    assert.equal(h0 - mac.hp, hitDamage(mac, 1000 * HERO_POWER, w));
    const m = toMoto(), m0 = m.hp;
    damage(m, 1000, E, w, b.id);
    assert.equal(m0 - m.hp, hitDamage(m, 1000, w));
  } finally { undo(); }
});

/* ---------- cazzotto ---------- */

test('cazzotto: portata 1 casella dal bordo del boss a terra; 4 caselle (salto) se vola o sta in acqua', () => {
  for (const [id, key] of Object.entries(OPS)) {
    const undo = op(id);
    try {
      step(0.05);
      const m = toMoto(), b = bossOf();
      assert.equal(b.boss, key);
      freezeBoss(b);
      const jump = !!(b.air || b.water);
      assert.equal(jump, key === 'avvoltoio' || key === 'leviatano', `${id}: salta solo sui boss in volo o in acqua`);
      assert.equal(punchReach(b), (jump ? 4 : 1) * TILE);
      // fuori portata (anche se dentro il salto, per i boss a terra): nessun cazzotto
      const far = jump ? [4.6, 6] : [1.6, 3.6];
      placeGap(m, b, ...far);
      m.order = { t: 'move' }; m.path = null; // niente ricerca automatica del boss in questo passo
      const ev = recordEvents();
      step(0.05);
      assert.equal(m.punch, null, `${id}: fuori portata nessun cazzotto`);
      assert.equal(ev.of('hero').filter(d => d.state === 'punch').length, 0);
      // dentro la portata: cazzotto al passo
      const g = placeGap(m, b, jump ? 2.2 : 0.2, jump ? 3.6 : 0.8);
      const x0 = m.x, y0 = m.y;
      step(0.05);
      assert.ok(m.punch, `${id}: cazzotto a ${g.toFixed(2)} caselle`);
      assert.equal(m.punch.id, b.id);
      assert.ok(Math.abs(m.punch.t - 2.8) < 1e-9);
      const pe = ev.of('hero').filter(d => d.state === 'punch');
      assert.equal(pe.length, 1);
      assert.deepEqual(pe[0], { state: 'punch', boss: key, eid: b.id, x: x0, y: y0, t: 2.8 });
      ev.stop();
    } finally { undo(); }
  }
});

test('cazzotto: il Leviatano immerso si aspetta; appena riemerge, cazzotto', () => {
  const undo = op('acque-nere');
  try {
    step(0.05);
    const m = toMoto(), b = bossOf();
    freezeBoss(b);
    placeGap(m, b, 1, 3);
    m.order = { t: 'move' }; m.path = null; m.gx = m.x; m.gy = m.y; // resta lì
    b.sub = true; b.diveEnd = S.time + 2;
    const ev = recordEvents();
    let n = 0;
    while (b.sub && n++ < 60) {
      step(0.05);
      if (b.sub) assert.equal(m.punch, null, `immerso (a ${(punchGap(m, b) / TILE).toFixed(2)} caselle): niente cazzotto`);
    }
    assert.equal(b.sub, false, 'il Leviatano riemerge');
    assert.equal(m.punch, null, 'nel passo della riemersione ancora niente (riemerge lontano, ad almeno 10 caselle)');
    // riemerso: si rimette la moto a portata di salto e il cazzotto parte al passo
    placeGap(m, b, 2.2, 3.6);
    step(0.05);
    assert.ok(m.punch && m.punch.id === b.id, 'riemerso a portata: cazzotto subito');
    assert.equal(ev.of('hero').filter(d => d.state === 'punch').length, 1);
    ev.stop();
  } finally { undo(); }
});

test('cazzotto: 2,8 s ferma e invulnerabile (anche all’atomica), poi il boss è distrutto con by: punch e si vince', () => {
  for (const [id, key] of Object.entries(OPS)) {
    const undo = op(id);
    try {
      step(0.05);
      const m = toMoto(), b = bossOf();
      const ev = recordEvents();
      untilPunch(m, 60);
      const t0 = S.time, x0 = m.x, y0 = m.y, hp0 = m.hp;
      // colpi qualsiasi e un'atomica nemica proprio sulla moto
      damage(m, 1e15, E, WEAPONS.CN75, b.id);
      damage(m, 1e15, E, null, 0);
      assert.equal(m.hp, hp0, `${id}: durante il cazzotto nessun danno`);
      const tank = makeUnit(P, TANK, m.x + TILE, m.y);
      S.nukes.push({ state: 'fall', owner: E, x: m.x, y: m.y, t: S.time + 0.04, r: NUKE.radius, bomber: 0 });
      let boomed = false;
      while (m.punch && S.phase === 'play') {
        step(0.05);
        if (S.nukes.some(n => n.state === 'zone')) boomed = true;
        if (m.punch) {
          assert.equal(m.x, x0, `${id}: ferma (x)`);
          assert.equal(m.y, y0, `${id}: ferma (y)`);
          assert.equal(m.hp, hp0, `${id}: invulnerabile`);
          assert.ok(!b.dead, `${id}: il boss resiste fino alla fine del cazzotto`);
        }
        assert.ok(S.time - t0 < 3.2, `${id}: il cazzotto dura 2,8 s`);
      }
      assert.ok(boomed, `${id}: l’atomica è esplosa durante il cazzotto`);
      assert.ok(tank.dead || tank.hp < tank.max, `${id}: l’atomica ha colpito il resto`);
      assert.ok(!m.dead, `${id}: la moto è ancora in campo (dopo il cazzotto la zona radioattiva la tocca come tutti)`);
      near(S.time - t0, 2.8, 0.06, `${id}: durata del cazzotto`);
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
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} invece di ${b}`);

test('ordini: senza ordini la moto va da sola verso il boss; cmdAttack su un boss è accettato', () => {
  const undo = op('ferro-sul-serra');
  try {
    const m = toMoto(), b = bossOf();
    const d0 = punchGap(m, b);
    for (let i = 0; i < 100; i++) step(0.05);
    const d1 = punchGap(m, b);
    assert.ok(d1 < d0 - 3 * TILE, `si avvicina da sola: ${Math.round(d0)} → ${Math.round(d1)} px`);
    assert.equal(m.order.t, 'idle', 'senza ordini');
    // ordine di movimento: va dove le si dice, non dal boss
    cmdAttack([m], b);
    assert.deepEqual(m.order, { t: 'attack', id: b.id });
    assert.equal(m.tgt, b.id);
  } finally { undo(); }
});

test('ordini nel poligono: senza ordini la moto resta ferma; con cmdAttack sul boss arriva e tira il cazzotto', () => {
  const undo = seedRandom(7);
  try {
    newGame('normale', 12345, { sandbox: true });
    sandboxSet({ hero: 3, enemyMode: 'hold' });
    sandboxSet({ moto: true });
    const m = heroEnt();
    assert.ok(m.moto);
    const b = sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24));
    const boss = bossOf();
    assert.ok(boss, `il Colosso compare (${JSON.stringify(b)})`);
    const x0 = m.x, y0 = m.y;
    for (let i = 0; i < 60; i++) step(0.05);
    assert.ok(Math.hypot(m.x - x0, m.y - y0) < TILE, 'nel poligono senza ordini non va a cercare il boss');
    assert.equal(m.punch, null);
    const ev = recordEvents();
    cmdAttack([m], boss);
    assert.equal(m.order.t, 'attack');
    untilPunch(m, 30);
    for (let i = 0; i < 70 && !boss.dead; i++) step(0.05);
    assert.ok(boss.dead, 'il Colosso è distrutto dal cazzotto');
    assert.equal(ev.of('boss').filter(d => d.state === 'down')[0].by, 'punch');
    assert.equal(S.phase, 'play', 'il poligono non finisce');
    step(0.05);
    assert.equal(m.punch, null);
    assert.equal(m.order.t, 'idle');
    ev.stop();
  } finally { undo(); }
});

/* ---------- ciclo ---------- */

test('ciclo: moto distrutta → avviso e Macchina dopo 60 s; alla Macchina distrutta torna la moto', () => {
  const undo = op('ferro-sul-serra');
  try {
    const m = toMoto();
    const ev = recordEvents();
    kill(m, E, 0);
    const down = ev.of('hero').filter(d => d.state === 'down');
    assert.equal(down.length, 1);
    assert.equal(down[0].moto, true);
    assert.ok(ev.of('toast').some(t => t.text === 'La moto di Villo è a pezzi: la macchina torna tra 60 secondi.'));
    assert.equal(S.hero.down, true);
    assert.equal(S.hero.next, undefined, 'dopo la moto non torna la moto');
    near(S.hero.backAt, S.time + 60, 1e-9, 'ritorno tra 60 s');
    const tDown = S.time;
    while (S.time < tDown + 59.9) { step(0.05); assert.equal(heroEnt(), null, 'ancora dal carrozziere'); }
    for (let i = 0; i < 10 && !heroEnt(); i++) step(0.05);
    const mac = heroEnt();
    assert.ok(mac && !mac.moto, 'torna la Macchina');
    assert.equal(mac.max, heroLevel().hp);
    assert.equal(ev.of('hero').filter(d => d.state === 'back').length, 1);
    kill(mac, E, 0);
    step(0.05);
    const m2 = heroEnt();
    assert.ok(m2 && m2.moto, 'alla distruzione successiva della Macchina torna la moto');
    assert.equal(ev.of('hero').filter(d => d.state === 'moto').length, 1);
    ev.stop();
  } finally { undo(); }
});

/* ---------- poligono ---------- */

test('poligono: sandboxSet({ moto }) con Villo; errori senza Villo o con un valore non booleano', () => {
  const undo = seedRandom(7);
  try {
    newGame('normale', 12345, { sandbox: true });
    assert.throws(() => sandboxSet({ moto: true }), /serve Villo/);
    assert.doesNotThrow(() => sandboxSet({ moto: false }), 'spegnere senza Villo non è un errore');
    sandboxSet({ hero: 3 });
    for (const v of [1, 0, 'si', null, {}]) assert.throws(() => sandboxSet({ moto: v }), /non valido/, JSON.stringify(v));
    const mac = heroEnt(), x = mac.x, y = mac.y, L3 = heroLevel().hp;
    const ev = recordEvents();
    sandboxSet({ moto: true });
    const m = heroEnt();
    assert.ok(m.moto && m.id !== mac.id && mac.dead, 'la moto prende il posto della Macchina');
    assert.deepEqual([m.x, m.y], [x, y], 'nello stesso punto');
    assert.equal(m.max, L3 * 1000, 'al livello di Villo, punti ×1000');
    assert.equal(S.sandbox.moto, true);
    assert.equal(ev.of('hero').filter(d => d.state === 'moto').length, 1);
    assert.ok(ev.of('toast').some(t => t.text === HERO.moto.rage));
    sandboxSet({ moto: true });
    assert.equal(heroEnt(), m, 'di nuovo true: nessun cambio');
    sandboxSet({ hero: 5 });
    assert.ok(heroEnt().moto && heroEnt().max === heroLevel().hp * 1000, 'cambiando livello resta moto');
    sandboxSet({ moto: false });
    assert.ok(!heroEnt().moto && S.sandbox.moto === undefined, 'false rimette la Macchina');
    sandboxSet({ moto: true });
    sandboxSet({ hero: false });
    assert.equal(S.sandbox.moto, undefined, 'spegnendo Villo si spegne anche la moto');
    assert.throws(() => sandboxSet({ moto: true }), /serve Villo/);
    // accendendo Villo e moto insieme: si applica hero e poi moto
    sandboxSet({ hero: 2, moto: true });
    assert.ok(heroEnt().moto);
    // moto distrutta nel poligono: l'interruttore torna spento, la Macchina torna dopo 60 s
    kill(heroEnt(), E, 0);
    assert.equal(S.sandbox.moto, false);
    for (let i = 0; i < 62 / 0.05 && !heroEnt(); i++) step(0.05);
    assert.ok(heroEnt() && !heroEnt().moto, 'torna la Macchina');
    ev.stop();
  } finally { undo(); }
});

/* ---------- salvataggi ---------- */

test('salvataggio durante il cazzotto: dopo il caricamento la partita procede identica fino alla vittoria', () => {
  const undo = op('ferro-sul-serra');
  try {
    step(0.05);
    const m = toMoto();
    untilPunch(m, 60);
    for (let i = 0; i < 20; i++) step(0.05);
    assert.ok(m.punch && m.punch.t > 0.5, 'a metà cazzotto');
    const saved = fingerprint(), tLeft = m.punch.t;
    let u2 = seedRandom(77);
    for (let i = 0; i < 80 && S.phase === 'play'; i++) step(0.05);
    u2();
    const a = { fp: fingerprint(), phase: S.phase, time: S.time };
    loadState(JSON.parse(saved));
    const m2 = heroEnt();
    assert.ok(m2 && m2.moto, 'dopo il caricamento c’è la moto');
    assert.deepEqual(m2.punch, { id: bossOf().id, t: tLeft }, 'il cazzotto riprende dal punto salvato');
    u2 = seedRandom(77);
    for (let i = 0; i < 80 && S.phase === 'play'; i++) step(0.05);
    u2();
    const b = { fp: fingerprint(), phase: S.phase, time: S.time };
    assert.deepEqual([b.phase, b.time], [a.phase, a.time]);
    assert.equal(a.phase, 'won');
    assert.ok(a.fp === b.fp, 'stato identico');
  } finally { undo(); }
});

test('salvataggio fra la distruzione della Macchina e l’arrivo della moto: la moto arriva dopo il caricamento', () => {
  const undo = op('ferro-sul-serra');
  try {
    kill(heroEnt(), E, 0);
    assert.equal(S.hero.next, 'moto');
    loadState(JSON.parse(fingerprint()));
    assert.equal(S.hero.next, 'moto', 'l’arrivo resta annunciato');
    const ev = recordEvents();
    step(0.05);
    assert.ok(heroEnt() && heroEnt().moto);
    assert.equal(ev.of('hero').filter(d => d.state === 'moto').length, 1);
    ev.stop();
  } finally { undo(); }
});

test('boss distrutto da altro durante il cazzotto: un solo boss down (senza by), poi la moto riparte', () => {
  // in operazione: si vince, una volta sola
  {
    const undo = op('ferro-sul-serra');
    try {
      step(0.05);
      const m = toMoto(), b = bossOf();
      untilPunch(m, 60);
      const ev = recordEvents();
      for (let i = 0; i < 10; i++) step(0.05);
      for (const p of b.parts) if (!p.dead) p.hp = 1;
      b.hp = 1; b.phase = BOSSES[b.boss].phases.length + 1;
      for (let i = 0; i <= b.parts.length && !b.dead; i++) damage(b, 1e4, P, WEAPONS.CN75, 0);
      assert.ok(b.dead);
      for (let i = 0; i < 80; i++) step(0.05);
      const downs = ev.of('boss').filter(d => d.state === 'down');
      assert.equal(downs.length, 1, 'un solo boss down');
      assert.equal(downs[0].by, undefined, 'non è del cazzotto');
      assert.equal(S.phase, 'won');
      assert.deepEqual(ev.of('end').map(e => e.won), [true]);
      ev.stop();
    } finally { undo(); }
  }
  // nel poligono la partita continua: il cazzotto finisce a vuoto e la moto torna libera
  {
    const undo = seedRandom(7);
    try {
      newGame('normale', 12345, { sandbox: true });
      sandboxSet({ hero: 3, enemyMode: 'hold' });
      sandboxSet({ moto: true });
      const m = heroEnt();
      assert.ok(sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24)), 'il Colosso compare');
      const b = bossOf();
      cmdAttack([m], b);
      untilPunch(m, 30);
      const ev = recordEvents();
      step(0.05);
      sandboxClear(E);
      assert.ok(b.dead || !S.ents.includes(b), 'il boss non c’è più');
      for (let i = 0; i < 70; i++) step(0.05);
      assert.equal(m.punch, null, 'il cazzotto finisce');
      assert.equal(ev.of('boss').filter(d => d.state === 'down' && d.by === 'punch').length, 0, 'nessun boss down del cazzotto');
      assert.equal(ev.of('hero').filter(d => d.state === 'punch').length, 0, 'nessun nuovo cazzotto');
      assert.equal(m.order.t, 'idle', 'la moto è di nuovo libera');
      ev.stop();
      assert.ok(!m.dead);
    } finally { undo(); }
  }
});

/* ---------- campagna, schermaglia e poligono senza moto: identici a prima ---------- */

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
    const ents = S.ents.filter(e => !e.dead).map(e => [e.id, e.owner, e.type || 'u', e.kind, Math.round(e.x), Math.round(e.y), Math.round(e.hp), e.d ? `${e.d.c}${e.d.p}${e.d.w}` : '', e.moto ? 1 : 0]);
    const str = JSON.stringify({ t: Math.round(S.time * 100), ph: S.phase, res: S.res.map(Math.round), ents, hero: S.hero && { ...S.hero } });
    return { hash: createHash('sha256').update(str).digest('hex').slice(0, 16), phase: S.phase, time: +S.time.toFixed(1), killed, back };
  } finally { Math.random = orig; }
}
// Impronte calcolate con il motore del commit bf2ebd1 (prima della fase C e della moto): le missioni con la Macchina
// distrutta a 20 s (torna dopo 60 s), la schermaglia, il poligono con Villo distrutto e la mappa disegnata di Latina.
const PRINTS = [
  ...['27fab6d115f6c27c', '216db25986d2020c', 'edc5820c8efaa31a', 'cb492ebca2b5b6ef', 'd25312279dd8bf46', '88bff7a618eabcaf', 'eafce4031fdedc27', '38eed7552de84698']
    .map((hash, m) => ({ name: `missione ${m + 1}`, opts: { mission: m }, killAt: 20, secs: 200, want: { hash, phase: 'play', time: 200, killed: 1, back: 1 } })),
  { name: 'schermaglia', opts: {}, killAt: null, secs: 300, want: { hash: 'e6941e7cd725fea0', phase: 'lost', time: 276.1, killed: 0, back: 0 } },
  { name: 'poligono', opts: { sandbox: true }, killAt: 20, secs: 120, want: { hash: '42c3f886afbedef9', phase: 'play', time: 120, killed: 1, back: 1 } },
  { name: 'Latina', opts: { map: 'latina' }, killAt: null, secs: 200, want: { hash: '70b669cde4626d22', phase: 'play', time: 200, killed: 0, back: 0 } },
];
test('impronte invariate rispetto a prima della moto: campagna (Macchina distrutta e tornata), schermaglia, poligono, Latina', () => {
  assert.equal(MISSIONS.length, 8);
  for (const c of PRINTS) assert.deepEqual(campaignPrint(c.opts, c.killAt, c.secs), c.want, c.name);
});
