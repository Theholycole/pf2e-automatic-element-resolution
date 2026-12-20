// Non-damaging terrain operations. The caller supplies only this floor's state.
import { SURFACES, burstSquares, layerOf, squareOf, squareKey } from "./surfaces.js";

export const DEFAULT_LIVES = { water: 10, steam: 2, burning: 3, embers: 3, toxic: 3, miasma: 3, frostfog: 3, dust: 3, gale: 3, twister: 3 };
export const lifetime = (material, lives = DEFAULT_LIVES, fireLasts = false) => {
    if (material === "quiet" || material === "shards") return 1;
    return fireLasts && material === "burning" ? 0 : lives[material] ?? 0;
};
export const expiredTo = material => material === "quiet" ? "death" : null;
const base = (element, key, title) => ({ key, element, title, targets: [], squares: [], damage: [], notes: [], changes: [] });
const at = (surfaces, key) => surfaces.find(s => layerOf(s.material) === "top" && s.squares.includes(key));
const free = (surfaces, key, { onMap, creatures = [] }, ignore = []) =>
    (!onMap || onMap(key)) && !at(surfaces, key) && !surfaces.some(s => layerOf(s.material) === "furniture" && s.squares.includes(key)) &&
    !creatures.some(c => !ignore.includes(c.id) && c.squares?.includes(key));

function relocate(plan, surface, from, to) {
    const material = surface.material;
    plan.move = { from, to, material };
    plan.changes = [{ material, to: null, keys: [from] }, { material: null, to: material, keys: [to], ages: { [to]: surface.ages?.[from] ?? 0 } }];
    plan.notes.push(`Move ${SURFACES[material].label.toLowerCase()} from ${from} to ${to}.`);
    return plan;
}

export function specialPlans(element, surfaces, event) {
    const { source, contact = [], blocked, lives, fireLasts } = event;
    if (event.local) return [];
    const touched = [...new Set(contact)];
    if (element === "time") {
        const plan = base(element, "age", "Advance temporary ground by one round");
        const groups = new Map();
        let count = 0, ended = 0;
        for (const key of touched) {
            const s = at(surfaces, key);
            if (!s || s.fixed || s.lasting?.includes(key)) continue;
            const life = lifetime(s.material, lives, fireLasts);
            if (!(life > 0)) continue;
            const age = (s.ages?.[key] ?? 0) + 1;
            const to = age >= life ? expiredTo(s.material) : s.material;
            const id = s.material + "/" + to;
            if (!groups.has(id)) groups.set(id, { material: s.material, keys: [], to, ages: {}, beforeAges: {} });
            const change = groups.get(id);
            change.keys.push(key);
            change.beforeAges[key] = age - 1;
            if (age < life) change.ages[key] = age;
            else ended++;
            count++;
        }
        plan.changes = [...groups.values()];
        if (!count) return [];
        plan.notes.push(`${count} affected, ${ended} expire. No extra hazard, spread or turn.`);
        return [plan];
    }
    if (element === "mind" || element === "mental") {
        const key = touched.find(k => at(surfaces, k)?.material === "water" || surfaces.some(s => s.material === "waterfloor" && s.squares.includes(k)));
        if (!key) return [];
        const plan = base(element, "reflection", "False reflection");
        plan.notes.push(`A false image appears in the water at ${key} until your next turn or until the water is disturbed. You may use it as a visual distraction to Create a Diversion. Spend the action and roll normally.`);
        return [plan];
    }
    if (element === "force" && source) {
        for (const from of touched) {
            const s = at(surfaces, from);
            if (!s || s.fixed || s.lasting?.includes(from) || !["rubble", "glass"].includes(s.material)) continue;
            const [x,y] = squareOf(from);
            const dx = x - source.x, dy = y - source.y;
            if (!dx && !dy) continue;
            const to = squareKey(x + (Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0),
                                 y + (Math.abs(dy) >= Math.abs(dx) ? Math.sign(dy) : 0));
            if (blocked?.(from, to) || !free(surfaces, to, event)) continue;
            return [relocate(base(element, "clear-path", "Clear a path"), s, from, to)];
        }
    }
    return [];
}

// Interactive objects are switches, not consumable explosives. Never target creatures.
export function objectInteraction(object, tokenId, centres, surfaces, options = {}) {
    const { receiver, blocked } = options;
    const near = burstSquares(centres, 5).filter(k => centres.some(c => c === k || !blocked?.(c, k)));
    if (object.key === "music-bell" && receiver && !centres.includes(receiver)) {
        const plan = base("music", "resonate", "The answering bell rings");
        plan.notes.push(`The paired bell at ${receiver} echoes the melody. Anyone who can hear it can use it as a signal.`);
        return plan;
    }
    if (object.key === "body-gate") {
        const plan = base("body", "clear-gate", "Force open the overgrown gate");
        for (const key of near) {
            const s = at(surfaces, key);
            if (!s || s.fixed || !["rubble", "thicket"].includes(s.material)) continue;
            plan.changes.push({ material: s.material, to: s.material === "thicket" ? "plants" : null, keys: [key] });
        }
        if (!plan.changes.length) return null;
        plan.notes.push("Remove loose rubble and flatten thickets into plants within 5 feet.");
        return plan;
    }
    if (object.key === "space-anchor" && receiver && !centres.includes(receiver)) {
        const from = near.find(k => {
            const s = at(surfaces, k);
            return s?.material === "steam" && !s.fixed && !s.lasting?.includes(k);
        });
        if (from === undefined) return null;
        const to = burstSquares([receiver], 5).find(k => k !== receiver && !blocked?.(receiver,k) && free(surfaces, k, options));
        if (to) return relocate(base("space", "transfer", "Transfer steam between anchors"), at(surfaces,from), from, to);
    }
    return null;
}
