// Macchina di Villo «cento volte più potente» (scelta del proprietario): HERO_POWER moltiplica punti struttura, danno
// (anche del colpo grosso) e valore per l'IA di ogni riga di HERO.levels, applicato solo in heroLevel(); corazza, area
// dei colpi, gittata, velocità e cadenza restano quelle di HERO e HERO_W. I salvataggi fatti con un altro fattore si
// riallineano al caricamento (punti attuali in proporzione). La schermaglia non cambia (le sue impronte sono in
// schermaglia.test.js). I test leggono il fattore dal motore, mai il numero scritto a mano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE, P, E, HERO, HERO_W, HERO_POWER, MISSIONS, RANKS, CHASSIS, PROPS, DEFAULT_DESIGNS,
  S, newGame, serialize, loadState, makeUnit, kill, fire, hitDamage, armorOf, heroLevel, dStats, unitMaxHp, setRank,
  cmdMove,
} from '../index.js';
import { recordEvents, run, seedRandom, units, structs } from './helpers.js';

const mission = (i, opts = {}) => newGame('normale', MISSIONS[i].seed, { mission: i, ...opts });
const hero = () => units(P, u => u.hero)[0];
const roundTrip = () => JSON.parse(JSON.stringify(serialize()));
const tough = e => { e.hp = e.max = 1e7; return e; };
const finite = (v, msg) => assert.ok(Number.isFinite(v), `${msg}: ${v}`);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} invece di ${b}`);

test('HERO_POWER: numero finito maggiore di 1; HERO e HERO_W restano i numeri di riferimento', () => {
  assert.ok(Number.isFinite(HERO_POWER) && HERO_POWER > 1, `HERO_POWER = ${HERO_POWER}`);
  // i dati di riferimento non sono moltiplicati (il fattore si applica solo in heroLevel)
  assert.equal(HERO.levels[0].hp, CHASSIS.VILLO.hp);
  assert.equal(HERO_W.dmg, HERO.levels[0].dmg);
  for (const L of HERO.levels) for (const k of ['hp', 'armor', 'dmg', 'worth']) assert.ok(Number.isFinite(L[k]) && L[k] > 0, k);
});

test('in tutte le 8 missioni: punti struttura, danno e valore per l’IA moltiplicati per HERO_POWER; corazza, gittata, velocità invariate', () => {
  MISSIONS.forEach((M, i) => {
    mission(i);
    const L = HERO.levels[i], H = heroLevel(), h = hero();
    assert.equal(H.hp, L.hp * HERO_POWER, `${M.id}: hp`);
    assert.equal(H.dmg, L.dmg * HERO_POWER, `${M.id}: dmg`);
    assert.equal(H.worth, L.worth * HERO_POWER, `${M.id}: worth`);
    assert.equal(H.armor, L.armor, `${M.id}: corazza invariata`);
    assert.notEqual(H, L, 'heroLevel non restituisce la riga di HERO.levels');
    assert.equal(h.max, L.hp * HERO_POWER); assert.equal(h.hp, h.max);
    assert.equal(armorOf(h), L.armor, `${M.id}: corazza del mezzo`);
    assert.equal(h.speed, HERO.speed, `${M.id}: velocità`);
    const st = dStats(HERO.design, P), k = (HERO_W.bigEvery - 1 + HERO_W.bigDmg) / HERO_W.bigEvery;
    assert.equal(st.hp, L.hp * HERO_POWER); assert.equal(st.armor, L.armor);
    assert.equal(st.range, HERO_W.range, `${M.id}: gittata`); assert.equal(st.speed, HERO.speed);
    near(st.dps, L.dmg * HERO_POWER * k / HERO_W.rof, `${M.id}: dps`);
    // la riga di riferimento non viene toccata
    assert.equal(HERO.levels[i].hp, L.hp);
  });
});

test('in tutte le 8 missioni: colpo normale e colpo grosso fanno il danno del livello per HERO_POWER, con l’area di sempre', () => {
  const rec = recordEvents();
  try {
    MISSIONS.forEach((M, i) => {
      mission(i);
      const h = hero(), L = HERO.levels[i];
      const x = h.x + 4 * TILE, y = h.y;
      for (let n = 1; n <= HERO_W.bigEvery; n++) {
        const big = n === HERO_W.bigEvery;
        // bersaglio al centro, uno a 2 caselle (fuori dall'area normale 1,5, dentro quella grossa 2,4), uno a 3 caselle
        const t = tough(makeUnit(E, { c: 'L', p: 'W', w: 'MG' }, x, y));
        const mid = tough(makeUnit(E, { c: 'L', p: 'W', w: 'MG' }, x, y + 2 * TILE));
        const far = tough(makeUnit(E, { c: 'L', p: 'W', w: 'MG' }, x, y - 3 * TILE));
        const t0 = t.hp, m0 = mid.hp, f0 = far.hp;
        fire(h.x, h.y, 0, t, HERO_W, P, 12, h);
        const want = hitDamage(t, L.dmg * HERO_POWER * (big ? HERO_W.bigDmg : 1), HERO_W);
        near(t0 - t.hp, want, `${M.id} colpo ${n}`);
        assert.equal(m0 - mid.hp > 0, big, `${M.id} colpo ${n}: area a 2 caselle`);
        assert.equal(far.hp, f0, `${M.id} colpo ${n}: a 3 caselle fuori da ogni area`);
        if (big) {
          // a metà dal centro dell'area grossa: danno pieno meno metà della distanza relativa (regola di areaDamage)
          const R = HERO_W.bigSplash * TILE, d = Math.hypot(mid.x - t.x, mid.y - t.y) - mid.rad;
          assert.ok(m0 - mid.hp > 0 && m0 - mid.hp < want, `${M.id}: area grossa più debole sul bordo (${d.toFixed(1)}/${R})`);
        }
        kill(t, P); kill(mid, P); kill(far, P);
      }
      assert.equal(h.rank, 0, `${M.id}: nessuna promozione durante la prova`);
    });
    const big = rec.of('fx').filter(f => f.k === 'boom' && f.hero);
    assert.equal(big.length, MISSIONS.length * HERO_W.bigEvery);
    assert.equal(big.filter(f => f.big).length, MISSIONS.length);
  } finally { rec.stop(); }
});

test('cadenza invariata: in campo la Macchina di Villo spara ogni HERO_W.rof secondi (con lo scarto di aimFire)', () => {
  const restore = seedRandom(7);
  const rec = recordEvents();
  try {
    mission(3);
    const h = hero();
    const t = tough(makeUnit(E, { c: 'X', p: 'TR', w: 'MG' }, h.x + 3 * TILE, h.y));
    t.speed = 0;
    const times = [];
    const stop = 12;
    let last = rec.list.length;
    for (let i = 0; i < stop / 0.05 && S.phase === 'play'; i++) {
      run(0.05);
      for (; last < rec.list.length; last++) {
        const ev = rec.list[last];
        if (ev.type === 'fx' && ev.data.k === 'flash' && ev.data.w === 'VILLO') times.push(S.time);
      }
    }
    assert.ok(times.length >= 4, `pochi colpi: ${times.length}`);
    // aimFire ricarica in rof × (0,9–1,1): ogni intervallo almeno 0,9 rof, in media vicino a rof
    for (let j = 1; j < times.length; j++) assert.ok(times[j] - times[j - 1] >= HERO_W.rof * 0.9 - 0.051, `intervallo ${j}: ${(times[j] - times[j - 1]).toFixed(2)} s`);
    const mean = (times.at(-1) - times[0]) / (times.length - 1);
    assert.ok(mean >= HERO_W.rof * 0.9 && mean <= HERO_W.rof * 1.2, `intervallo medio ${mean.toFixed(2)} s, rof ${HERO_W.rof}`);
  } finally { rec.stop(); restore(); }
});

test('salvataggio vecchio (punti senza fattore): al caricamento la Macchina di Villo ha i punti in proporzione', () => {
  MISSIONS.forEach((M, i) => {
    const L = HERO.levels[i];
    // pieno: 650/650 diventa 65000/65000
    mission(i);
    let st = roundTrip(), e = st.ents.find(x => x.hero);
    e.hp = L.hp; e.max = L.hp;
    loadState(st);
    assert.equal(hero().max, L.hp * HERO_POWER, `${M.id}: max`); assert.equal(hero().hp, L.hp * HERO_POWER, `${M.id}: hp`);
    // a metà: resta a metà
    mission(i);
    st = roundTrip(); e = st.ents.find(x => x.hero);
    e.hp = L.hp / 2; e.max = L.hp;
    loadState(st);
    assert.equal(hero().max, L.hp * HERO_POWER); near(hero().hp, L.hp * HERO_POWER / 2, `${M.id}: metà`);
  });
  // con il grado: il massimo segue grado e fattore, la proporzione resta
  mission(1, { hero: { rank: 2, xp: 6 } });
  const L = HERO.levels[1];
  let st = roundTrip(), e = st.ents.find(x => x.hero);
  assert.equal(e.rank, 2);
  e.max = Math.round(L.hp * RANKS[2].hp); e.hp = e.max * 0.3;
  loadState(st);
  assert.equal(hero().max, Math.round(L.hp * HERO_POWER * RANKS[2].hp)); near(hero().hp / hero().max, 0.3, 'proporzione col grado');
  assert.equal(hero().rank, 2); assert.equal(S.hero.rank, 2);
  // un salvataggio nuovo ricaricato più volte non si moltiplica di nuovo
  const max = hero().max, hp = hero().hp;
  for (let k = 0; k < 3; k++) loadState(roundTrip());
  assert.equal(hero().max, max); near(hero().hp, hp, 'ricaricamenti ripetuti');
  // massimo mancante o zero nel salvataggio: piena, mai NaN o Infinity
  for (const bad of [undefined, 0, null]) {
    mission(0);
    st = roundTrip(); e = st.ents.find(x => x.hero);
    e.max = bad; e.hp = 100;
    loadState(st);
    finite(hero().hp, `max ${bad}: hp`); assert.equal(hero().max, HERO.levels[0].hp * HERO_POWER); assert.equal(hero().hp, hero().max);
  }
  // gli altri mezzi del salvataggio non cambiano
  mission(2);
  st = roundTrip();
  const others = st.ents.filter(x => x.kind === 'unit' && !x.hero).map(x => [x.id, x.hp, x.max]);
  loadState(st);
  for (const [id, hp, mx] of others) { const u = S.ents.find(x => x.id === id); assert.equal(u.hp, hp); assert.equal(u.max, mx); }
});

test('nessun valore Infinity o NaN: livelli, gradi, statistiche e una missione giocata dall’IA', () => {
  MISSIONS.forEach((M, i) => {
    mission(i);
    const h = hero();
    for (let r = 0; r < RANKS.length; r++) {
      setRank(h, r);
      finite(h.max, `${M.id} grado ${r}: max`); finite(h.hp, `${M.id} grado ${r}: hp`);
      assert.equal(h.max, unitMaxHp(h)); assert.ok(Number.isInteger(h.max));
      assert.ok(h.max < Number.MAX_SAFE_INTEGER);
    }
    for (const v of Object.values(heroLevel())) finite(v, `${M.id}: heroLevel`);
    for (const v of Object.values(dStats(HERO.design, P))) finite(v, `${M.id}: dStats`);
  });
  for (const i of [0, 4, 7]) {
    const restore = seedRandom(11 + i);
    try {
      newGame('normale', MISSIONS[i].seed, { mission: i, autoplay: true });
      // la Macchina di Villo va all'attacco della base nemica
      const h = hero(), hq = structs(E, 'hq')[0] || structs(E)[0];
      assert.ok(h && hq);
      cmdMove([h], hq.x, hq.y, true);
      run(150);
      for (const e of S.ents) {
        if (e.dead) continue;
        finite(e.hp, `${MISSIONS[i].id}: hp di ${e.kind} ${e.id}`); finite(e.max, `${MISSIONS[i].id}: max di ${e.kind} ${e.id}`);
        finite(e.x, 'x'); finite(e.y, 'y');
        if (e.kind === 'unit') finite(e.xp, 'xp');
      }
      for (const o of [P, E]) finite(S.res[o], `risorse ${o}`);
      const ser = JSON.stringify(serialize());
      // un ricaricamento non porta valori strani
      loadState(JSON.parse(ser));
      for (const e of S.ents) if (!e.dead) { finite(e.hp, 'hp dopo il caricamento'); finite(e.max, 'max dopo il caricamento'); }
    } finally { restore(); }
  }
});

test('schermaglia invariata: niente Macchina di Villo e mezzi con i punti dei loro progetti', () => {
  const restore = seedRandom(3);
  try {
    newGame('normale', 12345, { autoplay: true });
    for (const d of DEFAULT_DESIGNS) {
      const st = dStats(d, P);
      assert.equal(st.hp, Math.round(CHASSIS[d.c].hp * PROPS[d.p].hpm), `${d.c}${d.p}${d.w}`);
    }
    run(120);
    assert.equal(S.hero, null);
    assert.equal(S.ents.filter(e => e.hero).length, 0);
    for (const u of S.ents) if (!u.dead && u.kind === 'unit') {
      assert.equal(u.max, unitMaxHp(u), `mezzo ${u.id}`);
      assert.ok(u.max < HERO.levels[0].hp * HERO_POWER, `mezzo ${u.id}: ${u.max} punti`);
    }
  } finally { restore(); }
});
