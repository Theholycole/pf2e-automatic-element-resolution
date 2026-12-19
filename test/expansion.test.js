import test from "node:test";
import assert from "node:assert/strict";
import { elementsFrom, surfacePlans } from "../src/reactions.js";
import { objectInteraction } from "../src/interactions.js";
import { OBJECTS } from "../src/objects.js";
import { tickSurfaces } from "../src/ticks.js";
const tile = (material, ...squares) => ({ material, squares });
const plan = (element, surfaces, opts = {}) => surfacePlans({ elements: [{element,amount:20}], contact:["0,0"], surfaces, ...opts });
const line = [tile("water","0,0","2,0","5,0","6,0","7,0"),tile("metal","1,0"),tile("mud","3,0"),tile("metalfurniture","4,0")];
const creatures = [{id:"large",squares:["2,0","1,0"],wet:true},{id:"edge",squares:["6,0"]},{id:"far",squares:["7,0"]}];
test("wet workshop: one path budget and minimum footprint distances", () => {
    const plans=plan("electricity",line,{creatures});
    assert.equal(plans.length,1);
    assert.deepEqual(plans[0].distances,{large:5,edge:30});
    assert.deepEqual(plans[0].doubled,["large"]);
    assert.equal(plans[0].squares.length,7);
    assert.equal(plans[0].damage[0].amount,10);
    assert.equal(plan("electricity",line,{creatures,blocked:(_,b)=>b==="1,0"}).length,0);
    assert.equal(plan("electricity",[...line,tile("oil","1,0")],{creatures}).length,0);
    assert.deepEqual(plan("electricity",line,{creatures,contact:["0,0","7,0"],direct:["far"]})[0].distances,{large:5,edge:5});
});
test("damage and trait provenance stays independent and deduplicated",()=>{
    const elements=elementsFrom({damage:[{type:"fire",total:8}],traits:["light","fire","fire"]});
    const plans=surfacePlans({elements,contact:["0,0"],surfaces:[tile("oil","0,0")]});
    assert.deepEqual(plans.map(p=>p.causes),[["fire damage","fire trait"]]);
});
test("four ways through tall grass, plus drought fuel and melting shards",()=>{
    for(const [element,to] of Object.entries({air:null,cold:"shards",fire:"burning",water:"thicket",void:"straw",wood:"bramble"})){
        assert.equal(plan(element,[tile("grass","0,0")])[0].to,to);
    }
    assert.equal(plan("fire",[tile("shards","0,0")])[0].to,"water");
    assert.equal(tickSurfaces([tile("shards","0,0")]).changes[0].to,null);
});
test("time skips permanent terrain and ages only the contacted patch without a second turn",()=>{
    const s={...tile("burning","0,0","1,0"),ages:{"0,0":1}};
    const [p]=plan("time",[s]);
    assert.deepEqual(p.changes[0].ages,{"0,0":2});
    assert.equal(plan("time",[s],{fireLasts:true}).length,0);
    assert.equal(plan("time",[{...s,lasting:["0,0"]}]).length,0);
    assert.equal(plan("time",[s],{lives:{burning:2}})[0].changes[0].to,null);
    assert.equal(plan("time",[s],{local:true}).length,0);
});
test("spirit conceals a death tile for one ground update, cleanse ends it permanently",()=>{
    assert.equal(plan("spirit",[tile("death","0,0")])[0].to,"quiet");
    const ground=[tile("quiet","0,0")];
    assert.equal(tickSurfaces(ground,{lives:{}}).changes[0].to,"death");
    assert.equal(plan("time",ground)[0].changes[0].to,"death");
    assert.equal(plan("vitality",ground)[0].to,null);
});
test("force pushes one loose square only onto legal ground",()=>{
    const source={x:-1,y:0}, ground=[tile("rubble","0,0")];
    assert.equal(plan("force",ground,{source})[0].move.to,"1,0");
    for(const opt of [{blocked:()=>true},{onMap:()=>false},{creatures},{surfaces:[...ground,tile("water","1,0")]}]){
        assert.equal(plan("force",ground,{source,...opt}).length,0);
    }
});
test("mind provides a distraction opportunity without a free success",()=>{
    const [p]=plan("mind",[tile("water","0,0")]);
    assert.match(p.notes[0],/roll normally/);
    assert.deepEqual(p.targets,[]);
    assert.equal(plan("mind",[tile("stone","0,0")]).length,0);
});
test("three reusable objects and no ordinary blast",()=>{
    const run=(key,surfaces,opts={})=>objectInteraction(OBJECTS[key],"object",["0,0"],surfaces,opts);
    assert.equal(run("music-bell",[]),null);
    assert.match(run("music-bell",[],{receiver:"5,0"}).notes[0],/5,0/);
    assert.equal(run("body-gate",[tile("thicket","1,0")]).changes[0].to,"plants");
    const steam={...tile("steam","1,0"),ages:{"1,0":1}};
    const p=run("space-anchor",[steam],{receiver:"6,0"});
    assert.equal(p.changes[1].ages[p.move.to],1);
    assert.equal(p.burst,undefined);
    assert.equal(run("space-anchor",[steam],{receiver:"6,0",onMap:()=>false}),null);
});
test("one update per material and result, with ages for stale-card checks",()=>{
    const water = {...tile("water","0,0","1,0","2,0"),ages:{"0,0":2,"1,0":9}};
    const [p]=plan("time",[water],{contact:water.squares});
    assert.equal(p.changes.length,2);
    assert.deepEqual(p.changes[0].beforeAges,{"0,0":2,"2,0":0});
    assert.deepEqual(p.changes[0].ages,{"0,0":3,"2,0":1});
    assert.equal(p.changes[1].to,null);
});
test("poison spoils healing flowers and vitality revives them",()=>{
    assert.equal(plan("poison",[tile("flowers","0,0")])[0].to,"blighted");
    assert.equal(plan("vitality",[tile("blighted","0,0")])[0].to,"flowers");
});
