// Simulazione di bilanciamento delle operazioni speciali (piano 11, fase C).
// Per ogni operazione si giocano N partite con il giocatore guidato dall'IA (autoplay) e N partite con la sola Macchina
// di Villo: in queste il giocatore non ha esercito (restano base, genieri fermi e Villo), il nemico non manda ondate e
// la Macchina di Villo va dritta sul boss e lo attacca appena lo vede e lo può colpire. Il piano chiede che ogni
// operazione si possa vincere in autoplay e che Villo da sola non vinca in meno di 5 minuti.
//
//   node tests/balance/operazioni.mjs [id dell'operazione …]
//
// Variabili d'ambiente:
//   N     partite per operazione e per modo (predefinito 3)
//   DIFF  difficoltà: facile, normale, difficile (predefinito normale, «Veterano»)
//   CAP   limite di una partita in minuti di gioco (predefinito 40): oltre, la partita conta come persa («limite»)
//   DT    passo di simulazione in secondi (predefinito 0.05, come nel gioco)
//   J     partite in parallelo (predefinito: numero di processori, al massimo 8)
//   SOLO  0 = solo autoplay, 1 = solo Villo da sola (predefinito: tutti e due)
//   V     1 = una riga per ogni partita
//
// Risultati in tests/balance/out/operazioni-<diff>.json e riassunto a schermo.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ENGINE = new URL('../../engine/index.js', import.meta.url).href;

/* ---------- una partita (nel worker) ---------- */
async function workerMain() {
  const W = await import(ENGINE);
  parentPort.on('message', job => {
    const { op, k, g, diff, cap, dt, solo } = job;
    const orig = Math.random;
    Math.random = W.mulberry32((1000 * (k + 1) + g * 7919 + (solo ? 31 : 17)) >>> 0);
    let end = null, heroDown = 0, nukes = 0;
    const lostU = [0, 0], phases = [], parts = [];
    const off = W.onEvent((t, d) => {
      if (t === 'end') end = d;
      else if (t === 'fx' && d.k === 'boom' && d.kind === 'unit' && !d.boss) lostU[d.owner]++;
      else if (t === 'hero' && d.state === 'down') heroDown++;
      else if (t === 'boss' && d.state === 'phase') phases.push(Math.round(W.S.time));
      else if (t === 'boss' && d.state === 'part') parts.push(Math.round(W.S.time));
      else if (t === 'nuke' && d.state === 'boom') nukes++;
    });
    const t0 = Date.now();
    let res;
    try {
      W.newGame(diff, 1, { operation: op, autoplay: !solo });
      const S = W.S;
      if (solo) {
        for (const e of S.ents) if (e.owner === W.P && e.kind === 'unit' && !e.hero && !e.builder) { e.dead = true; W.idx.delete(e.id); }
        S.ents = S.ents.filter(e => !e.dead);
        S.ecfg.waves = 'none'; S.ai.nextAttack = 1e9;
      }
      const steps = Math.round(cap * 60 / dt), every = Math.round(60 / dt), steer = Math.max(1, Math.round(2 / dt));
      // ogni minuto: [minuto, vita del boss in %, mezzi armati G, mezzi armati N]
      const trace = [];
      const sample = () => {
        const b = W.bossOf(), a = [0, 0];
        for (const e of S.ents) if (!e.dead && e.kind === 'unit' && !e.builder && !e.boss) a[e.owner]++;
        return [+(S.time / 60).toFixed(1), b ? Math.round(W.bossLife(b).frac * 100) : 0, a[0], a[1]];
      };
      for (let i = 0; i < steps && S.phase === 'play'; i++) {
        if (solo && i % steer === 0) {
          const b = W.bossOf(), h = S.ents.find(e => e.hero && !e.dead);
          if (b && h) {
            if (W.canSee(W.P, b) && W.canHit(W.weaponOf(h), b, h)) { if (h.order.t !== 'attack') W.cmdAttack([h], b); }
            else W.cmdMove([h], b.x, b.y, false);
          }
        }
        W.step(dt);
        if (i % every === 0) trace.push(sample());
        if (i % 200 === 0) for (const e of S.ents) if (Number.isNaN(e.x) || Number.isNaN(e.y) || Number.isNaN(e.hp)) throw new Error(`NaN nell'entità ${e.id} (${e.boss || e.type || 'mezzo'})`);
      }
      trace.push(sample());
      const b = W.bossOf();
      res = {
        op, g, solo, won: S.phase === 'won', phase: S.phase, reason: end ? end.reason : 'limite', time: S.time,
        bossLife: b ? W.bossLife(b).frac : 0, phases, parts, nukes, heroDown, lostP: lostU[0], lostE: lostU[1],
        madeP: S.stats.made[0], madeE: S.stats.made[1], trace, wall: (Date.now() - t0) / 1000,
      };
    } catch (err) {
      res = { op, g, solo, error: String(err && err.stack || err) };
    } finally { off(); Math.random = orig; }
    parentPort.postMessage(res);
  });
}

/* ---------- operazioni (thread principale) ---------- */
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mins = s => s == null ? '–' : (s / 60).toFixed(1);

async function main() {
  const W = await import(ENGINE);
  const N = Math.max(1, +(process.env.N || 3));
  const diff = process.env.DIFF || 'normale';
  if (!W.DIFF[diff]) throw new Error(`Difficoltà sconosciuta: ${diff}`);
  const cap = +(process.env.CAP || 40), dt = +(process.env.DT || 0.05);
  const J = Math.max(1, +(process.env.J || Math.min(8, availableParallelism())));
  const modes = process.env.SOLO === '0' ? [false] : process.env.SOLO === '1' ? [true] : [false, true];
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : W.OPERATIONS.map(o => o.id);
  for (const id of ids) if (!W.OPERATION_BY[id]) throw new Error(`Operazione sconosciuta: ${id}`);

  const jobs = [];
  for (const id of ids) for (const solo of modes) for (let g = 0; g < N; g++) jobs.push({ op: id, k: W.OPERATIONS.findIndex(o => o.id === id), g, diff, cap, dt, solo });
  const started = Date.now();
  const workers = Array.from({ length: Math.min(J, jobs.length) }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { worker: true } }));
  for (const w of workers) w.on('error', e => { console.error(e); process.exit(1); });
  const line = r => console.log(r.error ? `  ${r.op}#${r.g}${r.solo ? ' (Villo)' : ''} ERRORE ${r.error}` :
    `  ${r.op}#${r.g}${r.solo ? ' (Villo)' : ''}: ${r.won ? 'vinta' : 'persa'} (${r.reason}) ${mins(r.time)} min · boss ${Math.round(r.bossLife * 100)}% · parti ${r.parts.length} · fasi ${r.phases.join('/') || '–'} · atomiche ${r.nukes} · Villo giù ${r.heroDown} · mezzi G ${r.madeP}/${r.lostP} N ${r.madeE}/${r.lostE} · ${r.wall.toFixed(1)} s`);
  const results = await new Promise(resolve => {
    const out = [], queue = [...jobs]; let busy = 0;
    const next = w => {
      if (!queue.length) { if (!busy) resolve(out); return; }
      const job = queue.shift(); busy++;
      w.once('message', r => { busy--; out.push(r); if (process.env.V) line(r); next(w); });
      w.postMessage(job);
    };
    for (const w of workers) next(w);
  });
  for (const w of workers) await w.terminate();

  const errors = results.filter(r => r.error);
  for (const r of errors) console.error(`${r.op}#${r.g}${r.solo ? ' (Villo)' : ''}: ${r.error}`);
  if (errors.length) process.exitCode = 1;
  const report = { diff, N, cap, dt, date: new Date().toISOString(), operations: [] };
  const sum = list => {
    const ok = list.filter(r => !r.error), won = ok.filter(r => r.won), wt = won.map(r => r.time), reasons = {};
    for (const r of ok.filter(r => !r.won)) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    return {
      games: ok.length, wins: won.length, won: { avg: avg(wt), median: median(wt), min: wt.length ? Math.min(...wt) : null, max: wt.length ? Math.max(...wt) : null },
      lostReasons: reasons, bossLifeLeft: avg(ok.filter(r => !r.won).map(r => r.bossLife)), heroDown: avg(ok.map(r => r.heroDown)),
      nukes: avg(ok.map(r => r.nukes)), games_detail: [...ok].sort((a, b) => a.g - b.g),
    };
  };
  for (const id of ids) {
    const O = W.OPERATION_BY[id];
    const entry = { id, name: O.name, boss: O.boss };
    if (modes.includes(false)) entry.autoplay = sum(results.filter(r => r.op === id && !r.solo));
    if (modes.includes(true)) entry.villo = sum(results.filter(r => r.op === id && r.solo));
    report.operations.push(entry);
  }
  report.wallSeconds = (Date.now() - started) / 1000;
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'out');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `operazioni-${diff}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));

  // riassunto
  const lost = s => Object.entries(s.lostReasons).map(([k, v]) => `${k} ${v}`).join(', ') || '–';
  const left = s => s.bossLifeLeft == null ? '' : ` (boss ${Math.round(s.bossLifeLeft * 100)}%)`;
  const rows = report.operations.map(o => [
    o.name, W.BOSSES[o.boss].name,
    ...(o.autoplay ? [`${o.autoplay.wins}/${o.autoplay.games}`, mins(o.autoplay.won.median), o.autoplay.won.min == null ? '–' : `${mins(o.autoplay.won.min)}–${mins(o.autoplay.won.max)}`, lost(o.autoplay) + left(o.autoplay)] : []),
    ...(o.villo ? [`${o.villo.wins}/${o.villo.games}`, o.villo.won.min == null ? '–' : mins(o.villo.won.min), lost(o.villo) + left(o.villo)] : []),
  ]);
  const head = ['Operazione', 'Boss',
    ...(modes.includes(false) ? ['Vinte', 'Mediana', 'Min–max', 'Sconfitte'] : []),
    ...(modes.includes(true) ? ['Villo: vinte', 'Villo: più veloce', 'Villo: sconfitte'] : [])];
  const wd = head.map((h, k) => Math.max(h.length, ...rows.map(r => String(r[k]).length)));
  const fmt = r => r.map((c, k) => String(c).padEnd(wd[k])).join('  ');
  console.log(`\nOperazioni speciali a «${W.DIFF[diff].label}», ${N} partite per modo, limite ${cap} min, passo ${dt} s (durate in minuti di gioco delle partite vinte)`);
  console.log(fmt(head)); console.log(wd.map(n => '-'.repeat(n)).join('  '));
  for (const r of rows) console.log(fmt(r));
  const fast = results.filter(r => r.solo && r.won && r.time < 300);
  if (fast.length) console.log(`ATTENZIONE: la Macchina di Villo da sola vince in meno di 5 minuti: ${fast.map(r => `${r.op}#${r.g} ${mins(r.time)} min`).join(', ')}`);
  console.log(`\nRisultati in ${file} · ${report.wallSeconds.toFixed(0)} s`);
}

if (isMainThread) await main();
else if (workerData && workerData.worker) await workerMain();
