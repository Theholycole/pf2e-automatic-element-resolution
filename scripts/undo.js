// One stroke's Undo in the Elements window: before a stroke, what every surface region on the scene (and the environment module's terrain) looked
// like; Undo puts back only those that changed, with their ages and lasting marks, and the lights and effects that go with them.

import { MODULE_ID, surfaceRegions } from "./foundry.js";
import { environmentRegions } from "./environment.js";
import { applyTerrain, syncInside } from "./terrain.js";
import { syncLights } from "./lighting.js";

const stack = [];
const LIMIT = 20;

const shapeData = (shapes) => [...shapes].map((shape) => shape.toObject?.() ?? { ...shape });
const own = (region) => ({ id: region.id, data: region.toObject(), key: JSON.stringify([shapeData(region.shapes), region.flags?.[MODULE_ID], [...(region.levels ?? [])]]) });

export function snapshot(scene) {
    return { sceneId: scene.id, own: surfaceRegions(scene).map(own), environment: environmentRegions(scene).map((region) => ({ id: region.id, shapes: shapeData(region.shapes) })) };
}

export function remember(snap) {
    stack.push(snap);
    if (stack.length > LIMIT) stack.shift();
}
export const canUndo = (scene) => stack.some((snap) => snap.sceneId === scene?.id);

// The last stroke on this scene, undone: { changed } regions put back, or null with nothing to undo.
export async function undo(scene) {
    const index = stack.findLastIndex((snap) => snap.sceneId === scene.id);
    if (index < 0) return null;
    const [snap] = stack.splice(index, 1);
    const before = new Map(snap.own.map((entry) => [entry.id, entry]));
    let changed = 0;
    // (Made by the stroke: gone again.)
    const added = surfaceRegions(scene).filter((region) => !before.has(region.id)).map((region) => region.id);
    if (added.length) await scene.deleteEmbeddedDocuments("Region", added);
    changed += added.length;
    for (const entry of snap.own) {
        const region = scene.regions.get(entry.id);
        if (region && own(region).key === entry.key) continue;
        changed++;
        if (region) {
            await region.update({ shapes: entry.data.shapes, [`flags.${MODULE_ID}`]: entry.data.flags[MODULE_ID], levels: entry.data.levels, elevation: entry.data.elevation });
            await syncLights(region);
            await syncInside(region);
        } else {
            const [made] = await scene.createEmbeddedDocuments("Region", [entry.data], { keepId: true });
            if (made) {
                await applyTerrain(made);
                await syncLights(made);
            }
        }
    }
    for (const { id, shapes } of snap.environment) {
        const region = scene.regions.get(id);
        if (region && JSON.stringify(shapeData(region.shapes)) !== JSON.stringify(shapes)) {
            await region.update({ shapes });
            changed++;
        }
    }
    return { changed };
}
