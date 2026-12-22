# Piano 11 · Operazioni speciali con superboss, aerei, bomba atomica e poligono di prova

Richiesta del proprietario: «campagne singole, tipo 4/5, dove ci sono dei superboss, e la possibilità di usare anche
unità aeree con bombe atomiche». Scelte del proprietario: **5 operazioni sciolte** giocabili in qualsiasi ordine;
la bomba atomica la usano **tutti e due i lati**; la **Macchina di Villo c'è anche nelle operazioni**.

Aggiunta successiva del proprietario: un **poligono di prova** dove si costruisce tutto con tempi di produzione zero
per provare le unità sui nemici (fase B).

Tutto originale: nomi, mezzi, boss e testi sono nostri. Il lavoro va in tre fasi, ognuna con il suo commit.

## Fase A · Aerei e bomba atomica

### Aerei
- **Propulsione «Rotori»** (`PROPS.AIR`, ricerca `prAIR`, livello 3): il mezzo vola sopra ogni terreno (acqua,
  roccia, città, bosco), in linea retta, non è bloccato dagli altri mezzi, non prende il vantaggio della strada né il
  fango. Veloce (×1,5), fragile (punti ×0,7). Non porta genieri.
- **Aeroporto** (`STRUCTS.airfield`, 3×3, livello 3): l'unico edificio che produce i progetti con i rotori (le
  fabbriche no). Ha una pista e un'antenna radar.
- **Chi colpisce gli aerei**: solo le armi con `aa` (fattore contro gli aerei): mitragliatrici ×0,5, razzi e missili
  ×0,6, la nuova **Contraerea** (`WEAPONS.AA`, livello 2, ×1,3 contro aerei e ×0,3 contro terra) e la nuova **Torre
  contraerea** (`STRUCTS.aatower`). Cannoni, mortai, obici e lanciafiamme non colpiscono gli aerei. Gli aerei
  colpiscono il terreno con la loro arma, come i mezzi.
- La nebbia di guerra e il meteo valgono anche per gli aerei (la nebbia riduce la vista, la pioggia no).

### Bomba atomica
- **Ricerca «Programma Atomo»** (`nuke`, livello 4, cara e lunga).
- **Bombardiere strategico** (`NUKE.bomber`, non progettabile): si produce all'aeroporto dopo la ricerca. Costa
  1500 di gasolio e 120 s; al più **uno in volo per lato**; dopo ogni bomba il lato aspetta 180 s prima di poterne
  produrre un altro.
- **Ordine «Sgancia»**: si sceglie il punto; il bombardiere vola fin lì (si può abbattere: 900 punti struttura) e
  sgancia. La bomba cade in 4 s, poi esplode:
  - raggio 7 caselle: danno pieno (6000) al centro, che cala fino a 0 al bordo, **per tutti e due i lati**;
  - crateri e terreno bruciato che restano; alberi abbattuti;
  - **zona radioattiva** per 60 s nel raggio di 4 caselle: 8 punti al secondo a chi ci sta dentro.
- **Allarmi**: quando un bombardiere nemico decolla, allarme con la sua posizione; quando sgancia, conto alla rovescia
  di 4 s sul punto d'impatto.
- **IA nemica**: dal livello 4, in schermaglia («Veterano» e «Comandante») e nelle operazioni dove è prevista,
  costruisce un aeroporto e un bombardiere; mira dove il giocatore ha più valore concentrato. Nella campagna il nemico
  non usa la bomba (equilibrio della campagna invariato); il giocatore la può usare nelle missioni 7 e 8.
- **Effetto** (client): lampo bianco su tutto lo schermo, palla di fuoco, onda d'urto che corre sul terreno e piega
  gli alberi, fungo che sale per una decina di secondi, anello di condensazione, cenere che ricade, rombo lungo e
  scossa forte; di notte illumina tutta la mappa. Con «riduci movimento» niente lampo a tutto schermo né scossa.

## Fase B · Poligono di prova

Richiesta del proprietario: un livello speciale dove si può costruire tutto e provare le unità contro i nemici, con
tempi di produzione zero. Nuova voce **«Poligono di prova»** nel menu (sotto le operazioni speciali).

- **Mappa**: valle generata con seme fisso, pianeggiante al centro (campo di tiro), base del giocatore già montata
  (comando, fabbrica, aeroporto, laboratorio), un po' d'acqua e di bosco per provare hovercraft, aerei e fuoco.
- **Tutto sbloccato**: tutte le ricerche fatte (livello 4, atomica compresa), tutti i telai, armi e propulsioni nel
  Progetta; crediti illimitati (mostrati come «∞», niente costi).
- **Tempi zero**: produzione, costruzione e ricerca istantanee; il bombardiere atomico si produce subito, senza attesa
  di 180 s e senza il limite di uno per lato. I mezzi escono dalla fabbrica uno dopo l'altro senza aspettare.
- **Nemici a comando**: pannello **«Nemici»** per far comparire mezzi del Direttorio Ferreo dove tocchi: qualsiasi
  progetto (telaio, arma, propulsione), quantità 1/5/10, grado (Recluta…Asso); torrette e bunker nemici; più avanti
  anche i boss delle operazioni (fase C). Comportamento dei nemici: **«Fermi»** (bersagli), **«Difendono»** (sparano
  solo a chi entra in gittata), **«Attaccano»** (vengono verso la tua base). Pulsanti «Togli i nemici» e «Togli i
  miei».
- **Interruttori**: «Base invincibile», «Macchina di Villo» sì/no (livello scelto 1–8), meteo (sereno, pioggia,
  nebbia), giorno/notte, nebbia di guerra sì/no.
- **Misure**: piccolo pannello con danni fatti e subiti, uccisioni e perdite per progetto e il danno al secondo degli
  ultimi 10 s, per confrontare le unità. Pulsante «Azzera».
- Niente vittoria né sconfitta; la partita si chiude dal menu. Il poligono non lascia traccia nella campagna e non
  conta per le operazioni.

## Fase C · Cinque operazioni speciali con superboss

Nuova voce **«Operazioni speciali»** nel menu, accanto a Campagna e Schermaglia. Le operazioni non dipendono dalla
campagna: si giocano in qualsiasi ordine, ognuna da sola, con ricerche e progetti di partenza propri; il gioco ricorda
quali sono vinte e il miglior tempo. In ognuna c'è la **Macchina di Villo** (livello della missione 6) e un
**superboss**.

| # | Operazione | Mappa | Superboss | Come si batte |
|---|---|---|---|---|
| 1 | Ferro sul Serra | valle generata | **Il Colosso**: carro gigante (3×3 caselle) con quattro torrette (due cannoni pesanti, lanciarazzi, lanciafiamme) | si distruggono le torrette una per una, poi lo scafo; sotto metà chiama rinforzi, sotto un quinto accelera |
| 2 | Binario morto | Latina | **Il Treno corazzato**: locomotiva e cinque vagoni (artiglieria, contraerea, mitraglie) che corrono sulla ferrovia di Latina Scalo | ogni vagone si stacca quando è distrutto; la locomotiva per ultima |
| 3 | Acque nere | lago (diga) | **Il Leviatano**: hovercraft-fortezza che gira nel lago e bombarda le rive | lo raggiungono solo aerei, hovercraft e armi a lunga gittata; sotto metà si immerge per 10 s e riemerge altrove |
| 4 | Il cuore d'acciaio | valle generata, notte | **La Fortezza ferrea**: fortezza immobile con scudo, protetta da tre generatori | finché c'è un generatore lo scudo assorbe i colpi; ogni 150 s fa decollare un bombardiere atomico |
| 5 | Ali nere | valle generata, nebbia | **L'Avvoltoio**: cannoniera volante gigante | la colpiscono solo contraerea, armi con `aa`, aerei e la Macchina di Villo; bombarda a tappeto e, sotto un quarto, sgancia un'atomica |

- **Forza dei boss**: tarata perché la Macchina di Villo da sola non basti in fretta: il boss la prende di mira e può
  mandarla dal carrozziere; l'esercito serve per torrette, vagoni, generatori, scorte e contraerea. Obiettivo: la
  vittoria con un'operazione giocata bene in 15–25 minuti a «Veterano».
- **Interfaccia del boss**: presentazione di 3 s (la visuale va sul boss, titolo con nome e soprannome), barra della
  vita grande in alto con le fasi, avvisi a ogni fase, musica al culmine durante lo scontro, morte con esplosione
  enorme a più fasi e rallentatore di un secondo.

### La Vecchia di Villo (aggiunta del proprietario, sostituisce la moto)

Nelle operazioni con il superboss, quando la Macchina di Villo esplode non arriva più la moto: arriva **la vecchia
utilitaria di Villo** («la Vecchia», una piccola tre porte anni '80 scolorita, ammaccata e con la ruggine; disegno
originale, nessun nome o marchio vero) che corre a salvarlo. È **500 volte più potente della Macchina**.

- Compare accanto al comando con la scritta «ARRIVA LA VECCHIA DI VILLO», clacson e sgommata; senza ordini va da sola
  verso il boss. Danno e punti ×500 rispetto alla Macchina dello stesso livello; contro i boss niente riduzione di
  `BOSS_RULES`. I suoi colpi non toccano i boss: i boss li finisce solo il colpo finale.
- **Colpo finale**: a 4 caselle dal boss la Vecchia si ferma (invulnerabile, e il boss resta «stordito»: non spara) e dal tetto si apre il **megalaser**:
  carica, raggio enorme sul boss per `laser` secondi; poi Villo scende e tira il **cazzotto**, che distrugge il boss
  con il finale animato diverso per ogni boss (quelli già fatti).
- Se la Vecchia viene distrutta, la Macchina torna dopo `HERO.respawn`; alla distruzione successiva torna la Vecchia.
- Solo nelle operazioni; nel poligono c'è l'interruttore «La Vecchia».
- Contratto: `HERO.vecchia`; entità con `vecchia: true`; evento `hero` con `state` `vecchia` (arrivo), `laser`
  (`{ boss, eid, x, y, t }`) e `punch`; `u.punch` con la fase (`laser` o `punch`); `boss` `down` con `by: 'punch'`;
  `sandboxSet({ vecchia })`. La moto e i suoi campi (`moto`, `HERO.moto`) spariscono.

## Contratto tra motore e client

- **Aerei**: `PROPS.AIR` (`air: true`); sui mezzi `u.air`; `WEAPONS[].aa` (fattore contro gli aerei, assente = non
  colpisce); `WEAPONS.AA`; `STRUCTS.airfield`, `STRUCTS.aatower`; le fabbriche rifiutano i progetti con `AIR`.
- **Atomica**: `NUKE` (costo, tempo, punti, raggio, danno, radiazione, attesa); tecnologia `nuke`; mezzo con
  `bomber: true`; `orderNuke(owner, id, x, y)`; `S.nukes` (bombe in volo o in caduta, zone radioattive), salvato;
  evento `nuke` `{ state: 'launch' | 'drop' | 'boom' | 'fallout_end', owner, x, y, t }` con avvisi.
- **Operazioni**: `OPERATIONS` [{ id, name, brief, map, seed, weather, night, maxTier, player, enemy, boss }];
  `newGame(diff, seed, { operation: id })`; `S.operation`; nello stato salvato del client `ops { [id]: { done, best } }`
  (con `finishOperation`).
- **Boss**: `BOSSES` (tabella per id: nome, soprannome, dimensioni, punti, parti, fasi, attacchi); il boss è un mezzo
  con `boss: id`, `parts` [{ id, kind, hp, max, x, y, dead }], `phase`, `shield`; evento `boss`
  `{ id, state: 'intro' | 'phase' | 'part' | 'shield' | 'down', phase, part, x, y }`.
- **Poligono**: `newGame(diff, seed, { sandbox: true })`; `S.sandbox` `{ enemyMode: 'hold' | 'defend' | 'attack',
  baseGod, stats }` (con `S.sandbox` le produzioni, costruzioni e ricerche finiscono subito e i costi sono zero);
  `sandboxSpawn(owner, { design | struct, n, rank }, x, y)`, `sandboxSet(opts)` (comportamento, base invincibile,
  Villo, meteo, notte, nebbia), `sandboxClear(owner)`; `S.sandbox.stats` `{ [designId]: { dealt, taken, kills, lost } }`
  e `dps10`; `sandboxResetStats()`.
- Tutto il resto (schermaglia senza aerei nemici a «Recluta», campagna 1–6) resta com'è.

## Verifica

- Test del motore: aerei (volo, chi li colpisce, aeroporto), atomica (danno per distanza, tutti e due i lati,
  radiazione, attesa, un bombardiere per lato, salvataggi), IA che la usa, operazioni (partenza, vittoria, sconfitta,
  salvataggi), poligono (tempi zero, costi zero, comparsa nemici, comportamenti, misure), ogni boss (parti, fasi, scudo, ferrovia, immersione, volo).
- Partite simulate: ogni operazione si può vincere con l'IA in autoplay, e la Macchina di Villo da sola non vince
  in meno di 5 minuti.
- Browser: nessun errore; aerei, atomica e boss su computer e telefono; fps a «auto» non peggiori di oggi durante
  l'atomica e lo scontro con il boss.

## Sotto-compiti

| # | Fase | Agente | Compito |
|---|---|---|---|
| 1 | A | backend | aerei, contraerea, aeroporto, atomica, IA |
| 2 | A | frontend | aerei (con ombra a terra e quota), aeroporto, torre contraerea, ordine «Sgancia», allarmi, effetto atomico; può partire con il contratto qui sopra |
| 3 | A | tester | test e prove della fase A; poi commit |
| 4 | B | backend | poligono: partita speciale, tempi e costi zero, comparsa dei nemici, comportamenti, misure |
| 5 | B | frontend | voce di menu, pannello «Nemici» con piazzamento, interruttori, pannello delle misure, «∞» |
| 6 | B | tester | test e prove del poligono; poi commit |
| 7 | C | backend | operazioni, cinque boss, IA dei boss, stato delle operazioni |
| 8 | C | frontend | menu «Operazioni speciali», disegno e animazioni dei boss, presentazione, barra della vita, musica |
| 9 | C | tester | test e prove della fase C; poi commit |
