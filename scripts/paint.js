// The GM's Elements window: paint surfaces, place objects, choose the weather, lay fields, and make the items. Picking a surface, object or field
// and then clicking or dragging on the scene puts it down. Painting a square with what it already is clears it.

import { MODULE_ID, escapeHTML, levelOf, paintSquares, squareAt, strikeFormula, surfacesOf } from "./foundry.js";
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
let objectLevel = 1;

const pointOf = (event) => event.getLocalPosition?.(canvas.stage) ?? canvas.mousePosition;

function onDown(event) {
    if (picked === undefined || !canvas.ready) return;
    event.stopPropagation?.();
    const { x, y } = pointOf(event);
    const key = squareAt(canvas.scene, x, y);
    if (picked?.object) return placeObject(canvas.scene, picked.object, x, y, objectLevel);
    stroke = { keys: new Set([key]), clearing: Boolean(picked) && !picked.field && surfacesOf(canvas.scene).some((surface) => surface.material === picked && surface.squares.includes(key)), last: { x, y }, start: key, end: key };
    if (fill) drawPreview();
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
function onMove(event) {
    if (!stroke) return;
    const { x, y } = pointOf(event);
    if (fill) {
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
    const { clearing } = stroke;
    const keys = fill ? new Set(rectangleSquares(stroke.start, stroke.end)) : stroke.keys;
    stroke = null;
    clearPreview();
    if (picked && typeof picked === "object" && "field" in picked) return paintField(canvas.scene, [...keys], picked.field);
    // (Painting over the same surface clears only it, not a floor under it.)
    if (clearing) return paintSquares(canvas.scene, [...keys], null, { lasting, from: picked });
    // (Mixing: on each square, what's on top there and this one make together; a floor under it stays. See src/reactions.js mixPlan.)
    const level = levelOf(canvas.scene);
    const { mixes, left } = mix && picked ? mixPlan(picked, [...keys], surfacesOf(canvas.scene, level)) : { mixes: [], left: [...keys] };
    for (const { keys: here, to, from } of mixes) await paintSquares(canvas.scene, here, to, { lasting, from, level });
    if (left.length) await paintSquares(canvas.scene, left, picked, { lasting, level });
    if (mixes.length) ui.notifications.info(mixes.map(({ keys: here, to, from }) => `${SURFACES[picked]?.label ?? picked} on ${(SURFACES[from]?.label ?? from).toLowerCase()} made ${to ? (SURFACES[to]?.label ?? to).toLowerCase() : "nothing (both gone)"} (${here.length} ${here.length === 1 ? "square" : "squares"}).`).join(" "));
    const oiled = [...(picked === "oil" ? left : []), ...mixes.filter((each) => each.to === "oil").flatMap((each) => each.keys)];
    if (oiled.length) await onOilPainted(canvas.scene, oiled, level);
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
    listen(choice !== undefined);
}

// A choice's words, for hovering over it. Foundry reads a tooltip as HTML.
const tooltipText = ({ title, lines = [], traits = [], reactions = [] }) => [`<strong>${escapeHTML(title)}</strong>`, ...lines.map(escapeHTML), ...(traits.length ? [`Traits: ${escapeHTML(traits.join(", "))}`] : []), ...(reactions.length ? [escapeHTML(reactions.join(" \u00b7 "))] : [])].join("<br>");
const tooltip = (info) => `data-tooltip="${escapeHTML(tooltipText(info))}"`;
const objectTip = (object) => tooltip(objectInfo(object, objectLevel));
const fieldTip = (element) => tooltip({ title: fieldLabel(element), lines: [fieldEffect(element).description] });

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
        <section data-section="surfaces"><div class="pf2e-elements-grid">${surfaces}<button type="button" data-pick="surface" data-value="" ${tooltip({ title: "Erase", lines: ["Clears the surface from the squares you click or drag over."] })}>Erase</button></div><label ${tooltip({ title: "Fill an area", lines: ["Drag from one corner to the other to fill the rectangle between them. Off: a drag paints only the squares it crosses."] })}><input type="checkbox" data-fill ${fill ? "checked" : ""}> Fill an area</label><label ${tooltip({ title: "Mix with what's there", lines: ["Painting a surface onto another makes what the two make together, as their elements would: burning on a gale makes an ember cloud, water on burning puts it out. Off: the new surface covers the old one."] })}><input type="checkbox" data-mix ${mix ? "checked" : ""}> Mix with what's there</label><label><input type="checkbox" data-lasting ${lasting ? "checked" : ""}> Stays until something changes it</label><p>Click or drag on the scene. Painting a square with the same material clears it.</p></section>
        <section data-section="objects" hidden><label ${tooltip({ title: "Level", lines: ["Sets a placed object's burst damage and save DC. It starts at your party's level."] })}>Level <input type="number" min="1" max="20" data-object-level value="${objectLevel}"></label><div class="pf2e-elements-grid">${objects}</div><p>Click on the scene to place one. Each bursts when destroyed or when the right element reaches it.</p></section>
        <section data-section="weather" hidden><label ${tooltip({ title: "Elemental weather", lines: ["Each kind is described under the menu once it's picked."] })}>Elemental weather <select data-storm><option value="">None</option>${storms}</select></label><p class="pf2e-elements-note" data-storm-info></p><label>Strikes each round <input type="number" min="1" max="20" data-count value="${stormOf(scene)?.count ?? 2}"></label><p>Each new round, marked squares under the sky are hit, and new ones are marked for the next.</p><label ${tooltip({ title: "Starting ground", lines: ["Scatters surfaces over the bare squares right away, for the fight about to start. Each click adds more."] })}>Starting ground <select data-scatter>${Object.entries(STARTING_GROUND).map(([key, entry]) => `<option value="${key}">${entry.label}</option>`).join("")}</select></label><button type="button" data-scatter-go>Scatter it</button></section>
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
        // (One choice for surfaces and fields: both boxes show it.)
        root.querySelector("[data-mix]").addEventListener("change", (event) => { mix = event.target.checked; });
        root.querySelectorAll("[data-fill]").forEach((box) => box.addEventListener("change", (event) => {
            fill = event.target.checked;
            root.querySelectorAll("[data-fill]").forEach((other) => { other.checked = fill; });
        }));
        root.querySelectorAll("[data-pick]").forEach((button) => button.addEventListener("click", () => {
            root.querySelectorAll("[data-pick]").forEach((other) => other.classList.toggle("active", other === button));
            const { pick: kind, value } = button.dataset;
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
            setStorm(scene, key ? { key, count: Number(root.querySelector("[data-count]").value) || 1 } : null);
        };
        root.querySelector("[data-scatter-go]").addEventListener("click", async () => {
            const label = await scatterGround(scene, root.querySelector("[data-scatter]").value);
            if (label) ui.notifications.info(`${label}: scattered.`);
        });
        root.querySelector("[data-storm]").addEventListener("change", stormChange);
        root.querySelector("[data-count]").addEventListener("change", stormChange);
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
