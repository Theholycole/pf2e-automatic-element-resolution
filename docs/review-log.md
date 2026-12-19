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

## Milestone 1, round 2 (Astra's milestone-1 review: 6 findings)

**One barrel bursts once.** Every card that would burst an object claims it before any damage or paint; only one claim ever wins (the card group, or an at-once burst from 0 Hit Points or a chain). Losing cards, and their GMs' halves, say so and do nothing; a card whose object moved or is gone does nothing. The winning card keeps taking late saves after the barrel is gone.
- *Lesson:* "Does nothing if the object is gone" checked after the damage. A claim has to come before the first side effect, and has to cover every card made from the same plan.
- *Tests:* the three "one barrel" tests.

**Legacy paint.** A surface painted before the scene had floors (a region in no level) is still read on every floor, but before one floor's paint changes it, it's split into one region per floor. Environment terrain in no level isn't cut for one floor's paint. A spell area that doesn't name exactly one floor uses its caster's floor; with neither, nothing changes on its own and the GMs get a note.
- *Tests:* "legacy paint…".

**Thaw** needs the helper on the same floor, within 5 feet of height. *Test:* "thaw: …".

**Overlapping hidden damage.** The hidden-creature whisper is counted per creature, so two cards applying at once both whisper. *Test:* "hidden damage: two cards…".

**A second GM.** Apply and Leave, from the button or the API, run only on the active GM's client. Another GM's press is a request message whispered to the GMs; Foundry vouches for its author, so only a GM's request is done, and the request is removed. (The module socket is off again.)
- *Lesson:* a socket message's sender can't be trusted; a chat message's author can.
- *Test:* "a second GM: …".

**Hidden Escape.** A hidden creature's Escape roll uses `messageMode: "gm"`, as its prompt is whispered. *Test:* "a hidden creature stuck in the ice…".

## Milestone 2 (Astra's m1b review: 4 findings; initial review findings 5–8)

**A mixed burst (visible and hidden creatures in reach).** Both halves carry the ground and the burst; whichever is applied first does the world change once for the group (`groundDone` marked on both). The two halves share one queue, keyed by the plan's group, so neither waits on the other: the old per-card queues deadlocked when both were applied at once, because each held its own queue while queueing a write on the other's.
- *Lesson:* never await another card's queue while holding your own. Cards that change together share one lock.
- *Tests:* the four "mixed burst" tests.

**Cancelled cards** show only "Cancelled: <title>" and why: no damage line, ground line, status or buttons.

**Legacy Light split per floor:** each copy syncs its own lights, and a light whose floor or levels no longer match its region is made again.

**Mixing (5):** directional, only exposed top-layer surfaces mix, floors stay underneath, and the brush notifies each mix. *Test:* "mixing while painting…".

**Rain by floor (6):** only the top floor is under the sky; only that floor's Suppress Weather regions shelter; with another scene viewed and walls present the sky is unknown and nobody is soaked or dried. *Test:* "rain by floor…".

**Wind (7):** clouds expire first; only survivors move, keeping their age; two meeting keep the younger; off the map is gone. *Test:* "wind (review 12-19)…".

**Limned (8):** only Concealed is removed. Hidden stays (cover still hides), and the GMs get a note to check it. *Live check only.*

## Milestone 3 (Astra's m2 review: 5 findings; initial finding 9; furniture layer)

**Wind never deletes what it blows onto.** Furniture is now its own layer (floor, furniture, top), so a cloud lies over a table. A cloud only moves onto a square with nothing else on top; blocked, it stays put (resolved to a fixpoint, so a cloud moving out lets the one behind move in). Onto the same cloud's lasting square, it joins it.
- *Tests:* "wind onto something…".

**One cloud, one result.** tickSurfaces runs in a fixed order: age and expire, then wind moves the survivors with their ages, then rain and cold act on what's left where it is now. Freezing also reads the post-expiry state.
- *Lesson:* every weather step after the first must read the state the earlier steps produced, never the round's opening snapshot.
- *Test:* "rain and wind on an ember cloud…".

**The sky uses the top floor's walls.** Foundry's testCollision defaults to the viewed Level, so the top Level document is passed. *Test:* "the sky is tested against the top floor's walls…".

**Wet follows movement and shelter.** moveToken, wall changes (doors) and Suppress Weather region or behaviour changes re-run syncRain from the cached sky. *Live check.*

**Linked cards past 60 messages.** Group and competing-preview lookups scan the whole chat log, so links survive chatter and reloads. *Test:* "a mixed burst stays linked past 60 chat messages…".

**Inline spell areas (9).** With only an item UUID, traits, slug and name come from the item. A shape with neither does nothing. *Test:* "spell areas (review 12-19, finding 9)…".

**Wet on moving between floors (live).** moveToken doesn't fire for a change of floor alone, so rain refreshes on updateToken (x, y, level, elevation, size). And while a token moves, Foundry 14's prepared `level` lags behind its stored one, so `levelOf` reads `_source.level`, as `creatureOf` already did for x, y and elevation.
- *Lesson:* in update hooks, read a token's stored (`_source`) position and floor, not its prepared one.
- *Test:* "a token moving between floors counts on its new floor at once…".
- *Live:* ground 0, up 1, down 0, up 1; walked under a new upstairs roof 0, out 1, back under 0; roof removed 1.

## Milestone 4 (Astra's m3 review: my share, 1 finding; initial findings 10–12)

**Rain Wet after quick moves.** syncRain runs one at a time per scene. A call while one is running asks for one more run afterwards, which reads the state as it is then, so the last place a creature moved to decides. Only rain-owned Wet is added or removed.
- *Lesson:* a refresh triggered by events must coalesce into "one more run on the latest state", never run alongside an older one.
- *Test:* "rain Wet after quick moves…" covers a slow add then moving down, a slow remove then moving up, and Wet from a potion kept.

## Milestone 5 (Astra's m4 review: 4 standards, 5 spec; plus the wall fix)

- **Undo works square by square.** It records what the stroke's own squares held on its floor (surfaces, ages, lasting, environment cover) before and after. Undo restores only those squares, and refuses if they no longer match what the stroke left. A stroke that changes nothing leaves no Undo entry.
  - *Lesson:* undo by diffing your own footprint, never by rewinding whole documents another writer shares.
  - *Tests:* "Undo (review m4 S1)…".
- **Spell areas.** When an area moves or changes floor, its floor and squares are recomputed together. An area on several floors, or on a floor that's gone, is dropped. Footprint writes are queued per scene and read the latest list.
  - *Lesson:* every read-modify-write of a shared flag goes through one queue.
  - *Tests:* "Spell areas (review m4 S2, S3)…".
- **A stroke keeps the brush it began with.** Options are captured at pointer-down (or at the call), and strokes and Undo run one at a time.
  - *Test:* "A stroke keeps the brush…".
- **Erase this surface cuts only that material's environment terrain.**
  - *Test:* "Erase this surface only takes…".
- **Ignite fuel uses exposed solids.** Stone or metal furniture shelters a floor, steam counts as wet, and a cloud in the top slot is skipped with its name.
  - *Rules test:* "Ignite fuel respects cover".
- **Hurricane look.** When the environment module releases its look, syncStormLook runs again.
  - *Test:* both orders. That test drives syncStormLook itself, so the hook is covered by a live check.
- **Saved spell areas.** The list shows name, floor, size and time, and updates while the window is open. Picking an area previews it, with changed squares bright and skipped squares grey. Use asks for confirmation first.
- **Walls stop lightning.** `bodyFrom(…, blocked)`, used only for conduct rows. `wallTest(scene, level)` checks the struck floor's Level, and a diagonal step is blocked by its own line or by an L-shaped wall. Off the viewed scene it returns null (no blocking).
  - *Test:* "Lightning doesn't pass a wall…".
