// The GM's Treat as on a roll's chat message: a small menu, for the active GM only, that runs the roll's target through one of the elements a
// roll can't name by itself (force, mind, spirit, time, body, music, space). Nothing is read from an actor's or a carried item's traits.

import { MODULE_ID } from "./foundry.js";
import { TREAT_AS, treatAs } from "./triggers.js";

const LABELS = { force: "Force", mind: "Mind", spirit: "Spirit", time: "Time", body: "Body", music: "Music", space: "Space" };

export function bindTreatAs(message, html) {
    if (!game.users.activeGM?.isSelf || message.flags?.[MODULE_ID]) return;
    const hasTarget = Boolean(message.flags?.pf2e?.context?.target?.token);
    if (!message.isDamageRoll && !(message.flags?.pf2e?.origin?.uuid && (hasTarget || message.actor))) return;
    const content = html.querySelector(".message-content") ?? html;
    if (content.querySelector(".pf2e-elements-treat")) return;
    const box = document.createElement("div");
    box.className = "pf2e-elements-treat";
    box.innerHTML = `<label data-tooltip="Elements (GMs only): treat this as hitting ${hasTarget ? "its target" : "the roller's square"} with an element the roll doesn't name. A card follows for you to Apply."><i class="fa-solid fa-droplet"></i> Treat as <select><option value="">…</option>${TREAT_AS.map((element) => `<option value="${element}">${LABELS[element]}</option>`).join("")}</select></label>`;
    const select = box.querySelector("select");
    select.addEventListener("change", async () => {
        const element = select.value;
        if (!element) return;
        select.disabled = true;
        try {
            const done = await treatAs(message, element);
            if (!done) ui.notifications.warn("Treat as: there's no token on a scene to work it on.");
            else if (done === "none") ui.notifications.info(`Treat as ${LABELS[element]}: nothing there reacts${element === "force" ? " (no loose square with free, unwalled ground beyond it)" : ""}, so no card.`);
        } catch (error) {
            ui.notifications.error(error.message);
            console.error(`${MODULE_ID} |`, error);
        } finally {
            select.value = "";
            select.disabled = false;
        }
    });
    content.appendChild(box);
}
