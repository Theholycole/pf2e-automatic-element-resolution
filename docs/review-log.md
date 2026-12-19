# Review log

Changes made from reviews, what each one taught, and the test that keeps it fixed.

## Milestone 1 (Astra's 12-19 review, findings 1–4)

**Floors.** Anything that happens on a floor carries that floor from the event to the card and to the paint: a hit's surface card, a region's turn-start hazard, oil painted on creatures, an area's objects. The GM's viewed floor is used only for what the GM aims or paints by hand. Height above ground is counted from the creature's own floor (15 ft upstairs is standing on the floor). Two floors with the same squares make two cards (the floor is in the card's once key).
- *Lesson:* `levelOf(scene)` without a token means "the floor in view". Every call that isn't the GM's own brush has to pass the event's floor.
- *Tests:* `test/flows.test.js`, the "floors:" tests.

**Objects.** A spell's area that has only been placed offers a burst card (Apply bursts it), since the player may move the area. 0 Hit Points, element damage that landed, and a confirmed burst's chain still burst at once. Every object lookup takes the floor. A card waiting for Apply doesn't hold the object, and Apply on an object that's already gone does nothing.
- *Tests:* "objects: an area upstairs…".

**Hidden creatures.** A card's hidden creatures go on a second card, whispered to the GMs, with the same rolled damage; the ground, burst and leave stay on the public card. A card that hits only hidden creatures is the GMs' entirely. The GM's roll for a hidden creature uses PF2e's `messageMode: "gm"`, and PF2e's "takes N damage" message for it is whispered before it's sent (preCreateChatMessage).
- *Lesson:* Foundry 14 and PF2e 8.6 call it `messageMode` ("public", "gm", "blind", "self"); `rollMode` is ignored without an error. PF2e whispers its damage message only with its secret-damage setting on.
- *Limit:* Foundry sends whispered messages and hidden tokens' data to every client; a player can't see them in chat or on the map, but a player reading the client's data can.
- *Tests:* "hidden creatures:" tests.

**Saves and Apply.** Everything that changes a card (a save's result, Apply, Leave, dropping a target) runs in one queue per card on the active GM's client, each step reading the card as the step before left it. Another GM's Apply is sent to the active GM over the module's socket. The ground and a burst happen on the first Apply only. The card shows who still has to roll and what Apply has done.
- *Lesson:* A card's state read before an `await` is stale by the time it's written back.
- *Tests:* "a card's queue:" tests.

**Rain.** The open sky is worked out once per scene and kept until walls, roofs (Suppress Weather regions) or the scene's size change. The round's puddles reuse it, and with puddles set to 0 nothing is built. On a bare 100 × 100 map one build takes about 60 ms; a heavy-rain round now takes 10–80 ms, where the old per-square rebuild would have been about 9,600 builds a round.
- *Tests:* "the open sky:" tests.
