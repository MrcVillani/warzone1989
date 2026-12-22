// Fase A del piano 11: aerei (propulsione Rotori, contraerea, torre contraerea, aeroporto) e bomba atomica
// (bombardiere strategico, sgancio, esplosione, zona radioattiva, attesa, salvataggi, IA, campagna già finita).
// Quasi tutti i test girano in un'«arena»: la schermaglia con seme 12345 senza mezzi (restano i due comandi, così la
// partita non finisce), con l'IA spenta e gasolio in abbondanza; i mezzi di prova non sparano (modulo riparazione o
// genieri) quando serve misurare un danno solo. I numeri attesi si leggono dalle tabelle del motore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE, MW, MH, P, E, ROCK, WATER, ROAD, DIRT, WALKABLE, TECH, RANKS, VETERANS_MAX, VETERANS_RANK, MISSIONS, DIFF,
  PROPS, WEAPONS, CHASSIS, WEATHER, STRUCTS, NUKE, TOWER_AA, TOWER_MG, BUNKER_W, AI_AIR, UNIT_CAP, DEFAULT_DESIGNS,
  S, idx, terr, occ, roadMul, newGame, step, serialize, loadState, makeUnit, makeStruct, updateFog, dStats, armorOf, weaponOf, canHit,
  hitDamage, damageAfterArmor, areaDamage, edist, nearestEnemy, kill, cmdMove, cmdAttack, pathTo, formation,
  enqueue, queueBomber, bomberBlockReason, bomberCount, orderNuke, cancelQueued, techBlockReason, nukeTarget,
  completeCampaign, COMPLETE_DESIGNS, normalizeCampaign, newCampaign, validDesign, canPlayMission, startMission,
  campaignSummary, onEvent,
} from '../index.js';
import { run, recordEvents, seedRandom, units } from './helpers.js';

const C = t => (t + 0.5) * TILE; // centro della casella, in pixel
const R = NUKE.radius * TILE;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} invece di ${b}`);
const tough = (e, hp = 1e7) => { e.hp = e.max = hp; return e; };
const reload = () => loadState(JSON.parse(JSON.stringify(serialize())));

const AIR_MG = { c: 'L', p: 'AIR', w: 'MG' }, AIR_RP = { c: 'L', p: 'AIR', w: 'RP' };
const L_MG = { c: 'L', p: 'W', w: 'MG' }, L_RP = { c: 'L', p: 'W', w: 'RP' }, M_CN = { c: 'M', p: 'W', w: 'CN' };
const X_RP = { c: 'X', p: 'TR', w: 'RP' }, M_AA = { c: 'M', p: 'HT', w: 'AA' };

// Schermaglia senza mezzi, IA spenta, gasolio abbondante (restano i due comandi lontani dal centro della mappa).
function arena(diff = 'normale', seed = 12345, opts) {
  newGame(diff, seed, opts);
  for (const e of S.ents) if (e.kind === 'unit') { e.dead = true; idx.delete(e.id); }
  S.ents = S.ents.filter(e => !e.dead);
  S.timers.ai = 1e9;
  S.res = [1e6, 1e6];
}
const put = (owner, d, tx, ty) => makeUnit(owner, d, C(tx), C(ty));
// Casella del terreno T più vicina al centro della mappa.
function nearestTerr(T, cx = 32, cy = 32) {
  let best = null, bd = 1e9;
  for (let i = 0; i < MW * MH; i++) {
    if (terr[i] !== T) continue;
    const x = i % MW, y = (i / MW) | 0, d = Math.hypot(x - cx, y - cy);
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}
// Lato con il Programma Atomo e un aeroporto finito.
function nukeReadyBase(owner = P) {
  S.tech[owner].prAIR = true; S.tech[owner].nuke = true;
  return owner === P ? makeStruct('airfield', P, 14, 8, true) : makeStruct('airfield', E, 47, 53, true);
}
// Un passo alla volta finché la bomba non esplode; restituisce i punti struttura di tutti subito prima del passo
// dell'esplosione (in quel passo nessun altro fa danni: i mezzi di prova non sparano).
function stepToBoom(limit = 30) {
  for (let i = 0; i < limit / 0.05; i++) {
    const before = new Map(S.ents.map(e => [e.id, e.hp]));
    step(0.05);
    if (S.nukes.some(n => n.state === 'zone')) return before;
  }
  assert.fail('la bomba non è esplosa');
}

/* ---------- dati ---------- */

test('dati: Rotori, Contraerea, torre contraerea, aeroporto, bombardiere e ricerche', () => {
  assert.equal(PROPS.AIR.air, true);
  assert.equal(PROPS.AIR.req, 'prAIR');
  assert.equal(PROPS.AIR.road, 1, 'niente vantaggio della strada');
  for (const w of Object.keys(WEATHER)) assert.equal(WEATHER[w].offroad.AIR, 1, `${w}: niente fango per i rotori`);
  assert.deepEqual([WEAPONS.AA.aa, WEAPONS.AA.ground, WEAPONS.AA.req], [1.3, 0.3, 'wAA']);
  assert.equal(TOWER_AA.airOnly, true);
  assert.ok(TOWER_AA.range > WEAPONS.AA.range, 'la torre contraerea tira più lontano della contraerea');
  assert.equal(STRUCTS.aatower.req, 'wAA');
  assert.equal(STRUCTS.airfield.req, 'prAIR');
  assert.deepEqual([STRUCTS.airfield.w, STRUCTS.airfield.h], [3, 3]);
  assert.deepEqual([NUKE.cost, NUKE.time, NUKE.hp, NUKE.radius, NUKE.dmg, NUKE.fall, NUKE.cooldown, NUKE.max],
    [1500, 120, 900, 7, 6000, 4, 180, 1]);
  assert.deepEqual(NUKE.fallout, { r: 4, dps: 8, time: 60 });
  const T = id => TECH.find(t => t.id === id);
  assert.equal(T('wAA').tier, 2);
  assert.equal(T('prAIR').tier, 3);
  assert.deepEqual([T('nuke').tier, T('nuke').req], [4, ['prAIR']]);
  // il bombardiere non si progetta
  assert.equal(validDesign(NUKE.design), false);
  assert.ok(!Object.keys(CHASSIS).includes('BMB') && !Object.keys(WEAPONS).includes('NUKE'));
  const st = dStats(NUKE.design);
  assert.deepEqual([st.cost, st.time, st.hp], [NUKE.cost, NUKE.time, NUKE.hp]);
  // l'IA usa aerei e atomica a «Veterano» e «Comandante», non a «Recluta»; nessuna missione della campagna li attiva
  assert.deepEqual([DIFF.facile.air, DIFF.normale.air, DIFF.difficile.air], [false, true, true]);
  for (const M of MISSIONS) assert.ok(!M.enemy.air, `${M.id}: il nemico della campagna non usa aerei`);
});

test('il giocatore può arrivare al Programma Atomo solo nelle missioni 7 e 8 (livello IV)', () => {
  MISSIONS.forEach((M, i) => {
    newGame('normale', M.seed, { mission: i });
    const why = techBlockReason(P, 'nuke') || '';
    if (M.maxTier >= 4) assert.ok(!why.startsWith('Non disponibile'), `${M.id}: ${why}`);
    else assert.ok(why.startsWith('Non disponibile'), `${M.id}: ${why}`);
  });
  assert.deepEqual(MISSIONS.map((M, i) => M.maxTier >= 4 ? i + 1 : 0).filter(Boolean), [7, 8]);
});

/* ---------- volo ---------- */

test('aerei: volano dritti sopra roccia, acqua ed edifici; il percorso è la sola casella d’arrivo', () => {
  arena();
  const rock = nearestTerr(ROCK), water = nearestTerr(WATER);
  assert.ok(rock && water, 'la mappa di prova ha roccia e acqua');
  for (const [goal, T] of [[rock, ROCK], [water, WATER]]) {
    const a = put(P, AIR_MG, goal[0] - 6, goal[1] + 3);
    assert.equal(a.air, true);
    assert.equal(a.max, Math.round(CHASSIS.L.hp * PROPS.AIR.hpm));
    const x0 = a.x, y0 = a.y, gx = C(goal[0]), gy = C(goal[1]);
    cmdMove([a], gx, gy);
    assert.deepEqual(a.path, [goal], 'una sola casella, niente A*');
    let dev = 0;
    const ok = run(10, 0.05, () => {
      // distanza dalla retta partenza-arrivo
      dev = Math.max(dev, Math.abs((gx - x0) * (y0 - a.y) - (x0 - a.x) * (gy - y0)) / Math.hypot(gx - x0, gy - y0));
      return a.order.t === 'idle';
    });
    assert.ok(ok, 'arriva entro 10 s');
    assert.ok(dev < 0.5, `linea retta (scarto ${dev} px)`);
    assert.equal(terr[Math.floor(a.x / TILE) + Math.floor(a.y / TILE) * MW], T, 'è sopra la casella non percorribile');
    assert.ok(Math.hypot(a.x - gx, a.y - gy) < 4);
    // un mezzo a terra con lo stesso ordine si ferma su una casella percorribile
    const g = put(P, L_MG, goal[0] - 6, goal[1] + 3);
    cmdMove([g], gx, gy);
    run(15, 0.05, () => g.order.t === 'idle');
    assert.equal(WALKABLE[terr[Math.floor(g.x / TILE) + Math.floor(g.y / TILE) * MW]], 1);
    a.dead = g.dead = true;
  }
  // sopra un edificio: il comando del giocatore
  const hq = S.ents.find(e => e.type === 'hq' && e.owner === P);
  const a = put(P, AIR_MG, hq.tx + 6, hq.ty + 1);
  cmdMove([a], hq.x, hq.y);
  assert.ok(run(10, 0.05, () => a.order.t === 'idle'));
  assert.ok(edist(a, hq) === 0 && Math.hypot(a.x - hq.x, a.y - hq.y) < TILE, 'atterra sopra il comando');
  // pathTo: anche lontano, una sola casella, riportata dentro la mappa
  pathTo(a, C(60), C(61)); assert.deepEqual(a.path, [[60, 61]]);
  pathTo(a, -500, 1e6); assert.deepEqual(a.path, [[0, MH - 1]]);
});

test('aerei: in gruppo vanno su caselle vicine qualunque sia il terreno (formation air)', () => {
  arena();
  const rock = nearestTerr(ROCK);
  const f = formation(rock[0], rock[1], 9, false, true);
  assert.equal(f.length, 9);
  assert.deepEqual(f[0], rock, 'la prima casella è proprio la roccia');
  const ground = formation(rock[0], rock[1], 9, false);
  assert.ok(!ground.some(t => t[0] === rock[0] && t[1] === rock[1]), 'a terra la roccia non è una casella valida');
  const group = [0, 1, 2].map(i => put(P, AIR_MG, rock[0] - 5, rock[1] + i));
  cmdMove(group, C(rock[0]), C(rock[1]));
  assert.ok(group.some(u => u.gx === C(rock[0]) && u.gy === C(rock[1])), 'uno degli aerei va proprio sulla roccia');
});

test('aerei: niente vantaggio della strada né fango (stessa velocità su strada, su terra e con la pioggia)', () => {
  const stepLen = (map, T, weather) => {
    arena('normale', 1, { map, weather });
    const t = nearestTerr(T);
    const a = put(P, AIR_MG, t[0], t[1]);
    a.x = C(t[0]); a.y = C(t[1]);
    const gx = a.x + 20 * TILE * Math.cos(0.3), gy = a.y + 20 * TILE * Math.sin(0.3);
    cmdMove([a], gx, gy);
    a.ang = Math.atan2(a.gy - a.y, a.gx - a.x); // già girato verso la meta
    const x0 = a.x, y0 = a.y;
    step(0.05);
    return { d: Math.hypot(a.x - x0, a.y - y0), exp: a.speed * 0.05 };
  };
  for (const [map, T, weather] of [['latina', ROAD, 'clear'], ['latina', DIRT, 'rain'], [undefined, DIRT, 'rain'], [undefined, DIRT, 'clear']]) {
    const { d, exp } = stepLen(map, T, weather);
    near(d, exp, 1e-6, `${map || 'generata'} ${T === ROAD ? 'strada' : 'terra'} ${weather}`);
  }
  // controllo: per il motore le ruote guadagnano sulla strada, i rotori no
  arena('normale', 1, { map: 'latina' });
  assert.ok(roadMul(put(P, L_MG, 5, 5)) > 1);
  assert.equal(roadMul(put(P, AIR_MG, 6, 5)), 1);
});

test('aerei: non si scontrano con i mezzi a terra; tra aerei la spinta è leggera', () => {
  arena();
  const pair = (da, db) => {
    const a = put(P, da, 30, 30), b = put(P, db, 30, 30);
    b.x += 2; b.gx = b.x; const pa = [a.x, a.y], pb = [b.x, b.y];
    step(0.05);
    const moved = Math.hypot(a.x - pa[0], a.y - pa[1]) + Math.hypot(b.x - pb[0], b.y - pb[1]);
    a.dead = b.dead = true; step(0.05);
    return moved;
  };
  const groundGround = pair(L_RP, L_RP), airGround = pair(AIR_RP, L_RP), airAir = pair(AIR_RP, AIR_RP);
  assert.equal(airGround, 0, 'aereo e mezzo a terra uno sopra l’altro non si spostano');
  assert.ok(groundGround > 0, 'due mezzi a terra si scostano');
  assert.ok(airAir > 0 && airAir < groundGround, `due aerei si scostano piano (${airAir} < ${groundGround})`);
  // un aereo passa in linea retta sopra una fila di mezzi a terra
  const wall = [-2, -1, 0, 1, 2].map(i => put(P, L_RP, 34, 30 + i));
  const a = put(P, AIR_RP, 28, 30);
  cmdMove([a], C(40), C(30));
  let dev = 0;
  assert.ok(run(10, 0.05, () => { dev = Math.max(dev, Math.abs(a.y - C(30))); return a.order.t === 'idle'; }));
  assert.ok(dev < 0.5, `nessuna deviazione (${dev} px)`);
  assert.ok(wall.every(u => !u.dead));
});

/* ---------- chi colpisce gli aerei ---------- */

test('danno contro gli aerei: solo le armi con aa, con il loro fattore; Contraerea ×0,3 a terra', () => {
  arena();
  const air = put(E, AIR_RP, 30, 30), ground = put(E, L_RP, 34, 30), tower = makeStruct('tower', E, 36, 36, true);
  assert.equal(armorOf(air), 0);
  const hitsAir = { MG: 0.5, HMG: 0.5, AA: 1.3, RK: 0.6, AT: 0.6, MRL: 0.6 };
  for (const [k, w] of Object.entries(WEAPONS)) {
    const f = hitsAir[k];
    assert.equal(canHit(w, air), !!f, `${k}: colpisce gli aerei?`);
    assert.equal(w.aa, f, `${k}: fattore aa`);
    assert.equal(hitDamage(air, 100, w), f ? damageAfterArmor(100 * f, 0) : 0, `${k}: danno a un aereo`);
    assert.ok(canHit(w, ground), `${k}: colpisce a terra`);
  }
  assert.deepEqual(Object.keys(hitsAir).sort(), Object.keys(WEAPONS).filter(k => WEAPONS[k].aa).sort());
  // la Contraerea a terra fa il 30%, anche contro gli edifici (poi la corazza)
  assert.equal(hitDamage(ground, 100, WEAPONS.AA), 30);
  assert.equal(hitDamage(tower, 100, WEAPONS.AA), damageAfterArmor(30, STRUCTS.tower.armor));
  assert.equal(hitDamage(ground, 100, WEAPONS.MG), 100, 'senza ground il danno a terra resta pieno');
  // torri: contraerea solo contro gli aerei; mitragliatrice anche contro gli aerei; bunker e cannone no
  assert.equal(canHit(TOWER_AA, air), true);
  assert.equal(canHit(TOWER_AA, ground), false);
  assert.equal(canHit(TOWER_AA, tower), false);
  assert.equal(canHit(TOWER_MG, air), true);
  assert.equal(canHit(BUNKER_W, air), false);
  assert.equal(weaponOf(makeStruct('aatower', E, 40, 40, true)), TOWER_AA);
  assert.equal(weaponOf(air), WEAPONS.RP);
  assert.equal(canHit(null, ground), false);
  // senza arma (la bomba atomica) il danno vale anche per gli aerei
  assert.equal(hitDamage(air, 100, null), 100);
  // la Macchina di Villo colpisce anche gli aerei, a danno pieno (Bassi a palla con aa 1, piano 11 fase C)
  assert.equal(canHit(WEAPONS.VILLO, air), true);
  assert.equal(WEAPONS.VILLO.aa, 1);
});

test('danno ad area: mortaio e lanciafiamme non toccano gli aerei, i razzi sì (con il fattore aa)', () => {
  arena();
  const air = tough(put(E, AIR_RP, 30, 30)), ground = tough(put(E, L_RP, 30, 30));
  ground.x += 6;
  for (const k of ['MO', 'HW', 'FL']) {
    const a0 = air.hp, g0 = ground.hp;
    areaDamage(air.x, air.y, 1.3, 100, P, WEAPONS[k], 0);
    assert.equal(air.hp, a0, `${k}: aereo intatto`);
    assert.ok(ground.hp < g0, `${k}: il mezzo a terra accanto è colpito`);
  }
  const a0 = air.hp;
  areaDamage(air.x, air.y, 1, 100, P, WEAPONS.RK, 0);
  near(a0 - air.hp, 60, 1e-9, 'razzo al centro: 100 × 0,6');
});

test('in partita: il cannone non spara all’aereo, la mitragliatrice sì; l’aereo colpisce a terra', () => {
  for (const [d, hits] of [[M_CN, false], [L_MG, true], [M_AA, true]]) {
    arena();
    const plane = tough(put(E, AIR_MG, 32, 32)), gun = tough(put(P, d, 34, 32));
    updateFog();
    let targeted = false;
    run(10, 0.05, () => { if (gun.tgt === plane.id) targeted = true; return false; });
    assert.equal(plane.hp < plane.max, hits, `${d.w}: aereo colpito?`);
    assert.equal(targeted, hits, `${d.w}: aereo preso di mira?`);
    assert.ok(gun.hp < gun.max, `${d.w}: l’aereo colpisce il mezzo a terra`);
    if (d.w === 'AA') assert.ok((plane.max - plane.hp) > 0 && nearestEnemy(gun, 10 * TILE, 0) === plane);
  }
});

test('torre contraerea: non spara ai mezzi a terra, spara agli aerei', () => {
  arena();
  const aat = makeStruct('aatower', E, 32, 32, true);
  const g = tough(put(P, L_RP, 34, 32));
  run(8);
  assert.equal(g.hp, g.max, 'mezzo a terra in gittata ignorato');
  assert.equal(aat.tgt, 0);
  assert.equal(nearestEnemy(aat, TOWER_AA.range * TILE, 0), null);
  const a = tough(put(P, AIR_RP, 32, 35));
  run(8);
  const lost = a.max - a.hp, per = damageAfterArmor(TOWER_AA.dmg * TOWER_AA.aa, 0);
  assert.ok(lost > 0, 'l’aereo è colpito');
  near(lost / per, Math.round(lost / per), 1e-6, `colpi interi da ${per}`);
  assert.equal(g.hp, g.max, 'il mezzo a terra resta intatto');
});

test('cmdAttack scarta chi non può colpire il bersaglio', () => {
  arena();
  const plane = put(E, AIR_MG, 32, 32), tank = put(E, L_MG, 33, 34), tower = makeStruct('tower', E, 36, 36, true);
  const cn = put(P, M_CN, 30, 30), mg = put(P, L_MG, 30, 31), aa = put(P, M_AA, 30, 32), rp = put(P, L_RP, 30, 33);
  const b = put(P, null, 30, 34), bomber = put(P, NUKE.design, 30, 36);
  cmdAttack([cn, mg, aa, rp, b, bomber], plane);
  assert.equal(cn.order.t, 'idle', 'il cannone non attacca un aereo');
  assert.deepEqual(mg.order, { t: 'attack', id: plane.id });
  assert.deepEqual(aa.order, { t: 'attack', id: plane.id });
  for (const u of [rp, b, bomber]) assert.equal(u.order.t, 'idle');
  cmdAttack([cn, aa], tank);
  assert.deepEqual(cn.order, { t: 'attack', id: tank.id });
  assert.deepEqual(aa.order, { t: 'attack', id: tank.id }, 'la contraerea attacca anche a terra');
  cmdAttack([aa], tower);
  assert.deepEqual(aa.order, { t: 'attack', id: tower.id });
});

/* ---------- aeroporto e fabbrica ---------- */

test('la fabbrica rifiuta i progetti con i rotori, l’aeroporto quelli a terra (false, avviso, niente costo)', () => {
  arena();
  S.tech[P].prAIR = true;
  const fac = makeStruct('factory', P, 14, 14, true), af = makeStruct('airfield', P, 14, 8, true);
  const hq = S.ents.find(e => e.type === 'hq' && e.owner === P);
  const ev = recordEvents();
  try {
    const res = S.res[P];
    assert.equal(enqueue(fac, AIR_MG, P), false);
    assert.equal(enqueue(hq, AIR_MG, P), false);
    assert.equal(enqueue(af, L_MG, P), false);
    assert.equal(enqueue(af, null, P), false, 'niente genieri all’aeroporto');
    assert.equal(enqueue(af, NUKE.design, P), false, 'il bombardiere solo con queueBomber');
    assert.equal(enqueue(fac, NUKE.design, P), false);
    assert.equal(S.res[P], res);
    assert.deepEqual([fac.queue.length, af.queue.length, hq.queue.length], [0, 0, 0]);
    const toasts = ev.of('toast').map(t => t.text);
    assert.ok(toasts.includes('I mezzi con i rotori si producono all’aeroporto.'), toasts.join(' | '));
    assert.ok(toasts.includes('L’aeroporto produce solo mezzi con i rotori.'), toasts.join(' | '));
    // il nemico: stesso rifiuto, senza avvisi
    const n = ev.list.length, efac = makeStruct('factory', E, 47, 47, true);
    assert.equal(enqueue(efac, AIR_MG, E), false);
    assert.equal(ev.list.filter((e, i) => i >= n && e.type === 'toast').length, 0);
    // l'aeroporto produce l'aereo, che esce già in volo
    assert.equal(enqueue(af, AIR_MG, P), true);
    assert.equal(S.res[P], res - dStats(AIR_MG, P).cost);
    assert.equal(enqueue(fac, L_MG, P), true);
    run(dStats(AIR_MG, P).time + 1);
    const made = ev.of('unit').map(u => S.ents.find(e => e.id === u.id));
    assert.ok(made.some(u => u && u.air && u.d.p === 'AIR'), 'aereo prodotto');
    assert.ok(made.some(u => u && !u.air && u.d.p === 'W'), 'mezzo a terra dalla fabbrica');
  } finally { ev.stop(); }
});

/* ---------- bombardiere ---------- */

test('bombardiere: motivi di bomberBlockReason, uno per lato, costo e annullo rimborsato', () => {
  arena();
  const af = makeStruct('airfield', P, 14, 8, true), fac = makeStruct('factory', P, 14, 14, true);
  assert.equal(bomberBlockReason(P, af), 'Serve Programma Atomo.');
  S.tech[P].prAIR = S.tech[P].nuke = true;
  assert.equal(bomberBlockReason(P, af), null);
  assert.equal(bomberBlockReason(P), null, 'senza edificio: solo ricerca, limite e attesa');
  assert.equal(bomberBlockReason(P, fac), 'Il bombardiere si produce all’aeroporto.');
  const eaf = makeStruct('airfield', E, 47, 53, true);
  assert.equal(bomberBlockReason(P, eaf), 'Il bombardiere si produce all’aeroporto.', 'non all’aeroporto nemico');
  const site = makeStruct('airfield', P, 18, 14, false);
  assert.equal(bomberBlockReason(P, site), 'L’aeroporto non è finito.');
  S.res[P] = NUKE.cost - 1;
  assert.equal(bomberBlockReason(P, af), `Servono ${NUKE.cost} di gasolio.`);
  S.res[P] = 1e6;
  // coda piena
  for (let i = 0; i < 5; i++) assert.equal(enqueue(af, AIR_MG, P), true);
  assert.equal(bomberBlockReason(P, af), 'Coda piena.');
  while (af.queue.length) cancelQueued(af, 0);
  // limite dei mezzi
  const many = [];
  for (let i = 0; i < UNIT_CAP; i++) many.push(put(P, null, 20 + (i % 20), 20 + Math.floor(i / 20)));
  assert.equal(bomberBlockReason(P, af), `Limite di ${UNIT_CAP} mezzi raggiunto.`);
  for (const u of many) { u.dead = true; idx.delete(u.id); }
  S.ents = S.ents.filter(e => !e.dead);
  // in coda: costo pieno, poi uno solo per lato
  const ev = recordEvents();
  try {
    const res = S.res[P];
    assert.equal(queueBomber(P, af.id), true);
    assert.equal(S.res[P], res - NUKE.cost);
    assert.deepEqual(af.queue[0], { d: { ...NUKE.design }, t: 0, total: NUKE.time, cost: NUKE.cost, bomber: true });
    assert.equal(bomberCount(P), 1);
    assert.equal(bomberBlockReason(P, af), 'Un solo bombardiere strategico alla volta.');
    assert.equal(queueBomber(P, af.id), false);
    assert.equal(S.res[P], res - NUKE.cost);
    assert.ok(ev.of('toast').some(t => t.text === 'Un solo bombardiere strategico alla volta.' && t.kind === 'warn'));
    assert.equal(queueBomber(P, 999999), false, 'aeroporto inesistente');
    // il limite è per lato: il nemico ne può avere uno suo
    S.tech[E].prAIR = S.tech[E].nuke = true;
    assert.equal(bomberCount(E), 0);
    assert.equal(queueBomber(E, eaf.id), true);
    assert.equal(bomberCount(E), 1);
    // annullo: rimborso pieno, si può rimettere in coda
    assert.equal(cancelQueued(af, 0), true);
    assert.equal(S.res[P], res);
    assert.equal(bomberCount(P), 0);
    assert.equal(bomberBlockReason(P, af), null);
    assert.equal(queueBomber(P, af.id), true);
  } finally { ev.stop(); }
});

test('bombardiere: 120 s all’aeroporto, decollo, «Sgancia», attesa di 180 s dopo lo sgancio, rientro senza perdite', () => {
  arena();
  const af = nukeReadyBase(P);
  const ev = recordEvents();
  try {
    assert.equal(queueBomber(P, af.id), true);
    run(NUKE.time - 0.5);
    assert.equal(units(P, u => u.bomber).length, 0, 'non ancora pronto');
    run(1);
    const [b] = units(P, u => u.bomber);
    assert.ok(b, 'il bombardiere è uscito');
    assert.deepEqual([b.air, b.bomber, b.hp, b.max, armorOf(b)], [true, true, NUKE.hp, NUKE.hp, NUKE.armor]);
    const launch = ev.of('nuke').find(n => n.state === 'launch');
    assert.ok(launch && launch.owner === P && launch.id === b.id);
    assert.equal(bomberBlockReason(P, af), 'Un solo bombardiere strategico alla volta.');
    // ordini non validi
    assert.equal(orderNuke(E, b.id, C(32), C(32)), false, 'non è del lato');
    assert.equal(orderNuke(P, b.id, NaN, 10), false);
    assert.equal(orderNuke(P, S.ents.find(e => e.type === 'hq' && e.owner === P).id, C(32), C(32)), false);
    const other = put(P, L_MG, 20, 20);
    assert.equal(orderNuke(P, other.id, C(32), C(32)), false, 'solo il bombardiere');
    // fuori mappa: riportato dentro
    assert.equal(orderNuke(P, b.id, -1000, 1e6), true);
    assert.deepEqual(b.order, { t: 'nuke', x: TILE / 2, y: MH * TILE - TILE / 2 });
    assert.equal(orderNuke(P, b.id, C(32), C(32)), true);
    assert.ok(run(60, 0.05, () => ev.of('nuke').some(n => n.state === 'drop')), 'sgancia');
    const drop = ev.of('nuke').find(n => n.state === 'drop');
    assert.deepEqual([drop.x, drop.y, drop.owner], [C(32), C(32), P]);
    assert.equal(S.nukeReady[P], drop.t + NUKE.cooldown);
    assert.equal(S.nukeReady[E], 0);
    assert.ok(b.spent);
    assert.equal(orderNuke(P, b.id, C(20), C(20)), false, 'dopo lo sgancio non prende altri ordini');
    cmdMove([b], C(50), C(50));
    assert.notEqual(b.order.t, 'move');
    assert.equal(bomberCount(P), 1, 'conta finché rientra');
    // rientra all'aeroporto e sparisce, senza contare come perso; la sua bomba non lo tocca
    const lost = S.stats.lost[P], kills = S.stats.kills[E];
    stepToBoom();
    assert.equal(b.hp, NUKE.hp, 'all’esplosione si è già allontanato');
    assert.ok(edist({ x: drop.x, y: drop.y }, b) >= R);
    let minHp = b.hp;
    assert.ok(run(120, 0.05, () => { minHp = Math.min(minHp, b.hp); return b.dead; }), 'rientra');
    assert.equal(minHp, NUKE.hp, 'nessun danno nemmeno al rientro sopra la zona');
    assert.ok(Math.hypot(b.x - af.x, b.y - af.y) < 13, 'atterra all’aeroporto');
    assert.equal(S.stats.lost[P], lost);
    assert.equal(S.stats.kills[E], kills);
    assert.ok(!ev.of('fx').some(f => f.k === 'boom' && f.kind === 'unit' && f.owner === P), 'nessuna esplosione del bombardiere');
    assert.ok(ev.of('toast').some(t => t.text === 'Il bombardiere strategico è rientrato alla base.'));
    assert.equal(bomberCount(P), 0);
    // attesa
    const wait = S.nukeReady[P] - S.time;
    assert.ok(wait > 0 && wait < NUKE.cooldown);
    assert.equal(bomberBlockReason(P, af), `Il prossimo bombardiere tra ${Math.ceil(wait)} s.`);
    assert.equal(queueBomber(P, af.id), false);
    run(wait - 0.5);
    assert.ok(bomberBlockReason(P, af).startsWith('Il prossimo bombardiere tra'));
    run(1);
    assert.equal(bomberBlockReason(P, af), null);
    assert.equal(queueBomber(P, af.id), true);
  } finally { ev.stop(); }
});

test('bombardiere: si può abbattere (prima dello sgancio nessuna attesa); la contraerea lo preferisce', () => {
  arena();
  const af = nukeReadyBase(E);
  const b = put(E, NUKE.design, 32, 32);
  const tank = put(E, L_MG, 33, 30);
  const aa = put(P, L_MG, 32, 30);
  updateFog();
  assert.equal(nearestEnemy(aa, 6 * TILE, 0), b, 'tra un mezzo a terra più vicino e il bombardiere, il bombardiere');
  assert.ok(edist(aa, tank) < edist(aa, b));
  const ev = recordEvents();
  try {
    kill(b, P, aa.id);
    assert.ok(ev.of('toast').some(t => t.text === 'Bombardiere strategico nemico abbattuto!'));
    assert.equal(S.nukeReady[E], 0);
    assert.equal(bomberCount(E), 0);
    assert.equal(bomberBlockReason(E, af), null);
  } finally { ev.stop(); }
});

// Dopo lo sgancio il bombardiere sceglie la direzione d'uscita che lo porta più lontano (u.egressAng, tenendo conto del
// bordo) e la voce di S.nukes ricorda il suo id (campo bomber): esplosione e radiazione lo saltano. Prima della
// correzione, sganciando vicino al bordo restava incollato al bordo dentro il raggio e la sua bomba lo distruggeva.
test('bombardiere: si salva dalla propria bomba anche vicino al bordo e negli angoli; rientra sopra la zona senza danni', () => {
  for (const [sx, sy, tx, ty] of [[50, 32, 60, 32], [55, 55, 61, 61], [3, 3, 0, 0], [32, 5, 32, 0], [22, 32, 32, 32]]) {
    const what = `da (${sx}, ${sy}) a (${tx}, ${ty})`;
    arena();
    const b = put(P, NUKE.design, sx, sy);
    const lost = S.stats.lost[P], kills = [...S.stats.kills];
    const ev = recordEvents();
    try {
      assert.ok(orderNuke(P, b.id, C(tx), C(ty)), what);
      run(30, 0.05, () => b.spent);
      assert.ok(b.spent && Number.isFinite(b.egressAng), `${what}: direzione d'uscita scelta`);
      assert.equal(S.nukes[0].bomber, b.id, `${what}: la bomba ricorda il suo bombardiere`);
      stepToBoom();
      assert.ok(!b.dead, `${what}: distrutto dalla sua bomba`);
      assert.equal(b.hp, NUKE.hp, `${what}: 900/900 dopo l'esplosione`);
      // rientro alla base senza danni
      assert.ok(run(150, 0.05, () => {
        if (!b.dead) assert.equal(b.hp, NUKE.hp, `${what}: danni durante il rientro`);
        return b.dead;
      }), `${what}: rientra`);
      assert.equal(S.stats.lost[P], lost, `${what}: nessuna perdita`);
      assert.deepEqual(S.stats.kills, kills);
      assert.ok(!ev.of('toast').some(t => t.text.includes('abbattuto')), `${what}: nessun avviso di abbattimento`);
      assert.ok(ev.of('toast').some(t => t.text === 'Il bombardiere strategico è rientrato alla base.'));
    } finally { ev.stop(); }
  }});

test('bombardiere: al rientro attraversa la propria zona radioattiva senza danni', () => {
  arena();
  const hq = S.ents.find(e => e.type === 'hq' && e.owner === P);
  const b = put(P, NUKE.design, 14, 14);
  orderNuke(P, b.id, C(22), C(22));
  stepToBoom();
  const z = S.nukes[0];
  assert.equal(z.bomber, b.id);
  run(10, 0.05, () => S.time >= b.egress);
  // dalla parte opposta al comando: la rotta di rientro passa sul punto d'impatto
  const dx = z.x - hq.x, dy = z.y - hq.y, dl = Math.hypot(dx, dy);
  b.x = z.x + dx / dl * 6 * TILE; b.y = z.y + dy / dl * 6 * TILE;
  let inZone = 0;
  assert.ok(run(60, 0.05, () => {
    if (!b.dead && S.nukes.length && Math.hypot(b.x - z.x, b.y - z.y) < NUKE.fallout.r * TILE) inZone++;
    if (!b.dead) assert.equal(b.hp, NUKE.hp, 'danni nella zona');
    return b.dead;
  }), 'rientra');
  assert.ok(inZone * 0.05 > 2, `è rimasto nella zona ${inZone * 0.05} s`);
});

test('atomica: un altro aereo dello stesso lato dentro il raggio è colpito (immune solo il bombardiere che sgancia)', () => {
  arena();
  const ix = 32, iy = 32, X = C(ix), Y = C(iy);
  const mate = tough(put(P, AIR_RP, ix + 2, iy + 1));
  const mateBomber = tough(put(P, NUKE.design, ix - 2, iy + 2)); // un altro bombardiere del lato, fermo
  const b = put(P, NUKE.design, ix, iy - 10);
  orderNuke(P, b.id, X, Y);
  const before = stepToBoom();
  for (const e of [mate, mateBomber]) {
    const d = edist({ x: X, y: Y }, e);
    near(before.get(e.id) - e.hp, damageAfterArmor(NUKE.dmg * (1 - d / R), armorOf(e)), 1e-6, `${e.bomber ? 'altro bombardiere' : 'aereo'}: danno pieno della regola`);
  }
  assert.equal(b.hp, NUKE.hp);
  // e anche la radiazione
  const h = mate.hp;
  run(5);
  near(h - mate.hp, NUKE.fallout.dps * 5, 0.05, 'radiazione sull’aereo dello stesso lato');
  assert.equal(b.hp, NUKE.hp);
});

test('salvataggio di prima della correzione (voce di S.nukes senza bomber): la bomba danneggia tutti come prima', () => {
  const scene = oldSave => {
    arena();
    const b = put(P, NUKE.design, 22, 32);
    orderNuke(P, b.id, C(32), C(32));
    run(30, 0.05, () => S.nukes.length > 0);
    run(30, 0.05, () => S.nukes[0].t - S.time < 0.1);
    const st = JSON.parse(JSON.stringify(serialize()));
    if (oldSave) for (const n of st.nukes) delete n.bomber;
    loadState(st);
    const bb = S.ents.find(e => e.id === b.id);
    bb.x = C(34); bb.y = C(32); // dentro il raggio all'esplosione
    stepToBoom();
    const afterBoom = bb.dead ? 0 : bb.hp;
    return { boom: afterBoom, bomber: S.nukes[0].bomber };
  };
  const now = scene(false), old = scene(true);
  assert.equal(now.boom, NUKE.hp, 'con il campo bomber: immune');
  assert.ok(old.boom < NUKE.hp, `senza il campo: colpito come gli altri (${old.boom})`);
  assert.ok(!old.bomber, 'il campo non viene inventato al caricamento');
  // zona di un salvataggio vecchio: la radiazione tocca anche il bombardiere
  arena();
  const b = tough(put(P, NUKE.design, 32, 32));
  b.spent = true; b.egress = 0; b.order = { t: 'home' };
  const st = JSON.parse(JSON.stringify(serialize()));
  st.nukes = [{ state: 'zone', owner: P, x: C(32), y: C(32), t: 30, r: NUKE.fallout.r }];
  loadState(st);
  const bb = S.ents.find(e => e.id === b.id);
  const h = bb.hp;
  step(0.05);
  assert.ok(bb.hp < h, 'radiazione sul bombardiere senza il campo bomber');
});

test('bombardiere nemico: allarme al decollo e conto alla rovescia allo sgancio', () => {
  arena();
  const af = nukeReadyBase(E);
  const ev = recordEvents();
  try {
    assert.equal(queueBomber(E, af.id), true);
    assert.ok(!ev.of('toast').length, 'il nemico non riceve avvisi');
    run(NUKE.time + 0.5);
    const b = units(E, u => u.bomber)[0];
    assert.ok(b);
    assert.ok(ev.of('toast').some(t => t.kind === 'bad' && t.text.startsWith('Allarme: un bombardiere atomico nemico è decollato')));
    assert.ok(ev.of('ping').length >= 1);
    orderNuke(E, b.id, C(32), C(32));
    run(60, 0.05, () => b.spent);
    assert.ok(ev.of('toast').some(t => t.kind === 'bad' && t.text.includes(`${NUKE.fall} secondi all’impatto`)));
  } finally { ev.stop(); }
});

/* ---------- esplosione ---------- */

test('atomica: danno 6000 × (1 − d/7 caselle) con la corazza, a entrambi i lati, edifici dal bordo, aerei compresi', () => {
  arena();
  const ix = 32, iy = 32, X = C(ix), Y = C(iy);
  const dummies = [
    tough(put(P, L_RP, ix, iy)), // al centro
    tough(put(P, L_RP, ix + 2, iy - 3)), tough(put(E, L_RP, ix - 2, iy + 3)), // stessa distanza, lati opposti
    tough(put(E, X_RP, ix + 5, iy + 0.5)), // corazza 6
    tough(put(P, AIR_RP, ix - 4, iy - 1)), tough(put(E, AIR_RP, ix + 1, iy + 6)), // aerei
    tough(put(P, L_RP, ix - 6.85, iy)), // quasi sul bordo
    tough(put(E, L_RP, ix, iy - 7.4)), // fuori
  ];
  const lab = tough(makeStruct('lab', E, ix + 6.5, iy - 1, true)); // bordo dentro, centro fuori dal raggio
  const far = tough(makeStruct('lab', P, ix - 12, iy - 1, true));
  assert.ok(edist({ x: X, y: Y }, lab) < R && Math.hypot(lab.x - X, lab.y - Y) >= R, 'prova: il bordo è dentro, il centro no');
  const b = put(P, NUKE.design, ix - 10, iy - 2);
  S.tech[P].nuke = true;
  assert.ok(orderNuke(P, b.id, X, Y));
  const before = stepToBoom();
  for (const e of [...dummies, lab, far]) {
    const d = edist({ x: X, y: Y }, e);
    const exp = d < R ? damageAfterArmor(NUKE.dmg * (1 - d / R), armorOf(e)) : 0;
    near(before.get(e.id) - e.hp, exp, 1e-6, `${e.kind} ${e.owner === P ? 'P' : 'E'} a ${(d / TILE).toFixed(2)} caselle`);
  }
  near(before.get(dummies[0].id) - dummies[0].hp, NUKE.dmg, 1e-9, 'al centro, senza corazza: danno pieno');
  near(before.get(dummies[1].id) - dummies[1].hp, before.get(dummies[2].id) - dummies[2].hp, 1e-9, 'stessa distanza: stesso danno ai due lati');
  assert.ok(before.get(dummies[6].id) - dummies[6].hp > 0, 'appena dentro il bordo: un po’ di danno');
  assert.equal(before.get(dummies[7].id) - dummies[7].hp, 0, 'fuori dal raggio: niente');
  assert.ok(before.get(lab.id) - lab.hp > 0, 'edificio colpito dal bordo');
  assert.equal(far.hp, far.max);
});

test('atomica: distrugge mezzi ed edifici di entrambi i lati, un solo avviso di riepilogo, uccisioni solo dei nemici', () => {
  arena();
  const ix = 32, iy = 32;
  const myUnit = put(P, L_RP, ix + 1, iy), foeUnit = put(E, L_RP, ix - 1, iy);
  const myFac = makeStruct('factory', P, ix - 1, iy + 2, true), foeLab = makeStruct('lab', E, ix + 3, iy - 3, true);
  const b = put(P, NUKE.design, ix - 10, iy);
  const kills = [...S.stats.kills], lost = [...S.stats.lost];
  const ev = recordEvents();
  try {
    orderNuke(P, b.id, C(ix), C(iy));
    stepToBoom();
    for (const e of [myUnit, foeUnit, myFac, foeLab]) assert.ok(e.dead, `${e.type || 'mezzo'} distrutto`);
    assert.equal(S.stats.kills[P] - kills[P], 2, 'i due nemici');
    assert.equal(S.stats.kills[E] - kills[E], 0);
    assert.equal(S.stats.lost[P] - lost[P], 2);
    assert.equal(S.stats.lost[E] - lost[E], 2);
    const toasts = ev.of('toast').map(t => t.text);
    assert.ok(!toasts.includes('Fabbrica distrutta.'), 'niente avvisi uno per uno');
    const sum = toasts.filter(t => t.startsWith('Esplosione atomica'));
    assert.equal(sum.length, 1, toasts.join(' | '));
    assert.ok(sum[0].includes('nemici distrutti: 1 edificio, 1 mezzo') && sum[0].includes('nostre perdite: 1 edificio, 1 mezzo'), sum[0]);
    // le caselle degli edifici distrutti tornano libere
    for (const s of [myFac, foeLab]) assert.equal(occ[s.tx + s.ty * MW], 0);
  } finally { ev.stop(); }
});

test('atomica: la Macchina di Villo sopravvive e l’IA non la sceglie come bersaglio', () => {
  newGame('normale', MISSIONS[0].seed, { mission: 0 });
  S.timers.ai = 1e9;
  const hero = units(P, u => u.hero)[0];
  assert.ok(hero);
  // nukeTarget: da sola la Macchina di Villo vale 0
  const saved = S.ents;
  S.ents = S.ents.filter(e => e.owner !== P || e === hero);
  assert.equal(nukeTarget(E), null);
  S.ents = saved;
  // bomba sulla Macchina di Villo, lanciata dal nemico
  S.tech[E].nuke = true;
  const b = makeUnit(E, NUKE.design, hero.x + 8 * TILE, hero.y);
  assert.ok(orderNuke(E, b.id, hero.x, hero.y));
  hero.gx = hero.x; hero.gy = hero.y;
  // la Macchina di Villo ora colpisce gli aerei (aa 1): la teniamo ferma e senza sparare, o abbatte il bombardiere
  hero.cd = 1e9;
  const before = stepToBoom();
  assert.ok(!hero.dead, 'sopravvive');
  const d = edist({ x: S.nukes[0].x, y: S.nukes[0].y }, hero);
  near(before.get(hero.id) - hero.hp, damageAfterArmor(NUKE.dmg * (1 - d / R), armorOf(hero)), 1e-6, 'danno come per tutti');
  assert.ok(hero.hp > hero.max / 2);
});

/* ---------- zona radioattiva ---------- */

test('zona radioattiva: 8 punti al secondo senza corazza ai soli mezzi entro 4 caselle, per 60 s, poi fallout_end', () => {
  arena();
  const ix = 32, iy = 32;
  // mezzi che non sparano e che non si riparano a vicenda (stesso lato a più di 3 caselle e mezzo)
  const inB = tough(put(P, null, ix, iy - 1)); // geniere
  const inX = tough(put(E, X_RP, ix, iy + 2.5)); // corazza 6
  const inAir = tough(put(E, AIR_RP, ix - 3, iy)); // aereo
  const out = tough(put(P, null, ix + 4.6, iy)); // fuori dalla zona, dentro l'esplosione
  const lab = tough(makeStruct('lab', E, ix - 2, iy - 3, true)); // edificio nella zona
  const weak = put(E, null, ix + 2, iy + 1); weak.hp = weak.max = 5; // muore nell'esplosione
  const b = put(P, NUKE.design, ix, iy - 10); // da nord: non passa sopra l'aereo di prova (lo sposterebbe)
  orderNuke(P, b.id, C(ix), C(iy));
  const ev = recordEvents();
  try {
    stepToBoom();
    const boom = ev.of('nuke').find(n => n.state === 'boom');
    assert.ok(boom);
    const z = S.nukes[0];
    assert.deepEqual([z.state, z.r, z.owner], ['zone', NUKE.fallout.r, P]);
    near(z.t, boom.t + NUKE.fallout.time, 1e-9, 'fine della zona');
    const h0 = new Map([inB, inX, inAir, out, lab].map(e => [e.id, e.hp]));
    run(10);
    for (const e of [inB, inX, inAir]) near(h0.get(e.id) - e.hp, NUKE.fallout.dps * 10, 0.05, `${e.builder ? 'geniere' : e.air ? 'aereo' : 'Mammut'}: 8 al secondo`);
    assert.equal(out.hp, h0.get(out.id), 'fuori dalla zona: niente');
    assert.equal(lab.hp, h0.get(lab.id), 'edifici: niente');
    assert.ok(weak.dead);
    assert.ok(run(NUKE.fallout.time, 0.05, () => ev.of('nuke').some(n => n.state === 'fallout_end')), 'la zona finisce');
    const end = ev.of('nuke').find(n => n.state === 'fallout_end');
    near(end.t, boom.t + NUKE.fallout.time, 0.051, 'dura 60 s');
    assert.deepEqual([end.owner, end.x, end.y], [P, C(ix), C(iy)]);
    near(h0.get(inX.id) - inX.hp, NUKE.fallout.dps * NUKE.fallout.time, 0.5, 'in tutto 480 punti');
    assert.equal(S.nukes.length, 0);
    const h1 = inX.hp;
    run(5);
    assert.equal(inX.hp, h1, 'dopo la fine nessun danno');
  } finally { ev.stop(); }
});

test('zona radioattiva: chi muore di radiazione conta come ucciso da chi ha sganciato', () => {
  arena();
  const b = put(P, NUKE.design, 22, 32);
  orderNuke(P, b.id, C(32), C(32));
  stepToBoom();
  const victim = put(E, null, 33, 32); victim.hp = 3;
  const k = S.stats.kills[P];
  run(1);
  assert.ok(victim.dead);
  assert.equal(S.stats.kills[P], k + 1);
});

test('eventi nuke nell’ordine launch → drop → boom → fallout_end, con i tempi giusti', () => {
  arena();
  const af = nukeReadyBase(P);
  const ev = recordEvents();
  try {
    queueBomber(P, af.id);
    run(NUKE.time + 0.5);
    const b = units(P, u => u.bomber)[0];
    orderNuke(P, b.id, C(30), C(28));
    run(200, 0.05, () => ev.of('nuke').some(n => n.state === 'fallout_end'));
    const n = ev.of('nuke');
    assert.deepEqual(n.map(e => e.state), ['launch', 'drop', 'boom', 'fallout_end']);
    assert.ok(n.every(e => e.owner === P && Number.isFinite(e.t)));
    const [launch, drop, boom, end] = n;
    assert.ok(launch.t < drop.t);
    assert.equal(drop.impact, drop.t + NUKE.fall);
    assert.ok(boom.t >= drop.impact && boom.t < drop.impact + 0.051, `boom a ${boom.t}, impatto ${drop.impact}`);
    assert.equal(boom.r, NUKE.radius);
    assert.deepEqual([drop.x, drop.y, boom.x, boom.y], [C(30), C(28), C(30), C(28)]);
    near(end.t - boom.t, NUKE.fallout.time, 0.051, 'zona di 60 s');
    // ping sul punto d'impatto allo sgancio
    assert.ok(ev.of('ping').some(p => p.x === C(30) && p.y === C(28)));
  } finally { ev.stop(); }
});

/* ---------- salvataggi ---------- */

// La stessa scena giocata con o senza salvataggi e ricariche durante la caduta, durante la zona e mentre il
// bombardiere rientra: con Math.random a seme deve finire allo stesso modo.
function nukeScene(reloads) {
  const restore = seedRandom(77);
  const ev = recordEvents();
  try {
    arena();
    const af = nukeReadyBase(P);
    tough(put(P, null, 32, 31)); tough(put(E, X_RP, 32, 34.5)); tough(put(E, AIR_RP, 29, 32));
    tough(makeStruct('lab', E, 37, 30, true));
    const b = put(P, NUKE.design, 32, 22);
    orderNuke(P, b.id, C(32), C(32));
    const bid = b.id;
    run(60, 0.05, () => S.nukes.length > 0);
    run(2);
    const checks = [];
    if (reloads) {
      const f = JSON.parse(JSON.stringify(S.nukes));
      reload();
      checks.push(['caduta', f, JSON.parse(JSON.stringify(S.nukes))]);
      assert.equal(S.nukes[0].state, 'fall');
      assert.ok(S.ents.find(e => e.id === bid).spent, 'il bombardiere resta «sganciato»');
    }
    run(20);
    if (reloads) {
      const f = JSON.parse(JSON.stringify(S.nukes)), ready = [...S.nukeReady];
      reload();
      assert.equal(S.nukes[0].state, 'zone');
      checks.push(['zona', f, JSON.parse(JSON.stringify(S.nukes))], ['attesa', ready, [...S.nukeReady]]);
    }
    run(50);
    return { checks, hp: S.ents.map(e => [e.id, e.dead ? 'morto' : e.hp]), nukes: ev.of('nuke'), ready: [...S.nukeReady], bomber: !!S.ents.find(e => e.id === bid), time: S.time, af: af.id };
  } finally { ev.stop(); restore(); }
}

test('salvataggio e ricarica durante la caduta e la zona: la partita continua identica', () => {
  const a = nukeScene(false), b = nukeScene(true);
  for (const [what, x, y] of b.checks) assert.deepEqual(y, x, `${what}: salvato e ricaricato uguale`);
  assert.deepEqual(b.nukes.map(n => n.state), ['drop', 'boom', 'fallout_end']);
  assert.deepEqual(b.nukes, a.nukes, 'stessi eventi agli stessi tempi');
  assert.deepEqual(b.hp, a.hp, 'stessi punti struttura');
  assert.deepEqual(b.ready, a.ready);
  assert.equal(b.bomber, false, 'il bombardiere è rientrato anche dopo le ricariche');
});

test('salvataggio di prima dell’atomica: nukes [] e nukeReady [0, 0]; aerei riconosciuti dal progetto', () => {
  arena();
  const a = put(P, AIR_MG, 30, 30), b = put(E, NUKE.design, 40, 40), g = put(P, L_MG, 31, 31);
  const st = JSON.parse(JSON.stringify(serialize()));
  delete st.nukes; delete st.nukeReady;
  for (const e of st.ents) { delete e.air; delete e.bomber; }
  loadState(st);
  assert.deepEqual(S.nukes, []);
  assert.deepEqual(S.nukeReady, [0, 0]);
  const byId = id => S.ents.find(e => e.id === id);
  assert.deepEqual([byId(a.id).air, byId(a.id).bomber], [true, false]);
  assert.deepEqual([byId(b.id).air, byId(b.id).bomber], [true, true]);
  assert.deepEqual([byId(g.id).air, byId(g.id).bomber], [false, false]);
  assert.doesNotThrow(() => run(5));
  // valori strani
  for (const [v, exp] of [[[5], [0, 0]], [['7', null], [7, 0]], ['x', [0, 0]], [[1, 2, 3], [0, 0]]]) {
    const s2 = JSON.parse(JSON.stringify(serialize()));
    s2.nukeReady = v; s2.nukes = 'rotto';
    loadState(s2);
    assert.deepEqual(S.nukeReady, exp, JSON.stringify(v));
    assert.deepEqual(S.nukes, []);
  }
});

/* ---------- IA ---------- */

test('nukeTarget: almeno 900 di valore, mai a meno di 9 caselle dagli edifici propri', () => {
  arena();
  const myHq = S.ents.find(e => e.type === 'hq' && e.owner === P);
  // il comando del giocatore da solo vale 1200: bersaglio, sul comando
  const t0 = nukeTarget(E);
  assert.ok(t0 && t0.value >= AI_AIR.nukeMin);
  assert.deepEqual([t0.x, t0.y], [myHq.x, myHq.y]);
  // sotto la soglia: una torretta (110) e un laboratorio (150) non bastano
  myHq.dead = true; idx.delete(myHq.id); S.ents = S.ents.filter(e => !e.dead);
  makeStruct('tower', P, 30, 30, true); makeStruct('lab', P, 32, 30, true);
  assert.equal(nukeTarget(E), null, 'sotto 900 niente bomba');
  assert.equal(AI_AIR.nukeMin, 900);
  // un gruppo che vale abbastanza
  for (const [x, y] of [[29, 33], [32, 33], [29, 35], [32, 35], [26, 33], [35, 33]]) makeStruct('factory', P, x, y, true);
  const ok = nukeTarget(E);
  assert.ok(ok && ok.value >= 900, 'sei fabbriche vicine bastano');
  // un edificio proprio in mezzo al gruppo: tutti i punti sono troppo vicini
  const mine = makeStruct('tower', E, 31, 32, true);
  assert.equal(nukeTarget(E), null);
  // spostato a 9 caselle e poco più: se c'è un punto, è lontano almeno 9 caselle dall'edificio
  mine.dead = true; idx.delete(mine.id); S.ents = S.ents.filter(e => !e.dead);
  const hits = [];
  for (const tx of [38, 40, 42, 44, 46, 48, 52]) {
    const m = makeStruct('tower', E, tx, 34, true);
    const t = nukeTarget(E);
    hits.push(!!t);
    if (t) {
      const safe = (NUKE.radius + AI_AIR.safe) * TILE;
      for (const s of S.ents.filter(e => e.owner === E && e.kind === 'struct')) assert.ok(edist(t, s) > safe, `torretta a x=${tx}: punto a ${(edist(t, s) / TILE).toFixed(2)} caselle`);
    }
    m.dead = true; idx.delete(m.id); S.ents = S.ents.filter(e => !e.dead);
  }
  assert.ok(hits.includes(true) && hits.includes(false), `la distanza dalla torretta decide (${hits})`);
  assert.ok(nukeTarget(E), 'senza la torretta il bersaglio torna');
});

// Il Direttorio con tutte le ricerche e gasolio in abbondanza, contro il giocatore guidato dall'IA.
function richEnemy(diff, mission, seconds, air) {
  const restore = seedRandom(7);
  const ev = recordEvents();
  let dropSafe = null, airMax = 0;
  const off = onEvent((type, d) => {
    if (type === 'nuke' && d.state === 'drop' && d.owner === E) {
      dropSafe = Math.min(...S.ents.filter(e => !e.dead && e.owner === E && e.kind === 'struct').map(s => edist(d, s))) / TILE;
    }
  });
  try {
    newGame(diff, mission != null ? MISSIONS[mission].seed : 12345, mission != null ? { mission, autoplay: true } : { autoplay: true });
    for (const t of TECH) S.tech[E][t.id] = true;
    S.res[E] = 3000;
    if (air != null) S.ecfg.air = air;
    run(seconds, 0.05, () => { airMax = Math.max(airMax, S.ents.filter(e => !e.dead && e.owner === E && e.air).length); return false; });
    return {
      time: S.time, airMax, dropSafe,
      fields: ev.of('placed').filter(p => p.owner === E && p.type === 'airfield').length,
      nukes: ev.of('nuke').filter(n => n.owner === E).map(n => n.state),
    };
  } finally { off(); ev.stop(); restore(); }
}

test('IA a «Veterano»: con il livello IV costruisce l’aeroporto e sgancia lontano dai propri edifici', () => {
  const r = richEnemy('normale', null, 300);
  assert.ok(r.fields >= 1, 'aeroporto');
  assert.ok(r.airMax >= 1, 'aerei in campo');
  assert.ok(r.nukes.includes('launch') && r.nukes.includes('drop'), r.nukes.join(','));
  assert.ok(r.dropSafe > NUKE.radius + AI_AIR.safe, `sgancio a ${r.dropSafe} caselle dal suo edificio più vicino`);
});

test('IA a «Recluta»: niente aeroporto, aerei né atomica anche con tutte le ricerche', () => {
  const r = richEnemy('facile', null, 600);
  assert.ok(r.time > 300, `la partita dura abbastanza (${r.time} s)`);
  assert.deepEqual([r.fields, r.airMax, r.nukes.length], [0, 0, 0]);
});

test('campagna: il nemico non usa aerei né atomica (S.ecfg.air falso), anche con tutte le ricerche', () => {
  const r = richEnemy('normale', 6, 600);
  assert.ok(r.time >= 400, `la partita dura abbastanza (${r.time} s)`);
  assert.deepEqual([r.fields, r.airMax, r.nukes.length], [0, 0, 0]);
  newGame('difficile', MISSIONS[7].seed, { mission: 7 });
  assert.equal(S.ecfg.air, false);
  // controllo: con air acceso, nella stessa missione l'aeroporto arriva
  const c = richEnemy('normale', 6, 600, true);
  assert.ok(c.fields >= 1, 'con air vero l’aeroporto c’è');
});

/* ---------- campagna già finita ---------- */

test('completeCampaign: 8 missioni vinte, tutte le ricerche, progetti senza doppioni, Villo Asso, tre veterani', () => {
  const c = completeCampaign();
  assert.equal(c.unlocked, MISSIONS.length);
  assert.deepEqual(c.done, MISSIONS.map(m => m.id));
  assert.equal(MISSIONS.length, 8);
  assert.deepEqual(Object.keys(c.tech).sort(), TECH.map(t => t.id).sort());
  assert.ok(c.tech.nuke && c.tech.prAIR && c.tech.wAA);
  const key = d => `${d.c}/${d.p}/${d.w}`;
  assert.equal(new Set(c.designs.map(key)).size, c.designs.length, 'nessun doppione');
  for (const d of [...DEFAULT_DESIGNS, ...COMPLETE_DESIGNS]) assert.ok(c.designs.some(x => key(x) === key(d)), key(d));
  for (const d of c.designs) {
    assert.ok(validDesign(d), key(d));
    for (const part of [CHASSIS[d.c], PROPS[d.p], WEAPONS[d.w]]) assert.ok(!part.req || c.tech[part.req], `${key(d)}: ${part.req}`);
  }
  assert.ok(COMPLETE_DESIGNS.some(d => d.p === 'AIR') && COMPLETE_DESIGNS.some(d => d.w === 'AA'), 'anche aerei e contraerea');
  assert.equal(c.hero.rank, RANKS.length - 1);
  assert.ok(c.hero.xp >= RANKS[RANKS.length - 1].kills);
  assert.equal(c.veterans.length, VETERANS_MAX);
  for (const v of c.veterans) { assert.equal(v.rank, VETERANS_RANK); assert.equal(v.xp, RANKS[VETERANS_RANK].kills); assert.ok(validDesign(v.d)); }
  assert.deepEqual(c.best, {}, 'niente tempi inventati');
  assert.deepEqual(normalizeCampaign(c), c, 'stato già normalizzato');
  assert.deepEqual(completeCampaign(c), c, 'idempotente');
  assert.deepEqual(completeCampaign(newCampaign()), c);
  // tutte le missioni si possono giocare e partono con le ricerche e la Macchina di Villo da Asso
  const sum = campaignSummary(c);
  assert.deepEqual([sum.finished, sum.completed, sum.next], [true, MISSIONS.length, null]);
  for (let i = 0; i < MISSIONS.length; i++) assert.ok(canPlayMission(c, i));
  startMission(c, 7);
  assert.equal(S.tech[P].nuke, true);
  assert.equal(units(P, u => u.hero)[0].rank, RANKS.length - 1);
  assert.equal(units(P, u => !u.hero && u.rank === VETERANS_RANK).length, VETERANS_MAX);
});

test('completeCampaign: tiene migliori tempi, progetti, veterani e Villo più forti; non modifica l’argomento', () => {
  const src = {
    v: 1, unlocked: 3, done: ['testa-di-ponte', 'pozzi-del-guado'], tech: { chM: true, bogus: true },
    designs: [{ c: 'L', p: 'W', w: 'MG' }, { c: 'M', p: 'HT', w: 'HMG' }, { c: 'X', p: 'V', w: 'FL' }, { c: 'BMB', p: 'AIR', w: 'NUKE' }],
    best: { 'testa-di-ponte': 400, 'pozzi-del-guado': 610 },
    veterans: [{ d: { c: 'X', p: 'TR', w: 'CN105' }, rank: 3, xp: 14 }, { d: { c: 'M', p: 'W', w: 'AT' }, rank: 2, xp: 7 }],
    hero: { rank: 3, xp: 25 },
  };
  const copy = structuredClone(src);
  const c = completeCampaign(src);
  assert.deepEqual(src, copy, 'l’argomento non cambia');
  assert.deepEqual(c.best, src.best);
  assert.deepEqual(c.hero, { rank: 3, xp: 25 }, 'Villo più esperta resta com’è');
  const key = d => `${d.c}/${d.p}/${d.w}`;
  assert.ok(c.designs.some(d => key(d) === 'X/V/FL'), 'i progetti propri restano');
  assert.ok(!c.designs.some(d => d.c === 'BMB'), 'niente bombardiere tra i progetti');
  assert.equal(c.designs.filter(d => key(d) === 'M/HT/HMG').length, 1, 'senza doppioni');
  assert.equal(c.veterans.length, VETERANS_MAX);
  assert.deepEqual(c.veterans[0], src.veterans[0], 'l’asso viene per primo');
  assert.deepEqual(c.veterans[1], src.veterans[1]);
  assert.equal(c.veterans[2].rank, VETERANS_RANK);
  assert.ok(!('bogus' in c.tech));
  assert.deepEqual(completeCampaign(c), c, 'idempotente');
  assert.deepEqual(normalizeCampaign(c), c);
  for (const bad of [null, undefined, 42, 'x', []]) assert.deepEqual(completeCampaign(bad), completeCampaign(), String(bad));
});
