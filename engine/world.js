// Stato della partita, entità, visibilità ed eventi verso il client.
// Le variabili esportate con `let` sono binding "vivi": chi le importa legge sempre il valore attuale,
// ma solo questo modulo le riassegna.
import { TILE, MW, MH, N, P, E, B0, B1, ROAD, STRUCTS, CHASSIS, PROPS, WEAPONS, DIFF, BUILDER, TECH_BY, TOWER_MG, TOWER_CN, TOWER_CN75, TOWER_AA, BUNKER_W, NUKE, SANDBOX, isBomberDesign, DEFAULT_DESIGNS, MISSIONS, WEATHER, WEATHER_MODES, WEATHER_VAR, SIGHT, RANKS, HERO, HERO_W, HERO_POWER, isHeroDesign, missionOf, BOSSES, BOSS_RULES, BOSS_DESIGN, isBossDesign, OPERATION_HERO_LEVEL, operationOf } from './data.js';
import { genMap, missionMap } from './map.js';
import { MAP_BY, drawnMap } from './maps/index.js';
import { setupMission } from './mission.js';
import { setupSandbox, normalizeSandbox } from './sandbox.js';
import { setupOperation } from './operation.js';
import { formation } from './path.js';
import { ftile, mulberry32 } from './util.js';

export let S = null;
export let terr = null, deposits = [], depIdx = null, occ = null, vis = null, explored = null;
// visE: caselle viste dal Direttorio; si calcola e conta solo con la vista ridotta dal meteo (nebbia).
let visE = null;
// bases: centri dei due comandi della mappa ([P, E]): B0 e B1 sulla mappa generata, quelli del disegno sulle mappe
// disegnate. hasRoad: la mappa ha strade (solo allora A* tiene conto della velocità sulla strada).
export let bases = [B0, B1], hasRoad = false;
// railMask: caselle della ferrovia dove non si costruisce (solo nelle operazioni su una mappa con la ferrovia, null
// altrove). railGeo: tracciato della ferrovia della mappa disegnata in pixel (null se la mappa non ne ha), vedi railAt.
export let railMask = null;
let railGeo = null;
export const idx = new Map();
export const proj = [];

/* ---------- eventi ----------
   Il motore non disegna e non conosce il DOM: comunica con il client tramite eventi.
   toast {text, kind} · ping {x, y} · fx {k, ...} · world {} · fog {} · end {won}
   fx con k = 'flash': anche w (chiave dell'arma in WEAPONS; per torrette e bunker quella usata) e owner (chi spara);
   fx con k = 'flame' {x1, y1, x2, y2, r, owner}: getto del lanciafiamme (r = raggio dell'area in pixel);
   fx con k = 'repair' {x1, y1, x2, y2, owner}: raggio del modulo riparazione dal mezzo che ripara a quello riparato;
   fx con k = 'boom': anche owner e kind: 'unit' o 'struct' per la distruzione di un'entità (owner = lato
   dell'entità distrutta), 'shot' per l'esplosione di un proiettile (owner = lato del tiratore).
   unit {owner, id, x, y}: una fabbrica o il comando consegnano un mezzo (anche un geniere).
   built {owner, id, type}: un edificio è finito (non per quelli che nascono già pronti, come il comando iniziale).
   research {owner, id}: una ricerca è completata (id della ricerca in TECH).
   placed {owner, id, type}: un cantiere è stato piazzato (solo se il piazzamento riesce).
   objective {type, progress, target, text, done}: l'avanzamento dell'obiettivo della missione è cambiato (solo in
   campagna, al più due volte al secondo).
   end {won, reason}: fine partita; reason: 'objective' (obiettivo della missione raggiunto), 'destroyed' (un lato ha
   perso comando, fabbriche e genieri: la vittoria in schermaglia e ogni sconfitta), 'time' (tempo della missione
   scaduto).
   weather {from, to}: il meteo è cambiato a partita in corso (chiavi di WEATHER); non parte all'avvio né al caricamento.
   rank {id, owner, rank, x, y}: un mezzo è stato promosso (rank = nuovo grado, indice in RANKS).
   hero {state, x, y}: la Macchina di Villo è stata distrutta ('down'; vecchia: true se era la Vecchia di Villo) o è tornata
   accanto al comando ('back'); 'vecchia' (in più eid): è arrivata la Vecchia di Villo; 'laser' e poi 'punch' (in più
   boss = chiave di BOSSES, eid = id del boss, t = durata della fase in secondi): colpo finale della Vecchia ferma,
   prima il megalaser e poi il cazzotto; alla fine il boss manda boss 'down' con by: 'punch'.
   I colpi della Macchina di Villo portano in più hero: true e, per il colpo grosso, big: true negli fx 'flash' (che
   ha anche tx, ty: il punto colpito) e 'boom'; quelli della Vecchia di Villo hero: true e vecchia: true.
   nuke {state, owner, x, y, t}: bomba atomica (owner = lato che la usa, t = S.time dell'evento). state: 'launch' (il
   bombardiere esce dall'aeroporto: x, y = il bombardiere, in più id), 'drop' (sganciata: x, y = punto d'impatto, in
   più impact = secondo di gioco dell'esplosione), 'boom' (esplosione: x, y, in più r = raggio in caselle), 'fallout_end'
   (fine della zona radioattiva).
   boss {id, eid, state, phase, part, x, y}: superboss delle operazioni (id = chiave di BOSSES, eid = id dell'entità,
   phase = fase attuale da 1, x, y = posizione del boss o della parte). state: 'intro' (il boss entra in scena, al primo
   passo dopo la comparsa), 'phase' (passa alla fase `phase`), 'part' (una parte è distrutta: part = id della parte, in
   più kind), 'shield' (on: true/false; scafo protetto o scoperto: dopo l'ultima parte distrutta on false; per il
   Leviatano anche dive: true, on true = si immerge, on false = riemerge), 'down' (il boss è distrutto; by: 'punch' se
   l'ha finito il cazzotto della Vecchia di Villo).
   Le esplosioni dei mezzi e degli edifici distrutti restano gli fx 'boom' di sempre. */
const listeners = new Set();
export function onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit(type, data = {}) { for (const f of listeners) f(type, data); }

/* ---------- entità ---------- */
export function ent(id) { return id ? idx.get(id) : undefined; }
export function markOcc(s, v) { for (let y = s.ty; y < s.ty + s.h; y++) for (let x = s.tx; x < s.tx + s.w; x++) occ[x + y * MW] = v; }
function addEnt(e) { e.id = S.nextId++; S.ents.push(e); idx.set(e.id, e); if (e.kind === 'struct') markOcc(e, e.id); return e; }

export function makeStruct(type, owner, tx, ty, built) {
  const D = STRUCTS[type];
  return addEnt({
    kind: 'struct', type, owner, tx, ty, w: D.w, h: D.h, x: (tx + D.w / 2) * TILE, y: (ty + D.h / 2) * TILE,
    max: D.hp, hp: built ? D.hp : D.hp * 0.05, built: built ? 1 : 0, queue: [], rally: null, rs: null,
    cd: 0, tang: owner === P ? 0.8 : -2.3, tgt: 0, scan: 0, phase: Math.random() * 6, seen: false,
  });
}
// Effetti delle ricerche completate da un lato (campo eff in TECH): somma del valore `key` (dmg: solo la famiglia).
export function techSum(owner, key, family) {
  if (owner == null || !S || !S.tech[owner]) return 0;
  let v = 0;
  for (const id in S.tech[owner]) {
    if (!S.tech[owner][id]) continue;
    const e = TECH_BY[id] && TECH_BY[id].eff; if (!e || e[key] == null) continue;
    if (key === 'dmg') { if (e.dmg[0] === family) v += e.dmg[1]; } else v += e[key];
  }
  return v;
}
export const armorBonus = owner => techSum(owner, 'armor');
export const dmgMul = (owner, family) => 1 + techSum(owner, 'dmg', family);
export const speedMul = owner => 1 + techSum(owner, 'speed');
// Moltiplicatore di velocità del mezzo sulla strada (ROAD): quello della propulsione, per i genieri quello delle ruote.
export const roadMul = u => u.builder ? BUILDER.road : (PROPS[u.d.p].road ?? 1);
// Centro della base di partenza del lato (casella del centro del comando iniziale).
export const homeOf = o => bases[o];
// Arma delle torrette del lato: l'ultima ricerca di torretta completata.
export function towerWeapon(owner) { const T = S.tech[owner]; return T.twCN75 ? TOWER_CN75 : T.twCN ? TOWER_CN : TOWER_MG; }
// Arma con cui spara un mezzo o un edificio (null se non spara): torrette, bunker e torri contraeree hanno la loro.
export function weaponOf(e) {
  if (!e) return null;
  if (e.kind === 'unit') return e.d ? WEAPONS[e.d.w] || null : null;
  return e.type === 'tower' ? towerWeapon(e.owner) : e.type === 'bunker' ? BUNKER_W : e.type === 'aatower' ? TOWER_AA : null;
}
// L'arma w può colpire il bersaglio t: gli aerei solo con aa, il resto non con le armi solo contraeree.
// by (facoltativo): chi spara; conta solo contro i boss (bossReach).
export function canHit(w, t, by) {
  if (!w) return false;
  if (t.boss) return bossReach(w, t, by);
  return t.air ? !!w.aa : !w.airOnly;
}
// Regole di tiro contro un boss: mai mentre è immerso (sub); in volo con le armi con aa o da un aereo (qualsiasi arma);
// i boss «lontani» (BOSSES[].far, il Leviatano) solo con armi di gittata almeno BOSS_RULES.far, oppure da aerei e
// hovercraft. Senza `by` valgono solo le regole dell'arma.
export function bossReach(w, t, by) {
  if (!w || t.sub || w.vecchia || (by && by.vecchia)) return false; // la Vecchia di Villo finisce i boss con il cazzotto
  if (t.air ? !w.aa && !(by && by.air) : w.airOnly) return false;
  if (BOSSES[t.boss].far && !(w.range >= BOSS_RULES.far || (by && (by.air || by.water)))) return false;
  return true;
}
// Statistiche di un progetto. Con owner valgono anche le ricerche di quel lato (corazza, danno, velocità);
// hps: punti riparati al secondo (solo per il modulo riparazione).
export function dStats(d, owner) {
  const c = CHASSIS[d.c], p = PROPS[d.p], w = WEAPONS[d.w];
  if (c.bomber) return { hp: NUKE.hp, armor: c.armor + armorBonus(owner), speed: NUKE.speed * speedMul(owner), cost: NUKE.cost, time: NUKE.time, dps: 0, range: 0, hps: 0 };
  if (c.hero) {
    // Macchina di Villo: statistiche del livello della missione; dps medio, con il colpo grosso ogni bigEvery colpi.
    // Vecchia di Villo: punti e danno × HERO.vecchia.power, niente colpo grosso.
    const L = heroLevel(), m = c.vecchia ? HERO.vecchia.power : 1, k = w.bigEvery > 0 ? (w.bigEvery - 1 + w.bigDmg) / w.bigEvery : 1;
    return { hp: L.hp * m, armor: L.armor + armorBonus(owner), speed: (c.vecchia ? HERO.vecchia.speed : HERO.speed) * speedMul(owner), cost: 0, time: 0, dps: L.dmg * m * k / w.rof, range: w.range, hps: 0 };
  }
  const cost = c.cost + p.cost + w.cost;
  return {
    hp: Math.round(c.hp * p.hpm), armor: c.armor + armorBonus(owner),
    speed: baseSpeed(d) * speedMul(owner), cost, time: Math.round(5 + cost / 14),
    dps: w.dmg * dmgMul(owner, w.family) / w.rof, range: w.range, hps: w.heal || 0,
  };
}
// Velocità senza ricerche (pixel al secondo): è quella salvata sul mezzo; i motori si applicano in movimento.
function baseSpeed(d) { return CHASSIS[d.c].vecchia ? HERO.vecchia.speed : CHASSIS[d.c].hero ? HERO.speed : CHASSIS[d.c].bomber ? NUKE.speed : 62 * PROPS[d.p].speed * (1.12 - 0.12 * CHASSIS[d.c].wt); }
export function designName(d) { return CHASSIS[d.c].vecchia ? HERO.vecchia.name : CHASSIS[d.c].hero ? HERO.name : CHASSIS[d.c].bomber ? NUKE.bomber.name : `${CHASSIS[d.c].name} ${WEAPONS[d.w].short} ${PROPS[d.p].short}`; }
// Campi dei mezzi per i gradi: xp (esperienza, può essere frazionaria), rank (0–3, indice in RANKS); in partita anche
// fought (S.time dell'ultimo colpo sparato o subito) e, per i mezzi con il modulo riparazione, rep (punti riparati
// non ancora contati come esperienza). air: il mezzo vola (propulsione con air); bomber: è il bombardiere strategico.
export function makeUnit(owner, d, x, y) {
  const builder = !d;
  const st = builder ? BUILDER : dStats(d, owner);
  const a = owner === P ? 0.8 : -2.3;
  return addEnt({
    kind: 'unit', owner, d: d ? { c: d.c, p: d.p, w: d.w } : null, builder, x, y, ang: a, tang: a,
    hp: st.hp, max: st.hp, speed: builder ? st.speed : baseSpeed(d), water: !builder && PROPS[d.p].water, rad: builder ? 9 : CHASSIS[d.c].rad,
    order: { t: 'idle' }, gx: x, gy: y, cd: 0, tgt: 0, scan: Math.random() * 0.3, path: null, pi: 0, role: null,
    xp: 0, rank: 0, air: !builder && !!PROPS[d.p].air, bomber: !builder && !!CHASSIS[d.c].bomber,
  });
}
export function armorOf(e) {
  if (e.kind === 'struct') return STRUCTS[e.type].armor;
  if (e.boss) return BOSSES[e.boss].armor;
  return (e.builder ? BUILDER.armor : e.hero ? heroLevel().armor : CHASSIS[e.d.c].armor) + armorBonus(e.owner);
}

/* ---------- gradi ---------- */
const clampRank = r => Math.max(0, Math.min(RANKS.length - 1, Math.floor(Number(r) || 0)));
// Grado che spetta a una certa esperienza: il più alto con kills <= xp.
export function rankFor(xp) { let r = 0; while (r < RANKS.length - 1 && xp >= RANKS[r + 1].kills) r++; return r; }
// Punti struttura massimi del mezzo al suo grado (quelli del progetto per RANKS[rank].hp).
export function unitMaxHp(u) {
  const base = u.builder ? BUILDER.hp : u.hero ? heroLevel().hp * (u.vecchia ? HERO.vecchia.power : 1) : u.bomber ? NUKE.hp : Math.round(CHASSIS[u.d.c].hp * PROPS[u.d.p].hpm);
  return Math.round(base * RANKS[clampRank(u.rank)].hp);
}
// Porta il mezzo al grado indicato: i punti massimi seguono il grado e quelli attuali restano in proporzione.
// Non manda eventi (serve anche a mettere in campo i veterani già promossi).
export function setRank(u, rank) {
  const old = u.max;
  u.rank = clampRank(rank); u.max = unitMaxHp(u); u.hp = old > 0 ? u.hp * u.max / old : u.max;
}
// Esperienza al mezzo (i genieri non ne prendono); se basta per un grado più alto il mezzo è promosso, con l'evento
// rank. Per la Macchina di Villo grado ed esperienza restano anche in S.hero.
export function gainXp(u, n) {
  if (!u || u.dead || u.kind !== 'unit' || u.builder || u.bomber || u.boss || !(n > 0)) return;
  u.xp = (u.xp || 0) + n;
  const r = rankFor(u.xp);
  if (r > clampRank(u.rank)) { setRank(u, r); emit('rank', { id: u.id, owner: u.owner, rank: u.rank, x: u.x, y: u.y }); }
  if (u.hero && S.hero && S.hero.id === u.id) { S.hero.xp = u.xp; S.hero.rank = u.rank; }
}

/* ---------- Macchina di Villo ---------- */
// Statistiche della Macchina di Villo in questa partita: riga di HERO.levels del livello S.hero.lvl, con punti
// struttura, danno e valore per l'IA moltiplicati per HERO_POWER (unico punto in cui si applica il fattore; corazza
// invariata). Tutto il motore legge le statistiche della Macchina di Villo da qui.
export function heroLevel() {
  const L = HERO.levels[Math.max(1, Math.min(HERO.levels.length, (S && S.hero && S.hero.lvl) || 1)) - 1];
  return { ...L, hp: L.hp * HERO_POWER, dmg: L.dmg * HERO_POWER, worth: L.worth * HERO_POWER };
}
// Mette in campo la Macchina di Villo (con vecchia: la Vecchia di Villo, campo vecchia: true) nel punto indicato, con il grado e
// l'esperienza di S.hero.
export function makeHero(x, y, vecchia) {
  const u = makeUnit(P, vecchia ? HERO.vecchia.design : HERO.design, x, y);
  u.hero = HERO.id; if (vecchia) { u.vecchia = true; u.punch = null; } u.shots = 0; u.xp = S.hero.xp; setRank(u, S.hero.rank); u.hp = u.max;
  S.hero.id = u.id; S.hero.down = false; S.hero.backAt = null;
  return u;
}

/* ---------- superboss ---------- */
// Crea il boss `id` (chiave di BOSSES) del Direttorio al punto (x, y) in pixel, con le parti e le armi dello scafo
// pronte; il comportamento è in boss.js (spawnBoss). Campi: boss, parts [{ id, kind, hp, max, x, y, dead, ang, cd, tgt,
// scan }] (x, y: posizione della parte rispetto al centro del boss, in pixel, già ruotata), arms (stato delle armi dello
// scafo: { ang, cd, tgt, scan }), phase (da 1), shield (0–1: punti rimasti delle parti; 0 = scafo scoperto), sub
// (immerso), intro, awake, fought. Il boss fisso (BOSSES[].fixed) ha anche tx, ty, w, h: occupa le caselle come un
// edificio (fixed: true).
export function makeBoss(id, x, y) {
  const B = BOSSES[id];
  const d = { c: BOSS_DESIGN.c, p: B.prop, w: BOSS_DESIGN.w };
  const e = {
    kind: 'unit', owner: E, boss: id, d, builder: false, x, y, ang: -2.3, tang: -2.3,
    hp: B.hp, max: B.hp, speed: B.speed, water: !!PROPS[B.prop].water, rad: B.rad,
    order: { t: 'idle' }, gx: x, gy: y, cd: 0, tgt: 0, scan: 0, path: null, pi: 0, role: 'boss',
    xp: 0, rank: 0, air: !!PROPS[B.prop].air, bomber: false,
    parts: B.parts.map(P0 => ({ id: P0.id, kind: P0.kind, hp: P0.hp, max: P0.hp, x: 0, y: 0, dead: false, ang: -2.3, cd: 0, tgt: 0, scan: 0 })),
    arms: (B.arms || []).map(() => ({ ang: -2.3, cd: 0, tgt: 0, scan: 0 })),
    phase: 1, shield: 1, sub: false, intro: false, awake: false, speedK: 1, rofK: 1,
  };
  if (B.fixed) {
    const w = B.size[0], h = B.size[1];
    e.tx = Math.round(x / TILE - w / 2); e.ty = Math.round(y / TILE - h / 2); e.w = w; e.h = h; e.fixed = true;
    e.x = (e.tx + w / 2) * TILE; e.y = (e.ty + h / 2) * TILE; e.ang = e.tang = 0;
  }
  addEnt(e);
  if (e.fixed) markOcc(e, e.id);
  return e;
}

/* ---------- ferrovia ---------- */
// Tracciato della ferrovia della mappa disegnata (campo rail della mappa, caselle) in pixel: [[x, y], …] dal primo
// all'ultimo punto; null se la mappa non ha la ferrovia (le mappe generate non ce l'hanno).
export function railTrack() { return railGeo ? railGeo.pts.map(p => [p[0], p[1]]) : null; }
// Lunghezza del tracciato in pixel (0 senza ferrovia).
export function railLength() { return railGeo ? railGeo.len : 0; }
// Punto del tracciato a `s` pixel dall'inizio (limitato al tracciato): { x, y, ang } con ang la direzione di marcia
// verso la fine; null senza ferrovia.
export function railAt(s) {
  const g = railGeo; if (!g) return null;
  s = Math.max(0, Math.min(g.len, s));
  let i = 1; while (i < g.pts.length - 1 && g.cum[i] < s) i++;
  const a = g.pts[i - 1], b = g.pts[i], L = g.cum[i] - g.cum[i - 1] || 1, k = (s - g.cum[i - 1]) / L;
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}
// Posizione sul tracciato (s, in pixel) più vicina al punto (x, y); null senza ferrovia.
export function railNearest(x, y) {
  const g = railGeo; if (!g) return null;
  let best = 0, bd = 1e18;
  for (let i = 1; i < g.pts.length; i++) {
    const a = g.pts[i - 1], b = g.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)), px = a[0] + dx * k, py = a[1] + dy * k;
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < bd) { bd = d; best = g.cum[i - 1] + Math.sqrt(L2) * k; }
  }
  return best;
}
function setupRail() {
  railGeo = null; railMask = null;
  const def = S.map && MAP_BY[S.map];
  if (!def || !Array.isArray(def.rail) || def.rail.length < 2) return;
  const pts = def.rail.map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE]), cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  railGeo = { pts, cum, len: cum[cum.length - 1] };
  // Nelle operazioni sulla ferrovia non si costruisce (ci passa il treno); in schermaglia nulla cambia.
  if (!S.operation) return;
  railMask = new Uint8Array(N);
  for (let s = 0; s <= railGeo.len; s += 8) { const p = railAt(s); railMask[Math.floor(p.x / TILE) + Math.floor(p.y / TILE) * MW] = 1; }
}

/* ---------- meteo ---------- */
// Condizione del momento (riga di WEATHER); una partita senza il campo vale sereno.
export function weatherNow() { return WEATHER[S && S.weather] || WEATHER.clear; }
// Moltiplicatore di velocità del mezzo fuori strada con il meteo del momento (fango).
export function offroadMul(u) { return weatherNow().offroad[u.builder ? BUILDER.prop : u.d.p] ?? 1; }
// Vista in caselle di un mezzo o di un edificio con il meteo del momento.
export function sightOf(e) {
  const r = e.kind === 'struct' ? (e.built >= 1 ? STRUCTS[e.type].sight : SIGHT.site) : e.builder ? SIGHT.builder : e.boss ? BOSSES[e.boss].sight : SIGHT.unit;
  const k = weatherNow().sight;
  return k === 1 ? r : Math.max(SIGHT.min, r * k);
}
// Cambia il meteo a partita in corso: evento weather, avviso al giocatore e visibilità ricalcolata subito.
// Restituisce false se la condizione è già quella. Una chiave sconosciuta è un errore.
export function setWeather(to) {
  if (!WEATHER[to]) throw new Error(`Meteo sconosciuto: ${to}`);
  const from = S.weather;
  if (from === to) return false;
  S.weather = to;
  emit('weather', { from, to });
  emit('toast', { text: WEATHER[to].toast, kind: '' });
  updateFog();
  return true;
}
// Meteo variabile: il cambio numero n (da 1) dipende solo dal seme della partita, non da Math.random: quale delle
// altre due condizioni arriva e dopo quanti secondi (tra WEATHER_VAR.min e max) ci sarà il cambio seguente; n = 0 dà
// solo l'attesa del primo cambio. È la coppia numero n di un generatore con seme (mulberry32) fatto dal seme della
// partita: nello stato bastano S.weatherN e S.weatherT.
function weatherDraw(n) {
  const rnd = mulberry32((S.seed | 0) ^ 0x3e7e0);
  for (let i = 0; i < 2 * n; i++) rnd();
  return { pick: rnd() < 0.5 ? 0 : 1, wait: WEATHER_VAR.min + rnd() * (WEATHER_VAR.max - WEATHER_VAR.min) };
}
// Da step: con S.weatherMode 'variable' cambia il meteo quando S.time raggiunge S.weatherT (mai due volte lo stesso
// di fila).
export function weatherTick() {
  if (S.weatherMode !== 'variable' || !(S.time >= S.weatherT)) return;
  const n = (S.weatherN || 0) + 1, d = weatherDraw(n);
  S.weatherN = n; S.weatherT += d.wait;
  setWeather(Object.keys(WEATHER).filter(k => k !== S.weather)[d.pick]);
}

/* ---------- partita ---------- */
// newGame(diff, seed): schermaglia. newGame(diff, seed, opts) con opts facoltativo:
//   mission: indice (0–7) o id di una missione della campagna (MISSIONS); il seme della mappa resta `seed`;
//   tech: ricerche già completate dal giocatore ({id: true}), portate dalla campagna;
//   designs: progetti salvati dal giocatore;
//   autoplay: true = anche il lato del giocatore è guidato dall'IA (simulazioni);
//   map: id di una mappa disegnata (MAPS in maps/index.js, per esempio 'latina'), solo in schermaglia; 'casuale' o
//   niente = la mappa generata dal seme, come sempre. S.map è l'id della mappa disegnata, oppure null;
//   weather: meteo della schermaglia: 'clear' (predefinito), 'rain', 'fog' o 'variable' (WEATHER_MODES); un valore
//   sconosciuto è un errore. In missione il meteo viene da MISSIONS[].weather e questa opzione si ignora;
//   veterans: solo in missione, mezzi portati dalla missione prima ([{d, rank, xp}], al più VETERANS_MAX): entrano in
//   più, accanto ai mezzi di partenza, anche se il progetto supera il livello massimo della missione;
//   hero: solo in missione, grado ed esperienza della Macchina di Villo ({rank, xp}) portati dalla campagna.
// Stato in più: S.mission (id della missione o null), S.objective, S.maxTier (livello massimo del giocatore, null in
// schermaglia), S.ecfg (configurazione del nemico in missione), S.mapOpts (ritocchi della mappa), S.night (true nelle
// missioni notturne, campo `night` di MISSIONS; false altrove e in schermaglia: solo aspetto, nessuna regola).
// Meteo: S.weather (condizione del momento: 'clear', 'rain', 'fog'), S.weatherMode (scelta della partita: una delle
// tre, oppure 'variable'; in missione il meteo di partenza della missione), e con 'variable' S.weatherT (secondo di
// gioco del prossimo cambio) e S.weatherN (cambi già avvenuti); senza 'variable' valgono null e 0.
// Bomba atomica: S.nukes (bombe in caduta e zone radioattive, vedi sim.js) e S.nukeReady ([P, E]: secondo di gioco da cui
// il lato può mettere in coda un altro bombardiere strategico, NUKE.cooldown dopo ogni sgancio).
// S.hero: in missione {id, down, backAt, rank, xp, lvl} per la Macchina di Villo (id del mezzo, 0 se è distrutta;
// down: è dal carrozziere; backAt: secondo di gioco del ritorno, null se è in campo; rank e xp aggiornati a ogni
// promozione; lvl: livello 1–8, il numero della missione); null in schermaglia. In operazione, dopo la distruzione della
// Macchina, next: 'vecchia' finché la Vecchia di Villo non compare (al passo dopo); il campo c'è solo in quel momento.
// Con opts.tech o opts.designs ma senza missione è una schermaglia con quelle ricerche e quei progetti.
//   sandbox: true = poligono di prova (engine/sandbox.js, dati in SANDBOX): mappa dal seme SANDBOX.seed (il seme passato
//   si ignora), base del giocatore già montata, nessuna base nemica, tutte le ricerche, costi e tempi zero, niente fine
//   partita; stato in S.sandbox (assente in ogni altra partita). Non si combina con mission né con map; tech, designs e
//   autoplay si ignorano; il meteo parte da opts.weather (senza 'variable').
//   operation: indice (0–4) o id di un'operazione speciale (OPERATIONS, engine/operation.js): mappa, meteo, notte,
//   ricerche, progetti, basi e boss vengono dall'operazione; il seme passato si ignora (vale OPERATIONS[].seed); tech e
//   designs si ignorano; hero ({rank, xp}) facoltativo come in missione (livello OPERATION_HERO_LEVEL); autoplay vale.
//   Non si combina con mission, map né sandbox. S.operation è l'id dell'operazione (null nelle altre partite).
export function newGame(diff, seed, opts) {
  const SB = !!(opts && opts.sandbox);
  if (SB && (opts.mission != null || (opts.map != null && opts.map !== 'casuale'))) throw new Error('Il poligono di prova non si combina con missioni o mappe disegnate.');
  if (SB && opts.weather === 'variable') throw new Error('Nel poligono di prova il meteo è fisso.');
  if (SB) seed = SANDBOX.seed;
  const OP = opts && opts.operation != null ? operationOf(opts.operation) : null;
  if (opts && opts.operation != null && !OP) throw new Error(`Operazione sconosciuta: ${opts.operation}`);
  if (OP && (SB || opts.mission != null || (opts.map != null && opts.map !== 'casuale'))) throw new Error('Le operazioni speciali non si combinano con missioni, mappe disegnate o poligono.');
  if (OP) seed = OP.seed;
  const M = opts && opts.mission != null ? missionOf(opts.mission) : null;
  if (opts && opts.mission != null && !M) throw new Error(`Missione sconosciuta: ${opts.mission}`);
  const mapId = OP ? (typeof OP.map === 'string' ? OP.map : null) : opts && opts.map != null && opts.map !== 'casuale' ? opts.map : null;
  if (mapId && !MAP_BY[mapId]) throw new Error(`Mappa sconosciuta: ${mapId}`);
  if (mapId && M) throw new Error('Le mappe disegnate valgono solo in schermaglia.');
  const wMode = M ? (M.weather || 'clear') : OP ? (OP.weather || 'clear') : opts && opts.weather != null ? opts.weather : 'clear';
  if (!WEATHER_MODES.some(m => m.id === wMode)) throw new Error(`Meteo sconosciuto: ${wMode}`);
  S = {
    seed, diff, time: 0, nextId: 1, ents: [], res: [600, 600], tech: [{}, {}],
    designs: [{ c: 'L', p: 'W', w: 'MG' }],
    ai: { wave: 0, waveSize: DIFF[diff].w0, nextAttack: DIFF[diff].first, alert: null, skip: [] },
    stats: { built: [0, 0], lost: [0, 0], kills: [0, 0], made: [0, 0] },
    timers: { fog: 0, ai: 0, end: 0 }, lastWarn: -99,
    phase: 'play', explored: null, nukes: [], nukeReady: [0, 0],
  };
  if (opts && !SB && !OP) {
    if (opts.tech) for (const id in opts.tech) if (opts.tech[id] && TECH_BY[id]) S.tech[P][id] = true;
    if (Array.isArray(opts.designs) && opts.designs.length) S.designs = opts.designs.filter(validDesign).map(d => ({ c: d.c, p: d.p, w: d.w }));
    if (!S.designs.length) S.designs = DEFAULT_DESIGNS.map(d => ({ ...d }));
    if (opts.autoplay) S.autoplay = true;
  }
  if (OP && opts.autoplay) S.autoplay = true;
  S.mission = M ? M.id : null; S.operation = OP ? OP.id : null;
  S.objective = null; S.maxTier = M ? M.maxTier : OP ? OP.maxTier : null; S.map = mapId;
  S.night = !!((M && M.night) || (OP && OP.night));
  S.weatherMode = wMode; S.weather = wMode === 'variable' ? 'clear' : wMode;
  S.weatherN = 0; S.weatherT = wMode === 'variable' ? weatherDraw(0).wait : null;
  S.hero = null;
  if (M || OP) {
    const h = (opts && opts.hero) || {}, xp = Math.max(0, Number(h.xp) || 0);
    S.hero = { id: 0, down: false, backAt: null, rank: Math.max(clampRank(h.rank), rankFor(xp)), xp, lvl: M ? MISSIONS.indexOf(M) + 1 : OPERATION_HERO_LEVEL };
  }
  if (M) S.mapOpts = M.map || {};
  if (OP && !mapId) S.mapOpts = OP.map || {};
  setupWorld();
  if (M) setupMission(M, opts && Array.isArray(opts.veterans) ? opts.veterans : []);
  else if (OP) setupOperation(OP);
  else if (SB) setupSandbox();
  else if (mapId) for (const o of [P, E]) skirmishBase(o);
  else {
    for (const o of [P, E]) {
      const m = (x, y) => o === P ? [x, y] : [MW - 1 - x, MH - 1 - y];
      const [hx, hy] = m(B0.x, B0.y);
      makeStruct('hq', o, hx - 1, hy - 1, true);
      for (const [x, y] of [[8, 12], [10, 12]]) { const [a, b] = m(x, y); makeUnit(o, null, (a + 0.5) * TILE, (b + 0.5) * TILE); }
      for (const [x, y] of [[12, 8], [12, 10]]) { const [a, b] = m(x, y); makeUnit(o, { c: 'L', p: 'W', w: 'MG' }, (a + 0.5) * TILE, (b + 0.5) * TILE); }
    }
  }
  updateFog();
  return S;
}
// Partenza della schermaglia su una mappa disegnata: comando nel centro della base, due mezzi davanti (verso la base
// avversaria) e due genieri di lato, sulle caselle libere più vicine.
function skirmishBase(o) {
  const b = bases[o], f = bases[1 - o], dl = Math.hypot(f.x - b.x, f.y - b.y) || 1, fx = (f.x - b.x) / dl, fy = (f.y - b.y) / dl;
  makeStruct('hq', o, b.x - 1, b.y - 1, true);
  const place = (k, s, list) => {
    const tiles = formation(Math.round(b.x + fx * k - fy * s), Math.round(b.y + fy * k + fx * s), list.length, false);
    list.forEach((d, i) => { const t = tiles[i]; if (t) makeUnit(o, d, (t[0] + 0.5) * TILE, (t[1] + 0.5) * TILE); });
  };
  place(3, 0, [{ c: 'L', p: 'W', w: 'MG' }, { c: 'L', p: 'W', w: 'MG' }]);
  place(0, 3, [null, null]);
}
// Progetto valido per il giocatore: parti conosciute, e non quelle della Macchina di Villo né del bombardiere.
export const validDesign = d => !!d && !!CHASSIS[d.c] && !!PROPS[d.p] && !!WEAPONS[d.w] && !isHeroDesign(d) && !isBomberDesign(d) && !isBossDesign(d);
// Configurazione dell'IA di un lato: in schermaglia quella della difficoltà, in missione quella del nemico della
// missione (S.ecfg); per il giocatore guidato dall'IA i suoi tempi (AI_PLAYER, passati da ai.js).
export function enemyCfg() { return S.ecfg || DIFF[S.diff]; }
function setupWorld() {
  const m = S.map ? drawnMap(S.map) : S.mapOpts ? missionMap(S.seed, S.mapOpts) : genMap(S.seed); terr = m.t; deposits = m.deps;
  bases = m.bases || [B0, B1]; hasRoad = terr.includes(ROAD);
  setupRail();
  depIdx = new Int16Array(N).fill(-1); deposits.forEach((d, i) => { depIdx[d.x + d.y * MW] = i; });
  occ = new Int32Array(N); vis = new Uint8Array(N); visE = new Uint8Array(N);
  explored = S.explored ? Uint8Array.from(S.explored) : new Uint8Array(N);
  idx.clear(); proj.length = 0;
  emit('world');
}
// I proiettili in volo vivono nell'array esportato `proj`, fuori da S: il salvataggio li porta nel campo `proj`
// e il caricamento li rimette nell'array (S non contiene mai il campo `proj`).
export function loadState(st) {
  const { proj: saved, vis: savedVis, visE: savedVisE, ...rest } = st;
  S = rest;
  S.timers = S.timers || { fog: 0, ai: 0, end: 0 };
  if (S.lastWarn == null) S.lastWarn = -99;
  S.night = !!S.night; // i salvataggi di prima del campo valgono «giorno»
  // I salvataggi di prima del meteo valgono «sereno»; quelli di prima dei gradi hanno tutte reclute; quelli di
  // campagna di prima della Macchina di Villo restano senza (S.hero null).
  if (!WEATHER[S.weather]) S.weather = 'clear';
  if (!WEATHER_MODES.some(m => m.id === S.weatherMode)) S.weatherMode = S.weather;
  if (S.weatherMode === 'variable' && !(S.weatherT >= 0)) S.weatherT = S.time + weatherDraw(0).wait;
  if (S.weatherMode !== 'variable') S.weatherT = null;
  S.weatherN = S.weatherN || 0;
  S.hero = S.hero && typeof S.hero === 'object' ? S.hero : null;
  if (S.hero && S.hero.next !== 'vecchia') delete S.hero.next; // next: 'vecchia' = la Vecchia di Villo arriva al prossimo passo
  // Operazioni speciali: i salvataggi di prima non ne hanno.
  S.operation = typeof S.operation === 'string' && operationOf(S.operation) ? S.operation : null;
  // I salvataggi di prima della bomba atomica non hanno bombe né attese.
  S.nukes = Array.isArray(S.nukes) ? S.nukes : [];
  S.nukeReady = Array.isArray(S.nukeReady) && S.nukeReady.length === 2 ? S.nukeReady.map(v => Number(v) || 0) : [0, 0];
  // Poligono di prova: campi mancanti ai valori di partenza; nelle altre partite (e nei salvataggi di prima) il campo non c'è.
  if (S.sandbox && typeof S.sandbox === 'object') S.sandbox = normalizeSandbox(S.sandbox); else delete S.sandbox;
  setupWorld();
  for (const e of S.ents) {
    idx.set(e.id, e); if (e.kind === 'struct' || (e.fixed && !e.dead)) markOcc(e, e.id);
    if (e.kind === 'unit') {
      e.xp = Math.max(0, Number(e.xp) || 0); e.rank = clampRank(e.rank);
      // Salvataggi di prima degli aerei: il campo si ricava dal progetto.
      e.air = !!(e.d && PROPS[e.d.p] && PROPS[e.d.p].air); e.bomber = !!(e.d && CHASSIS[e.d.c] && CHASSIS[e.d.c].bomber);
    }
    // Macchina di Villo: punti massimi ricalcolati dal livello (HERO_POWER compreso) e quelli attuali in proporzione,
    // così un salvataggio fatto con un altro fattore di potenza si allinea a quello di adesso.
    if (e.kind === 'unit' && e.hero && !e.dead) setRank(e, e.rank);
  }
  if (Array.isArray(saved)) for (const p of saved) proj.push({ ...p });
  // La visibilità si ricalcola ogni S.timers.fog: il salvataggio porta quella dell'ultimo aggiornamento, così la
  // partita ricaricata spara e si muove come l'originale. I salvataggi di prima del campo la ricalcolano subito.
  if (unpackGrid(savedVis, vis) && unpackGrid(savedVisE, visE)) emit('fog');
  else updateFog();
  return S;
}
export function serialize() {
  return S ? Object.assign({}, S, {
    explored: Array.from(explored), proj: proj.map(p => ({ ...p })), vis: packGrid(vis), visE: packGrid(visE),
  }) : null;
}
// Griglie 0/1 (vis, visE) in forma compatta: una cifra esadecimale ogni 4 caselle.
function packGrid(g) {
  let s = '';
  for (let i = 0; i < N; i += 4) s += (g[i] | g[i + 1] << 1 | g[i + 2] << 2 | g[i + 3] << 3).toString(16);
  return s;
}
function unpackGrid(s, g) {
  if (typeof s !== 'string' || s.length !== N / 4 || !/^[0-9a-f]*$/.test(s)) return false;
  for (let i = 0; i < N; i += 4) {
    const v = parseInt(s[i >> 2], 16);
    g[i] = v & 1; g[i + 1] = v >> 1 & 1; g[i + 2] = v >> 2 & 1; g[i + 3] = v >> 3 & 1;
  }
  return true;
}

/* ---------- visibilità ----------
   Il giocatore vede (e i suoi mezzi sparano) solo dove arriva la vista dei suoi mezzi ed edifici (vis). Il Direttorio
   di solito vede tutto; con la vista ridotta dal meteo (nebbia: WEATHER[].sight < 1) vale anche per lui la regola del
   giocatore, con la sua griglia (visE): si spara solo a ciò che un proprio mezzo o edificio vede. Un superboss, dalla
   sua presentazione, è sempre visto. */
const sightLimited = () => weatherNow().sight < 1;
export function canSee(owner, e) {
  if (e.owner === owner) return true;
  // Un superboss presentato (intro emesso) si vede sempre, nebbia di guerra e del meteo comprese: le sue parti e i
  // vagoni staccati stanno nell'entità e lo seguono. Gittata e regole di tiro non cambiano.
  if (e.boss && e.intro) return true;
  if (owner === P && S.sandbox && S.sandbox.fog === false) return true; // poligono con la nebbia di guerra spenta
  if (owner === E && !sightLimited()) return true;
  const g = owner === E ? visE : vis;
  if (e.kind === 'struct') {
    for (let y = e.ty; y < e.ty + e.h; y++) for (let x = e.tx; x < e.tx + e.w; x++) if (g[x + y * MW]) return true;
    return false;
  }
  return g[ftile(e.x) + ftile(e.y) * MW] === 1;
}
export function updateFog() {
  vis.fill(0);
  const fogE = sightLimited();
  if (fogE) visE.fill(0);
  for (const e of S.ents) {
    if (e.dead || (e.owner !== P && !fogE)) continue;
    const mine = e.owner === P, g = mine ? vis : visE;
    let cx, cy;
    const r = sightOf(e);
    if (e.kind === 'struct') { cx = e.tx + e.w / 2; cy = e.ty + e.h / 2; }
    else { cx = e.x / TILE; cy = e.y / TILE; }
    const r2 = r * r;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(MH - 1, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(MW - 1, Math.ceil(cx + r)); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) { g[x + y * MW] = 1; if (mine) explored[x + y * MW] = 1; }
  }
  if (S.sandbox && S.sandbox.fog === false) { vis.fill(1); explored.fill(1); }
  for (const e of S.ents) if (e.kind === 'struct' && e.owner === E && !e.seen && canSee(P, e)) e.seen = true;
  emit('fog');
}
