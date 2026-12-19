// The environment module, when it's there: its terrain regions count as surfaces, and its rain soaks creatures and puts out fires. This only
// reads what it stores. Where a reaction changes its ground, a hole is cut in its region, so its own rules stop there too.

import { MODULE_ID, STATE_EFFECTS, WET_SLUG, creatureOf, floorOf, hasLevels, inLevel, isCreatureActor, levelOf, squareAt, topLevelOf } from "./foundry.js";
import { environmentMaterial, openSquares, squareKey, squareOf } from "../src/surfaces.js";
import { DIRECTIONS, WEATHER } from "../../pf2e-resolution-core/src/environment/catalog.js";
import { normalizeState, soaked } from "../../pf2e-resolution-core/src/environment/weather.js";

export const ENVIRONMENT_ID = "pf2e-automatic-environment-resolution";

const terrainOf = (region) => region?.flags?.[ENVIRONMENT_ID]?.terrain?.key ?? null;
const environmentData = (scene) => scene?.flags?.[ENVIRONMENT_ID]?.environment ?? {};

function squaresOfRegion(region) {
    const scene = region.parent;
    const size = scene.grid.size;
    const { width, height } = scene.dimensions;
    const keys = [];
    // (On its floor, for a region on a level.)
    const elevation = Number.isFinite(region.elevation?.bottom) ? region.elevation.bottom : 0;
    for (let x = 0; x * size < width; x++) {
        for (let y = 0; y * size < height; y++) {
            const point = { x: (x + 0.5) * size, y: (y + 0.5) * size, elevation };
            if (region.testPoint(point)) keys.push(squareAt(scene, point.x, point.y));
        }
    }
    return keys;
}

// The environment module's terrain regions (for Undo: a hole cut in one is put back).
export const environmentRegions = (scene) => [...(scene?.regions ?? [])].filter((region) => environmentMaterial(terrainOf(region)));

// For Undo: which of these squares each of its terrain regions on this floor covers ({ region id: [keys] }), and a hole cut there taken out again.
export function environmentCover(scene, keys, level = null) {
    const size = scene.grid.size;
    const cover = {};
    for (const region of environmentRegions(scene)) {
        if (!inLevel(region, level)) continue;
        const elevation = Number.isFinite(region.elevation?.bottom) ? region.elevation.bottom : 0;
        cover[region.id] = [...keys].filter((key) => {
            const [column, row] = squareOf(key);
            return region.testPoint({ x: (column + 0.5) * size, y: (row + 0.5) * size, elevation });
        }).sort();
    }
    return cover;
}
export async function uncutEnvironment(scene, regionId, keys) {
    const region = scene.regions.get(regionId);
    if (!region || !keys.length) return;
    const size = scene.grid.size;
    const at = new Set(keys);
    const shapes = region.shapes.map((shape) => shape.toObject?.() ?? { ...shape });
    const kept = shapes.filter((shape) => !(shape.hole && shape.type === "rectangle" && at.has(squareKey(Math.floor(shape.x / size), Math.floor(shape.y / size)))));
    if (kept.length !== shapes.length) await region.update({ shapes: kept });
}

// Its terrain as surfaces, without the squares painted over. They don't age; those that can change are lasting until something does it.
export function environmentSurfaces(scene, painted = new Set(), level = null) {
    const surfaces = [];
    for (const region of scene?.regions ?? []) {
        const entry = environmentMaterial(terrainOf(region));
        if (!entry || !inLevel(region, level)) continue;
        const squares = squaresOfRegion(region).filter((key) => !painted.has(key));
        if (squares.length) surfaces.push({ id: region.id, material: entry.material, fixed: Boolean(entry.fixed), squares, ages: {}, lasting: squares, environment: true });
    }
    return surfaces;
}

// Squares that became something else: a hole in each of its regions there (fixed ground stays under what's painted on it).
// only: just the terrain of this material (Erase this surface: erasing oil leaves the environment's ice).
export async function cutEnvironment(scene, keys, level = null, only = null) {
    if (!keys.size) return;
    const size = scene.grid.size;
    for (const region of scene.regions) {
        const entry = environmentMaterial(terrainOf(region));
        if (!entry || entry.fixed || !inLevel(region, level) || (only && entry.material !== only)) continue;
        // (Terrain in no level shows on every floor: a hole cut for one floor would cut them all. What's painted already covers it there.)
        if (level && hasLevels(scene) && !region.levels?.size) continue;
        const inside = squaresOfRegion(region).filter((key) => keys.has(key));
        if (!inside.length) continue;
        const holes = inside.map((key) => {
            const [column, row] = key.split(",").map(Number);
            return { type: "rectangle", x: column * size, y: row * size, width: size, height: size, hole: true };
        });
        await region.update({ shapes: [...region.shapes.map((shape) => shape.toObject?.() ?? shape), ...holes] });
    }
}

// The squares under the sky: open to the map's edge past the walls (only readable on the scene being viewed), without Foundry's no-weather regions.
// A map walled right round has nowhere open; a no-weather region is the way to mark a room with no walls drawn.
// (Worked out once and kept until the walls, the regions or the scene change: a round's rain, wind, storms and puddles all share one answer.
// Building it walks the whole map, so it must never run once per square.)
const skyCache = new Map();
export const forgetSky = (scene = null) => (scene ? skyCache.delete(scene.id) : skyCache.clear());
export let skyBuilds = 0;
// One rule for who's under the sky (README): only the top floor of a scene with levels, and there only squares open past the walls and not
// under a Suppress Weather region on that floor. Walls can only be read on the scene being viewed: off it, an answer worked out while it was
// viewed still holds; with none, the sky is unknown (an empty set marked unknown), so nobody is soaked or dried because the GM looked elsewhere.
export function skySquares(scene) {
    const viewed = globalThis.canvas?.scene === scene;
    const held = skyCache.get(scene.id);
    if (held && (held.viewed || !viewed)) return held.open;
    if (!viewed && (scene.walls?.size ?? 0) > 0) return Object.assign(new Set(), { unknown: true });
    const open = buildSky(scene);
    skyCache.set(scene.id, { open, viewed });
    return open;
}
export const skyKnown = (scene) => !skySquares(scene).unknown;
function buildSky(scene) {
    skyBuilds++;
    const size = scene.grid.size;
    const { x, y, width, height } = scene.dimensions.sceneRect;
    const first = Math.floor(x / size), upper = Math.floor(y / size), last = Math.floor((x + width - 1) / size), lower = Math.floor((y + height - 1) / size);
    const squares = [];
    for (let column = first; column <= last; column++) for (let row = upper; row <= lower; row++) squares.push(squareKey(column, row));
    const top = hasLevels(scene) ? topLevelOf(scene) : null;
    const elevation = floorOf(scene, top);
    const middle = (key) => {
        const [column, row] = squareOf(key);
        return { x: (column + 0.5) * size, y: (row + 0.5) * size, elevation };
    };
    const walled = canvas?.scene === scene && scene.walls.size > 0;
    // (The walls of the top floor: Foundry would otherwise use the floor in view.)
    const topLevel = top ? scene.levels.get(top) : null;
    const blocked = (a, b) => CONFIG.Canvas.polygonBackends.move.testCollision(middle(a), middle(b), { type: "move", mode: "any", ...(topLevel ? { level: topLevel } : {}) });
    const isEdge = (key) => {
        const [column, row] = squareOf(key);
        return column === first || column === last || row === upper || row === lower;
    };
    const open = walled ? openSquares(squares, blocked, isEdge) : new Set(squares);
    // (A roof over another floor doesn't shelter the top one.)
    const roofs = [...scene.regions].filter((region) => inLevel(region, top) && [...region.behaviors].some((behavior) => behavior.type === "suppressWeather" && !behavior.disabled));
    for (const region of roofs) for (const key of [...open]) if (region.testPoint(middle(key))) open.delete(key);
    return open;
}

// What the weather does to the ground each round: rain as before; wind drifts clouds; snow or bitter cold freezes standing water under the sky; heat dries it twice as fast.
const COLD_TEMPERATURES = new Set(["incredible-cold", "extreme-cold", "severe-cold"]);
const HOT_TEMPERATURES = new Set(["incredible-heat", "extreme-heat", "severe-heat"]);
export function groundWeather(scene) {
    const state = normalizeState(environmentData(scene).state ?? {});
    const sky = skySquares(scene);
    const precipitation = state.precipitation;
    const direction = state.wind ? DIRECTIONS[state.wind.direction] : null;
    return {
        rain: precipitation && WEATHER.precipitation.kinds[precipitation.kind]?.wet ? sky : false,
        freezing: precipitation?.kind === "snow" || COLD_TEMPERATURES.has(state.temperature) ? sky : null,
        wind: direction ? { dx: direction[0], dy: direction[1] } : null,
        hot: HOT_TEMPERATURES.has(state.temperature),
        thunderstorm: Boolean(state.thunderstorm)
    };
}

// Wet precipitation falling on the scene (GM Core: it douses flames).
export function isRaining(scene) {
    const precipitation = normalizeState(environmentData(scene).state ?? {}).precipitation;
    return Boolean(precipitation && WEATHER.precipitation.kinds[precipitation.kind]?.wet);
}

// Soaking rain, for anyone not sheltered.
export const isSoakingRain = (scene) => soaked(normalizeState(environmentData(scene).state ?? {}), {});

const fromRain = (actor) => (actor?.itemTypes?.effect ?? []).filter((effect) => effect.flags?.[MODULE_ID]?.rain);
const adding = new Set();

// Soaked (the core's rule: heavy wet precipitation, unless sheltered) means Wet for as long as it lasts. Wet from anything else is left alone.
// One at a time per scene, and never stale: a call while one runs asks for one more run after it, which reads the state as it is then. So quick
// moves (up to the roof and straight back down) end with the Wet the last place calls for.
const rainRuns = new Map();
export function syncRain(scene) {
    if (!scene) return Promise.resolve();
    const running = rainRuns.get(scene.id);
    if (running) {
        running.again = true;
        return running.done;
    }
    const run = { again: false };
    run.done = (async () => {
        try {
            do {
                run.again = false;
                await syncRainNow(scene);
            } while (run.again);
        } finally {
            rainRuns.delete(scene.id);
        }
    })();
    rainRuns.set(scene.id, run);
    return run.done;
}

async function syncRainNow(scene) {
    const data = environmentData(scene);
    const state = normalizeState(data.state ?? {});
    const sheltered = new Set(data.sheltered ?? []);
    // (Inside a walled room is sheltered, as well as whoever the GM marked.)
    const sky = soaked(state, {}) ? skySquares(scene) : null;
    if (sky?.unknown) return;
    const top = hasLevels(scene) ? topLevelOf(scene) : null;
    for (const token of scene.tokens) {
        const actor = token.actor;
        if (!isCreatureActor(actor)) continue;
        const held = fromRain(actor);
        if (sky && !sheltered.has(token.id) && (!top || levelOf(scene, token) === top) && creatureOf(token).squares.some((key) => sky.has(key))) {
            if (held.length || adding.has(actor.uuid) || actor.itemTypes.effect.some((effect) => effect.slug === WET_SLUG)) continue;
            adding.add(actor.uuid);
            const effect = foundry.utils.deepClone(STATE_EFFECTS.wet);
            effect.system.duration = { value: -1, unit: "unlimited", expiry: null, sustained: false };
            effect.flags[MODULE_ID].rain = true;
            try {
                await actor.createEmbeddedDocuments("Item", [effect]);
            } finally {
                adding.delete(actor.uuid);
            }
        } else if (held.length) await actor.deleteEmbeddedDocuments("Item", held.map((item) => item.id));
    }
}
