import test from "node:test";
import assert from "node:assert/strict";
import { FLOORS } from "../src/floors.js";
import { FIELD_ELEMENTS } from "../src/fields.js";
import { SURFACES, layerOf } from "../src/surfaces.js";
import { groundHealing, terrainRules } from "../src/terrain.js";
import { elementsFrom, surfacePlans } from "../src/reactions.js";
import { weaknessPlan } from "../src/carry.js";
import { surfaceInfo } from "../src/hover.js";
import { ignitePlan } from "../src/brush.js";
import { tickSurfaces } from "../src/ticks.js";

const key = "0,0";
const cell = (material, squares = [key]) => ({ material, squares });
const react = (element, surfaces, extra = {}) => surfacePlans({
    elements: [{ element, amount: 20 }], surfaces, contact: [key], ...extra
});

test("each element has an inert floor with an explained reaction", () => {
    const elements = new Set(Object.values(FLOORS).map(f => f.element));
    for (const element of [...FIELD_ELEMENTS.filter(e => e !== "neutral"), "time", "body", "music", "space", "force", "mind", "spirit"]) {
        assert.ok(elements.has(element), element);
        assert.equal(elementsFrom({ traits: [element] })[0].element, element);
    }
    for (const [material, floor] of Object.entries(FLOORS)) {
        assert.equal(layerOf(material), "floor");
        const rules = terrainRules(material);
        assert.deepEqual([rules.costs, rules.hazard, rules.balance, rules.effect, groundHealing(material, 10)], [{}, null, null, null, 0], material);
        assert.equal(weaknessPlan({ creature: { id: "a" }, weaknesses: [{ type: floor.element, value: 10 }], surfaces: [cell(material)], contact: [key] }), null);
        assert.ok(surfaceInfo(material).reactions.length, material);
        assert.deepEqual(tickSurfaces([cell(material)], { rain: true, freezing: new Set([key]) }), { ages: {}, changes: [] }, material);
    }
});

test("ordinary grass ignites at contact, not across the entire lawn, and respects cover", () => {
    const lawn = cell("grassfloor", Array.from({ length: 10000 }, (_, x) => x + ",0"));
    assert.equal(SURFACES.grassfloor.label, "Grass");
    assert.equal(SURFACES.grass.label, "Tall grass");
    assert.ok(terrainRules("grass").effect);
    const [fire] = react("fire", [lawn], { contact: [key, key] });
    assert.deepEqual([fire.to, fire.squares], ["burning", [key]]);
    assert.deepEqual(ignitePlan([key], [lawn]).lights, [{ from: null, keys: [key] }]);
    assert.deepEqual(react("fire", [lawn, cell("stonefurniture")]), []);
    assert.deepEqual(react("fire", [lawn, cell("water")]).map(p => p.to), ["steam"]);
    assert.equal(react("water", [lawn])[0].to, "thicket");
    assert.equal(react("cold", [lawn])[0].to, "shards");
    const spread = tickSurfaces([cell("burning"), cell("grassfloor", ["1,0"])], { d20: () => 20 });
    assert.ok(spread.changes.some(c => c.to === "burning" && c.keys.includes("1,0")));
});

test("passive conductors use the existing path budget and never electrify a walker by themselves", () => {
    const surfaces = [cell("waterfloor"), cell("metal", ["1,0"]), cell("electricityfloor", ["2,0"])];
    const creatures = [{ id: "a", squares: ["2,0"] }];
    const plans = react("electricity", surfaces, { creatures });
    assert.equal(plans.length, 1);
    assert.equal(plans[0].distances.a, 10);
    assert.deepEqual(react("electricity", surfaces, { creatures, blocked: () => true }), []);
    assert.equal(react("mind", surfaces)[0].key, "reflection");
});

test("a marked abstract floor responds only to an intentional matching contact", () => {
    const surfaces = [cell("timefloor")];
    assert.deepEqual(react("time", surfaces, { local: true }), []);
    assert.deepEqual(react("fire", surfaces), []);
    assert.equal(react("time", surfaces)[0].to, "light");
});
