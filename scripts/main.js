// PF2e Automatic Element Resolution: a battlefield that reacts to elements. See docs/design.md.

import { MODULE_ID, isActiveGM, isLimnedItem, limnedOf, paintSquares, registerSettings, surfacesOf } from "./foundry.js";
import { applyCard, bindCard, bindEscape, bindThaw, hushDamage, onCardRequest, onRollMessage, onThawRequest, postPlan, releaseFromIce } from "./cards.js";
import { onApplyDamage, onAreaMoved, onCombatUpdate, onDamageMessage, onItemUsed, onRegionCreated } from "./triggers.js";
import { openPaint, refreshFootprints } from "./paint.js";
import { installNeutralFields, syncSceneField } from "./fields.js";
import { migrateSurfaces, onSurfaceDeleted, regionEvent } from "./terrain.js";
import { healingGroundTurn, onTokenMoved, onTurnChange } from "./carry.js";
import { ENVIRONMENT_ID, forgetSky, syncRain } from "./environment.js";
import { onObjectHurt } from "./objects.js";
import { stormTurn, syncStormLook } from "./storms.js";
import { installHover } from "./hover.js";
import { floorsShown, installFloors, redrawSoon, toggleFloors } from "./floors.js";
import { bindAim } from "./aim.js";
import { bindTreatAs } from "./treat.js";

const safely = (handler) => (...args) => Promise.resolve().then(() => handler(...args)).catch((error) => console.error(`${MODULE_ID} |`, error));

Hooks.once("init", () => {
    registerSettings();
    CONFIG.pf2eElementResolution = { regionEvent };
    installHover();
    installFloors();
});
Hooks.on("pf2eElementsFloors", () => {
    redrawSoon();
    const tool = ui.controls?.controls?.tokens?.tools?.floors;
    if (tool && tool.active !== game.settings.get(MODULE_ID, "showFloors")) ui.controls.render({ reset: true });
});

Hooks.once("setup", () => installNeutralFields());
Hooks.on("pf2eElementsVisibility", safely(migrateSurfaces));

Hooks.once("ready", () => {
    const module = game.modules.get(MODULE_ID);
    if (module) module.api = Object.freeze({ paintSquares, surfacesOf, postPlan, applyCard, openPaint });
    game.modules.get("pf2e-resolution-core")?.api?.patches?.damage?.onApply?.({ module: MODULE_ID, before: onApplyDamage });
    migrateSurfaces().catch((error) => console.error(`${MODULE_ID} |`, error));
});

Hooks.on("createChatMessage", safely(async (message) => {
    await onRollMessage(message);
    await onCardRequest(message);
    await onThawRequest(message);
    await onDamageMessage(message);
    await onItemUsed(message);
}));
// (The open sky changes with the walls, the regions and the scene's size.)
// (Only roofs matter among regions: a Suppress Weather behavior. The module's own surfaces change every round and don't touch the sky.)
const roofed = (region) => [...(region?.behaviors ?? [])].some((behavior) => behavior.type === "suppressWeather");
// (Shelter changed, a door opened or a roof added: the sky is worked out again, and the rain's Wet follows.)
const reshelter = (scene) => {
    if (!scene) return;
    forgetSky(scene);
    if (isActiveGM()) syncRain(scene).catch((error) => console.error(`${MODULE_ID} |`, error));
};
for (const hook of ["createWall", "updateWall", "deleteWall"]) Hooks.on(hook, (wall) => reshelter(wall.parent));
for (const hook of ["createRegion", "updateRegion", "deleteRegion"]) Hooks.on(hook, (region) => roofed(region) && reshelter(region.parent));
for (const hook of ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior"]) Hooks.on(hook, (behavior) => behavior.type === "suppressWeather" && reshelter(behavior.parent?.parent));
Hooks.on("updateScene", (scene, change) => ["width", "height", "grid", "padding", "levels"].some((key) => key in (change ?? {})) && forgetSky(scene));
Hooks.on("canvasReady", () => forgetSky());
// (The Elements window's spell-area list, kept current while it's open.)
Hooks.on("updateScene", (scene, change) => scene === canvas?.scene && foundry.utils.hasProperty(change ?? {}, `flags.${MODULE_ID}`) && Object.keys(change.flags[MODULE_ID]).some((key) => key.endsWith("footprints")) && refreshFootprints());
// (When the environment module lets go of the scene's look, a storm's look is brought in step again: shown if it's still on, the scene's own
// look given back if it ended meanwhile.)
Hooks.on("updateScene", safely(async (scene, change) => {
    const visuals = change?.flags?.[ENVIRONMENT_ID]?.visuals;
    if (isActiveGM() && visuals && "shown" in visuals && !visuals.shown) await syncStormLook(scene);
}));
Hooks.on("preCreateChatMessage", (message) => { try { hushDamage(message); } catch (error) { console.error(`${MODULE_ID} |`, error); } });
Hooks.on("createRegion", safely(onRegionCreated));
Hooks.on("updateRegion", safely(onAreaMoved));
Hooks.on("deleteRegion", safely(onSurfaceDeleted));
Hooks.on("updateCombat", safely(onCombatUpdate));
Hooks.on("updateCombat", safely(onTurnChange));
Hooks.on("updateCombat", safely(stormTurn));
Hooks.on("updateActor", safely(onObjectHurt));
Hooks.on("updateCombat", safely(healingGroundTurn));
Hooks.on("moveToken", safely(onTokenMoved));
// (In or out of shelter, or up or down a floor: the rain's Wet follows at once, from the sky already worked out. updateToken, not moveToken: a
// change of floor alone isn't a move.)
Hooks.on("updateToken", safely((token, change) => isActiveGM() && ["x", "y", "level", "elevation", "width", "height"].some((key) => key in (change ?? {})) && syncRain(token.parent)));
Hooks.on("moveToken", safely((token) => releaseFromIce(token.parent)));
Hooks.on("updateRegion", safely((region) => releaseFromIce(region.parent)));
Hooks.on("deleteRegion", safely((region) => releaseFromIce(region.parent)));
Hooks.on("updateScene", safely(async (scene, change) => {
    if (isActiveGM() && foundry.utils.hasProperty(change, `flags.${ENVIRONMENT_ID}`)) await syncRain(scene);
}));
Hooks.on("createToken", safely(async (token) => {
    if (isActiveGM()) {
        await syncRain(token.parent);
        await syncSceneField(token.parent);
    }
}));
Hooks.on("renderChatMessageHTML", (message, html) => {
    bindCard(message, html);
    bindThaw(message, html);
    bindEscape(message, html);
    bindAim(message, html);
    bindTreatAs(message, html);
});
// Limned means it can't be concealed: Concealed goes as it arrives, or as Limned does. Hidden can come from cover, which light doesn't change, so
// it stays: the GMs are told to check that it isn't hiding by the dark.
const limnedHiddenNote = (actor) => ChatMessage.create({ speaker: { alias: "Elements" }, whisper: game.users.filter((user) => user.isGM).map((user) => user.id), content: `<div class="pf2e-elements-card"><p>${foundry.utils.escapeHTML(actor.name)} is Hidden and Limned: it can still hide behind cover, but not in darkness or concealment. Remove Hidden if that's all it had.</p></div>` });
Hooks.on("createItem", safely(async (item) => {
    if (!isActiveGM() || !item.parent) return;
    const limned = limnedOf(item.parent);
    if (limned && item.slug === "concealed") await item.delete();
    if (limned && item.slug === "hidden") await limnedHiddenNote(item.parent);
    if (isLimnedItem(item)) {
        const conditions = item.parent.itemTypes?.condition ?? [];
        for (const condition of conditions.filter((each) => each.slug === "concealed")) await condition.delete();
        if (conditions.some((each) => each.slug === "hidden")) await limnedHiddenNote(item.parent);
    }
}));

Hooks.on("getSceneControlButtons", (controls) => {
    if (!game.user.isGM) return;
    const regions = controls.tokens ?? controls.token ?? (Array.isArray(controls) ? controls.find((control) => control.name === "token") : null);
    if (!regions) return;
    const tool = { name: "elements", title: "Elements", icon: "fa-solid fa-droplet", button: true, visible: true, order: 100, onChange: () => openPaint() };
    // (Each GM's own: it hides or shows floors on their screen only.)
    const floors = { name: "floors", title: "Floors (only you see them)", icon: "fa-solid fa-layer-group", toggle: true, active: game.settings.get(MODULE_ID, "showFloors"), visible: true, order: 101, onChange: (event, active) => toggleFloors(active) };
    if (Array.isArray(regions.tools)) regions.tools.push(tool, floors);
    else Object.assign(regions.tools, { elements: tool, floors });
});
