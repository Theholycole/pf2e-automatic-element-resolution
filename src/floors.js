// Floors annotate map art. They share reaction rules, never terrain effects, with active surfaces.
// Keep the three original keys so old regions, undo snapshots and macros still work.
const floor = (element, label, color, properties = {}) => ({ floor: true, element, label, color, ...properties });
export const FLOORS = {
    grassfloor: floor("wood", "Grass", "#72ad52", { flammable: true }),
    woodfloor: floor("wood", "Wood floor", "#a0713f", { flammable: true, manMade: true }),
    stone: floor("earth", "Stone or brick floor", "#9a948a", { manMade: true }),
    metal: floor("metal", "Metal floor", "#8a8f98", { conducts: true, manMade: true }),
    waterfloor: floor("water", "Water floor", "#3f7fd6", { conducts: true }),
    coldfloor: floor("cold", "Ice floor", "#9fd8ee"),
    firefloor: floor("fire", "Fire floor", "#e0602a"),
    airfloor: floor("air", "Air floor", "#bcd6e6"),
    electricityfloor: floor("electricity", "Electricity floor", "#e0bc33", { conducts: true }),
    acidfloor: floor("acid", "Acid floor", "#9bbf2f"),
    poisonfloor: floor("poison", "Poison floor", "#7c9a3a"),
    darknessfloor: floor("darkness", "Darkness floor", "#514e87"),
    lightfloor: floor("light", "Light floor", "#f3e7a1"),
    voidfloor: floor("void", "Void floor", "#85609e"),
    vitalityfloor: floor("vitality", "Vitality floor", "#b7e38f"),
    holyfloor: floor("holy", "Holy floor", "#ffe49b"),
    sonicfloor: floor("sonic", "Sonic floor", "#92b6f0"),
    forcefloor: floor("force", "Force floor", "#7e94d6"),
    mindfloor: floor("mind", "Mind floor", "#d98cc2"),
    spiritfloor: floor("spirit", "Spirit floor", "#a69ec8"),
    bodyfloor: floor("body", "Body floor", "#bd7966"),
    musicfloor: floor("music", "Music floor", "#b287d6"),
    spacefloor: floor("space", "Space floor", "#7381c9"),
    timefloor: floor("time", "Time floor", "#43b7ae")
};

// Permit only explicit contacts. A cold floor isn't slippery, a fire floor isn't burning,
// and a void floor must never turn into damaging deathly ground on a timer.
export const FLOOR_CONTACTS = {
    grassfloor: ["ignite-plants", "dry-straw", "tangle", "bloom", "wilt", "water-grass", "eat-plants"],
    waterfloor: ["conduct", "boil", "freeze", "mud", "drink", "foul-water"],
    electricityfloor: ["conduct"],
    coldfloor: ["melt", "crush", "shatter", "shatter-sound"],
    firefloor: ["quench-coals", "chill-coals", "fan-coals", "smother-coals"],
    airfloor: ["fan", "freeze-gale"],
    acidfloor: ["dilute", "soak-up", "freeze-acid", "still-acid"],
    darknessfloor: ["dispel-darkness"],
    lightfloor: ["dispel-light"],
    voidfloor: ["cleanse", "restore"],
    vitalityfloor: ["wither", "shade"]
};
