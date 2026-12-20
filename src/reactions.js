// What happens when an element touches a surface or a creature: the reaction table, and the plan for a card. All of it is homebrew; the
// comments name the official text a row leans on. Pure: the Foundry side reads the world into plain data and carries out the plan.

import { SURFACES, bodyFrom, burstSquares, exposedSurfaces, layerOf, movedSquares, onTop, touches } from "./surfaces.js";
import { FLOOR_CONTACTS } from "./floors.js";
import { specialPlans } from "./interactions.js";
import { SURFACE_ELEMENTS, breaksSurface } from "./matchups.js";

export const DEFAULTS = { conductFraction: 0.5, conductReach: 30 };

// A damage roll or an effect's traits, as elements: [{ element, amount }]. Persistent damage doesn't count toward the amount.
const ELEMENT_WORDS = { holy: "holy", time: "time", force: "force", mind: "mind", mental: "mind", body: "body", spirit: "spirit", music: "music", space: "space", electricity: "electricity", fire: "fire", cold: "cold", water: "water", air: "air", earth: "earth", wood: "wood", plant: "wood", metal: "metal", poison: "poison", acid: "acid", sonic: "sonic", light: "light", darkness: "darkness", shadow: "darkness", void: "void", death: "void", vitality: "vitality", healing: "vitality" };
export function elementsFrom({ damage = [], traits = [] } = {}) {
    const amounts = new Map();
    const causes = new Map();
    function record(element, label) {
        if (!causes.has(element)) causes.set(element, new Set());
        causes.get(element).add(label);
    }
    for (const part of damage) {
        const element = ELEMENT_WORDS[part.type];
        if (!element) continue;
        record(element, part.type + " damage");
        amounts.set(element, (amounts.get(element) ?? 0) + (part.persistent ? 0 : Number(part.total) || 0));
    }
    for (const trait of traits) {
        const element = ELEMENT_WORDS[trait];
        if (element) record(element, trait + " trait");
        if (element && !amounts.has(element)) amounts.set(element, 0);
    }
    return [...amounts].map(([element, amount]) => ({ element, amount, causes: [...causes.get(element)] }));
}

// Element on a surface. to: the body becomes this material (null: gone). conduct: halved damage to the others on it. hazard: its own
// damage, from GM Core's environmental table. check: on a save, what each degree adds.
const reactions = [
    { key: "quiet-passage", element: "spirit", surfaces: ["death"], title: "Quiet passage until the next ground update", to: "quiet", notTrail: true },
    { key: "clear-quiet", element: "light", surfaces: ["quiet"], title: "Light cleanses the passage", to: null },
    { key: "restore-quiet", element: "vitality", surfaces: ["quiet"], title: "Life cleanses the passage", to: null },
    { key: "flatten", element: "air", surfaces: ["grass"], title: "Wind flattens the tall grass", to: null },
    { key: "trample", element: "body", surfaces: ["thicket"], title: "Beat a trail through the thicket", to: "plants", notTrail: true },
    { key: "dry-straw", element: "void", surfaces: ["thicket", "grass"], title: "The {surface} withers into dry straw", to: "straw" },
    { key: "freeze-grass", element: "cold", surfaces: ["grass"], title: "Tall grass freezes into brittle shards", to: "shards" },
    { key: "melt-shards", element: "fire", surfaces: ["shards"], title: "The frost shards melt into water", to: "water" },
    // (Nothing official for water. Shocking Grasp and Thunderstrike are hard on metal armor.)
    { key: "conduct", element: "electricity", surfaces: ["water", "metal", "sewage", "metalfurniture", "mud"], title: "Lightning through the {surface}", conduct: true },
    // (Oil, 1 pint: 1d6 fire on a splash. The Oil Explosion hazard: basic Reflex for everyone there.)
    { key: "ignite-oil", element: "fire", surfaces: ["oil"], title: "The oil catches fire", to: "burning", hazard: true, persistentOnFailure: "1d6" },
    { key: "ignite-plants", element: "fire", surfaces: ["plants", "thicket", "grass", "bramble", "flowers", "blighted", "woodfloor", "straw", "woodfurniture"], title: "Fire catches in the {surface}", to: "burning" },
    // (Mist, for the cloud's concealment.)
    { key: "boil", element: "fire", surfaces: ["water"], title: "The water boils into steam", to: "steam" },
    { key: "melt", element: "fire", surfaces: ["ice"], title: "The {surface} melts", to: "water" },
    // (Quench and Sea Surge put out non-magical fires.)
    { key: "douse", element: "water", surfaces: ["burning"], title: "The water puts out the fire", to: "water" },
    { key: "smother", element: "cold", surfaces: ["burning"], title: "The cold puts out the fire", to: null },
    { key: "freeze", element: "cold", surfaces: ["water"], title: "The water freezes", to: "ice", save: { failure: "icebound", criticalFailure: "icebound" } },
    // (Gust of Wind, as written: disperses fog and mist, puts out small non-magical fires. Air moves a cloud away from its source; with no source, it scatters.)
    { key: "drift", element: "air", surfaces: ["steam", "embers", "toxic", "miasma", "frostfog", "dust", "twister"], title: "The wind moves the {surface}", drift: true, to: null },
    { key: "gust", element: "air", surfaces: ["burning"], title: "The wind spreads the fire", fan: true },
    // From the element chart (see matchups.js): what's weak to what, as things that make sense on a battlefield.
    { key: "mud", element: "earth", surfaces: ["water"], title: "The water turns to mud", to: "mud" },
    { key: "bury", element: "earth", surfaces: ["burning"], title: "The earth smothers the fire", to: null },
    { key: "crush", element: "earth", surfaces: ["ice"], title: "The {surface} is crushed to rubble", to: "rubble" },
    { key: "dry-mud", element: "air", surfaces: ["mud"], title: "The wind dries the mud", to: null },
    { key: "drink", element: "wood", surfaces: ["water"], title: "Plants drink up the {surface}", to: "plants" },
    { key: "root", element: "wood", surfaces: ["mud", "rubble", "sand"], title: "Grass takes root in the {surface}", to: "grass" },
    { key: "grow", element: "water", surfaces: ["plants"], title: "The plants grow into a thicket", to: "thicket" },
    { key: "frost-thicket", element: "cold", surfaces: ["thicket"], title: "Frost kills back the thicket", to: "plants" },
    { key: "frost", element: "cold", surfaces: ["plants"], title: "Frost kills the plants", to: null },
    { key: "blight-thicket", element: "poison", surfaces: ["thicket"], title: "Poison kills back the thicket", to: "plants" },
    { key: "blight", element: "poison", surfaces: ["plants"], title: "Poison kills the plants", to: null },
    { key: "shatter", element: "metal", surfaces: ["ice"], title: "The {surface} shatters", to: null },
    { key: "shatter-sound", element: "sonic", surfaces: ["ice"], title: "The {surface} shatters", to: null },
    { key: "corrode", element: "acid", surfaces: ["metal", "metalfurniture"], title: "The acid eats the metal away", to: null },
    { key: "dispel-darkness", element: "light", surfaces: ["darkness", "lowlight"], title: "The light drives out the {surface}", to: null },
    { key: "deepen", element: "darkness", surfaces: ["lowlight"], title: "The dim light deepens into darkness", to: "darkness" },
    { key: "dispel-light", element: "darkness", surfaces: ["light"], title: "The darkness swallows the light", to: null },
    { key: "cleanse", element: "light", surfaces: ["death"], title: "The light cleanses the deathly ground", to: null },
    { key: "restore", element: "vitality", surfaces: ["death"], title: "Life returns to the deathly ground", to: null },
    { key: "wither", element: "void", surfaces: ["life"], title: "The living ground withers", to: null },
    { key: "shade", element: "darkness", surfaces: ["life"], title: "The darkness smothers the living ground", to: null },
    // New ground.
    { key: "fulgurite", element: "electricity", surfaces: ["sand"], title: "The sand fuses into glass", to: "glass" },
    { key: "fuse", element: "fire", surfaces: ["sand"], title: "The sand fuses into glass", to: "glass" },
    { key: "thaw", element: "fire", surfaces: ["snow"], title: "The snow melts", to: "water" },
    { key: "wet-sand", element: "water", surfaces: ["sand"], title: "The sand turns to mud", to: "mud" },
    { key: "scour", element: "air", surfaces: ["sand"], title: "The wind lifts the sand", to: "dust" },
    { key: "smash", element: "earth", surfaces: ["glass"], title: "The glass is ground to sand", to: "sand" },
    { key: "shriek", element: "sonic", surfaces: ["glass"], title: "The glass shatters to nothing", to: null },
    { key: "scatter-glass", element: "air", surfaces: ["glass"], title: "The wind scatters the glass", to: null },
    { key: "bury-glass", element: "wood", surfaces: ["glass"], title: "Roots swallow the glass", to: null },
    { key: "still-acid", element: "void", surfaces: ["acid"], title: "Death stills the acid", to: null },
    { key: "tear-bramble", element: "air", surfaces: ["bramble"], title: "The wind tears the brambles apart", to: null },
    { key: "quench", element: "water", surfaces: ["lava"], title: "The lava cools to rock", to: "rubble" },
    { key: "quench-cold", element: "cold", surfaces: ["lava"], title: "The lava cools to rock", to: "rubble" },
    { key: "dilute", element: "water", surfaces: ["acid"], title: "The water dilutes the acid", to: "water" },
    { key: "tangle", element: "wood", surfaces: ["grass"], title: "The grass knots into brambles", to: "bramble" },
    { key: "bloom", element: "vitality", surfaces: ["plants", "grass", "thicket", "bramble", "mud"], title: "The {surface} bursts into flower", to: "flowers" },
    { key: "spoil-flowers", element: "poison", surfaces: ["flowers"], title: "Poison stops the flowers from healing", to: "blighted" },
    { key: "revive-flowers", element: "vitality", surfaces: ["blighted"], title: "The flowers heal again", to: "flowers" },
    { key: "wilt", element: "poison", surfaces: ["grass", "bramble"], title: "Poison kills the plants", to: null },
    { key: "frost-grass", element: "cold", surfaces: ["flowers", "blighted", "bramble"], title: "Frost kills the plants", to: null },
    { key: "water-grass", element: "water", surfaces: ["grass"], title: "The grass thickens", to: "thicket" },
    // Clouds and air.
    { key: "fan", element: "fire", surfaces: ["gale", "twister"], title: "The {surface} fans into an ember cloud", to: "embers" },
    { key: "freeze-gale", element: "cold", surfaces: ["gale", "twister"], title: "The {surface} freezes into fog", to: "frostfog" },
    { key: "douse-embers", element: "water", surfaces: ["embers"], title: "The water turns the embers to steam", to: "steam" },
    { key: "chill-embers", element: "cold", surfaces: ["embers"], title: "The cold puts out the embers", to: null },
    { key: "chill-steam", element: "cold", surfaces: ["steam"], title: "The steam freezes into fog", to: "frostfog" },
    { key: "melt-fog", element: "fire", surfaces: ["frostfog"], title: "The fog turns to steam", to: "steam" },
    { key: "wash-dust", element: "water", surfaces: ["dust"], title: "The water settles the dust", to: "mud" },
    { key: "explode", element: "fire", surfaces: ["toxic"], title: "The poison cloud explodes", to: "embers", hazard: true },
    { key: "foul-steam", element: "poison", surfaces: ["steam"], title: "The steam turns poisonous", to: "toxic" },
    { key: "clear-death", element: "vitality", surfaces: ["miasma"], title: "Life drives out the death cloud", to: null },
    { key: "burn-death", element: "light", surfaces: ["miasma"], title: "The light burns away the death cloud", to: null },
    { key: "clear-poison", element: "vitality", surfaces: ["toxic"], title: "Life clears the poison cloud", to: null },
    // Man-made ground.
    { key: "scatter-straw", element: "air", surfaces: ["straw"], title: "The wind scatters the straw", to: null },
    { key: "crack-stone", element: "earth", surfaces: ["stone", "stonefurniture"], title: "The {surface} breaks up into rubble", to: "rubble" },
    { key: "crack-stone-sound", element: "sonic", surfaces: ["stone", "stonefurniture"], title: "The {surface} breaks up into rubble", to: "rubble" },
    { key: "eat-stone", element: "acid", surfaces: ["stone", "stonefurniture"], title: "The acid eats the {surface} into rubble", to: "rubble" },
    { key: "boil-sewage", element: "fire", surfaces: ["sewage"], title: "The sewage boils into a poison cloud", to: "toxic" },
    { key: "freeze-sewage", element: "cold", surfaces: ["sewage"], title: "The sewage freezes", to: "ice" },
    { key: "drink-sewage", element: "wood", surfaces: ["sewage"], title: "Plants drink up the sewage", to: "plants" },
    { key: "clean-sewage", element: "vitality", surfaces: ["sewage"], title: "Life cleanses the sewage", to: "water" },
    { key: "quench-coals", element: "water", surfaces: ["coals"], title: "The {surface} cools to rubble", to: "rubble" },
    { key: "chill-coals", element: "cold", surfaces: ["coals"], title: "The {surface} cools to rubble", to: "rubble" },
    { key: "fan-coals", element: "air", surfaces: ["coals"], title: "The wind fans the {surface} into flame", to: "burning" },
    // What makes sense once it's said out loud.
    { key: "spark-oil", element: "electricity", surfaces: ["oil"], title: "A spark lights the oil", to: "burning", hazard: true, persistentOnFailure: "1d6" },
    { key: "spark-cloud", element: "electricity", surfaces: ["toxic"], title: "A spark explodes the poison cloud", to: "embers", hazard: true },
    { key: "flash-dust", element: "fire", surfaces: ["dust"], title: "The dust cloud flashes into flame", to: "burning", hazard: true },
    { key: "wash-oil", element: "water", surfaces: ["oil"], title: "The water washes the oil away", to: null },
    { key: "wither-plants", element: "void", surfaces: ["plants", "flowers", "blighted", "bramble"], title: "The {surface} withers away", to: null },
    { key: "eat-plants", element: "acid", surfaces: ["plants", "grass", "flowers", "blighted", "woodfloor", "woodfurniture"], title: "The acid eats the {surface} away", to: null },
    { key: "soak-up", element: "earth", surfaces: ["oil", "acid"], title: "The earth soaks up the {surface}", to: null },
    { key: "smother-coals", element: "earth", surfaces: ["coals"], title: "The earth smothers the {surface}", to: null },
    { key: "bake-mud", element: "fire", surfaces: ["mud"], title: "The fire bakes the mud dry", to: null },
    { key: "freeze-mud", element: "cold", surfaces: ["mud"], title: "The mud freezes hard into rubble", to: "rubble" },
    { key: "freeze-oil", element: "cold", surfaces: ["oil"], title: "The oil freezes into a slick", to: "ice" },
    { key: "freeze-acid", element: "cold", surfaces: ["acid"], title: "The acid freezes", to: "ice" },
    { key: "foul-water", element: "poison", surfaces: ["water"], title: "The poison fouls the water into sewage", to: "sewage" },
    { key: "clear-snow", element: "air", surfaces: ["snow"], title: "The wind blows the snow away", to: null },
    // Sow and harvest: a wood effect makes standing plants burst around those in them. It's never a creature walking past.
    { key: "harvest", element: "wood", surfaces: ["plants", "thicket", "bramble", "flowers"], title: "Harvest: thorns burst from the {surface}", to: null, hazard: true, damageType: "piercing", persistentOnFailure: null, onlyTouched: true, notTrail: true }
];

// The same rows drive both the hover help and actual resolution. A marked floor only
// responds to its own element when explicitly targeted, never just by walking over it.
const sigils = ["holy", "sonic", "force", "mind", "spirit", "body", "music", "space", "time"];
export const SURFACE_REACTIONS = [
    ...reactions.map(row => ({
        ...row, surfaces: [...row.surfaces, ...Object.keys(FLOOR_CONTACTS).filter(key => FLOOR_CONTACTS[key].includes(row.key))]
    })),
    { key: "frost-lawn", element: "cold", surfaces: ["grassfloor"], title: "Grass freezes into frost shards", to: "shards" },
    { key: "wash-poison", element: "water", surfaces: ["poisonfloor"], title: "Water washes the poison away", to: "water" },
    { key: "purify-poison", element: "vitality", surfaces: ["poisonfloor"], title: "Vitality purifies the floor", to: null },
    ...sigils.map(element => ({
        key: "reveal-" + element, element, surfaces: [element + "floor"],
        title: "The matching " + element + " mark lights up", to: "light", notTrail: true
    }))
];

// Element on a creature that was hit.
export const CREATURE_REACTIONS = [
    // (Personal Rain Cloud: wet, fire resistance 2.)
    { key: "soak", element: "water", title: "{name} is soaked", add: "wet", unless: "wet" },
    { key: "dry", element: "fire", when: "wet", title: "The fire dries {name} off", remove: "wet", note: "If this hit added persistent fire, remove it: the water took the flame." },
    { key: "shock-wet", element: "electricity", when: "wet", title: "{name} is shocked through the water", add: "shocked" },
    // (Frozen builds in value, so soaking a foe and then chilling it pays off.)
    { key: "chill", element: "cold", when: "wet", title: "The cold freezes {name} solid", degrees: { success: { stack: { key: "frozen", by: 1 } }, failure: { stack: { key: "frozen", by: 2 } }, criticalFailure: { stack: { key: "frozen", by: 4 } } } },
    { key: "thaw-creature", element: "fire", when: "frozen", title: "The fire thaws {name}", remove: "frozen" },
    { key: "ignite", element: "fire", when: "oil", title: "The oil on {name} goes up", removes: "oil", persistentFromOil: true },
    { key: "wash", element: "water", when: "oil", title: "The water washes the oil off {name}", remove: "oil" },
    { key: "limn", element: "light", title: "{name} is limned in light", add: "limned", unless: "limned" },
    { key: "unlimn", element: "darkness", when: "limned", title: "The darkness swallows the light on {name}", remove: "limned" },
    { key: "douse-creature", element: "water", when: "burning", title: "The water puts out the fire on {name}", putOut: true }
];

// What each element leaves if the GM wants it. Wood's is the Sow of the book's powers.
export const LEAVES = { water: "water", cold: "ice", earth: "rubble", wood: "plants", fire: "burning", poison: "toxic", acid: "acid", darkness: "darkness", light: "light", void: "miasma", vitality: "life", air: "gale", metal: "metal" };

// The whole way round the cloud from the source, in two squares (10 feet).
const awayFrom = (keys, source) => {
    const coords = keys.map((key) => key.split(",").map(Number));
    const dx = coords.reduce((sum, [x]) => sum + x, 0) / coords.length - source.x;
    const dy = coords.reduce((sum, [, y]) => sum + y, 0) / coords.length - source.y;
    return Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
};

const titled = (template, words) => template.replace(/\{(\w+)\}/g, (_, key) => words[key] ?? "");

// What each surface reaction does to a body, for the element on these squares: plans for the card.
// event: { elements, contact: [square keys], surfaces: [{ id, material, squares }], creatures: [{ id, squares, elevation, metalArmor }],
// direct: [creature ids already hit by the effect], dc, hazardFormula, settings, blocked: (a, b) => a wall stands between neighbouring squares }
export function surfacePlans(event) {
    const { elements = [], contact = [], surfaces: layers = [], creatures = [], direct = [], dc = null, hazardFormula = null, settings = {}, local = false, source = null, blocked = null } = event;
    const surfaces = exposedSurfaces(layers);
    // One secondary hit per creature even across multiple struck conductors.
    const conducted = new Set();
    const { conductFraction, conductReach } = { ...DEFAULTS, ...settings };
    const plans = [];
    for (const { element, amount } of elements) {
        plans.push(...specialPlans(element, surfaces, event));
        for (const reaction of SURFACE_REACTIONS.filter((row) => row.element === element)) {
            if (local && reaction.notTrail) continue;
            // All exposed conductors are one weighted graph, even at material boundaries.
            const conductors = reaction.conduct ? surfaces.filter(s => reaction.surfaces.includes(s.material)) : null;
            const first = conductors?.find(s => s.squares.some(key => contact.includes(key)));
            for (const material of reaction.conduct ? (first ? [first.material] : []) : reaction.surfaces) {
                const squares = (conductors ?? surfaces.filter(s => s.material === material && !s.fixed)).flatMap(s => s.squares);
                const reach = reaction.conduct ? conductReach : Infinity;
                // (Lightning doesn't pass a wall: blocked, from the Foundry side, says where one stands between two squares.)
                // Large painted floors can span the entire map. Local reactions need no flood fill.
                const onlyTouched = reaction.onlyTouched || (!reaction.hazard && !reaction.conduct && !reaction.drift);
                if (!squares.length) continue;
                const body = onlyTouched ? null : bodyFrom(contact, squares, reach, reaction.conduct ? blocked : null);
                if (body && !body.size) continue;
                // (Only the squares touched, except what spreads: lightning through a body, as far as it reaches, and lit oil or an exploding cloud, all at
                // once. A cloud also moves as one.)
                const keys = body ? [...body.keys()] : [...new Set(contact)].filter(key => squares.includes(key));
                if (!keys.length) continue;
                const whole = keys;
                const inBody = creatures.filter((creature) => !(reaction.conduct && conducted.has(creature.id)) && !direct.includes(creature.id) && touches(creature, whole, { cloud: SURFACES[material]?.cloud }));
                const plan = { key: reaction.key, element, material, title: titled(reaction.title, { surface: SURFACES[material]?.label.toLowerCase() ?? material }), squares: keys, to: reaction.to, targets: [], damage: [], check: null, degrees: {}, notes: [] };
                if (reaction.conduct) {
                    if (!(amount > 0)) continue;
                    const share = Math.floor(amount * conductFraction);
                    if (share < 1 || !inBody.length) continue;
                    plan.targets = inBody.map((creature) => creature.id);
                    for (const id of plan.targets) conducted.add(id);
                    plan.damage = [{ amount: share, type: element }];
                    plan.check = { statistic: "reflex", basic: true, dc };
                    plan.penalties = Object.fromEntries(inBody.filter((creature) => creature.metalArmor).map((creature) => [creature.id, { value: -1, label: "Metal armor" }]));
                    plan.conducted = true;
                    plan.distances = Object.fromEntries(inBody.map(c => [c.id, Math.min(...c.squares.map(k => body.get(k) ?? Infinity))]));
                    plan.reach = conductReach;
                    if (conductors.some(s => s.material !== material && s.squares.some(k => body.has(k)))) plan.title = "Lightning through connected conductors";
                    // (Soaked through: all of it, and shocked if it fails. Setting things up should pay.)
                    plan.doubled = inBody.filter((creature) => creature.wet).map((creature) => creature.id);
                    plan.degrees = { failure: { condition: "shocked" }, criticalFailure: { condition: "shocked" } };
                    if (plan.doubled.length) plan.notes.push("Wet creatures take double this.");
                } else if (reaction.hazard) {
                    plan.targets = inBody.map((creature) => creature.id);
                    if (hazardFormula) plan.damage = [{ formula: hazardFormula, type: reaction.damageType ?? element }];
                    plan.check = { statistic: "reflex", basic: true, dc };
                    if (reaction.persistentOnFailure) plan.degrees = { failure: { persistent: reaction.persistentOnFailure }, criticalFailure: { persistent: reaction.persistentOnFailure } };
                } else if (reaction.fan) {
                    // (Wind on a fire: it takes hold of what can burn beside what the wind touched. Nothing beside it: no change.)
                    const beside = burstSquares(keys, 5);
                    const fuel = surfaces.filter((surface) => SURFACES[surface.material]?.flammable && !surface.fixed).flatMap((surface) => surface.squares).filter((key) => beside.includes(key));
                    if (!fuel.length) continue;
                    plan.squares = [];
                    delete plan.to;
                    plan.changes = [{ material: null, to: "burning", keys: fuel, words: "" }];
                } else if (reaction.drift && source) {
                    const [dx, dy] = awayFrom(keys, source);
                    plan.to = undefined;
                    plan.squares = [];
                    plan.changes = [{ material, to: null, keys, words: "" }, { material, to: material, keys: movedSquares(keys, dx * 2, dy * 2), words: "" }];
                } else if (reaction.save) {
                    plan.targets = inBody.map((creature) => creature.id);
                    plan.check = { statistic: "reflex", basic: false, dc };
                    plan.degrees = Object.fromEntries(Object.entries(reaction.save).map(([degree, condition]) => [degree, { condition }]));
                }
                plans.push(plan);
            }
        }
        // (The chart's answer for what no row covers, if the GM wants it: only the squares touched give way.)
        if (!settings.matchups) continue;
        for (const material of new Set(surfaces.map((surface) => surface.material))) {
            if (SURFACE_REACTIONS.some((row) => row.element === element && row.surfaces.includes(material)) || !breaksSurface(element, material)) continue;
            const touched = new Set(surfaces.filter((surface) => surface.material === material && !surface.fixed).flatMap((surface) => surface.squares));
            const keys = contact.filter((key) => touched.has(key));
            if (keys.length) plans.push({ key: `chart-${material}`, element, material, title: `The ${(SURFACES[material]?.label ?? material).toLowerCase()} gives way to ${element}`, squares: keys, to: null, targets: [], damage: [], check: null, degrees: {}, notes: [] });
        }
    }
    return withCauses(plans, elements);
}

function withCauses(plans, elements) {
    for (const plan of plans) {
        const causes = elements.find(e => e.element === plan.element)?.causes;
        if (causes?.length) plan.causes = causes;
    }
    return plans;
}

// What a hit does to the creature itself. creature: { id, name, wet }.
// (Those on the ground can leave a puddle under them, if the GM wants one.)
export function creaturePlans({ elements = [], creature, dc = null }) {
    const plans = [];
    for (const { element } of elements) {
        for (const row of CREATURE_REACTIONS.filter((entry) => entry.element === element)) {
            if (row.when && !creature[row.when]) continue;
            if (row.unless && creature[row.unless]) continue;
            const degrees = row.degrees ?? (row.save ? Object.fromEntries(Object.entries(row.save).map(([degree, condition]) => [degree, { condition }])) : {});
            plans.push({
                key: row.key, element, title: titled(row.title, { name: creature.name }), targets: [creature.id], damage: [], squares: [],
                leave: row.add === "wet" && !(creature.elevation > 0) ? creature.squares ?? [] : [],
                add: row.add ? [row.add] : [], remove: row.remove ? [row.remove] : [], notes: row.note ? [row.note] : [], putOut: Boolean(row.putOut),
                check: row.save || row.degrees ? { statistic: "reflex", basic: false, dc } : null,
                degrees: row.persistentFromOil ? { automatic: { persistent: `${creature.oil}d6` } } : degrees,
                ...(row.removes ? { remove: [row.removes] } : {})
            });
        }
    }
    return withCauses(plans, elements);
}

// An effect's area: the card that offers to leave its element's surface on the bare squares (none: no card).
export function leavePlan(name, element, contact, surfaces) {
    const material = LEAVES[element];
    const taken = new Set(onTop(surfaces).flatMap((surface) => surface.squares));
    const leave = contact.filter((key) => !taken.has(key));
    if (!material || !leave.length) return null;
    return { key: `leave-${element}`, element, title: element === "wood" ? `${name}: Sow` : `${name}: it could leave ${SURFACES[material].label.toLowerCase()}`, targets: [], damage: [], leave, leaveMaterial: material };
}

// A basic save's share of the damage.
export const BASIC_SAVE = { criticalSuccess: 0, success: 0.5, failure: 1, criticalFailure: 2 };
export const shareOf = (amount, degree) => Math.floor(amount * (BASIC_SAVE[degree] ?? 1));

// GM Core's DC by level (Table 10-5), for what comes from no one's spell or class DC.
const LEVEL_DCS = [14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40, 42, 44, 46, 48, 50];
export const levelDC = (level) => LEVEL_DCS[Math.max(0, Math.min(25, Math.round(Number(level) || 0)))];

// The GM painting one surface onto another: what the two make together. First what the painted one's element does to what's there (water on
// fire puts it out, fire on oil burns). Only if it does nothing, what the other's element does to it, and then only if that makes something
// (oil painted on fire burns, a gale painted on fire makes embers): a surface lying still never wipes out what's painted on it. None: the new
// one goes on top as it is. Only what simply turns into something; a reaction that needs a save, a target or a source isn't a mix.
export function mixOf(painted, existing) {
    const turns = (element, material) => SURFACE_REACTIONS.find((row) => row.element === element && row.surfaces.includes(material) && row.to !== undefined && !row.conduct && !row.drift && !row.fan && !row.notTrail);
    const forward = turns(SURFACE_ELEMENTS[painted], existing);
    if (forward) return forward.to;
    const back = turns(SURFACE_ELEMENTS[existing], painted);
    return back && back.to !== null ? back.to : undefined;
}

// A brush stroke with Mix on: [{ keys, to, from }] for the squares where the painted surface meets one on top that it mixes with, and left, the
// squares it's simply painted on. Only what's on top mixes: a floor (wood, stone, metal) stays under whatever is painted on it, so a wood table
// or fire lies on a stone floor and burning lies on a wood floor. Painting a floor never mixes. surfaces: the floor's surfaces, as the rules see them.
export function mixPlan(painted, keys, surfaces) {
    if (!painted || layerOf(painted) !== "top") return { mixes: [], left: [...keys] };
    const groups = new Map();
    const left = [];
    for (const key of keys) {
        const exposed = surfaces.find((surface) => layerOf(surface.material) === "top" && surface.material !== painted && surface.squares.includes(key));
        const made = exposed ? mixOf(painted, exposed.material) : undefined;
        if (made === undefined) {
            left.push(key);
            continue;
        }
        const id = `${exposed.material}>${made}`;
        if (!groups.has(id)) groups.set(id, { keys: [], to: made, from: exposed.material });
        groups.get(id).keys.push(key);
    }
    return { mixes: [...groups.values()], left };
}
