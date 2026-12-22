// Salvataggio e ricaricamento dello stato.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MW, N, P, E, TILE, S, idx, canSee, newGame, serialize, loadState, ent, occ, explored, proj, step, terr, deposits, genMap, makeUnit } from '../index.js';
import { run, runPinned, seedRandom } from './helpers.js';

const roundTrip = () => JSON.parse(JSON.stringify(serialize()));

test('serialize produce JSON valido con tutti i campi dello stato', () => {
  newGame('normale', 12345);
  run(30);
  const json = JSON.stringify(serialize());
  const st = JSON.parse(json);
  for (const k of ['seed', 'diff', 'time', 'ents', 'res', 'tech', 'designs', 'ai', 'stats', 'timers', 'phase', 'explored'])
    assert.ok(k in st, `manca ${k}`);
  assert.equal(st.explored.length, N);
  assert.ok(st.explored.some(v => v === 1));
  assert.equal(st.ents.length, S.ents.length);
  assert.notEqual(serialize(), S, 'serialize non restituisce lo stato vivo');
});

test('loadState ricrea la stessa partita: entità, risorse, tempo, mappa e occupazione', () => {
  const restore = seedRandom(11);
  try {
    newGame('difficile', 3);
    run(200);
    const saved = roundTrip();
    const before = { time: S.time, res: [...S.res], ids: S.ents.map(e => e.id), tech: structuredClone(S.tech), occ: Int32Array.from(occ), explored: Uint8Array.from(explored) };

    newGame('facile', 1); // un'altra partita in mezzo, per essere sicuri che lo stato venga sostituito
    loadState(saved);
    assert.equal(S.time, before.time);
    assert.deepEqual(S.res, before.res);
    assert.deepEqual(S.ents.map(e => e.id), before.ids);
    assert.deepEqual(S.tech, before.tech);
    assert.equal(S.diff, 'difficile');
    assert.equal(S.seed, 3);
    assert.deepEqual(terr, genMap(3).t);
    assert.deepEqual(deposits, genMap(3).deps);
    assert.deepEqual(occ, before.occ);
    assert.deepEqual(explored, before.explored);
    for (const e of S.ents) assert.equal(ent(e.id), e);
    assert.deepEqual(roundTrip(), saved, 'salvare subito dopo il caricamento dà lo stesso stato');
  } finally { restore(); }
});

test('dopo il caricamento la simulazione continua senza errori fino alla fine', () => {
  newGame('normale', 12345);
  run(120);
  const saved = roundTrip(), t0 = saved.time; // loadState adotta l'oggetto: saved diventa S
  loadState(saved);
  const id = S.nextId;
  assert.doesNotThrow(() => run(800));
  assert.ok(S.time > t0);
  assert.equal(S.phase, 'lost');
  assert.ok(S.nextId >= id, 'i nuovi id continuano dopo quelli salvati');
});

test('da uno stato salvato la simulazione procede come se non si fosse mai fermata', () => {
  // Con Math.random a seme, la partita originale e quella ricaricata devono restare identiche.
  for (const at of [45, 250]) {
    let restore = seedRandom(5);
    newGame('normale', 12345);
    run(at);
    restore();
    const saved = JSON.stringify(serialize());
    restore = seedRandom(77);
    run(30);
    restore();
    const a = JSON.stringify(serialize());
    loadState(JSON.parse(saved));
    restore = seedRandom(77);
    run(30);
    restore();
    const b = JSON.stringify(serialize());
    assert.ok(a === b, `stato diverso dopo 30 s dal caricamento (salvataggio a ${at} s)`);
  }
});

// Il salvataggio porta la visibilità dell'ultimo aggiornamento della nebbia (vis, visE): ricaricando fra due
// aggiornamenti (ogni 0,2 s, S.timers.fog) un mezzo appena spostato non vede prima del dovuto e la partita resta
// identica. Prima della correzione loadState ricalcolava subito la nebbia e la partita prendeva un'altra strada.
test('salvataggio fra due aggiornamenti della nebbia: dopo il caricamento la partita procede identica', () => {
  const C = t => (t + 0.5) * TILE;
  const restore = seedRandom(3);
  try {
    newGame('normale', 12345);
    for (const e of S.ents) if (e.kind === 'unit') { e.dead = true; idx.delete(e.id); }
    S.ents = S.ents.filter(e => !e.dead);
    S.timers.ai = 1e9;
    const me = makeUnit(P, { c: 'H', p: 'T', w: 'CN75' }, C(30), C(30));
    const foe = makeUnit(E, { c: 'M', p: 'HT', w: 'RP' }, C(39), C(30)); // non spara
    foe.hp = foe.max = 1e6;
    while (S.timers.fog !== 0.2) step(0.05); // nebbia appena aggiornata
    me.x = C(33); me.gx = me.x; // il carro avanza: ora il nemico è a 6 caselle, dentro la sua vista
    step(0.05); // un passo senza aggiornamento della nebbia
    me.scan = 0;
  } finally { restore(); }
  const saved = JSON.stringify(serialize());
  let r = seedRandom(77); run(3); r();
  const a = JSON.stringify(serialize());
  loadState(JSON.parse(saved));
  r = seedRandom(77); run(3); r();
  assert.ok(a === JSON.stringify(serialize()), 'stato diverso dopo il caricamento');
});

// Prepara la scena del test precedente e restituisce il salvataggio (oggetto) fatto fra due aggiornamenti della nebbia.
function fogScene() {
  const C = t => (t + 0.5) * TILE;
  const restore = seedRandom(3);
  try {
    newGame('normale', 12345);
    for (const e of S.ents) if (e.kind === 'unit') { e.dead = true; idx.delete(e.id); }
    S.ents = S.ents.filter(e => !e.dead);
    S.timers.ai = 1e9;
    const me = makeUnit(P, { c: 'H', p: 'T', w: 'CN75' }, C(30), C(30));
    const foe = makeUnit(E, { c: 'M', p: 'HT', w: 'RP' }, C(39), C(30));
    while (S.timers.fog !== 0.2) step(0.05);
    me.x = C(33); me.gx = me.x;
    step(0.05);
    return { me, foe, saved: roundTrip() };
  } finally { restore(); }
}

test('vis e visE: nel salvataggio come stringhe compatte (N/4 cifre esadecimali), mai dentro S', () => {
  const { foe, saved } = fogScene();
  for (const k of ['vis', 'visE']) {
    assert.equal(typeof saved[k], 'string', k);
    assert.equal(saved[k].length, N / 4, `${k}: ${N / 4} caratteri`);
    assert.match(saved[k], /^[0-9a-f]+$/);
    assert.ok(!(k in S), `${k} non è nello stato vivo`);
  }
  assert.equal(saved.vis.length, 1024);
  assert.ok(/[1-9a-f]/.test(saved.vis), 'il giocatore vede qualcosa');
  // la visibilità salvata è quella dell'ultimo aggiornamento: il nemico, ora nella vista del carro, non si vede ancora
  assert.equal(canSee(P, foe), false);
  loadState(JSON.parse(JSON.stringify(saved)));
  for (const k of ['vis', 'visE', 'proj']) assert.ok(!(k in S), `${k} non finisce in S dopo il caricamento`);
  assert.equal(canSee(P, ent(foe.id)), false, 'dopo il caricamento la visibilità è quella salvata');
  // risalvando subito si ottiene la stessa visibilità
  const again = roundTrip();
  assert.equal(again.vis, saved.vis);
  assert.equal(again.visE, saved.visE);
});

test('salvataggi senza vis/visE o con valori non validi: si caricano e la visibilità si ricalcola', () => {
  const { foe, saved } = fogScene();
  const bad = [
    st => { delete st.vis; delete st.visE; },
    st => { delete st.visE; },
    st => { st.vis = null; },
    st => { st.vis = 'abc'; },
    st => { st.vis = st.vis.slice(0, -1) + 'z'; },
    st => { st.vis = st.vis + '0'; },
    st => { st.visE = 42; },
    st => { st.vis = Array.from({ length: N }, () => 1); },
  ];
  for (const [i, f] of bad.entries()) {
    const st = JSON.parse(JSON.stringify(saved));
    f(st);
    assert.doesNotThrow(() => loadState(st), `caso ${i}`);
    for (const k of ['vis', 'visE']) assert.ok(!(k in S), `caso ${i}: ${k} non è in S`);
    // ricalcolata con le posizioni del momento: ora il carro vede il nemico
    assert.equal(canSee(P, ent(foe.id)), true, `caso ${i}: visibilità ricalcolata`);
    const re = roundTrip();
    assert.equal(re.vis.length, N / 4, `caso ${i}: si risalva valida`);
    assert.doesNotThrow(() => run(1), `caso ${i}: la partita continua`);
  }
});

test('i proiettili in volo sopravvivono al salvataggio', () => {
  const restore = seedRandom(7);
  try {
    newGame('normale', 12345);
    while (S.phase === 'play' && proj.length === 0) step(0.05);
    assert.ok(proj.length > 0);
    const before = proj.map(p => ({ ...p }));
    const saved = JSON.parse(JSON.stringify(serialize()));
    assert.ok(Array.isArray(saved.proj), 'serialize include il campo proj');
    assert.deepEqual(saved.proj, before);
    assert.ok(!('proj' in S), 'lo stato vivo non contiene proj');

    newGame('facile', 1); // svuota proj
    assert.equal(proj.length, 0);
    loadState(saved);
    assert.deepEqual(proj, before);
    assert.ok(!('proj' in S), 'dopo il caricamento S non contiene il campo proj');
    // I proiettili ricaricati sono copie: modificarli non tocca il salvataggio.
    proj[0].x += 1;
    assert.equal(saved.proj[0].x, before[0].x);
    assert.doesNotThrow(() => run(5));
  } finally { restore(); }
});

test('salvare con proiettili in volo non cambia il seguito della partita', () => {
  let restore = seedRandom(9);
  newGame('normale', 12345);
  while (S.phase === 'play' && proj.length === 0) step(0.05);
  restore();
  assert.ok(proj.length > 0);
  const saved = JSON.stringify(serialize());
  restore = seedRandom(77);
  run(20);
  restore();
  const a = JSON.stringify(serialize());
  loadState(JSON.parse(saved));
  restore = seedRandom(77);
  run(20);
  restore();
  assert.ok(a === JSON.stringify(serialize()), 'stato diverso dopo 20 s dal caricamento');
});

test('loadState accetta un salvataggio senza proj (vecchio formato)', () => {
  const restore = seedRandom(7);
  try {
    newGame('normale', 12345);
    while (S.phase === 'play' && proj.length === 0) step(0.05);
    const st = roundTrip();
    delete st.proj;
    assert.doesNotThrow(() => loadState(st));
    assert.equal(proj.length, 0, 'senza proj nel salvataggio non restano proiettili della partita precedente');
    assert.ok(!('proj' in S));
    assert.doesNotThrow(() => run(5));
    assert.ok(Array.isArray(serialize().proj));
  } finally { restore(); }
});

test('loadState accetta un salvataggio senza timers e lastWarn', () => {
  newGame('normale', 12345);
  const st = roundTrip();
  delete st.timers; delete st.lastWarn;
  loadState(st);
  assert.deepEqual(S.timers, { fog: 0, ai: 0, end: 0 });
  assert.equal(S.lastWarn, -99);
  assert.doesNotThrow(() => run(5));
  assert.ok(occ[S.ents.find(e => e.kind === 'struct').tx + S.ents.find(e => e.kind === 'struct').ty * MW] > 0);
});

test('un salvataggio con un edificio incompiuto dell’IA (campi ai*) si ricarica e prosegue uguale', () => {
  // Genieri nemici inchiodati: la prima pompa dell'IA resta ferma e viene smontata dopo AI_STALL secondi.
  let restore = seedRandom(3);
  newGame('normale', 12345);
  const pin = runPinned(25, E);
  restore();
  const s = S.ents.find(e => e.owner === E && e.kind === 'struct' && e.built < 1);
  assert.ok(s, 'nessun edificio incompiuto dell’IA');
  const saved = JSON.stringify(serialize());
  const st = JSON.parse(saved).ents.find(e => e.id === s.id);
  for (const f of ['aiA', 'aiB', 'aiC', 'aiD', 'aiT']) assert.equal(typeof st[f], 'number', `campo ${f} non salvato`);

  restore = seedRandom(77);
  runPinned(40, E, new Map(pin));
  restore();
  const a = JSON.stringify(serialize());
  assert.ok(ent(s.id) === undefined && !occ[s.tx + s.ty * MW], 'senza ricaricare la pompa ferma non è stata smontata');

  loadState(JSON.parse(saved));
  const s2 = ent(s.id);
  assert.ok(s2 && s2.built < 1 && s2.aiT === st.aiT, 'pompa incompiuta o campi ai* persi nel caricamento');
  restore = seedRandom(77);
  runPinned(40, E, new Map(pin));
  restore();
  assert.ok(a === JSON.stringify(serialize()), 'stato diverso dopo 40 s dal caricamento');
  assert.equal(s2.dead, true, 'dopo il caricamento la pompa ferma non viene smontata');
  assert.ok(S.ai.skip.includes(s.tx + s.ty * MW));
  assert.doesNotThrow(() => run(60));
});
