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
    const scene = { id: "scene", grid: { size: 100, distance: 5 }, levels, regions: collection(), tokens: collection(), lights: collection(), walls: collection(), flags: {}, dimensions: { sceneRect: { x: 0, y: 0, width: size * 100, height: size * 100 }, width: size * 100, height: size * 100 }, update: async () => {} };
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
            const message = { id: `m${++ids}`, ...data, flags: structuredClone(data.flags ?? {}), isOwner: true };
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
                else setPath(region, key, value);
            }
        },
        delete: async () => {
            scene.regions.splice(scene.regions.indexOf(region), 1);
        },
        testPoint: ({ x, y }) => region.shapes.some((shape) => x >= shape.x && x < shape.x + shape.width && y >= shape.y && y < shape.y + shape.height)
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
    assert.deepEqual(M.cardOf(whispered).squares, [], "the ground is on the public card, once");
    assert.deepEqual(M.cardOf(shown).squares, ["1,1"]);
    // (Only hidden creatures: one card, the GMs'.)
    await M.postPlan({ key: "blast", title: `The oil on ${secret.name} goes up`, targets: [secret.id], damage: [{ amount: 3, type: "fire" }] }, scene, { level: "base" });
    assert.equal(cards().length, 3);
    assert.deepEqual(cards()[2].whisper, ["gm"]);
});

const save = (card, target, outcome = "success") => M.onRollMessage({ flags: { pf2e: { context: { identifier: `${MOD}:${card.id}:${target}`, outcome } } }, rolls: [{ total: 23 }] });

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
