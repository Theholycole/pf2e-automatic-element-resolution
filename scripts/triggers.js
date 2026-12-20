// Where an element arrives from:
//   a damage roll with a named target (a Strike): the roll's message says who, and how much;
//   an effect's area: PF2e's region carries the effect's traits, so it changes the ground it covers;
//   damage applied: the core's damage listener says who it really hit, which is the only way to know for a saving-throw spell. The
//   amount comes from the roll's message, since Apply may already have halved it.
// A card comes once for each roll and reaction. Damage marked as conducted sets off nothing.

import { CONDUCTED, cardOf, dropTarget, gmIds, postPlan } from "./cards.js";
import { MODULE_ID, creatureOf, creaturesOf, damageOf, dcFrom, escapeHTML, floorOf, hasLevels, hazardFormula, isActiveGM, levelOf, ruleSettings, sceneDC, squareAt, surfacesOf, tickSettings, writeAges } from "./foundry.js";
import { groundWeather, isSoakingRain, skySquares, syncRain } from "./environment.js";
import { burstObject, interactObject, objectOfActor, objectsIn } from "./objects.js";
import { advanceFields } from "./fields.js";
import { stormRound, stormFireLasts } from "./storms.js";
import { onOilPainted } from "./terrain.js";
import { onMapOf, paintSquares, wallTest } from "./foundry.js";
import { burstSquares, onTop, squareKey } from "../src/surfaces.js";
import { goesOff, setOff } from "../src/objects.js";
import { creaturePlans, elementsFrom, leavePlan, surfacePlans } from "../src/reactions.js";
import { rainPuddles, roundPlan, tickSurfaces } from "../src/ticks.js";

const recentCards = () => game.messages.contents.slice(-30).filter((message) => cardOf(message));
const cardFor = (once) => recentCards().find((message) => cardOf(message).once === once);

// (Direct hits a roll has made so far, by its message.)
const hitBy = new Map();
const directOf = (key, tokenId) => {
    if (!hitBy.has(key)) hitBy.set(key, new Set());
    if (tokenId) hitBy.get(key).add(tokenId);
    return [...hitBy.get(key)];
};

// level: the floor it happened on, carried from the event (never the floor the GM happens to be looking at).
async function postOnce(plans, scene, key, level = levelOf(scene)) {
    for (const plan of plans) {
        // (Two targets of one attack can each change their own square. Lightning through one body is one card, wherever it came in. The same
        // squares on two floors are two cards.)
        const once = `${key}:${level ?? ""}:${plan.key}:${plan.material ?? plan.targets?.[0] ?? ""}:${plan.conducted ? "" : (plan.squares ?? []).join("|")}`;
        if (!cardFor(once)) await postPlan(plan, scene, { from: key, once, level });
    }
}

// Where an element's source stands, on the grid, for what it pushes away.
// What the rules need to know about the floor besides its surfaces: the world's settings, where walls stand, where the map ends, how long
// surfaces last (for Time) and whether the storm keeps fires burning.
export const rulesWorld = (scene, level) => ({ settings: ruleSettings(), blocked: wallTest(scene, level), onMap: onMapOf(scene), lives: tickSettings().lives, fireLasts: stormFireLasts(scene) });

// A roll's traits: the message's context and its item's own (a Stand ability's time or space, say), together. Never a carried item's.
const traitsOf = (message) => [...new Set([...(message.flags?.pf2e?.context?.traits ?? []), ...(message.item?.system?.traits?.value ?? [])])];

const sourceOf = (actor) => {
    const token = actor?.getActiveTokens?.(false, true)?.[0];
    if (!token) return null;
    const size = token.parent.grid.size;
    const stored = token._source ?? token;
    return { x: Math.floor(stored.x / size), y: Math.floor(stored.y / size) };
};

// A creature hit: what it touches reacts, and so does the creature.
async function react({ scene, token, elements, actor, item, key, creatureOnly = false }) {
    const direct = directOf(key, token.id);
    const creature = creatureOf(token);
    const dc = dcFrom(actor, item) ?? sceneDC(scene);
    const level = levelOf(scene, token);
    const ground = creatureOnly ? [] : surfacePlans({ source: sourceOf(actor), elements, contact: (creature.elevation ?? 0) > 0 ? [] : creature.squares, surfaces: surfacesOf(scene, level), creatures: creaturesOf(scene, level), direct, dc, hazardFormula: hazardFormula(scene), ...rulesWorld(scene, level) });
    if (!creatureOnly) await postOnce(ground, scene, key, level);
    const own = creaturePlans({ elements, creature, dc });
    await postOnce(own, scene, `${key}:${token.id}`, level);
    // (It may already be on a card from an earlier target of the same roll.)
    for (const message of recentCards()) if (cardOf(message).from === key && cardOf(message).conducted) await dropTarget(message, token.id);
    // (Suite review 12-20: how many plans it found — Treat as tells the GM when there were none.)
    return ground.length + own.length;
}

// The GM's Treat as on a roll's message: its target (or, with none, the roller's own token) as if hit by this element, whatever the roll's own
// traits say. Nothing reads a creature's or a carried item's traits for this: only the GM's choice. An object of that element is worked instead.
export const TREAT_AS = ["force", "mind", "spirit", "time", "body", "music", "space"];
export async function treatAs(message, element) {
    if (!TREAT_AS.includes(element) || !game.users.activeGM?.isSelf) return false;
    const targetUuid = message.flags?.pf2e?.context?.target?.token;
    const token = (targetUuid ? await fromUuid(targetUuid).catch(() => null) : null) ?? message.token ?? message.actor?.getActiveTokens?.(false, true)?.[0]?.document ?? null;
    const document = token?.document ?? token;
    if (!document?.parent) return false;
    const amount = message.isDamageRoll ? message.rolls.flatMap(damageOf).filter((part) => !part.persistent).reduce((sum, part) => sum + (Number(part.total) || 0), 0) : 0;
    const elements = [{ element, amount, causes: [`GM: treated as ${element}`] }];
    const object = objectOfActor(document.actor);
    if (object) {
        if (setOff(object, elements)) await (object.interactive ? interactObject(document, object, elements) : burstObject(document, object, { confirm: true }));
        return true;
    }
    // (Suite review 12-20: nothing to do there — a push with no free square to go to, no ground of that kind — is said, not silent.)
    const found = await react({ scene: document.parent, token: document, elements, actor: message.actor, item: message.item, key: `${message.id}:treat:${element}` });
    return found > 0 ? true : "none";
}

// A damage roll's message, on the active GM's client. Only a named target tells us anything yet.
export async function onDamageMessage(message) {
    if (!message.isDamageRoll || !game.users.activeGM?.isSelf) return;
    const targetUuid = message.flags?.pf2e?.context?.target?.token;
    if (!targetUuid) return;
    const token = await fromUuid(targetUuid).catch(() => null);
    if (!token?.parent) return;
    const elements = elementsFrom({ damage: message.rolls.flatMap(damageOf), traits: traitsOf(message) });
    if (elements.length) await react({ scene: token.parent, token, elements, actor: message.actor, item: message.item, key: message.id });
}

// An effect's area placed: the ground under it changes, what's set off goes up, and its card can leave a surface. Its damage isn't known here,
// so nothing conducts from this alone. Grease is oil, so it pays to light it.
// A spell area's squares on a floor: PF2e's own coverage where the system gives it (its burst, cone and line rules, and squares behind a wall
// left out); else those whose centres the region covers.
function areaSquares(region, level) {
    const scene = region.parent;
    const covered = region.getCoverage?.(level ? scene.levels?.get?.(level) ?? null : canvas?.level ?? null)?.covered;
    if (Array.isArray(covered)) return covered.map((offset) => squareKey(offset.j, offset.i));
    const size = scene.grid.size;
    const elevation = floorOf(scene, level);
    const bounds = region.bounds ?? region.object?.bounds;
    const contact = [];
    if (!bounds) return contact;
    for (let x = Math.floor(bounds.x / size); x * size < bounds.right; x++) {
        for (let y = Math.floor(bounds.y / size); y * size < bounds.bottom; y++) {
            if (region.testPoint({ x: (x + 0.5) * size, y: (y + 0.5) * size, elevation })) contact.push(squareAt(scene, (x + 0.5) * size, (y + 0.5) * size));
        }
    }
    return contact;
}

// The last spell areas placed on a scene, for the Elements window to use again: [{ id, name, level, keys, at }], newest first. A moved area's
// squares follow it. (A footprint is only squares: using one paints, and never bursts an object again.)
export const footprintsOf = (scene) => scene?.flags?.[MODULE_ID]?.footprints ?? [];
// (One change at a time per scene, each reading the list as it is then, so two areas placed together are both kept.)
const footprintRuns = new Map();
function editFootprints(scene, edit) {
    const run = (footprintRuns.get(scene.id) ?? Promise.resolve()).then(async () => {
        const list = footprintsOf(scene);
        const next = edit(list);
        if (next !== list) await scene.setFlag(MODULE_ID, "footprints", next.slice(0, 8));
    });
    footprintRuns.set(scene.id, run.catch((error) => console.error(`${MODULE_ID} | spell areas:`, error)));
    return run;
}
const keepFootprint = (scene, entry) => editFootprints(scene, (list) => [entry, ...list.filter((each) => each.id !== entry.id)]);
const dropFootprint = (scene, id) => editFootprints(scene, (list) => (list.some((each) => each.id === id) ? list.filter((each) => each.id !== id) : list));

// The floor a spell area is on: the one it names if exactly one; none named, the one it was placed on (the caster's); more than one, or a floor
// that's gone, and nobody can say (undefined). (Its stored levels: Foundry 14's prepared ones can lag in an update hook.)
function areaLevel(region, fallback) {
    const scene = region.parent;
    if (!hasLevels(scene)) return null;
    const own = [...(region._source?.levels ?? region.levels ?? [])].filter((id) => scene.levels.has(id));
    const named = [...(region._source?.levels ?? region.levels ?? [])];
    if (own.length === 1) return own[0];
    if (!named.length && fallback && scene.levels.has(fallback)) return fallback;
    return undefined;
}
// A placed area moved, or moved to another floor: its squares worked out again on the floor it's on now, or it's dropped if that can't be said.
export async function onAreaMoved(region, change) {
    if (!game.users.activeGM?.isSelf || !region.flags?.pf2e?.areaShape || !("shapes" in (change ?? {}) || "levels" in (change ?? {}))) return;
    const scene = region.parent;
    const held = footprintsOf(scene).find((each) => each.id === region.id);
    if (!held) return;
    const level = areaLevel(region, held.level);
    if (level === undefined) return dropFootprint(scene, region.id);
    const keys = areaSquares(region, level);
    return keys.length ? keepFootprint(scene, { ...held, level, keys, at: Date.now() }) : dropFootprint(scene, region.id);
}

export async function onRegionCreated(region) {
    if (!game.users.activeGM?.isSelf || !region.flags?.pf2e?.areaShape) return;
    const origin = region.flags.pf2e.origin ?? {};
    const scene = region.parent;
    // (The floor the area was placed on: its own, if it names exactly one; else the caster's; else nobody can say, and nothing happens on its own.)
    const item = origin.uuid ? await fromUuid(origin.uuid).catch(() => null) : null;
    // (An inline area link carries only the item: its traits and slug come from the item then. A shape with neither does nothing.)
    const traits = [...new Set([...(origin.traits ?? []), ...(item?.system?.traits?.value ?? [])])];
    const slug = origin.slug ?? item?.slug ?? null;
    const name = origin.name ?? item?.name;
    let level = null;
    if (hasLevels(scene)) {
        const own = [...(region.levels ?? [])].filter((id) => scene.levels.has(id));
        const caster = item?.actor?.getActiveTokens?.(false, true)?.find((token) => token.parent === scene);
        level = own.length === 1 ? own[0] : caster ? levelOf(scene, caster) : null;
        if (!level) {
            if (elementsFrom({ traits }).length || slug === "grease") await ChatMessage.create({ speaker: { alias: "Elements" }, whisper: gmIds(), content: `<div class="pf2e-elements-card"><p>${escapeHTML(name ?? "An area")} wasn't placed on one floor, so the ground under it isn't changed on its own. Paint it from the Elements window on the floor you mean.</p></div>` });
            return;
        }
    }
    const contact = areaSquares(region, level);
    if (contact.length) await keepFootprint(scene, { id: region.id, name: name ?? "Area", level, keys: contact, at: Date.now() });
    if (slug === "grease") {
        await paintSquares(scene, contact, "oil", { level });
        await onOilPainted(scene, contact, level);
    }
    const all = elementsFrom({ traits });
    if (!all.length) return;
    const dc = dcFrom(item?.actor, item) ?? sceneDC(scene);
    await postOnce(surfacePlans({ source: sourceOf(item?.actor), elements: all, contact, surfaces: surfacesOf(scene, level), creatures: creaturesOf(scene, level), dc, hazardFormula: hazardFormula(scene), ...rulesWorld(scene, level) }), scene, region.id, level);
    // (Only on the area's floor, and only on the GM's Apply: the player may still move the area.)
    for (const { token, object } of objectsIn(scene, contact, level)) if (setOff(object, all)) await burstObject(token, object, { confirm: true });
    if (game.settings.get(MODULE_ID, "offerSurfaces")) {
        for (const { element } of all) {
            const plan = leavePlan(name ?? "The effect", element, contact, surfacesOf(scene, level));
            if (plan) await postOnce([plan], scene, region.id, level);
        }
    }
}

// The elements a message's roll or ability carries, for aiming it at the ground. A damage roll's, or an ability's with no damage of its own to roll.
export function messageElements(message) {
    if (message.flags?.[MODULE_ID]) return [];
    if (message.isDamageRoll) return elementsFrom({ damage: message.rolls.flatMap(damageOf), traits: traitsOf(message) });
    if (message.rolls.length) return [];
    const item = message.flags?.pf2e?.origin?.uuid ? fromUuidSync(message.flags.pf2e.origin.uuid) : null;
    if (!item || Object.keys(item.system?.damage ?? {}).length) return [];
    return elementsFrom({ traits: item.system?.traits?.value ?? [] });
}

export const canvasSquare = (clientX, clientY) => {
    const point = canvas.canvasCoordinatesFromClient({ x: clientX, y: clientY });
    return squareAt(canvas.scene, point.x, point.y);
};

// A message's element, aimed at a square: what's there reacts. Whether anything did.
export async function reactAtSquare(message, scene, key) {
    // (The GM aims at what they see: the floor in view.)
    const level = levelOf(scene);
    const plans = surfacePlans({ source: sourceOf(message.actor), elements: messageElements(message), contact: [key], surfaces: surfacesOf(scene, level), creatures: creaturesOf(scene, level), dc: dcFrom(message.actor, message.item) ?? sceneDC(scene), hazardFormula: hazardFormula(scene), ...rulesWorld(scene, level) });
    await postOnce(plans, scene, `${message.id}:aim:${key}`, level);
    // (A switch there of the same element is worked: aiming Sound Marks at a bell, say. An explosive object never goes off from an aim.)
    const elements = messageElements(message);
    const switches = objectsIn(scene, [key], level).filter(({ object }) => object.interactive && setOff(object, elements));
    for (const { token, object } of switches) await interactObject(token, object, elements);
    return plans.length > 0 || switches.length > 0;
}

// An item's use: Sow where it stands, or Harvest what's near. Items carry what they do in their flags (scripts/items.js).
export async function onItemUsed(message) {
    const uuid = message.flags?.pf2e?.origin?.uuid;
    if (!uuid) return;
    const item = await fromUuid(uuid).catch(() => null);
    // (Oil, thrown: it splashes on whoever the thrower has targeted, lit or not. Only their own client knows that.)
    if (item?.slug === "oil-1-pint" && message.isAuthor) {
        const target = [...game.user.targets][0]?.document;
        if (target?.parent) await postOnce([{ key: "oil-splash", title: "The oil splashes", targets: [], damage: [], leave: creatureOf(target).squares, leaveMaterial: "oil" }], target.parent, message.id, levelOf(target.parent, target));
        return;
    }
    // (Grease has no area in PF2e's data, since it can also target an object: its 4 squares start at whoever the caster targeted, or the GM paints them.)
    if (item?.slug === "grease" && message.isAuthor) {
        const target = [...game.user.targets][0]?.document;
        const scene = target?.parent ?? item.actor?.getActiveTokens?.(false, true)?.[0]?.parent;
        if (!scene) return;
        const [column, row] = target ? creatureOf(target).squares[0].split(",").map(Number) : [];
        const leave = target ? [squareKey(column, row), squareKey(column + 1, row), squareKey(column, row + 1), squareKey(column + 1, row + 1)] : [];
        await postOnce([{ key: "grease-cast", title: "Grease makes oil", targets: [], damage: [], leave, leaveMaterial: "oil", notes: [target ? "Or paint its 4 squares from the Elements window." : "Paint its 4 squares from the Elements window, or target a creature first to place them here."] }], scene, message.id, target ? levelOf(scene, target) : levelOf(scene));
        return;
    }
    if (!game.users.activeGM?.isSelf) return;
    const use = item?.flags?.[MODULE_ID]?.use;
    const token = item?.actor?.getActiveTokens?.(false, true)?.[0];
    if (!use || !token?.parent) return;
    const scene = token.parent;
    const level = levelOf(scene, token);
    const creature = creatureOf(token);
    const contact = burstSquares(creature.squares, use.feet ?? 10);
    if (use.harvest) {
        await postOnce(surfacePlans({ elements: [{ element: "wood", amount: 0 }], contact, surfaces: surfacesOf(scene, level), creatures: creaturesOf(scene, level), direct: [token.id], dc: dcFrom(item.actor, item) ?? sceneDC(scene), hazardFormula: hazardFormula(scene), ...rulesWorld(scene, level) }).filter((plan) => plan.key === "harvest"), scene, message.id, level);
        return;
    }
    const plan = leavePlan(item.name, use.element, contact, surfacesOf(scene, level));
    if (plan) await postOnce([plan], scene, message.id, level);
}

function bareSquares(scene, surfaces) {
    const taken = new Set(onTop(surfaces).flatMap((surface) => surface.squares));
    const { sceneRect: { x, y, width, height } } = scene.dimensions;
    const size = scene.grid.size;
    const keys = [];
    for (let px = x; px < x + width; px += size) for (let py = y; py < y + height; py += size) {
        const key = squareAt(scene, px + size / 2, py + size / 2);
        if (!taken.has(key)) keys.push(key);
    }
    return keys;
}

// A new round: the squares age, and the GM gets one card for what the ground does. A card left unapplied gives way to the new one; what it
// held comes up again, since the squares are still old enough.
export async function onCombatUpdate(combat, change, options) {
    if (!isActiveGM() || options?.direction !== 1 || !("round" in change) || !(combat.previous?.round < change.round)) return;
    const scene = combat.scene ?? game.scenes.viewed;
    if (!scene) return;
    await syncRain(scene);
    await advanceFields(scene, change.round);
    await stormRound(scene, change.round);
    const stale = recentCards().filter((message) => cardOf(message).key === "round" && cardOf(message).sceneId === scene.id && !cardOf(message).done).map((message) => message.id);
    if (stale.length) await ChatMessage.deleteDocuments(stale);
    // (Each level ages on its own, with a card of its own. The weather only reaches the top one: the floors under it have a roof.)
    const levels = hasLevels(scene) ? scene.levels.contents.sort((a, b) => (Number(b.elevation.bottom) || 0) - (Number(a.elevation.bottom) || 0)).map((level) => level.id) : [null];
    for (const [index, level] of levels.entries()) {
        const surfaces = surfacesOf(scene, level);
        const weather = index === 0 ? groundWeather(scene) : { rain: false, freezing: null, wind: null, hot: false };
        const count = game.settings.get(MODULE_ID, "rainPuddles");
        let puddles = null;
        if (index === 0 && count > 0 && isSoakingRain(scene)) {
            const sky = skySquares(scene);
            puddles = rainPuddles(bareSquares(scene, surfaces).filter((key) => sky.has(key)), count, (n) => Math.floor(CONFIG.Dice.randomUniform() * n));
        }
        if (!surfaces.length && !puddles) continue;
        const d20 = () => Math.ceil(CONFIG.Dice.randomUniform() * 20);
        const settings = tickSettings();
        if (weather.hot) settings.lives.water = Math.ceil(settings.lives.water / 2);
        const onMap = onMapOf(scene);
        const { ages, changes } = tickSurfaces(surfaces, { ...settings, d20, rain: weather.rain, wind: weather.wind, freezing: weather.freezing, fireLasts: stormFireLasts(scene), onMap });
        await writeAges(scene, ages);
        const plan = roundPlan(puddles ? [...changes, puddles] : changes, change.round - 1);
        if (plan && level) plan.title += ` (${scene.levels.get(level)?.name ?? "level"})`;
        if (plan) await postPlan(plan, scene, { level });
    }
}

// The roll an application came from: the latest damage message from this item, or the application itself.
const rollMessageOf = (item) => (item ? game.messages.contents.slice(-30).reverse().find((message) => message.isDamageRoll && (message.flags?.pf2e?.origin?.uuid === item.uuid)) : null);

// Core's damage listener: before the damage lands. It can't wait on cards, so they follow it.
export function onApplyDamage(actor, params) {
    const options = params.rollOptions;
    const conducted = options instanceof Set ? options.has(CONDUCTED) : Array.isArray(options) && options.includes(CONDUCTED);
    // (Whoever applied it, the GM or a player on their own creature, posts the card; only the GM can Apply it.)
    const token = params.token?.document ?? params.token ?? actor.getActiveTokens?.(false, true)?.[0];
    const scene = token?.parent;
    if (!scene) return;
    // (A persistent tick isn't an element arriving: a burning creature doesn't boil the puddle it steps in.)
    const applied = damageOf(params.damage);
    if (applied.length && applied.every((part) => part.persistent)) return;
    const item = params.item ?? null;
    const message = rollMessageOf(item);
    const elements = elementsFrom({ damage: damageOf(message?.rolls?.[0] ?? params.damage), traits: [...new Set([...(message?.flags?.pf2e?.context?.traits ?? []), ...(item?.system?.traits?.value ?? [])])] });
    // (An object: being destroyed, or the right element, sets it off.)
    const object = objectOfActor(actor);
    if (object) {
        return () => {
            if (object.interactive ? setOff(object, elements) : goesOff(object, elements, actor.hitPoints?.value ?? 1)) burstObject(token, object).catch((error) => console.error(`${MODULE_ID} |`, error));
        };
    }
    if (!elements.length) return;
    return () => {
        // (Damage from a card sets off nothing on the ground, but it can still light the oil on a creature.)
        react({ scene, token, elements, actor: item?.actor ?? message?.actor ?? null, item, key: message?.id ?? `apply:${token.id}:${Date.now()}`, creatureOnly: conducted }).catch((error) => console.error(`${MODULE_ID} |`, error));
    };
}
