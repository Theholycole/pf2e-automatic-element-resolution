import test from "node:test";
import assert from "node:assert/strict";
import { surfacePlans } from "../src/reactions.js";
import { tickSurfaces } from "../src/ticks.js";

const tile = (material, ...squares) => ({ material, squares });
const strike = (element, surfaces, options = {}) => surfacePlans({
    elements: [{ element, amount: 20 }], contact: ["0,0"], surfaces, dc: 21, ...options
});
const table = tile("woodfurniture", "1,0");
const flame = tile("burning", "0,0");
const spread = (surfaces, wind) => tickSurfaces(surfaces, { wind, d20: () => 20 }).changes;

test("Fire hits the coating first, and only exposed parts of a table", () => {
    for (const coating of ["water", "oil"]) {
        const layers = [tile("woodfloor", "0,0", "1,0"), tile("woodfurniture", "0,0", "1,0"), tile(coating, "0,0")];
        for (const surfaces of [layers, [...layers].reverse()]) {
            const plans = strike("fire", surfaces, { contact: ["0,0", "1,0"], settings: { matchups: true } });
            assert.deepEqual(plans.map(p => [p.material, p.squares]).sort(), [[coating, ["0,0"]], ["woodfurniture", ["1,0"]]].sort());
        }
    }
});

test("Water on a metal table conducts once, with one Wet multiplier", () => {
    const plans = strike("electricity", [tile("metalfurniture", "0,0"), tile("water", "0,0")],
        { creatures: [{ id: "ally", squares: ["0,0"], wet: true, metalArmor: true }] });
    assert.deepEqual(plans.map(p => p.material), ["water"]);
    assert.deepEqual(plans[0].doubled, ["ally"]);
    assert.equal(plans[0].damage[0].amount, 10);
    assert.equal(plans[0].penalties.ally.value, -1);
    assert.deepEqual(plans[0].check, { statistic: "reflex", basic: true, dc: 21 });
});

test("Two struck conductors share a Large bystander, without losing other creatures or extending range", () => {
    const water = tile("water", ...Array.from({ length: 8 }, (_, n) => n + ",0"));
    const creatures = [
        { id: "large", squares: ["0,0", "0,1", "1,0", "1,1"] }, { id: "direct", squares: ["0,1"] },
        { id: "air", squares: ["0,0"], elevation: 5 }, { id: "other", squares: ["1,1"] },
        { id: "edge", squares: ["6,0"] }, { id: "far", squares: ["7,0"] }
    ];
    const plans = strike("electricity", [water, tile("metal", "0,1", "1,1")],
        { creatures, contact: ["0,0", "0,1"], direct: ["direct"] });
    assert.deepEqual(plans.flatMap(p => p.targets).sort(), ["edge", "large", "other"]);
});

test("An expired flame cannot ignite the table", () => {
    assert.deepEqual(spread([{ ...flame, ages: { "0,0": 2 } }, table]).map(c => c.to), [null]);
});

test("Fire checks where the poison cloud landed, in both wind directions", () => {
    const east = spread([flame, table, tile("toxic", "1,0")], { dx: 1, dy: 0 });
    assert.deepEqual(east.filter(c => c.to).map(c => [c.to, c.keys]), [["toxic", ["2,0"]], ["burning", ["1,0"]]]);
    const west = spread([flame, table, tile("toxic", "2,0")], { dx: -1, dy: 0 });
    assert.deepEqual(west.filter(c => c.to === "embers").map(c => c.keys), [["1,0"]]);
    assert.ok(west.some(c => c.material === "woodfurniture" && c.to === null));
});

test("Water and stone shelter fuel, while a gale lets exposed furniture burn", () => {
    const floor = tile("woodfloor", "1,0");
    assert.deepEqual(spread([flame, table, floor, tile("water", "1,0")]), []);
    assert.deepEqual(spread([flame, floor, tile("stonefurniture", "1,0")]), []);
    const changes = spread([flame, floor, table, tile("gale", "1,0")]);
    assert.deepEqual(changes.map(c => [c.material, c.to]), [["gale", "embers"], ["woodfurniture", null]]);
});
