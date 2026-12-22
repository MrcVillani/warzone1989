// Dati di gioco: mappa, telai, propulsioni, armi, edifici, ricerche, meteo, gradi, difficoltà, campagna.
// Nessuna dipendenza dal DOM: questo file è usato dal motore, dal client e dai test.

export const TILE = 32, MW = 64, MH = 64, N = MW * MH;
export const GROUND = 0, DIRT = 1, WATER = 2, ROCK = 3, FOREST = 4, CITY = 5, ROAD = 6;
// Terreni, nell'ordine dei codici qui sopra. ch: lettera nelle mappe disegnate (engine/maps/); walk: attraversabile dai
// mezzi di terra (l'acqua solo dagli hovercraft); build: ci si può costruire. CITY è un isolato: si comporta come la
// roccia. ROAD (asfalto, anche i ponti sui canali) è terreno piano: ci si passa più veloci (campo road delle
// propulsioni) e ci si costruisce come sull'erba, così le basi e i giacimenti vicino alle strade restano usabili e un
// edificio può fare da sbarramento, come già sulla terra battuta dei guadi.
export const TERRAIN = [
  { name: 'Erba', ch: '.', walk: true, build: true },
  { name: 'Terra', ch: ':', walk: true, build: true },
  { name: 'Acqua', ch: '~', walk: false, build: false },
  { name: 'Roccia', ch: '^', walk: false, build: false },
  { name: 'Bosco', ch: 'T', walk: false, build: false },
  { name: 'Città', ch: '#', walk: false, build: false },
  { name: 'Strada', ch: '=', walk: true, build: true },
];
// Tabelle per codice di terreno (1 = sì), per i controlli veloci di passabilità e piazzamento.
export const WALKABLE = Uint8Array.from(TERRAIN, t => t.walk ? 1 : 0);
export const BUILDABLE = Uint8Array.from(TERRAIN, t => t.build ? 1 : 0);
// Casella percorribile con quel terreno: a terra, oppure anche l'acqua se water (hovercraft).
export const walkable = (v, water) => WALKABLE[v] === 1 || (!!water && v === WATER);
export const P = 0, E = 1;
export const UNIT_CAP = 100;
export const B0 = { x: 9, y: 9 };
export const B1 = { x: MW - 10, y: MH - 10 };

// tier: livello tecnologico (1–4). Le parti di livello I sono libere; le altre si sbloccano con la ricerca `req`.
export const CHASSIS = {
  L: { name: 'Gheppio', label: 'Leggero', tier: 1, hp: 170, armor: 0, cost: 40, wt: 1, size: [15, 10], rad: 8, req: null },
  M: { name: 'Lince', label: 'Medio', tier: 2, hp: 300, armor: 2, cost: 80, wt: 2, size: [19, 13], rad: 10, req: 'chM' },
  H: { name: 'Bisonte', label: 'Pesante', tier: 3, hp: 500, armor: 4, cost: 140, wt: 3, size: [23, 16], rad: 12, req: 'chH' },
  X: { name: 'Mammut', label: 'Superpesante', tier: 4, hp: 800, armor: 6, cost: 220, wt: 4, size: [27, 19], rad: 14, req: 'chX' },
};
// road: moltiplicatore di velocità sulla strada (ROAD): le ruote ne guadagnano di più, i cingoli poco.
// air: il mezzo vola (campo u.air): va in linea retta sopra ogni terreno ed edificio, non si scontra con i mezzi a terra
// (tra aerei una separazione leggera), niente vantaggio della strada né fango; lo colpiscono solo le armi con `aa`; si
// produce solo all'aeroporto (STRUCTS.airfield), le fabbriche lo rifiutano.
export const PROPS = {
  W: { name: 'Ruote', short: 'Ruote', tier: 1, speed: 1.0, hpm: 1.0, cost: 15, water: false, road: 1.35, req: null },
  HT: { name: 'Semicingoli', short: 'Semic.', tier: 2, speed: 0.85, hpm: 1.2, cost: 35, water: false, road: 1.2, req: 'prHT' },
  T: { name: 'Cingoli', short: 'Cingoli', tier: 3, speed: 0.68, hpm: 1.5, cost: 60, water: false, road: 1.1, req: 'prT' },
  V: { name: 'Hovercraft', short: 'Hover', tier: 3, speed: 1.35, hpm: 0.8, cost: 50, water: true, road: 1.1, req: 'prV' },
  TR: { name: 'Cingoli rinforzati', short: 'Cing. rinf.', tier: 4, speed: 0.58, hpm: 1.8, cost: 90, water: false, road: 1.1, req: 'prTR' },
  AIR: { name: 'Rotori', short: 'Rotori', tier: 3, speed: 1.5, hpm: 0.7, cost: 80, water: false, road: 1, air: true, req: 'prAIR' },
};
// family: famiglia dell'arma (mg, cannon, rocket, artillery, fire, support): decide quale ricerca di danno vale.
// proj: come si vede il colpo: 'tracer' (immediato), 'shell' (proiettile), 'rocket' (salva di `salvo` razzi ad area),
// 'missile' (missile filoguidato che insegue il bersaglio), 'mortar' (tiro a parabola ad area), 'flame' (getto di
// fiamma immediato, ad area), 'repair' (nessun colpo: ripara i mezzi alleati).
// Regole speciali: armorK moltiplica la corazza del bersaglio (la fiamma la conta la metà); vsStruct moltiplica il
// danno contro gli edifici; antiArmor aggiunge al danno questa frazione per ogni punto di corazza del bersaglio;
// heal: punti struttura riparati al secondo (con dmg 0), entro `range` caselle.
// Aerei: aa è il moltiplicatore del danno contro i mezzi che volano (PROPS[].air); senza aa l'arma non li può
// bersagliare e il suo danno ad area non li tocca. ground (facoltativo): moltiplicatore del danno contro tutto ciò che
// non vola (mezzi a terra ed edifici), predefinito 1. airOnly (solo torri contraeree): spara soltanto agli aerei.
// proj 'flak': colpo immediato come 'tracer', con lo scoppio sul bersaglio (lo disegna il client).
export const WEAPONS = {
  MG: { name: 'Mitragliatrice binata', short: 'MG', tier: 1, family: 'mg', dmg: 7, rof: 0.22, range: 4.5, splash: 0, proj: 'tracer', aa: 0.5, cost: 20, req: null },
  HMG: { name: 'Mitragliatrice pesante', short: 'MG pes.', tier: 2, family: 'mg', dmg: 11, rof: 0.24, range: 5.2, splash: 0, proj: 'tracer', aa: 0.5, cost: 35, req: 'wHMG' },
  AA: { name: 'Contraerea', short: 'Contraerea', tier: 2, family: 'mg', dmg: 14, rof: 0.35, range: 6.5, splash: 0, proj: 'flak', aa: 1.3, ground: 0.3, cost: 50, req: 'wAA' },
  CN: { name: 'Cannone 40 mm', short: 'Cannone', tier: 2, family: 'cannon', dmg: 38, rof: 1.5, range: 5.2, splash: 0, proj: 'shell', speed: 560, cost: 45, req: 'wCN' },
  FL: { name: 'Lanciafiamme', short: 'Fiamma', tier: 2, family: 'fire', dmg: 15, rof: 0.4, range: 2.5, splash: 0.9, proj: 'flame', armorK: 0.5, vsStruct: 1.5, cost: 40, req: 'wFL' },
  RP: { name: 'Modulo riparazione', short: 'Ripara', tier: 2, family: 'support', dmg: 0, heal: 15, rof: 0.3, range: 3, splash: 0, proj: 'repair', cost: 45, req: 'wRP' },
  CN75: { name: 'Cannone 75 mm', short: 'Cann. 75', tier: 3, family: 'cannon', dmg: 70, rof: 2.0, range: 6, splash: 0, proj: 'shell', speed: 600, cost: 75, req: 'wCN75' },
  RK: { name: 'Razziera', short: 'Razzi', tier: 3, family: 'rocket', dmg: 30, rof: 2.2, range: 6.5, splash: 0.9, proj: 'rocket', salvo: 2, speed: 330, aa: 0.6, cost: 65, req: 'wRK' },
  AT: { name: 'Missile anticarro filoguidato', short: 'Anticarro', tier: 3, family: 'rocket', dmg: 130, rof: 4.5, range: 7.5, splash: 0, proj: 'missile', speed: 260, antiArmor: 0.1, aa: 0.6, cost: 85, req: 'wAT' },
  MO: { name: 'Mortaio 81 mm', short: 'Mortaio', tier: 3, family: 'artillery', dmg: 48, rof: 3.2, range: 9, minRange: 2.5, splash: 1.3, proj: 'mortar', cost: 80, req: 'wMO' },
  CN105: { name: 'Cannone 105 mm a canna lunga', short: 'Cann. 105', tier: 4, family: 'cannon', dmg: 120, rof: 2.6, range: 7, splash: 0, proj: 'shell', speed: 680, cost: 110, req: 'wCN105' },
  HW: { name: 'Obice 120 mm', short: 'Obice', tier: 4, family: 'artillery', dmg: 115, rof: 6, range: 13, minRange: 3.5, splash: 2, proj: 'mortar', cost: 120, req: 'wHW' },
  MRL: { name: 'Lanciarazzi multiplo pesante', short: 'Lanciarazzi', tier: 4, family: 'rocket', dmg: 150, rof: 5, range: 9, splash: 1.1, proj: 'rocket', salvo: 6, speed: 300, aa: 0.6, cost: 120, req: 'wMRL' },
};
// key: chiave dell'arma, così chi riceve l'oggetto (colpi, eventi) sa quale arma è; le torrette la ereditano.
for (const [k, w] of Object.entries(WEAPONS)) w.key = k;
export const FAMILIES = { mg: 'Mitragliatrici', cannon: 'Cannoni', rocket: 'Razzi e missili', artillery: 'Artiglieria', fire: 'Fiamma', support: 'Supporto' };
export const TOWER_MG = Object.assign({}, WEAPONS.MG, { range: 5.5, dmg: 8 });
export const TOWER_CN = Object.assign({}, WEAPONS.CN, { range: 6.2, dmg: 42 });
export const TOWER_CN75 = Object.assign({}, WEAPONS.CN75, { range: 6.6, dmg: 74 });
export const BUNKER_W = Object.assign({}, WEAPONS.CN75, { range: 7, dmg: 78, rof: 1.8 });
// Torre contraerea: la contraerea con più gittata, solo contro gli aerei.
export const TOWER_AA = Object.assign({}, WEAPONS.AA, { range: 8, dmg: 24, rof: 0.3, airOnly: true });

// m: true = nome maschile (serve ai messaggi "pronto/pronta", "distrutto/distrutta").
export const STRUCTS = {
  hq: { name: 'Comando', m: true, tier: 1, w: 3, h: 3, hp: 1600, cost: 0, time: 1, sight: 9, armor: 4, desc: 'Addestra i genieri.' },
  pump: { name: 'Pompa', tier: 1, w: 1, h: 1, hp: 420, cost: 50, time: 10, sight: 4, armor: 2, desc: 'Va su un giacimento. +1,6 di gasolio al secondo.' },
  factory: { name: 'Fabbrica', tier: 1, w: 3, h: 2, hp: 1100, cost: 200, time: 28, sight: 6, armor: 4, desc: 'Produce i mezzi che progetti.' },
  lab: { name: 'Laboratorio', m: true, tier: 1, w: 2, h: 2, hp: 650, cost: 150, time: 22, sight: 5, armor: 2, desc: 'Sblocca telai, propulsioni e armi.' },
  tower: { name: 'Torretta', tier: 1, w: 1, h: 1, hp: 650, cost: 110, time: 14, sight: 8, armor: 5, desc: 'Difesa fissa. Gittata 5,5 caselle.' },
  depot: { name: 'Officina', tier: 1, w: 2, h: 2, hp: 700, cost: 140, time: 18, sight: 5, armor: 3, req: 'stRP', desc: 'Ripara i mezzi entro 3,5 caselle.' },
  bunker: { name: 'Bunker pesante', m: true, tier: 3, w: 2, h: 2, hp: 1800, cost: 320, time: 40, sight: 8, armor: 8, req: 'stBK', desc: 'Difesa corazzata con cannone 75 mm. Gittata 7 caselle.' },
  aatower: { name: 'Torre contraerea', tier: 2, w: 1, h: 1, hp: 600, cost: 140, time: 16, sight: 9, armor: 4, req: 'wAA', desc: 'Spara solo agli aerei. Gittata 8 caselle.' },
  airfield: { name: 'Aeroporto', m: true, tier: 3, w: 3, h: 3, hp: 1300, cost: 300, time: 40, sight: 8, armor: 4, req: 'prAIR', desc: 'Produce i mezzi con i rotori e, dopo il Programma Atomo, il bombardiere strategico.' },
};
export const BUILD_ORDER = ['pump', 'factory', 'lab', 'tower', 'depot', 'bunker', 'aatower', 'airfield'];
// I genieri vanno su ruote (prop): sulla strada hanno il moltiplicatore delle ruote (road) e con la pioggia il loro fango.
export const BUILDER = { hp: 240, speed: 66, cost: 60, time: 12, armor: 1, road: 1.35, prop: 'W' };
export const PUMP_RATE = 1.6;

/* ---------- meteo ----------
   Vale per tutti e due i lati. S.weather è la condizione del momento (chiave di WEATHER).
   name: nome per il giocatore; sight: moltiplicatore della vista di mezzi ed edifici (mai sotto SIGHT.min caselle);
   offroad: moltiplicatore di velocità fuori strada (ogni casella che non è ROAD) per propulsione (chiavi di PROPS; i
   genieri usano BUILDER.prop); fire: moltiplicatore del danno delle armi di famiglia 'fire'; burn: moltiplicatore
   della durata degli incendi dei relitti (solo per il client: nel motore non cambia nulla); toast: avviso quando
   questa condizione comincia a partita in corso.
   Con la vista ridotta (sight < 1) anche il Direttorio spara solo a ciò che un suo mezzo o edificio vede (di solito
   vede tutto, vedi canSee in world.js). Le gittate non cambiano mai. */
export const WEATHER = {
  clear: { name: 'Sereno', sight: 1, offroad: { W: 1, HT: 1, T: 1, V: 1, TR: 1, AIR: 1 }, fire: 1, burn: 1, toast: 'Torna il sereno.' },
  rain: { name: 'Pioggia', sight: 1, offroad: { W: 0.8, HT: 0.9, T: 1, V: 1, TR: 1, AIR: 1 }, fire: 0.75, burn: 0.5, toast: 'Comincia a piovere.' },
  fog: { name: 'Nebbia', sight: 0.7, offroad: { W: 1, HT: 1, T: 1, V: 1, TR: 1, AIR: 1 }, fire: 1, burn: 1, toast: 'Cala la nebbia.' },
};
// Scelte del meteo per il menu della schermaglia (opts.weather di newGame, poi S.weatherMode): le tre condizioni
// fisse e «Variabile», che parte dal sereno e cambia ogni WEATHER_VAR.min–max secondi di gioco.
export const WEATHER_MODES = [
  { id: 'clear', name: 'Sereno' }, { id: 'rain', name: 'Pioggia' }, { id: 'fog', name: 'Nebbia' }, { id: 'variable', name: 'Variabile' },
];
export const WEATHER_VAR = { min: 150, max: 240 };
// Vista in caselle: mezzi armati, genieri, cantieri (gli edifici finiti hanno STRUCTS[].sight); min: la vista non
// scende mai sotto questo valore, qualunque sia il meteo.
export const SIGHT = { unit: 6.5, builder: 5.5, site: 2.5, min: 2.5 };

/* ---------- gradi dei veterani ----------
   Un mezzo armato (non i genieri; torrette ed edifici no) sale di grado con l'esperienza (campo xp del mezzo):
   +RANK_XP.kill per ogni mezzo o edificio nemico a cui dà il colpo di grazia; i mezzi con il modulo riparazione
   +RANK_XP.repair ogni RANK_XP.repairPts punti struttura riparati. Il grado (campo rank, indice in RANKS) è il più
   alto con kills <= xp. kills: esperienza richiesta; dmg: moltiplicatore del danno inflitto; hp: moltiplicatore dei
   punti struttura massimi (alla promozione crescono in proporzione anche quelli attuali); regen: frazione dei punti
   massimi che il mezzo si ripara da solo ogni secondo, solo se da RANK_CALM secondi non spara e non subisce danni. */
export const RANKS = [
  { name: 'Recluta', kills: 0, dmg: 1, hp: 1, regen: 0 },
  { name: 'Esperto', kills: 2, dmg: 1.08, hp: 1.10, regen: 0 },
  { name: 'Veterano', kills: 5, dmg: 1.16, hp: 1.20, regen: 0 },
  { name: 'Asso', kills: 10, dmg: 1.25, hp: 1.30, regen: 0.01 },
];
export const RANK_XP = { kill: 1, repair: 0.5, repairPts: 150 };
export const RANK_CALM = 6;
// Campagna: mezzi sopravvissuti che seguono il giocatore nella missione dopo (al più VETERANS_MAX, dal grado
// VETERANS_RANK in su).
export const VETERANS_MAX = 3, VETERANS_RANK = 2;

/* ---------- Macchina di Villo (campagna e operazioni speciali) ----------
   Mezzo speciale del giocatore, presente in ogni missione e in ogni operazione speciale (livello OPERATION_HERO_LEVEL)
   accanto al comando; non si produce e non c'è in schermaglia. Contro i superboss vale senza HERO_POWER (BOSS_RULES). È un mezzo come gli altri (kind 'unit') con hero: 'villo' e progetto HERO.design: va su ruote (PROPS.W:
   vantaggio delle strade, fango della pioggia), sale di grado, l'IA in autoplay lo usa come mezzo d'attacco.
   levels: una riga per missione (livello 1–8 = numero della missione), da moltiplicare per HERO_POWER (hp, dmg,
   worth; vedi sotto): hp punti struttura, armor corazza (più le
   ricerche di corazza, come per tutti i mezzi), dmg danno di un colpo normale, worth valore in gasolio per i conti
   dell'IA (circa cinque dei migliori mezzi di quel livello tecnologico). speed in pixel al secondo (senza ricerche).
   respawn: se viene distrutta, torna accanto al comando dopo questi secondi di gioco (se il comando esiste ancora).
   HERO_W «Bassi a palla» (aa 1: colpisce anche gli aerei, a danno pieno; in campagna il nemico non ne ha): scarica immediata che esplode sul bersaglio (proj 'bass') con danno ad area (splash,
   caselle; pieno al centro, metà sul bordo); ogni bigEvery colpi è un «colpo grosso»: danno × bigDmg e area bigSplash.
   Il telaio e l'arma stanno anche in CHASSIS.VILLO e WEAPONS.VILLO come voci non enumerabili: chi cerca per chiave
   (CHASSIS[u.d.c], WEAPONS[u.d.w]) li trova, mentre gli elenchi (menu «Progetta», IA, ricerche) non li vedono. */
// Moltiplicatore di potenza della Macchina di Villo (scelta del proprietario: cento volte più potente). Vale per punti
// struttura (hp), danno (dmg, anche del colpo grosso) e valore per l'IA (worth) di ogni riga di HERO.levels, che restano
// i numeri di riferimento: il fattore si applica in un punto solo, heroLevel() in world.js. Corazza, area dei colpi,
// gittata, velocità e cadenza non cambiano.
export const HERO_POWER = 100;
export const HERO_W = {
  key: 'VILLO', hero: true, name: 'Bassi a palla', short: 'Bassi', tier: 1, family: 'hero', dmg: 28, rof: 1.5, range: 6,
  splash: 1.5, aa: 1, proj: 'bass', bigEvery: 3, bigDmg: 1.8, bigSplash: 2.4, cost: 0, req: null,
};
export const HERO = {
  id: 'villo', name: 'Macchina di Villo', label: 'Berlina', design: { c: 'VILLO', p: 'W', w: 'VILLO' },
  respawn: 60, speed: 80, size: [20, 11], rad: 10, weapon: HERO_W,
  levels: [
    { hp: 650, armor: 2, dmg: 28, worth: 375 },
    { hp: 1200, armor: 3, dmg: 39, worth: 800 },
    { hp: 1350, armor: 3, dmg: 40, worth: 800 },
    { hp: 2400, armor: 5, dmg: 66, worth: 1375 },
    { hp: 2550, armor: 5, dmg: 68, worth: 1375 },
    { hp: 2700, armor: 5, dmg: 70, worth: 1375 },
    { hp: 4400, armor: 7, dmg: 110, worth: 2100 },
    { hp: 4700, armor: 7, dmg: 112, worth: 2100 },
  ],
};
Object.defineProperty(CHASSIS, 'VILLO', {
  enumerable: false,
  value: { hero: true, name: HERO.name, label: HERO.label, tier: 1, hp: HERO.levels[0].hp, armor: HERO.levels[0].armor, cost: 0, wt: 1, size: HERO.size, rad: HERO.rad, req: null },
});
Object.defineProperty(WEAPONS, 'VILLO', { enumerable: false, value: HERO_W });
/* La Vecchia di Villo (solo operazioni speciali, e nel poligono con l'interruttore): la vecchia utilitaria di Villo.
   Quando la Macchina viene distrutta in un'operazione, al passo dopo la Vecchia arriva a salvarlo accanto al comando
   (o al centro della base se il comando non c'è). È un mezzo eroe come la Macchina (hero: 'villo') con in più
   vecchia: true e progetto HERO.vecchia.design; grado ed esperienza sono quelli di Villo. power: punti struttura e
   danno valgono power volte quelli della Macchina dello stesso livello (cioè heroLevel() × power; corazza uguale); i
   colpi dei boss su di lei non valgono HERO_POWER volte. speed: pixel al secondo.
   VECCHIA_W «Clacson a palla» (aa 1): come i Bassi a palla esplode subito sul bersaglio con danno ad area, senza colpo
   grosso; non serve contro i boss (non li prende di mira e non fa loro danno): i boss li finisce il colpo finale.
   Colpo finale: quando la Vecchia arriva a reach caselle dal bordo di un boss vivo (jump caselle se il boss vola o sta
   sull'acqua; oggi valgono uguali; il boss immerso si aspetta che riemerga) si ferma e resta invulnerabile, e il boss è
   stordito (né lui né le sue parti sparano, non sgancia bombe né fa decollare bombardieri): prima il megalaser per laser
   secondi (solo spettacolo, non toglie punti), poi Villo scende e tira il cazzotto per punch secondi; alla fine il
   boss è distrutto del tutto (parti e scafo). Nelle operazioni, senza ordini del giocatore, la Vecchia va da sola a
   cercare il boss. Se la Vecchia viene distrutta torna la Macchina dopo HERO.respawn; alla distruzione successiva della
   Macchina torna la Vecchia. arrive e gone: avvisi di arrivo e di distruzione. */
export const VECCHIA_W = {
  key: 'VECCHIA', hero: true, vecchia: true, name: 'Clacson a palla', short: 'Clacson', tier: 1, family: 'hero', dmg: 28, rof: 0.5,
  range: 7, splash: 1.8, aa: 1, proj: 'bass', bigEvery: 0, cost: 0, req: null,
};
HERO.vecchia = {
  name: 'La Vecchia di Villo', label: 'Vecchia', design: { c: 'VECCHIA', p: 'W', w: 'VECCHIA' }, power: 500, speed: 130,
  size: [17, 10], rad: 9, weapon: VECCHIA_W, laser: 1.8, punch: 2.8, reach: 4, jump: 4,
  arrive: 'Villo è nei guai: arriva la Vecchia!',
  gone: `La Vecchia è andata: la macchina torna tra ${HERO.respawn} secondi.`,
};
Object.defineProperty(CHASSIS, 'VECCHIA', {
  enumerable: false,
  value: { hero: true, vecchia: true, name: HERO.vecchia.name, label: HERO.vecchia.label, tier: 1, hp: HERO.levels[0].hp, armor: HERO.levels[0].armor, cost: 0, wt: 1, size: HERO.vecchia.size, rad: HERO.vecchia.rad, req: null },
});
Object.defineProperty(WEAPONS, 'VECCHIA', { enumerable: false, value: VECCHIA_W });
// Il progetto è quello della Macchina di Villo (o usa una sua parte): non si produce e non si salva tra i progetti.
export const isHeroDesign = d => !!d && !!((CHASSIS[d.c] && CHASSIS[d.c].hero) || (WEAPONS[d.w] && WEAPONS[d.w].hero));

/* ---------- bomba atomica ----------
   Ricerca 'nuke' (Programma Atomo, livello IV). Il bombardiere strategico è un mezzo (kind 'unit') con bomber: true e
   air: true, progetto NUKE.design (telaio CHASSIS.BMB e «arma» WEAPONS.NUKE, voci non enumerabili come quelle della
   Macchina di Villo: non si progettano). Si mette in coda solo all'aeroporto con queueBomber (orders.js); costa
   cost di gasolio e time secondi; al più max bombardieri per lato tra quelli in campo e quelli in coda; dopo ogni
   sgancio il lato aspetta cooldown secondi prima di poterne mettere in coda un altro (S.nukeReady).
   hp, armor, speed (pixel al secondo, senza ricerche): il bombardiere. Con orderNuke vola in linea retta sul punto e
   sgancia; la bomba cade per fall secondi, poi esplode: danno dmg al centro che cala in modo lineare fino a 0 a
   radius caselle (distanza dal bordo per gli edifici), per tutti e due i lati, edifici e aerei compresi. Resta una zona
   radioattiva di fallout.r caselle per fallout.time secondi: fallout.dps punti al secondo ai mezzi che ci stanno dentro.
   Dopo lo sgancio il bombardiere tira dritto per fall secondi e poi rientra all'aeroporto, dove atterra e sparisce. */
export const NUKE = {
  name: 'Bomba atomica', cost: 1500, time: 120, hp: 900, armor: 2, speed: 65, radius: 7, dmg: 6000, fall: 4,
  cooldown: 180, max: 1, fallout: { r: 4, dps: 8, time: 60 },
  bomber: { name: 'Bombardiere strategico', label: 'Bombardiere', size: [34, 30], rad: 15 },
  design: { c: 'BMB', p: 'AIR', w: 'NUKE' },
};
Object.defineProperty(CHASSIS, 'BMB', {
  enumerable: false,
  value: { bomber: true, name: NUKE.bomber.name, label: NUKE.bomber.label, tier: 4, hp: NUKE.hp, armor: NUKE.armor, cost: 0, wt: 3, size: NUKE.bomber.size, rad: NUKE.bomber.rad, req: 'nuke' },
});
Object.defineProperty(WEAPONS, 'NUKE', {
  enumerable: false,
  value: { key: 'NUKE', bomb: true, name: NUKE.name, short: 'Atomica', tier: 4, family: 'bomb', dmg: 0, rof: 1, range: 0, splash: 0, proj: 'none', cost: 0, req: 'nuke' },
});
// Il progetto è quello del bombardiere strategico (o usa una sua parte): si produce solo con queueBomber.
export const isBomberDesign = d => !!d && !!((CHASSIS[d.c] && CHASSIS[d.c].bomber) || (WEAPONS[d.w] && WEAPONS[d.w].bomb));

// Ricerche. tier: livello; per avviarne una di livello N+1 servono almeno TIER_GATE ricerche completate di livello N
// (oltre ai requisiti specifici in req). Effetti (eff): armor (+corazza ai mezzi), dmg = [famiglia, +frazione],
// speed (+frazione di velocità), pump (+frazione di gasolio dalle pompe), tower (arma delle torrette).
export const TIER_GATE = 2;
export const TIERS = ['I', 'II', 'III', 'IV'];
export const TECH = [
  // Livello I
  { id: 'dMG1', tier: 1, name: 'Proiettili perforanti', cost: 60, time: 18, req: [], eff: { dmg: ['mg', 0.2] }, desc: 'Mitragliatrici: +20% di danno.' },
  { id: 'mot1', tier: 1, name: 'Motori potenziati', cost: 70, time: 20, req: [], eff: { speed: 0.1 }, desc: '+10% di velocità a tutti i mezzi.' },
  { id: 'pump2', tier: 1, name: 'Pompe ad alta pressione', cost: 90, time: 25, req: [], eff: { pump: 0.5 }, desc: '+50% di gasolio da ogni pompa.' },
  { id: 'stRP', tier: 1, name: 'Officina da campo', cost: 70, time: 18, req: [], desc: 'Sblocca l’officina che ripara i mezzi vicini.' },
  // Livello II
  { id: 'chM', tier: 2, name: 'Telaio medio Lince', cost: 100, time: 30, req: [], desc: '300 punti struttura, corazza 2.' },
  { id: 'prHT', tier: 2, name: 'Semicingoli', cost: 70, time: 20, req: [], desc: 'Scafo +20%, velocità 85%.' },
  { id: 'wCN', tier: 2, name: 'Cannone 40 mm', cost: 80, time: 25, req: [], desc: 'Arma a colpo singolo, efficace contro i mezzi corazzati.' },
  { id: 'wHMG', tier: 2, name: 'Mitragliatrice pesante', cost: 80, time: 25, req: [], desc: 'Danno 11, gittata 5,2.' },
  { id: 'wFL', tier: 2, name: 'Lanciafiamme', cost: 90, time: 28, req: [], desc: 'Corto raggio, ad area. La corazza conta la metà; +50% contro gli edifici.' },
  { id: 'wRP', tier: 2, name: 'Modulo riparazione', cost: 90, time: 28, req: [], desc: 'Il mezzo ripara 15 punti al secondo al mezzo alleato più danneggiato entro 3 caselle.' },
  { id: 'twCN', tier: 2, name: 'Torretta a cannone', cost: 100, time: 30, req: ['wCN'], eff: { tower: 'CN' }, desc: 'Tutte le torrette passano al cannone 40 mm.' },
  { id: 'arm', tier: 2, name: 'Corazza composita I', cost: 130, time: 40, req: ['chM'], eff: { armor: 2 }, desc: '+2 corazza a tutti i mezzi, anche quelli già in campo.' },
  { id: 'dMG2', tier: 2, name: 'Mitragliatrici II', cost: 100, time: 30, req: ['dMG1'], eff: { dmg: ['mg', 0.2] }, desc: 'Mitragliatrici: altro +20% di danno.' },
  { id: 'dCN1', tier: 2, name: 'Granate perforanti', cost: 100, time: 30, req: ['wCN'], eff: { dmg: ['cannon', 0.2] }, desc: 'Cannoni: +20% di danno.' },
  { id: 'wAA', tier: 2, name: 'Contraerea', cost: 90, time: 28, req: [], desc: 'Arma contro gli aerei (danno ×1,3 sugli aerei, ×0,3 a terra) e torre contraerea.' },
  { id: 'dFL1', tier: 2, name: 'Miscela incendiaria', cost: 100, time: 30, req: ['wFL'], eff: { dmg: ['fire', 0.2] }, desc: 'Lanciafiamme: +20% di danno.' },
  // Livello III
  { id: 'chH', tier: 3, name: 'Telaio pesante Bisonte', cost: 150, time: 45, req: ['chM'], desc: '500 punti struttura, corazza 4.' },
  { id: 'prT', tier: 3, name: 'Cingoli', cost: 110, time: 35, req: ['prHT'], desc: 'Scafo +50%, velocità 68%.' },
  { id: 'prV', tier: 3, name: 'Hovercraft', cost: 110, time: 35, req: ['prHT'], desc: 'Veloce, attraversa l’acqua, scafo −20%.' },
  { id: 'prAIR', tier: 3, name: 'Rotori', cost: 160, time: 45, req: ['prHT'], desc: 'Mezzi che volano sopra ogni terreno: velocità +50%, scafo −30%. Sblocca l’aeroporto.' },
  { id: 'wCN75', tier: 3, name: 'Cannone 75 mm', cost: 140, time: 40, req: ['wCN'], desc: 'Danno 70, gittata 6.' },
  { id: 'wRK', tier: 3, name: 'Razziera', cost: 120, time: 40, req: [], desc: 'Salve di due razzi, gittata 6,5, danno ad area.' },
  { id: 'wAT', tier: 3, name: 'Missile anticarro filoguidato', cost: 150, time: 45, req: [], desc: 'Gittata 7,5, colpo singolo potente: +10% di danno per ogni punto di corazza del bersaglio.' },
  { id: 'wMO', tier: 3, name: 'Mortaio 81 mm', cost: 150, time: 45, req: [], desc: 'Tiro indiretto fino a 9 caselle. Non spara sotto 2,5.' },
  { id: 'twCN75', tier: 3, name: 'Torretta a cannone 75', cost: 150, time: 40, req: ['twCN', 'wCN75'], eff: { tower: 'CN75' }, desc: 'Tutte le torrette passano al cannone 75 mm.' },
  { id: 'stBK', tier: 3, name: 'Bunker pesante', cost: 160, time: 45, req: [], desc: 'Sblocca il bunker: 1800 punti struttura, corazza 8, cannone 75 mm.' },
  { id: 'arm2', tier: 3, name: 'Corazza composita II', cost: 180, time: 50, req: ['arm'], eff: { armor: 2 }, desc: 'Altri +2 di corazza a tutti i mezzi.' },
  { id: 'mot2', tier: 3, name: 'Motori a turbina', cost: 140, time: 40, req: ['mot1'], eff: { speed: 0.1 }, desc: 'Altro +10% di velocità a tutti i mezzi.' },
  { id: 'pump3', tier: 3, name: 'Pompe a doppio stadio', cost: 180, time: 50, req: ['pump2'], eff: { pump: 0.3 }, desc: 'Altro +30% di gasolio da ogni pompa.' },
  { id: 'dMG3', tier: 3, name: 'Mitragliatrici III', cost: 140, time: 40, req: ['dMG2'], eff: { dmg: ['mg', 0.2] }, desc: 'Mitragliatrici: altro +20% di danno.' },
  { id: 'dCN2', tier: 3, name: 'Cannoni II', cost: 150, time: 45, req: ['dCN1'], eff: { dmg: ['cannon', 0.2] }, desc: 'Cannoni: altro +20% di danno.' },
  { id: 'dFL2', tier: 3, name: 'Fiamma II', cost: 140, time: 40, req: ['dFL1'], eff: { dmg: ['fire', 0.2] }, desc: 'Lanciafiamme: altro +20% di danno.' },
  { id: 'dRK1', tier: 3, name: 'Testate cave', cost: 140, time: 40, req: ['wRK'], eff: { dmg: ['rocket', 0.2] }, desc: 'Razzi e missili: +20% di danno.' },
  { id: 'dAR1', tier: 3, name: 'Spolette di prossimità', cost: 140, time: 40, req: ['wMO'], eff: { dmg: ['artillery', 0.2] }, desc: 'Artiglieria: +20% di danno.' },
  // Livello IV
  { id: 'chX', tier: 4, name: 'Telaio superpesante Mammut', cost: 220, time: 60, req: ['chH'], desc: '800 punti struttura, corazza 6.' },
  { id: 'prTR', tier: 4, name: 'Cingoli rinforzati', cost: 180, time: 50, req: ['prT'], desc: 'Scafo +80%, velocità 58%.' },
  { id: 'wCN105', tier: 4, name: 'Cannone 105 mm a canna lunga', cost: 220, time: 55, req: ['wCN75'], desc: 'Danno 120, gittata 7.' },
  { id: 'wHW', tier: 4, name: 'Obice 120 mm', cost: 240, time: 60, req: ['wMO'], desc: 'Tiro indiretto fino a 13 caselle, area ampia. Non spara sotto 3,5.' },
  { id: 'wMRL', tier: 4, name: 'Lanciarazzi multiplo pesante', cost: 220, time: 55, req: ['wRK'], desc: 'Salve di sei razzi, gittata 9, danno ad area.' },
  { id: 'arm3', tier: 4, name: 'Corazza composita III', cost: 240, time: 60, req: ['arm2'], eff: { armor: 2 }, desc: 'Altri +2 di corazza a tutti i mezzi.' },
  { id: 'dCN3', tier: 4, name: 'Cannoni III', cost: 200, time: 50, req: ['dCN2'], eff: { dmg: ['cannon', 0.2] }, desc: 'Cannoni: altro +20% di danno.' },
  { id: 'dFL3', tier: 4, name: 'Fiamma III', cost: 180, time: 50, req: ['dFL2'], eff: { dmg: ['fire', 0.2] }, desc: 'Lanciafiamme: altro +20% di danno.' },
  { id: 'dRK2', tier: 4, name: 'Razzi e missili II', cost: 200, time: 50, req: ['dRK1'], eff: { dmg: ['rocket', 0.2] }, desc: 'Razzi e missili: altro +20% di danno.' },
  { id: 'dRK3', tier: 4, name: 'Razzi e missili III', cost: 240, time: 60, req: ['dRK2'], eff: { dmg: ['rocket', 0.2] }, desc: 'Razzi e missili: altro +20% di danno.' },
  { id: 'dAR2', tier: 4, name: 'Artiglieria II', cost: 200, time: 50, req: ['dAR1'], eff: { dmg: ['artillery', 0.2] }, desc: 'Artiglieria: altro +20% di danno.' },
  { id: 'dAR3', tier: 4, name: 'Artiglieria III', cost: 240, time: 60, req: ['dAR2'], eff: { dmg: ['artillery', 0.2] }, desc: 'Artiglieria: altro +20% di danno.' },
  { id: 'nuke', tier: 4, name: 'Programma Atomo', cost: 600, time: 150, req: ['prAIR'], desc: 'Il bombardiere strategico con la bomba atomica, dall’aeroporto.' },
];
export const TECH_BY = Object.fromEntries(TECH.map(t => [t.id, t]));

// air: l'IA usa aerei e bomba atomica (dal livello IV in poi, vedi ai.js); a «Recluta» no.
export const DIFF = {
  facile: { label: 'Recluta', inc: 0.8, first: 330, gap: 130, w0: 3, wmax: 10, rs: 1.3, air: false },
  normale: { label: 'Veterano', inc: 1.0, first: 240, gap: 105, w0: 4, wmax: 14, rs: 1.0, air: true },
  difficile: { label: 'Comandante', inc: 1.3, first: 170, gap: 85, w0: 5, wmax: 20, rs: 0.8, air: true },
};
// Quota della scala delle difficoltà che vale in missione, per difficoltà (in schermaglia vale DIFF per intero):
// rendita (inc), tempi di ricerca (rs) e ondate (waves: prima ondata, intervallo, dimensione iniziale e massima).
// 0 = come «Veterano», 1 = scala piena. «Recluta» resta con la scala piena; «Comandante» ne prende una piccola quota,
// perché le missioni sono già tarate al limite e la scala piena le rende invincibili dalla terza in poi.
export const MISSION_DIFF = {
  facile: { inc: 1, rs: 1, waves: 1 },
  normale: { inc: 0, rs: 0, waves: 0 },
  difficile: { inc: 0.1, rs: 0.25, waves: 0.2 },
};
// Limite dell'esercito dell'IA: mezzi in campo più quelli in coda nelle sue fabbriche (genieri esclusi).
export const AI_ARMY = 50;
// Mezzi superati che l'IA al limite, senza difensori da mandare all'attacco, richiama in base alla volta per smontarli.
export const AI_RECALL = 4;
// Secondi senza progressi (con genieri assegnati) dopo cui l'IA smonta un suo edificio incompiuto.
export const AI_STALL = 45;
// Ordine di ricerca dell'IA, per livelli: prende la prima disponibile (requisiti e livello) che si può pagare.
export const AI_TECH = [
  'pump2', 'dMG1', 'mot1',
  'wCN', 'chM', 'prHT', 'twCN', 'wHMG', 'dCN1', 'arm', 'wRP', 'wFL',
  'chH', 'prT', 'wCN75', 'stBK', 'wAT', 'arm2', 'wRK', 'dCN2', 'pump3', 'twCN75', 'wMO',
  'chX', 'wCN105', 'prTR', 'arm3', 'dCN3', 'wHW', 'wMRL', 'dRK1', 'dAR1', 'mot2', 'dRK2', 'dAR2', 'stRP',
];

// Ordine di ricerca dell'IA del giocatore (S.autoplay): quello del nemico più le ricerche che l'IA nemica non usa
// (hovercraft dopo i cingoli; mitragliatrici, fiamma e ultimi potenziamenti in fondo), così in campagna il giocatore
// guidato dall'IA può completare tutto l'albero. L'hovercraft passa davanti quando serve (mappe d'acqua, vedi ai.js).
export const AI_TECH_P = (() => {
  const l = AI_TECH.slice();
  l.splice(l.indexOf('prT') + 1, 0, 'prV');
  l.push('dMG2', 'dFL1', 'dMG3', 'dFL2', 'dFL3', 'dRK3', 'dAR3');
  return l;
})();

// IA dalla parte del giocatore (S.autoplay, per le simulazioni di bilanciamento): tempi e dimensioni delle sue ondate;
// edge: vantaggio minimo (valore dei suoi difensori diviso valore dell'esercito e delle difese nemiche) per attaccare,
// con torrette e bunker nemici contati per defW volte il loro costo;
// first: primo attacco (s), in missione e in schermaglia; factories: fabbriche massime; hover: quota di hovercraft
// nella produzione quando servono, cioè quando la strada via terra verso il comando nemico è più lunga di hoverGain
// volte quella sull'acqua.
// air: usa aerei e bomba atomica come il nemico (dal livello IV in poi, entro il livello massimo della missione).
export const AI_PLAYER = { label: 'IA del giocatore', first: 600, gap: 95, w0: 6, wmax: 22, wstep: 2, edge: 1.2, defW: 0.5, hover: 0.7, hoverGain: 1.6, factories: 3, air: true };
// Aerei e atomica nell'IA (solo se la configurazione del lato ha air, il livello IV è aperto e almeno tier3 ricerche di
// livello III sono completate, così l'IA non lascia a metà l'esercito di livello III): share quota massima di
// aerei normali nell'esercito; aaTowers torri contraeree al massimo quando si vedono aerei o un aeroporto nemici (a ogni
// difficoltà, anche senza air: 3 con un aeroporto nemico visto, 1 ogni 2 aerei, tutte con il bombardiere; il giocatore
// guidato dall'IA, che non vede la base nemica, 2 appena usa gli aerei);
// nukeMin valore minimo (gasolio) dei bersagli entro il raggio per sganciare; safe caselle di margine oltre il raggio
// tra il punto d'impatto e gli edifici propri; saveArmy mezzi minimi per mettere da parte il gasolio del bombardiere;
// blind secondi di attesa senza bersagli conosciuti prima di mandare il bombardiere sulla base di partenza avversaria.
export const AI_AIR = { tier3: 8, share: 0.2, aaTowers: 4, nukeMin: 900, safe: 2, saveArmy: 6, blind: 60 };

/* ---------- poligono di prova ----------
   Partita speciale (newGame(diff, seed, { sandbox: true }), regole in engine/sandbox.js): la mappa è sempre la valle
   generata dal seme seed (centro pianeggiante, un lago a nord del centro per gli hovercraft, boschi) e il seme passato
   a newGame si ignora. Base del giocatore già montata in B0: comando più structs, builders genieri accanto al comando
   e i progetti designs (al più 8, come nel Progetta). Nessuna base nemica.
   res: gasolio di tutti e due i lati, rimesso a questo valore a ogni passo (il client lo mostra come «∞»): nel poligono
   produzione, costruzione, ricerca e bombardiere non costano nulla.
   gap: secondi tra un mezzo e il successivo della stessa coda (fabbrica, comando, aeroporto): il primo esce dopo gap
   secondi, così i mezzi non nascono uno sopra l'altro. Costruzioni e ricerche finiscono subito.
   enemyTech: anche il Direttorio ha tutte le ricerche (stesso progetto, stessi numeri per i due lati; torrette nemiche
   con il cannone 75).
   modes: comportamenti dei nemici (S.sandbox.enemyMode), il primo è quello di partenza: 'hold' fermi e non sparano,
   'defend' restano dove sono e sparano a ciò che entra in gittata, 'attack' vanno verso la base del giocatore.
   spawnMax: mezzi al massimo per ogni sandboxSpawn. window: secondi della finestra mobile del danno al secondo
   (S.sandbox.dps10). */
export const SANDBOX = {
  seed: 10418, res: 999999, gap: 0.1, builders: 3, structs: ['factory', 'lab', 'airfield'], enemyTech: true,
  modes: ['hold', 'defend', 'attack'], spawnMax: 10, window: 10,
  designs: [
    { c: 'H', p: 'T', w: 'CN75' }, { c: 'X', p: 'TR', w: 'CN105' }, { c: 'M', p: 'HT', w: 'HMG' }, { c: 'M', p: 'HT', w: 'FL' },
    { c: 'H', p: 'V', w: 'RK' }, { c: 'H', p: 'T', w: 'HW' }, { c: 'M', p: 'AIR', w: 'AT' }, { c: 'M', p: 'AIR', w: 'AA' },
  ],
};

/* ---------- campagna «Operazione Valle Grigia» ----------
   Ottobre 1989, Valle del Serra: la Brigata Aurora (giocatore) contro il Direttorio Ferreo (IA).
   Ogni missione:
   - objective: { type, ... } con type tra 'outpost' (pumps: pompe da avviare, poi distruggere tutti gli edifici
     nemici), 'hold' (pumps attive per time secondi consecutivi), 'survive' (resistere time secondi),
     'destroy' (comando, fabbriche e genieri nemici), 'survive_then_destroy' (time secondi, poi la base),
     'destroy_all_bases' (tutte le basi nemiche);
   - maxTier: livello massimo che il giocatore può ricercare in questa missione;
   - seed: seme della mappa (provvisorio, da fissare con il bilanciamento); map: ritocchi alla mappa
     (lake: lago al centro con due guadi; bases: 2 = seconda base nemica in ENEMY_BASE2);
   - night: true = missione notturna (solo aspetto: il client la disegna di notte; nessun effetto sulle regole);
   - weather: meteo della missione (chiave di WEATHER: 'clear', 'rain', 'fog'); weather2 (facoltativo): meteo dalla
     fase 2 dell'obiettivo 'survive_then_destroy' in poi (in «Contrattacco» smette di piovere con il contrattacco);
   - player: gasolio iniziale (res), genieri (builders), mezzi (units: progetti), edifici già pronti (structs); in
     più, in ogni missione, la Macchina di Villo (HERO, livello = numero della missione) e i veterani portati dalla
     missione prima (opts.veterans di newGame);
   - enemy: ricerche già completate (tech), livello massimo che può ricercare (maxTier), moltiplicatore di rendita
     (inc) e di tempo di ricerca (rs), costruisce o no (build: true, false o 'repair', cioè i genieri riparano
     soltanto e non piazzano edifici nuovi), ondate ('base' dalla sua base, 'edge' da fuori mappa,
     'none'), prima ondata (first, s), intervallo (gap, s), dimensione iniziale (w0), massima (wmax) e crescita per
     ondata (wstep), fabbriche massime che costruisce (factories, predefinito 2), quota dei difensori che resta in
     base quando parte un'ondata (keep, da 0 a 1, predefinito 0), usa aerei e bomba atomica (air, predefinito false:
     nessuna missione della campagna lo attiva); bases: per ogni base comando (hq), fabbriche, laboratori, torrette, bunker, pompe, genieri e mezzi
     iniziali (x, y facoltativi: centro della base, altrimenti B1).
     I tempi e le dimensioni delle ondate (e la rendita e i tempi di ricerca) sono per «Veterano»: le altre difficoltà
     li scalano secondo DIFF, per la quota in MISSION_DIFF (vedi enemyConfig in mission.js).
   - timeLimit (facoltativo, s): oltre questo tempo la missione è persa. */
export const ENEMY_BASE2 = { x: MW - 11, y: 10 };
const ET = n => AI_TECH.slice(0, n); // le prime n ricerche dell'IA, nel suo ordine (che rispetta requisiti e livelli)
const LMG = { c: 'L', p: 'W', w: 'MG' }, MCN = { c: 'M', p: 'HT', w: 'CN' }, MHMG = { c: 'M', p: 'HT', w: 'HMG' }, HCN = { c: 'H', p: 'T', w: 'CN75' };
export const MISSIONS = [
  {
    id: 'testa-di-ponte', name: 'Testa di ponte', seed: 1101, maxTier: 1, map: {}, night: true, weather: 'clear',
    brief: '12 ottobre 1989. La Brigata Aurora ha passato il Serra di notte e tiene una striscia di riva. ' +
      'A sud-est il Direttorio Ferreo ha lasciato un avamposto senza fabbriche, ma irto di torrette che i suoi genieri riparano. ' +
      'Metti in funzione sei pompe per dare gasolio alla testa di ponte, poi spazza via l’avamposto.',
    objective: { type: 'outpost', pumps: 6 },
    player: { res: 600, builders: 2, units: [LMG, LMG, LMG], structs: [] },
    enemy: {
      tech: [], maxTier: 1, inc: 0.6, build: 'repair', factories: 0, waves: 'none',
      bases: [{ hq: 1, towers: 12, pumps: 2, builders: 3, units: [LMG, LMG, LMG, LMG, LMG, LMG] }],
    },
  },
  {
    id: 'pozzi-del-guado', name: 'I pozzi del guado', seed: 2202, maxTier: 2, map: {}, night: false, weather: 'clear',
    brief: 'I pozzi lungo il guado sono l’unica riserva di gasolio rimasta nella valle, e il Direttorio li vuole quanto noi. ' +
      'La sua base è a poche ore di marcia e manderà le prime colonne presto. ' +
      'Metti in funzione otto pompe e tienile attive per nove minuti di fila: ai convogli basta questo.',
    objective: { type: 'hold', pumps: 8, time: 540 },
    player: { res: 700, builders: 3, units: [LMG, LMG, LMG], structs: [] },
    enemy: {
      tech: ['pump2'], maxTier: 1, inc: 1.0, build: true, waves: 'base', first: 150, gap: 90, w0: 4, wmax: 10,
      bases: [{ hq: 1, builders: 2, units: [LMG, LMG] }],
    },
  },
  {
    id: 'colonna-rifornimenti', name: 'La colonna dei rifornimenti', seed: 3303, maxTier: 2, map: {}, night: false, weather: 'clear',
    brief: 'Una nostra colonna di rifornimenti è ferma in fondo alla valle, con il ponte ancora da riparare. ' +
      'Il Direttorio non ha basi in zona, ma i suoi reparti mobili entreranno dai bordi, uno dopo l’altro e sempre più numerosi. ' +
      'Resisti dodici minuti, finché la colonna non è passata.',
    objective: { type: 'survive', time: 720 },
    player: { res: 900, builders: 3, units: [LMG, LMG, LMG, LMG], structs: ['factory'] },
    enemy: {
      tech: ET(10), maxTier: 2, build: false, waves: 'edge', first: 100, gap: 70, w0: 4, wmax: 18, wstep: 2,
      bases: [],
    },
  },
  {
    id: 'passo-dei-larici', name: 'Il passo dei larici', seed: 4401, maxTier: 3, map: {}, night: false, weather: 'fog',
    brief: 'Oltre il passo dei larici il Direttorio ha messo in piedi la sua prima base vera, con fabbrica e laboratorio. ' +
      'Da lì partono i mezzi che ci hanno colpito al guado. ' +
      'Distruggi il comando, le fabbriche e i genieri nemici e apri la strada verso nord.',
    objective: { type: 'destroy' },
    player: { res: 800, builders: 3, units: [LMG, LMG, MCN, MCN], structs: [] },
    enemy: {
      tech: ET(8), maxTier: 2, inc: 0.95, build: true, waves: 'base', first: 280, gap: 110, w0: 4, wmax: 14,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 9, pumps: 2, builders: 2, units: [MHMG, MCN, LMG, LMG] }],
    },
  },
  {
    id: 'diga-serra-alta', name: 'La diga di Serra Alta', seed: 5564, maxTier: 3, map: { lake: true }, night: false, weather: 'rain',
    brief: 'Il Direttorio ha aperto le chiuse della diga di Serra Alta e metà valle è finita sott’acqua. ' +
      'La sua base è oltre il lago: si arriva solo dai due guadi stretti ai lati, oppure sull’acqua con gli hovercraft. ' +
      'Scegli la strada e distruggi la base.',
    objective: { type: 'destroy' },
    player: { res: 900, builders: 3, units: [MCN, MCN, MHMG, MHMG], structs: [] },
    enemy: {
      tech: ET(20), maxTier: 3, inc: 1.1, build: true, waves: 'base', first: 280, gap: 110, w0: 5, wmax: 16, keep: 0.5, factories: 3,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 6, bunkers: 2, pumps: 2, builders: 2, units: [MCN, MCN, MHMG] }],
    },
  },
  {
    id: 'due-fuochi', name: 'Due fuochi', seed: 6612, maxTier: 3, map: { bases: 2 }, night: false, weather: 'clear',
    brief: 'Il nemico ha diviso le forze in due basi, una a est e una a sud-est, e prova a stringerci in mezzo. ' +
      'Se ne resta in piedi una, l’altra rinasce in pochi giorni. ' +
      'Distruggi tutte e due le basi del Direttorio.',
    objective: { type: 'destroy_all_bases' },
    player: { res: 1000, builders: 3, units: [MCN, MCN, MCN, MHMG, MHMG, LMG], structs: ['factory'] },
    enemy: {
      tech: ET(16), maxTier: 3, inc: 1.0, build: true, waves: 'base', first: 360, gap: 140, w0: 5, wmax: 16, factories: 3, keep: 0.4,
      bases: [
        { hq: 1, factory: 1, lab: 1, towers: 2, pumps: 2, builders: 2, units: [MCN, MCN, MHMG] },
        { x: ENEMY_BASE2.x, y: ENEMY_BASE2.y, hq: 1, factory: 1, towers: 2, pumps: 2, builders: 1, units: [MCN, MHMG] },
      ],
    },
  },
  {
    id: 'contrattacco', name: 'Contrattacco', seed: 7707, maxTier: 4, map: {}, night: false, weather: 'rain', weather2: 'clear',
    brief: 'Il Direttorio ha richiamato le riserve e lancia tutto contro la nostra linea. ' +
      'Per otto minuti dovrai solo tenere: i rinforzi non arriveranno prima. ' +
      'Poi passa al contrattacco e distruggi la base da cui partono le colonne.',
    objective: { type: 'survive_then_destroy', time: 480 },
    player: { res: 1200, builders: 3, units: [HCN, MCN, MCN, MCN, MHMG, MHMG], structs: ['factory', 'lab', 'tower', 'tower'] },
    enemy: {
      tech: ET(20), maxTier: 4, inc: 0.9, build: true, waves: 'base', first: 130, gap: 80, w0: 5, wmax: 14,
      bases: [{ hq: 1, factory: 2, lab: 1, towers: 5, bunkers: 2, pumps: 3, builders: 3, units: [HCN, MCN, MCN, MHMG] }],
    },
  },
  {
    id: 'comando-direttorio', name: 'Il comando del Direttorio', seed: 8838, maxTier: 4, map: {}, night: false, weather: 'clear',
    brief: '31 ottobre 1989. Il comando del Direttorio Ferreo è in fondo alla valle, dietro bunker e torrette. ' +
      'Ha i mezzi migliori e una rendita che sembra non finire mai. ' +
      'È l’assalto finale: distruggi comando, fabbriche e genieri, e la Valle del Serra è libera.',
    objective: { type: 'destroy' },
    player: { res: 2500, builders: 3, units: [HCN, HCN, MCN, MCN, MHMG, MHMG], structs: ['factory', 'factory', 'lab', 'tower', 'tower', 'tower', 'bunker', 'bunker'] },
    enemy: {
      tech: ET(26), maxTier: 4, inc: 1.1, build: true, waves: 'base', first: 360, gap: 150, w0: 8, wmax: 24, factories: 4, keep: 0.75,
      bases: [{ hq: 1, factory: 2, lab: 2, towers: 8, bunkers: 6, pumps: 4, builders: 3, units: [HCN, HCN, MCN, MCN, MHMG] }],
    },
  },
];
export const MISSION_BY = Object.fromEntries(MISSIONS.map(m => [m.id, m]));
// Missione da indice (0–7) o da id; undefined se non esiste.
export function missionOf(m) { return typeof m === 'number' ? MISSIONS[m] : MISSION_BY[m]; }
// Progetto di partenza dei nuovi giocatori (e della campagna).
export const DEFAULT_DESIGNS = [{ c: 'L', p: 'W', w: 'MG' }];

/* ---------- superboss delle operazioni speciali ----------
   Ogni boss è un mezzo del Direttorio (kind 'unit', owner E) con boss: id (chiave di BOSSES) e progetto BOSS_DESIGN
   (telaio CHASSIS.BOSS e arma WEAPONS.BOSS, voci non enumerabili: non si progettano). Regole in engine/boss.js.
   name, nick (soprannome), m (nome maschile), size: ingombro in caselle [lungo, largo] (per il disegno), rad: raggio in
   pixel per distanze e bersagli, hp e armor: lo scafo (la corazza vale anche per le parti), speed in pixel al secondo,
   sight: vista in caselle, prop: propulsione (W/T: a terra, V: sull'acqua, AIR: in volo), worth: valore per l'IA.
   wake (facoltativo): secondo di gioco in cui comincia a muoversi (prima, se viene colpito).
   parts: parti con punti propri [{ id, kind, name, lx, ly, hp, w }]: lx, ly posizione nello scafo in pixel (x avanti,
   y a destra; il treno usa invece la ferrovia), w arma della parte (facoltativa). arms: armi dello scafo [{ id, lx, ly, w }].
   Regola delle parti: finché una parte è intera, ogni colpo al boss va alla parte intera più vicina a chi spara e lo
   scafo non perde punti; distrutte tutte le parti, lo scafo è scoperto. La vita del boss (barra) è la somma dei punti
   dello scafo e delle parti intere (bossLife).
   phases: soglie della vita [{ at, act, text }]: sotto `at` il boss passa alla fase dopo ed esegue act: 'reinforce'
   (n mezzi in rinforzo), 'rage' (speed e rof: moltiplicatori di velocità e di attesa tra i colpi), 'dive' (si immerge
   per time secondi), 'nuke' (sgancia una bomba atomica).
   Le armi dei boss hanno famiglia 'boss' (le ricerche di danno non contano) e la chiave di un'arma di WEAPONS (key) per
   il disegno, i suoni e le regole all'impatto. */
// Regole comuni dei boss. Macchina di Villo: contro i boss vale senza HERO_POWER (il suo danno ai boss è diviso per
// HERO_POWER, il danno dei boss a lei è moltiplicato per HERO_POWER). nuke: frazione del danno della bomba atomica che
// arriva a un boss (la radiazione non li tocca). air: fattore dei colpi delle armi senza aa sparati da un aereo contro un
// boss in volo. far: gittata minima (caselle) delle armi a terra che colpiscono un boss «lontano» (far: true; li
// colpiscono anche aerei e hovercraft).
export const BOSS_RULES = { nuke: 0.25, air: 0.6, far: 7 };
const bw = (k, o) => Object.assign({}, WEAPONS[k], { family: 'boss', cost: 0, req: null }, o);
export const BOSSES = {
  colosso: {
    name: 'Il Colosso', nick: 'il martello del Direttorio', m: true, size: [3, 3], rad: 44, hp: 100000, armor: 8, speed: 14,
    sight: 10, prop: 'T', worth: 1500, wake: 780,
    intro: 'Un carro grande come una casa: abbatti le quattro torrette, poi lo scafo.',
    exposed: 'Torrette del Colosso distrutte: lo scafo è scoperto!',
    parts: [
      { id: 'cannone-sx', kind: 'cannone', name: 'Cannone pesante sinistro', lx: 6, ly: -20, hp: 30000, w: bw('CN105', { dmg: 100, rof: 2.5, range: 7.5 }) },
      { id: 'cannone-dx', kind: 'cannone', name: 'Cannone pesante destro', lx: 6, ly: 20, hp: 30000, w: bw('CN105', { dmg: 100, rof: 2.5, range: 7.5 }) },
      { id: 'razzi', kind: 'razzi', name: 'Lanciarazzi', lx: -26, ly: 0, hp: 25000, w: bw('MRL', { dmg: 90, rof: 7, range: 9 }) },
      { id: 'fiamma', kind: 'fiamma', name: 'Lanciafiamme', lx: 36, ly: 0, hp: 20000, w: bw('FL', { dmg: 15, rof: 0.4, range: 3, splash: 1 }) },
    ],
    arms: [],
    phases: [
      { at: 0.5, act: 'reinforce', n: 4, text: 'Il Colosso chiama rinforzi: mezzi nemici in arrivo!' },
      { at: 0.2, act: 'rage', speed: 1.5, rof: 0.85, text: 'Il Colosso è allo stremo e accelera: fermalo!' },
    ],
  },
  treno: {
    name: 'Il Treno corazzato', nick: 'la Freccia nera di Latina Scalo', m: true, size: [2, 1], rad: 24, hp: 30000, armor: 8,
    speed: 40, sight: 10, prop: 'T', worth: 1500, gap: 54, wait: 3,
    intro: 'Locomotiva e cinque vagoni armati corrono sulla ferrovia: stacca i vagoni uno a uno, la locomotiva per ultima.',
    exposed: 'Tutti i vagoni sono staccati: ora la locomotiva è scoperta!',
    parts: [
      { id: 'vagone-1', kind: 'mitraglie', name: 'Vagone mitraglieri', lx: 0, ly: 0, hp: 7500, w: bw('HMG', { dmg: 18, rof: 0.22, range: 6 }) },
      { id: 'vagone-2', kind: 'artiglieria', name: 'Vagone obice', lx: 0, ly: 0, hp: 8500, w: bw('HW', { dmg: 130, rof: 6.5, range: 12, minRange: 3 }) },
      { id: 'vagone-3', kind: 'contraerea', name: 'Vagone contraereo', lx: 0, ly: 0, hp: 7500, w: bw('AA', { dmg: 26, rof: 0.3, range: 8 }) },
      { id: 'vagone-4', kind: 'artiglieria', name: 'Vagone obice', lx: 0, ly: 0, hp: 8500, w: bw('HW', { dmg: 130, rof: 6.5, range: 12, minRange: 3 }) },
      { id: 'vagone-5', kind: 'mitraglie', name: 'Vagone mitraglieri', lx: 0, ly: 0, hp: 7500, w: bw('HMG', { dmg: 18, rof: 0.22, range: 6 }) },
    ],
    arms: [{ id: 'locomotiva', lx: 18, ly: 0, w: bw('CN75', { dmg: 90, rof: 2, range: 7 }) }],
    phases: [
      { at: 0.5, act: 'rage', speed: 1.5, rof: 0.8, text: 'Il Treno corazzato apre le valvole: corre più veloce!' },
    ],
  },
  leviatano: {
    name: 'Il Leviatano', nick: 'la fortezza delle acque nere', m: true, size: [3, 2], rad: 40, hp: 18000, armor: 7, speed: 30,
    sight: 12, prop: 'V', worth: 1500, far: true,
    intro: 'Un hovercraft-fortezza gira nel lago: lo raggiungono solo aerei, hovercraft e armi a lunga gittata.',
    exposed: 'Le batterie del Leviatano tacciono: lo scafo è scoperto!',
    parts: [
      { id: 'batteria-prua', kind: 'batteria', name: 'Batteria di prua', lx: 24, ly: 0, hp: 8000, w: bw('HW', { dmg: 90, rof: 7, range: 9.5, minRange: 3, splash: 1.6 }) },
      { id: 'batteria-poppa', kind: 'batteria', name: 'Batteria di poppa', lx: -24, ly: 0, hp: 8000, w: bw('HW', { dmg: 90, rof: 7, range: 9.5, minRange: 3, splash: 1.6 }) },
      { id: 'contraerea', kind: 'contraerea', name: 'Contraerea', lx: 0, ly: -17, hp: 8000, w: bw('AA', { dmg: 26, rof: 0.3, range: 8 }) },
      { id: 'cannone', kind: 'cannone', name: 'Cannone di murata', lx: 0, ly: 17, hp: 8000, w: bw('CN75', { dmg: 90, rof: 2, range: 6.5 }) },
    ],
    arms: [],
    phases: [
      { at: 0.5, act: 'dive', time: 10, text: 'Il Leviatano si immerge: riemergerà altrove nel lago!' },
    ],
  },
  fortezza: {
    name: 'La Fortezza ferrea', nick: 'il cuore d’acciaio del Direttorio', m: false, size: [4, 4], rad: 60, hp: 30000, armor: 10,
    speed: 0, sight: 11, prop: 'T', worth: 1500, fixed: true, nukeFirst: 300, nukeEvery: 150,
    intro: 'Una fortezza con lo scudo, alimentato da tre generatori: abbattili, poi colpisci il cuore.',
    exposed: 'Generatori distrutti: lo scudo della Fortezza ferrea è giù!',
    parts: [
      { id: 'generatore-1', kind: 'generatore', name: 'Generatore ovest', lx: -88, ly: -56, hp: 9000 },
      { id: 'generatore-2', kind: 'generatore', name: 'Generatore est', lx: 88, ly: -56, hp: 9000 },
      { id: 'generatore-3', kind: 'generatore', name: 'Generatore sud', lx: 0, ly: 92, hp: 9000 },
    ],
    arms: [
      { id: 'cannone', lx: 0, ly: -20, w: bw('CN105', { dmg: 80, rof: 2.5, range: 8 }) },
      { id: 'obice', lx: -16, ly: 12, w: bw('HW', { dmg: 70, rof: 8, range: 12, minRange: 3.5 }) },
      { id: 'mitragliera', lx: 18, ly: 16, w: bw('HMG', { dmg: 13, rof: 0.22, range: 6.5 }) },
    ],
    phases: [
      { at: 0.35, act: 'rage', rof: 0.7, nuke: 0.6, text: 'La Fortezza ferrea è allo stremo: spara a raffica e accelera il lancio dei bombardieri!' },
    ],
  },
  avvoltoio: {
    name: 'L’Avvoltoio', nick: 'la cannoniera dalle ali nere', m: true, size: [3, 3], rad: 42, hp: 130000, armor: 6, speed: 40,
    sight: 10, prop: 'AIR', worth: 1500, wake: 780,
    // bombardamento a tappeto: ogni `every` secondi sopra un bersaglio, n bombe in fila ogni `step` pixel, una ogni
    // `gap` secondi a partire da `delay`; danno dmg con area splash (caselle).
    bomb: { every: 20, n: 6, step: 30, dmg: 120, splash: 1.4, delay: 0.5, gap: 0.22 },
    intro: 'Una cannoniera volante gigante: la colpiscono solo la contraerea, le armi che sparano agli aerei, gli aerei e la Macchina di Villo.',
    exposed: 'Motori e mitragliere dell’Avvoltoio a terra: lo scafo è scoperto!',
    parts: [
      { id: 'motore-sx', kind: 'motore', name: 'Motore sinistro', lx: -6, ly: -34, hp: 20000 },
      { id: 'motore-dx', kind: 'motore', name: 'Motore destro', lx: -6, ly: 34, hp: 20000 },
      { id: 'mitragliera-sx', kind: 'mitragliera', name: 'Mitragliera sinistra', lx: 22, ly: -14, hp: 18000, w: bw('HMG', { dmg: 14, rof: 0.25, range: 6, aa: 1 }) },
      { id: 'mitragliera-dx', kind: 'mitragliera', name: 'Mitragliera destra', lx: 22, ly: 14, hp: 18000, w: bw('HMG', { dmg: 14, rof: 0.25, range: 6, aa: 1 }) },
    ],
    arms: [],
    phases: [
      { at: 0.5, act: 'rage', speed: 1.3, rof: 0.75, text: 'L’Avvoltoio è ferito e diventa più rabbioso!' },
      { at: 0.25, act: 'nuke', text: 'L’Avvoltoio sgancia una bomba atomica!' },
    ],
  },
};
// Progetto dei boss: parti non enumerabili, come quelle della Macchina di Villo e del bombardiere.
export const BOSS_DESIGN = { c: 'BOSS', w: 'BOSS' };
Object.defineProperty(CHASSIS, 'BOSS', {
  enumerable: false,
  value: { boss: true, name: 'Superboss', label: 'Boss', tier: 4, hp: 10000, armor: 8, cost: 0, wt: 4, size: [96, 96], rad: 44, req: null },
});
Object.defineProperty(WEAPONS, 'BOSS', {
  enumerable: false,
  value: { key: 'BOSS', boss: true, name: 'Armi del boss', short: 'Boss', tier: 4, family: 'boss', dmg: 0, rof: 1, range: 0, splash: 0, proj: 'none', cost: 0, req: null },
});
export const isBossDesign = d => !!d && !!((CHASSIS[d.c] && CHASSIS[d.c].boss) || (WEAPONS[d.w] && WEAPONS[d.w].boss));

/* ---------- operazioni speciali ----------
   Partite sciolte con un superboss, giocabili in qualsiasi ordine (newGame(diff, seed, { operation: id }); il seme
   passato si ignora: la mappa è sempre quella di `seed`). Campi come le missioni (MISSIONS): map è l'id di una mappa
   disegnata (stringa) oppure i ritocchi della valle generata (oggetto, come MISSIONS[].map); weather, night, maxTier;
   player: gasolio, genieri, mezzi, edifici già pronti, ricerche (tech) e progetti (designs) di partenza; enemy: come in
   missione (air: usa aerei e bomba atomica); boss: chiave di BOSSES. In ogni operazione c'è la Macchina di Villo al
   livello OPERATION_HERO_LEVEL. Si vince distruggendo il boss; si perde come in missione (comando, fabbriche e genieri
   distrutti). */
export const OPERATION_HERO_LEVEL = 6;
// Durata in minuti a parole per i briefing, ricavata dai dati (così testo e regole non divergono).
const NUM_IT = ['zero', 'un', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici',
  'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove', 'venti'];
const minutesIt = sec => { const m = Math.max(1, Math.round(sec / 60)); return (NUM_IT[m] || String(m)) + (m === 1 ? ' minuto' : ' minuti'); };
const HAT = { c: 'H', p: 'T', w: 'AT' }, HRK = { c: 'H', p: 'T', w: 'RK' }, MFL = { c: 'M', p: 'HT', w: 'FL' }, MRP = { c: 'M', p: 'HT', w: 'RP' };
const MAA = { c: 'M', p: 'HT', w: 'AA' }, MVRK = { c: 'M', p: 'V', w: 'RK' }, HVCN = { c: 'H', p: 'V', w: 'CN75' }, HMO = { c: 'H', p: 'T', w: 'MO' };
export const OPERATIONS = [
  {
    id: 'ferro-sul-serra', name: 'Ferro sul Serra', seed: 1501, map: {}, weather: 'clear', night: false, maxTier: 3, boss: 'colosso',
    brief: 'Novembre 1989. Dalle officine del Direttorio è uscito il Colosso, un carro grande come una casa con quattro torrette. ' +
      'Fra ' + minutesIt(BOSSES.colosso.wake) + ' si metterà in marcia verso la tua base, e niente di quello che hai oggi lo ferma. ' +
      'Prepara l’esercito, abbatti le torrette una per una e poi sfonda lo scafo.',
    player: { res: 1500, builders: 3, units: [MCN, MCN, MCN, MHMG, MHMG], structs: ['factory', 'lab'], tech: ET(12), designs: [MCN, MHMG, MFL, MRP] },
    enemy: {
      tech: ET(12), maxTier: 3, inc: 0.8, build: true, waves: 'base', first: 400, gap: 170, w0: 4, wmax: 10, factories: 2, keep: 0.3,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 4, pumps: 2, builders: 2, units: [MCN, MCN, MHMG] }],
    },
  },
  {
    id: 'binario-morto', name: 'Binario morto', seed: 2602, map: 'latina', weather: 'clear', night: false, maxTier: 4, boss: 'treno',
    brief: 'Il Direttorio ha blindato un treno e lo fa correre avanti e indietro sulla ferrovia di Latina Scalo. ' +
      'Le sue artiglierie tengono sotto tiro mezza pianura e i vagoni si coprono a vicenda. ' +
      'Risali dal lido, stacca i vagoni uno a uno e lascia la locomotiva su un binario morto.',
    player: { res: 1800, builders: 3, units: [HCN, HCN, MCN, MCN, MHMG, MHMG], structs: ['factory', 'lab'], tech: ET(20), designs: [HCN, MHMG, HAT, HRK] },
    enemy: {
      tech: ET(20), maxTier: 4, inc: 1.0, build: true, waves: 'base', first: 360, gap: 150, w0: 5, wmax: 14, factories: 2, keep: 0.4,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 3, bunkers: 1, pumps: 3, builders: 2, units: [HCN, MCN, MHMG] }],
    },
  },
  {
    id: 'acque-nere', name: 'Acque nere', seed: 5564, map: { lake: true }, weather: 'rain', night: false, maxTier: 4, boss: 'leviatano',
    brief: 'Nel lago della diga gira il Leviatano, un hovercraft-fortezza che bombarda ogni riva a tiro dei suoi obici. ' +
      'Da terra lo raggiungono solo le armi a lunga gittata; per il resto servono hovercraft e aerei. ' +
      'Quando è ferito si immerge e riemerge dove non te lo aspetti: non dargli tregua.',
    player: { res: 1800, builders: 3, units: [HCN, MCN, MCN, MHMG, MVRK, MVRK], structs: ['factory', 'lab'], tech: ET(23).concat(['prV']), designs: [MVRK, HVCN, HCN, HMO] },
    enemy: {
      tech: ET(20), maxTier: 4, inc: 1.0, build: true, waves: 'base', first: 360, gap: 150, w0: 5, wmax: 14, factories: 2, keep: 0.4,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 4, bunkers: 1, pumps: 3, builders: 2, units: [HCN, MCN, MHMG] }],
    },
  },
  {
    id: 'cuore-d-acciaio', name: 'Il cuore d’acciaio', seed: 4703, map: {}, weather: 'clear', night: true, maxTier: 4, boss: 'fortezza',
    brief: 'Di notte, davanti alla base del Direttorio, si accendono le luci della Fortezza ferrea. ' +
      'Uno scudo la protegge finché girano i suoi tre generatori, e ogni due minuti e mezzo dal suo cortile decolla un bombardiere atomico. ' +
      'Tieni pronta la contraerea, abbatti i generatori e spegni il cuore d’acciaio.',
    player: { res: 2500, builders: 3, units: [HCN, HCN, MCN, MCN, MHMG, MAA], structs: ['factory', 'factory', 'lab', 'aatower', 'aatower', 'aatower', 'aatower', 'tower', 'tower'], tech: ET(23).concat(['wAA']), designs: [HCN, MHMG, HAT, MAA] },
    enemy: {
      tech: ET(26), maxTier: 4, inc: 0.75, build: true, waves: 'base', first: 420, gap: 170, w0: 5, wmax: 10, factories: 2, keep: 0.4, air: true,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 2, pumps: 3, builders: 2, units: [HCN, MCN, MHMG] }],
    },
  },
  {
    id: 'ali-nere', name: 'Ali nere', seed: 5809, map: {}, weather: 'fog', night: false, maxTier: 4, boss: 'avvoltoio',
    brief: 'Nella nebbia si sente un rombo di motori: è l’Avvoltoio, la cannoniera volante del Direttorio. ' +
      'Bombarda a tappeto tutto quello che trova e, se lo ferisci a morte, sgancia l’atomica. ' +
      'Cannoni e mortai non lo toccano: servono contraerea, razzi, aerei e la Macchina di Villo.',
    player: { res: 2000, builders: 3, units: [HCN, MCN, MCN, MHMG, MAA, MAA], structs: ['factory', 'lab', 'aatower', 'aatower'], tech: ET(23).concat(['wAA']), designs: [MAA, HRK, HCN, MHMG] },
    enemy: {
      tech: ET(26), maxTier: 4, inc: 1.0, build: true, waves: 'base', first: 360, gap: 150, w0: 5, wmax: 14, factories: 2, keep: 0.4, air: true,
      bases: [{ hq: 1, factory: 1, lab: 1, towers: 4, bunkers: 1, pumps: 3, builders: 2, units: [HCN, MCN, MHMG] }],
    },
  },
];
export const OPERATION_BY = Object.fromEntries(OPERATIONS.map(o => [o.id, o]));
// Operazione da indice (0–4) o da id; undefined se non esiste.
export function operationOf(o) { return typeof o === 'number' ? OPERATIONS[o] : OPERATION_BY[o]; }
