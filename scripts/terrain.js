// A surface's rules in play (src/terrain.js): its region's behaviors, the Effect a creature holds inside it, and its events. The script
// behavior reaches this module through CONFIG, on the active GM's client.

import { MODULE_ID, creatureOf, inLevel, isActiveGM, levelOf, ruleSquaresOf, surfaceMaterial, surfaceDC, surfaceVisibility } from "./foundry.js";
import { postPlan, stackState } from "./cards.js";
import { syncSceneField } from "./fields.js";
import { fieldEffect } from "../src/fields.js";
import { darknessBehavior, removeLights, syncLights } from "./lighting.js";
import { balancePlan, effectRulesFor, greasePlan, hazardPlan, steady, terrainRules } from "../src/terrain.js";
import { SURFACES, touches } from "../src/surfaces.js";

const SCRIPT = `if (game.users.activeGM?.id !== game.user.id) return;\nawait CONFIG.pf2eElementResolution?.regionEvent?.(region, behavior, event);`;
const EVENTS = ["tokenEnter", "tokenExit", "tokenTurnStart"];
const adding = new Set();
const removing = new Set();

const rulesOf = (region, actor = null) => (fieldOf(region) ? fieldRules(fieldOf(region)) : terrainRules(surfaceMaterial(region), { dc: surfaceDC(actor) }));
const fieldOf = (region) => region?.flags?.[MODULE_ID]?.field ?? null;
const fieldRules = (element) => {
    const { name, rules, description } = fieldEffect(element);
    return { material: `field-${element}`, label: name, feature: null, costs: {}, environment: [], effect: { name, rules }, balance: null, hazard: null, summary: [description] };
};
// A creature's senses by type: darkvision, low-light-vision and the like.
export const sensesOf = (actor) => [...(actor?.perception?.senses ?? actor?.system?.perception?.senses ?? [])].map((sense) => sense?.type).filter(Boolean);
export const ignoredOf = (actor) => {
    const terrain = actor?.system?.movement?.terrain;
    return { difficult: [...(terrain?.difficult?.ignored ?? [])], greater: [...(terrain?.greater?.ignored ?? [])] };
};
const insideEffects = (actor, region) => (actor?.itemTypes?.effect ?? []).filter((effect) => effect.flags?.[MODULE_ID]?.region === region.uuid);
const isCreature = (actor) => Boolean(actor?.isOfType?.("creature"));
// (PF2e's isAffectedBy answers for void and vitality on the undead, and doesn't look at immunities.)
export const immuneTo = (actor, type) => actor?.isAffectedBy?.(type) === false || (actor?.attributes?.immunities ?? []).some((immunity) => immunity.type === type);
const isCloud = (region) => Boolean(SURFACES[surfaceMaterial(region)]?.cloud);
export { fieldOf };

// Surfaces painted before 0.2.1: characters' "travel" pays what "walk" does. And who sees each surface, as the world's setting says.
export async function migrateSurfaces() {
    if (!isActiveGM()) return;
    for (const scene of game.scenes) for (const region of scene.regions) {
        if (!surfaceMaterial(region)) continue;
        const visibility = surfaceVisibility(surfaceMaterial(region));
        if (region.visibility !== visibility) await region.update({ visibility });
        // (Painted before they used Foundry's lighting.)
        if (!region.behaviors.some((behavior) => behavior.type === "adjustDarknessLevel")) {
            const missing = darknessBehavior(surfaceMaterial(region), { [MODULE_ID]: { terrain: true } });
            if (missing.length) await region.createEmbeddedDocuments("RegionBehavior", missing);
        }
        await syncLights(region);
        for (const behavior of region.behaviors) {
            const costs = behavior.type === "modifyMovementCost" ? behavior.system.difficulties : null;
            if (costs && costs.walk > 1 && costs.travel !== costs.walk) await behavior.update({ "system.difficulties.travel": costs.walk });
        }
    }
}

// A marked field's script for its events.
export async function applyFieldRegion(region) {
    await region.createEmbeddedDocuments("RegionBehavior", [{ type: "executeScript", name: `${region.name}: events`, system: { source: SCRIPT, events: EVENTS }, flags: { [MODULE_ID]: { terrain: true } } }]);
    await syncInside(region);
}

// A new surface's behaviors: costs, environment types, and the script for its events.
export async function applyTerrain(region) {
    const rules = rulesOf(region);
    const flags = { [MODULE_ID]: { terrain: true } };
    // (PF2e's characters move by "travel" where NPCs "walk": both pay.)
    const costs = rules.costs.walk ? { ...rules.costs, travel: rules.costs.walk } : rules.costs;
    const behaviors = [
        ...(Object.keys(costs).length ? [{ type: "modifyMovementCost", name: `${rules.label}: movement`, system: { difficulties: costs }, flags }] : []),
        ...(rules.environment.length ? [{ type: "environment", name: `${rules.label}: environment`, system: { environmentTypes: rules.environment, mode: "add" }, flags }] : []),
        ...(rules.effect || rules.balance || rules.hazard ? [{ type: "executeScript", name: `${rules.label}: events`, system: { source: SCRIPT, events: EVENTS }, flags }] : []),
        ...darknessBehavior(rules.material, flags)
    ];
    if (behaviors.length) await region.createEmbeddedDocuments("RegionBehavior", behaviors);
    await syncLights(region);
    await syncInside(region);
}

async function addInside(token, region) {
    const actor = token.actor;
    const rules = rulesOf(region, actor);
    // (Painting and the region's own enter event can arrive together: one Effect.)
    const key = `${actor.uuid}:${region.uuid}`;
    if (!rules.effect || insideEffects(actor, region).length || adding.has(key)) return;
    const effectRules = effectRulesFor(rules, ignoredOf(actor), sensesOf(actor));
    if (!effectRules.length) return;
    adding.add(key);
    try {
        await actor.createEmbeddedDocuments("Item", [{
            name: rules.effect.name, type: "effect", img: "icons/environment/wilderness/terrain-rocky-ground.webp",
            system: { slug: `elements-surface-${rules.material}`, duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, rules: effectRules, description: { value: `<ul>${rules.summary.map((line) => `<li>${line}</li>`).join("")}</ul>` } },
            flags: { [MODULE_ID]: { region: region.uuid } }
        }]);
    } finally {
        adding.delete(key);
    }
}

// (Painting, the region's exit event and its deletion can all ask at once: one removal.)
async function removeInside(actor, region) {
    const key = `${actor.uuid}:${region.uuid}`;
    const held = insideEffects(actor, region);
    if (!held.length || removing.has(key)) return;
    removing.add(key);
    try {
        await actor.deleteEmbeddedDocuments("Item", held.map((item) => item.id).filter((id) => actor.items.has(id)));
    } finally {
        removing.delete(key);
    }
}

// The Effect on exactly those inside it now: after painting, and when a reaction changes the ground.
// (Only those on the region's floor: the same square upstairs is somewhere else.)
const onFloorOf = (region, token) => inLevel(region, levelOf(region.parent, token));
export async function syncInside(region) {
    if (!rulesOf(region).effect) return;
    const squares = ruleSquaresOf(region);
    for (const token of region.parent.tokens) {
        if (!isCreature(token.actor)) continue;
        if (onFloorOf(region, token) && touches(creatureOf(token), squares, { cloud: isCloud(region) || Boolean(fieldOf(region)) })) await addInside(token, region);
        else await removeInside(token.actor, region);
    }
}

// A surface gone: nobody keeps its Effect.
export async function onSurfaceDeleted(region) {
    if (!isActiveGM() || !(surfaceMaterial(region) || fieldOf(region))) return;
    await removeLights(region);
    for (const token of region.parent.tokens) if (token.actor) await removeInside(token.actor, region);
    if (fieldOf(region)) await syncSceneField(region.parent);
}

export const bestStatistic = (actor, statistics) => statistics.reduce((best, slug) => ((actor.getStatistic?.(slug)?.mod ?? -Infinity) > (actor.getStatistic?.(best)?.mod ?? -Infinity) ? slug : best), statistics[0]);

// Oil just painted: those standing there pick up a stack and save, as Grease. level: the floor it was painted on.
export async function onOilPainted(scene, keys, level = levelOf(scene)) {
    for (const token of scene.tokens) {
        if (!isCreature(token.actor) || (level && levelOf(scene, token) !== level) || !touches(creatureOf(token), keys)) continue;
        await stackState(token.actor, "oil", 1);
        const rules = terrainRules("oil", { dc: surfaceDC(token.actor) });
        await postPlan(greasePlan(rules, token, bestStatistic(token.actor, rules.balance.statistics)), scene, { level: levelOf(scene, token) });
    }
}

// A surface's event (its script behavior). What a move does is in scripts/carry.js, which sees the whole path.
export async function regionEvent(region, behavior, event) {
    if (!isActiveGM() || !(surfaceMaterial(region) || fieldOf(region))) return;
    const token = event?.data?.token;
    if (!isCreature(token?.actor)) return;
    // (A region event for a creature on another floor: not its business. Height counts from the creature's own floor.)
    if (event.name !== "tokenExit" && !onFloorOf(region, token)) return;
    const rules = rulesOf(region, token.actor);
    const aloft = !isCloud(region) && !fieldOf(region) && (creatureOf(token).elevation ?? 0) > 0;
    switch (event.name) {
        case "tokenEnter":
            if (!aloft) await addInside(token, region);
            if (fieldOf(region)) await syncSceneField(region.parent);
            return;
        case "tokenExit":
            await removeInside(token.actor, region);
            if (fieldOf(region)) await syncSceneField(region.parent);
            return;
        case "tokenTurnStart":
            if (rules.hazard && rules.hazard.when !== "enter" && !aloft && !immuneTo(token.actor, rules.hazard.type)) await postPlan(hazardPlan(rules, token), region.parent, { level: levelOf(region.parent, token) });
            return;
    }
}
