// Foundry flows with a mock scene of two floors (12-19 review, milestone 1): what happens on one floor stays there, a spell's area only
// offers to burst objects, hidden creatures stay off public cards, a card's saves and Applies queue, and the open sky is worked out once.
// Needs Resolution Core (PF2E_CORE, or the test world's copy); skipped without it.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { existsSync } from "node:fs";
import { homedir } from "node:os";

const CORE = process.env.PF2E_CORE ?? `${homedir()}/foundry-feat-test/Data/modules/pf2e-resolution-core`;
const skip = existsSync(CORE) ? false : "Resolution Core isn't installed here";
if (!skip) register("./helpers/core-resolve.mjs", import.meta.url);

const MOD = "pf2e-automatic-element-resolution";
const SETTINGS = { conductReach: 30, conductFraction: 0.5, hazardCategory: "level", waterRounds: 10, steamRounds: 2, burningRounds: 3, spreadDC: 11, askTrails: false, showManMade: false, matchups: false, rainPuddles: 3, cloudRounds: 3, offerSurfaces: true, surfaceDC: 0 };
const collection = (items = []) => {
    const list = [...items];
    list.get = (id) => list.find((item) => item.id === id);
    list.has = (id) => list.some((item) => item.id === id);
    Object.defineProperty(list, "size", { get: () => list.length });
    Object.defineProperty(list, "contents", { get: () => [...list] });
    return list;
};
const setPath = (target, path, value) => {
    const keys = path.split(".");
    let at = target;
    for (const key of keys.slice(0, -1)) at = at[key] ??= {};
    at[keys.at(-1)] = value;
};

// A fresh world: a scene with a ground floor (0-15 ft) and an upstairs (15-30 ft), the GM looking at the ground floor.
let ids = 0;
function world({ size = 10 } = {}) {
    const messages = [];
    const levels = new Map([["base", { id: "base", name: "Ground", elevation: { bottom: 0, top: 15 } }], ["roof", { id: "roof", name: "Upstairs", elevation: { bottom: 15, top: 30 } }]]);
    Object.defineProperty(levels, "contents", { get: () => [...levels.values()] });
    // (A fresh id each time: the module keeps per-scene state, such as object claims and the sky.)
    const scene = { id: `scene${++ids}`, grid: { size: 100, distance: 5 }, levels, regions: collection(), tokens: collection(), lights: collection(), walls: collection(), flags: {}, dimensions: { sceneRect: { x: 0, y: 0, width: size * 100, height: size * 100 }, width: size * 100, height: size * 100 }, update: async () => {} };
    scene.setFlag = async (scope, key, value) => { scene.flags[scope] ??= {}; scene.flags[scope][key] = structuredClone(value); };
    scene.unsetFlag = async (scope, key) => { delete scene.flags[scope]?.[key]; };
    scene.createEmbeddedDocuments = async (type, data) => (type === "Region" ? data.map((entry) => makeRegion(scene, entry)) : []);
    scene.deleteEmbeddedDocuments = async () => [];
    globalThis.canvas = { scene, level: levels.get("base") };
    globalThis.game = {
        users: Object.assign([{ id: "gm", isGM: true }, { id: "player", isGM: false }], { activeGM: { isSelf: true } }),
        user: { id: "gm", isGM: true },
        settings: { get: (_, key) => SETTINGS[key] },
        actors: [], folders: [], modules: { get: () => null }, socket: null,
        scenes: { get: () => scene, viewed: scene },
        messages: { get contents() { return messages; }, get: (id) => messages.find((message) => message.id === id) }
    };
    game.users.get = (id) => game.users.find((user) => user.id === id);
    globalThis.ChatMessage = {
        create: async (data) => {
            const message = { id: `m${++ids}`, ...data, flags: structuredClone(data.flags ?? {}), isOwner: true, author: game.user };
            message.delete = async () => { messages.splice(messages.indexOf(message), 1); };
            // (An update lands a moment later, as on a server.)
            message.update = async (patch) => {
                await new Promise((resolve) => setTimeout(resolve, 1));
                for (const [key, value] of Object.entries(patch)) setPath(message, key, structuredClone(value));
            };
            messages.push(message);
            return message;
        },
        deleteDocuments: async () => []
    };
    globalThis.fromUuid = async (uuid) => scene.tokens.find((token) => token.uuid === uuid) ?? scene.tokens.find((token) => token.actor.uuid === uuid)?.actor ?? null;
    globalThis.fromUuidSync = (uuid) => scene.tokens.find((token) => token.uuid === uuid) ?? null;
    return { scene, messages, cards: () => messages.filter((message) => message.flags?.[MOD]?.card) };
}

function makeRegion(scene, data) {
    const region = {
        id: `r${++ids}`, parent: scene, name: data.name, color: data.color, visibility: data.visibility,
        flags: structuredClone(data.flags ?? {}), shapes: (data.shapes ?? []).map((shape) => ({ ...shape })), levels: new Set(data.levels ?? []),
        elevation: data.elevation ?? {}, behaviors: collection(),
        createEmbeddedDocuments: async () => [],
        update: async (patch) => {
            for (const [key, value] of Object.entries(patch)) {
                if (key === "shapes") region.shapes = value.map((shape) => ({ ...shape }));
                else if (key === "levels") region.levels = new Set(value);
                else setPath(region, key, value);
            }
        },
        toObject: () => ({ _id: region.id, name: region.name, color: region.color, visibility: region.visibility, flags: structuredClone(region.flags), shapes: region.shapes.map((shape) => ({ ...shape })), levels: [...region.levels], elevation: { ...region.elevation } }),
        delete: async () => {
            scene.regions.splice(scene.regions.indexOf(region), 1);
        },
        testPoint: ({ x, y }) => {
            const inside = (shape) => x >= shape.x && x < shape.x + shape.width && y >= shape.y && y < shape.y + shape.height;
            return region.shapes.some((shape) => !shape.hole && inside(shape)) && !region.shapes.some((shape) => shape.hole && inside(shape));
        }
    };
    region.uuid = `Scene.scene.Region.${region.id}`;
    scene.regions.push(region);
    return region;
}

function addToken(scene, id, level, { x = 1, y = 1, hidden = false, object = null } = {}) {
    const actor = {
        uuid: `Actor.${id}`, name: id, level: 5, type: object ? "hazard" : "npc", isOwner: true, hasPlayerOwner: false, hits: 0,
        flags: object ? { [MOD]: { object } } : {}, itemTypes: { effect: [], condition: [] }, items: new Map(), attributes: {},
        isOfType: (type) => type === "creature" && !object,
        applyDamage: async () => { actor.hits++; },
        createEmbeddedDocuments: async () => [], deleteEmbeddedDocuments: async () => [], increaseCondition: async () => {}
    };
    const token = { id, uuid: `Scene.scene.Token.${id}`, parent: scene, level, x: x * 100, y: y * 100, elevation: level === "roof" ? 15 : 0, width: 1, height: 1, name: id, hidden, actor };
    token.delete = async () => { scene.tokens.splice(scene.tokens.indexOf(token), 1); };
    actor.getActiveTokens = () => [token];
    scene.tokens.push(token);
    return token;
}

let M;
test.before(async () => {
    if (skip) return;
    globalThis.CONST = { REGION_VISIBILITY: { GAMEMASTER: 0, ALWAYS: 2 }, DICE_ROLL_MODES: { PRIVATE: "gmroll" }, TOKEN_DISPOSITIONS: { NEUTRAL: 0 } };
    globalThis.Roll = class { constructor(formula) { this.formula = formula; } async evaluate() { return { total: 7 }; } };
    globalThis.CONFIG = { Dice: { rolls: [class DamageRoll { constructor(formula) { this.formula = formula; } async evaluate() { return this; } }], randomUniform: () => 0.5 }, RegionBehavior: { typeLabels: {} }, Canvas: { polygonBackends: { move: { testCollision: () => false } } } };
    globalThis.Hooks = { on() {}, once() {}, callAll() {} };
    globalThis.foundry = { utils: { deepClone: structuredClone, getProperty: () => undefined, hasProperty: () => false } };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
    M = {
        ...(await import("../scripts/foundry.js")),
        ...(await import("../scripts/cards.js")),
        ...(await import("../scripts/triggers.js")),
        ...(await import("../scripts/terrain.js")),
        ...(await import("../scripts/objects.js")),
        env: await import("../scripts/environment.js")
    };
});

const fireHit = (target) => ({ id: `fire${++ids}`, isDamageRoll: true, actor: null, item: null, flags: { pf2e: { context: { target: { token: target.uuid }, traits: ["fire"] } } }, rolls: [{ instances: [{ type: "fire", total: 8 }] }] });

test("floors: fire on a creature upstairs lights the grass upstairs, though the GM is looking at the ground floor", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["1,1"], "grass", { level: "roof" });
    const up = addToken(scene, "Up", "roof");
    await M.onDamageMessage(fireHit(up));
    const posted = cards().map((message) => M.cardOf(message));
    assert.ok(posted.some((card) => card.material === "grass"), "a card for the grass");
    assert.deepEqual([...new Set(posted.map((card) => card.level))], ["roof"], "every card is for upstairs");
});

test("floors: the same squares on two floors make two cards, not one", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["1,1"], "grass", { level: "roof" });
    await M.paintSquares(scene, ["1,1"], "grass", { level: "base" });
    const message = fireHit(addToken(scene, "Up", "roof"));
    const down = addToken(scene, "Down", "base");
    await M.onDamageMessage(message);
    message.flags.pf2e.context.target.token = down.uuid;
    await M.onDamageMessage(message);
    const grass = cards().map((each) => M.cardOf(each)).filter((card) => card.material === "grass");
    assert.deepEqual(grass.map((card) => card.level).sort(), ["base", "roof"]);
});

test("floors: burning ground upstairs burns a creature standing on it at the start of its turn, and not one downstairs", { skip }, async () => {
    const { scene, cards } = world();
    const up = addToken(scene, "Up", "roof");
    const down = addToken(scene, "Down", "base");
    await M.paintSquares(scene, ["1,1"], "burning", { level: "roof" });
    const region = scene.regions.find((each) => each.flags[MOD]?.surface === "burning");
    await M.regionEvent(region, null, { name: "tokenTurnStart", data: { token: up } });
    assert.equal(cards().length, 1, "the creature upstairs, at its own floor's height (15 ft is 0 ft up there)");
    assert.equal(M.cardOf(cards()[0]).level, "roof");
    await M.regionEvent(region, null, { name: "tokenTurnStart", data: { token: down } });
    assert.equal(cards().length, 1, "nothing for the creature under it");
    // (A flier 10 ft above the upstairs floor isn't touching it.)
    up.elevation = 25;
    await M.regionEvent(region, null, { name: "tokenTurnStart", data: { token: up } });
    assert.equal(cards().length, 1);
});

test("floors: oil painted upstairs only coats those upstairs", { skip }, async () => {
    const { scene, cards } = world();
    addToken(scene, "Up", "roof");
    addToken(scene, "Down", "base");
    await M.onOilPainted(scene, ["1,1"], "roof");
    assert.deepEqual(cards().map((message) => M.cardOf(message).targets.map((target) => target.id)), [["Up"]]);
});

test("objects: an area upstairs only finds the barrel upstairs, and only offers to burst it until the GM applies", { skip }, async () => {
    const { scene, cards } = world();
    addToken(scene, "BarrelUp", "roof", { object: "fire-barrel" });
    addToken(scene, "BarrelDown", "base", { object: "fire-barrel" });
    assert.deepEqual(M.objectsIn(scene, ["1,1"], "roof").map(({ token }) => token.id), ["BarrelUp"]);
    await M.onRegionCreated({ id: "spell", parent: scene, levels: new Set(["roof"]), bounds: { x: 100, y: 100, right: 200, bottom: 200 }, testPoint: () => true, flags: { pf2e: { areaShape: "burst", origin: { traits: ["fire"], name: "Fireball" } } } });
    assert.deepEqual(scene.tokens.map((token) => token.id).sort(), ["BarrelDown", "BarrelUp"], "nothing gone yet: the player may still move the area");
    const burst = cards().find((message) => M.cardOf(message).burst);
    assert.ok(burst, "a card to confirm the burst");
    assert.equal(M.cardOf(burst).burst.tokenId, "BarrelUp");
    assert.equal(cards().filter((message) => M.cardOf(message).burst).length, 1, "no card for the barrel downstairs");
    await M.applyCard(burst);
    assert.deepEqual(scene.tokens.map((token) => token.id), ["BarrelDown"], "Apply bursts the one upstairs only");
});

test("hidden creatures: never on the card everyone sees; their own card is whispered to the GMs", { skip }, async () => {
    const { scene, cards } = world();
    const secret = addToken(scene, "Secret", "base", { hidden: true });
    const seen = addToken(scene, "Seen", "base");
    await M.postPlan({ key: "blast", title: "Blast", targets: [secret.id, seen.id], check: { statistic: "reflex", dc: 20, basic: true }, damage: [{ amount: 6, type: "fire" }], squares: ["1,1"], to: "burning", penalties: { Secret: { label: "x", value: -1 } } }, scene, { level: "base" });
    const [shown, whispered] = cards();
    assert.ok(!JSON.stringify(shown).includes("Secret"), "not in the public card's text or flags");
    assert.ok(!shown.whisper?.length, "the public card is public");
    assert.deepEqual(whispered.whisper, ["gm"]);
    assert.deepEqual(M.cardOf(whispered).targets.map((target) => target.id), ["Secret"]);
    assert.deepEqual(M.cardOf(whispered).squares, ["1,1"], "both halves carry the ground; whichever is applied first paints it (review m1b)");
    assert.equal(M.cardOf(whispered).group, M.cardOf(shown).group);
    assert.deepEqual(M.cardOf(shown).squares, ["1,1"]);
    // (Only hidden creatures: one card, the GMs'.)
    await M.postPlan({ key: "blast", title: `The oil on ${secret.name} goes up`, targets: [secret.id], damage: [{ amount: 3, type: "fire" }] }, scene, { level: "base" });
    assert.equal(cards().length, 3);
    assert.deepEqual(cards()[2].whisper, ["gm"]);
});

const save = (card, target, outcome = "success") => M.onRollMessage({ author: game.user, flags: { pf2e: { context: { type: "saving-throw", identifier: `${MOD}:${card.id}:${target}`, outcome } } }, rolls: [{ total: 23 }] });

test("a card's queue: two saves at once both count, and two presses of Apply apply once", { skip }, async () => {
    const { scene } = world();
    const a = addToken(scene, "A", "base");
    const b = addToken(scene, "B", "base");
    const card = await M.postPlan({ key: "blast", title: "Blast", targets: ["A", "B"], check: { statistic: "reflex", dc: 20, basic: true }, damage: [{ amount: 6, type: "fire" }] }, scene, { level: "base" });
    await Promise.all([save(card, "A"), save(card, "B", "failure")]);
    assert.deepEqual(M.cardOf(card).targets.map((target) => target.degree), ["success", "failure"]);
    await Promise.all([M.applyCard(card), M.applyCard(card)]);
    assert.deepEqual([a.actor.hits, b.actor.hits], [1, 1]);
    assert.equal(M.cardOf(card).done, true);
    assert.match(card.content, /Applied\./);
});

test("a card's queue: a roll that arrives during Apply waits, then counts; the ground is painted on the first Apply only", { skip }, async () => {
    const { scene } = world();
    const a = addToken(scene, "A", "base");
    const b = addToken(scene, "B", "base");
    const card = await M.postPlan({ key: "blast", title: "Blast", targets: ["A", "B"], check: { statistic: "reflex", dc: 20, basic: true }, damage: [{ amount: 6, type: "fire" }], squares: ["3,3"], to: "burning" }, scene, { level: "base" });
    await save(card, "A");
    await Promise.all([M.applyCard(card), save(card, "B", "failure")]);
    assert.equal(a.actor.hits, 1);
    assert.equal(M.cardOf(card).targets.find((target) => target.id === "B").degree, "failure", "B's roll wasn't lost");
    assert.match(card.content, /Applied to 1 of 2\. B rolled: Apply again\./, "a status a GM can read");
    // (The GM puts the fire out, then applies B's save: the fire doesn't come back.)
    await M.paintSquares(scene, ["3,3"], null, { level: "base" });
    await M.applyCard(card);
    assert.equal(b.actor.hits, 1);
    assert.ok(!M.surfacesOf(scene, "base").some((surface) => surface.material === "burning"), "not painted again");
});

test("the open sky: worked out once, kept until the walls or regions change", { skip }, async () => {
    const { scene } = world({ size: 40 });
    const before = M.env.skyBuilds;
    for (let i = 0; i < 5; i++) M.env.skySquares(scene);
    assert.equal(M.env.skyBuilds - before, 1);
    M.env.forgetSky(scene);
    assert.equal(M.env.skySquares(scene).size, 1600);
    assert.equal(M.env.skyBuilds - before, 2);
});

test("the open sky: a round of heavy rain on a bare map works it out at most once", { skip }, async () => {
    const { scene } = world({ size: 60 });
    M.env.forgetSky();
    scene.flags[M.env.ENVIRONMENT_ID] = { environment: { state: { precipitation: { level: "heavy", kind: "rain" } } } };
    const before = M.env.skyBuilds;
    await M.onCombatUpdate({ scene, previous: { round: 1 } }, { round: 2 }, { direction: 1 });
    assert.ok(M.env.skyBuilds - before <= 1, `built ${M.env.skyBuilds - before} times`);
});

test("hidden creatures: the GM's roll for one is a GM-only roll, and PF2e's \"takes damage\" message for it is whispered", { skip }, async () => {
    const { scene, cards } = world();
    const secret = addToken(scene, "Secret", "base", { hidden: true });
    let asked = null;
    secret.actor.getStatistic = () => ({ roll: async (args) => { asked = args; } });
    // (PF2e creates its damage message from applyDamage; the module's preCreate hook sees it first.)
    let sent = null;
    secret.actor.applyDamage = async () => {
        const message = { flags: { pf2e: { context: { type: "damage-taken" } } }, speaker: { token: secret.id }, updateSource: (change) => { sent = change; } };
        M.hushDamage(message);
        secret.actor.hits++;
    };
    await M.postPlan({ key: "blast", title: "Blast", targets: [secret.id], check: { statistic: "reflex", dc: 20, basic: true }, damage: [{ amount: 6, type: "fire" }] }, scene, { level: "base" });
    const [card] = cards();
    await M.rollTarget(card, "Secret");
    assert.equal(asked.messageMode, "gm");
    await save(card, "Secret", "failure");
    await M.applyCard(card);
    assert.deepEqual(sent, { whisper: ["gm"] });
    // (Damage to a creature on a public card isn't touched.)
    sent = null;
    M.hushDamage({ flags: { pf2e: { context: { type: "damage-taken" } } }, speaker: { token: secret.id }, updateSource: (change) => { sent = change; } });
    assert.equal(sent, null);
});


// Milestone 1 review (Astra, 12-19): one barrel bursts once, legacy paint stays on the other floors, no thawing through a ceiling, overlapping
// hidden damage stays whispered, a second GM goes through the active GM, a hidden Escape roll is the GMs'.
const burstCards = (cards) => cards().filter((message) => M.cardOf(message).burstToken);

test("one barrel, two previews: the first Apply bursts it, the second card does nothing, and late saves still count on the first", { skip }, async () => {
    const { scene, cards } = world();
    const barrel = addToken(scene, "Oil", "roof", { object: "fire-barrel" });
    const hero = addToken(scene, "Hero", "roof", { x: 2 });
    const ally = addToken(scene, "Ally", "roof", { x: 1, y: 2 });
    const offer = () => M.burstObject(barrel, M.objectOfActor(barrel.actor), { confirm: true });
    await offer();
    await offer();
    const [first, second] = burstCards(cards);
    await save(first, "Hero", "failure");
    await M.applyCard(first);
    assert.equal(hero.actor.hits, 1);
    assert.ok(!scene.tokens.has("Oil"), "the barrel is gone");
    assert.equal(M.cardOf(second).rejected, true, "the other preview is retired at once");
    assert.doesNotMatch(first.content, /Nothing has happened yet/, "the winner no longer says it hasn't happened");
    await M.paintSquares(scene, M.cardOf(first).squares, null, { level: "roof" });
    await save(second, "Hero", "failure");
    await M.applyCard(second);
    assert.equal(hero.actor.hits, 1, "no second burst");
    assert.equal(M.surfacesOf(scene, "roof").length, 0, "and no fire back");
    // (The winning card still takes a late save, with the barrel gone.)
    await save(first, "Ally", "success");
    await M.applyCard(first);
    assert.equal(ally.actor.hits, 1);
});

test("one barrel: a preview waiting when the barrel bursts some other way does nothing; a moved barrel's card does nothing", { skip }, async () => {
    const { scene, cards } = world();
    const barrel = addToken(scene, "Oil", "base", { object: "fire-barrel" });
    const hero = addToken(scene, "Hero", "base", { x: 2 });
    await M.burstObject(barrel, M.objectOfActor(barrel.actor), { confirm: true });
    const [preview] = burstCards(cards);
    // (0 Hit Points: it goes at once.)
    await M.burstObject(barrel, M.objectOfActor(barrel.actor));
    assert.equal(M.cardOf(preview).rejected, true);
    const hits = hero.actor.hits;
    await save(preview, "Hero", "failure");
    await M.applyCard(preview);
    assert.equal(hero.actor.hits, hits);
    // (Moved after its card.)
    const other = addToken(scene, "Oil2", "base", { x: 6, object: "fire-barrel" });
    await M.burstObject(other, M.objectOfActor(other.actor), { confirm: true });
    const card = burstCards(cards).at(-1);
    other.x = 800;
    await M.applyCard(card);
    assert.equal(M.cardOf(card).rejected, true);
    assert.ok(scene.tokens.has("Oil2"), "still there");
});

test("one barrel, hidden creatures in reach: a retired preview's GMs' half does nothing either", { skip }, async () => {
    const { scene, cards } = world();
    const barrel = addToken(scene, "Oil", "base", { object: "fire-barrel" });
    const seen = addToken(scene, "Seen", "base", { x: 2 });
    const hidden = addToken(scene, "Lurk", "base", { x: 1, y: 2, hidden: true });
    const offer = () => M.burstObject(barrel, M.objectOfActor(barrel.actor), { confirm: true });
    await offer();
    await offer();
    const [shownA, secretA, shownB, secretB] = burstCards(cards);
    assert.ok(M.cardOf(secretA).secret && M.cardOf(secretB).secret);
    // (The GMs' half of the first group is applied first: it claims the barrel for its group.)
    await save(secretA, "Lurk", "failure");
    await M.applyCard(secretA);
    assert.equal(hidden.actor.hits, 1);
    assert.equal(M.cardOf(shownA).claimed, true, "its public half is claimed with it");
    assert.equal(M.cardOf(shownB).rejected, true);
    assert.equal(M.cardOf(secretB).rejected, true);
    await save(secretB, "Lurk", "failure");
    await M.applyCard(secretB);
    assert.equal(hidden.actor.hits, 1, "no damage from the retired group's GMs' card");
    await save(shownA, "Seen", "failure");
    await M.applyCard(shownA);
    assert.equal(seen.actor.hits, 1);
    assert.ok(!scene.tokens.has("Oil"));
});

test("legacy paint (a region in no level): erasing it on one floor leaves it on the other", { skip }, async () => {
    const { scene } = world();
    makeRegion(scene, { levels: [], shapes: [{ type: "rectangle", x: 100, y: 100, width: 100, height: 100 }, { type: "rectangle", x: 200, y: 100, width: 100, height: 100 }], flags: { [MOD]: { surface: "stone" } } });
    assert.equal(M.surfacesOf(scene, "roof").length, 1);
    await M.paintSquares(scene, ["1,1"], null, { level: "base" });
    assert.deepEqual(M.surfacesOf(scene, "roof").map((surface) => surface.squares), [["1,1", "2,1"]], "upstairs keeps both squares");
    assert.deepEqual(M.surfacesOf(scene, "base").map((surface) => surface.squares), [["2,1"]]);
    assert.ok(scene.regions.every((region) => region.levels.size === 1), "each floor has its own now");
});

test("thaw: an ally downstairs can't break the ice off a creature upstairs; one beside it on its floor can", { skip }, async () => {
    const { scene } = world();
    const frozen = addToken(scene, "Frozen", "roof", { x: 1 });
    let left = null;
    frozen.actor.itemTypes.effect = [{ slug: M.FROZEN_SLUG, system: { badge: { value: 8 } }, update: async (change) => { left = change["system.badge.value"]; }, delete: async () => { left = 0; } }];
    const below = addToken(scene, "Below", "base", { x: 2 });
    below.actor.testUserPermission = () => true;
    await M.onThawRequest({ author: game.users[1], flags: { [MOD]: { thawRequest: frozen.uuid } } });
    assert.equal(left, null, "not through the ceiling");
    const beside = addToken(scene, "Beside", "roof", { x: 2 });
    beside.actor.testUserPermission = () => true;
    await M.onThawRequest({ author: game.users[1], flags: { [MOD]: { thawRequest: frozen.uuid } } });
    assert.equal(left, 4);
});

test("hidden damage: two cards applying to the same hidden creature at once both whisper PF2e's damage message", { skip }, async () => {
    const { scene } = world();
    const hidden = addToken(scene, "Lurk", "base", { hidden: true });
    const plan = { key: "blast", title: "Flame", targets: [hidden.id], damage: [{ amount: 6, type: "fire" }] };
    const a = await M.postPlan(plan, scene, { level: "base" });
    const b = await M.postPlan(plan, scene, { level: "base" });
    let release, started;
    const hold = new Promise((resolve) => { release = resolve; });
    const first = new Promise((resolve) => { started = resolve; });
    const whispered = [];
    let calls = 0;
    hidden.actor.applyDamage = async () => {
        if (!calls++) { started(); await hold; }
        let sent = false;
        M.hushDamage({ speaker: { token: hidden.id }, flags: { pf2e: { context: { type: "damage-taken" } } }, updateSource: (change) => { sent = Boolean(change.whisper?.length); } });
        whispered.push(sent);
    };
    const pending = M.applyCard(a);
    await first;
    await M.applyCard(b);
    release();
    await pending;
    assert.deepEqual(whispered, [true, true]);
});

test("a second GM: Apply from the button or the API becomes a request; only the active GM applies it, and only for a GM's request", { skip }, async () => {
    const { scene, messages } = world();
    const target = addToken(scene, "T", "base");
    const card = await M.postPlan({ key: "blast", title: "Flame", targets: [target.id], damage: [{ amount: 6, type: "fire" }] }, scene, { level: "base" });
    game.users.activeGM = { isSelf: false };
    game.user = { id: "gm2", isGM: true };
    await M.applyCard(card);
    assert.equal(target.actor.hits, 0, "not applied on this client");
    const request = messages.find((message) => message.flags?.[MOD]?.cardRequest);
    assert.deepEqual(request.whisper, ["gm"]);
    // (The active GM's client.)
    game.users.activeGM = { isSelf: true };
    game.user = { id: "gm", isGM: true };
    await M.onCardRequest({ ...request, author: { isGM: true }, delete: request.delete });
    assert.equal(target.actor.hits, 1);
    assert.ok(!messages.includes(request), "the request is removed");
    // (A player's forged request: removed, nothing applied.)
    const card2 = await M.postPlan({ key: "blast", title: "Flame", targets: [target.id], damage: [{ amount: 6, type: "fire" }] }, scene, { level: "base" });
    const forged = await ChatMessage.create({ flags: { [MOD]: { cardRequest: { action: "apply", messageId: card2.id } } } });
    await M.onCardRequest({ ...forged, author: { isGM: false }, delete: forged.delete });
    assert.equal(target.actor.hits, 1);
    assert.ok(!messages.includes(forged));
});

test("a hidden creature stuck in the ice: its Escape roll is the GMs'", { skip }, async () => {
    const { scene } = world();
    const hidden = addToken(scene, "Lurk", "base", { hidden: true });
    let asked = null, clicked = null;
    hidden.actor.getStatistic = () => ({ mod: 10, roll: async (options) => { asked = options; return null; } });
    M.bindEscape({ whisper: ["gm"], flags: { [MOD]: { escape: { uuid: hidden.uuid, dc: 20 } } } }, { querySelector: () => ({ addEventListener: (_, fn) => { clicked = fn; } }) });
    await clicked({ preventDefault() {} });
    assert.equal(asked.messageMode, "gm");
});

test("rain by floor (review 12-19): only the top floor is under the sky; a roof on the ground floor doesn't shelter upstairs; off view with walls, nobody changes", { skip }, async () => {
    const { scene } = world();
    scene.flags[M.env.ENVIRONMENT_ID] = { environment: { state: { precipitation: { level: "heavy", kind: "rain" } } } };
    const wet = [];
    const down = addToken(scene, "Down", "base", { x: 2, y: 2 });
    const up = addToken(scene, "Up", "roof", { x: 2, y: 2 });
    for (const token of [down, up]) token.actor.createEmbeddedDocuments = async () => { wet.push(token.id); return []; };
    const roof = makeRegion(scene, { levels: ["base"], shapes: [{ type: "rectangle", x: 0, y: 0, width: 1000, height: 1000 }] });
    roof.behaviors = [{ type: "suppressWeather", disabled: false }];
    M.env.forgetSky();
    await M.env.syncRain(scene);
    assert.deepEqual(wet, ["Up"], "the creature downstairs has a floor above it; the one upstairs isn't sheltered by the ground floor's roof");
    // (Another scene viewed, with walls: the sky isn't known, so nothing changes.)
    wet.length = 0;
    M.env.forgetSky();
    const other = { id: "elsewhere" };
    globalThis.canvas.scene = other;
    scene.walls.push({ id: "w" });
    up.actor.itemTypes.effect = [];
    await M.env.syncRain(scene);
    assert.deepEqual(wet, []);
    globalThis.canvas.scene = scene;
});

// Milestone 1 round 2 review (Astra, 12-19): a burst with visible and hidden creatures in reach, in either order and at once; cancelled cards;
// legacy Light keeps its lights on each floor.
async function mixedBurst(name) {
    const { scene, cards } = world();
    const barrel = addToken(scene, name, "base", { object: "fire-barrel" });
    const hero = addToken(scene, "Hero", "base", { x: 2 });
    const hidden = addToken(scene, "Secret", "base", { y: 2, hidden: true });
    const offer = () => M.burstObject(barrel, M.objectOfActor(barrel.actor), { confirm: true });
    await offer();
    const [visible, secret] = cards();
    return { scene, cards, barrel, hero, hidden, visible, secret, offer };
}

test("mixed burst, GMs' half first: it bursts the barrel and paints once; the public half then only does its creatures", { skip }, async () => {
    const b = await mixedBurst("B");
    await save(b.secret, "Secret", "failure");
    await M.applyCard(b.secret);
    assert.equal(b.hidden.actor.hits, 1);
    assert.ok(!b.scene.tokens.has("B"), "the barrel is gone");
    const painted = M.surfacesOf(b.scene, "base").map((surface) => surface.squares.length);
    assert.ok(painted.length, "the ground changed");
    assert.equal(M.cardOf(b.visible).groundDone, true);
    // (The fire is put out; the public half's late save doesn't bring it back.)
    await M.paintSquares(b.scene, M.cardOf(b.visible).squares, null, { level: "base" });
    await save(b.visible, "Hero", "failure");
    await M.applyCard(b.visible);
    assert.equal(b.hero.actor.hits, 1);
    assert.equal(M.surfacesOf(b.scene, "base").length, 0);
});

test("mixed burst, public half first: the same, the other way round", { skip }, async () => {
    const b = await mixedBurst("C");
    await save(b.visible, "Hero", "failure");
    await M.applyCard(b.visible);
    assert.ok(!b.scene.tokens.has("C"));
    await M.paintSquares(b.scene, M.cardOf(b.visible).squares, null, { level: "base" });
    await save(b.secret, "Secret", "failure");
    await M.applyCard(b.secret);
    assert.equal(b.hidden.actor.hits, 1);
    assert.equal(M.surfacesOf(b.scene, "base").length, 0, "not painted again");
});

test("mixed burst, both halves at once (button and API, or two GMs): both settle, one hit each, one burst", { skip }, async () => {
    const b = await mixedBurst("D");
    await save(b.visible, "Hero", "failure");
    await save(b.secret, "Secret", "failure");
    let deletes = 0;
    const del = b.barrel.delete;
    b.barrel.delete = async () => { deletes++; return del(); };
    const both = Promise.all([M.applyCard(b.visible), M.applyCard(b.secret), M.applyCard(b.visible), M.applyCard(b.secret)]).then(() => "settled");
    assert.equal(await Promise.race([both, new Promise((resolve) => setTimeout(() => resolve("timeout"), 1000))]), "settled");
    assert.equal(b.hero.actor.hits, 1);
    assert.equal(b.hidden.actor.hits, 1);
    assert.equal(deletes, 1);
});

test("mixed burst: a 0 Hit Points burst before either Apply cancels both halves; they say so and nothing else", { skip }, async () => {
    const b = await mixedBurst("E");
    await M.burstObject(b.barrel, M.objectOfActor(b.barrel.actor));
    for (const card of [b.visible, b.secret]) {
        assert.equal(M.cardOf(card).rejected, true);
        assert.match(card.content, /Cancelled: The oil barrel bursts/);
        assert.doesNotMatch(card.content, /Applied|Damage:|becomes|data-elements-action/);
    }
    await save(b.secret, "Secret", "failure");
    await M.applyCard(b.secret);
    assert.equal(b.hidden.actor.hits, 0, "the cancelled card hits nobody (the at-once burst has cards of its own)");
    assert.equal(b.cards().filter((card) => !M.cardOf(card).rejected).length, 2, "the at-once burst's public and GMs' cards");
});

test("legacy Light split per floor: each floor keeps its lights, on its own floor", { skip }, async () => {
    const { scene } = world();
    const { syncLights } = await import("../scripts/lighting.js");
    const create = scene.createEmbeddedDocuments;
    scene.createEmbeddedDocuments = async (type, data) => {
        if (type !== "AmbientLight") return create(type, data);
        for (const light of data) scene.lights.push({ ...light, id: `l${++ids}` });
        return data;
    };
    scene.deleteEmbeddedDocuments = async (type, list) => {
        if (type === "AmbientLight") for (const id of list) scene.lights.splice(scene.lights.findIndex((light) => light.id === id), 1);
    };
    const light = makeRegion(scene, { levels: [], shapes: [1, 2].map((x) => ({ type: "rectangle", x: x * 100, y: 100, width: 100, height: 100 })), flags: { [MOD]: { surface: "light" } } });
    await syncLights(light);
    await M.paintSquares(scene, ["1,1"], null, { level: "base" });
    const lights = scene.lights.map((each) => [each.flags[MOD].square, [...each.levels].join(","), each.elevation]).sort();
    assert.deepEqual(lights, [["1,1", "roof", 15], ["2,1", "base", 0], ["2,1", "roof", 15]]);
});

test("spell areas (review 12-19, finding 9): an inline area with only the item still resolves from the item's traits; a bare shape does nothing", { skip }, async () => {
    const { scene, cards } = world();
    addToken(scene, "Barrel", "base", { object: "fire-barrel" });
    const item = { uuid: "Item.fireball", name: "Fireball", slug: "fireball", system: { traits: { value: ["fire", "evocation"] } }, actor: null };
    const lookup = globalThis.fromUuid;
    globalThis.fromUuid = async (uuid) => (uuid === item.uuid ? item : lookup(uuid));
    const area = (id, origin) => ({ id, parent: scene, levels: new Set(["base"]), bounds: { x: 100, y: 100, right: 200, bottom: 200 }, testPoint: () => true, flags: { pf2e: { areaShape: "burst", ...(origin ? { origin } : {}) } } });
    await M.onRegionCreated(area("bare", null));
    assert.equal(cards().length, 0, "a shape alone: nothing");
    await M.onRegionCreated(area("inline", { uuid: item.uuid }));
    assert.ok(cards().some((message) => M.cardOf(message).burstToken === "Barrel"), "the item's fire trait finds the barrel");
    globalThis.fromUuid = lookup;
});

test("the sky is tested against the top floor's walls, whichever floor is in view (review m2)", { skip }, async () => {
    const { scene } = world();
    scene.walls.push({ id: "w" });
    const seen = new Set();
    const test0 = CONFIG.Canvas.polygonBackends.move.testCollision;
    CONFIG.Canvas.polygonBackends.move.testCollision = (a, b, config) => { seen.add(config.level?.id ?? "none"); return false; };
    M.env.forgetSky();
    M.env.skySquares(scene);
    CONFIG.Canvas.polygonBackends.move.testCollision = test0;
    assert.deepEqual([...seen], ["roof"]);
});

test("a mixed burst stays linked past 60 chat messages: the late half doesn't paint again (review m2)", { skip }, async () => {
    const b = await mixedBurst("F");
    for (let i = 0; i < 70; i++) await ChatMessage.create({ content: `chatter ${i}` });
    await save(b.secret, "Secret", "failure");
    await M.applyCard(b.secret);
    assert.equal(M.cardOf(b.visible).groundDone, true);
    await M.paintSquares(b.scene, M.cardOf(b.visible).squares, null, { level: "base" });
    await save(b.visible, "Hero", "failure");
    await M.applyCard(b.visible);
    assert.equal(b.hero.actor.hits, 1);
    assert.equal(M.surfacesOf(b.scene, "base").length, 0);
});

test("a token moving between floors counts on its new floor at once (Foundry 14's prepared level lags behind its stored one)", { skip }, async () => {
    const { scene } = world();
    const token = addToken(scene, "Mover", "base");
    token._source = { x: token.x, y: token.y, elevation: 15, level: "roof" };
    assert.equal(M.levelOf(scene, token), "roof");
});

test("rain Wet after quick moves ends as the last place calls for, both ways, and Wet from elsewhere stays (review m3)", { skip }, async () => {
    const { scene } = world();
    scene.flags[M.env.ENVIRONMENT_ID] = { environment: { state: { precipitation: { level: "heavy", kind: "rain" } } } };
    const mover = addToken(scene, "Mover", "roof");
    const effects = mover.actor.itemTypes.effect;
    effects.push({ id: "other", slug: "elements-wet", flags: {} });
    let gate = null;
    const waitGate = () => (gate ? gate.promise : null);
    mover.actor.createEmbeddedDocuments = async (_, data) => {
        await waitGate();
        for (const entry of data) effects.push({ id: `e${++ids}`, ...entry });
        return data;
    };
    mover.actor.deleteEmbeddedDocuments = async (_, list) => {
        await waitGate();
        for (const id of list) effects.splice(effects.findIndex((effect) => effect.id === id), 1);
        return list;
    };
    const hold = () => { let release; gate = { promise: new Promise((resolve) => { release = resolve; }) }; return () => { gate = null; release(); }; };
    const rainWet = () => effects.filter((effect) => effect.flags?.[MOD]?.rain).length;
    // (The other Wet makes it count as wet already: take it off for the rain's own to go on.)
    effects.splice(0, 1);
    M.env.forgetSky();
    // Up on the roof, the Wet being added slowly; straight back down meanwhile.
    let release = hold();
    const first = M.env.syncRain(scene);
    await new Promise((resolve) => setTimeout(resolve, 5));
    mover.level = "base";
    const second = M.env.syncRain(scene);
    release();
    await Promise.all([first, second]);
    assert.equal(rainWet(), 0, "downstairs: no rain Wet left");
    // Downstairs with the rain's Wet being taken off slowly; straight back up meanwhile.
    mover.level = "roof";
    await M.env.syncRain(scene);
    assert.equal(rainWet(), 1);
    mover.level = "base";
    release = hold();
    const third = M.env.syncRain(scene);
    await new Promise((resolve) => setTimeout(resolve, 5));
    mover.level = "roof";
    const fourth = M.env.syncRain(scene);
    release();
    await Promise.all([third, fourth]);
    assert.equal(rainWet(), 1, "back on the roof: one rain Wet");
    // Wet from something else isn't the rain's to take off.
    mover.level = "base";
    effects.push({ id: "potion", slug: "elements-wet", flags: {} });
    await M.env.syncRain(scene);
    assert.equal(rainWet(), 0);
    assert.ok(effects.some((effect) => effect.id === "potion"));
});

// Review m4: the brush, Undo, spell areas and the storm's look.
const loadPaint = async () => ({ P: await import("../scripts/paint.js"), U: await import("../scripts/undo.js"), S: await import("../scripts/storms.js") });
const squaresOf = (scene, level, material) => M.surfacesOf(scene, level).filter((surface) => surface.material === material).flatMap((surface) => surface.squares).sort();

test("Undo (review m4 S1): it puts back only its own squares on its floor, refuses once they've changed, and a stroke that changed nothing leaves none", { skip }, async () => {
    const { scene } = world();
    const { P, U } = await loadPaint();
    P.setMode("paint");
    P.pick("grass");
    await P.applyBrush(["1,1", "2,1"], { level: "roof" });
    // (A card, meanwhile, freezes ice downstairs, and in the same region kind on the roof elsewhere.)
    await M.paintSquares(scene, ["1,1"], "ice", { level: "base" });
    await M.paintSquares(scene, ["5,5"], "grass", { level: "roof" });
    const done = await U.undo(scene);
    assert.equal(done.changed, 2);
    assert.deepEqual(squaresOf(scene, "base", "ice"), ["1,1"], "the ice downstairs stays");
    assert.deepEqual(squaresOf(scene, "roof", "grass"), ["5,5"], "the other grass on the roof stays");
    // Changed since: refused, nothing lost.
    await P.applyBrush(["3,3"], { level: "base" });
    await M.paintSquares(scene, ["3,3"], "water", { level: "base" });
    assert.deepEqual(await U.undo(scene), { refused: true });
    assert.deepEqual(squaresOf(scene, "base", "water"), ["3,3"]);
    // A round's ages count as a change.
    await P.applyBrush(["4,4"], { level: "base" });
    const grass = M.surfacesOf(scene, "base").find((surface) => surface.material === "grass");
    await M.writeAges(scene, { [grass.id]: { "4,4": 2 } });
    assert.deepEqual(await U.undo(scene), { refused: true });
    // A no-op erase leaves the earlier stroke's Undo in place.
    await P.applyBrush(["6,6"], { level: "base" });
    P.setMode("erase");
    P.pick("oil");
    await P.applyBrush(["6,6"], { level: "base" });
    P.setMode("paint");
    assert.ok(U.canUndo(scene));
    assert.equal((await U.undo(scene)).changed, 1);
    assert.deepEqual(squaresOf(scene, "base", "grass"), ["4,4"]);
});

test("Erase this surface only takes its own material off the environment's terrain (review m4 spec 2)", { skip }, async () => {
    const { scene } = world();
    const { P, U } = await loadPaint();
    makeRegion(scene, { name: "Ice", levels: ["base"], shapes: [{ type: "rectangle", x: 100, y: 100, width: 200, height: 100 }], flags: { [M.env.ENVIRONMENT_ID]: { terrain: { key: "ice" } } } });
    P.setMode("erase");
    P.pick("oil");
    await P.applyBrush(["1,1"], { level: "base" });
    assert.deepEqual(squaresOf(scene, "base", "ice"), ["1,1", "2,1"], "no hole cut");
    assert.ok(!U.canUndo(scene), "and no Undo for nothing");
    P.pick("ice");
    await P.applyBrush(["1,1"], { level: "base" });
    assert.deepEqual(squaresOf(scene, "base", "ice"), ["2,1"]);
    await U.undo(scene);
    assert.deepEqual(squaresOf(scene, "base", "ice"), ["1,1", "2,1"], "Undo takes the hole out again");
    P.setMode("paint");
});

test("A floor under the environment's terrain (floors review): grass floor painted under its ice keeps the ice whole on top, and Ignite leaves the covered grass alone", { skip }, async () => {
    const { scene } = world();
    const { P } = await loadPaint();
    makeRegion(scene, { name: "Ice", levels: ["base"], shapes: [{ type: "rectangle", x: 100, y: 100, width: 200, height: 100 }], flags: { [M.env.ENVIRONMENT_ID]: { terrain: { key: "ice" } } } });
    P.setMode("paint");
    P.pick("grassfloor");
    await P.applyBrush(["1,1", "3,1"], { level: "base" });
    assert.deepEqual(squaresOf(scene, "base", "ice"), ["1,1", "2,1"], "the ice still covers both squares");
    assert.deepEqual(squaresOf(scene, "base", "grassfloor"), ["1,1", "3,1"]);
    P.setMode("ignite");
    await P.applyBrush(["1,1", "3,1"], { level: "base" });
    assert.deepEqual(squaresOf(scene, "base", "burning"), ["3,1"], "only the bare grass floor catches");
    P.setMode("paint");
});

test("A stroke keeps the brush it began with (review m4 S4): switching to Acid while Water is being written changes nothing", { skip }, async () => {
    const { scene } = world();
    const { P } = await loadPaint();
    await M.paintSquares(scene, ["1,1"], "burning", { level: "base" });
    P.setMode("paint");
    P.pick("water");
    const stroke = P.applyBrush(["1,1", "2,1"], { level: "base" });
    P.pick("acid");
    await stroke;
    assert.deepEqual(squaresOf(scene, "base", "acid"), []);
    assert.deepEqual(squaresOf(scene, "base", "water"), ["1,1", "2,1"], "water puts the fire out and lies there too");
    assert.deepEqual(squaresOf(scene, "base", "burning"), []);
});

const area = (scene, { name, levels, keys }) => {
    const region = makeRegion(scene, { name, levels, flags: { pf2e: { areaShape: "burst", origin: { name } } } });
    region.cover = keys;
    region.getCoverage = () => ({ covered: region.cover.map((key) => { const [j, i] = key.split(",").map(Number); return { i, j }; }) });
    return region;
};

test("Spell areas (review m4 S2, S3): two placed together are both kept, and one moved to another floor is kept on that floor", { skip }, async () => {
    const { scene } = world();
    const setFlag = scene.setFlag;
    scene.setFlag = async (...args) => { await new Promise((resolve) => setTimeout(resolve, 4)); return setFlag(...args); };
    await M.onRegionCreated(area(scene, { name: "First", levels: ["base"], keys: ["0,0"] }));
    const second = area(scene, { name: "Second", levels: ["roof"], keys: ["1,1"] });
    await Promise.all([M.onRegionCreated(second), M.onRegionCreated(area(scene, { name: "Third", levels: ["base"], keys: ["2,2"] }))]);
    assert.deepEqual(M.footprintsOf(scene).map((each) => each.name).sort(), ["First", "Second", "Third"]);
    // Moved downstairs and over: its new floor and squares together.
    second.levels = new Set(["base"]);
    second.cover = ["2,1"];
    await M.onAreaMoved(second, { levels: ["base"], shapes: [] });
    const moved = M.footprintsOf(scene).find((each) => each.name === "Second");
    assert.deepEqual([moved.level, moved.keys], ["base", ["2,1"]]);
    // On two floors at once: nobody can say which, so it's dropped.
    second.levels = new Set(["base", "roof"]);
    await M.onAreaMoved(second, { levels: ["base", "roof"] });
    assert.ok(!M.footprintsOf(scene).some((each) => each.name === "Second"));
});

test("Hurricane's look after the environment module lets go (review m4 spec 4): both orders end on the scene's own look", { skip }, async () => {
    const { scene } = world();
    const { S } = await loadPaint();
    const ENV = M.env.ENVIRONMENT_ID;
    CONFIG.weatherEffects = { fog: {}, rainStorm: {}, snow: {} };
    scene.weather = "fog";
    scene.update = async (change) => {
        for (const [key, value] of Object.entries(change)) {
            if (key.includes("-=")) delete scene.flags[MOD]?.[key.split("-=")[1]];
            else setPath(scene, key, structuredClone(value));
        }
    };
    const environment = { show: async (look) => { scene.flags[ENV] = { visuals: { shown: look, before: scene.weather } }; scene.weather = look; }, release: async () => { const { before } = scene.flags[ENV].visuals; if (scene.weather === scene.flags[ENV].visuals.shown) scene.weather = before; scene.flags[ENV] = { visuals: { shown: null, before: null } }; await S.syncStormLook(scene); } };
    await S.setStorm(scene, { key: "hurricane", count: 2 });
    assert.equal(scene.weather, "rainStorm");
    await environment.show("snow");
    await S.setStorm(scene, null);
    await environment.release();
    assert.equal(scene.weather, "fog", "the hurricane ended under the snow: fog comes back, not its rain");
    assert.equal(scene.flags[MOD]?.look, undefined);
    // The other way round: snow first, the hurricane under it, the snow stops, then the hurricane.
    await environment.show("snow");
    await S.setStorm(scene, { key: "hurricane", count: 2 });
    assert.equal(scene.weather, "snow");
    await environment.release();
    assert.equal(scene.weather, "rainStorm");
    await S.setStorm(scene, null);
    assert.equal(scene.weather, "fog");
});

test("Lightning doesn't pass a wall (wall fix): adjacent water across a closed wall doesn't conduct; round it does, at the detour's cost", { skip }, async () => {
    const { surfacePlans } = await import("../src/reactions.js");
    const water = { material: "water", squares: ["0,0", "1,0", "0,1", "1,1"] };
    const creatures = [{ id: "far", squares: ["1,0"] }];
    const wall = (a, b) => [a, b].sort().join("|") === "0,0|1,0";
    const hit = (blocked, reach) => surfacePlans({ elements: [{ element: "electricity", amount: 20 }], contact: ["0,0"], surfaces: [water], creatures, settings: { conductReach: reach }, blocked }).flatMap((plan) => plan.targets);
    assert.deepEqual(hit(null, 30), ["far"]);
    assert.deepEqual(hit(wall, 30), ["far"], "round the end of the wall: 0,0 → 0,1 → 1,0 is 12.5 ft");
    assert.deepEqual(hit(wall, 10), [], "too far round");
    const sealed = (a, b) => wall(a, b) || [a, b].sort().join("|") === "0,1|1,0" || [a, b].sort().join("|") === "0,0|1,1" || [a, b].sort().join("|") === "0,1|1,1";
    assert.deepEqual(hit(sealed, 30), [], "walled off");
});

// The expansion's Foundry side (Cole 12-19): Treat as, interactive objects, causes and the GMs' distances, and the checks at Apply.
const treatMessage = (target, actor = null) => ({ id: `t${++ids}`, isDamageRoll: true, actor, item: null, flags: { pf2e: { context: { target: { token: target.uuid }, traits: [] } } }, rolls: [{ instances: [{ type: "bludgeoning", total: 6 }] }] });

test("Treat as Force pushes the rubble under the target one square away from the roller, and a creature landing there since stops it at Apply", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["2,1"], "rubble", { level: "base" });
    const roller = addToken(scene, "Roller", "base", { x: 1, y: 1 });
    const target = addToken(scene, "Target", "base", { x: 2, y: 1 });
    await M.treatAs(treatMessage(target, roller.actor), "force");
    const card = cards().find((message) => message.flags[MOD].card.move);
    assert.ok(card, "a card that moves it");
    assert.deepEqual(card.flags[MOD].card.move, { from: "2,1", to: "3,1", material: "rubble" });
    assert.deepEqual(card.flags[MOD].card.causes, ["GM: treated as force"]);
    addToken(scene, "Late", "base", { x: 3, y: 1 });
    await M.applyCard(card);
    assert.deepEqual(squaresOf(scene, "base", "rubble"), ["2,1"], "nothing moved onto the creature");
    assert.ok(game.messages.contents.some((message) => /nothing moved: a creature stands/.test(message.content ?? "")));
    // (Suite review 12-20: the card everyone sees doesn't say Applied when nothing moved.)
    const after = game.messages.contents.find((message) => message.id === card.id) ?? card;
    assert.equal(after.flags[MOD].card.groundSkipped, "Nothing moved.");
    assert.match(M.cardHTML(after.flags[MOD].card), /Nothing moved\./);
    assert.doesNotMatch(M.cardHTML(after.flags[MOD].card), /Applied\./);
});

test("Treat as Force with nowhere free to push (Suite review 12-20): no card, and the GM is told rather than left with silence", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["2,1"], "rubble", { level: "base" });
    const roller = addToken(scene, "Roller", "base", { x: 1, y: 1 });
    const target = addToken(scene, "Target", "base", { x: 2, y: 1 });
    addToken(scene, "Beyond", "base", { x: 3, y: 1 });
    const before = cards().length;
    assert.equal(await M.treatAs(treatMessage(target, roller.actor), "force"), "none");
    assert.equal(cards().length, before);
    await M.paintSquares(scene, ["5,5"], "rubble", { level: "base" });
    const free = addToken(scene, "Free", "base", { x: 5, y: 5 });
    assert.equal(await M.treatAs(treatMessage(free, roller.actor), "force"), true);
});

test("Treat as Time ages only what's still the age it was; a round's card isn't checked that way", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["1,1", "2,1"], "burning", { level: "base", ages: { "1,1": 1, "2,1": 1 } });
    const target = addToken(scene, "Target", "base", { x: 1, y: 1 });
    await M.treatAs(treatMessage(target), "time");
    const card = cards().find((message) => message.flags[MOD].card.key === "age");
    assert.ok(card);
    // (Meanwhile the fire at 1,1 is doused.)
    await M.paintSquares(scene, ["1,1"], null, { from: "burning", level: "base" });
    await M.applyCard(card);
    assert.deepEqual(squaresOf(scene, "base", "burning"), ["2,1"]);
    assert.ok(game.messages.contents.some((message) => /changed since the card/.test(message.content ?? "")));
});

test("interactive objects: the gate clears a thicket and stays; a bell with its partner hidden makes a GMs' card; a lone anchor says so", { skip }, async () => {
    const { scene, cards } = world();
    const { OBJECTS } = await import("../src/objects.js");
    await M.paintSquares(scene, ["2,1"], "thicket", { level: "base" });
    const gate = addToken(scene, "Gate", "base", { x: 1, y: 1, object: "body-gate" });
    await M.burstObject(gate, OBJECTS["body-gate"]);
    const gateCard = cards().find((message) => message.flags[MOD].card.key === "clear-gate");
    assert.ok(gateCard && !gateCard.whisper);
    await M.applyCard(gateCard);
    assert.deepEqual(squaresOf(scene, "base", "plants"), ["2,1"]);
    assert.ok(scene.tokens.get("Gate"), "the gate is still there");
    const bell = addToken(scene, "Bell", "base", { x: 5, y: 5, object: "music-bell" });
    addToken(scene, "Bell2", "base", { x: 8, y: 5, object: "music-bell", hidden: true });
    addToken(scene, "Bell3", "roof", { x: 6, y: 5, object: "music-bell" });
    await M.burstObject(bell, OBJECTS["music-bell"]);
    const bellCard = cards().find((message) => message.flags[MOD].card.key === "resonate");
    assert.deepEqual(bellCard.whisper, ["gm"], "the hidden partner's square stays with the GMs");
    assert.match(bellCard.flags[MOD].card.notes.join(" "), /8,5/, "the nearest on this floor, not the one upstairs");
    const anchor = addToken(scene, "Anchor", "base", { x: 1, y: 7, object: "space-anchor" });
    await M.burstObject(anchor, OBJECTS["space-anchor"]);
    assert.ok(game.messages.contents.some((message) => /no other one on this floor/.test(message.content ?? "")));
});

test("lightning's distances go to the GMs on a note of their own, never on the card; the card names its causes", { skip }, async () => {
    const { scene, cards, messages } = world();
    await M.paintSquares(scene, ["1,1", "2,1", "3,1"], "water", { level: "base" });
    const target = addToken(scene, "Target", "base", { x: 1, y: 1 });
    addToken(scene, "Ally", "base", { x: 3, y: 1 });
    await M.onDamageMessage({ id: `e${++ids}`, isDamageRoll: true, actor: null, item: { system: { traits: { value: ["electricity"] } } }, flags: { pf2e: { context: { target: { token: target.uuid }, traits: [] } } }, rolls: [{ instances: [{ type: "electricity", total: 20 }] }] });
    const card = cards().find((message) => message.flags[MOD].card.conducted);
    assert.equal(card.flags[MOD].card.distances, undefined);
    assert.deepEqual(card.flags[MOD].card.causes, ["electricity damage", "electricity trait"], "the item's own trait counts too");
    const note = messages.find((message) => /GMs only/.test(message.content ?? ""));
    assert.deepEqual(note.whisper, ["gm"]);
    assert.match(note.content, /Ally 10 ft/);
});

test("aiming a space ability at an anchor works it; aiming fire at an oil barrel never bursts it (review: aim routes switches only)", { skip }, async () => {
    const { scene, cards } = world();
    await M.paintSquares(scene, ["2,1"], "steam", { level: "base" });
    addToken(scene, "A1", "base", { x: 1, y: 1, object: "space-anchor" });
    addToken(scene, "A2", "base", { x: 7, y: 1, object: "space-anchor" });
    const barrel = addToken(scene, "Barrel", "base", { x: 4, y: 4, object: "fire-barrel" });
    const items = { "Item.step": { system: { traits: { value: ["space"] }, damage: {} } }, "Item.flame": { system: { traits: { value: ["fire"] }, damage: {} } } };
    const lookup = globalThis.fromUuidSync;
    globalThis.fromUuidSync = (uuid) => items[uuid] ?? lookup(uuid);
    const aim = (uuid) => ({ id: `aim${++ids}`, flags: { pf2e: { origin: { uuid } } }, rolls: [], actor: null, item: null });
    try {
        assert.ok(await M.reactAtSquare(aim("Item.step"), scene, "1,1"));
        assert.ok(cards().some((message) => message.flags[MOD].card.key === "transfer"));
        await M.reactAtSquare(aim("Item.flame"), scene, "4,4");
        assert.ok(scene.tokens.get("Barrel") && !cards().some((message) => message.flags[MOD].card.burst), "no burst from an aim");
    } finally {
        globalThis.fromUuidSync = lookup;
    }
    void barrel;
});

// Re-review 12-22 (Claude): a card a player posted, a roll from someone who can't roll it, "Nothing moved." beside creatures, the tick's words.
test("re-review 12-22: a player-posted card records no roll and applies nothing; a roll by a non-owner or with no roll isn't recorded", { skip }, async () => {
    const { scene } = world();
    const a = addToken(scene, "A", "base");
    a.actor.testUserPermission = (user) => user.id === "owner";
    const plan = { key: "blast", title: "Blast", targets: ["A"], check: { statistic: "reflex", dc: 20, basic: true }, damage: [{ amount: 6, type: "fire" }] };
    const forged = await M.postPlan(plan, scene, { level: "base" });
    forged.author = { id: "p", isGM: false };
    await save(forged, "A", "failure");
    assert.equal(M.cardOf(forged).targets[0].degree, null);
    await M.applyCard(forged);
    assert.equal(a.actor.hits, 0);
    const card = await M.postPlan(plan, scene, { level: "base" });
    const roll = (author, extra = {}) => M.onRollMessage({ author, flags: { pf2e: { context: { type: "saving-throw", identifier: `${MOD}:${card.id}:A`, outcome: "criticalFailure" } } }, rolls: [{ total: 3 }], ...extra });
    await roll({ id: "p", isGM: false });
    await roll(game.user, { rolls: [] });
    assert.equal(M.cardOf(card).targets[0].degree, null);
    await roll({ id: "owner", isGM: false });
    assert.equal(M.cardOf(card).targets[0].degree, "criticalFailure");
});

test("re-review 12-22: a refused move reads 'Nothing moved.' on a card with creatures too; the applied tick has words", () => {
    const html = M.cardHTML({ title: "Gust", done: true, groundSkipped: "Nothing moved.", targets: [{ id: "A", name: "A", applied: true, degree: "failure" }] });
    assert.match(html, /Nothing moved\. Applied to the creatures\./);
    assert.match(html, /pf2e-elements-sr-only">Applied</);
});
