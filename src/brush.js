// The Elements window's brush, as squares: a circle of a radius in feet, and what Ignite and Douse would do to the squares under it. Pure.

import { SURFACES, layerOf, squareKey } from "./surfaces.js";

// A burst: the squares within feet of a grid intersection (column, row: the intersection at that square's top-left corner), by PF2e's
// alternating diagonals (5, 10, 5...), measured to each square's centre rounded up to whole squares: PF2e 8.6.1's own areaCoverage for a burst
// (measureDistanceOnGrid), so a 20-foot burst is 44 squares.
export function circleSquares(column, row, feet, distance = 5) {
    const reach = Math.max(0, Math.floor(feet / distance));
    const keys = [];
    for (let dx = -reach; dx < reach; dx++) {
        for (let dy = -reach; dy < reach; dy++) {
            const across = dx < 0 ? -dx : dx + 1;
            const down = dy < 0 ? -dy : dy + 1;
            const long = Math.max(across, down), short = Math.min(across, down);
            if (long + Math.floor(short / 2) <= reach) keys.push(squareKey(column + dx, row + dy));
        }
    }
    return keys;
}

const WET = new Set(["water", "ice", "snow", "mud", "sewage", "acid", "steam"]);

// Ignite fuel only: { lights: [{ keys, from }], skipped: [keys], why: { key: reason } }. A square burns if fuel is exposed there: plants or oil on top
// (they burn away), else a wood table with nothing on it, or a wood floor with nothing at all over it (fire on it; they stay until it burns out). A
// stone or metal table shelters the floor under it. Something wet on top (steam too), a cloud in the top slot (fire would replace it), or no
// fuel, and it's skipped, with the reason. Squares already burning are left as they are. surfaces: the floor's, as the rules see them.
export function ignitePlan(keys, surfaces) {
    const at = (key) => surfaces.filter((surface) => surface.squares.includes(key));
    const groups = new Map();
    const skipped = [];
    const why = {};
    const add = (from, key) => {
        const id = from ?? "";
        if (!groups.has(id)) groups.set(id, { keys: [], from });
        groups.get(id).keys.push(key);
    };
    const skip = (key, reason) => {
        skipped.push(key);
        why[key] = reason;
    };
    const label = (surface) => SURFACES[surface.material]?.label ?? surface.material;
    for (const key of keys) {
        const here = at(key);
        const top = here.filter((surface) => layerOf(surface.material) === "top");
        if (top.some((surface) => surface.material === "burning")) continue;
        const wet = top.find((surface) => WET.has(surface.material));
        const cloud = top.find((surface) => SURFACES[surface.material]?.cloud);
        const solidTop = top.filter((surface) => !SURFACES[surface.material]?.cloud);
        const fuel = solidTop.find((surface) => SURFACES[surface.material]?.flammable && !surface.fixed);
        const furniture = here.find((surface) => layerOf(surface.material) === "furniture");
        const floor = here.find((surface) => layerOf(surface.material) === "floor");
        if (wet) skip(key, label(wet));
        else if (cloud) skip(key, `${label(cloud)} in the way`);
        else if (fuel) add(fuel.material, key);
        else if (solidTop.length) skip(key, solidTop.some((surface) => SURFACES[surface.material]?.flammable) ? "no fuel" : `under ${label(solidTop[0]).toLowerCase()}`);
        else if (furniture) {
            if (SURFACES[furniture.material]?.flammable) add(null, key);
            else skip(key, `under ${label(furniture).toLowerCase()}`);
        } else if (floor && SURFACES[floor.material]?.flammable) add(null, key);
        else skip(key, "no fuel");
    }
    return { lights: [...groups.values()], skipped, why };
}

// Douse: the fire goes out where it's burning. { keys, skipped }.
export function dousePlan(keys, surfaces) {
    const burning = new Set(surfaces.filter((surface) => surface.material === "burning" && !surface.fixed).flatMap((surface) => surface.squares));
    return { keys: keys.filter((key) => burning.has(key)), skipped: keys.filter((key) => !burning.has(key)) };
}

// The stack on one square, floor first: ["Stone or brick floor", "Wood furniture", "Oil"].
export const stackAt = (key, surfaces) => surfaces.filter((surface) => surface.squares.includes(key)).sort((a, b) => ["floor", "furniture", "top"].indexOf(layerOf(a.material)) - ["floor", "furniture", "top"].indexOf(layerOf(b.material))).map((surface) => `${SURFACES[surface.material]?.label ?? surface.material}${surface.environment ? " (environment)" : ""}`);
