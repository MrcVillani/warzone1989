// Ordini e azioni: li usano sia il giocatore (dal client) sia l'IA nemica.
import { TILE, MW, MH, P, E, BUILDABLE, STRUCTS, TECH, TECH_BY, TIERS, TIER_GATE, UNIT_CAP, BUILDER, WEAPONS, PROPS, NUKE, SANDBOX, isHeroDesign, isBomberDesign, isBossDesign } from './data.js';
import { S, terr, occ, depIdx, explored, idx, emit, ent, makeStruct, markOcc, dStats, enemyCfg, weaponOf, canHit, railMask } from './world.js';
import { pathTo, formation } from './path.js';
import { completeStruct } from './sim.js';
import { ftile, gridRef } from './util.js';

export function setIdle(u) { u.order = { t: 'idle' }; u.path = null; u.gx = u.x; u.gy = u.y; }

// Il bombardiere che ha già sganciato (spent) rientra da solo e non prende ordini.
export function cmdMove(units, wx, wy, amove) {
  units = units.filter(u => !u.spent);
  if (!units.length) return;
  const tiles = formation(ftile(wx), ftile(wy), units.length, units.every(u => u.water), units.every(u => u.air));
  const list = units.slice().sort((a, b) => ((a.x - wx) ** 2 + (a.y - wy) ** 2) - ((b.x - wx) ** 2 + (b.y - wy) ** 2));
  const used = new Set();
  for (const u of list) {
    let best = -1, bd = 1e18;
    for (let k = 0; k < tiles.length; k++) {
      if (used.has(k)) continue;
      const t = tiles[k], d = ((t[0] + 0.5) * TILE - u.x) ** 2 + ((t[1] + 0.5) * TILE - u.y) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    const t = best < 0 ? [ftile(wx), ftile(wy)] : tiles[best]; used.add(best);
    const x = (t[0] + 0.5) * TILE, y = (t[1] + 0.5) * TILE;
    u.order = amove && !u.builder ? { t: 'amove', x, y } : { t: 'move', x, y };
    if (!amove) u.tgt = 0;
    pathTo(u, x, y); u.gx = x; u.gy = y;
  }
}
// I genieri, i mezzi con modulo riparazione e il bombardiere non attaccano: l'ordine li lascia come sono; così pure i
// mezzi la cui arma non può colpire il bersaglio (un aereo senza `aa`, o un bersaglio a terra per la sola contraerea).
// La Vecchia di Villo accetta l'ordine contro un boss: lo raggiunge e gli tira il cazzotto.
export function cmdAttack(units, t) {
  for (const u of units) {
    if (u.builder || u.bomber || u.boss || (u.d && WEAPONS[u.d.w].heal) || (!canHit(weaponOf(u), t, u) && !(u.vecchia && t.boss))) continue;
    u.order = { t: 'attack', id: t.id }; u.tgt = t.id; u.path = null; u.chaseT = 0;
  }
}
export function cmdBuild(builders, s) { for (const b of builders) { if (!b.builder) continue; b.order = { t: 'build', id: s.id }; b.path = null; b.bfails = 0; } }
export function cmdStop(units) { for (const u of units) setIdle(u); }

// margin: caselle libere richieste attorno all'edificio (l'IA usa 1 per non murarsi da sola).
export function canPlace(owner, type, tx, ty, margin = 0) {
  const D = STRUCTS[type];
  if (type === 'pump') {
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return false;
    const i = tx + ty * MW; return depIdx[i] >= 0 && !occ[i] && (owner === E || !!explored[i]);
  }
  for (let y = ty - margin; y < ty + D.h + margin; y++) for (let x = tx - margin; x < tx + D.w + margin; x++) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) return false;
    const i = x + y * MW, v = terr[i];
    if (!BUILDABLE[v]) return false;
    if (occ[i]) return false;
    const inside = x >= tx && x < tx + D.w && y >= ty && y < ty + D.h;
    if (inside && depIdx[i] >= 0) return false;
    if (inside && railMask && railMask[i]) return false; // operazioni: sulla ferrovia passa il treno
    if (inside && owner === P && !explored[i]) return false;
    if (!inside && depIdx[i] >= 0 && type !== 'tower') return false;
  }
  return true;
}
// Nel poligono di prova (S.sandbox) non costa nulla e l'edificio nasce finito: eventi placed e subito built.
export function placeStruct(owner, type, tx, ty) {
  const D = STRUCTS[type];
  if (D.req && !S.tech[owner][D.req]) return null;
  if (S.sandbox) {
    if (!canPlace(owner, type, tx, ty)) return null;
    const s = makeStruct(type, owner, tx, ty, true);
    emit('placed', { owner, id: s.id, type });
    completeStruct(s);
    return s;
  }
  if (S.res[owner] < D.cost || !canPlace(owner, type, tx, ty)) return null;
  S.res[owner] -= D.cost;
  const s = makeStruct(type, owner, tx, ty, false);
  emit('placed', { owner, id: s.id, type });
  return s;
}
// Smonta un edificio fuori dal combattimento: libera le caselle, ferma i genieri che ci lavoravano e, se non era
// finito, restituisce tutto il costo. Niente eventi, niente effetti, niente statistiche di perdite.
export function demolish(s) {
  if (!s || s.dead || s.kind !== 'struct') return false;
  s.dead = true; idx.delete(s.id); markOcc(s, 0);
  if (s.built < 1) S.res[s.owner] += STRUCTS[s.type].cost;
  for (const u of S.ents) if (u.kind === 'unit' && !u.dead && u.order.t === 'build' && u.order.id === s.id) setIdle(u);
  return true;
}
// Mezzi che contano per UNIT_CAP: quelli in campo e quelli in coda; la Macchina di Villo non conta.
export function unitCount(owner) {
  return S.ents.filter(e => e.owner === owner && e.kind === 'unit' && !e.dead && !e.hero).length
    + S.ents.reduce((a, e) => a + (e.owner === owner && e.queue ? e.queue.length : 0), 0);
}
// d = progetto del mezzo, oppure null per un geniere (solo dal comando). La Macchina di Villo non si produce; il
// bombardiere strategico si mette in coda con queueBomber. I progetti con una propulsione che vola (PROPS[].air) si
// producono solo all'aeroporto, e l'aeroporto produce solo quelli: altrimenti false, con un avviso al giocatore.
export function enqueue(s, d, owner) {
  if (s.built < 1 || s.queue.length >= 5 || isHeroDesign(d) || isBomberDesign(d) || isBossDesign(d)) return false;
  const air = !!(d && PROPS[d.p] && PROPS[d.p].air);
  if (s.type === 'airfield' ? !air : air) {
    if (owner === P) emit('toast', { text: air ? 'I mezzi con i rotori si producono all’aeroporto.' : 'L’aeroporto produce solo mezzi con i rotori.', kind: 'warn' });
    return false;
  }
  if (unitCount(owner) >= UNIT_CAP) { if (owner === P) emit('toast', { text: `Limite di ${UNIT_CAP} mezzi raggiunto.`, kind: 'warn' }); return false; }
  let cost, total;
  if (d) { const st = dStats(d, owner); cost = st.cost; total = st.time; } else { cost = BUILDER.cost; total = BUILDER.time; }
  // Poligono di prova: gratis, e il mezzo esce dopo SANDBOX.gap secondi.
  if (S.sandbox) { cost = 0; total = SANDBOX.gap; }
  if (S.res[owner] < cost) return false;
  S.res[owner] -= cost;
  s.queue.push({ d: d ? { c: d.c, p: d.p, w: d.w } : null, t: 0, total, cost });
  return true;
}
/* ---------- bomba atomica ---------- */
// Bombardieri strategici del lato: in campo (anche quello che rientra) e in coda negli aeroporti.
export function bomberCount(owner) {
  let n = 0;
  for (const e of S.ents) {
    if (e.dead || e.owner !== owner) continue;
    if (e.kind === 'unit' && e.bomber) n++;
    else if (e.queue) n += e.queue.filter(q => q.bomber).length;
  }
  return n;
}
// Perché il lato non può mettere in coda un bombardiere strategico all'aeroporto s (frase breve), oppure null se può.
// Senza s controlla solo ricerca, limite e attesa.
// Nel poligono di prova (S.sandbox) niente limite di uno per lato, niente attesa e niente costo.
export function bomberBlockReason(owner, s) {
  const sb = !!S.sandbox;
  if (!S.tech[owner].nuke) return `Serve ${TECH_BY.nuke.name}.`;
  if (!sb && bomberCount(owner) >= NUKE.max) return 'Un solo bombardiere strategico alla volta.';
  const wait = sb ? 0 : (S.nukeReady ? S.nukeReady[owner] : 0) - S.time;
  if (wait > 0) return `Il prossimo bombardiere tra ${Math.ceil(wait)} s.`;
  if (s) {
    if (s.dead || s.type !== 'airfield' || s.owner !== owner) return 'Il bombardiere si produce all’aeroporto.';
    if (s.built < 1) return 'L’aeroporto non è finito.';
    if (s.queue.length >= 5) return 'Coda piena.';
  }
  if (unitCount(owner) >= UNIT_CAP) return `Limite di ${UNIT_CAP} mezzi raggiunto.`;
  if (!sb && S.res[owner] < NUKE.cost) return `Servono ${NUKE.cost} di gasolio.`;
  return null;
}
// Mette in coda il bombardiere strategico all'aeroporto airfieldId (id dell'edificio): costo e tempo da NUKE. La voce
// della coda è {d: NUKE.design, t, total, cost, bomber: true}; si annulla con cancelQueued come le altre (rimborso
// pieno). Restituisce true se è in coda; altrimenti false, con un avviso al giocatore.
export function queueBomber(owner, airfieldId) {
  const s = ent(airfieldId), why = bomberBlockReason(owner, s || { dead: true });
  if (why) { if (owner === P) emit('toast', { text: why, kind: 'warn' }); return false; }
  const cost = S.sandbox ? 0 : NUKE.cost;
  S.res[owner] -= cost;
  s.queue.push({ d: { ...NUKE.design }, t: 0, total: S.sandbox ? SANDBOX.gap : NUKE.time, cost, bomber: true });
  return true;
}
// Ordine «Sgancia»: il bombardiere `id` del lato vola in linea retta sul punto (x, y) in pixel (riportato dentro la
// mappa) e sgancia la bomba. false se il mezzo non è un bombardiere del lato pronto (vivo e non ancora sganciato).
export function orderNuke(owner, id, x, y) {
  const u = ent(id);
  if (!u || u.dead || u.owner !== owner || !u.bomber || u.spent || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  x = Math.max(TILE / 2, Math.min(MW * TILE - TILE / 2, x)); y = Math.max(TILE / 2, Math.min(MH * TILE - TILE / 2, y));
  u.order = { t: 'nuke', x, y }; u.tgt = 0; u.path = null; u.blind = 0;
  if (owner === P) emit('toast', { text: `Bombardiere in volo verso il settore ${gridRef(ftile(x), ftile(y))}.`, kind: '' });
  return true;
}
export function cancelQueued(s, i) {
  if (!s || !s.queue[i]) return false;
  S.res[s.owner] += s.queue[i].cost; s.queue.splice(i, 1); return true;
}
export function researching(owner, id) { return S.ents.some(e => e.owner === owner && e.type === 'lab' && !e.dead && e.rs && e.rs.id === id); }
// Ricerche completate da un lato a un certo livello.
export function tierDone(owner, tier) { let n = 0; for (const t of TECH) if (t.tier === tier && S.tech[owner][t.id]) n++; return n; }
// Livello massimo ricercabile da un lato: in missione S.maxTier per il giocatore e S.ecfg.maxTier per il nemico;
// in schermaglia 4 (tutti). Le ricerche già completate oltre il limite (portate dalla campagna) restano valide.
export function tierCap(owner) {
  if (!S) return 4;
  const v = owner === P ? S.maxTier : S.ecfg && S.ecfg.maxTier;
  return v == null ? 4 : v;
}
// Il livello è aperto: entro tierCap; il I sempre, gli altri con almeno TIER_GATE ricerche completate del livello precedente.
export function tierAvail(owner, tier) { return tier <= tierCap(owner) && (tier <= 1 || tierDone(owner, tier - 1) >= TIER_GATE); }
// Perché una ricerca non si può avviare (frase breve), oppure null se si può (gasolio e laboratorio a parte).
export function techBlockReason(owner, id) {
  const T = TECH_BY[id];
  if (!T) return 'Ricerca sconosciuta.';
  if (S.tech[owner][id]) return 'Già completata.';
  if (researching(owner, id)) return 'In corso.';
  if (T.tier > tierCap(owner)) return `Non disponibile in questa missione (livello max ${TIERS[tierCap(owner) - 1]}).`;
  if (!tierAvail(owner, T.tier)) return `Servono ${TIER_GATE} ricerche di livello ${TIERS[T.tier - 2]} (${tierDone(owner, T.tier - 1)}/${TIER_GATE}).`;
  const miss = T.req.filter(r => !S.tech[owner][r]);
  if (miss.length) return `Serve ${miss.map(r => TECH_BY[r].name).join(', ')}.`;
  return null;
}
export function techAvail(owner, id) { return techBlockReason(owner, id) === null; }
export function startResearch(owner, lab, id) {
  const T = TECH_BY[id];
  if (!lab || lab.dead || lab.type !== 'lab' || lab.owner !== owner || lab.built < 1 || lab.rs) return false;
  if (!techAvail(owner, id) || S.res[owner] < T.cost) return false;
  // Poligono di prova: gratis e immediata (finisce al passo dopo).
  if (S.sandbox) { lab.rs = { id, t: 0, total: 0 }; return true; }
  S.res[owner] -= T.cost;
  lab.rs = { id, t: 0, total: T.time * (owner === E ? enemyCfg().rs : 1) };
  return true;
}
