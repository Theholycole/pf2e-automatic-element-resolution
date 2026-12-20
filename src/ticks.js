// What a round does to the ground: squares age; fire burns out, puddles dry and steam fades when their time is up; fire catches on fuel next
// to it. All homebrew, and all the numbers are the world's settings. Pure: the d20 comes from the caller.

import { SURFACE_REACTIONS, mixOf } from "./reactions.js";
import { SURFACES, exposedSurfaces, layerOf, movedSquares, squareKey, squareOf } from "./surfaces.js";

import { DEFAULT_LIVES, expiredTo, lifetime } from "./interactions.js";
export { DEFAULT_LIVES };
export const SPREAD_DC = 11;

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const neighbours = (key) => {
    const [column, row] = squareOf(key);
    return AROUND.map(([dx, dy]) => squareKey(column + dx, row + dy));
};

const ENDINGS = { quiet: "Deathly ground returns", shards: "Frost shards crumble", water: "Water dries up", steam: "Steam fades", burning: "Fire burns out" };

// surfaces: [{ material, squares, ages: { key: rounds }, lasting: [keys] }]. A life of 0 never runs out, and neither does a lasting square.
// → { ages: { surface id (else material): { key: rounds } }, changes: [{ material, to, keys, words }] }
// rain: wet precipitation douses flames (GM Core), true or the set of squares it falls on: those that can go out do, and none spread there.
// It also counts as water there, and freezing as cold.
// wind: { dx, dy }, clouds drift a square that way. The order (review 12-19): squares age and expire first; then the survivors move, keeping their age;
// then the weather acts on what's left where it now is, so one cloud gives one result. A cloud only moves onto a square with nothing else on top
// (until clouds have a layer of their own): blocked, it stays put. Two of one cloud meeting keep the younger; blown off the map (onMap says no),
// it's gone. freezing: a set of squares where standing water freezes. fireLasts: fires don't burn out.
export function tickSurfaces(surfaces, { lives = DEFAULT_LIVES, spreadDC = SPREAD_DC, d20 = () => 10, rain = false, wind = null, freezing = null, fireLasts = false, onMap = () => true } = {}) {
    const ages = {};
    const changes = [];
    const gone = new Map();
    for (const { id, material, squares, ages: before = {}, lasting = [] } of surfaces) {
        if (layerOf(material) === "floor") continue;
        const life = lifetime(material, lives, fireLasts);
        const stays = new Set(lasting);
        const grown = Object.fromEntries(squares.map((key) => [key, (before[key] ?? 0) + 1]));
        ages[id ?? material] = grown;
        const ended = life > 0 ? squares.filter((key) => !stays.has(key) && grown[key] >= life) : [];
        gone.set(id ?? material, new Set(ended));
        if (ended.length) changes.push({ material, to: expiredTo(material), keys: ended, words: `${ENDINGS[material] ?? `${SURFACES[material]?.label ?? material} fades`} (${countOf(ended)}).` });
    }
    // (What's left after ageing, then after the wind: the weather below acts on this.)
    let after = surfaces.map(surface => {
        const removed = gone.get(surface.id ?? surface.material);
        return removed?.size ? { ...surface, squares: surface.squares.filter(key => !removed.has(key)) } : surface;
    });
    if (wind) {
        const drifting = after.filter((surface) => SURFACES[surface.material]?.drifts && !surface.fixed);
        const blocked = new Set();
        let plans;
        // (Until nothing new is blocked: a cloud that can't move stays where it is, and may block another.)
        for (let pass = 0; pass < 50; pass++) {
            const moving = new Set(drifting.flatMap((surface) => surface.squares.filter((key) => !(surface.lasting ?? []).includes(key) && !blocked.has(`${surface.material}|${key}`)).map((key) => `${surface.material}|${key}`)));
            const occupied = new Map();
            for (const surface of after) if (layerOf(surface.material) === "top") for (const key of surface.squares) if (!moving.has(`${surface.material}|${key}`)) occupied.set(key, surface.material);
            plans = [];
            const landedBy = new Map();
            let fresh = false;
            for (const surface of drifting) {
                const from = surface.squares.filter((key) => moving.has(`${surface.material}|${key}`));
                const to = movedSquares(from, wind.dx, wind.dy);
                const landed = new Map();
                const moved = [];
                for (const [index, key] of to.entries()) {
                    if (!onMap(key)) {
                        moved.push(from[index]);
                        continue;
                    }
                    // (Onto the same cloud where it stays for good: it joins it.)
                    if ((surface.lasting ?? []).includes(key)) {
                        moved.push(from[index]);
                        continue;
                    }
                    const other = occupied.get(key) ?? landedBy.get(key);
                    if (other && other !== surface.material) {
                        blocked.add(`${surface.material}|${from[index]}`);
                        fresh = true;
                        continue;
                    }
                    const age = ages[surface.id ?? surface.material][from[index]];
                    if (!landed.has(key) || age < landed.get(key)) landed.set(key, age);
                    landedBy.set(key, surface.material);
                    moved.push(from[index]);
                }
                plans.push({ surface, moved, landed });
            }
            if (!fresh) break;
        }
        for (const { surface, moved, landed } of plans) {
            if (!moved.length) continue;
            const { material } = surface;
            changes.push({ material, to: null, keys: moved, words: `The wind carries the ${SURFACES[material].label.toLowerCase()}.` });
            if (landed.size) changes.push({ material, to: material, keys: [...landed.keys()], ages: Object.fromEntries(landed), words: "" });
            const left = surface.squares.filter((key) => !moved.includes(key));
            after = after.map((each) => (each === surface ? { ...each, squares: [...new Set([...left, ...landed.keys()])] } : each));
        }
    }
    if (freezing) {
        const keys = after.filter((surface) => surface.material === "water" && !surface.fixed).flatMap((surface) => surface.squares.filter((key) => freezing.has(key)));
        if (keys.length) changes.push({ material: "water", to: "ice", keys, words: `The cold freezes the water (${countOf(keys)}).` });
    }
    const wet = rain === true ? () => true : rain ? (key) => rain.has(key) : () => false;
    const out = surfaces.filter((surface) => surface.material === "burning").flatMap((surface) => surface.squares.filter((key) => wet(key) && !(surface.lasting ?? []).includes(key)));
    if (out.length) {
        const listed = changes.find((change) => change.material === "burning");
        if (listed) {
            listed.keys = listed.keys.filter((key) => !out.includes(key));
            if (listed.keys.length) listed.words = `Fire burns out (${countOf(listed.keys)}).`;
            else changes.splice(changes.indexOf(listed), 1);
        }
        changes.push({ material: "burning", to: null, keys: out, words: `The rain puts out the fire (${countOf(out)}).` });
    }
    const exposed = after.some(s => s.material === "burning") ? exposedSurfaces(after) : [];
    // (One flat check per burning square beside it, until one catches.)
    const burning = new Set(exposed.filter((surface) => surface.material === "burning").flatMap((surface) => surface.squares).filter((key) => !wet(key)));
    for (const { material, squares } of exposed.filter((surface) => SURFACES[surface.material]?.flammable)) {
        const caught = squares.filter((key) => !wet(key)).filter((key) => {
            const beside = neighbours(key).filter((other) => burning.has(other));
            return beside.some(() => d20() >= (SURFACES[material].catches ?? spreadDC));
        });
        if (!caught.length) continue;
        // (Fire reaching a square with something on top that it mixes with, like a gale over a wood floor, makes that mix: an ember cloud. What
        // burned under it goes.)
        const mixed = new Set();
        for (const over of exposed.filter((surface) => surface.material !== material && surface.material !== "burning" && layerOf(surface.material) === "top")) {
            const made = mixOf("burning", over.material);
            const here = caught.filter((key) => !mixed.has(key) && over.squares.includes(key));
            if (made === undefined || !here.length) continue;
            here.forEach((key) => mixed.add(key));
            changes.push({ material: over.material, to: made, keys: here, words: `Fire spreads into the ${SURFACES[over.material].label.toLowerCase()}, making ${made ? SURFACES[made].label.toLowerCase() : "nothing"} (${countOf(here)}).` });
            if (layerOf(material) !== "top") changes.push({ material, to: null, keys: here, words: "" });
        }
        const plain = caught.filter((key) => !mixed.has(key));
        if (plain.length) changes.push({ material, to: "burning", keys: plain, words: `Fire spreads to ${SURFACES[material].label.toLowerCase()} (${countOf(plain)}).` });
    }
    if (rain) changes.push(...weatherChanges(after, "water", wet));
    if (freezing) changes.push(...weatherChanges(after, "cold", (key) => freezing.has(key)));
    return { ages, changes };
}

// Weather counts as its element on what's under it, once a round: what an element simply turns into something else. (Standing water freezing and
// flames going out are their own rules above; what needs a save or a target comes from an attack, not the sky.)
function weatherChanges(surfaces, element, under) {
    const changes = [];
    for (const row of SURFACE_REACTIONS.filter((each) => each.element === element && !each.conduct && !each.hazard && !each.drift && !each.save && !each.notTrail)) {
        for (const material of row.surfaces.filter((each) => each !== "burning" && layerOf(each) !== "floor")) {
            const keys = surfaces.filter((surface) => surface.material === material && !surface.fixed).flatMap((surface) => surface.squares.filter(under));
            if (keys.length) changes.push({ material, to: row.to, keys, words: `${row.title.replace("{surface}", (SURFACES[material]?.label ?? material).toLowerCase())} (${countOf(keys)}).` });
        }
    }
    return changes;
}

// Soaking rain leaves puddles: this many of the bare squares, picked by pick(n) → an index below n.
export function rainPuddles(bare, count, pick = () => 0) {
    const open = [...bare];
    const keys = [];
    while (keys.length < count && open.length) keys.push(open.splice(pick(open.length), 1)[0]);
    return keys.length ? { material: null, to: "water", keys, words: `The rain leaves puddles (${countOf(keys)}).` } : null;
}

const countOf = (keys) => `${keys.length} ${keys.length === 1 ? "square" : "squares"}`;

// The card for a round's changes (none: no card).
export const roundPlan = (changes, round) => (changes.length ? { key: "round", title: `End of round ${round}: the ground changes`, targets: [], damage: [], changes, notes: changes.map((change) => change.words).filter(Boolean) } : null);
