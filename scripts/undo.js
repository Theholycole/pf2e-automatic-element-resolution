// One stroke's Undo in the Elements window. Before a stroke: what its own squares held on its floor (each surface, its age and whether it lasts) and
// which of them the environment module's terrain covered; after it, the same again. Undo puts back only those squares, and only if they still
// hold what the stroke left: if a card, a round, another GM or anything else has changed them since, it refuses rather than lose that. Every
// other square, on any floor, is left alone. A stroke that changed nothing leaves no Undo.

import { cellsOf, writeCells } from "./foundry.js";
import { environmentCover, uncutEnvironment } from "./environment.js";

const stack = [];
const LIMIT = 20;

const stateOf = (scene, level, keys) => ({ cells: cellsOf(scene, level, keys), cover: environmentCover(scene, keys, level) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Before a stroke on these squares of this floor.
export function begin(scene, level, keys) {
    const list = [...new Set(keys)].sort();
    return { sceneId: scene.id, level, keys: list, before: stateOf(scene, level, list) };
}
// After it: kept for Undo if it changed anything. true if it did.
export function finish(scene, entry) {
    entry.after = stateOf(scene, entry.level, entry.keys);
    if (same(entry.before, entry.after)) return false;
    stack.push(entry);
    if (stack.length > LIMIT) stack.shift();
    return true;
}
export const canUndo = (scene) => stack.some((entry) => entry.sceneId === scene?.id);

// The last stroke on this scene, undone: { changed: squares put back }, { refused: true } if they've changed since, or null with nothing to undo.
export async function undo(scene) {
    const index = stack.findLastIndex((entry) => entry.sceneId === scene.id);
    if (index < 0) return null;
    const [entry] = stack.splice(index, 1);
    const now = stateOf(scene, entry.level, entry.keys);
    if (!same(now, entry.after)) return { refused: true };
    await writeCells(scene, entry.level, entry.keys, entry.before.cells);
    for (const [id, keys] of Object.entries(entry.before.cover)) {
        const still = new Set(now.cover[id] ?? []);
        await uncutEnvironment(scene, id, keys.filter((key) => !still.has(key)));
    }
    const covered = (state, key) => Object.keys(entry.before.cover).filter((id) => (state.cover[id] ?? []).includes(key));
    return { changed: entry.keys.filter((key) => !same(entry.before.cells[key], now.cells[key]) || !same(covered(entry.before, key), covered(now, key))).length };
}
