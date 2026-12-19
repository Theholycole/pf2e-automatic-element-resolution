// The GM's Elements window: paint surfaces, place objects, choose the weather, lay fields, and make the items. Picking a surface, object or field
// and then clicking or dragging on the scene puts it down. The brush's action is explicit: Paint, Erase this surface (only that layer), Clear all,
// Ignite fuel, Douse; its shape is squares, a rectangle or a circle of a radius; each stroke can be undone. A spell area placed earlier can be
// used again with the brush's action.

import { MODULE_ID, escapeHTML, levelOf, paintSquares, squareAt, strikeFormula, surfacesOf } from "./foundry.js";
import { canUndo, remember, snapshot, undo } from "./undo.js";
import { footprintsOf } from "./triggers.js";
import { circleSquares, dousePlan, ignitePlan, stackAt } from "../src/brush.js";
import { onOilPainted } from "./terrain.js";
import { partyLevel, placeObject } from "./objects.js";
import { paintField, sceneFieldOf, setCycle, setSceneField, cycleOf } from "./fields.js";
import { scatterGround, setStorm, stormOf } from "./storms.js";
import { createItems } from "./items.js";
import { SURFACES } from "../src/surfaces.js";
import { OBJECTS, objectInfo } from "../src/objects.js";
import { mixPlan } from "../src/reactions.js";
import { surfaceInfo } from "../src/hover.js";
import { STARTING_GROUND, STORMS, stormInfo } from "../src/storms.js";
import { FIELD_ELEMENTS, fieldEffect, fieldLabel } from "../src/fields.js";

let picked = undefined;
let stroke = null;
let lasting = false;
// (Fill: a drag paints the rectangle between where it began and where it ends, not just the squares it crosses.)
let fill = false;
// (Mix: painting a surface onto another makes what the two make together, rather than covering it.)
let mix = true;
let preview = null;
let dialog = null;
// (The brush: what it does, and its shape. A circle's radius is in feet, from the grid intersection nearest the pointer.)
let mode = "paint";
let shape = "stroke";
let radius = 20;
let hovered = null;
const MODE_WORDS = { paint: "Paint", erase: "Erase this surface", clear: "Clear all", ignite: "Ignite fuel", douse: "Douse" };
const needsSurface = () => mode === "paint" || mode === "erase";
const isField = () => Boolean(picked && typeof picked === "object" && "field" in picked);
const surfaceTool = () => !isField() && !(picked && typeof picked === "object");
const toolOn = () => picked !== undefined && (isField() || (picked && typeof picked === "object") || !needsSurface() || Boolean(picked));
const rectangle = () => (isField() ? fill : shape === "rect");
let objectLevel = 1;

const pointOf = (event) => event.getLocalPosition?.(canvas.stage) ?? canvas.mousePosition;

// The circle's squares around the grid intersection nearest this point.
function circleAt(x, y) {
    const size = canvas.scene.grid.size;
    return circleSquares(Math.round(x / size), Math.round(y / size), radius, canvas.scene.grid.distance || 5);
}

function onDown(event) {
    if (!toolOn() || !canvas.ready) return;
    event.stopPropagation?.();
    const { x, y } = pointOf(event);
    const key = squareAt(canvas.scene, x, y);
    if (picked?.object) return placeObject(canvas.scene, picked.object, x, y, objectLevel);
    if (surfaceTool() && shape === "circle") return applyBrush(circleAt(x, y));
    stroke = { keys: new Set([key]), last: { x, y }, start: key, end: key };
    if (rectangle()) drawPreview();
}

// The rectangle's squares, corner to corner.
function rectangleSquares(start, end) {
    const [a, b] = [start, end].map((key) => key.split(",").map(Number));
    const keys = [];
    for (let column = Math.min(a[0], b[0]); column <= Math.max(a[0], b[0]); column++) for (let row = Math.min(a[1], b[1]); row <= Math.max(a[1], b[1]); row++) keys.push(`${column},${row}`);
    return keys;
}

// An outline of what the drag will fill, until it lets go.
function drawPreview() {
    if (!stroke) return clearPreview();
    preview ??= canvas.controls.addChild(new PIXI.Graphics());
    const size = canvas.scene.grid.size;
    const [a, b] = [stroke.start, stroke.end].map((key) => key.split(",").map(Number));
    const color = picked && typeof picked === "string" ? Number(`0x${SURFACES[picked]?.color?.slice(1) ?? "ffffff"}`) : 0xffffff;
    preview.clear().lineStyle(3, color, 0.9).beginFill(color, 0.2).drawRect(Math.min(a[0], b[0]) * size, Math.min(a[1], b[1]) * size, (Math.abs(a[0] - b[0]) + 1) * size, (Math.abs(a[1] - b[1]) + 1) * size).endFill();
}
function clearPreview() {
    preview?.destroy();
    preview = null;
}
// Under the pointer: the stack on the square, in the window, and the circle it would cover.
function onHover(x, y) {
    const key = squareAt(canvas.scene, x, y);
    const circle = surfaceTool() && shape === "circle";
    if (key === hovered && !circle) return;
    hovered = key;
    const surfaces = surfacesOf(canvas.scene, levelOf(canvas.scene));
    const line = dialog?.element?.querySelector("[data-stack]");
    if (line) {
        const stack = stackAt(key, surfaces);
        line.textContent = `Square ${key}: ${stack.length ? stack.join(" · ") : "bare ground"}`;
    }
    if (!circle) return;
    const keys = circleAt(x, y);
    preview ??= canvas.controls.addChild(new PIXI.Graphics());
    preview.clear();
    const size = canvas.scene.grid.size;
    const lit = mode === "ignite" ? new Set(ignitePlan(keys, surfaces).lights.flatMap((group) => group.keys)) : null;
    const out = mode === "douse" ? new Set(dousePlan(keys, surfaces).keys) : null;
    const base = picked && typeof picked === "string" ? Number(`0x${SURFACES[picked]?.color?.slice(1) ?? "ffffff"}`) : 0xffffff;
    for (const each of keys) {
        const [column, row] = each.split(",").map(Number);
        const active = lit ? lit.has(each) : out ? out.has(each) : true;
        const color = lit ? (active ? 0xe0602a : 0x777777) : out ? (active ? 0x3f7fd6 : 0x777777) : base;
        preview.lineStyle(1, color, 0.8).beginFill(color, active ? 0.3 : 0.1).drawRect(column * size, row * size, size, size).endFill();
    }
}

function onMove(event) {
    const { x, y } = pointOf(event);
    if (!stroke) {
        if (toolOn() && canvas.ready && !picked?.object) onHover(x, y);
        return;
    }
    if (rectangle()) {
        const key = squareAt(canvas.scene, x, y);
        if (key !== stroke.end) {
            stroke.end = key;
            drawPreview();
        }
        return;
    }
    // (A fast drag's events skip squares: fill in the line from the last one.)
    const from = stroke.last ?? { x, y };
    const steps = Math.ceil(Math.hypot(x - from.x, y - from.y) / (canvas.scene.grid.size / 2)) || 1;
    for (let step = 1; step <= steps; step++) stroke.keys.add(squareAt(canvas.scene, from.x + ((x - from.x) * step) / steps, from.y + ((y - from.y) * step) / steps));
    stroke.last = { x, y };
}
async function onUp() {
    if (!stroke) return;
    const keys = rectangle() ? new Set(rectangleSquares(stroke.start, stroke.end)) : stroke.keys;
    stroke = null;
    clearPreview();
    if (isField()) return paintField(canvas.scene, [...keys], picked.field);
    return applyBrush([...keys]);
}

const count = (keys) => `${keys.length} ${keys.length === 1 ? "square" : "squares"}`;

// The brush's action on these squares, on the floor in view, as one Undo. level: a spell area's own floor.
export async function applyBrush(keys, { level = levelOf(canvas.scene) } = {}) {
    const scene = canvas.scene;
    if (!keys.length) return;
    if (needsSurface() && !picked) return ui.notifications.warn(`${MODE_WORDS[mode]}: pick a surface first.`);
    remember(snapshot(scene));
    const surfaces = surfacesOf(scene, level);
    if (mode === "erase") {
        await paintSquares(scene, keys, null, { from: picked, level });
    } else if (mode === "clear") {
        await paintSquares(scene, keys, null, { level });
    } else if (mode === "ignite") {
        const { lights, skipped, why } = ignitePlan(keys, surfaces);
        for (const group of lights) await paintSquares(scene, group.keys, "burning", { from: group.from, level, lasting });
        const reasons = Object.entries(Object.groupBy?.(skipped, (key) => why[key]) ?? {}).map(([reason, list]) => `${reason}: ${list.length}`).join(", ");
        const lit = lights.flatMap((group) => group.keys);
        ui.notifications.info(`Ignite fuel: ${count(lit)} burning${skipped.length ? `; skipped ${count(skipped)}${reasons ? ` (${reasons})` : ""}` : ""}.`);
    } else if (mode === "douse") {
        const { keys: out } = dousePlan(keys, surfaces);
        if (out.length) await paintSquares(scene, out, null, { from: "burning", level });
        ui.notifications.info(`Douse: ${out.length ? `the fire is out on ${count(out)}` : "nothing was burning there"}.`);
    } else {
        // (Mixing: on each square, what's on top there and this one make together; a floor or furniture under it stays. See src/reactions.js mixPlan.)
        const { mixes, left } = mix ? mixPlan(picked, keys, surfaces) : { mixes: [], left: keys };
        for (const { keys: here, to, from } of mixes) await paintSquares(scene, here, to, { lasting, from, level });
        if (left.length) await paintSquares(scene, left, picked, { lasting, level });
        if (mixes.length) ui.notifications.info(mixes.map(({ keys: here, to, from }) => `${SURFACES[picked]?.label ?? picked} on ${(SURFACES[from]?.label ?? from).toLowerCase()} made ${to ? (SURFACES[to]?.label ?? to).toLowerCase() : "nothing (both gone)"} (${count(here)}).`).join(" "));
        const oiled = [...(picked === "oil" ? left : []), ...mixes.filter((each) => each.to === "oil").flatMap((each) => each.keys)];
        if (oiled.length) await onOilPainted(scene, oiled, level);
    }
    hovered = null;
    refreshUndo();
}

function refreshUndo() {
    const button = dialog?.element?.querySelector("[data-undo]");
    if (button) button.disabled = !canUndo(canvas.scene);
}

function setMode(next) {
    mode = next;
    listen(toolOn());
    clearPreview();
}

function listen(on) {
    const stage = canvas.stage;
    if (!stage) return;
    for (const [name, handler] of [["pointerdown", onDown], ["pointermove", onMove], ["pointerup", onUp], ["pointerupoutside", onUp]]) {
        stage.off(name, handler);
        if (on) stage.on(name, handler);
    }
}

export function pick(choice) {
    picked = choice;
    listen(toolOn());
    clearPreview();
}

// A choice's words, for hovering over it. Foundry reads a tooltip as HTML.
const tooltipText = ({ title, lines = [], traits = [], reactions = [] }) => [`<strong>${escapeHTML(title)}</strong>`, ...lines.map(escapeHTML), ...(traits.length ? [`Traits: ${escapeHTML(traits.join(", "))}`] : []), ...(reactions.length ? [escapeHTML(reactions.join(" \u00b7 "))] : [])].join("<br>");
const tooltip = (info) => `data-tooltip="${escapeHTML(tooltipText(info))}"`;
const objectTip = (object) => tooltip(objectInfo(object, objectLevel));
const fieldTip = (element) => tooltip({ title: fieldLabel(element), lines: [fieldEffect(element).description] });

const MODE_TIPS = {
    paint: "Puts the picked surface down. It replaces only what's on its own layer: floor, furniture, or on top.",
    erase: "Takes only the picked surface off: a table off a stone floor leaves the floor.",
    clear: "Takes everything off the squares: floor, furniture and what's on top.",
    ignite: "Sets fuel alight and nothing else: plants and oil burn, as do a wood table or wood floor with nothing over them. Wet squares and squares with no fuel are skipped. A circle shows which before you click.",
    douse: "Puts out the fire where it's burning, and leaves everything else."
};
const swatch = (color) => `<span class="pf2e-elements-swatch" style="background:${color}"></span>`;

function windowHTML() {
    const scene = canvas.scene;
    const surfaces = Object.entries(SURFACES).map(([key, surface]) => `<button type="button" data-pick="surface" data-value="${key}" ${tooltip(surfaceInfo(key))}>${swatch(surface.color)}${surface.label}</button>`).join("");
    const objects = Object.values(OBJECTS).map((object) => `<button type="button" data-pick="object" data-value="${object.key}" ${objectTip(object)}>${swatch(object.tint)}${object.label}</button>`).join("");
    const fields = FIELD_ELEMENTS.map((element) => `<button type="button" data-pick="field" data-value="${element}" ${fieldTip(element)}>${fieldLabel(element)}</button>`).join("");
    const storms = Object.entries(STORMS).map(([key, storm]) => `<option value="${key}" ${stormOf(scene)?.key === key ? "selected" : ""}>${storm.label}</option>`).join("");
    const whole = FIELD_ELEMENTS.map((element) => `<option value="${element}" ${sceneFieldOf(scene)?.element === element ? "selected" : ""}>${fieldLabel(element)}</option>`).join("");
    const cycle = cycleOf(scene);
    return `<div class="pf2e-elements-paint">
        <nav class="pf2e-elements-tabs"><button type="button" data-tab="surfaces" class="active">Surfaces</button><button type="button" data-tab="objects">Objects</button><button type="button" data-tab="weather">Weather</button><button type="button" data-tab="fields">Fields</button><button type="button" data-tab="items">Items</button></nav>
        <section data-section="surfaces">
            <div class="pf2e-elements-modes">${Object.entries(MODE_WORDS).map(([key, words]) => `<button type="button" data-mode="${key}" class="${mode === key ? "active" : ""}" ${tooltip({ title: words, lines: [MODE_TIPS[key]] })}>${words}</button>`).join("")}<button type="button" data-undo ${canUndo(scene) ? "" : "disabled"} ${tooltip({ title: "Undo", lines: ["Puts back what the last stroke on this scene changed, with its ages and lasting marks."] })}><i class="fa-solid fa-rotate-left"></i> Undo</button></div>
            <div class="pf2e-elements-shape">Brush: ${[["stroke", "Squares"], ["rect", "Rectangle"], ["circle", "Circle"]].map(([key, words]) => `<label><input type="radio" name="pf2e-elements-shape" value="${key}" ${shape === key ? "checked" : ""}> ${words}</label>`).join(" ")} <label ${tooltip({ title: "Radius", lines: ["A circle's radius in feet, from the grid intersection nearest the pointer, as a burst covers it."] })}><input type="number" min="5" step="5" data-radius value="${radius}" style="width:4em"> ft</label></div>
            <p class="pf2e-elements-note" data-stack>Hover a square to see what's on it, floor first.</p>
            <div class="pf2e-elements-grid">${surfaces}</div>
            <label ${tooltip({ title: "Mix with what's there", lines: ["Painting a surface onto another on top makes what the two make together, as their elements would: burning on a gale makes an ember cloud, water on burning puts it out. A floor or furniture under it stays. Off: the new surface covers the old one."] })}><input type="checkbox" data-mix ${mix ? "checked" : ""}> Mix with what's there</label><label><input type="checkbox" data-lasting ${lasting ? "checked" : ""}> Stays until something changes it</label>
            <label ${tooltip({ title: "Spell areas", lines: ["The last spell areas placed on this scene. Use one to give its squares the brush's action, on its floor: Ignite fuel under a Fireball, say. It only paints: nothing bursts again."] })}>Spell area <select data-footprint>${footprintsOf(scene).map((each) => `<option value="${each.id}">${escapeHTML(each.name)} (${each.keys.length} squares${each.level && scene.levels?.get?.(each.level) ? `, ${escapeHTML(scene.levels.get(each.level).name)}` : ""})</option>`).join("") || '<option value="">None placed yet</option>'}</select></label><button type="button" data-footprint-use ${footprintsOf(scene).length ? "" : "disabled"}>Use with the brush's action</button>
            <p>Pick an action, then a surface if it needs one, and click or drag on the scene.</p>
        </section>
        <section data-section="objects" hidden><label ${tooltip({ title: "Level", lines: ["Sets a placed object's burst damage and save DC. It starts at your party's level."] })}>Level <input type="number" min="1" max="20" data-object-level value="${objectLevel}"></label><div class="pf2e-elements-grid">${objects}</div><p>Click on the scene to place one. Each bursts when destroyed or when the right element reaches it.</p></section>
        <section data-section="weather" hidden><label ${tooltip({ title: "Elemental weather", lines: ["Each kind is described under the menu once it's picked."] })}>Elemental weather <select data-storm><option value="">None</option>${storms}</select></label><p class="pf2e-elements-note" data-storm-info></p><label ${tooltip({ title: "Look", lines: ["Automatic: weather with a look of its own (a Hurricane's rain storm) shows it on the scene, and the scene's own look comes back when it ends, unless you've picked another since. While the environment module shows a look, it keeps it."] })}>Look <select data-storm-look><option value="auto" ${stormOf(scene)?.look !== "none" ? "selected" : ""}>Automatic</option><option value="none" ${stormOf(scene)?.look === "none" ? "selected" : ""}>None</option></select></label><label>Strikes each round <input type="number" min="1" max="20" data-count value="${stormOf(scene)?.count ?? 2}"></label><p>Each new round, marked squares under the sky are hit, and new ones are marked for the next.</p><label ${tooltip({ title: "Starting ground", lines: ["Scatters surfaces over the bare squares right away, for the fight about to start. Each click adds more."] })}>Starting ground <select data-scatter>${Object.entries(STARTING_GROUND).map(([key, entry]) => `<option value="${key}">${entry.label}</option>`).join("")}</select></label><button type="button" data-scatter-go>Scatter it</button></section>
        <section data-section="fields" hidden><label ${tooltip({ title: "Whole scene", lines: ["Puts a field over the entire scene. A marked field takes over inside its own squares."] })}>Whole scene <select data-scene-field><option value="">None</option>${whole}</select></label><p class="pf2e-elements-note" data-field-info></p><div class="pf2e-elements-grid">${fields}<button type="button" data-pick="field" data-value="" ${tooltip({ title: "Erase field", lines: ["Clears a marked field from the squares you click or drag over."] })}>Erase field</button></div><label ${tooltip({ title: "Fill an area", lines: ["Drag from one corner to the other to fill the rectangle between them. Off: a drag paints only the squares it crosses."] })}><input type="checkbox" data-fill ${fill ? "checked" : ""}> Fill an area</label><p>Or pick one and paint a marked area, which takes over from the whole-scene field inside it. A square holds one field. Inside, that element hits harder and hurts less, and what beats it hurts more.</p><label>Cycle through (elements, commas) <input type="text" data-cycle value="${cycle?.elements?.join(", ") ?? ""}"></label><label>Every (rounds) <input type="number" min="1" data-every value="${cycle?.every ?? 2}"></label></section>
        <section data-section="items" hidden><p>Makes flasks for each surface, Sowing Seeds and a Harvest Charm in a world folder, to hand out or put on your own characters.</p><button type="button" data-items>Make the items</button></section>
    </div>`;
}

export function openPaint() {
    if (dialog) return dialog.close();
    objectLevel = partyLevel(canvas.scene);
    dialog = new foundry.applications.api.DialogV2({
        window: { title: "Elements", icon: "fa-solid fa-droplet" },
        position: { width: 420 },
        content: windowHTML(),
        buttons: [{ action: "done", label: "Done", default: true }]
    });
    dialog.addEventListener("close", () => {
        dialog = null;
        lasting = false;
        fill = false;
        stroke = null;
        clearPreview();
        pick(undefined);
    });
    dialog.render({ force: true }).then(() => {
        const root = dialog.element.querySelector(".pf2e-elements-paint");
        const scene = canvas.scene;
        root.querySelectorAll("[data-tab]").forEach((tab) => tab.addEventListener("click", () => {
            root.querySelectorAll("[data-tab]").forEach((other) => other.classList.toggle("active", other === tab));
            root.querySelectorAll("[data-section]").forEach((section) => { section.hidden = section.dataset.section !== tab.dataset.tab; });
            pick(undefined);
        }));
        root.querySelector("[data-lasting]").addEventListener("change", (event) => { lasting = event.target.checked; });
        root.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
            root.querySelectorAll("[data-mode]").forEach((other) => other.classList.toggle("active", other === button));
            if (picked === undefined || (picked && typeof picked === "object")) picked = null;
            setMode(button.dataset.mode);
        }));
        root.querySelectorAll('input[name="pf2e-elements-shape"]').forEach((radio) => radio.addEventListener("change", (event) => {
            shape = event.target.value;
            clearPreview();
        }));
        root.querySelector("[data-radius]").addEventListener("change", (event) => {
            radius = Math.max(5, Math.round((Number(event.target.value) || 5) / 5) * 5);
            event.target.value = radius;
        });
        root.querySelector("[data-undo]").addEventListener("click", async () => {
            const done = await undo(canvas.scene);
            ui.notifications.info(done ? `Undone (${done.changed} ${done.changed === 1 ? "region" : "regions"} put back).` : "Nothing to undo on this scene.");
            refreshUndo();
        });
        root.querySelector("[data-footprint-use]").addEventListener("click", async () => {
            const entry = footprintsOf(canvas.scene).find((each) => each.id === root.querySelector("[data-footprint]").value);
            if (entry) await applyBrush(entry.keys, { level: entry.level ?? levelOf(canvas.scene) });
        });
        // (One choice for surfaces and fields: both boxes show it.)
        root.querySelector("[data-mix]").addEventListener("change", (event) => { mix = event.target.checked; });
        root.querySelectorAll("[data-fill]").forEach((box) => box.addEventListener("change", (event) => {
            fill = event.target.checked;
            root.querySelectorAll("[data-fill]").forEach((other) => { other.checked = fill; });
        }));
        root.querySelectorAll("[data-pick]").forEach((button) => button.addEventListener("click", () => {
            root.querySelectorAll("[data-pick]").forEach((other) => other.classList.toggle("active", other === button));
            const { pick: kind, value } = button.dataset;
            // (A surface picked while Clear all, Ignite or Douse is on: it's to paint with.)
            if (kind === "surface" && !needsSurface()) {
                root.querySelectorAll("[data-mode]").forEach((other) => other.classList.toggle("active", other.dataset.mode === "paint"));
                mode = "paint";
            }
            pick(kind === "object" ? { object: value } : kind === "field" ? { field: value || null } : value || null);
        }));
        // (A dropdown's options can't be hovered: what's chosen is spelled out under it.)
        const stormWords = () => {
            const storm = STORMS[root.querySelector("[data-storm]").value];
            root.querySelector("[data-storm-info]").textContent = storm ? stormInfo(storm, strikeFormula(canvas.scene)).lines[0] : "";
        };
        const fieldWords = () => {
            const element = root.querySelector("[data-scene-field]").value;
            root.querySelector("[data-field-info]").textContent = element ? fieldEffect(element).description : "";
        };
        stormWords();
        fieldWords();
        root.querySelector("[data-object-level]").addEventListener("change", (event) => {
            objectLevel = Math.max(1, Math.min(20, Math.round(Number(event.target.value)) || 1));
            event.target.value = objectLevel;
            root.querySelectorAll('[data-pick="object"]').forEach((button) => button.setAttribute("data-tooltip", tooltipText(objectInfo(OBJECTS[button.dataset.value], objectLevel))));
        });
        root.querySelector("[data-storm]").addEventListener("change", stormWords);
        root.querySelector("[data-scene-field]").addEventListener("change", fieldWords);
        const stormChange = () => {
            const key = root.querySelector("[data-storm]").value;
            setStorm(scene, key ? { key, count: Number(root.querySelector("[data-count]").value) || 1, look: root.querySelector("[data-storm-look]").value } : null);
        };
        root.querySelector("[data-scatter-go]").addEventListener("click", async () => {
            const label = await scatterGround(scene, root.querySelector("[data-scatter]").value);
            if (label) ui.notifications.info(`${label}: scattered.`);
        });
        root.querySelector("[data-storm]").addEventListener("change", stormChange);
        root.querySelector("[data-count]").addEventListener("change", stormChange);
        root.querySelector("[data-storm-look]").addEventListener("change", stormChange);
        root.querySelector("[data-scene-field]").addEventListener("change", (event) => setSceneField(scene, event.target.value ? { element: event.target.value } : null));
        const cycleChange = () => {
            const elements = root.querySelector("[data-cycle]").value.split(",").map((word) => word.trim().toLowerCase()).filter((word) => FIELD_ELEMENTS.includes(word));
            setCycle(scene, { elements, every: Number(root.querySelector("[data-every]").value) || 1 });
        };
        root.querySelector("[data-cycle]").addEventListener("change", cycleChange);
        root.querySelector("[data-every]").addEventListener("change", cycleChange);
        root.querySelector("[data-items]").addEventListener("click", async () => ui.notifications.info(`Made ${await createItems()} items.`));
    });
    return MODULE_ID;
}
