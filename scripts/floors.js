// Floors: inert surfaces (a wood floor, plain grass, a stone floor) that are there only for what reacts with them. Players never see them. A GM sees
// them only with the Floors button on (each GM's own choice, kept in their browser), or while painting on the Floors tab. They're drawn here,
// not by Foundry, so that a square on fire shows the fire alone: a bright flame over it, with the floor's color left out.

import { MODULE_ID, inLevel, levelOf, ruleSquaresOf, surfaceMaterial, surfaceRegions } from "./foundry.js";
import { SURFACES } from "../src/surfaces.js";

export const isFloor = (material) => Boolean(SURFACES[material]?.floor);
export const isFloorRegion = (region) => isFloor(surfaceMaterial(region));

let inspecting = false;
let overlay = null;
let pending = null;

// Whether this client draws floors now.
export const floorsShown = () => Boolean(game.user?.isGM) && (inspecting || game.settings.get(MODULE_ID, "showFloors"));

export function setInspecting(on) {
    if (inspecting === Boolean(on)) return;
    inspecting = Boolean(on);
    Hooks.callAll("pf2eElementsFloors");
    redrawSoon();
}

export function toggleFloors(on = !game.settings.get(MODULE_ID, "showFloors")) {
    return game.settings.set(MODULE_ID, "showFloors", Boolean(on));
}

// (A floor's name on its squares: the first word of its label, "Wood" for a wood floor.)
const shortName = (material) => String(SURFACES[material]?.label ?? material).replace(/\s+(floor|or brick floor)$/i, "").split(/\s+/)[0];
const BURNING = "burning";
const keyXY = (key) => key.split(",").map(Number);

// One texture each for a flame and for each floor's name, shared by every square that shows it.
const textures = new Map();
function textureOf(key, make) {
    let texture = textures.get(key);
    if (!texture || texture.destroyed || !texture.valid) {
        const text = make();
        texture = canvas.app.renderer.generateTexture(text, { resolution: 2 });
        text.destroy();
        textures.set(key, texture);
    }
    return texture;
}
// A flame drawn as a shape (no font to wait for): yellow, edged in black, with a black heart, so it reads on any floor and without color.
const flameTexture = (size) => textureOf(`flame:${size}`, () => {
    const h = size * 0.56;
    const w = h * 0.72;
    const flame = (g, scale) => {
        const H = h * scale;
        const W = w * scale;
        const top = (h - H) * 0.75;
        g.moveTo(0, top)
            .bezierCurveTo(W * 0.2, top + H * 0.25, W * 0.5, top + H * 0.42, W * 0.5, top + H * 0.68)
            .bezierCurveTo(W * 0.5, top + H * 0.9, W * 0.25, top + H, 0, top + H)
            .bezierCurveTo(-W * 0.25, top + H, -W * 0.5, top + H * 0.9, -W * 0.5, top + H * 0.68)
            .bezierCurveTo(-W * 0.5, top + H * 0.45, -W * 0.15, top + H * 0.35, 0, top)
            .closePath();
    };
    const g = new PIXI.Graphics();
    g.lineStyle(Math.max(3, size / 16), 0x000000, 1).beginFill(0xffeb00, 1);
    flame(g, 1);
    g.endFill().lineStyle(0).beginFill(0x000000, 1);
    flame(g, 0.42);
    g.endFill();
    return g;
});
const labelTexture = (name, size) => textureOf(`label:${name}:${size}`, () => {
    const font = Math.max(8, Math.round(size / 6));
    return new PIXI.Text(name, { fontFamily: "Signika, sans-serif", fontSize: font, fill: 0xffffff, stroke: 0x000000, strokeThickness: Math.max(2, Math.round(font / 4)) });
});

// Touching squares of one floor: a patch, named once, at its top-left square. (Hovering a square says what's on it.)
function patches(keys) {
    const left = new Set(keys);
    const out = [];
    for (const key of keys) {
        if (!left.has(key)) continue;
        left.delete(key);
        const patch = [key];
        for (let i = 0; i < patch.length; i++) {
            const [column, row] = keyXY(patch[i]);
            for (const next of [`${column + 1},${row}`, `${column - 1},${row}`, `${column},${row + 1}`, `${column},${row - 1}`]) if (left.delete(next)) patch.push(next);
        }
        out.push(patch);
    }
    return out;
}
const firstSquare = (patch) => patch.map(keyXY).reduce((best, each) => (each[1] < best[1] || (each[1] === best[1] && each[0] < best[0]) ? each : best));

let drawn = null;
function draw() {
    pending = null;
    if (!canvas.ready || !canvas.regions) return;
    const scene = canvas.scene;
    const level = levelOf(scene);
    const size = scene.grid.size;
    const regions = surfaceRegions(scene).filter((region) => inLevel(region, level));
    const burningRegions = regions.filter((region) => surfaceMaterial(region) === BURNING && region.object?.isVisible);
    const shown = floorsShown();
    const floorRegions = shown ? regions.filter(isFloorRegion) : [];
    // (Nothing that's drawn has changed: nothing to do. A region's hover or selection refreshes it often.)
    const signature = JSON.stringify([scene.id, level, size, shown, [...burningRegions, ...floorRegions].map((region) => [region.id, region._source.shapes.length, region.updatedAt ?? region._stats?.modifiedTime])]);
    if (signature === drawn && overlay && !overlay.destroyed && overlay.parent === canvas.regions) return;
    drawn = signature;
    if (!overlay || overlay.destroyed) {
        overlay = new PIXI.Container();
        overlay.eventMode = "none";
        overlay.zIndex = -1;
    }
    if (overlay.parent !== canvas.regions) canvas.regions.addChildAt(overlay, 0);
    for (const child of overlay.removeChildren()) child.destroy({ children: true });
    const burning = new Set(burningRegions.flatMap(ruleSquaresOf));

    if (floorRegions.length) {
        const fill = new PIXI.Graphics();
        const labels = new PIXI.Container();
        for (const region of floorRegions) {
            const material = surfaceMaterial(region);
            const color = Color.from(SURFACES[material].color);
            // (Under a fire, only the fire shows.)
            const keys = ruleSquaresOf(region).filter((key) => !burning.has(key));
            for (const key of keys) {
                const [column, row] = keyXY(key);
                fill.beginFill(color, 0.35).lineStyle(1, 0x000000, 0.35).drawRect(column * size, row * size, size, size).endFill();
            }
            const texture = labelTexture(shortName(material), size);
            for (const patch of patches(keys)) {
                const [column, row] = firstSquare(patch);
                const label = new PIXI.Sprite(texture);
                label.scale.set(0.5);
                label.alpha = 0.85;
                label.position.set(column * size + 3, row * size + 2);
                labels.addChild(label);
            }
        }
        overlay.addChild(fill, labels);
    }

    // A fire: a black-edged yellow flame in each square, for everyone who can see the fire, so it can be told apart without its color.
    if (burning.size) {
        const flames = new PIXI.Container();
        const texture = flameTexture(size);
        for (const key of burning) {
            const [column, row] = keyXY(key);
            const flame = new PIXI.Sprite(texture);
            flame.anchor.set(0.5);
            flame.scale.set(0.5);
            flame.position.set(column * size + size / 2, row * size + size / 2);
            flames.addChild(flame);
        }
        overlay.addChild(flames);
    }
}

export function redrawSoon() {
    if (pending) return;
    pending = requestAnimationFrame(draw);
}

// Foundry's own fill for a floor stays off (the Regions layer, where a GM edits regions by hand, still shows it): this module draws floors itself.
function wrapRegionVisibility() {
    const cls = CONFIG.Region.objectClass;
    let proto = cls.prototype;
    while (proto && !Object.getOwnPropertyDescriptor(proto, "isVisible")) proto = Object.getPrototypeOf(proto);
    const original = proto && Object.getOwnPropertyDescriptor(proto, "isVisible");
    if (!original?.get) return console.warn(`${MODULE_ID} | Floors: no Region visibility to wrap; Foundry draws them.`);
    Object.defineProperty(cls.prototype, "isVisible", {
        configurable: true,
        get() {
            if (!this.isPreview && !this.layer?.active && isFloorRegion(this.document)) return false;
            return original.get.call(this);
        }
    });
}

export function installFloors() {
    Hooks.once("setup", wrapRegionVisibility);
    for (const hook of ["canvasReady", "createRegion", "updateRegion", "deleteRegion", "refreshRegion", "activateRegionLayer", "deactivateRegionLayer"]) Hooks.on(hook, redrawSoon);
    Hooks.on("canvasTearDown", () => {
        overlay?.destroy({ children: true });
        overlay = null;
        drawn = null;
        for (const texture of textures.values()) texture.destroy(true);
        textures.clear();
    });
}
