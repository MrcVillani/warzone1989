// Fase C del piano 11: operazioni speciali con superboss (engine/operation.js, engine/boss.js, dati in OPERATIONS,
// BOSSES e BOSS_RULES). Partenza di ogni operazione, vittoria alla morte del boss, sconfitta, salvataggio a metà
// scontro; stato delle operazioni sul dispositivo (normalizeOps, finishOperation); regola delle parti, scudo e vita;
// fasi ed eventi dei cinque boss; regole contro la Macchina di Villo e la bomba atomica; boss nel poligono.
// Math.random va a seme fisso dove il comportamento lo usa (mete del Leviatano, scansioni dei mezzi).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE, MW, MH, N, P, E, WATER, WEAPONS, NUKE, BOSSES, BOSS_RULES, HERO_W, HERO_POWER, OPERATIONS, OPERATION_BY,
  OPERATION_HERO_LEVEL, BOSS_DESIGN, UNIT_CAP, MISSIONS, HERO, TOWER_AA, TOWER_MG, BUNKER_W, DEFAULT_DESIGNS,
  S, idx, terr, occ, vis, railMask, canSee, newGame, step, serialize, loadState, makeUnit, makeStruct, canHit, weaponOf, edist, damage,
  kill, damageAfterArmor, hitDamage, canPlace, validDesign, enqueue, cmdAttack, gainXp, nearestFree,
  railTrack, railLength, railAt, railNearest, homeOf, bossLife, bossOf, finishOperation, normalizeOps,
  sandboxSpawn, sandboxSet, sandboxClear, statKey,
} from '../index.js';
import { run, recordEvents, seedRandom, units, structs } from './helpers.js';

const C = t => (t + 0.5) * TILE; // centro della casella, in pixel
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} invece di ${b}`);
const reload = () => loadState(JSON.parse(JSON.stringify(serialize())));
const IDS = ['ferro-sul-serra', 'binario-morto', 'acque-nere', 'cuore-d-acciaio', 'ali-nere'];
const BOSS_OF = { 'ferro-sul-serra': 'colosso', 'binario-morto': 'treno', 'acque-nere': 'leviatano', 'cuore-d-acciaio': 'fortezza', 'ali-nere': 'avvoltoio' };
const TANK = { c: 'H', p: 'T', w: 'CN75' }, HW = { c: 'H', p: 'T', w: 'HW' }, HOVER = { c: 'M', p: 'V', w: 'RK' };
const AIR_MG = { c: 'L', p: 'AIR', w: 'MG' }, AIR_CN = { c: 'M', p: 'AIR', w: 'CN75' }, M_AA = { c: 'M', p: 'HT', w: 'AA' };
const L_MG = { c: 'L', p: 'W', w: 'MG' }, M_RP = { c: 'M', p: 'HT', w: 'RP' };

// Operazione nuova con Math.random a seme fisso; restituisce chi rimette Math.random.
function op(id, seed = 7, opts = {}) {
  const undo = seedRandom(seed);
  newGame('normale', 1, { operation: id, ...opts });
  return undo;
}
// Poligono nuovo con Math.random a seme fisso.
function sandbox(seed = 7) {
  const undo = seedRandom(seed);
  newGame('normale', 12345, { sandbox: true });
  return undo;
}
// Punti di vita totali del boss (scafo più parti intere), come bossLife.
const life = b => bossLife(b).hp;
const partHp = b => b.parts.map(p => p.hp);
// Arma (e tiratore) del giocatore che raggiunge il boss: contraerea contro i boss in volo, obice contro quelli lontani.
const reachW = b => b.air ? WEAPONS.AA : BOSSES[b.boss].far ? WEAPONS.HW : WEAPONS.CN75;
// Mezzo del giocatore che non spara (modulo riparazione), messo nel punto (x, y): serve come «chi spara» per i colpi.
const shooterAt = (x, y, d = M_RP) => { const u = makeUnit(P, d, x, y); u.hp = u.max = 1e7; return u; };
// Distrugge il boss a colpi dell'arma giusta (parti e scafo a 1 punto, fasi già passate, poi un colpo per parte e uno
// per lo scafo).
function finish(b) {
  for (const p of b.parts) if (!p.dead) p.hp = 1;
  b.hp = 1;
  b.phase = BOSSES[b.boss].phases.length + 1; // niente fasi (il Leviatano si immergerebbe)
  const w = reachW(b);
  for (let i = 0; i <= b.parts.length && !b.dead; i++) damage(b, 1e4, P, w, 0);
  assert.ok(b.dead, 'il boss è distrutto');
}
// Porta la vita del boss alla frazione f togliendo punti allo scafo e alle parti (senza colpi: niente fasi né eventi).
function setFrac(b, f, partsDead = true) {
  if (partsDead) for (const p of b.parts) { p.dead = true; p.hp = 0; }
  const L = bossLife(b), partsHp = L.hp - Math.max(0, b.hp);
  b.hp = Math.max(1, f * L.max - partsHp);
}
// Distanza del punto dalla ferrovia (spezzata di railTrack).
function railDist(x, y) {
  const pts = railTrack(); let bd = 1e18;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    bd = Math.min(bd, Math.hypot(ax + dx * k - x, ay + dy * k - y));
  }
  return bd;
}
// Casella d'acqua profonda (acqua con tutte le caselle attorno d'acqua).
const deepTile = (x, y) => {
  if (x < 1 || y < 1 || x >= MW - 1 || y >= MH - 1) return false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (terr[x + dx + (y + dy) * MW] !== WATER) return false;
  return true;
};
const deepAtPx = (x, y) => deepTile(Math.floor(x / TILE), Math.floor(y / TILE));
// Impronta dello stato per confrontare due simulazioni.
const fingerprint = () => JSON.stringify(serialize());

/* ---------- dati ---------- */

test('dati: cinque operazioni nell’ordine del piano, ognuna con il suo boss; regole dei boss', () => {
  assert.deepEqual(OPERATIONS.map(o => o.id), IDS);
  for (const O of OPERATIONS) {
    assert.equal(O.boss, BOSS_OF[O.id], O.id);
    assert.ok(BOSSES[O.boss], `${O.id}: boss nella tabella`);
    assert.ok(Number.isInteger(O.seed), `${O.id}: seme fisso`);
    assert.ok(O.name && O.brief, `${O.id}: nome e briefing`);
    assert.equal(OPERATION_BY[O.id], O);
    for (const d of O.player.designs) assert.ok(validDesign(d), `${O.id}: progetto valido ${JSON.stringify(d)}`);
  }
  assert.equal(OPERATION_HERO_LEVEL, 6);
  assert.deepEqual(BOSS_RULES, { nuke: 0.25, air: 0.6, far: 7 });
  assert.equal(HERO_W.aa, 1, 'la Macchina di Villo colpisce gli aerei');
  assert.deepEqual(BOSSES.colosso.phases.map(p => [p.at, p.act]), [[0.5, 'reinforce'], [0.2, 'rage']]);
  assert.deepEqual([BOSSES.colosso.phases[0].n, BOSSES.colosso.phases[1].speed, BOSSES.colosso.phases[1].rof], [4, 1.5, 0.85]);
  assert.deepEqual(BOSSES.leviatano.phases.map(p => [p.at, p.act, p.time]), [[0.5, 'dive', 10]]);
  assert.deepEqual([BOSSES.fortezza.nukeFirst, BOSSES.fortezza.nukeEvery], [300, 150]);
  assert.deepEqual(BOSSES.avvoltoio.phases.map(p => [p.at, p.act]), [[0.5, 'rage'], [0.25, 'nuke']]);
  assert.equal(BOSSES.avvoltoio.bomb.every, 20);
  assert.equal(BOSSES.fortezza.parts.filter(p => p.kind === 'generatore').length, 3);
  assert.equal(BOSSES.treno.parts.length, 5, 'cinque vagoni');
  // i progetti dei boss non si progettano e non si producono
  const bd = { c: BOSS_DESIGN.c, p: 'T', w: BOSS_DESIGN.w };
  assert.equal(validDesign(bd), false);
  assert.equal(validDesign({ c: 'H', p: 'T', w: BOSS_DESIGN.w }), false);
  assert.equal(validDesign({ c: BOSS_DESIGN.c, p: 'T', w: 'CN75' }), false);
});

/* ---------- partenza ---------- */

test('newGame: errori per operazioni sconosciute o combinate con missione, mappa disegnata o poligono', () => {
  assert.throws(() => newGame('normale', 1, { operation: 'non-esiste' }), /Operazione sconosciuta/);
  assert.throws(() => newGame('normale', 1, { operation: 9 }), /Operazione sconosciuta/);
  assert.throws(() => newGame('normale', 1, { operation: 'ferro-sul-serra', mission: 0 }), /non si combinano/);
  assert.throws(() => newGame('normale', 1, { operation: 'ferro-sul-serra', map: 'latina' }), /non si combinano/);
  assert.throws(() => newGame('normale', 1, { operation: 'binario-morto', map: 'latina' }), /non si combinano/);
  assert.throws(() => newGame('normale', 1, { operation: 'ferro-sul-serra', sandbox: true }), /non si combinano/);
  // la mappa «casuale» vale come nessuna mappa; l'operazione si sceglie anche per indice
  newGame('normale', 1, { operation: 'ferro-sul-serra', map: 'casuale' });
  assert.equal(S.operation, 'ferro-sul-serra');
  newGame('normale', 1, { operation: 3 });
  assert.equal(S.operation, 'cuore-d-acciaio');
  newGame('normale', 1, { operation: 0 });
  assert.equal(S.operation, 'ferro-sul-serra');
  // nelle altre partite S.operation è null
  newGame('normale', 12345);
  assert.equal(S.operation, null);
  newGame('normale', MISSIONS[0].seed, { mission: 0 });
  assert.equal(S.operation, null);
  newGame('normale', 12345, { sandbox: true });
  assert.equal(S.operation, null);
});

test('partenza: seme dell’operazione (quello passato si ignora); ricerche e progetti passati si ignorano', () => {
  for (const O of OPERATIONS) {
    newGame('normale', 1, { operation: O.id });
    assert.equal(S.seed, O.seed, `${O.id}: seme`);
    const t1 = Array.from(terr);
    newGame('difficile', 99999, { operation: O.id, tech: { wHW: true, prAIR: true, nuke: true }, designs: [{ c: 'X', p: 'TR', w: 'HW' }] });
    assert.equal(S.seed, O.seed);
    assert.deepEqual(Array.from(terr), t1, `${O.id}: stessa mappa con un altro seme`);
    assert.deepEqual(S.designs, O.player.designs.map(d => ({ c: d.c, p: d.p, w: d.w })), `${O.id}: progetti dell'operazione`);
    for (const id of Object.keys(S.tech[P])) assert.ok(O.player.tech.includes(id), `${O.id}: ricerca ${id} non è dell'operazione`);
    for (const id of O.player.tech) assert.equal(S.tech[P][id], true, `${O.id}: ricerca ${id}`);
  }
});

test('partenza di ogni operazione: mappa, meteo, boss, Macchina di Villo al livello 6, aerei nemici, obiettivo', () => {
  for (const O of OPERATIONS) {
    const undo = op(O.id);
    try {
      assert.equal(S.operation, O.id);
      assert.equal(S.mission, null);
      assert.equal(S.phase, 'play');
      assert.equal(S.map, typeof O.map === 'string' ? O.map : null, `${O.id}: mappa`);
      assert.equal(S.weather, O.weather, `${O.id}: meteo`);
      assert.equal(S.night, !!O.night, `${O.id}: notte`);
      assert.equal(S.maxTier, O.maxTier);
      assert.equal(S.timeLimit, null);
      assert.deepEqual(S.res, [O.player.res, O.enemy.res ?? 600]);
      // il nemico usa aerei e bomba atomica solo nelle operazioni 4 e 5
      assert.equal(!!S.ecfg.air, O.id === 'cuore-d-acciaio' || O.id === 'ali-nere', `${O.id}: enemy.air`);
      // un solo boss, del Direttorio, quello dell'operazione, intero
      const bs = S.ents.filter(e => e.boss);
      assert.equal(bs.length, 1, `${O.id}: un boss`);
      const b = bs[0];
      assert.equal(bossOf(), b);
      assert.deepEqual([b.boss, b.owner, b.kind, b.phase, b.shield, b.sub], [O.boss, E, 'unit', 1, 1, false]);
      assert.equal(b.hp, BOSSES[O.boss].hp);
      assert.equal(b.parts.length, BOSSES[O.boss].parts.length);
      assert.equal(b.air, BOSSES[O.boss].prop === 'AIR');
      assert.ok(b.x >= 0 && b.y >= 0 && b.x < MW * TILE && b.y < MH * TILE);
      // la Macchina di Villo al livello delle operazioni
      assert.equal(S.hero.lvl, OPERATION_HERO_LEVEL, `${O.id}: livello di Villo`);
      const hero = units(P, u => u.hero);
      assert.equal(hero.length, 1, `${O.id}: la Macchina di Villo è in campo`);
      assert.equal(S.hero.id, hero[0].id);
      assert.equal(hero[0].max, HERO.levels[OPERATION_HERO_LEVEL - 1].hp * HERO_POWER, `${O.id}: punti di Villo al livello 6`);
      // basi: comando e fabbrica per tutti e due, genieri del giocatore, mezzi di partenza
      for (const o of [P, E]) assert.equal(structs(o, 'hq').length, 1, `${O.id}: comando del lato ${o}`);
      assert.equal(units(P, u => u.builder).length, O.player.builders ?? 2);
      assert.equal(units(P, u => !u.builder && !u.hero).length, O.player.units.length);
      // obiettivo: distruggi il boss
      const o = S.objective;
      assert.deepEqual([o.type, o.eid, o.boss, o.target, o.progress, o.done, o.failed], ['boss', b.id, O.boss, 100, 0, false, false]);
      assert.ok(o.text.startsWith(BOSSES[O.boss].name), o.text);
      assert.ok(o.text.includes(`parti rimaste ${b.parts.length}/${b.parts.length}`), o.text);
      // la partita parte senza errori
      run(5);
      assert.equal(S.phase, 'play');
    } finally { undo(); }
  }
});

test('operazioni: grado ed esperienza di Villo passati con hero, come in missione; autoplay vale', () => {
  newGame('normale', 1, { operation: 'acque-nere', hero: { rank: 2, xp: 0 }, autoplay: true });
  assert.equal(S.hero.lvl, OPERATION_HERO_LEVEL);
  assert.equal(S.hero.rank, 2);
  assert.equal(units(P, u => u.hero)[0].rank, 2);
  assert.equal(S.autoplay, true);
  newGame('normale', 1, { operation: 'acque-nere' });
  assert.equal(S.hero.rank, 0);
  assert.ok(!S.autoplay);
});

test('operazioni: distruggere la base nemica non basta, si vince solo abbattendo il boss', () => {
  const undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    for (const e of [...S.ents]) if (!e.dead && e.owner === E && !e.boss && (e.kind === 'struct' || e.builder)) kill(e, P, 0, true);
    run(3);
    assert.equal(S.phase, 'play');
    assert.equal(S.objective.done, false);
    finish(bossOf());
    run(1);
    assert.equal(S.phase, 'won');
  } finally { undo(); }
});

test('ogni operazione: vittoria quando il boss è distrutto, con l’evento end e l’obiettivo al 100%', () => {
  for (const O of OPERATIONS) {
    const undo = op(O.id);
    const ev = recordEvents();
    try {
      run(1);
      const b = bossOf();
      finish(b);
      assert.equal(bossOf(), null);
      run(1);
      assert.equal(S.phase, 'won', `${O.id}: vinta`);
      assert.deepEqual(ev.of('end'), [{ won: true, reason: 'objective' }]);
      assert.deepEqual([S.objective.done, S.objective.progress, S.objective.failed], [true, 100, false]);
      assert.ok(S.objective.text.includes(BOSSES[O.boss].m ? 'distrutto' : 'distrutta'), S.objective.text);
      const down = ev.of('boss').filter(e => e.state === 'down');
      assert.equal(down.length, 1);
      assert.deepEqual([down[0].id, down[0].eid], [O.boss, b.id]);
    } finally { ev.stop(); undo(); }
  }
});

test('ogni operazione: sconfitta come in missione (comando, fabbriche e genieri distrutti), anche con Villo viva', () => {
  for (const O of OPERATIONS) {
    const undo = op(O.id);
    const ev = recordEvents();
    try {
      run(1);
      for (const e of [...S.ents]) if (!e.dead && e.owner === P && ((e.kind === 'struct' && (e.type === 'hq' || e.type === 'factory')) || e.builder)) kill(e, E);
      assert.ok(units(P, u => u.hero).length === 1, 'la Macchina di Villo è ancora viva');
      run(2);
      assert.equal(S.phase, 'lost', `${O.id}: persa`);
      assert.deepEqual(ev.of('end'), [{ won: false, reason: 'destroyed' }]);
      assert.equal(S.objective.failed, true);
      assert.ok(bossOf(), 'il boss resta in campo');
    } finally { ev.stop(); undo(); }
  }
});

// Mette in combattimento i mezzi del giocatore che possono colpire il boss (accanto a lui, con l'ordine di attacco)
// e lo indebolisce, perché lo scontro finisca in pochi minuti di gioco.
function engage(b) {
  b.awake = true;
  for (const p of b.parts) p.hp = Math.min(p.hp, 250);
  b.hp = Math.min(b.hp, 900);
  const ux = b.x / TILE, uy = b.y / TILE, h = homeOf(P), dx = h.x - ux, dy = h.y - uy, dl = Math.hypot(dx, dy);
  // sei mezzi in più che lo raggiungono (contraerea per l'Avvoltoio, hovercraft per il Leviatano, carri per gli altri)
  const d = b.air ? M_AA : BOSSES[b.boss].far ? HOVER : TANK;
  // (robusti: il Leviatano affonda in fretta gli hovercraft normali)
  for (let i = 0; i < 6; i++) { const u = makeUnit(P, d, C(h.x), C(h.y)); u.hp = u.max = u.max * 10; }
  for (const u of units(P, u => !u.builder)) {
    const w = weaponOf(u);
    if (!w || !canHit(w, b, u)) continue;
    const k = Math.max(2.5, Math.min(w.range - 1, 5));
    const f = nearestFree(Math.round(ux + dx / dl * k), Math.round(uy + dy / dl * k), u.water, 6);
    if (f) { u.x = C(f[0]); u.y = C(f[1]); u.gx = u.x; u.gy = u.y; }
    cmdAttack([u], b);
  }
}

test('ogni operazione: salvataggio e ricarica a metà scontro, poi stesso esito', () => {
  for (const O of OPERATIONS) {
    const undo = op(O.id, 11);
    try {
      run(2);
      const b = bossOf();
      engage(b);
      // a metà scontro: almeno una parte distrutta, boss ancora vivo
      // (ogni 2 s chi è fermo torna all'attacco: il Leviatano riemerge lontano)
      let n = 0;
      const mid = run(120, 0.05, () => {
        if (++n % 40 === 0) for (const u of units(P, u => !u.builder && u.order.t === 'idle')) if (canHit(weaponOf(u), b, u)) cmdAttack([u], b);
        return b.parts.some(p => p.dead);
      });
      assert.ok(mid, `${O.id}: lo scontro comincia (una parte distrutta)`);
      assert.ok(!b.dead);
      // un passo dopo l'aggiornamento della nebbia: il salvataggio porta la visibilità (vis, visE) com'è
      while (S.timers.fog !== 0.2) step(0.05);
      step(0.05);
    } finally { undo(); }
    const saved = fingerprint();
    let undo2 = seedRandom(77);
    run(240);
    undo2();
    const a = { fp: fingerprint(), phase: S.phase, time: S.time, life: bossOf() ? bossLife(bossOf()).frac : 0 };
    loadState(JSON.parse(saved));
    assert.equal(S.operation, O.id);
    assert.ok(bossOf(), 'il boss c’è ancora dopo il caricamento');
    undo2 = seedRandom(77);
    run(240);
    undo2();
    const b2 = { fp: fingerprint(), phase: S.phase, time: S.time, life: bossOf() ? bossLife(bossOf()).frac : 0 };
    assert.deepEqual([b2.phase, b2.time, b2.life], [a.phase, a.time, a.life], `${O.id}: stesso esito dopo il caricamento`);
    assert.ok(a.fp === b2.fp, `${O.id}: stato identico dopo il caricamento`);
    assert.equal(a.phase, 'won', `${O.id}: lo scontro finisce con la vittoria`);
  }
});

test('salvataggio: S.operation resta; un valore sconosciuto diventa null; la Fortezza torna a occupare le sue caselle', () => {
  const undo = op('cuore-d-acciaio');
  try {
    const b = bossOf();
    reload();
    assert.equal(S.operation, 'cuore-d-acciaio');
    const r = bossOf();
    assert.equal(r.id, b.id);
    for (let y = r.ty; y < r.ty + r.h; y++) for (let x = r.tx; x < r.tx + r.w; x++) assert.equal(occ[x + y * MW], r.id, `casella ${x},${y}`);
    const st = JSON.parse(JSON.stringify(serialize()));
    st.operation = 'operazione-inventata';
    loadState(st);
    assert.equal(S.operation, null);
    const st2 = JSON.parse(JSON.stringify(serialize()));
    delete st2.operation;
    loadState(st2);
    assert.equal(S.operation, null, 'i salvataggi di prima non ne hanno');
  } finally { undo(); }
});

/* ---------- stato delle operazioni sul dispositivo ---------- */

test('normalizeOps: sempre cinque voci { done, best }; valori sbagliati e voci sconosciute spariscono', () => {
  const empty = Object.fromEntries(IDS.map(id => [id, { done: false, best: null }]));
  for (const bad of [undefined, null, 0, 'x', [], 42, true]) assert.deepEqual(normalizeOps(bad), empty, `valore ${JSON.stringify(bad)}`);
  assert.deepEqual(normalizeOps({}), empty);
  const n = normalizeOps({
    'ferro-sul-serra': { done: true, best: 612.4 },
    'binario-morto': { done: 1 },
    'acque-nere': { best: 300 }, // un miglior tempo vale una vittoria
    'cuore-d-acciaio': { done: false, best: -5 },
    'ali-nere': 'vinta',
    'inventata': { done: true, best: 10 },
  });
  assert.deepEqual(Object.keys(n), IDS);
  assert.deepEqual(n['ferro-sul-serra'], { done: true, best: 612 });
  assert.deepEqual(n['binario-morto'], { done: true, best: null });
  assert.deepEqual(n['acque-nere'], { done: true, best: 300 });
  assert.deepEqual(n['cuore-d-acciaio'], { done: false, best: null });
  assert.deepEqual(n['ali-nere'], { done: false, best: null });
  assert.equal(n.inventata, undefined);
  for (const v of Object.values(normalizeOps({ 'ali-nere': { best: 'abc' }, 'acque-nere': { best: NaN }, 'binario-morto': { best: Infinity } })))
    assert.deepEqual(v, { done: false, best: null });
  // idempotente
  assert.deepEqual(normalizeOps(n), n);
});

test('finishOperation: vinta e miglior tempo più basso; non modifica lo stato passato; id sconosciuto e tempo non valido', () => {
  const s0 = normalizeOps(null), copy = JSON.parse(JSON.stringify(s0));
  const s1 = finishOperation(s0, 'binario-morto', 900.6);
  assert.deepEqual(s0, copy, 'lo stato passato non cambia');
  assert.deepEqual(s1['binario-morto'], { done: true, best: 901 });
  assert.deepEqual(Object.keys(s1), IDS);
  for (const id of IDS.filter(i => i !== 'binario-morto')) assert.deepEqual(s1[id], { done: false, best: null });
  const s2 = finishOperation(s1, 'binario-morto', 1200);
  assert.deepEqual(s2['binario-morto'], { done: true, best: 901 }, 'un tempo peggiore non cambia il migliore');
  const s3 = finishOperation(s2, 'binario-morto', 700);
  assert.deepEqual(s3['binario-morto'], { done: true, best: 700 });
  // tempo non valido: vinta, miglior tempo invariato
  for (const t of [null, undefined, 0, -3, NaN, 'abc', Infinity]) {
    assert.deepEqual(finishOperation(s3, 'binario-morto', t)['binario-morto'], { done: true, best: 700 }, `tempo ${t}`);
    assert.deepEqual(finishOperation(s0, 'ali-nere', t)['ali-nere'], { done: true, best: null }, `tempo ${t}, prima vittoria`);
  }
  // tempi brevissimi: almeno 1 secondo
  assert.deepEqual(finishOperation(s0, 'acque-nere', 0.2)['acque-nere'], { done: true, best: 1 });
  // id sconosciuto: stato normalizzato e invariato
  assert.deepEqual(finishOperation(s3, 'inventata', 100), s3);
  assert.deepEqual(finishOperation({ inventata: { done: true } }, 'inventata', 100), s0);
  // da uno stato rovinato
  assert.deepEqual(finishOperation('rotto', 'ali-nere', 1500)['ali-nere'], { done: true, best: 1500 });
  assert.deepEqual(Object.keys(finishOperation('rotto', 'ali-nere', 1500)), IDS);
});

/* ---------- regola delle parti, scudo, vita ---------- */

test('regola delle parti: ogni colpo va alla parte intera più vicina a chi spara e lo scafo non perde punti', () => {
  const undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.colosso, w = WEAPONS.CN75;
    const hp0 = b.hp;
    for (const p of b.parts) {
      // tiratore a 3 caselle dal boss, dalla parte di questa parte
      const dx = p.x, dy = p.y, d = Math.hypot(dx, dy) || 1;
      const u = shooterAt(b.x + dx / d * 3 * TILE, b.y + dy / d * 3 * TILE);
      const before = partHp(b);
      damage(b, 500, P, w, u.id);
      const lost = before.map((h, i) => h - b.parts[i].hp);
      assert.deepEqual(lost.map((v, i) => i === b.parts.indexOf(p) ? v > 0 : v === 0), b.parts.map(() => true), `colpo dal lato di ${p.id}: ${lost}`);
      near(lost[b.parts.indexOf(p)], damageAfterArmor(500, B.armor), 1e-9, `${p.id}: danno con la corazza del boss`);
      assert.equal(b.hp, hp0, 'lo scafo non perde punti');
      u.dead = true; idx.delete(u.id); S.ents = S.ents.filter(e => !e.dead);
    }
    // senza tiratore (atomica, src 0): la parte più vicina al centro del boss
    const center = b.parts.reduce((a, p) => Math.hypot(p.x, p.y) < Math.hypot(a.x, a.y) ? p : a);
    const h0 = center.hp;
    damage(b, 500, P, w, 0);
    assert.ok(center.hp < h0);
    assert.equal(b.hp, hp0);
  } finally { undo(); }
});

test('scudo e vita: shield = punti rimasti delle parti; distrutte le parti lo scafo è scoperto; bossLife', () => {
  const undo = op('ferro-sul-serra');
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.colosso;
    const partsMax = B.parts.reduce((a, p) => a + p.hp, 0);
    assert.deepEqual(bossLife(b), { hp: B.hp + partsMax, max: B.hp + partsMax, frac: 1 });
    assert.equal(b.shield, 1);
    // una parte a metà
    const u = shooterAt(b.x + b.parts[0].x * 4, b.y + b.parts[0].y * 4);
    b.parts[0].hp = b.parts[0].max / 2 + damageAfterArmor(1000, B.armor);
    damage(b, 1000, P, WEAPONS.CN75, u.id);
    step(0.05); // lo scudo si ricalcola a ogni passo
    near(b.shield, (partsMax - b.parts[0].max / 2) / partsMax, 1e-9, 'scudo');
    near(bossLife(b).hp, B.hp + partsMax - b.parts[0].max / 2, 1e-9, 'vita');
    // distruggo le parti una per una: evento part per ognuna, shield off dopo l'ultima
    for (const p of b.parts) {
      p.hp = 1;
      const s = shooterAt(b.x + p.x * 4, b.y + p.y * 4);
      damage(b, 1000, P, WEAPONS.CN75, s.id);
      assert.equal(p.dead, true, `${p.id} distrutta`);
      assert.equal(p.hp, 0);
    }
    const parts = ev.of('boss').filter(e => e.state === 'part');
    assert.deepEqual(parts.map(e => e.part), B.parts.map(p => p.id));
    for (const e of parts) assert.deepEqual([e.id, e.eid, typeof e.x, typeof e.kind], ['colosso', b.id, 'number', 'string']);
    const sh = ev.of('boss').filter(e => e.state === 'shield');
    assert.equal(sh.length, 1);
    assert.equal(sh[0].on, false);
    assert.equal(b.shield, 0);
    assert.equal(b.hp, B.hp, 'fin qui lo scafo è intero');
    near(bossLife(b).frac, B.hp / (B.hp + partsMax), 1e-9, 'la vita conta lo scafo e le parti intere');
    // ora i colpi vanno allo scafo
    damage(b, 1000, P, WEAPONS.CN75, u.id);
    near(B.hp - b.hp, damageAfterArmor(1000, B.armor), 1e-9, 'scafo scoperto');
    updateObjectiveNow();
    assert.ok(S.objective.text.includes('scafo scoperto'), S.objective.text);
  } finally { ev.stop(); undo(); }
});
// L'obiettivo si ricalcola ogni mezzo secondo: qualche passo basta.
function updateObjectiveNow() { run(0.6); }

test('obiettivo: progress = vita persa in percento (al massimo 99 finché il boss vive), parti rimaste nel testo', () => {
  const undo = op('binario-morto');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    setFrac(b, 0.995, false);
    b.parts[0].hp = 1; damage(b, 1e4, P, WEAPONS.CN75, 0);
    updateObjectiveNow();
    const L = bossLife(b);
    assert.equal(S.objective.progress, Math.min(99, Math.floor((1 - L.frac) * 100)));
    assert.ok(S.objective.text.includes(`parti rimaste ${b.parts.length - 1}/${b.parts.length}`), S.objective.text);
    // quasi distrutto: 99, non 100
    for (const p of b.parts) { p.dead = true; p.hp = 0; }
    b.hp = 1;
    updateObjectiveNow();
    assert.equal(S.objective.progress, 99);
    assert.equal(S.objective.done, false);
    assert.ok(S.objective.text.includes('1%'), S.objective.text);
  } finally { undo(); }
});

test('eventi del boss: intro al primo passo (con avviso), poi mai più; campi id, eid, state, phase, x, y', () => {
  for (const O of OPERATIONS) {
    const undo = op(O.id);
    const ev = recordEvents();
    try {
      const b = bossOf();
      step(0.05);
      const intro = ev.of('boss').filter(e => e.state === 'intro');
      assert.equal(intro.length, 1, `${O.id}: intro`);
      assert.deepEqual(Object.keys(intro[0]).sort(), ['eid', 'id', 'phase', 'state', 'x', 'y']);
      assert.deepEqual([intro[0].id, intro[0].eid, intro[0].phase], [O.boss, b.id, 1]);
      assert.ok(ev.of('toast').some(t => t.text.startsWith(BOSSES[O.boss].name)), `${O.id}: avviso di presentazione`);
      run(2);
      reload();
      run(1);
      assert.equal(ev.of('boss').filter(e => e.state === 'intro').length, 1, `${O.id}: niente seconda presentazione`);
    } finally { ev.stop(); undo(); }
  }
});

/* ---------- Colosso ---------- */

test('Colosso: fermo fino al risveglio (BOSSES.colosso.wake) o al primo colpo, poi avanza verso la base', () => {
  const B = BOSSES.colosso;
  let undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), x0 = b.x, y0 = b.y;
    run(20);
    assert.equal(b.awake, false);
    assert.deepEqual([b.x, b.y], [x0, y0], 'non si muove prima del risveglio');
    assert.equal(B.wake, 780);
    S.time = 779.5;
    run(0.3);
    assert.equal(b.awake, false);
    run(0.5);
    assert.equal(b.awake, true, 'sveglio a 780 s');
    const h = homeOf(P), d0 = Math.hypot(b.x - C(h.x), b.y - C(h.y));
    run(20);
    assert.ok(Math.hypot(b.x - C(h.x), b.y - C(h.y)) < d0 - 5 * TILE, 'avanza verso la base del giocatore');
  } finally { undo(); }
  undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    run(1);
    damage(b, 100, P, WEAPONS.CN75, 0);
    assert.equal(b.awake, true, 'si sveglia quando viene colpito');
  } finally { undo(); }
});

test('briefing coerenti con i dati: il Colosso si sveglia a 780 s («fra tredici minuti»), la Fortezza lancia ogni 150 s', () => {
  assert.equal(BOSSES.colosso.wake, 780);
  assert.ok(OPERATION_BY['ferro-sul-serra'].brief.includes('Fra tredici minuti'), OPERATION_BY['ferro-sul-serra'].brief);
  assert.ok(!OPERATION_BY['ferro-sul-serra'].brief.includes('nove minuti'));
  assert.equal(BOSSES.fortezza.nukeEvery, 150);
  assert.ok(OPERATION_BY['cuore-d-acciaio'].brief.includes('ogni due minuti e mezzo'), OPERATION_BY['cuore-d-acciaio'].brief);
  assert.equal(BOSSES.fortezza.nukeEvery, 2.5 * 60, '«due minuti e mezzo» = nukeEvery');
});

test('Colosso: sotto metà vita chiama 4 rinforzi; sotto un quinto accelera (velocità ×1,5, cadenza ×0,85)', () => {
  const undo = op('ferro-sul-serra');
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.colosso;
    run(1);
    const nE = units(E, u => !u.builder && !u.boss).length, made = S.stats.made[E];
    setFrac(b, 0.505);
    damage(b, 2000, P, WEAPONS.CN75, 0);
    assert.ok(bossLife(b).frac < 0.5 && bossLife(b).frac > 0.2);
    assert.equal(b.phase, 2);
    const ph = ev.of('boss').filter(e => e.state === 'phase');
    assert.deepEqual(ph.map(e => e.phase), [2]);
    assert.ok(ev.of('toast').some(t => t.text === B.phases[0].text));
    const fresh = units(E, u => !u.builder && !u.boss);
    assert.equal(fresh.length, nE + 4, 'quattro mezzi in più');
    assert.equal(S.stats.made[E], made + 4);
    const reinf = fresh.slice(-4);
    for (const u of reinf) {
      assert.equal(u.role, 'atk');
      assert.ok(Math.hypot(u.x - b.x, u.y - b.y) < 6 * TILE, 'accanto al boss');
      assert.ok(validDesign(u.d), 'progetti dell’IA, non quello del boss');
    }
    assert.deepEqual([b.speedK, b.rofK], [1, 1], 'non ancora arrabbiato');
    // sotto il 20%: accelera
    setFrac(b, 0.201);
    damage(b, 2000, P, WEAPONS.CN75, 0);
    assert.equal(b.phase, 3);
    assert.deepEqual([b.speedK, b.rofK], [1.5, 0.85]);
    assert.equal(units(E, u => !u.builder && !u.boss).length, nE + 4, 'niente altri rinforzi');
    // più in basso non succede altro
    damage(b, 2000, P, WEAPONS.CN75, 0);
    assert.equal(b.phase, 3);
    assert.deepEqual(ev.of('boss').filter(e => e.state === 'phase').map(e => e.phase), [2, 3]);
  } finally { ev.stop(); undo(); }
});

test('Colosso: un colpo solo che lo porta sotto il 20% fa scattare tutte e due le fasi, in ordine', () => {
  const undo = op('ferro-sul-serra');
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    const nE = units(E, u => !u.builder && !u.boss).length;
    setFrac(b, 0.6);
    b.hp -= bossLife(b).max * 0.45; // senza colpo: le fasi scattano al colpo dopo
    damage(b, 100, P, WEAPONS.CN75, 0);
    assert.deepEqual(ev.of('boss').filter(e => e.state === 'phase').map(e => e.phase), [2, 3]);
    assert.equal(units(E, u => !u.builder && !u.boss).length, nE + 4);
    assert.deepEqual([b.speedK, b.rofK], [1.5, 0.85]);
  } finally { ev.stop(); undo(); }
});

test('Colosso: i rinforzi rispettano il limite di mezzi UNIT_CAP', () => {
  const undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    const free = UNIT_CAP - units(E).length;
    for (let i = 0; i < free - 2; i++) makeUnit(E, TANK, C(60), C(60));
    setFrac(b, 0.51);
    damage(b, 5000, P, WEAPONS.CN75, 0);
    assert.equal(b.phase, 2);
    assert.ok(units(E).length <= UNIT_CAP, `${units(E).length} mezzi`);
  } finally { undo(); }
});

/* ---------- Treno ---------- */

test('Treno: locomotiva e vagoni sulla ferrovia, a distanza fissa; corre avanti e indietro con la sosta ai capolinea', () => {
  const undo = op('binario-morto');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.treno;
    assert.ok(railLength() > 0);
    const check = msg => {
      assert.ok(railDist(b.x, b.y) < 0.5, `${msg}: locomotiva sul binario`);
      let k = 0;
      for (const p of b.parts) {
        if (p.dead) continue;
        k++;
        const x = b.x + p.x, y = b.y + p.y;
        assert.ok(railDist(x, y) < 0.5, `${msg}: ${p.id} sul binario`);
        near(railNearest(x, y), b.s - k * B.gap, 0.5, `${msg}: ${p.id} a ${k} vagoni dalla locomotiva`);
      }
    };
    step(0.05);
    check('partenza');
    const s0 = b.s;
    run(5);
    check('in corsa');
    assert.ok(Math.abs(b.s - s0) > 3 * B.speed, `si muove (${s0} → ${b.s})`);
    // al capolinea in fondo: si ferma B.wait secondi e torna indietro
    const L = railLength(), hi = L - 0.6 * B.gap;
    b.s = hi - 1; b.dir = 1; b.wait = 0;
    step(0.05);
    assert.equal(b.dir, -1);
    near(b.s, hi, 1e-9, 'fermo al capolinea');
    run(B.wait - 0.3);
    near(b.s, hi, 1e-9, 'sosta');
    run(1);
    assert.ok(b.s < hi - 10, 'riparte all’indietro');
    check('ritorno');
    // al capolinea in cima (lo spazio per i vagoni resta sul binario)
    const lo = (b.parts.length + 0.6) * B.gap;
    b.s = lo + 1; b.dir = -1; b.wait = 0;
    step(0.05);
    assert.equal(b.dir, 1);
    near(b.s, lo, 1e-9, 'capolinea in cima');
    check('in cima');
  } finally { undo(); }
});

test('Treno: i vagoni distrutti si staccano e restano fermi; il treno si accorcia; la locomotiva per ultima', () => {
  const undo = op('binario-morto');
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.treno;
    step(0.05);
    const hp0 = b.hp;
    // un tiratore attaccato alla locomotiva colpisce comunque un vagone (il più vicino), mai la locomotiva
    const u = shooterAt(b.x, b.y);
    damage(b, 1000, P, WEAPONS.CN75, u.id);
    assert.equal(b.hp, hp0, 'la locomotiva non perde punti finché c’è un vagone');
    assert.ok(b.parts[0].hp < b.parts[0].max, 'colpito il primo vagone');
    // stacco il terzo vagone
    const p3 = b.parts[2], x3 = b.x + p3.x, y3 = b.y + p3.y;
    p3.hp = 1;
    damage(b, 1000, P, WEAPONS.CN75, shooterAt(x3, y3).id);
    assert.equal(p3.dead, true);
    assert.deepEqual([p3.wx, p3.wy], [x3, y3], 'si ferma dove è stato distrutto');
    assert.ok(ev.of('toast').some(t => t.text.includes('si stacca')));
    run(6);
    near(b.x + p3.x, x3, 1e-6, 'il vagone staccato resta fermo (x)');
    near(b.y + p3.y, y3, 1e-6, 'il vagone staccato resta fermo (y)');
    // gli altri seguono la locomotiva senza il buco
    let k = 0;
    for (const p of b.parts) { if (p.dead) continue; k++; near(railNearest(b.x + p.x, b.y + p.y), b.s - k * B.gap, 0.5, `${p.id} al posto ${k}`); }
    assert.equal(k, 4);
    // tutti i vagoni giù: ora la locomotiva prende i colpi
    for (const p of b.parts) if (!p.dead) { p.hp = 1; damage(b, 1000, P, WEAPONS.CN75, shooterAt(b.x + p.x, b.y + p.y).id); }
    assert.ok(b.parts.every(p => p.dead));
    assert.equal(b.hp, hp0);
    assert.equal(b.shield, 0);
    damage(b, 1000, P, WEAPONS.CN75, u.id);
    near(hp0 - b.hp, damageAfterArmor(1000, B.armor), 1e-9, 'locomotiva scoperta');
    // da sola continua a correre sul binario
    const s0 = b.s;
    run(6);
    assert.ok(b.s !== s0 && railDist(b.x, b.y) < 0.5);
  } finally { ev.stop(); undo(); }
});

test('Treno: sotto metà vita apre le valvole (velocità ×1,5)', () => {
  const undo = op('binario-morto');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    setFrac(b, 0.51);
    damage(b, 5000, P, WEAPONS.CN75, 0);
    assert.equal(b.phase, 2);
    assert.deepEqual([b.speedK, b.rofK], [1.5, 0.8]);
  } finally { undo(); }
});

test('Treno: sulla ferrovia non si costruisce, ma solo nell’operazione (in schermaglia su Latina sì); dopo il caricamento pure', () => {
  newGame('normale', 1, { operation: 'binario-morto' });
  assert.ok(railMask, 'maschera della ferrovia nell’operazione');
  const tiles = [];
  for (let i = 0; i < N; i++) if (railMask[i]) tiles.push([i % MW, (i / MW) | 0]);
  assert.ok(tiles.length >= 20, `${tiles.length} caselle di ferrovia`);
  for (const [x, y] of tiles) assert.equal(canPlace(E, 'tower', x, y), false, `torre sulla ferrovia in ${x},${y}`);
  reload();
  assert.ok(railMask);
  for (const [x, y] of tiles) assert.equal(canPlace(E, 'tower', x, y), false, `dopo il caricamento, ${x},${y}`);
  newGame('normale', 1, { map: 'latina' });
  assert.equal(railMask, null, 'in schermaglia niente maschera');
  assert.ok(railLength() > 0, 'il tracciato c’è comunque');
  const ok = tiles.filter(([x, y]) => canPlace(E, 'tower', x, y));
  assert.ok(ok.length >= tiles.length / 2, `in schermaglia si costruisce sulla ferrovia (${ok.length}/${tiles.length})`);
  // le mappe generate non hanno la ferrovia
  newGame('normale', 1, { operation: 'ferro-sul-serra' });
  assert.equal(railMask, null);
  assert.equal(railLength(), 0);
  assert.equal(railTrack(), null);
  assert.equal(railAt(10), null);
});

/* ---------- Leviatano ---------- */

test('Leviatano: parte e resta nell’acqua profonda del lago', () => {
  const undo = op('acque-nere', 3);
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    assert.ok(deepAtPx(b.x, b.y), 'parte in acqua profonda');
    const x0 = b.x, y0 = b.y;
    let moved = 0;
    for (let i = 0; i < 60 / 0.05; i++) {
      step(0.05);
      assert.equal(terr[Math.floor(b.x / TILE) + Math.floor(b.y / TILE) * MW], WATER, `in acqua a ${S.time.toFixed(2)} s`);
      moved = Math.max(moved, Math.hypot(b.x - x0, b.y - y0));
    }
    assert.ok(moved > 3 * TILE, `gira nel lago (${moved.toFixed(0)} px)`);
    assert.ok(deepAtPx(b.x, b.y), 'ancora in acqua profonda');
  } finally { undo(); }
});

test('Leviatano: lo colpiscono solo armi con gittata ≥ 7, aerei e hovercraft', () => {
  const undo = op('acque-nere');
  try {
    S.timers.ai = 1e9;
    step(0.05);
    const b = bossOf(), x = b.x + 5 * TILE, y = b.y;
    const tank = makeUnit(P, TANK, x, y), hw = makeUnit(P, HW, x, y), hover = makeUnit(P, HOVER, x, y), air = makeUnit(P, AIR_MG, x, y);
    const mg = makeUnit(P, L_MG, x, y), tower = makeStruct('tower', P, 2, 2, true);
    assert.equal(WEAPONS.CN75.range < BOSS_RULES.far, true);
    assert.equal(canHit(WEAPONS.CN75, b, tank), false, 'cannone da terra');
    assert.equal(canHit(WEAPONS.MG, b, mg), false, 'mitragliatrice da terra');
    assert.equal(canHit(weaponOf(tower), b, tower), false, 'torre');
    assert.equal(canHit(HERO_W, b, units(P, u => u.hero)[0]), false, 'la Macchina di Villo (gittata 6)');
    assert.equal(canHit(WEAPONS.HW, b, hw), true, 'obice (gittata 13)');
    assert.equal(canHit(WEAPONS.AT, b, tank), true, 'controcarro (gittata 7,5)');
    assert.equal(canHit(WEAPONS.RK, b, hover), true, 'hovercraft');
    assert.equal(canHit(WEAPONS.MG, b, air), true, 'aereo');
    assert.equal(canHit(WEAPONS.CN75, b), false, 'senza chi spara valgono solo le regole dell’arma');
    assert.equal(canHit(TOWER_AA, b, tower), false, 'la contraerea pura non tira a terra');
    // i colpi di chi non lo raggiunge non fanno nulla
    const l0 = life(b);
    damage(b, 1000, P, WEAPONS.CN75, tank.id);
    damage(b, 1000, P, WEAPONS.MG, mg.id);
    damage(b, 1000, P, HERO_W, units(P, u => u.hero)[0].id);
    assert.equal(life(b), l0);
    assert.equal(b.awake, true, 'il Leviatano non aspetta il risveglio (sveglio dal primo passo)');
    damage(b, 1000, P, WEAPONS.RK, hover.id);
    assert.ok(life(b) < l0, 'l’hovercraft lo colpisce');
    const l1 = life(b);
    damage(b, 1000, P, WEAPONS.HW, hw.id);
    assert.ok(life(b) < l1, 'l’obice lo colpisce');
    // cmdAttack non manda chi non lo raggiunge
    tank.order = { t: 'idle' }; hover.order = { t: 'idle' };
    cmdAttack([tank, hover], b);
    assert.equal(tank.order.t, 'idle');
    assert.equal(hover.order.t, 'attack');
  } finally { undo(); }
});

test('Leviatano: sotto metà si immerge per 10 s (nessuno lo colpisce) e riemerge ad almeno 10 caselle', () => {
  for (const seed of [1, 2, 3]) {
    const undo = op('acque-nere', seed);
    const ev = recordEvents();
    try {
      S.timers.ai = 1e9;
      const b = bossOf(), B = BOSSES.leviatano;
      run(2);
      const hw = makeUnit(P, HW, b.x + 6 * TILE, b.y), hover = makeUnit(P, HOVER, b.x + 3 * TILE, b.y);
      setFrac(b, 0.505);
      damage(b, 2000, P, WEAPONS.HW, hw.id);
      assert.equal(b.phase, 2);
      assert.equal(b.sub, true, 'immerso');
      const x0 = b.x, y0 = b.y, t0 = S.time;
      const on = ev.of('boss').filter(e => e.state === 'shield');
      assert.deepEqual(on.map(e => [e.on, e.dive]), [[true, true]]);
      assert.ok(ev.of('toast').some(t => t.text === B.phases[0].text));
      // immerso: nessuno lo può colpire né danneggiare
      for (const [w, by] of [[WEAPONS.HW, hw], [WEAPONS.RK, hover], [WEAPONS.MG, null]]) assert.equal(canHit(w, b, by), false);
      const l0 = life(b);
      damage(b, 5000, P, WEAPONS.HW, hw.id);
      damage(b, 5000, P, WEAPONS.RK, hover.id);
      assert.equal(life(b), l0);
      run(B.phases[0].time - 0.3);
      assert.equal(b.sub, true, 'ancora sotto');
      assert.deepEqual([b.x, b.y], [x0, y0], 'sott’acqua non si muove');
      run(0.6);
      assert.equal(b.sub, false, `riemerso dopo ${(S.time - t0).toFixed(2)} s`);
      assert.ok(S.time - t0 >= B.phases[0].time - 1e-9);
      assert.ok(Math.hypot(b.x - x0, b.y - y0) >= 10 * TILE, `riemerge lontano (${(Math.hypot(b.x - x0, b.y - y0) / TILE).toFixed(1)} caselle)`);
      assert.ok(deepAtPx(b.x, b.y), 'in acqua profonda');
      const off = ev.of('boss').filter(e => e.state === 'shield');
      assert.deepEqual(off.map(e => [e.on, e.dive]), [[true, true], [false, true]]);
      assert.ok(ev.of('toast').some(t => t.text.includes('riemerge nel settore')));
      assert.equal(canHit(WEAPONS.HW, b, hw), true, 'di nuovo bersaglio');
    } finally { ev.stop(); undo(); }
  }
});

test('Leviatano: immerso non spara', () => {
  const undo = op('acque-nere', 5);
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    // un bersaglio del giocatore a tiro delle batterie, su una riva o in acqua
    const f = nearestFree(Math.floor(b.x / TILE) + 5, Math.floor(b.y / TILE), true, 6);
    const t = makeUnit(P, HOVER, C(f[0]), C(f[1])); t.hp = t.max = 1e7;
    b.sub = true; b.diveEnd = S.time + 8;
    const h0 = t.hp;
    run(7);
    assert.equal(t.hp, h0, 'nessun colpo dal boss immerso');
    run(6);
    assert.equal(b.sub, false);
    // riemerge lontano: il bersaglio lo raggiunge
    const g = nearestFree(Math.floor(b.x / TILE) + 5, Math.floor(b.y / TILE), true, 6);
    t.x = C(g[0]); t.y = C(g[1]); t.gx = t.x; t.gy = t.y;
    run(10);
    assert.ok(t.hp < h0, 'riemerso torna a sparare');
  } finally { undo(); }
});

/* ---------- Fortezza ---------- */

test('Fortezza: ferma, occupa 4×4 caselle; tre generatori fanno da scudo; caselle libere quando è distrutta', () => {
  const undo = op('cuore-d-acciaio');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.fortezza;
    assert.equal(b.fixed, true);
    assert.deepEqual([b.w, b.h], B.size);
    const cells = [];
    for (let y = b.ty; y < b.ty + b.h; y++) for (let x = b.tx; x < b.tx + b.w; x++) cells.push(x + y * MW);
    for (const i of cells) assert.equal(occ[i], b.id);
    assert.equal(canPlace(P, 'tower', b.tx + 1, b.ty + 1), false);
    const x0 = b.x, y0 = b.y;
    run(20);
    assert.deepEqual([b.x, b.y], [x0, y0], 'non si muove');
    assert.deepEqual(b.parts.map(p => p.kind), ['generatore', 'generatore', 'generatore']);
    // ogni generatore protegge lo scafo finché ce n'è uno
    const hp0 = b.hp;
    for (const p of b.parts) {
      p.hp = 1;
      damage(b, 1000, P, WEAPONS.CN75, shooterAt(b.x + p.x * 1.5, b.y + p.y * 1.5).id);
      assert.equal(p.dead, true);
      assert.equal(b.hp, hp0);
    }
    assert.equal(b.shield, 0);
    damage(b, 1000, P, WEAPONS.CN75, 0);
    assert.ok(b.hp < hp0, 'scudo giù: lo scafo prende i colpi');
    finish(b);
    for (const i of cells) assert.equal(occ[i], 0, 'caselle di nuovo libere');
  } finally { undo(); }
});

test('Fortezza: primo bombardiere atomico a 300 s, poi ogni 150 s; non ne lancia un altro finché il primo vola', () => {
  const undo = op('cuore-d-acciaio');
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.fortezza;
    assert.equal(b.nextNuke, B.nukeFirst);
    const bombers = () => units(E, u => u.bomber && u.bossNuke);
    S.time = B.nukeFirst - 0.5;
    run(0.4);
    assert.equal(bombers().length, 0, 'niente prima dei 300 s');
    run(0.2);
    assert.equal(bombers().length, 1, 'decolla a 300 s');
    const bm = bombers()[0];
    assert.equal(b.bomberId, bm.id);
    assert.equal(bm.order.t, 'nuke', 'vola verso il giocatore');
    near(b.nextNuke, B.nukeFirst + B.nukeEvery, 0.1, 'il prossimo fra 150 s');
    const launch = ev.of('nuke').filter(e => e.state === 'launch');
    assert.equal(launch.length, 1);
    assert.deepEqual([launch[0].owner, launch[0].id], [E, bm.id]);
    assert.ok(ev.of('toast').some(t => t.text.startsWith('Allarme: un bombardiere atomico nemico')));
    // se il bombardiere è ancora in volo al turno dopo, salta il turno
    bm.hp = bm.max = 1e9;
    S.time = b.nextNuke - 0.1;
    run(0.3);
    assert.equal(bombers().length, 1, 'un bombardiere per volta');
    near(b.nextNuke, B.nukeFirst + 2 * B.nukeEvery, 0.5, 'turno saltato');
    // abbattuto il bombardiere, al turno dopo ne decolla un altro
    kill(bm, P);
    S.time = b.nextNuke - 0.1;
    run(0.3);
    assert.equal(bombers().length, 1, 'nuovo bombardiere');
    assert.notEqual(bombers()[0].id, bm.id);
  } finally { ev.stop(); undo(); }
});

test('Fortezza: sotto il 35% spara a raffica e lancia ogni 90 s', () => {
  const undo = op('cuore-d-acciaio');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.fortezza;
    setFrac(b, 0.36);
    damage(b, 5000, P, WEAPONS.CN75, 0);
    assert.equal(b.phase, 2);
    assert.deepEqual([b.rofK, b.nukeK], [0.7, 0.6]);
    S.time = b.nextNuke - 0.1;
    run(0.3);
    const t0 = S.time;
    assert.equal(units(E, u => u.bossNuke).length, 1);
    near(b.nextNuke - t0, B.nukeEvery * 0.6, 0.3, 'ogni 90 s');
    assert.equal(Math.round(B.nukeEvery * 0.6), 90);
  } finally { undo(); }
});

test('Fortezza: il bombardiere sgancia sul giocatore e la bomba esplode', () => {
  const undo = op('cuore-d-acciaio', 9);
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    // niente difese del giocatore (torri contraeree, torrette e mezzi): il bombardiere deve arrivare
    // (la Macchina di Villo, con aa, resta ma non spara: distrutta tornerebbe accanto al comando)
    for (const e of [...S.ents]) if (!e.dead && e.owner === P && (e.type === 'aatower' || e.type === 'tower' || (e.kind === 'unit' && !e.builder && !e.hero))) kill(e, E, 0, true);
    units(P, u => u.hero)[0].cd = 1e9;
    const b = bossOf();
    S.time = BOSSES.fortezza.nukeFirst - 0.05;
    const ok = run(240, 0.05, () => ev.of('nuke').some(e => e.state === 'boom'));
    assert.ok(ok, 'la bomba esplode');
    const drop = ev.of('nuke').find(e => e.state === 'drop');
    assert.equal(drop.owner, E);
    const h = homeOf(P);
    assert.ok(Math.hypot(drop.x - C(h.x), drop.y - C(h.y)) < 15 * TILE, 'sulla base del giocatore');
    assert.ok(!b.dead);
  } finally { ev.stop(); undo(); }
});

/* ---------- Avvoltoio ---------- */

test('Avvoltoio: in volo; lo colpiscono armi con aa, aerei e la Macchina di Villo, con il fattore giusto', () => {
  const undo = op('ali-nere');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.avvoltoio, x = b.x + 4 * TILE, y = b.y;
    assert.equal(b.air, true);
    const tank = makeUnit(P, TANK, x, y), aa = makeUnit(P, M_AA, x, y), mg = makeUnit(P, L_MG, x, y);
    const airMg = makeUnit(P, AIR_MG, x, y), airCn = makeUnit(P, AIR_CN, x, y), hero = units(P, u => u.hero)[0];
    const hover = makeUnit(P, HOVER, x, y), hw = makeUnit(P, HW, x, y);
    const aat = makeStruct('aatower', P, 2, 2, true), mgt = makeStruct('tower', P, 5, 2, true), bunk = makeStruct('bunker', P, 8, 2, true);
    assert.equal(canHit(WEAPONS.CN75, b, tank), false, 'cannone');
    assert.equal(canHit(WEAPONS.HW, b, hw), false, 'obice');
    assert.equal(canHit(WEAPONS.RK, b, hover), true, 'razzi (aa)');
    assert.equal(canHit(WEAPONS.AA, b, aa), true, 'contraerea');
    assert.equal(canHit(WEAPONS.MG, b, mg), true, 'mitragliatrice (aa)');
    assert.equal(canHit(WEAPONS.CN75, b, airCn), true, 'aereo con un’arma senza aa');
    assert.equal(canHit(HERO_W, b, hero), true, 'Macchina di Villo');
    assert.equal(canHit(TOWER_AA, b, aat), true, 'torre contraerea');
    assert.equal(canHit(TOWER_MG, b, mgt), true, 'torretta a mitragliatrice');
    assert.equal(canHit(BUNKER_W, b, bunk), false, 'bunker');
    // danni: chi non lo raggiunge non fa nulla; gli altri con il fattore aa (0,6 per un'arma senza aa da un aereo)
    const p = b.parts[0];
    const hitP = (w, by) => { const h0 = p.hp; p.hp = p.max; damage(b, 100, P, w, by.id); const d = p.max - p.hp; p.hp = h0; return d; };
    // tutti i tiratori allo stesso punto: il colpo va sempre alla stessa parte
    for (const u of [tank, aa, mg, airMg, airCn, hero, hw]) { u.x = b.x + p.x * 5; u.y = b.y + p.y * 5; }
    assert.equal(hitP(WEAPONS.CN75, tank), 0);
    assert.equal(hitP(WEAPONS.HW, hw), 0);
    near(hitP(WEAPONS.AA, aa), damageAfterArmor(100 * 1.3, B.armor), 1e-9, 'contraerea ×1,3');
    near(hitP(WEAPONS.MG, mg), damageAfterArmor(100 * 0.5, B.armor), 1e-9, 'mitragliatrice ×0,5');
    near(hitP(WEAPONS.MG, airMg), damageAfterArmor(100 * 0.5, B.armor), 1e-9, 'aereo con mitragliatrice ×0,5');
    near(hitP(WEAPONS.CN75, airCn), damageAfterArmor(100 * BOSS_RULES.air, B.armor), 1e-9, 'aereo con cannone ×0,6');
    near(hitP(HERO_W, hero), damageAfterArmor(100 / HERO_POWER, B.armor), 1e-9, 'Villo ÷100');
    // cmdAttack non manda chi non lo colpisce
    for (const u of [tank, aa]) u.order = { t: 'idle' };
    cmdAttack([tank, aa], b);
    assert.deepEqual([tank.order.t, aa.order.t], ['idle', 'attack']);
    // le esplosioni ad area senza aa (mortaio) non lo toccano
    const l0 = life(b);
    damage(b, 0, P, WEAPONS.MO, 0);
    assert.equal(life(b), l0);
  } finally { undo(); }
});

test('Avvoltoio: fermo fino al risveglio o al primo colpo, poi va sulla base e bombarda a tappeto ogni 20 s', () => {
  const undo = op('ali-nere', 4);
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.avvoltoio, K = B.bomb;
    const x0 = b.x, y0 = b.y;
    run(10);
    assert.equal(b.awake, false);
    assert.deepEqual([b.x, b.y], [x0, y0]);
    damage(b, 100, P, WEAPONS.AA, 0);
    assert.equal(b.awake, true);
    // tutto il giocatore indistruttibile: contiamo solo le bombe
    for (const e of S.ents) if (e.owner === P) e.hp = e.max = 1e9;
    const carpets = [];
    let prev = 0;
    for (let i = 0; i < 160 / 0.05; i++) {
      step(0.05);
      if (b.drops.length > prev && prev === 0) {
        carpets.push(S.time);
        assert.equal(b.drops.length, K.n, 'sei bombe in fila');
        // in fila lungo la rotta, a K.step pixel l'una dall'altra, una ogni K.gap secondi dopo K.delay
        for (let j = 1; j < K.n; j++) {
          near(Math.hypot(b.drops[j].x - b.drops[j - 1].x, b.drops[j].y - b.drops[j - 1].y), K.step, 1e-6, 'passo delle bombe');
          near(b.drops[j].t - b.drops[j - 1].t, K.gap, 1e-9, 'intervallo delle bombe');
        }
        near(b.drops[0].t - S.time, K.delay, 1e-9, 'prima bomba');
        near(b.nextBomb - S.time, K.every, 1e-9, 'prossimo tappeto fra 20 s');
      }
      prev = b.drops.length;
    }
    assert.ok(carpets.length >= 3, `tappeti: ${carpets.map(t => t.toFixed(1))}`);
    for (let j = 1; j < carpets.length; j++) assert.ok(carpets[j] - carpets[j - 1] >= K.every - 1e-6, `almeno 20 s tra i tappeti: ${carpets.map(t => t.toFixed(1))}`);
    assert.ok(ev.of('toast').some(t => t.text.includes('bombarda a tappeto')));
    // le bombe esplodono (fx boom), e il tappeto colpisce il giocatore
    const booms = ev.of('fx').filter(e => e.k === 'boom' && e.bomb);
    assert.ok(booms.length >= K.n * (carpets.length - 1), `${booms.length} bombe esplose`);
    const hit = S.ents.filter(e => e.owner === P && e.hp < e.max);
    assert.ok(hit.length > 0, 'qualcosa del giocatore è stato colpito');
  } finally { ev.stop(); undo(); }
});

test('Avvoltoio: ogni motore distrutto toglie un quarto della velocità', () => {
  const undo = sandbox();
  try {
    sandboxSet({ enemyMode: 'attack', baseGod: true });
    const id = sandboxSpawn(E, { boss: 'avvoltoio' }, C(56), C(56))[0];
    const b = S.ents.find(e => e.id === id), B = BOSSES.avvoltoio;
    const speedNow = () => {
      // velocità di crociera: punta la meta e misura lo spostamento in un passo
      b.x = C(56); b.y = C(56); b.drops = [];
      run(3);
      const x = b.x, y = b.y;
      step(0.05);
      return Math.hypot(b.x - x, b.y - y) / 0.05;
    };
    const v0 = speedNow();
    near(v0, B.speed, 0.5, 'piena velocità');
    const motors = b.parts.filter(p => p.kind === 'motore');
    assert.equal(motors.length, 2);
    motors[0].dead = true; motors[0].hp = 0;
    near(speedNow(), B.speed * 0.75, 0.5, 'un motore in meno');
    motors[1].dead = true; motors[1].hp = 0;
    near(speedNow(), B.speed * 0.5, 0.5, 'due motori in meno');
  } finally { undo(); }
});

test('Avvoltoio: sotto metà più rabbioso; sotto un quarto sgancia l’atomica sull’esercito, e lui ne è immune', () => {
  const undo = op('ali-nere', 6);
  const ev = recordEvents();
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.avvoltoio;
    run(1);
    // un gruppo di mezzi a terra a 8 caselle dal boss, e la Macchina di Villo sotto il boss (non è il bersaglio)
    const gx = b.x - 8 * TILE, gy = b.y;
    // (mezzi di riparazione: non sparano, così l'unico danno al boss sarebbe quello della bomba)
    const army = [0, 1, 2, 3].map(i => { const u = makeUnit(P, M_RP, gx + (i % 2) * 20, gy + (i >> 1) * 20); u.hp = u.max = 1e7; return u; });
    const hero = units(P, u => u.hero)[0];
    hero.x = b.x; hero.y = b.y;
    for (const u of units(P)) u.cd = 1e9;
    setFrac(b, 0.51);
    damage(b, 3000, P, WEAPONS.AA, 0);
    assert.equal(b.phase, 2);
    assert.deepEqual([b.speedK, b.rofK], [1.3, 0.75]);
    assert.equal(S.nukes.length, 0, 'niente atomica a metà');
    setFrac(b, 0.255);
    damage(b, 3000, P, WEAPONS.AA, 0);
    assert.equal(b.phase, 3);
    assert.equal(S.nukes.length, 1, 'atomica sganciata');
    const n = S.nukes[0];
    assert.deepEqual([n.state, n.owner, n.bomber], ['fall', E, b.id]);
    assert.ok(army.some(u => Math.hypot(u.x - n.x, u.y - n.y) < 1), 'sul mezzo dell’esercito, non sulla Macchina di Villo');
    assert.ok(ev.of('nuke').some(e => e.state === 'drop' && e.owner === E));
    assert.ok(ev.of('toast').some(t => t.text === B.phases[1].text));
    // il boss vola sopra l'esplosione e non si fa nulla
    b.x = n.x; b.y = n.y;
    const l0 = life(b), a0 = army.map(u => u.hp);
    const ok = run(NUKE.fall + 1, 0.05, () => S.nukes.some(z => z.state === 'zone'));
    assert.ok(ok, 'esplode');
    assert.equal(life(b), l0, 'immune alla sua bomba');
    assert.ok(army.some((u, i) => u.hp < a0[i]), 'l’esercito sì');
    // il gruppo d'attacco ha l'atomica una sola volta
    damage(b, 3000, P, WEAPONS.AA, 0);
    assert.equal(S.nukes.filter(z => z.state === 'fall').length, 0);
  } finally { ev.stop(); undo(); }
});

test('Avvoltoio: sotto un quarto senza esercito vicino sgancia l’atomica dove si trova', () => {
  const undo = op('ali-nere');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    setFrac(b, 0.255);
    damage(b, 3000, P, WEAPONS.AA, 0);
    assert.equal(b.phase, 3, 'due fasi in un colpo: rabbia e atomica');
    assert.equal(S.nukes.length, 1);
    near(S.nukes[0].x, b.x, 1e-9, 'sul boss (x)');
    near(S.nukes[0].y, b.y, 1e-9, 'sul boss (y)');
  } finally { undo(); }
});

/* ---------- Macchina di Villo e atomica contro i boss ---------- */

test('BOSS_RULES: Villo fa ai boss il danno ÷100 e ne riceve ×100; gli altri colpi alla Macchina restano normali', () => {
  const undo = op('ferro-sul-serra');
  try {
    S.timers.ai = 1e9;
    const b = bossOf(), B = BOSSES.colosso, hero = units(P, u => u.hero)[0];
    hero.x = b.x + b.parts[0].x * 4; hero.y = b.y + b.parts[0].y * 4;
    const h0 = b.parts[0].hp;
    damage(b, 2800, P, HERO_W, hero.id);
    near(h0 - b.parts[0].hp, damageAfterArmor(28, B.armor), 1e-9, 'danno di Villo al boss');
    // anche con un'arma qualsiasi sparata da Villo (by.hero)
    const h1 = b.parts[0].hp;
    damage(b, 2800, P, WEAPONS.CN75, hero.id);
    near(h1 - b.parts[0].hp, damageAfterArmor(28, B.armor), 1e-9, 'colpo di Villo con un’altra arma');
    // il boss a Villo: ×100
    const w = BOSSES.colosso.parts[0].w;
    hero.hp = hero.max = 1e9;
    const v0 = hero.hp;
    damage(hero, 50, E, w, b.id);
    near(v0 - hero.hp, hitDamage(hero, 50 * HERO_POWER, w), 1e-6, 'il boss colpisce Villo ×100');
    // un mezzo nemico qualunque: danno normale
    const foe = makeUnit(E, TANK, b.x, b.y + 6 * TILE);
    const v1 = hero.hp;
    damage(hero, 50, E, WEAPONS.CN75, foe.id);
    near(v1 - hero.hp, hitDamage(hero, 50, WEAPONS.CN75), 1e-9, 'colpo normale');
    // un altro mezzo del giocatore colpito dal boss: danno normale
    const ally = makeUnit(P, TANK, hero.x, hero.y); ally.hp = ally.max = 1e6;
    damage(ally, 50, E, w, b.id);
    near(1e6 - ally.hp, hitDamage(ally, 50, w), 1e-9, 'gli altri mezzi senza ×100');
  } finally { undo(); }
});

test('BOSS_RULES: l’atomica fa ai boss il 25% (sulle parti) e la radiazione non li tocca', () => {
  const undo = sandbox();
  try {
    sandboxSet({ enemyMode: 'hold' });
    const id = sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24))[0];
    const b = S.ents.find(e => e.id === id), B = BOSSES.colosso;
    const x = b.x + 2 * TILE, y = b.y;
    const d = edist({ x, y }, b), R = NUKE.radius * TILE;
    const l0 = life(b), hp0 = b.hp;
    S.nukes.push({ state: 'fall', owner: P, x, y, t: S.time + 0.1, r: NUKE.radius, bomber: 0 });
    assert.ok(run(2, 0.05, () => S.nukes.some(n => n.state === 'zone')), 'esplode');
    near(l0 - life(b), damageAfterArmor(NUKE.dmg * (1 - d / R) * BOSS_RULES.nuke, B.armor), 1e-6, 'un quarto del danno, poi la corazza');
    assert.equal(b.hp, hp0, 'sulle parti: lo scafo non perde punti');
    assert.ok(b.parts.some(p => p.hp < p.max));
    // il boss è nella zona radioattiva: niente danni
    assert.ok(Math.hypot(b.x - x, b.y - y) < NUKE.fallout.r * TILE);
    const l1 = life(b);
    run(10);
    assert.equal(life(b), l1, 'la radiazione non tocca i boss');
    // la parte scoperta nemmeno: scafo nudo nella zona
    for (const p of b.parts) { p.dead = true; p.hp = 0; }
    const h1 = b.hp;
    run(5);
    assert.equal(b.hp, h1);
  } finally { undo(); }
});

/* ---------- regole generali sui boss ---------- */

test('boss: niente esperienza, niente riparazioni, niente produzione del progetto, non fa parte dell’esercito dell’IA', () => {
  const undo = op('ferro-sul-serra');
  try {
    const b = bossOf();
    gainXp(b, 1e6);
    assert.deepEqual([b.xp, b.rank], [0, 0]);
    // un deposito e un mezzo di riparazione accanto non lo curano
    const p = b.parts[0];
    p.hp = p.max / 2; b.hp = b.max / 2;
    makeStruct('depot', E, Math.floor(b.x / TILE) + 2, Math.floor(b.y / TILE) + 2, true);
    makeUnit(E, M_RP, b.x + TILE, b.y);
    run(5);
    assert.equal(b.hp, b.max / 2);
    assert.equal(p.hp, p.max / 2);
    // la fabbrica rifiuta il progetto del boss
    const fac = structs(E, 'factory')[0];
    assert.equal(enqueue(fac, { c: BOSS_DESIGN.c, p: 'T', w: BOSS_DESIGN.w }, E), false);
    // l'IA non lo manda all'attacco con le ondate: resta senza ordini (ha il suo comportamento)
    run(60);
    assert.equal(b.order.t, 'idle');
    assert.equal(b.role, 'boss');
  } finally { undo(); }
});

test('boss: i colpi del suo stesso lato non gli fanno nulla', () => {
  const undo = op('ferro-sul-serra');
  try {
    const b = bossOf(), l0 = life(b);
    damage(b, 1e4, E, WEAPONS.CN75, 0);
    assert.equal(life(b), l0);
    assert.equal(b.awake, false);
  } finally { undo(); }
});

/* ---------- poligono ---------- */

test('poligono: sandboxSpawn({ boss }) solo per il Direttorio, nel posto valido per quel boss; il Treno no', () => {
  const undo = sandbox();
  try {
    assert.equal(sandboxSpawn(P, { boss: 'colosso' }, C(30), C(24)), null, 'non per il giocatore');
    assert.equal(sandboxSpawn(E, { boss: 'inventato' }, C(30), C(24)), null);
    assert.equal(sandboxSpawn(E, { boss: '__proto__' }, C(30), C(24)), null);
    assert.equal(sandboxSpawn(E, { boss: 'toString' }, C(30), C(24)), null);
    assert.equal(sandboxSpawn(E, { boss: 'treno' }, C(30), C(24)), null, 'nel poligono non c’è la ferrovia');
    assert.equal(sandboxSpawn(E, { boss: 'leviatano' }, C(30), C(24)), null, 'il Leviatano non va a terra');
    assert.equal(sandboxSpawn(E, { boss: 'colosso' }, -5, C(24)), null, 'fuori mappa');
    // acqua profonda del poligono
    let deep = null;
    for (let y = 0; y < MH && !deep; y++) for (let x = 0; x < MW && !deep; x++) if (deepTile(x, y)) deep = [x, y];
    assert.ok(deep);
    for (const id of ['colosso', 'fortezza', 'avvoltoio', 'leviatano']) {
      const at = id === 'leviatano' ? deep : id === 'fortezza' ? [40, 24] : [30, 24];
      const ids = sandboxSpawn(E, { boss: id }, C(at[0]), C(at[1]));
      assert.ok(ids && ids.length === 1, `${id} compare`);
      const b = S.ents.find(e => e.id === ids[0]);
      assert.deepEqual([b.boss, b.owner, b.awake], [id, E, true], `${id}: subito attivo`);
      assert.equal(statKey(b), `boss:${id}`);
    }
    // la Fortezza non si sovrappone a un'altra
    assert.equal(sandboxSpawn(E, { boss: 'fortezza' }, C(40), C(24)), null, 'posto occupato');
    // la Fortezza nel poligono lancia il primo bombardiere dopo 30 s
    const f = S.ents.find(e => e.boss === 'fortezza');
    near(f.nextNuke, S.time + 30, 1e-9, 'primo bombardiere');
    // «Togli» toglie anche i boss e libera le caselle della Fortezza
    const cells = [];
    for (let y = f.ty; y < f.ty + f.h; y++) for (let x = f.tx; x < f.tx + f.w; x++) cells.push(x + y * MW);
    sandboxClear(E);
    assert.equal(S.ents.filter(e => e.boss).length, 0);
    assert.equal(bossOf(), null);
    for (const i of cells) assert.equal(occ[i], 0);
    assert.ok(sandboxSpawn(E, { boss: 'fortezza' }, C(40), C(24)), 'il posto si può riusare');
  } finally { undo(); }
});

test('poligono: «Fermi» il boss non si muove né spara; «Difendono» spara ma non si muove; le misure usano boss:<id>', () => {
  const undo = sandbox();
  try {
    const id = sandboxSpawn(E, { boss: 'colosso' }, C(30), C(24))[0];
    const b = S.ents.find(e => e.id === id);
    const t = makeUnit(P, TANK, b.x - 5 * TILE, b.y); t.hp = t.max = 1e7;
    t.cd = 1e9; // il bersaglio non spara
    const x0 = b.x, y0 = b.y;
    run(8);
    assert.deepEqual([b.x, b.y], [x0, y0]);
    assert.equal(t.hp, t.max, '«Fermi»: non spara');
    sandboxSet({ enemyMode: 'defend' });
    run(10);
    assert.deepEqual([b.x, b.y], [x0, y0], '«Difendono»: non si muove');
    assert.ok(t.hp < t.max, '«Difendono»: spara');
    const taken = (S.sandbox.stats[P][`${t.d.c}/${t.d.p}/${t.d.w}`] || {}).taken || 0;
    assert.ok(taken > 0);
    assert.ok((S.sandbox.stats[E]['boss:colosso'] || {}).dealt > 0, 'la riga del boss conta i danni fatti');
    // colpi al boss: nella riga del boss (anche quelli alle parti)
    const sh = makeUnit(P, TANK, b.x + b.parts[0].x * 4, b.y + b.parts[0].y * 4);
    const before = (S.sandbox.stats[E]['boss:colosso'] || {}).taken || 0;
    damage(b, 1000, P, WEAPONS.CN75, sh.id);
    near(S.sandbox.stats[E]['boss:colosso'].taken - before, damageAfterArmor(1000, BOSSES.colosso.armor), 1e-9, 'danno alle parti nella riga del boss');
    // «Attaccano»: senza mezzi a tiro (il Colosso si ferma a combattere quelli che ha nel mirino) avanza sulla base
    kill(t, E, 0, true); kill(sh, E, 0, true);
    sandboxSet({ enemyMode: 'attack' });
    run(10);
    assert.ok(Math.hypot(b.x - x0, b.y - y0) > TILE, '«Attaccano»: si muove');
  } finally { undo(); }
});

test('poligono: il boss si salva e si ricarica con lo stato delle parti', () => {
  const undo = sandbox();
  try {
    const id = sandboxSpawn(E, { boss: 'avvoltoio' }, C(30), C(24))[0];
    const b = S.ents.find(e => e.id === id);
    b.parts[0].hp = 0; b.parts[0].dead = true; b.parts[1].hp = 123;
    reload();
    const r = bossOf();
    assert.equal(r.id, id);
    assert.deepEqual(r.parts.map(p => [p.dead, p.hp]).slice(0, 2), [[true, 0], [false, 123]]);
    assert.doesNotThrow(() => run(5));
  } finally { undo(); }
});

/* ---------- le altre partite restano com'erano ---------- */

test('schermaglia e campagna: nessun boss, S.operation null, enemy.air come prima', () => {
  newGame('normale', 12345);
  assert.equal(bossOf(), null);
  assert.equal(S.ents.some(e => e.boss), false);
  assert.equal(railMask, null);
  for (let i = 0; i < MISSIONS.length; i++) {
    newGame('normale', MISSIONS[i].seed, { mission: i });
    assert.equal(bossOf(), null, `missione ${i + 1}`);
    assert.equal(!!S.ecfg.air, !!(MISSIONS[i].enemy && MISSIONS[i].enemy.air), `missione ${i + 1}: aerei nemici`);
    assert.notEqual(S.objective.type, 'boss');
  }
  // DEFAULT_DESIGNS invariati
  assert.deepEqual(DEFAULT_DESIGNS, [{ c: 'L', p: 'W', w: 'MG' }]);
});

/* ---------- il boss presentato si vede sempre ---------- */

const tileIdx = e => Math.floor(e.x / TILE) + Math.floor(e.y / TILE) * MW;

test('visibilità: il boss si vede sempre dopo la presentazione (anche con la sua casella nella nebbia), non prima', () => {
  const undo = op('binario-morto');
  try {
    S.timers.ai = 1e9;
    const b = bossOf();
    assert.equal(vis[tileIdx(b)], 0, 'la casella del boss è nella nebbia');
    assert.equal(canSee(P, b), false, 'prima del primo passo non si vede');
    step(0.05);
    assert.equal(b.intro, true);
    vis[tileIdx(b)] = 0;
    assert.equal(canSee(P, b), true, 'dopo la presentazione si vede, anche con la casella a 0');
    run(100);
    assert.equal(vis[tileIdx(b)], 0, 'la casella del boss è ancora nella nebbia');
    assert.equal(canSee(P, b), true, 'si vede ancora dopo 100 s');
    // salvataggio e caricamento: resta visibile
    reload();
    const r = bossOf();
    assert.equal(r.intro, true);
    vis[tileIdx(r)] = 0;
    assert.equal(canSee(P, r), true, 'visibile dopo il caricamento');
    // un mezzo normale del Direttorio nella nebbia resta invisibile
    const foe = makeUnit(E, TANK, r.x, r.y + 2 * TILE);
    vis[tileIdx(foe)] = 0;
    assert.equal(canSee(P, foe), false, 'un mezzo normale nella nebbia non si vede');
  } finally { undo(); }
});

test('visibilità con la nebbia del meteo (Ali nere): un mezzo con il boss a tiro ma fuori vista gli spara; oltre la gittata no', () => {
  for (const [k, inRange] of [[6.5, true], [11, false]]) {
    const undo = op('ali-nere', 5);
    try {
      S.timers.ai = 1e9;
      assert.equal(S.weather, 'fog');
      const b = bossOf();
      // via la base nemica (non c'è altro da colpire), il mezzo di prova sulla diagonale verso il giocatore
      for (const e of [...S.ents]) if (!e.dead && e.owner === E && !e.boss) kill(e, P, 0, true);
      const u = makeUnit(P, M_AA, b.x - k * TILE / Math.SQRT2, b.y - k * TILE / Math.SQRT2); u.hp = u.max = 1e7;
      step(0.05);
      run(0.3);
      assert.equal(vis[tileIdx(b)], 0, `${k} caselle: la casella del boss è fuori dalla vista del mezzo`);
      assert.equal(canSee(P, b), true);
      const l0 = life(b);
      run(4);
      if (inRange) {
        assert.equal(u.tgt, b.id, 'lo prende come bersaglio');
        assert.ok(life(b) < l0, 'e lo colpisce');
      } else {
        assert.notEqual(u.tgt, b.id, 'oltre la gittata non lo prende');
        assert.equal(life(b), l0, 'e non spara');
      }
      // un mezzo normale del Direttorio nella nebbia resta invisibile
      const foe = makeUnit(E, TANK, u.x - 7 * TILE, u.y);
      run(0.3);
      assert.equal(canSee(P, foe), false, 'mezzo normale nella nebbia del meteo');
    } finally { undo(); }
  }
});

test('visibilità nel poligono con la nebbia di guerra accesa: il boss fatto comparire si vede dal primo passo', () => {
  const undo = sandbox();
  try {
    assert.equal(S.sandbox.fog, true);
    const tank = makeUnit(E, TANK, C(56), C(56));
    const id = sandboxSpawn(E, { boss: 'colosso' }, C(56), C(40))[0];
    const b = S.ents.find(e => e.id === id);
    step(0.05);
    vis[tileIdx(b)] = 0; vis[tileIdx(tank)] = 0;
    assert.equal(canSee(P, b), true, 'boss visibile');
    assert.equal(canSee(P, tank), false, 'mezzo normale del Direttorio invisibile nella nebbia');
  } finally { undo(); }
});
