// Poligono di prova: partita speciale per provare i mezzi contro nemici fatti comparire a comando (piano 11, fase B).
// Dati in SANDBOX (data.js). Stato in S.sandbox (assente in ogni altra partita e nei salvataggi di prima):
//   enemyMode: 'hold' | 'defend' | 'attack' (comportamento dei mezzi e delle difese del Direttorio, SANDBOX.modes);
//   baseGod: gli edifici del giocatore non perdono punti struttura (i colpi contano lo stesso nelle misure);
//   hero: false oppure il livello (1–8) della Macchina di Villo in campo;
//   fog: false = nebbia di guerra spenta (il giocatore vede tutta la mappa); true = regole normali;
//   stats: [giocatore, Direttorio], per lato { [chiave]: { dealt, taken, kills, lost } } (vedi statKey): danno fatto ai
//     nemici, danno subito, nemici distrutti, perdite. Il danno è quello vero, senza l'eccesso oltre i punti rimasti;
//   dps10: [giocatore, Direttorio], per lato { [chiave]: danno fatto al secondo negli ultimi SANDBOX.window secondi }
//     (finestra mobile: il danno della finestra diviso per i suoi secondi, o per quelli trascorsi dall'azzeramento se
//     sono meno); si aggiorna a ogni passo;
//   since: secondo di gioco dell'ultimo azzeramento delle misure; win: danni fatti per mezzo secondo ({t, d: [{}, {}]})
//     che servono alla finestra mobile; gone: { id: chiave } dei mezzi distrutti da poco, per contare i colpi ancora in
//     volo di chi non c'è più.
// Con S.sandbox: niente IA nemica (né costruzioni né produzione), niente vittoria né sconfitta, costi zero, tempi zero
// (vedi orders.js e sim.js), tutte le ricerche fatte.
import { TILE, MW, MH, P, E, B0, B1, STRUCTS, PROPS, TECH, RANKS, UNIT_CAP, NUKE, SANDBOX, HERO, WEATHER, BOSSES } from './data.js';
import { S, idx, proj, ent, makeStruct, makeUnit, makeHero, setRank, markOcc, updateFog, setWeather, validDesign } from './world.js';
import { passable, formation, nearestFree } from './path.js';
import { setIdle, cmdMove, canPlace, unitCount } from './orders.js';
import { buildBase, spawnUnits, heroSpot, vecchiaArrives } from './mission.js';
import { ftile } from './util.js';
import { spawnBoss } from './boss.js';

/* ---------- chiavi delle misure ---------- */
// Chiave di un progetto nelle misure: 'telaio/propulsione/arma', per esempio 'H/T/CN75' (come in campaign.js).
export const designKey = d => `${d.c}/${d.p}/${d.w}`;
// Chiave di un mezzo o di un edificio: il progetto per i mezzi (anche 'VILLO/W/VILLO' e 'BMB/AIR/NUKE'), 'geniere' per
// i genieri, il tipo per gli edifici ('tower', 'bunker', 'hq'…), 'boss:' più la chiave di BOSSES per i boss (anche i
// colpi alle loro parti).
export const statKey = e => e.kind === 'struct' ? e.type : e.boss ? `boss:${e.boss}` : e.builder || !e.d ? 'geniere' : designKey(e.d);
// Chiave della bomba atomica (esplosione e radiazione): quella del bombardiere strategico.
export const NUKE_KEY = designKey(NUKE.design);

const emptyStats = () => ({ stats: [{}, {}], dps10: [{}, {}], win: [], gone: {} });

/* ---------- partita ---------- */
// Da newGame, sulla mappa già pronta: base del giocatore, ricerche, progetti, gasolio e stato del poligono.
export function setupSandbox() {
  S.sandbox = { enemyMode: SANDBOX.modes[0], baseGod: false, hero: false, fog: true, since: 0, ...emptyStats() };
  for (const t of TECH) { S.tech[P][t.id] = true; if (SANDBOX.enemyTech) S.tech[E][t.id] = true; }
  S.designs = SANDBOX.designs.filter(validDesign).map(d => ({ c: d.c, p: d.p, w: d.w }));
  S.res = [SANDBOX.res, SANDBOX.res];
  makeStruct('hq', P, B0.x - 1, B0.y - 1, true);
  buildBase(P, B0.x, B0.y, B1, SANDBOX.structs);
  spawnUnits(P, B0.x - 1, B0.y + 3, Array(SANDBOX.builders).fill(null));
}
// Stato del poligono letto da un salvataggio: campi mancanti o sbagliati ai valori di partenza.
export function normalizeSandbox(sb) {
  const out = { enemyMode: SANDBOX.modes.includes(sb.enemyMode) ? sb.enemyMode : SANDBOX.modes[0], baseGod: !!sb.baseGod, fog: sb.fog !== false, since: Number(sb.since) || 0, ...emptyStats() };
  const lv = Math.floor(Number(sb.hero) || 0);
  out.hero = lv >= 1 && lv <= HERO.levels.length ? lv : false;
  if (out.hero && sb.vecchia === true) out.vecchia = true;
  const two = (v, f) => Array.isArray(v) && v.length === 2 && v.every(x => x && typeof x === 'object') ? v : f;
  out.stats = two(sb.stats, out.stats); out.dps10 = two(sb.dps10, out.dps10);
  out.win = Array.isArray(sb.win) ? sb.win.filter(b => b && Number.isFinite(b.t) && Array.isArray(b.d) && b.d.length === 2) : [];
  out.gone = sb.gone && typeof sb.gone === 'object' ? sb.gone : {};
  return out;
}

/* ---------- misure ---------- */
const row = (o, k) => { const s = S.sandbox.stats[o]; return s[k] || (s[k] = { dealt: 0, taken: 0, kills: 0, lost: 0 }); };
function keyOfId(id) {
  if (!id) return null;
  const e = ent(id); if (e) return statKey(e);
  const g = S.sandbox.gone[id]; return g ? g.k : null;
}
// Da damage (combat.js) e dalla bomba atomica (nuke.js), prima di togliere i punti: h è il danno del colpo dopo la
// corazza; owner il lato che colpisce; src l'id di chi ha sparato, oppure sk la chiave già pronta (bomba atomica).
// Il danno contato è al più i punti struttura rimasti. Il danno fatto conta solo contro l'altro lato.
export function sbHit(t, h, owner, src, sk) {
  const amt = Math.max(0, Math.min(h, t.hp));
  if (!(amt > 0)) return;
  row(t.owner, statKey(t)).taken += amt;
  if (owner == null || owner === t.owner) return;
  const k = sk || keyOfId(src); if (!k) return;
  row(owner, k).dealt += amt;
  const sb = S.sandbox, bt = Math.floor(S.time * 2) / 2;
  let b = sb.win[sb.win.length - 1];
  if (!b || b.t !== bt) { b = { t: bt, d: [{}, {}] }; sb.win.push(b); }
  b.d[owner][k] = (b.d[owner][k] || 0) + amt;
}
// Da kill (combat.js): perdita per il lato dell'entità, uccisione per chi ha dato il colpo di grazia (src o sk).
export function sbKill(e, by, src, sk) {
  const ke = statKey(e);
  row(e.owner, ke).lost++;
  if (e.kind === 'unit') S.sandbox.gone[e.id] = { k: ke, t: S.time };
  if (by == null || by === e.owner) return;
  const k = sk || keyOfId(src); if (k) row(by, k).kills++;
}
// Gli edifici del giocatore non perdono punti con «Base invincibile».
export const sbGod = t => !!(S.sandbox && S.sandbox.baseGod && t.owner === P && t.kind === 'struct');
// Azzera misure, danno al secondo e finestra.
export function sandboxResetStats() {
  if (!S || !S.sandbox) return false;
  Object.assign(S.sandbox, emptyStats(), { since: S.time });
  return true;
}
function updDps() {
  const sb = S.sandbox, W = SANDBOX.window, from = S.time - W;
  while (sb.win.length && sb.win[0].t + 0.5 <= from) sb.win.shift();
  const span = Math.max(1, Math.min(W, S.time - (sb.since || 0)));
  const out = [{}, {}];
  for (const b of sb.win) for (const o of [P, E]) for (const k in b.d[o]) out[o][k] = (out[o][k] || 0) + b.d[o][k];
  for (const o of [P, E]) for (const k in out[o]) out[o][k] /= span;
  sb.dps10 = out;
}

/* ---------- passo ---------- */
// Da step, a ogni passo: gasolio fisso, danno al secondo, pulizia dei mezzi distrutti da tempo nelle misure.
export function sandboxTick() {
  S.res[P] = SANDBOX.res; S.res[E] = SANDBOX.res;
  updDps();
  const g = S.sandbox.gone;
  for (const id in g) if (S.time - g[id].t > 30) delete g[id];
}
// Il mezzo o l'edificio del Direttorio è fermo e non spara (comportamento «Fermi»).
export const sbHold = e => !!(S.sandbox && e.owner === E && S.sandbox.enemyMode === 'hold');
// Il mezzo del Direttorio resta dove si trova e spara solo a ciò che entra in gittata («Difendono»).
export const sbStay = e => !!(S.sandbox && e.owner === E && S.sandbox.enemyMode === 'defend');
// Mezzo ancorato: un nemico «Fermi» o «Difendono». Non viene spinto dagli altri mezzi (separate in sim.js) e i mezzi a
// terra degli altri lo aggirano: nei loro percorsi le caselle che copre contano come occupate (sbAvoid).
export const sbAnchored = e => !!(S.sandbox && e.owner === E && e.kind === 'unit' && S.sandbox.enemyMode !== 'attack');
// Caselle coperte dai mezzi a terra ancorati (1 = da evitare nei percorsi): quelle il cui centro è entro il raggio del
// mezzo più 10 pixel. null se non ce ne sono. Si ricalcola al più una volta per secondo di gioco diverso (cache fuori
// da S: non va nel salvataggio).
let avoidAt = -1, avoidS = null, avoidG = null;
const avoidReset = () => { avoidAt = -1; };
export function sbAvoid() {
  if (!S.sandbox || S.sandbox.enemyMode === 'attack') return null;
  if (avoidS === S && avoidAt === S.time) return avoidG;
  avoidS = S; avoidAt = S.time; avoidG = null;
  for (const u of S.ents) {
    if (u.dead || u.air || !sbAnchored(u)) continue;
    const g = avoidG || (avoidG = new Uint8Array(MW * MH)), r = u.rad + 10, r2 = r * r;
    for (let y = Math.max(0, ftile(u.y - r)); y <= Math.min(MH - 1, ftile(u.y + r)); y++)
      for (let x = Math.max(0, ftile(u.x - r)); x <= Math.min(MW - 1, ftile(u.x + r)); x++)
        if (((x + 0.5) * TILE - u.x) ** 2 + ((y + 0.5) * TILE - u.y) ** 2 <= r2) g[x + y * MW] = 1;
  }
  return avoidG;
}
// Bersaglio per i nemici che attaccano: l'edificio del giocatore più vicino al mezzo, altrimenti qualsiasi sua entità.
function foeTarget(u) {
  let best = null, bd = 1e18;
  for (const pass of ['struct', null]) {
    for (const e of S.ents) {
      if (e.dead || e.owner !== P || (pass && e.kind !== pass)) continue;
      const d = (e.x - u.x) ** 2 + (e.y - u.y) ** 2; if (d < bd) { bd = d; best = e; }
    }
    if (best) return best;
  }
  return null;
}
// Ogni 0,5 s da step, al posto dell'IA nemica: con «Attaccano» i mezzi nemici fermi avanzano (attacco in movimento)
// sul bersaglio più vicino; con «Fermi» e «Difendono» chi aveva un ordine si ferma dove si trova.
export function sandboxAi() {
  const m = S.sandbox.enemyMode, groups = new Map();
  for (const u of S.ents) {
    if (u.dead || u.owner !== E || u.kind !== 'unit' || u.builder || u.boss) continue;
    if (m === 'attack') {
      if (u.order.t !== 'idle') continue;
      const tg = foeTarget(u); if (!tg) continue;
      if (!groups.has(tg.id)) groups.set(tg.id, { tg, list: [] });
      groups.get(tg.id).list.push(u);
    } else if (u.order.t !== 'idle') setIdle(u);
  }
  for (const { tg, list } of groups.values()) cmdMove(list, tg.x, tg.y, true);
}

/* ---------- comandi del pannello ---------- */
const sideOk = o => o === P || o === E;
// Fa comparire nel punto (x, y) in pixel, per il lato owner:
//   { design: {c, p, w}, n, rank }: n mezzi (1–SANDBOX.spawnMax, predefinito 1) al grado rank (0–3, predefinito 0, con
//   l'esperienza minima del grado), in formazione attorno al punto su caselle valide per la propulsione (gli hovercraft
//   anche sull'acqua, gli aerei ovunque). La casella del punto deve essere valida; se le caselle libere o il limite di
//   UNIT_CAP mezzi non bastano ne compaiono meno. La Macchina di Villo e il bombardiere non si fanno comparire;
//   { struct: tipo di STRUCTS }: un edificio finito centrato sul punto, se il posto è libero (le regole di canPlace,
//   senza quella dell'esplorato; la pompa solo su un giacimento);
//   { boss: chiave di BOSSES }: solo per il Direttorio, un boss delle operazioni nel punto, se il posto è valido per
//   lui (spawnBoss in boss.js: il Treno solo su una mappa con la ferrovia, cioè mai nel poligono; il Leviatano in acqua
//   profonda; la Fortezza su 4×4 caselle libere). Nel poligono il boss è subito attivo e segue il comportamento dei
//   nemici («Fermi», «Difendono», «Attaccano»).
// Niente eventi né statistiche di produzione. Restituisce gli id creati, oppure null se la richiesta non è valida (lato,
// punto, progetto, numero, grado, tipo, posto occupato, limite di mezzi).
export function sandboxSpawn(owner, spec, x, y) {
  if (!S || !S.sandbox || !sideOk(owner) || !spec || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const tx = ftile(x), ty = ftile(y);
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
  avoidReset();
  if (spec.boss != null) {
    if (owner !== E || !Object.prototype.hasOwnProperty.call(BOSSES, spec.boss)) return null;
    const b = spawnBoss(spec.boss, x, y);
    return b ? [b.id] : null;
  }
  if (spec.struct != null) {
    const D = STRUCTS[spec.struct]; if (!D || !Object.prototype.hasOwnProperty.call(STRUCTS, spec.struct)) return null;
    const sx = tx - Math.floor((D.w - 1) / 2), sy = ty - Math.floor((D.h - 1) / 2);
    if (!canPlace(E, spec.struct, sx, sy)) return null;
    return [makeStruct(spec.struct, owner, sx, sy, true).id];
  }
  const d = spec.design;
  if (!validDesign(d)) return null;
  const n = spec.n == null ? 1 : spec.n, rank = spec.rank == null ? 0 : spec.rank;
  if (!Number.isInteger(n) || n < 1 || n > SANDBOX.spawnMax || !Number.isInteger(rank) || rank < 0 || rank >= RANKS.length) return null;
  const air = !!PROPS[d.p].air, water = !!PROPS[d.p].water;
  if (!air && !passable(tx, ty, water)) return null;
  const room = Math.min(n, UNIT_CAP - unitCount(owner));
  if (room <= 0) return null;
  const tiles = formation(tx, ty, room, water, air);
  if (!tiles.length) return null;
  const ids = [];
  for (const [cx, cy] of tiles) {
    const u = makeUnit(owner, d, (cx + 0.5) * TILE, (cy + 0.5) * TILE);
    u.xp = RANKS[rank].kills; setRank(u, rank); u.hp = u.max;
    ids.push(u.id);
  }
  return ids;
}

// Interruttori del poligono; ogni campo è facoltativo:
//   enemyMode: 'hold' | 'defend' | 'attack' (un valore sconosciuto è un errore);
//   baseGod: booleano; hero: false (via la Macchina di Villo) oppure il livello 1–8 (compare accanto al comando o, se
//   c'è già, passa a quel livello con i punti pieni; grado ed esperienza restano); weather: 'clear' | 'rain' | 'fog'
//   (fisso, con l'evento weather e l'avviso); night: booleano (solo aspetto); fog: false = nebbia di guerra spenta;
//   vecchia: true mette la Vecchia di Villo al posto della Macchina (al livello di hero, che deve essere acceso: altrimenti
//   è un errore; S.sandbox.vecchia = true), false rimette la Macchina. Si applica dopo hero.
// Restituisce S.sandbox (null fuori dal poligono).
export function sandboxSet(opts = {}) {
  if (!S || !S.sandbox) return null;
  const sb = S.sandbox;
  avoidReset();
  if (opts.enemyMode !== undefined) {
    if (!SANDBOX.modes.includes(opts.enemyMode)) throw new Error(`Comportamento sconosciuto: ${opts.enemyMode}`);
    sb.enemyMode = opts.enemyMode;
    sandboxAi();
  }
  if (opts.baseGod !== undefined) sb.baseGod = !!opts.baseGod;
  if (opts.weather !== undefined) {
    if (!WEATHER[opts.weather]) throw new Error(`Meteo sconosciuto: ${opts.weather}`);
    S.weatherMode = opts.weather; S.weatherT = null;
    setWeather(opts.weather);
  }
  if (opts.night !== undefined) S.night = !!opts.night;
  if (opts.hero !== undefined) setHero(opts.hero);
  if (opts.vecchia !== undefined) setVecchia(opts.vecchia);
  if (opts.fog !== undefined) { sb.fog = opts.fog !== false; updateFog(); }
  return sb;
}
function setHero(v) {
  // Solo false (o 0) spegne; solo un intero da 1 a HERO.levels.length accende. Tutto il resto è un errore.
  const on = Number.isInteger(v) && v >= 1 && v <= HERO.levels.length, lv = on ? v : 0;
  if (v !== false && v !== 0 && !on) throw new Error(`Livello della Macchina di Villo non valido: ${JSON.stringify(v)}`);
  const cur = S.hero && S.hero.id ? ent(S.hero.id) : null;
  if (!on) {
    if (cur && !cur.dead) { cur.dead = true; idx.delete(cur.id); }
    S.hero = null; S.sandbox.hero = false; delete S.sandbox.vecchia;
    return;
  }
  if (cur && !cur.dead) {
    S.hero.lvl = lv; setRank(cur, cur.rank); cur.hp = cur.max;
  } else {
    const h = S.hero || {};
    S.hero = { id: 0, down: false, backAt: null, rank: h.rank || 0, xp: h.xp || 0, lvl: lv };
    const hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq' && e.built >= 1);
    let at = hq && heroSpot(hq);
    if (!at) { const f = nearestFree(B0.x, B0.y + 2, false, 12); at = f && [(f[0] + 0.5) * TILE, (f[1] + 0.5) * TILE]; }
    if (at) { const u = makeHero(at[0], at[1], !!S.sandbox.vecchia); if (u.vecchia) vecchiaArrives(u); }
  }
  S.sandbox.hero = lv;
}
// Vecchia di Villo nel poligono: sostituisce il mezzo di Villo in campo (stesso posto, punti pieni; grado ed esperienza
// restano), oppure lo mette accanto al comando se Villo è dal carrozziere.
function setVecchia(v) {
  if (typeof v !== 'boolean') throw new Error(`Valore di vecchia non valido: ${JSON.stringify(v)}`);
  if (!S.sandbox.hero || !S.hero) { if (!v) return; throw new Error('Per la Vecchia serve Villo in campo (hero).'); }
  if (v) S.sandbox.vecchia = true; else delete S.sandbox.vecchia;
  const cur = S.hero.id ? ent(S.hero.id) : null;
  if (cur && !cur.dead && !!cur.vecchia === v) return;
  let at = null;
  if (cur && !cur.dead) { at = [cur.x, cur.y]; S.hero.xp = cur.xp; S.hero.rank = cur.rank; cur.dead = true; idx.delete(cur.id); }
  S.hero.id = 0; S.hero.down = false; S.hero.backAt = null; delete S.hero.next;
  if (!at) {
    const hq = S.ents.find(e => !e.dead && e.owner === P && e.type === 'hq' && e.built >= 1);
    at = hq && heroSpot(hq);
    if (!at) { const f = nearestFree(B0.x, B0.y + 2, false, 12); at = f && [(f[0] + 0.5) * TILE, (f[1] + 0.5) * TILE]; }
  }
  if (!at) return;
  const u = makeHero(at[0], at[1], v);
  if (v) vecchiaArrives(u);
}
// Toglie senza effetti né statistiche tutti i mezzi del lato: per il giocatore i mezzi armati (restano genieri, la
// Macchina di Villo, che ha il suo interruttore, e gli edifici); per il Direttorio tutti i mezzi e tutti gli edifici.
// Anche i colpi in volo del lato spariscono, e si svuotano le code di produzione del lato (fabbriche, comando,
// aeroporto) e le ricerche in corso, senza rimborso (nel poligono non costano nulla): così dopo non esce più nessun
// mezzo. Restituisce quante entità ha tolto.
export function sandboxClear(owner) {
  if (!S || !S.sandbox || !sideOk(owner)) return 0;
  avoidReset();
  let n = 0;
  for (const e of S.ents) {
    if (e.dead || e.owner !== owner) continue;
    if (e.kind === 'struct') { if (e.queue) e.queue.length = 0; e.rs = null; }
    if (e.kind === 'unit' ? owner === P && (e.builder || e.hero) : owner === P) continue;
    e.dead = true; idx.delete(e.id); n++;
    if (e.kind === 'struct' || e.fixed) markOcc(e, 0);
  }
  if (n) S.ents = S.ents.filter(e => !e.dead);
  let j = 0; for (const p of proj) if (p.owner !== owner) proj[j++] = p; proj.length = j;
  return n;
}
