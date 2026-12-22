// Punto d'ingresso del motore: il client e i test importano solo da qui.
export * from './data.js';
export * from './util.js';
export { genMap, bfsReach, missionMap, FORDS, LAKE_HALF } from './map.js';
export { MAPS, MAP_BY, mapDef, drawnMap, parseMap } from './maps/index.js';
export * from './world.js';
export * from './path.js';
export * from './orders.js';
export * from './combat.js';
export { step, alive, pumpRate, updUnit, updStruct, followPath } from './sim.js';
export { aiTick, aiDesign, nukeTarget } from './ai.js';
export { bossLife, bossOf, spawnBoss } from './boss.js';
export { finishOperation, normalizeOps } from './operation.js';
export { updateObjective, missionTick } from './mission.js';
export * from './campaign.js';
export { sandboxSpawn, sandboxSet, sandboxClear, sandboxResetStats, statKey, designKey, NUKE_KEY } from './sandbox.js';
