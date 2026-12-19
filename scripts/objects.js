// Objects on the map (src/objects.js): a PF2e hazard actor for each kind, in a world folder, with Hardness and Hit Points. Damage to one, or an area
// of the right element, makes its card; the GM's Apply does the damage, leaves the ground, removes it, and sets off what else that reaches.

import { MODULE_ID, creatureOf, creaturesOf, escapeHTML, levelOf, onMapOf, paintSquares, partyLevel, surfacesOf, wallTest } from "./foundry.js";
export { partyLevel };
import { gmIds, postPlan, retireBursts } from "./cards.js";
import { OBJECTS, burstFormula, burstPlan, setOff } from "../src/objects.js";
import { levelDC } from "../src/reactions.js";
import { squareKey, squareOf, touches } from "../src/surfaces.js";
import { objectInteraction } from "../src/interactions.js";

const FOLDER = "Elements: objects";
export const objectOfActor = (actor) => OBJECTS[actor?.flags?.[MODULE_ID]?.object] ?? null;

async function objectActor(key) {
    const existing = game.actors.find((actor) => actor.flags?.[MODULE_ID]?.object === key);
    if (existing) return existing;
    const object = OBJECTS[key];
    let folder = game.folders.find((each) => each.type === "Actor" && each.flags?.[MODULE_ID]?.objects);
    folder ??= await Folder.create({ name: FOLDER, type: "Actor", color: "#a8703a", flags: { [MODULE_ID]: { objects: true } } });
    return Actor.create({
        name: object.label, type: "hazard", img: object.img, folder: folder.id,
        system: {
            attributes: { ac: { value: 10 }, hardness: object.hardness, hp: { value: object.hp, max: object.hp }, immunities: [{ type: "object-immunities" }], emitsSound: false },
            details: { level: { value: 0 }, description: object.interactive ? `<p>${object.hint} Reusable: it never bursts, deals no damage and isn't used up. Homebrew.</p>` : `<p>Hardness ${object.hardness}. Any ${object.triggers.join(" or ")} damage bursts it, however little; anything else has to destroy it. Homebrew.</p>` },
            traits: { value: [], rarity: "common", size: { value: "med" } }
        },
        prototypeToken: { name: object.label, actorLink: false, width: 1, height: 1, texture: { src: object.img, tint: object.tint }, disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL },
        flags: { [MODULE_ID]: { object: key } }
    });
}

// Put one on the scene, at these canvas coordinates and this level (on its token: the same barrel can be any level).
export async function placeObject(scene, key, x, y, level = partyLevel(scene)) {
    const actor = await objectActor(key);
    const size = scene.grid.size;
    const data = (await actor.getTokenDocument({ x: Math.floor(x / size) * size, y: Math.floor(y / size) * size, delta: { system: { details: { level: { value: level } } } } })).toObject();
    return scene.createEmbeddedDocuments("Token", [data]);
}

// The objects on these squares: [{ token, object }]. level: only those on that floor (a scene with levels), so a spell upstairs never reaches
// the barrel under it.
export function objectsIn(scene, squares, level = null) {
    return [...scene.tokens].map((token) => ({ token, object: objectOfActor(token.actor) })).filter(({ token, object }) => object && (!level || levelOf(scene, token) === level) && touches(creatureOf(token), squares));
}

export const PREVIEW_NOTE = "Nothing has happened yet: Apply bursts it.";

// Who has claimed an object's burst: "scene:token" → the group of the card that will burst it, or "now:..." for one that bursts at once. Only one
// claim ever wins, so one barrel bursts once, however many cards or hits reach it. (On the active GM's client, where everything that bursts runs.)
const claims = new Map();
const claimKey = (scene, tokenId) => `${scene?.id}:${tokenId}`;

// A card's claim, before its Apply does anything: { ok } or { ok: false, why }. The object must still be there, where the card found it.
export function claimBurst(scene, state) {
    const key = claimKey(scene, state.burstToken);
    const owner = claims.get(key);
    if (owner) return owner === state.group ? { ok: true } : { ok: false, why: "It has already burst: this card does nothing." };
    const token = scene?.tokens.get(state.burstToken);
    if (!token) return { ok: false, why: "It isn't there any more: this card does nothing." };
    const moved = state.burstAt && (creatureOf(token).squares.join("|") !== state.burstAt.join("|") || (state.level && levelOf(scene, token) !== state.level));
    if (moved) return { ok: false, why: "It has been moved since this card: it does nothing. Place the area again." };
    claims.set(key, state.group);
    return { ok: true };
}

// Its card. confirm: a spell's area was only placed (the player may still move it), so nothing happens until the GM's Apply, and only one such
// card can win. Otherwise (0 Hit Points, damage that landed, a burst's chain) it goes at once, and any card still waiting for it does nothing.
export async function burstObject(token, object, { confirm = false } = {}) {
    if (object.interactive) return interactObject(token, object);
    const scene = token.parent;
    const key = claimKey(scene, token.id);
    if (claims.has(key)) return;
    const floor = levelOf(scene, token);
    const creatures = creaturesOf(scene, floor).filter((creature) => !objectOfActor(scene.tokens.get(creature.id)?.actor));
    // (Placed before objects had levels: level 0, so the party's.)
    const level = token.actor?.level || partyLevel(scene);
    const plan = burstPlan(object, token.id, creatureOf(token).squares, creatures, { dc: levelDC(level), formula: burstFormula(level) });
    if (confirm) return postPlan({ ...plan, burstAt: creatureOf(token).squares, notes: [...(plan.notes ?? []), PREVIEW_NOTE] }, scene, { level: floor });
    claims.set(key, `now:${token.uuid}`);
    await retireBursts(scene, token.id);
    // (It goes at once: its element on the ground, the object gone, and what that reaches set off. The card is for the saves and the damage.)
    if (plan.to !== undefined && plan.squares.length) await paintSquares(scene, plan.squares, plan.to, { level: floor });
    await finishBurst(scene, { burst: plan.burst, level: floor });
    return postPlan({ ...plan, squares: [], to: undefined, burst: null }, scene, { level: floor });
}

// A switch, not a barrel (the answering bell, the overgrown gate, the space anchor): its element works it, and it stays. Its partner is the nearest
// other one of the same kind on the same floor. Its card is a normal plan for the GM to Apply; it never bursts, deals damage or goes.
export async function interactObject(token, object, elements = []) {
    const scene = token.parent;
    const floor = levelOf(scene, token);
    const centres = creatureOf(token).squares;
    const [cx, cy] = squareOf(centres[0]);
    const partner = [...scene.tokens].filter((other) => other.id !== token.id && objectOfActor(other.actor)?.key === object.key && levelOf(scene, other) === floor)
        .map((other) => ({ other, square: creatureOf(other).squares[0] }))
        .sort((a, b) => { const [ax, ay] = squareOf(a.square), [bx, by] = squareOf(b.square); return Math.hypot(ax - cx, ay - cy) - Math.hypot(bx - cx, by - cy); })[0];
    const creatures = creaturesOf(scene, floor).filter((creature) => !objectOfActor(scene.tokens.get(creature.id)?.actor));
    const plan = objectInteraction(object, token.id, centres, surfacesOf(scene, floor), { receiver: partner?.square ?? null, blocked: wallTest(scene, floor), onMap: onMapOf(scene), creatures });
    if (!plan) return ChatMessage.create({ speaker: { alias: "Elements" }, whisper: gmIds(), content: `<div class="pf2e-elements-card"><p>${escapeHTML(token.name)}: nothing for it to do here${["music-bell", "space-anchor"].includes(object.key) && !partner ? " (no other one on this floor)" : ""}.</p></div>` });
    const causes = elements.find((each) => each.element === object.element)?.causes;
    if (causes?.length) plan.causes = causes;
    // (A hidden object, or a hidden partner: its square would be on the card, so the card is the GMs'.)
    return postPlan(plan, scene, { level: floor, once: `${token.id}:${Date.now()}`, secret: Boolean(token.hidden || partner?.other?.hidden) });
}

// It's gone, and what it reached that it sets off goes too. (Its claim is already made.)
export async function finishBurst(scene, state) {
    const { tokenId, element, squares } = state.burst;
    const token = scene.tokens.get(tokenId);
    if (!token) return;
    await token.delete();
    for (const { token: other, object } of objectsIn(scene, squares, state.level ?? null)) if (other.id !== tokenId && setOff(object, [{ element }])) await burstObject(other, object);
}

// An object brought to 0 Hit Points by anything (a hit, or the GM's own edit) bursts.
export async function onObjectHurt(actor, change) {
    if (!game.users.activeGM?.isSelf) return;
    const object = objectOfActor(actor);
    const token = actor.token ?? actor.getActiveTokens?.(false, true)?.[0];
    if (!object || object.interactive || !token?.parent) return;
    const hp = foundry.utils.getProperty(change, "system.attributes.hp.value");
    if (hp !== undefined && Number(hp) <= 0) await burstObject(token, object);
}

export const squareOfCanvas = (scene, x, y) => squareKey(Math.floor(x / scene.grid.size), Math.floor(y / scene.grid.size));
