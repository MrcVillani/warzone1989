// Fase B del piano 11: poligono di prova (engine/sandbox.js, dati in SANDBOX). Partita speciale con base del
// giocatore già montata, nessun nemico, tutte le ricerche, costi e tempi zero, niente IA nemica né fine partita;
// nemici fatti comparire a comando (sandboxSpawn), interruttori (sandboxSet), «Togli» (sandboxClear) e misure per
// progetto (S.sandbox.stats, dps10, sandboxResetStats). La mappa è sempre la stessa (SANDBOX.seed): i punti di prova
// sono caselle scelte su quella valle (campo di tiro in pianura sulle righe 22–26, lago a nord del centro).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE, MW, MH, P, E, WATER, TECH, RANKS, STRUCTS, UNIT_CAP, HERO, HERO_POWER, NUKE, SANDBOX, WEATHER,
  S, terr, occ, explored, newGame, step, serialize, loadState, passable, canSee, damage, kill, proj,
  enqueue, queueBomber, bomberBlockReason, startResearch, placeStruct, unitCount, orderNuke, cmdMove,
  sandboxSpawn, sandboxSet, sandboxClear, sandboxResetStats, statKey, designKey, NUKE_KEY,
} from '../index.js';
import { run, recordEvents, seedRandom, units, structs, findSpot } from './helpers.js';

const C = t => (t + 0.5) * TILE; // centro della casella, in pixel
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} invece di ${b}`);
const tough = (e, hp = 1e7) => { e.hp = e.max = hp; return e; };
const reload = () => loadState(JSON.parse(JSON.stringify(serialize())));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const row = (o, k) => S.sandbox.stats[o][k] || { dealt: 0, taken: 0, kills: 0, lost: 0 };
const sum = (o, f) => Object.values(S.sandbox.stats[o]).reduce((a, r) => a + r[f], 0);
const dps = (o, k) => S.sandbox.dps10[o][k] || 0;

const TANK = { c: 'H', p: 'T', w: 'CN75' }, HMG = { c: 'M', p: 'HT', w: 'HMG' }, HOVER = { c: 'H', p: 'V', w: 'RK' };
const AIR_AT = { c: 'M', p: 'AIR', w: 'AT' }, LMG = { c: 'L', p: 'W', w: 'MG' };
const K_TANK = designKey(TANK), K_HMG = designKey(HMG);

// Poligono nuovo con Math.random a seme fisso (le scansioni dei mezzi sono casuali); restituisce chi rimette Math.random.
function sandbox(seed = 7, opts = {}) {
  const undo = seedRandom(seed);
  newGame('normale', 12345, { sandbox: true, ...opts });
  return undo;
}
const spawn1 = (owner, design, tx, ty, extra = {}) => {
  const ids = sandboxSpawn(owner, { design, ...extra }, C(tx), C(ty));
  assert.ok(ids && ids.length === 1, `comparsa di ${designKey(design)} in (${tx}, ${ty})`);
  return S.ents.find(e => e.id === ids[0]);
};
const byId = id => S.ents.find(e => e.id === id && !e.dead);
// Prima casella del terreno T (nel riquadro indicato).
function firstTerr(T, x0 = 0, y0 = 0, x1 = MW, y1 = MH, pred = () => true) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (terr[x + y * MW] === T && pred(x, y)) return [x, y];
  return null;
}
// Una casella né percorribile né acqua (roccia o bosco fitto), lontana dalla base.
function blockedTile() {
  for (let y = 10; y < MH; y++) for (let x = 15; x < MW; x++) { const i = x + y * MW; if (!occ[i] && terr[i] !== WATER && !passable(x, y, true)) return [x, y]; }
  return null;
}

/* ---------- partenza ---------- */
test('partenza: mappa del seme fisso, base del giocatore finita, nessun nemico, stato di partenza del poligono', () => {
  const undo = sandbox();
  try {
    assert.equal(S.seed, SANDBOX.seed, 'il seme passato si ignora');
    const terrA = Array.from(terr);
    newGame('difficile', 999, { sandbox: true });
    assert.equal(S.seed, SANDBOX.seed);
    assert.deepEqual(Array.from(terr), terrA, 'stessa mappa con un altro seme e un\'altra difficoltà');
    assert.equal(S.phase, 'play');
    for (const t of ['hq', ...SANDBOX.structs]) {
      const s = structs(P, t);
      assert.equal(s.length, 1, `un edificio ${t}`); assert.equal(s[0].built, 1, `${t} finito`); assert.equal(s[0].hp, s[0].max, `${t} a punti pieni`);
    }
    assert.ok(['factory', 'lab', 'airfield'].every(t => SANDBOX.structs.includes(t)));
    assert.equal(units(P, u => u.builder).length, SANDBOX.builders);
    assert.equal(SANDBOX.builders, 3);
    assert.equal(units(P, u => !u.builder).length, 0, 'nessun mezzo armato');
    assert.equal(S.ents.filter(e => e.owner === E).length, 0, 'nessun nemico');
    assert.deepEqual(S.res, [SANDBOX.res, SANDBOX.res]);
    assert.equal(SANDBOX.res, 999999);
    const sb = S.sandbox;
    assert.equal(sb.enemyMode, 'hold'); assert.equal(sb.baseGod, false); assert.equal(sb.hero, false); assert.equal(sb.fog, true);
    assert.deepEqual(sb.stats, [{}, {}]); assert.deepEqual(sb.dps10, [{}, {}]); assert.equal(sb.since, 0);
    assert.equal(S.hero, null, 'la Macchina di Villo parte spenta');
    for (const t of TECH) { assert.ok(S.tech[P][t.id], `giocatore: ${t.id}`); assert.ok(S.tech[E][t.id], `Direttorio: ${t.id}`); }
    assert.equal(SANDBOX.enemyTech, true);
    assert.ok(S.designs.length >= 1 && S.designs.length === SANDBOX.designs.length, 'progetti del poligono');
    assert.ok(S.designs.some(d => d.p === 'AIR'), 'tra i progetti c\'è un aereo');
  } finally { undo(); }
});

test('partenza: errore con missione, mappa disegnata o meteo variabile; meteo fisso e autoplay ignorato', () => {
  assert.throws(() => newGame('normale', 1, { sandbox: true, mission: 1 }));
  assert.throws(() => newGame('normale', 1, { sandbox: true, mission: 'm1' }));
  assert.throws(() => newGame('normale', 1, { sandbox: true, map: 'latina' }));
  assert.throws(() => newGame('normale', 1, { sandbox: true, weather: 'variable' }));
  newGame('normale', 1, { sandbox: true, map: 'casuale' });
  assert.ok(S.sandbox, 'mappa «casuale» ammessa');
  newGame('normale', 1, { sandbox: true, weather: 'rain', autoplay: true, tech: {}, designs: [LMG] });
  assert.equal(S.weather, 'rain'); assert.equal(S.weatherMode, 'rain'); assert.equal(S.weatherT, null);
  assert.ok(!S.autoplay, 'autoplay spento');
  assert.equal(S.designs.length, SANDBOX.designs.length, 'designs ignorati');
});

test('fuori dal poligono: niente S.sandbox, e i comandi del poligono non fanno nulla', () => {
  newGame('normale', 12345);
  assert.ok(!('sandbox' in S));
  assert.equal(sandboxSpawn(E, { design: TANK }, C(32), C(24)), null);
  assert.equal(sandboxSpawn(E, { struct: 'tower' }, C(32), C(24)), null);
  assert.equal(sandboxSet({ enemyMode: 'attack' }), null);
  assert.equal(sandboxClear(E), 0);
  assert.equal(sandboxResetStats(), false);
  const n = S.ents.length;
  run(2);
  assert.ok(!('sandbox' in S));
  assert.equal(S.ents.filter(e => e.owner === E).length >= 1, true, 'la schermaglia ha il suo nemico');
  assert.ok(n > 0);
});

/* ---------- tempi e costi zero ---------- */
test('produzione: costo zero e un mezzo ogni SANDBOX.gap dalla fabbrica, genieri dal comando, aerei dall\'aeroporto', () => {
  const undo = sandbox();
  try {
    assert.equal(SANDBOX.gap, 0.1);
    const fac = structs(P, 'factory')[0], hq = structs(P, 'hq')[0], air = structs(P, 'airfield')[0];
    const rec = recordEvents();
    for (let i = 0; i < 5; i++) assert.ok(enqueue(fac, TANK, P), `in coda ${i + 1}`);
    assert.equal(S.res[P], SANDBOX.res, 'niente costo');
    assert.ok(fac.queue.every(q => q.cost === 0 && q.total === SANDBOX.gap));
    assert.ok(enqueue(hq, null, P)); assert.ok(enqueue(air, AIR_AT, P));
    assert.equal(S.res[P], SANDBOX.res);
    const times = [];
    for (let i = 0; i < 20; i++) {
      const k = rec.list.length;
      step(0.05);
      for (const e of rec.list.slice(k)) if (e.type === 'unit' && byId(e.data.id).d && byId(e.data.id).d.c === 'H') times.push(S.time);
    }
    rec.stop();
    assert.equal(rec.of('unit').length, 7, 'cinque carri, un geniere, un aereo in un secondo');
    assert.equal(times.length, 5);
    for (let i = 1; i < times.length; i++) near(times[i] - times[i - 1], SANDBOX.gap, 0.051, `intervallo ${i}`);
    assert.ok(times[4] <= 0.55 + 1e-9, `l'ultimo carro esce entro mezzo secondo (${times[4]})`);
    assert.equal(units(P, u => u.builder).length, SANDBOX.builders + 1);
    assert.equal(units(P, u => u.air).length, 1);
    assert.equal(S.res[P], SANDBOX.res, 'gasolio sempre fisso');
  } finally { undo(); }
});

test('gasolio fisso SANDBOX.res per i due lati a ogni passo', () => {
  const undo = sandbox();
  try {
    S.res = [5, 7];
    step(0.05);
    assert.deepEqual(S.res, [SANDBOX.res, SANDBOX.res]);
  } finally { undo(); }
});

test('ricerca: gratis e finita al passo dopo', () => {
  const undo = sandbox();
  try {
    const t = TECH.find(x => x.tier === 1), lab = structs(P, 'lab')[0];
    delete S.tech[P][t.id];
    const rec = recordEvents();
    assert.ok(startResearch(P, lab, t.id));
    assert.equal(S.res[P], SANDBOX.res, 'niente costo');
    assert.ok(!S.tech[P][t.id], 'non ancora completata');
    step(0.05);
    rec.stop();
    assert.ok(S.tech[P][t.id], 'completata al passo dopo');
    assert.equal(lab.rs, null);
    assert.deepEqual(rec.of('research'), [{ owner: P, id: t.id }]);
  } finally { undo(); }
});

test('costruzione: placeStruct fa un edificio finito subito, senza costo, con gli eventi placed e built', () => {
  const undo = sandbox();
  try {
    const [tx, ty] = findSpot(P, 'tower', 12, 14, 1), [bx, by] = findSpot(P, 'bunker', 14, 14, 1);
    const rec = recordEvents();
    const s = placeStruct(P, 'tower', tx, ty);
    const b = placeStruct(P, 'bunker', bx, by);
    rec.stop();
    assert.ok(s && b);
    assert.equal(s.built, 1); assert.equal(b.built, 1);
    assert.equal(s.hp, s.max);
    assert.equal(S.res[P], SANDBOX.res, 'niente costo');
    assert.deepEqual(rec.list.filter(e => e.type === 'placed' || e.type === 'built').map(e => `${e.type}:${e.data.id}`),
      [`placed:${s.id}`, `built:${s.id}`, `placed:${b.id}`, `built:${b.id}`]);
    assert.equal(placeStruct(P, 'tower', tx, ty), null, 'posto occupato');
    assert.equal(placeStruct(P, 'tower', 55, 30), null, 'con la nebbia, non su caselle mai esplorate');
  } finally { undo(); }
});

test('bombardiere strategico: due di fila senza limite, attesa né costo', () => {
  const undo = sandbox();
  try {
    const air = structs(P, 'airfield')[0];
    assert.equal(bomberBlockReason(P, air), null);
    assert.ok(queueBomber(P, air.id), 'primo');
    assert.equal(bomberBlockReason(P, air), null, 'nessun limite di uno per lato');
    assert.ok(queueBomber(P, air.id), 'secondo');
    assert.ok(air.queue.every(q => q.bomber && q.cost === 0 && q.total === SANDBOX.gap));
    assert.equal(S.res[P], SANDBOX.res);
    run(0.5);
    const bs = units(P, u => u.bomber);
    assert.equal(bs.length, 2, 'due bombardieri in campo');
    // Dopo uno sgancio non c'è attesa per il prossimo.
    assert.ok(orderNuke(P, bs[0].id, C(40), C(40)));
    run(30, 0.05, () => S.nukes.some(n => n.state === 'zone'));
    assert.ok(S.nukes.some(n => n.state === 'zone'), 'la bomba è esplosa');
    assert.equal(bomberBlockReason(P, air), null, 'nessuna attesa dopo lo sgancio');
    assert.ok(queueBomber(P, air.id), 'terzo subito');
  } finally { undo(); }
});

/* ---------- nessuna fine, nessuna IA ---------- */
test('niente fine partita: il Direttorio non ha nulla e il giocatore perde comando, fabbrica e genieri', () => {
  const undo = sandbox();
  try {
    const rec = recordEvents();
    run(3);
    assert.equal(S.phase, 'play', 'nessuna vittoria senza nemici');
    for (const e of [...S.ents]) if (e.owner === P && (e.builder || e.type === 'hq' || e.type === 'factory')) kill(e, E);
    run(3);
    rec.stop();
    assert.equal(S.phase, 'play', 'nessuna sconfitta');
    assert.deepEqual(rec.of('end'), []);
  } finally { undo(); }
});

test('niente IA nemica: una fabbrica e un comando del Direttorio fatti comparire non producono nulla', () => {
  const undo = sandbox();
  try {
    const f = byId(sandboxSpawn(E, { struct: 'factory' }, C(40), C(30))[0]);
    const h = byId(sandboxSpawn(E, { struct: 'hq' }, C(46), C(30))[0]);
    assert.ok(f && h);
    const ai = JSON.stringify(S.ai);
    run(20);
    assert.equal(f.queue.length, 0); assert.equal(h.queue.length, 0);
    assert.equal(units(E).length, 0, 'nessun mezzo nemico');
    assert.equal(structs(E).length, 2, 'nessun edificio nemico nuovo');
    assert.equal(JSON.stringify(S.ai), ai, 'stato dell\'IA intatto');
    assert.equal(units(P, u => !u.builder).length, 0, 'autoplay spento: il giocatore non produce da solo');
  } finally { undo(); }
});

/* ---------- comparsa ---------- */
test('sandboxSpawn: n mezzi al grado scelto, a punti pieni, senza eventi', () => {
  const undo = sandbox();
  try {
    const rec = recordEvents();
    const ids = sandboxSpawn(E, { design: TANK, n: 5, rank: 2 }, C(32), C(24));
    const one = sandboxSpawn(P, { design: HMG }, C(32), C(30));
    rec.stop();
    assert.equal(ids.length, 5); assert.equal(one.length, 1);
    assert.equal(new Set(ids).size, 5);
    for (const id of ids) {
      const u = byId(id);
      assert.equal(u.owner, E); assert.deepEqual(u.d, TANK); assert.equal(u.rank, 2);
      assert.equal(u.xp, RANKS[2].kills, 'esperienza minima del grado'); assert.equal(u.hp, u.max);
      assert.ok(Math.hypot(u.x - C(32), u.y - C(24)) <= 3 * TILE, 'in formazione attorno al punto');
    }
    const u1 = byId(one[0]);
    assert.equal(u1.owner, P); assert.equal(u1.rank, 0); assert.equal(u1.xp, 0);
    assert.deepEqual(rec.list.map(e => e.type).filter(t => t !== 'fog'), [], 'nessun evento');
    assert.equal(S.stats.made[E], 0); assert.equal(S.stats.made[P], 0);
    const ten = sandboxSpawn(E, { design: HMG, n: SANDBOX.spawnMax, rank: 3 }, C(40), C(24));
    assert.equal(ten.length, 10);
    assert.ok(ten.every(id => byId(id).rank === 3));
  } finally { undo(); }
});

test('sandboxSpawn: edifici finiti centrati sul punto, per tutti e due i lati', () => {
  const undo = sandbox();
  try {
    for (const [type, tx, ty] of [['tower', 30, 24], ['bunker', 34, 24], ['aatower', 38, 24], ['factory', 42, 24], ['hq', 30, 30], ['depot', 36, 30]]) {
      const ids = sandboxSpawn(E, { struct: type }, C(tx), C(ty));
      assert.ok(ids && ids.length === 1, type);
      const s = byId(ids[0]);
      assert.equal(s.type, type); assert.equal(s.owner, E); assert.equal(s.built, 1); assert.equal(s.hp, s.max);
      assert.ok(tx >= s.tx && tx < s.tx + s.w && ty >= s.ty && ty < s.ty + s.h, `${type}: il punto è dentro l'edificio`);
      assert.ok(occ[tx + ty * MW] === s.id, `${type}: caselle occupate`);
    }
    const mine = sandboxSpawn(P, { struct: 'tower' }, C(30), C(34));
    assert.ok(mine && byId(mine[0]).owner === P);
  } finally { undo(); }
});

test('sandboxSpawn: null per lato, punto, progetto, numero, grado, tipo o posto non validi', () => {
  const undo = sandbox();
  try {
    const x = C(32), y = C(24), ok = { design: TANK };
    const bad = [
      [2, ok, x, y], [-1, ok, x, y], ['E', ok, x, y], [null, ok, x, y],
      [E, ok, NaN, y], [E, ok, x, Infinity], [E, ok, -1, y], [E, ok, x, -5], [E, ok, MW * TILE, y], [E, ok, x, MH * TILE + 3],
      [E, null, x, y], [E, {}, x, y],
      [E, { design: { c: 'Z', p: 'T', w: 'CN75' } }, x, y], [E, { design: { c: 'H', p: 'Q', w: 'CN75' } }, x, y],
      [E, { design: { c: 'H', p: 'T', w: 'LASER' } }, x, y], [E, { design: null }, x, y],
      [E, { design: { ...HERO.design } }, x, y], [E, { design: { ...NUKE.design } }, x, y],
      [P, { design: { ...HERO.design } }, x, y], [P, { design: { ...NUKE.design } }, x, y],
      [E, { design: TANK, n: 0 }, x, y], [E, { design: TANK, n: 11 }, x, y], [E, { design: TANK, n: 1.5 }, x, y], [E, { design: TANK, n: -3 }, x, y], [E, { design: TANK, n: '5' }, x, y],
      [E, { design: TANK, rank: -1 }, x, y], [E, { design: TANK, rank: 4 }, x, y], [E, { design: TANK, rank: 0.5 }, x, y],
      [E, { struct: 'castello' }, x, y], [E, { struct: 'toString' }, x, y], [E, { struct: '__proto__' }, x, y], [E, { struct: 'constructor' }, x, y],
    ];
    for (const [o, spec, px, py] of bad) assert.equal(sandboxSpawn(o, spec, px, py), null, JSON.stringify([o, spec, px, py]));
    // posto occupato: sul comando del giocatore, su un edificio appena comparso
    const hq = structs(P, 'hq')[0];
    assert.equal(sandboxSpawn(E, { design: TANK }, hq.x, hq.y), null, 'mezzo sopra il comando');
    assert.equal(sandboxSpawn(E, { struct: 'tower' }, hq.x, hq.y), null, 'edificio sopra il comando');
    assert.ok(sandboxSpawn(E, { struct: 'tower' }, x, y));
    assert.equal(sandboxSpawn(E, { struct: 'tower' }, x, y), null, 'edificio sopra un edificio');
    // terreno sbagliato per la propulsione
    const [wx, wy] = firstTerr(WATER, 20, 5, 40, 20);
    assert.equal(sandboxSpawn(E, { design: TANK }, C(wx), C(wy)), null, 'cingoli sull\'acqua');
    const [rx, ry] = blockedTile();
    assert.equal(sandboxSpawn(E, { design: HOVER }, C(rx), C(ry)), null, 'hovercraft su roccia o bosco');
    // pompa solo su un giacimento
    assert.equal(sandboxSpawn(E, { struct: 'pump' }, C(32), C(26)), null, 'pompa fuori dal giacimento');
    assert.equal(units(E).length, 0, 'nessun mezzo comparso dalle richieste sbagliate');
    assert.equal(structs(E).length, 1);
  } finally { undo(); }
});

test('sandboxSpawn: limite di UNIT_CAP mezzi per lato (comparsa parziale, poi null)', () => {
  const undo = sandbox();
  try {
    assert.equal(UNIT_CAP, 100);
    let made = 0;
    for (let i = 0; i < 9; i++) made += sandboxSpawn(E, { design: LMG, n: 10 }, C(10 + (i % 5) * 9), C(i < 5 ? 23 : 37)).length;
    assert.equal(made, 90);
    const five = sandboxSpawn(E, { design: LMG, n: 5 }, C(32), C(30));
    assert.equal(five.length, 5);
    const rest = sandboxSpawn(E, { design: LMG, n: 10 }, C(50), C(30));
    assert.equal(rest.length, 5, 'ne compaiono solo quanti ne stanno');
    assert.equal(unitCount(E), UNIT_CAP);
    assert.equal(sandboxSpawn(E, { design: LMG }, C(50), C(40)), null, 'oltre il limite');
    assert.ok(sandboxSpawn(E, { struct: 'tower' }, C(52), C(42)), 'gli edifici non contano per il limite');
    // il giocatore ha il suo limite (i genieri contano)
    const p = sandboxSpawn(P, { design: LMG, n: 10 }, C(20), C(45));
    assert.equal(p.length, 10);
  } finally { undo(); }
});

test('propulsione: hovercraft sull\'acqua, aerei ovunque (anche su roccia, bosco o acqua)', () => {
  const undo = sandbox();
  try {
    const [wx, wy] = firstTerr(WATER, 20, 5, 40, 20, (x, y) => terr[x + 1 + y * MW] === WATER && terr[x + (y + 1) * MW] === WATER);
    const hv = sandboxSpawn(E, { design: HOVER, n: 10 }, C(wx), C(wy));
    assert.equal(hv.length, 10);
    for (const id of hv) {
      const u = byId(id), tx = Math.floor(u.x / TILE), ty = Math.floor(u.y / TILE);
      assert.ok(u.water, 'hovercraft');
      assert.ok(passable(tx, ty, true) || occ[tx + ty * MW] === 0, `casella valida per l'hovercraft (${tx}, ${ty})`);
      assert.ok(terr[tx + ty * MW] === WATER || passable(tx, ty, false), 'acqua o terreno percorribile');
    }
    assert.ok(hv.some(id => { const u = byId(id); return terr[Math.floor(u.x / TILE) + Math.floor(u.y / TILE) * MW] === WATER; }), 'almeno uno sull\'acqua');
    const [rx, ry] = blockedTile();
    const a1 = sandboxSpawn(E, { design: AIR_AT, n: 3 }, C(rx), C(ry));
    const a2 = sandboxSpawn(P, { design: AIR_AT }, C(wx + 1), C(wy + 1));
    assert.equal(a1.length, 3, 'aerei sopra la roccia o il bosco'); assert.equal(a2.length, 1, 'aereo sopra l\'acqua');
    for (const id of [...a1, ...a2]) assert.ok(byId(id).air);
    const ah = byId(a1[0]);
    assert.ok(Math.floor(ah.x / TILE) === rx && Math.floor(ah.y / TILE) === ry, 'il primo aereo è proprio sul punto');
  } finally { undo(); }
});

/* ---------- comportamenti ---------- */
test('«Fermi» (partenza): i nemici non si muovono e non sparano, nemmeno le difese', () => {
  const undo = sandbox(11);
  try {
    assert.equal(S.sandbox.enemyMode, 'hold');
    const foe = tough(spawn1(E, TANK, 30, 24));
    const tw = byId(sandboxSpawn(E, { struct: 'tower' }, C(26), C(27))[0]);
    const me = tough(spawn1(P, TANK, 26, 24));
    const [x0, y0] = [foe.x, foe.y];
    run(6);
    assert.equal(foe.x, x0); assert.equal(foe.y, y0);
    assert.equal(sum(E, 'dealt'), 0, 'nessun danno fatto dal Direttorio');
    assert.equal(me.hp, me.max, 'il mio carro intatto');
    assert.ok(row(P, K_TANK).dealt > 0, 'il mio carro spara');
    assert.ok(row(E, K_TANK).taken > 0 || row(E, 'tower').taken > 0, 'e il Direttorio incassa');
    assert.ok(tw);
  } finally { undo(); }
});

test('«Difendono»: sparano a chi è in gittata ma non si muovono e non inseguono', () => {
  let undo = sandbox(12);
  try {
    sandboxSet({ enemyMode: 'defend' });
    const foe = tough(spawn1(E, TANK, 40, 24));
    sandboxSpawn(E, { struct: 'tower' }, C(35), C(27));
    const me = tough(spawn1(P, TANK, 35, 24));
    const [x0, y0] = [foe.x, foe.y];
    run(8);
    assert.ok(dist(foe, { x: x0, y: y0 }) < TILE * 0.25, `fermo (${dist(foe, { x: x0, y: y0 })} px)`);
    assert.ok(row(E, K_TANK).dealt > 0, 'il carro nemico spara a chi è in gittata');
    assert.ok(row(E, 'tower').dealt > 0, 'anche la torretta spara');
    assert.ok(me.hp < me.max);
  } finally { undo(); }
  // Un geniere appena fuori gittata (ma vicino abbastanza per essere inseguito da un mezzo normale): niente.
  undo = sandbox(13);
  try {
    sandboxSet({ enemyMode: 'defend' });
    const foe = spawn1(E, TANK, 40, 24);
    const b = units(P, u => u.builder)[0];
    b.x = b.gx = C(40); b.y = b.gy = C(31); b.order = { t: 'idle' }; b.path = null;
    const [x0, y0] = [foe.x, foe.y];
    run(8);
    assert.ok(dist(foe, { x: x0, y: y0 }) < TILE * 0.25, 'non insegue');
    assert.equal(sum(E, 'dealt'), 0);
    assert.equal(b.hp, b.max);
  } finally { undo(); }
});

test('«Attaccano»: vanno verso l\'edificio del giocatore più vicino e lo colpiscono; con «Fermi» si fermano', () => {
  const undo = sandbox(14);
  try {
    sandboxSet({ baseGod: true });
    const tw = byId(sandboxSpawn(P, { struct: 'tower' }, C(22), C(24))[0]);
    const foes = sandboxSpawn(E, { design: TANK, n: 3 }, C(38), C(24)).map(byId).map(u => tough(u));
    const d0 = foes.map(u => dist(u, tw));
    run(2);
    assert.equal(foes.filter(u => u.order.t === 'idle').length, 3, 'in «Fermi» restano senza ordini');
    sandboxSet({ enemyMode: 'attack' });
    assert.ok(foes.every(u => u.order.t === 'amove'), 'subito in marcia (attacco in movimento)');
    run(25);
    foes.forEach((u, i) => assert.ok(dist(u, tw) < d0[i] - 5 * TILE, `mezzo ${i}: da ${d0[i] / TILE} a ${dist(u, tw) / TILE} caselle`));
    assert.ok(row(E, K_TANK).dealt > 0, 'colpiscono la torretta');
    assert.ok(row(P, 'tower').taken > 0, 'la torretta incassa nelle misure');
    assert.equal(tw.hp, tw.max, 'ma con «Base invincibile» non perde punti');
    assert.equal(row(P, 'tower').lost, 0);
    assert.ok(row(P, 'tower').dealt > 0, 'la torretta risponde');
    // «Fermi»: si fermano dove sono e non sparano più
    sandboxSet({ enemyMode: 'hold' });
    assert.ok(foes.every(u => u.order.t === 'idle'));
    const pos = foes.map(u => [u.x, u.y]);
    run(1); // i colpi già in volo arrivano lo stesso
    const dealt = row(E, K_TANK).dealt;
    run(4);
    foes.forEach((u, i) => { assert.equal(u.x, pos[i][0]); assert.equal(u.y, pos[i][1]); });
    assert.equal(row(E, K_TANK).dealt, dealt, 'nessun colpo nuovo');
  } finally { undo(); }
});

test('«Attaccano» senza edifici del giocatore vicini: vanno sul più vicino in assoluto (la base)', () => {
  const undo = sandbox(15);
  try {
    sandboxSet({ enemyMode: 'attack', baseGod: true });
    const foe = tough(spawn1(E, LMG, 32, 24));
    const mine = structs(P), dmin = () => Math.min(...mine.map(s => dist(foe, s)));
    const d0 = dmin();
    run(20);
    assert.ok(dmin() < d0 - 4 * TILE, `si avvicina alla base (${d0 / TILE} → ${dmin() / TILE})`);
    assert.ok(mine.every(s => s.hp === s.max));
  } finally { undo(); }
});

test('«Base invincibile» spenta: gli edifici del giocatore perdono punti; i mezzi del giocatore li perdono sempre', () => {
  const undo = sandbox(16);
  try {
    sandboxSet({ enemyMode: 'defend', baseGod: true });
    const tw = byId(sandboxSpawn(P, { struct: 'tower' }, C(30), C(24))[0]);
    sandboxSpawn(E, { struct: 'bunker' }, C(34), C(25));
    // lontano dalla torretta: un mio mezzo davanti a un carro nemico
    const me = tough(spawn1(P, LMG, 30, 36), 5000);
    tough(spawn1(E, TANK, 30, 40));
    run(4);
    assert.equal(tw.hp, tw.max);
    assert.ok(row(P, 'tower').taken > 0, 'colpi contati');
    assert.ok(me.hp < 5000, 'i mezzi non sono invincibili');
    sandboxSet({ baseGod: false });
    run(4);
    assert.ok(tw.dead || tw.hp < tw.max, 'senza «Base invincibile» la torretta perde punti');
  } finally { undo(); }
});

/* ---------- misure ---------- */
test('misure: danno fatto e subito uguali ai punti tolti davvero (senza eccesso), uccisioni e perdite', () => {
  const undo = sandbox(21);
  try {
    const foe = spawn1(E, HMG, 30, 24);
    const max = foe.max;
    const me = tough(spawn1(P, TANK, 26, 24));
    let lost = 0, prev = foe.hp;
    run(60, 0.05, () => { if (!foe.dead) { lost += prev - foe.hp; prev = foe.hp; } else lost += prev; return foe.dead; });
    assert.ok(foe.dead, 'il nemico è distrutto');
    near(row(P, K_TANK).dealt, max, 1e-6, 'danno fatto = punti del nemico');
    near(row(E, K_HMG).taken, max, 1e-6, 'danno subito = punti del nemico');
    near(lost, max, 1e-6);
    assert.equal(row(P, K_TANK).kills, 1); assert.equal(row(E, K_HMG).lost, 1);
    assert.equal(row(P, K_TANK).lost, 0); assert.equal(row(E, K_HMG).kills, 0);
    assert.equal(sum(E, 'dealt'), 0); assert.equal(row(P, K_TANK).taken, 0);
    assert.ok(me.hp === me.max);
  } finally { undo(); }
});

test('misure: chiavi per progetto, geniere ed edificio; il danno fatto conta solo contro l\'altro lato', () => {
  const undo = sandbox();
  try {
    const a = spawn1(P, TANK, 30, 30), b = spawn1(P, HMG, 32, 30), foe = spawn1(E, HMG, 40, 30);
    const tw = byId(sandboxSpawn(E, { struct: 'tower' }, C(44), C(30))[0]);
    const g = units(P, u => u.builder)[0];
    assert.equal(statKey(a), K_TANK); assert.equal(statKey(g), 'geniere'); assert.equal(statKey(tw), 'tower');
    assert.equal(NUKE_KEY, designKey(NUKE.design));
    damage(b, 50, P, null, a.id); // fuoco amico
    near(row(P, K_HMG).taken, b.max - b.hp, 1e-9, 'subito dopo la corazza');
    assert.ok(row(P, K_HMG).taken > 0);
    assert.equal(row(P, K_TANK).dealt, 0, 'il fuoco amico non è danno fatto');
    damage(foe, 40, P, null, a.id);
    damage(tw, 30, P, null, g.id);
    assert.ok(row(P, K_TANK).dealt > 0 && row(P, K_TANK).dealt <= 40, 'dopo la corazza');
    assert.ok(row(P, 'geniere').dealt > 0, 'chiave del geniere');
    near(row(E, K_HMG).taken, foe.max - foe.hp, 1e-9, 'subito = punti tolti');
    near(row(E, 'tower').taken, tw.max - tw.hp, 1e-9);
    // colpo di grazia enorme: conta solo quello che restava
    const left = foe.hp, before = row(P, K_TANK).dealt;
    damage(foe, 1e9, P, null, a.id);
    assert.ok(foe.dead);
    near(row(P, K_TANK).dealt - before, left, 1e-9, 'niente eccesso');
    assert.equal(row(P, K_TANK).kills, 1); assert.equal(row(E, K_HMG).lost, 1);
    // colpo senza tiratore: subito sì, fatto no
    const foe2 = spawn1(E, HMG, 40, 34);
    damage(foe2, 20, P, null);
    assert.ok(row(E, K_HMG).taken > foe.max);
  } finally { undo(); }
});

test('misure: il colpo di un mezzo già distrutto si conta ancora al suo progetto', () => {
  const undo = sandbox();
  try {
    const a = spawn1(P, TANK, 30, 30), foe = tough(spawn1(E, HMG, 40, 30));
    const id = a.id;
    kill(a, E);
    assert.equal(row(P, K_TANK).lost, 1);
    damage(foe, 100, P, null, id);
    assert.ok(row(P, K_TANK).dealt > 0, 'danno al progetto del mezzo distrutto');
  } finally { undo(); }
});

test('dps10: danno della finestra diviso per i secondi dall\'azzeramento (al più 10), poi si svuota; azzeramento', () => {
  const undo = sandbox();
  try {
    assert.equal(SANDBOX.window, 10);
    const a = spawn1(P, TANK, 10, 40), foe = tough(spawn1(E, HMG, 50, 24));
    run(3);
    assert.ok(sandboxResetStats());
    assert.equal(S.sandbox.since, S.time);
    assert.deepEqual(S.sandbox.stats, [{}, {}]); assert.deepEqual(S.sandbox.dps10, [{}, {}]);
    const t0 = S.time;
    damage(foe, 100, P, null, a.id);
    const d = row(P, K_TANK).dealt;
    assert.ok(d > 0);
    run(5);
    near(dps(P, K_TANK), d / (S.time - t0), 1e-6, 'diviso per i secondi dall\'azzeramento');
    run(4);
    near(dps(P, K_TANK), d / (S.time - t0), 1e-6, 'ancora dentro la finestra');
    run(2.5);
    assert.equal(dps(P, K_TANK), 0, 'uscito dalla finestra di 10 s');
    assert.equal(row(P, K_TANK).dealt, d, 'il totale resta');
    // Oltre i 10 s dall'azzeramento: diviso per 10
    damage(foe, 100, P, null, a.id);
    step(0.05);
    near(dps(P, K_TANK), d / SANDBOX.window, 1e-6, 'diviso per la finestra intera');
    // Azzeramento: tutto a zero e dps ricomincia
    assert.ok(sandboxResetStats());
    assert.deepEqual(S.sandbox.stats, [{}, {}]); assert.deepEqual(S.sandbox.dps10, [{}, {}]);
    step(0.05);
    assert.equal(dps(P, K_TANK), 0);
    // Appena dopo l'azzeramento (meno di un secondo) il divisore è almeno 1
    damage(foe, 100, P, null, a.id);
    step(0.05);
    near(dps(P, K_TANK), d / 1, 1e-6, 'divisore minimo 1 s');
    assert.equal(dps(E, K_HMG), 0, 'il Direttorio non ha fatto danni');
  } finally { undo(); }
});

test('misure della bomba atomica sotto NUKE_KEY, anche contro i mezzi', () => {
  const undo = sandbox(31);
  try {
    const air = structs(P, 'airfield')[0];
    assert.ok(queueBomber(P, air.id));
    run(0.3);
    const bm = units(P, u => u.bomber)[0];
    const foes = sandboxSpawn(E, { design: HMG, n: 5 }, C(40), C(40)).map(byId);
    assert.ok(orderNuke(P, bm.id, C(40), C(40)));
    run(40, 0.05, () => S.nukes.some(n => n.state === 'zone'));
    assert.ok(foes.every(u => u.dead), 'mezzi nemici distrutti dalla bomba');
    const r = row(P, NUKE_KEY);
    near(r.dealt, foes.reduce((a, u) => a + u.max, 0), 1e-6, 'danno = punti dei mezzi distrutti');
    assert.equal(r.kills, 5);
    assert.equal(row(E, K_HMG).lost, 5);
  } finally { undo(); }
});

test('misure: colpi ad area (obice) e Macchina di Villo contati al loro progetto', () => {
  const undo = sandbox(32);
  try {
    const HW = { c: 'H', p: 'T', w: 'HW' };
    sandboxSet({ fog: false }); // l'obice tira oltre la vista dei mezzi
    spawn1(P, HW, 20, 24);
    const foes = sandboxSpawn(E, { design: TANK, n: 4 }, C(30), C(24)).map(byId).map(u => tough(u));
    run(20, 0.05, () => row(P, designKey(HW)).dealt > 0);
    assert.ok(row(P, designKey(HW)).dealt > 0, 'l\'obice fa danno nelle misure');
    near(row(E, K_TANK).taken, foes.reduce((a, u) => a + u.max - u.hp, 0), 1e-6, 'subito = punti tolti a tutti i colpiti');
    sandboxSet({ hero: 2 });
    const h = units(P, u => u.hero)[0];
    const tg = tough(spawn1(E, TANK, Math.floor(h.x / TILE) + 4, Math.floor(h.y / TILE)));
    run(10, 0.05, () => row(P, designKey(HERO.design)).dealt > 0);
    assert.ok(row(P, designKey(HERO.design)).dealt > 0, 'la Macchina di Villo ha la sua riga');
    assert.ok(tg.hp < tg.max);
  } finally { undo(); }
});

test('da «Attaccano» a «Difendono»: si fermano dove sono arrivati (non tornano al punto di comparsa)', () => {
  const undo = sandbox(17);
  try {
    sandboxSpawn(P, { struct: 'tower' }, C(20), C(24));
    const foe = tough(spawn1(E, LMG, 40, 24));
    const p0 = { x: foe.x, y: foe.y };
    sandboxSet({ enemyMode: 'attack' });
    run(4);
    assert.ok(dist(foe, p0) > 2 * TILE, 'in marcia');
    sandboxSet({ enemyMode: 'defend' });
    const p1 = { x: foe.x, y: foe.y };
    run(4);
    assert.ok(dist(foe, p1) < TILE * 0.25, `fermo (${dist(foe, p1)} px)`);
  } finally { undo(); }
});

/* ---------- interruttori ---------- */
test('sandboxSet: errore sui valori sconosciuti, gli altri campi restano', () => {
  const undo = sandbox();
  try {
    assert.throws(() => sandboxSet({ enemyMode: 'flee' }));
    assert.throws(() => sandboxSet({ enemyMode: null }));
    assert.throws(() => sandboxSet({ weather: 'storm' }));
    assert.throws(() => sandboxSet({ weather: 'variable' }));
    assert.throws(() => sandboxSet({ hero: 9 }));
    assert.throws(() => sandboxSet({ hero: -1 }));
    assert.throws(() => sandboxSet({ hero: 'tanto' }));
    assert.equal(S.sandbox.enemyMode, 'hold'); assert.equal(S.weather, 'clear'); assert.equal(S.sandbox.hero, false);
    const rec = recordEvents();
    const sb = sandboxSet({ enemyMode: 'defend', baseGod: true, weather: 'fog', night: true });
    rec.stop();
    assert.equal(sb, S.sandbox);
    assert.equal(sb.enemyMode, 'defend'); assert.equal(sb.baseGod, true);
    assert.equal(S.weather, 'fog'); assert.equal(S.weatherMode, 'fog'); assert.equal(S.weatherT, null); assert.equal(S.night, true);
    assert.ok(rec.of('weather').length >= 1, 'evento weather');
    sandboxSet({ night: false, weather: 'rain' });
    assert.equal(S.night, false); assert.equal(S.weather, 'rain');
    run(60);
    assert.equal(S.weather, 'rain', 'meteo fisso');
    assert.equal(sandboxSet({}), S.sandbox);
    for (const w of Object.keys(WEATHER)) { sandboxSet({ weather: w }); assert.equal(S.weather, w); }
  } finally { undo(); }
});

test('Macchina di Villo: livelli 1–8 a punti pieni (heroLevel × HERO_POWER), cambio di livello, spegnimento', () => {
  const undo = sandbox();
  try {
    const hero = () => units(P, u => u.hero);
    assert.equal(hero().length, 0);
    sandboxSet({ hero: 1 });
    assert.equal(hero().length, 1);
    const id = hero()[0].id;
    assert.equal(S.hero.id, id); assert.equal(S.sandbox.hero, 1);
    for (let lv = 1; lv <= 8; lv++) {
      sandboxSet({ hero: lv });
      const h = hero();
      assert.equal(h.length, 1, `livello ${lv}: una sola`);
      assert.equal(h[0].id, id, `livello ${lv}: stessa macchina`);
      assert.equal(S.hero.lvl, lv); assert.equal(S.sandbox.hero, lv);
      assert.equal(h[0].max, HERO.levels[lv - 1].hp * HERO_POWER, `livello ${lv}: punti massimi`);
      assert.equal(h[0].hp, h[0].max, `livello ${lv}: punti pieni`);
    }
    // danneggiata e promossa: il cambio di livello la rimette a punti pieni, il grado resta
    const h = hero()[0];
    h.rank = 2; S.hero.rank = 2; h.hp = 10;
    sandboxSet({ hero: 5 });
    assert.equal(h.rank, 2);
    assert.equal(h.max, Math.round(HERO.levels[4].hp * HERO_POWER * RANKS[2].hp));
    assert.equal(h.hp, h.max);
    assert.equal(unitCount(P), SANDBOX.builders, 'non conta per il limite');
    sandboxSet({ hero: false });
    assert.equal(hero().length, 0); assert.equal(S.hero, null); assert.equal(S.sandbox.hero, false);
    assert.ok(!S.ents.some(e => e.id === id && !e.dead), 'tolta dal campo');
    sandboxSet({ hero: 0 });
    assert.equal(S.sandbox.hero, false);
    sandboxSet({ hero: 8 });
    assert.equal(hero().length, 1);
    assert.notEqual(hero()[0].id, id, 'una macchina nuova');
    const hq = structs(P, 'hq')[0];
    assert.ok(dist(hero()[0], hq) < 5 * TILE, 'accanto al comando');
    // senza comando compare lo stesso vicino alla base
    sandboxSet({ hero: false });
    kill(hq, E);
    sandboxSet({ hero: 3 });
    assert.equal(hero().length, 1);
    run(1);
    assert.equal(S.phase, 'play');
  } finally { undo(); }
});

// Contratto: hero false | 0 (spegne) | intero 1..8; ogni altro valore è un errore e non cambia nulla.
test('sandboxSet: hero non intero o non numerico (true, 2.5, \'3\', [4], null, NaN…) è un errore e non cambia nulla', () => {
  const undo = sandbox();
  try {
    const bad = [true, 2.5, '3', [4], null, NaN, Infinity, '', '0', {}, 1.0000001, 0.5, -0];
    // spenta: nessun valore sbagliato la accende
    for (const v of bad.filter(v => !Object.is(v, -0))) {
      assert.throws(() => sandboxSet({ hero: v }), `hero: ${String(v)}`);
      assert.equal(S.sandbox.hero, false, `spenta dopo ${String(v)}`); assert.equal(S.hero, null);
      assert.equal(units(P, u => u.hero).length, 0);
    }
    // accesa al livello 3: nessun valore sbagliato la cambia o la spegne
    sandboxSet({ hero: 3 });
    const h = units(P, u => u.hero)[0], max = h.max;
    for (const v of bad.filter(v => !Object.is(v, -0))) {
      assert.throws(() => sandboxSet({ hero: v }), `hero: ${String(v)}`);
      assert.equal(S.sandbox.hero, 3, `livello invariato dopo ${String(v)}`); assert.equal(S.hero.lvl, 3);
      assert.equal(units(P, u => u.hero).length, 1); assert.equal(h.max, max);
    }
    // i valori validi restano validi: 1 e 8 accendono, 0 e false spengono
    sandboxSet({ hero: 8 }); assert.equal(S.sandbox.hero, 8);
    sandboxSet({ hero: 1 }); assert.equal(S.sandbox.hero, 1);
    sandboxSet({ hero: 0 }); assert.equal(S.sandbox.hero, false); assert.equal(units(P, u => u.hero).length, 0);
    sandboxSet({ hero: 2 }); sandboxSet({ hero: false }); assert.equal(S.sandbox.hero, false); assert.equal(S.hero, null);
    run(1);
    assert.equal(S.phase, 'play');
  } finally { undo(); }
});

test('nebbia di guerra spenta: il giocatore vede tutta la mappa; riaccesa torna alle regole normali', () => {
  const undo = sandbox();
  try {
    const far = byId(sandboxSpawn(E, { struct: 'tower' }, C(55), C(55))[0]);
    const foe = spawn1(E, TANK, 50, 40);
    assert.ok(!canSee(P, far) && !canSee(P, foe), 'con la nebbia non si vedono');
    assert.ok(Array.from(explored).some(v => !v), 'mappa non tutta esplorata');
    sandboxSet({ fog: false });
    assert.equal(S.sandbox.fog, false);
    assert.ok(canSee(P, far) && canSee(P, foe), 'senza nebbia si vede tutto');
    assert.ok(Array.from(explored).every(v => v === 1), 'tutta esplorata');
    assert.ok(far.seen, 'edificio nemico segnato come visto');
    run(1);
    assert.ok(canSee(P, foe));
    // si può costruire anche lontano dalla base (ora è tutto esplorato)
    assert.ok(placeStruct(P, 'tower', 55, 30));
    sandboxSet({ fog: true });
    assert.equal(S.sandbox.fog, true);
    assert.ok(!canSee(P, foe), 'con la nebbia riaccesa il mezzo lontano non si vede più');
  } finally { undo(); }
});

/* ---------- «Togli» ---------- */
test('sandboxClear(E): toglie tutti i mezzi e gli edifici del Direttorio e i suoi colpi in volo', () => {
  const undo = sandbox(41);
  try {
    sandboxSet({ enemyMode: 'defend' });
    sandboxSpawn(E, { design: TANK, n: 4 }, C(36), C(24));
    sandboxSpawn(E, { design: AIR_AT, n: 2 }, C(36), C(28));
    const tw = byId(sandboxSpawn(E, { struct: 'bunker' }, C(40), C(24))[0]);
    const me = tough(spawn1(P, TANK, 31, 24));
    let saw = false;
    run(30, 0.05, () => (saw = proj.some(p => p.owner === E) && proj.some(p => p.owner === P)));
    assert.ok(saw, 'colpi in volo di tutti e due i lati');
    const pBefore = proj.filter(p => p.owner === P).length;
    const n = sandboxClear(E);
    assert.equal(n, 7);
    assert.equal(S.ents.filter(e => e.owner === E && !e.dead).length, 0);
    assert.ok(!proj.some(p => p.owner === E), 'colpi del Direttorio spariti');
    assert.equal(proj.filter(p => p.owner === P).length, pBefore, 'colpi del giocatore restano');
    assert.ok(tw.ty >= 0 && occ[tw.tx + tw.ty * MW] === 0, 'caselle del bunker libere');
    assert.ok(sandboxSpawn(E, { struct: 'bunker' }, C(40), C(24)), 'il posto si può riusare');
    assert.ok(byId(me.id));
    assert.equal(sandboxClear(E), 1);
    assert.equal(sandboxClear(E), 0, 'niente da togliere');
    assert.equal(sandboxClear(2), 0); assert.equal(sandboxClear('E'), 0);
    run(1);
  } finally { undo(); }
});

test('sandboxClear(P): toglie i mezzi armati e i bombardieri; restano genieri, Villo, comando ed edifici', () => {
  const undo = sandbox(42);
  try {
    sandboxSet({ hero: 4 });
    sandboxSpawn(P, { design: TANK, n: 3 }, C(30), C(24)).forEach(id => tough(byId(id)));
    sandboxSpawn(P, { design: AIR_AT, n: 2 }, C(30), C(28)).forEach(id => tough(byId(id)));
    const tw = tough(byId(sandboxSpawn(P, { struct: 'tower' }, C(34), C(24))[0]));
    const air = structs(P, 'airfield')[0];
    queueBomber(P, air.id); run(0.3);
    assert.equal(units(P, u => u.bomber).length, 1);
    const foe = tough(spawn1(E, TANK, 35, 26));
    sandboxSet({ enemyMode: 'defend' });
    let saw = false;
    run(30, 0.05, () => (saw = proj.some(p => p.owner === P) && proj.some(p => p.owner === E)));
    assert.ok(saw);
    const st = structs(P).length, eBefore = proj.filter(p => p.owner === E).length;
    const n = sandboxClear(P);
    assert.equal(n, 6, 'tre carri, due aerei, un bombardiere');
    assert.equal(units(P, u => !u.builder && !u.hero).length, 0);
    assert.equal(units(P, u => u.builder).length, SANDBOX.builders, 'genieri');
    assert.equal(units(P, u => u.hero).length, 1, 'Macchina di Villo');
    assert.equal(structs(P).length, st, 'edifici (comando compreso)');
    assert.ok(byId(tw.id));
    assert.equal(structs(P, 'hq').length, 1);
    assert.ok(byId(foe.id), 'il nemico resta');
    assert.ok(!proj.some(p => p.owner === P), 'colpi del giocatore spariti');
    assert.equal(proj.filter(p => p.owner === E).length, eBefore, 'colpi del Direttorio restano');
    assert.equal(S.sandbox.stats[P][K_TANK] ? S.sandbox.stats[P][K_TANK].lost : 0, 0, 'niente perdite nelle misure');
    run(1);
    assert.equal(S.phase, 'play');
  } finally { undo(); }
});

test('sandboxClear(P) svuota le code: 5 mezzi in coda in fabbrica, più comando, aeroporto e ricerca, poi non esce nulla', () => {
  const undo = sandbox(43);
  try {
    const fac = structs(P, 'factory')[0], hq = structs(P, 'hq')[0], air = structs(P, 'airfield')[0], lab = structs(P, 'lab')[0];
    for (let i = 0; i < 5; i++) assert.ok(enqueue(fac, TANK, P), `in coda ${i + 1}`);
    assert.ok(enqueue(hq, null, P)); assert.ok(enqueue(air, AIR_AT, P)); assert.ok(queueBomber(P, air.id));
    const t = TECH.find(x => x.tier === 1); delete S.tech[P][t.id];
    assert.ok(startResearch(P, lab, t.id));
    const before = units(P).length;
    assert.equal(fac.queue.length, 5);
    const rec = recordEvents();
    sandboxClear(P);
    assert.equal(fac.queue.length, 0, 'coda della fabbrica vuota');
    assert.equal(hq.queue.length, 0, 'coda del comando vuota');
    assert.equal(air.queue.length, 0, 'coda dell\'aeroporto vuota');
    assert.equal(lab.rs, null, 'ricerca in corso tolta');
    run(3);
    rec.stop();
    assert.equal(rec.of('unit').length, 0, 'nessun mezzo esce dopo «Togli i miei»');
    assert.equal(rec.of('research').length, 0, 'nessuna ricerca completata');
    assert.equal(units(P).length, before, 'stessi mezzi di prima (genieri)');
    assert.ok(!S.tech[P][t.id]);
    assert.equal(S.res[P], SANDBOX.res);
    // le code si possono riempire di nuovo e funzionano
    assert.ok(enqueue(fac, TANK, P));
    run(0.5);
    assert.equal(units(P, u => !u.builder).length, 1);
  } finally { undo(); }
});

test('sandboxClear(E) svuota le code del Direttorio e non tocca quelle del giocatore', () => {
  const undo = sandbox(44);
  try {
    const efac = byId(sandboxSpawn(E, { struct: 'factory' }, C(40), C(24))[0]);
    efac.queue.push({ d: { ...TANK }, t: 0, total: SANDBOX.gap, cost: 0 });
    const fac = structs(P, 'factory')[0];
    for (let i = 0; i < 3; i++) assert.ok(enqueue(fac, TANK, P));
    sandboxClear(E);
    assert.equal(efac.queue.length, 0);
    assert.equal(fac.queue.length, 3, 'la coda del giocatore resta');
    run(1);
    assert.equal(units(E).length, 0);
    assert.equal(units(P, u => !u.builder).length, 3);
  } finally { undo(); }
});

test('«Fermi»: il nemico non viene spinto (0 px) quando un mio mezzo gli passa accanto o gli finisce addosso', () => {
  // accanto: il mio carro passa sulla riga sotto, a una casella dal nemico
  let undo = sandbox(61);
  try {
    assert.equal(S.sandbox.enemyMode, 'hold');
    const foe = tough(spawn1(E, TANK, 32, 24));
    const [x0, y0] = [foe.x, foe.y];
    const me = tough(spawn1(P, TANK, 27, 25));
    let dmin = Infinity, moved = 0;
    cmdMove([me], C(37), C(25), false);
    run(15, 0.05, () => { dmin = Math.min(dmin, dist(me, foe)); moved = Math.max(moved, Math.hypot(foe.x - x0, foe.y - y0)); return false; });
    assert.ok(dmin <= TILE + 1, `il mio carro passa accanto (${dmin.toFixed(1)} px)`);
    assert.ok(me.x > x0 + 3 * TILE, 'e lo supera');
    assert.equal(moved, 0, `il nemico «Fermi» si sposta di ${moved} px`);
  } finally { undo(); }
  // addosso: un gruppo di cinque carri attraversa la riga del nemico; i percorsi lo aggirano da vicino (circa 30 px),
  // arrivano tutti e lui non si sposta
  undo = sandbox(62);
  try {
    const foe = tough(spawn1(E, TANK, 32, 24));
    const [x0, y0] = [foe.x, foe.y];
    const mine = sandboxSpawn(P, { design: TANK, n: 5 }, C(27), C(24)).map(byId).map(u => tough(u));
    let dmin = Infinity, moved = 0;
    cmdMove(mine, C(37), C(24), false);
    run(20, 0.05, () => { for (const u of mine) dmin = Math.min(dmin, dist(u, foe)); moved = Math.max(moved, Math.hypot(foe.x - x0, foe.y - y0)); return false; });
    assert.ok(dmin < 1.5 * TILE, `gli passano vicino (${dmin.toFixed(1)} px)`);
    assert.ok(mine.every(u => u.x > x0 + 2 * TILE && dist(u, { x: C(37), y: C(24) }) < 3 * TILE), `arrivano tutti (${mine.map(u => `${(u.x / TILE).toFixed(1)},${(u.y / TILE).toFixed(1)}`).join(' ')})`);
    assert.equal(moved, 0, `il nemico «Fermi» si sposta di ${moved} px`);
    // sovrapposto di peso: tutta la spinta va al mio mezzo
    const m = mine[0];
    m.x = foe.x - 4; m.y = foe.y; m.gx = m.x; m.gy = m.y; m.order = { t: 'idle' }; m.path = null;
    step(0.05);
    assert.equal(foe.x, x0); assert.equal(foe.y, y0);
    assert.ok(dist(m, foe) > 4, 'il mio mezzo si scosta');
  } finally { undo(); }
});

// Bug trovato dal tester e corretto: un mezzo che doveva passare per la casella di un nemico «Fermi» ci restava incollato
// davanti. Ora i percorsi evitano le caselle dei mezzi a terra ancorati (sbAvoid).
test('«Fermi»: un mio mezzo mandato oltre il nemico, sulla sua stessa riga, arriva a destinazione', () => {
  const undo = sandbox(61);
  try {
    const foe = tough(spawn1(E, TANK, 32, 24));
    const [x0, y0] = [foe.x, foe.y];
    const me = tough(spawn1(P, TANK, 27, 24));
    cmdMove([me], C(37), C(24), false);
    run(30);
    assert.ok(dist(me, { x: C(37), y: C(24) }) < TILE, `arrivato (fermo a ${(me.x / TILE).toFixed(2)}, ${(me.y / TILE).toFixed(2)}; nemico a ${(foe.x / TILE).toFixed(2)})`);
    assert.equal(foe.x, x0); assert.equal(foe.y, y0);
  } finally { undo(); }
});

test('«Fermi»: anche un aereo nemico non viene spinto da un mio aereo; con «Difendono» nemmeno, con «Attaccano» sì', () => {
  const undo = sandbox(64);
  try {
    const foe = tough(spawn1(E, AIR_AT, 32, 30));
    const [x0, y0] = [foe.x, foe.y];
    const me = tough(spawn1(P, AIR_AT, 32, 31));
    me.x = foe.x + 2; me.y = foe.y + 1; me.gx = me.x; me.gy = me.y;
    run(2);
    assert.equal(foe.x, x0); assert.equal(foe.y, y0);
    assert.ok(Math.hypot(me.x - foe.x, me.y - foe.y) > 2.2, 'il mio aereo si scosta');
    // a terra, mezzi sovrapposti: con «Difendono» il nemico resta ancorato, con «Attaccano» viene spinto
    const g = tough(spawn1(E, TANK, 32, 40));
    const m2 = tough(spawn1(P, TANK, 30, 40));
    const overlap = () => { m2.x = g.x - 1; m2.y = g.y; m2.gx = m2.x; m2.gy = m2.y; m2.order = { t: 'idle' }; m2.path = null; };
    sandboxSet({ enemyMode: 'defend' });
    overlap();
    let gx0 = g.x, gy0 = g.y;
    step(0.05);
    assert.equal(g.x, gx0, 'con «Difendono» il nemico non viene spinto'); assert.equal(g.y, gy0);
    assert.ok(dist(m2, g) > 1, 'il mio carro si scosta');
    sandboxSet({ enemyMode: 'attack' });
    // fermo e senza ordini (niente marcia dell'IA del poligono in questo passo): si misura solo la spinta
    g.order = { t: 'idle' }; g.path = null; g.gx = g.x; g.gy = g.y; S.timers.ai = 10;
    overlap();
    gx0 = g.x;
    step(0.05);
    assert.ok(g.x > gx0, `con «Attaccano» il nemico viene spinto (${(g.x - gx0).toFixed(2)} px)`);
  } finally { undo(); }
});

// Arrivati: tutti oltre il punto x0 e vicini alla destinazione (la formazione occupa qualche casella attorno).
const arrived = (list, tx, ty, x0) => list.every(u => !u.dead && u.x > x0 + TILE && dist(u, { x: C(tx), y: C(ty) }) < 3 * TILE);
const where = list => list.map(u => `${(u.x / TILE).toFixed(1)},${(u.y / TILE).toFixed(1)}`).join(' ');

test('«Difendono»: un mezzo e cinque mezzi mandati oltre un nemico arrivano, e il nemico non si sposta', () => {
  for (const n of [1, 5]) {
    const undo = sandbox(70 + n);
    try {
      sandboxSet({ enemyMode: 'defend' });
      const foe = tough(spawn1(E, TANK, 32, 24));
      const [x0, y0] = [foe.x, foe.y];
      const mine = sandboxSpawn(P, { design: TANK, n }, C(27), C(24)).map(byId).map(u => tough(u));
      assert.equal(mine.length, n);
      let moved = 0;
      cmdMove(mine, C(37), C(24), false);
      run(30, 0.05, () => { moved = Math.max(moved, Math.hypot(foe.x - x0, foe.y - y0)); return false; });
      assert.ok(arrived(mine, 37, 24, x0), `${n} ${n === 1 ? 'mezzo arrivato' : 'mezzi arrivati'} (${where(mine)})`);
      assert.equal(moved, 0, `il nemico «Difendono» si sposta di ${moved} px`);
      assert.ok(row(E, K_TANK).dealt > 0, 'e intanto spara');
    } finally { undo(); }
  }
});

test('«Difendono»: un muro di 10 nemici attraversato da 5 carri: arrivano tutti, i nemici si spostano di 0 px', () => {
  const undo = sandbox(81);
  try {
    sandboxSet({ enemyMode: 'defend' });
    const wall = [];
    for (let y = 21; y <= 30; y++) wall.push(tough(spawn1(E, TANK, 32, y)));
    assert.equal(wall.length, 10);
    const p0 = wall.map(u => [u.x, u.y]);
    const mine = sandboxSpawn(P, { design: TANK, n: 5 }, C(27), C(26)).map(byId).map(u => tough(u));
    let moved = 0;
    cmdMove(mine, C(37), C(26), false);
    run(60, 0.05, () => {
      for (let i = 0; i < wall.length; i++) moved = Math.max(moved, Math.hypot(wall[i].x - p0[i][0], wall[i].y - p0[i][1]));
      return arrived(mine, 37, 26, C(32)) && mine.every(u => u.order.t === 'idle');
    });
    assert.ok(arrived(mine, 37, 26, C(32)), `i 5 carri passano il muro (${where(mine)})`);
    assert.equal(moved, 0, `il muro si sposta di ${moved} px`);
  } finally { undo(); }
});

test('5 aerei mandati oltre un aereo nemico ancorato arrivano, e lui non si sposta («Fermi» e «Difendono»)', () => {
  for (const mode of ['hold', 'defend']) {
    const undo = sandbox(mode === 'hold' ? 91 : 92);
    try {
      sandboxSet({ enemyMode: mode });
      const foe = tough(spawn1(E, AIR_AT, 32, 30));
      const [x0, y0] = [foe.x, foe.y];
      const mine = sandboxSpawn(P, { design: AIR_AT, n: 5 }, C(27), C(30)).map(byId).map(u => tough(u));
      assert.equal(mine.length, 5);
      let moved = 0;
      cmdMove(mine, C(37), C(30), false);
      run(30, 0.05, () => { moved = Math.max(moved, Math.hypot(foe.x - x0, foe.y - y0)); return false; });
      assert.ok(arrived(mine, 37, 30, x0), `${mode}: i 5 aerei arrivano (${where(mine)})`);
      assert.equal(moved, 0, `${mode}: l'aereo nemico si sposta di ${moved} px`);
    } finally { undo(); }
  }
});

/* ---------- salvataggi ---------- */
test('salvataggio e ricarica: S.sandbox, mezzi e regole del poligono restano', () => {
  const undo = sandbox(51);
  try {
    sandboxSet({ enemyMode: 'attack', baseGod: true, hero: 6, fog: false, weather: 'fog', night: true });
    const a = spawn1(P, TANK, 30, 30), foe = tough(spawn1(E, HMG, 40, 30));
    damage(foe, 200, P, null, a.id);
    run(1);
    const before = JSON.parse(JSON.stringify(S.sandbox));
    const st = JSON.parse(JSON.stringify(serialize()));
    assert.ok(st.sandbox, 'il salvataggio porta S.sandbox');
    loadState(st);
    assert.deepEqual(JSON.parse(JSON.stringify(S.sandbox)), before);
    assert.equal(S.sandbox.enemyMode, 'attack'); assert.equal(S.sandbox.baseGod, true); assert.equal(S.sandbox.hero, 6); assert.equal(S.sandbox.fog, false);
    assert.ok(row(P, K_TANK).dealt > 0);
    assert.equal(units(P, u => u.hero).length, 1);
    assert.equal(units(P, u => u.hero)[0].max, HERO.levels[5].hp * HERO_POWER);
    assert.ok(Array.from(explored).every(v => v === 1), 'nebbia ancora spenta');
    assert.equal(S.weather, 'fog'); assert.equal(S.night, true);
    // le regole valgono ancora dopo la ricarica
    assert.ok(sandboxSpawn(E, { design: TANK }, C(44), C(30)));
    const fac = structs(P, 'factory')[0];
    assert.ok(enqueue(fac, TANK, P)); assert.equal(fac.queue[0].total, SANDBOX.gap);
    S.res = [0, 0]; step(0.05); assert.deepEqual(S.res, [SANDBOX.res, SANDBOX.res]);
    for (const e of [...S.ents]) if (e.owner === P && (e.builder || e.type === 'hq' || e.type === 'factory')) kill(e, E);
    run(2);
    assert.equal(S.phase, 'play');
    // e una seconda andata e ritorno
    reload();
    assert.equal(S.sandbox.enemyMode, 'attack');
  } finally { undo(); }
});

test('salvataggio vecchio o di un\'altra partita: niente S.sandbox; campi mancanti o sbagliati ai valori di partenza', () => {
  newGame('normale', 12345);
  let st = JSON.parse(JSON.stringify(serialize()));
  assert.ok(!('sandbox' in st));
  loadState(st);
  assert.ok(!('sandbox' in S));
  st.sandbox = true; loadState(st); assert.ok(!('sandbox' in S), 'valore non oggetto: via');
  st.sandbox = null; loadState(st); assert.ok(!('sandbox' in S));
  run(2);
  // poligono salvato con S.sandbox parziale o rovinato
  newGame('normale', 1, { sandbox: true });
  st = JSON.parse(JSON.stringify(serialize()));
  st.sandbox = {};
  loadState(st);
  assert.equal(S.sandbox.enemyMode, 'hold'); assert.equal(S.sandbox.baseGod, false); assert.equal(S.sandbox.hero, false); assert.equal(S.sandbox.fog, true);
  assert.deepEqual(S.sandbox.stats, [{}, {}]); assert.deepEqual(S.sandbox.dps10, [{}, {}]); assert.equal(S.sandbox.since, 0);
  st.sandbox = { enemyMode: 'fuga', baseGod: 'sì', hero: 12, fog: 0, stats: 'x', dps10: [1], win: 'x', gone: 5, since: 'ieri' };
  loadState(st);
  assert.equal(S.sandbox.enemyMode, 'hold'); assert.equal(S.sandbox.hero, false);
  assert.deepEqual(S.sandbox.stats, [{}, {}]); assert.deepEqual(S.sandbox.dps10, [{}, {}]); assert.equal(S.sandbox.since, 0);
  assert.deepEqual(S.sandbox.win, []); assert.deepEqual(S.sandbox.gone, {});
  run(2);
  assert.equal(S.phase, 'play');
  assert.ok(sandboxSpawn(E, { design: TANK }, C(32), C(24)));
});
