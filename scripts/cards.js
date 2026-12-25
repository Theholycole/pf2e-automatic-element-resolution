// The module's cards: a reaction's plan (src/reactions.js), for the GM to confirm. Each creature rolls its own save from the card (its
// owner or the GM; the result comes back through PF2e's roll message, matched by its identifier), and the GM's Apply does the rest.
// State in the message's flags.

import { ICEBOUND_SLUG, MODULE_ID, STATE_EFFECTS, coreForcedMove, creatureOf, escapeHTML, isActiveGM, levelOf, onMapOf, paintSquares, surfacesOf, wallTest } from "./foundry.js";
import { bestStatistic, onOilPainted } from "./terrain.js";
import { PREVIEW_NOTE, claimBurst, finishBurst } from "./objects.js";
import { noteSlide } from "./carry.js";
import { BASIC_SAVE } from "../src/reactions.js";
import { hazardAmount } from "../src/terrain.js";
import { SURFACES, layerOf, nextTo, onTop, squareOf } from "../src/surfaces.js";

const CARD = "card";
export const CONDUCTED = "elements:conducted";
const DEGREES = { criticalSuccess: "Critical success", success: "Success", failure: "Failure", criticalFailure: "Critical failure", automatic: "Also" };
const STATISTICS = { reflex: "Reflex", acrobatics: "Acrobatics" };
const CONDITION_WORDS = { maddened: "confused until the end of its next turn", dazzled: "dazzled", immobilized: "immobilized", icebound: "stuck in the ice, immobilized until it Escapes", prone: "prone", shocked: "shocked" };

export const cardOf = (message) => message?.flags?.[MODULE_ID]?.[CARD] ?? null;
// (Re-review 12-22: a card counts only when a GM posted it — every card is the GM's client's —, so a player's own message carrying the flag
// gets no buttons, records no roll and applies nothing.)
export const trustedCard = (message) => (message?.author?.isGM ? cardOf(message) : null);
const identifierOf = (messageId, targetId) => `${MODULE_ID}:${messageId}:${targetId}`;

// The GMs, for what only they may see.
export const gmIds = () => (game.users?.filter?.((user) => user.isGM) ?? []).map((user) => user.id);
// A token the GM has hidden: it's never named on a card everyone sees.
const isHidden = (token) => Boolean((token?.document ?? token)?.hidden);

// Post a plan's card. source: the damage roll's message id it came from, and the key that stops a second card for the same thing. Hidden
// creatures go on a card of their own, whispered to the GMs, with the same damage; if every creature it hits is hidden, the whole card is the GMs'.
export async function postPlan(plan, scene, { from = null, once = null, fromMove = null, level = levelOf(scene), secret = false } = {}) {
    const damage = [];
    for (const part of plan.damage ?? []) {
        if (part.formula) damage.push({ type: part.type, amount: (await new Roll(part.formula).evaluate()).total, formula: part.formula });
        else damage.push({ type: part.type, amount: part.amount });
    }
    const tokens = (plan.targets ?? []).map((id) => scene.tokens.get(id)).filter((token) => token?.actor);
    const row = (token) => ({ id: token.id, tokenUuid: token.uuid, actorUuid: token.actor.uuid, name: token.name, degree: null, total: null, applied: false });
    const only = (ids, map = {}) => Object.fromEntries(Object.entries(map).filter(([id]) => ids.has(id)));
    // (The cards of one plan share a group: a burst's public card and its GMs' card stand or fall together.)
    const group = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const stateFor = (list, extra = {}) => {
        const ids = new Set(list.map((token) => token.id));
        return { level, key: plan.key, title: plan.title, sceneId: scene.id, from, once, fromMove, element: plan.element, damage, check: plan.check, penalties: only(ids, plan.penalties), degrees: plan.degrees ?? {}, conducted: Boolean(plan.conducted), targets: list.map(row), squares: plan.squares ?? [], material: plan.material ?? null, to: plan.to, add: plan.add ?? [], remove: plan.remove ?? [], notes: plan.notes ?? [], hazard: plan.hazard ?? null, putOut: Boolean(plan.putOut), changes: plan.changes ?? [], leave: plan.leave ?? [], leaveMaterial: plan.leaveMaterial ?? "water", doubled: (plan.doubled ?? []).filter((id) => ids.has(id)), burst: plan.burst ?? null, burstToken: plan.burst?.tokenId ?? null, burstAt: plan.burstAt ?? null, group, push: plan.push ?? null, causes: plan.causes ?? [], move: plan.move ?? null, groundDone: false, done: false, ...extra };
    };
    const post = (state, whisper = null) => ChatMessage.create({ content: cardHTML(state), speaker: { alias: "Elements" }, ...(whisper ? { whisper } : {}), flags: { [MODULE_ID]: { [CARD]: state } } });
    // (How far along the path each one is: for the GMs only, on a note of its own, so no card everyone can read carries it.)
    if (plan.distances && Object.keys(plan.distances).length) {
        const far = Object.entries(plan.distances).map(([id, feet]) => `${escapeHTML(scene.tokens.get(id)?.name ?? id)} ${Number.isFinite(feet) ? `${Math.round(feet * 10) / 10} ft` : "?"}`).join(", ");
        await ChatMessage.create({ speaker: { alias: "Elements" }, whisper: gmIds(), content: `<div class="pf2e-elements-card"><p><strong>${escapeHTML(plan.title)}</strong> (GMs only): reach ${plan.reach ?? "?"} ft along the path. ${far}.</p></div>` });
    }
    // (secret: the whole card is the GMs', as when it would name where a hidden object is.)
    if (secret) return post(stateFor(tokens, { secret: true }), gmIds());
    const hidden = tokens.filter(isHidden);
    if (!hidden.length) return post(stateFor(tokens));
    const seen = tokens.filter((token) => !isHidden(token));
    if (!seen.length) return post(stateFor(tokens, { secret: true }), gmIds());
    // (Both carry the ground and an object's burst: whichever is applied first does it, once for both. A surface to leave is on the public one.)
    const shown = await post(stateFor(seen));
    await post(stateFor(hidden, { secret: true, leave: [], notes: [...(plan.notes ?? []), "Hidden creatures: only the GMs see this card."] }), gmIds());
    return shown;
}

// What set it off (a damage type, a trait, or the GM's Treat as), and what moves where.
const causeLine = (state) => (state.causes?.length ? `<p class="pf2e-elements-cause">From: ${state.causes.map(escapeHTML).join(", ")}</p>` : "");
const moveLine = (state) => (state.move ? `<p class="pf2e-elements-ground">${escapeHTML(SURFACES[state.move.material]?.label ?? state.move.material)} moves from ${escapeHTML(state.move.from)} to ${escapeHTML(state.move.to)}.</p>` : "");
const groundLine = (state) => {
    if (state.to === undefined || !state.squares?.length) return "";
    const from = SURFACES[state.material]?.label ?? "The ground";
    return `<p class="pf2e-elements-ground">${from} (${state.squares.length} ${state.squares.length === 1 ? "square" : "squares"}) becomes ${state.to ? SURFACES[state.to]?.label.toLowerCase() : "bare ground"}.</p>`;
};

const degreeWords = (state) => Object.entries(state.degrees ?? {}).flatMap(([degree, row]) => {
    const words = [row.condition && (CONDITION_WORDS[row.condition] ?? row.condition), row.persistent && `${row.persistent} persistent ${state.element}`, row.stack && `${row.stack.key} ${row.stack.by}`, row.returnTo && "back where it started", row.push && `pushed ${row.push.feet} feet`].filter(Boolean).join(", ");
    return words ? [`${DEGREES[degree]}: ${words}.`] : [];
});

const CHECKED_AT_APPLY = new Set(["age", "clear-gate"]);
// A card's changes, checked against the floor as it is at Apply: { changes, skipped: why some were left, or "" }.
export function freshChanges(scene, state) {
    const level = state.level ?? undefined;
    const surfaces = surfacesOf(scene, level);
    const holds = (material, key) => surfaces.some((surface) => surface.material === material && surface.squares.includes(key));
    if (state.move) {
        const { from, to, material } = state.move;
        const occupied = creaturesOfFloor(scene, level).some((creature) => creature.squares.includes(to));
        const covered = surfaces.some((surface) => surface.squares.includes(to) && layerOf(surface.material) !== "floor");
        // (A push goes one square, and a wall between stops it; an anchor's transfer jumps, so only the landing counts.)
        const [fc, fr] = squareOf(from), [tc, tr] = squareOf(to);
        const adjacent = Math.abs(fc - tc) <= 1 && Math.abs(fr - tr) <= 1;
        const why = !holds(material, from) ? "it isn't there any more" : !onMapOf(scene)(to) ? "the square it would go to is off the map" : occupied ? "a creature stands where it would go" : covered ? "something is already where it would go" : adjacent && wallTest(scene, level ?? null)?.(from, to) ? "a wall is in the way" : "";
        return why ? { changes: [], skipped: `nothing moved: ${why}.` } : { changes: state.changes ?? [], skipped: "" };
    }
    // (Only the plans that change one patch on the spot. A round's card is a chain, each step on what the one before it left: its later steps
    // would look stale against the floor as it was before the first.)
    if (!CHECKED_AT_APPLY.has(state.key)) return { changes: state.changes ?? [], skipped: "" };
    const surfaceAt = (material, key) => surfaces.find((surface) => surface.material === material && surface.squares.includes(key));
    let left = 0;
    const changes = (state.changes ?? []).map((change) => {
        if (!change.material) return change;
        // (Time: only a square still the age it was, and not made lasting since.)
        const keys = change.keys.filter((key) => holds(change.material, key) && (!change.beforeAges || (((surfaceAt(change.material, key)?.ages?.[key] ?? 0) === (change.beforeAges[key] ?? 0)) && !surfaceAt(change.material, key)?.lasting?.includes(key))));
        left += change.keys.length - keys.length;
        // (Ages only for the squares that are still changed: paintSquares keeps what it's given.)
        const ages = change.ages ? Object.fromEntries(Object.entries(change.ages).filter(([key]) => keys.includes(key))) : change.ages;
        return { ...change, keys, ages };
    }).filter((change) => change.keys.length);
    return { changes, skipped: left ? `${left} ${left === 1 ? "square had" : "squares had"} changed since the card and ${left === 1 ? "was" : "were"} left as ${left === 1 ? "it is" : "they are"}.` : "" };
}
const creaturesOfFloor = (scene, level) => [...scene.tokens].filter((token) => token.actor?.isOfType?.("creature") && (!level || levelOf(scene, token) === level)).map(creatureOf);

export function cardHTML(state) {
    // (A card that won't do anything: what it was, and why.)
    if (state.rejected) return `<div class="pf2e-elements-card pf2e-elements-cancelled">
        <header><strong>Cancelled: ${escapeHTML(state.title)}</strong></header>
        <p class="pf2e-elements-note">${escapeHTML((state.notes ?? []).at(-1) ?? "This card does nothing.")}</p>
    </div>`;
    const check = state.check ? `<p class="pf2e-elements-check">${state.check.basic ? "Basic " : ""}${STATISTICS[state.check.statistic] ?? state.check.statistic}${state.check.statistic === "reflex" ? " save" : ""}, DC ${state.check.dc}</p>` : "";
    const damage = (state.damage ?? []).length ? `<p class="pf2e-elements-damage">Damage: ${state.damage.map((part) => `<strong>${part.amount}</strong> ${escapeHTML(part.type)}${part.formula ? ` (${escapeHTML(part.formula)})` : ""}`).join(", ")}</p>` : "";
    const rows = state.targets.map((target) => {
        const degree = !state.check || (state.rejected && !target.degree) ? "—" : target.degree ? `${DEGREES[target.degree]}${Number.isFinite(target.total) ? ` (${target.total})` : ""}` : `<button type="button" data-elements-action="roll" data-target="${target.id}"><i class="fa-solid fa-dice-d20"></i> Roll</button>`;
        return `<tr class="${target.applied ? "applied" : ""}"><td>${escapeHTML(target.name)}</td><td>${degree}</td><td>${target.applied ? '<i class="fa-solid fa-check" aria-hidden="true"></i><span class="pf2e-elements-sr-only">Applied</span>' : ""}</td></tr>`;
    }).join("");
    // (A retired card: only why.)
    // (Once it has burst, the preview's "nothing has happened yet" is gone.)
    const notes = [...degreeWords(state), ...(state.notes ?? []).filter((note) => !(state.groundDone && note === PREVIEW_NOTE))].map((note) => `<p class="pf2e-elements-note">${escapeHTML(note)}</p>`).join("");
    const status = statusLine(state);
    const hasWork = state.targets.length || state.squares?.length || state.changes?.length || state.add?.length || state.remove?.length || state.burst || state.push;
    const apply = state.done || !hasWork ? "" : '<button type="button" data-elements-action="apply" class="pf2e-elements-apply"><i class="fa-solid fa-check-double"></i> Apply (GM)</button>';
    const leave = state.leave?.length ? '<button type="button" data-elements-action="leave" class="pf2e-elements-leave"><i class="fa-solid fa-droplet"></i> ' + (state.leaveMaterial === "plants" ? "Sow" : state.leaveMaterial === "water" ? "Leave a puddle" : `Leave ${(SURFACES[state.leaveMaterial]?.label ?? state.leaveMaterial).toLowerCase()}`) + ' (GM)</button>' : "";
    return `<div class="pf2e-elements-card">
        <header><strong>${escapeHTML(state.title)}</strong></header>
        ${causeLine(state)}${check}${damage}${groundLine(state)}${moveLine(state)}
        ${rows ? `<table class="pf2e-elements-targets"><tbody>${rows}</tbody></table>` : ""}
        ${status}${apply}${leave}${notes}
    </div>`;
}

// Where the card stands: who still has to roll, and what Apply has done so far.
function statusLine(state) {
    const total = state.targets.length;
    const applied = state.targets.filter((target) => target.applied).length;
    const waiting = state.check ? state.targets.filter((target) => !target.applied && !target.degree).map((target) => target.name) : [];
    let text = "";
    // (Re-review 12-22: a refused move said on a card with creatures too — "Nothing moved." before what was applied to them.)
    if (state.done) text = state.groundSkipped ? (state.targets?.length ? `${state.groundSkipped} Applied to the creatures.` : state.groundSkipped) : "Applied.";
    else if (applied && waiting.length) text = `${state.groundSkipped ? `${state.groundSkipped} ` : ""}Applied to ${applied} of ${total}. Waiting for ${waiting.join(", ")}: Apply again once they've rolled.`;
    else if (applied) text = `${state.groundSkipped ? `${state.groundSkipped} ` : ""}Applied to ${applied} of ${total}. ${state.targets.filter((target) => !target.applied).map((target) => target.name).join(", ")} rolled: Apply again.`;
    else if (waiting.length && waiting.length < total) text = `Waiting for ${waiting.join(", ")} to roll.`;
    else if (state.check && total && !waiting.length) text = "Everyone has rolled: ready to Apply.";
    return text ? `<p class="pf2e-elements-status">${escapeHTML(text)}</p>` : "";
}

// Hovering over a card that moves or changes ground shows the GM where: what goes, orange; where it lands or what it becomes, green.
let cardPreview = null;
function showCardSquares(state) {
    if (!globalThis.canvas?.ready || canvas.scene?.id !== state.sceneId) return;
    const size = canvas.scene.grid.size;
    cardPreview ??= canvas.controls.addChild(new PIXI.Graphics());
    cardPreview.clear();
    const draw = (key, color) => {
        const [column, row] = squareOf(key);
        cardPreview.lineStyle(3, color, 0.9).beginFill(color, 0.3).drawRect(column * size, row * size, size, size).endFill();
    };
    if (state.move) {
        draw(state.move.from, 0xe0602a);
        draw(state.move.to, 0x3fae5a);
        return;
    }
    for (const change of state.changes ?? []) for (const key of change.keys ?? []) draw(key, change.material ? 0xe0602a : 0x3fae5a);
}
const hideCardSquares = () => {
    cardPreview?.destroy();
    cardPreview = null;
};

export function bindCard(message, html) {
    const state = trustedCard(message);
    if (!state) return;
    if (game.user.isGM && (state.move || state.changes?.length) && !state.done) {
        html.addEventListener("mouseenter", () => showCardSquares(state));
        html.addEventListener("mouseleave", hideCardSquares);
    }
    if (!game.user.isGM) {
        html.querySelectorAll('[data-elements-action="apply"], [data-elements-action="leave"]').forEach((button) => button.remove());
        for (const button of html.querySelectorAll('[data-elements-action="roll"]')) {
            const target = state.targets.find((entry) => entry.id === button.dataset.target);
            const actor = target ? fromUuidSync(target.actorUuid) : null;
            if (!actor?.isOwner) button.replaceWith(document.createTextNode("…"));
        }
    }
    html.querySelectorAll("[data-elements-action]").forEach((button) => button.addEventListener("click", async (event) => {
        event.preventDefault();
        button.disabled = true;
        try {
            if (button.dataset.elementsAction === "roll") await rollTarget(message, button.dataset.target);
            else await askActiveGM(message, button.dataset.elementsAction === "leave" ? "leave" : "apply");
        } catch (error) {
            ui.notifications.error(error.message);
            console.error(`${MODULE_ID} |`, error);
        } finally {
            button.disabled = false;
        }
    }));
}

export async function rollTarget(message, targetId) {
    const state = cardOf(message);
    const target = state.targets.find((entry) => entry.id === targetId);
    const actor = target ? await fromUuid(target.actorUuid) : null;
    if (!actor) throw new Error("That creature isn't there any more.");
    if (!actor.isOwner) throw new Error(`Only ${target.name}'s owner or the GM rolls for it.`);
    const penalty = state.penalties?.[targetId];
    const modifiers = penalty ? [new game.pf2e.Modifier({ label: penalty.label, modifier: penalty.value, type: "circumstance" })] : [];
    // (A hidden creature's roll stays with the GMs too.)
    // (Foundry 14 and PF2e 8.6: a message mode, "gm", as PF2e's own roll for a hidden combatant's initiative.)
    const secret = state.secret ? { messageMode: "gm" } : {};
    await actor.getStatistic(state.check.statistic).roll({ dc: { value: state.check.dc, label: `${state.title} DC` }, identifier: identifierOf(message.id, targetId), skipDialog: true, extraRollOptions: ["elements", ...(state.element ? [`item:trait:${state.element}`, state.element] : [])], ...(modifiers.length ? { modifiers } : {}), ...secret });
}

// A roll's message from a card's button (any client posts it; the active GM records it on the card).
export async function onRollMessage(message) {
    if (!isActiveGM()) return;
    const identifier = message.flags?.pf2e?.context?.identifier;
    if (typeof identifier !== "string" || !identifier.startsWith(`${MODULE_ID}:`)) return;
    const [, messageId, targetId] = identifier.split(":");
    const card = game.messages.get(messageId);
    if (!trustedCard(card)) return;
    // (Re-review 12-22: a real check — PF2e's roll on the message — by a GM or an owner of the row's creature; anyone else's message with
    // the identifier isn't recorded.)
    if (!message.rolls?.length || !["skill-check", "saving-throw", "perception-check", "check", "flat-check"].includes(message.flags?.pf2e?.context?.type)) return;
    const roller = message.author;
    if (!roller) return;
    if (!roller.isGM) {
        const row = cardOf(card).targets?.find((entry) => entry.id === targetId);
        const rowActor = row?.actorUuid ? await fromUuid(row.actorUuid).catch(() => null) : row?.tokenUuid ? (await fromUuid(row.tokenUuid).catch(() => null))?.actor : null;
        if (!rowActor?.testUserPermission?.(roller, "OWNER")) return;
    }
    const outcome = message.flags.pf2e.context.outcome;
    const total = message.rolls?.[0]?.total ?? null;
    // (In the card's queue, from its state as it is by then: two saves at once both count.)
    await onCardQueue(card, async (card) => {
        const state = cardOf(card);
        await writeState(card, { ...state, targets: state.targets.map((target) => (target.id === targetId && !target.applied ? { ...target, degree: outcome ?? target.degree, total } : target)) });
    });
}

const writeState = (message, state) => message.update({ content: cardHTML(state), [`flags.${MODULE_ID}.${CARD}`]: state });

// Everything that changes a card goes through its queue on the active GM's client, one at a time, each reading the card as the last one left
// it: two saves at once both count, and two presses of Apply apply once.
// The cards of one plan (a public card and its GMs' card) share one queue, so one of them is never waiting on the other.
const queues = new Map();
const currentOf = (message) => game.messages?.get?.(message?.id) ?? message;
export function onCardQueue(message, work) {
    const card = currentOf(message);
    const key = cardOf(card)?.group ?? card?.id;
    const next = (queues.get(key) ?? Promise.resolve()).catch(() => null).then(() => work(currentOf(card)));
    queues.set(key, next);
    next.catch(() => null).then(() => { if (queues.get(key) === next) queues.delete(key); });
    return next;
}

// A GM's Apply or Leave, from the button or the API: done on the active GM's client, in the card's queue. Another GM's press becomes a small
// request message, whispered to the GMs: Foundry vouches for who wrote it, so only a GM's request counts. The active GM does it and removes it.
async function askActiveGM(message, action) {
    if (!game.user.isGM) throw new Error("Only the GM applies a card.");
    if (isActiveGM()) return action === "leave" ? onCardQueue(message, leaveNow) : onCardQueue(message, applyNow);
    await ChatMessage.create({ speaker: { alias: "Elements" }, whisper: gmIds(), content: `<p class="pf2e-elements-request">${action === "leave" ? "Leave" : "Apply"} requested.</p>`, flags: { [MODULE_ID]: { cardRequest: { action, messageId: message.id } } } });
    ui.notifications.info("Sent to the active GM.");
}
export async function onCardRequest(message) {
    const request = message.flags?.[MODULE_ID]?.cardRequest;
    if (!request || !isActiveGM()) return;
    const card = game.messages.get(request.messageId);
    if (message.author?.isGM && trustedCard(card)) await (request.action === "leave" ? onCardQueue(card, leaveNow) : onCardQueue(card, applyNow));
    await message.delete();
}

// (Every card in the chat log, not only the latest: a burst's two halves stay linked however much is said in between, and after a reload.)
// The other cards of a group, given the same change (the GMs' half of a burst card is claimed with it). Only from inside the group's queue, which
// they share: so written at once, never queued behind the work that calls this.
async function markGroup(group, change, except = null) {
    if (!group) return;
    for (const other of game.messages.contents) {
        const state = cardOf(other);
        if (state?.group === group && other.id !== except) await writeState(other, { ...state, ...change });
    }
}

// Cards waiting to burst an object that has now burst through something else: they say so and do nothing.
export async function retireBursts(scene, tokenId, winner = null) {
    for (const other of game.messages.contents) {
        const state = cardOf(other);
        if (!state || state.sceneId !== scene.id || state.burstToken !== tokenId || state.done || state.claimed || (winner && state.group === winner)) continue;
        await onCardQueue(other, async (card) => {
            const now = cardOf(card);
            if (now.done || now.claimed) return;
            await writeState(card, { ...now, done: true, rejected: true, notes: [...(now.notes ?? []), "It has already burst: this card does nothing."] });
        });
    }
}

// A creature the effect went on to hit directly: off an open card, so it isn't hit twice.
export async function dropTarget(message, tokenId) {
    if (!message.isOwner) return;
    await onCardQueue(message, async (card) => {
        const state = cardOf(card);
        if (!state?.targets.some((target) => target.id === tokenId && !target.applied)) return;
        await writeState(card, { ...state, targets: state.targets.filter((target) => target.id !== tokenId) });
    });
}

const damageRollClass = () => (CONFIG.Dice?.rolls ?? []).find((roll) => roll?.name === "DamageRoll");

// Add to a state with a value: oil's stacks, frozen's value.
export async function stackState(actor, key, by = 1) {
    const slug = STATE_EFFECTS[key].system.slug;
    const held = actor.itemTypes?.effect?.find((item) => item.slug === slug);
    const max = STATE_EFFECTS[key].system.badge?.max ?? 20;
    if (held) {
        const value = (held.system.badge?.value ?? 1) + by;
        return value < 1 ? held.delete() : held.update({ "system.badge.value": Math.min(max, value) });
    }
    if (by < 1) return null;
    const data = foundry.utils.deepClone(STATE_EFFECTS[key]);
    data.system.badge.value = Math.min(max, by);
    return actor.createEmbeddedDocuments("Item", [data]);
}

async function setState(actor, key, on) {
    const held = actor.itemTypes?.effect?.filter((item) => item.flags?.[MODULE_ID]?.state === STATE_EFFECTS[key].system.slug) ?? [];
    if (on && !held.length) await actor.createEmbeddedDocuments("Item", [foundry.utils.deepClone(STATE_EFFECTS[key])]);
    if (!on && held.length) await actor.deleteEmbeddedDocuments("Item", held.map((item) => item.id));
}

async function addCondition(actor, condition) {
    if (STATE_EFFECTS[condition]) await setState(actor, condition, true);
    else await actor.increaseCondition(condition);
}

// The GM's Leave a surface: its element's surface on those squares that are still bare.
export async function leaveSurface(message) {
    if (!game.user.isGM) throw new Error("Only the GM leaves a surface.");
    return askActiveGM(message, "leave");
}
async function leaveNow(message) {
    const state = trustedCard(message);
    if (!state?.leave?.length) return;
    const scene = game.scenes.get(state.sceneId);
    if (!scene) return;
    const level = state.level ?? undefined;
    const taken = new Set(onTop(surfacesOf(scene, level)).flatMap((surface) => surface.squares));
    const bare = state.leave.filter((key) => !taken.has(key));
    if (bare.length) {
        await paintSquares(scene, bare, state.leaveMaterial, { level });
        if (state.leaveMaterial === "oil") await onOilPainted(scene, bare, level ?? null);
    }
    await writeState(message, { ...state, leave: [] });
}

// Frozen's way out: the creature or an adjacent ally spends an Interact, and its owner or the GM presses this.
const THAW = 4;
async function postThaw(token) {
    await ChatMessage.create({ speaker: { alias: "Elements" }, ...(isHidden(token) ? { whisper: gmIds() } : {}), content: `<div class="pf2e-elements-card"><p>${escapeHTML(token.name)} is Frozen. An Interact from it or an adjacent ally breaks off some of the ice.</p><button type="button" data-elements-thaw="${token.uuid}"><i class="fa-solid fa-icicles"></i> Interact: Frozen \u2212${THAW}</button></div>`, flags: { [MODULE_ID]: { thaw: token.uuid } } });
}

export function bindThaw(message, html) {
    const uuid = message.flags?.[MODULE_ID]?.thaw;
    if (!uuid) return;
    const button = html.querySelector("[data-elements-thaw]");
    if (!button) return;
    const token = fromUuidSync(uuid);
    const actor = token?.actor;
    if (!actor) return button.remove();
    button.addEventListener("click", async (event) => {
        event.preventDefault();
        if (actor.isOwner) return stackState(actor, "frozen", -THAW);
        // (An adjacent ally's player can't change it, so the GM's client does, on the request's message.)
        const ally = alliesBeside(token, game.user)[0];
        if (!ally) return ui.notifications.warn("One of your creatures needs to be next to it.");
        await ChatMessage.create({ speaker: { alias: "Elements" }, content: `<div class="pf2e-elements-card"><p>${escapeHTML(ally.name)} breaks some of the ice off ${escapeHTML(token.name)}.</p></div>`, flags: { [MODULE_ID]: { thawRequest: uuid } } });
    });
}

// (On the same floor, within reach of it: not through a ceiling, and not from 30 feet up.)
const alliesBeside = (token, user) => {
    const scene = token.parent;
    const frozen = creatureOf(token);
    return [...scene.tokens].filter((other) => {
        if (other.id === token.id || !other.actor?.testUserPermission?.(user, "OWNER") || levelOf(scene, other) !== levelOf(scene, token)) return false;
        const ally = creatureOf(other);
        return Math.abs((ally.elevation ?? 0) - (frozen.elevation ?? 0)) <= 5 && nextTo(ally.squares, frozen.squares);
    });
};

// A player's Interact for an ally: done here, on the active GM's client, if they really have a creature next to it.
export async function onThawRequest(message) {
    const uuid = message.flags?.[MODULE_ID]?.thawRequest;
    if (!uuid || !isActiveGM()) return;
    const token = await fromUuid(uuid).catch(() => null);
    if (token?.actor && message.author && alliesBeside(token, message.author).length) await stackState(token.actor, "frozen", -THAW);
}

// Stuck in the ice: its Escape, against the DC that froze it, as often as it likes.
async function postEscape(token, dc) {
    await ChatMessage.create({ speaker: { alias: "Elements" }, ...(isHidden(token) ? { whisper: gmIds() } : {}), content: `<div class="pf2e-elements-card"><p>${escapeHTML(token.name)} is stuck in the ice, until it Escapes or the ice breaks or melts.</p><button type="button" data-elements-escape><i class="fa-solid fa-person-running"></i> Escape, DC ${dc}</button></div>`, flags: { [MODULE_ID]: { escape: { uuid: token.uuid, dc } } } });
}

export function bindEscape(message, html) {
    const escape = message.flags?.[MODULE_ID]?.escape;
    if (!escape) return;
    const button = html.querySelector("[data-elements-escape]");
    if (!button) return;
    const actor = fromUuidSync(escape.uuid)?.actor;
    if (!actor?.isOwner) return button.remove();
    button.addEventListener("click", async (event) => {
        event.preventDefault();
        const statistic = actor.getStatistic(bestStatistic(actor, ["acrobatics", "athletics"]));
        // (A hidden creature's Escape stays with the GMs, as its prompt does.)
        const secret = isHidden(fromUuidSync(escape.uuid)) || message.whisper?.length ? { messageMode: "gm" } : {};
        const roll = await statistic.roll({ dc: { value: escape.dc, label: "Stuck in the ice DC" }, skipDialog: true, ...secret });
        if ((roll?.degreeOfSuccess ?? roll?.options?.degreeOfSuccess ?? 0) >= 2) await setState(actor, "icebound", false);
    });
}

// The ice under a creature stuck in it broke, melted or was left behind: it's free.
export async function releaseFromIce(scene) {
    if (!isActiveGM() || !scene) return;
    const stuck = [...scene.tokens].filter((token) => token.actor?.itemTypes?.effect?.some((item) => item.slug === ICEBOUND_SLUG));
    if (!stuck.length) return;
    const iceOf = (level) => new Set(surfacesOf(scene, level).filter((surface) => surface.material === "ice").flatMap((surface) => surface.squares));
    for (const token of stuck) {
        const ice = iceOf(levelOf(scene, token));
        if (!creatureOf(token).squares.some((key) => ice.has(key))) await setState(token.actor, "icebound", false);
    }
}

// Ice: the rest of a forced move, away from where it began.
// (A way to go, dx and dy, for the wind: away from the square behind it.)
async function slide(token, push) {
    const forcedMove = coreForcedMove();
    if (!forcedMove) return;
    noteSlide(token);
    const size = token.parent.grid.size;
    const half = (token.width * size) / 2;
    const stored = token._source ?? token;
    const point = push.dx === undefined ? push.from : { x: stored.x + half - push.dx * size, y: stored.y + half - push.dy * size };
    await forcedMove(token, { point, direction: "away", feet: push.feet, reason: push.reason ?? "Ice" });
}

// PF2e's "takes N damage" message for a hidden creature, from a GMs' card: whispered to the GMs too, before it's sent (PF2e only whispers
// it with its secret-damage setting on).
// (Counted: two cards can be applying to the same hidden creature at once.)
const hushed = new Map();
const hush = (id, by) => {
    const count = (hushed.get(id) ?? 0) + by;
    if (count > 0) hushed.set(id, count);
    else hushed.delete(id);
};
export function hushDamage(message) {
    if (message.flags?.pf2e?.context?.type !== "damage-taken" || !hushed.has(message.speaker?.token)) return;
    message.updateSource({ whisper: gmIds() });
}

// The GM's Apply: damage by each degree, conditions, states, then the ground. Creatures yet to roll stay for another press.
export async function applyCard(message) {
    if (!game.user.isGM) throw new Error("Only the GM applies a card.");
    return askActiveGM(message, "apply");
}
async function applyNow(message) {
    const state = trustedCard(message);
    if (!state || state.done) return;
    // (An object's burst: its group claims the object before any damage or paint. A card whose object has burst some other way, through another
    // card, or was moved, does nothing, and nor does its GMs' half.)
    if (state.burstToken && !state.claimed) {
        const claim = claimBurst(game.scenes.get(state.sceneId), state);
        if (!claim.ok) return writeState(message, { ...state, done: true, rejected: true, notes: [...(state.notes ?? []), claim.why] });
        await markGroup(state.group, { claimed: true }, message.id);
        await retireBursts(game.scenes.get(state.sceneId), state.burstToken, state.group);
        state.claimed = true;
    }
    const DamageRoll = damageRollClass();
    const targets = [];
    const stuck = [];
    for (const target of state.targets) {
        if (target.applied || (state.check && !target.degree)) {
            targets.push(target);
            continue;
        }
        const token = await fromUuid(target.tokenUuid).catch(() => null);
        const actor = token?.actor;
        const hushing = Boolean(actor && state.secret);
        if (hushing) hush(token.id, 1);
        if (actor) try {
            const share = (!state.check ? 1 : state.check.basic ? BASIC_SAVE[target.degree] ?? 1 : 1) * (state.doubled?.includes(target.id) ? 2 : 1);
            const formulas = (state.damage ?? []).map((part) => [state.hazard ? hazardAmount(part.amount, state.hazard, actor.attributes ?? {}) : Math.floor(part.amount * share), part.type]).filter(([amount]) => amount > 0).map(([amount, type]) => `${amount}[${type}]`);
            // (The conducted mark: this damage can't set off another conduction.)
            if (formulas.length && DamageRoll) await actor.applyDamage({ damage: await new DamageRoll(formulas.length === 1 ? formulas[0] : `{${formulas.join(",")}}`).evaluate(), token, effectUse: `element:${message.id}:damage`, rollOptions: new Set([CONDUCTED]) });
            const row = state.degrees?.[target.degree ?? "automatic"] ?? {};
            if (row.persistent && DamageRoll) await actor.applyDamage({ damage: await new DamageRoll(`(${row.persistent})[persistent,${state.element}]`).evaluate(), token, effectUse: `element:${message.id}:persistent`, rollOptions: new Set([CONDUCTED]) });
            // (Stuck in the ice comes once the ice is there.)
            if (row.condition === "icebound") stuck.push({ actor, token });
            else if (row.condition) await addCondition(actor, row.condition);
            if (row.stack) {
                await stackState(actor, row.stack.key, row.stack.by);
                if (row.stack.key === "frozen") await postThaw(token);
            }
            // (Back where the move began: its stored place, and no second card for moving.)
            if (row.push) await slide(token, row.push);
            if (row.returnTo) await token.update(row.returnTo, { teleport: true, animate: false, [MODULE_ID]: { forced: true } });
            if (state.putOut) await actor.deleteEmbeddedDocuments("Item", actor.itemTypes.condition.filter((condition) => condition.slug === "persistent-damage" && condition.system?.persistent?.damageType === "fire").map((condition) => condition.id));
            for (const key of state.add ?? []) await setState(actor, key, true);
            for (const key of state.remove ?? []) await setState(actor, key, false);
            if (state.push) await slide(token, state.push);
        } finally {
            if (hushing) hush(token.id, -1);
        }
        targets.push({ ...target, applied: true });
    }
    const scene = game.scenes.get(state.sceneId);
    const level = state.level ?? undefined;
    // (The ground and an object's burst happen on the first Apply only: a later press for a late roll doesn't paint again.)
    // (A card from before groundDone was kept: if anyone on it was applied, its ground was too.)
    const ground = scene && !state.groundDone && !(state.groundDone === undefined && state.targets.some((target) => target.applied));
    let groundSkipped = null;
    if (ground && state.to !== undefined && state.squares?.length) await paintSquares(scene, state.squares, state.to, { level, from: state.material });
    if (ground) {
        // (The ground may have changed since the card: only what's still as it found it changes, and a move goes only to a square that's still free.)
        const { changes, skipped } = freshChanges(scene, state);
        for (const change of changes) await paintSquares(scene, change.keys, change.to, { level, from: change.material, ages: change.ages ?? null });
        if (skipped) await ChatMessage.create({ speaker: { alias: "Elements" }, whisper: gmIds(), content: `<div class="pf2e-elements-card"><p>${escapeHTML(state.title)}: ${escapeHTML(skipped)}</p></div>` });
        // (Suite review 12-20: a move refused at Apply doesn't read "Applied" on the card everyone sees.)
        if (state.move && !changes.length) groundSkipped = "Nothing moved.";
    }
    for (const { actor, token } of stuck) {
        await setState(actor, "icebound", true);
        await postEscape(token, state.check?.dc);
    }
    if (ground && state.burst) await finishBurst(scene, state);
    if (ground) await markGroup(state.group, { groundDone: true }, message.id);
    await writeState(message, { ...state, targets, groundDone: state.groundDone || Boolean(scene), done: targets.every((target) => target.applied), ...(groundSkipped ? { groundSkipped } : {}) });
}
