# PF2e Automatic Element Resolution

This Foundry VTT module for PF2e makes the battlefield react to elements. Everything it does is homebrew.

## Surfaces

Open **Elements** from the token tools, pick an action and a surface, and click or drag on the scene. The actions: **Paint** puts the surface down; **Erase this surface** takes only that surface off; **Clear all** takes everything off; **Ignite fuel** sets plants, oil, and a wood table or wood floor with nothing over them alight, and skips wet squares and squares with no fuel; **Douse** puts out fire. **Undo** puts back the last stroke on the scene. The brush is squares, a rectangle (drag corner to corner) or a circle of a radius in feet from the nearest grid intersection, which covers a burst's squares and, with Ignite or Douse, shows which squares will change before you click. Under the brush, the window lists what's on the square, floor first. A square has three layers, each changed on its own: a floor (wood, stone, metal), furniture standing on it, and what's on top (liquids, plants, fire, clouds), so oil can lie on a wood table on a stone floor; a reaction that changes a lower layer, like fire burning a table, takes it away. **Spell area** uses one of the last spell areas placed on the scene with the brush's action, on its floor: Ignite fuel under a Fireball, say. It only paints, so nothing bursts again. On a scene with levels, each level has its own surfaces and fields, and the weather falls on the top level. **Mix with what's there** (on by default) makes painting a surface onto another on top give what the two make together, as their elements would: burning on a gale makes an ember cloud, water on burning puts it out. Untick it to cover what's there instead. Hovering over a choice says what it does. Touching squares of one material count as one body. Fields keep **Fill an area** for a rectangle.

Hovering over a square says what's on it: its surface or field, its rules, its traits and what elements do to it. Each client can turn this off in the module's settings.

## Reactions

When an element touches a surface or a creature, a card proposes what happens. Each creature rolls its own save from the card, and the GM's Apply does the rest. The card says who still has to roll; press Apply again for those who roll later, and the ground changes only on the first Apply. Creatures you've hidden never appear on a card everyone sees: they get a card of their own, whispered to the GMs, and their rolls and damage messages stay with the GMs too. On a scene with levels, what happens on one floor stays on that floor, whichever floor you're looking at.

| Element | Touches | What happens |
| --- | --- | --- |
| Electricity | Water or metal | Half the damage to everyone else on it within 30 feet, basic Reflex; −1 in metal armor |
| Fire | Oil | It burns: environmental damage, basic Reflex, 1d6 persistent fire on a failure |
| Fire | Plants | It burns |
| Fire | Water | It boils into steam |
| Fire | Ice | It melts to water |
| Water | Burning ground | The fire goes out and leaves water |
| Cold | Burning ground | The fire goes out |
| Cold | Water | It freezes; Reflex or stuck in the ice for those standing in it: immobilized until they Escape against the same DC, from a button on the chat card, or the ice breaks, melts or is left behind |
| Air | Steam | It blows away |
| Water | A creature | Wet: fire resistance 2, −1 to saves against electricity, for 1 minute |
| Fire | A wet creature | It dries off |
| Cold | A wet creature | Reflex, or −10 feet of Speed for a round (immobilized on a critical failure) |

To hit the ground with something single-target, like a Strike or a one-target spell, use **Aim at the ground** on its damage roll or its card, then click a square. Only that square reacts to its element, even with nobody standing on it. Range isn't checked, and neither is the attack roll: that's the GM's call. Escape cancels.

An element only changes the squares it touches: the one it's aimed at, those under a creature it hits, or those its area covers. Four things go further: lightning runs through water or metal, fire goes through all of the oil at once, a poison cloud explodes all at once, and air moves a whole cloud.

Fliers don't touch the ground's surfaces. Reach, lightning's share, burst damage and the DC on surfaces are world settings.

Air spreads fire to what can burn beside it, dries mud and clears snow. From the element chart: earth turns water to mud, smothers fire and crushes ice to rubble; plants drink up water; water grows plants into a thicket; cold and poison kill plants back; metal and sonic shatter ice; acid eats metal; light and darkness cancel each other; light and vitality clear deathly ground; void and darkness wither living ground. Air and poison destroy brambles, air and wood remove broken glass, and void stills an acid pool. Electricity sparks oil and poison clouds and conducts through mud. Fire bakes mud dry and flashes dust into flame. Water washes away oil. Void and acid kill plants, and acid eats wood too. Earth soaks up oil and acid and smothers coals. Cold freezes mud to rubble and oil and acid to ice. Poison fouls water into sewage. Wood roots grass in mud, rubble and sand, and vitality blooms thicket, brambles and mud into flowers. A world setting lets the chart decide pairs with no reaction of their own.

## What surfaces do

| Surface | While it's there |
| --- | --- |
| Ice | GM Core's ice: difficult terrain, off-guard, Balance to move on it |
| Plants | GM Core's light undergrowth: difficult terrain, and a creature can Take Cover |
| Oil | Grease: Balance to move onto it, with Reflex or Acrobatics, unless it Steps or Crawls |
| Steam | Mist: concealed inside it |
| Burning ground | 1 fire damage for each square entered and at each turn's start, and 1d6 persistent fire (a card each time) |
| Thicket | GM Core's heavy undergrowth: greater difficult terrain and cover |
| Mud | GM Core's shallow bog: difficult terrain |
| Rubble | GM Core's rubble: difficult terrain |
| Darkness | Dark on the map (it sets the darkness level), so tokens without darkvision can't see into it; blinded inside it without darkvision |
| Low light | Dim on the map; concealed inside it, and observers with low-light vision or darkvision see it normally |
| Deathly ground | 1d2 void damage for each square entered and at each turn's start (a card each time; the undead aren't affected) |
| Living ground | Heals 1 at the end of a creature's turn inside it; undead aren't healed |
| Light | Bright light on the map, one light on each square; limned inside it: it can't be concealed |
| Sand, snow | GM Core: difficult terrain |
| Brambles | 3d6 piercing damage for each square entered, and difficult terrain |
| Broken glass | 1d2 piercing damage for each square entered |
| Tall grass, dust cloud | Concealed inside it |
| Flowers | Heals half a creature's level (at least 1) at the end of its turn inside them; undead aren't healed |
| Lava | 3d6 fire damage for each square entered and at each turn's start, 2d6 persistent fire, and difficult terrain |
| Acid pool, ember, poison, death and frost clouds | 1d2 damage of that type for each square entered and at each turn's start; frost fog conceals too |
| Gale | Difficult terrain for fliers, −1 to ranged attacks from inside |
| Water | Nothing until an element touches it |
| Metal floor | Conducts lightning; acid eats it |
| Wood floor | Plain to walk on; catches fire, and fire spreads across it. Air, water and cold don't change it |
| Straw | As wood floor, but fire spreads to it on a DC 6 flat check; air scatters it |
| Stone or brick floor | Plain to walk on and doesn't burn; earth, sonic and acid break it into rubble |
| Sewage | Difficult terrain, 1d2 poison for each square entered and at each turn's start; conducts lightning; fire boils it into a poison cloud, cold freezes it, plants drink it, vitality cleans it to water |
| Wood, stone and metal furniture | Difficult terrain. Wood burns like a wood floor, stone breaks like a stone floor, and metal conducts and corrodes like a metal floor |
| Forge coals | 1d2 fire for each square entered and at each turn's start, and never burns out; water or cold puts them out to rubble, air fans them into burning ground |

Furniture, straw, sewage and forge coals are hidden from players by default, since the map's art shows them. They still work the same, and a world setting shows them.

### Floors

The **Floors** tab paints what the ground is made of, with no effect of its own: **Grass** (plain grass, which burns but isn't difficult terrain and gives no concealment, unlike tall grass), wood, stone or brick, metal, and a floor for every other element. Elements react with a floor as they would with that element: fire catches on grass or a wood floor, lightning runs along a metal or water floor, cold freezes a water floor. A floor is never difficult terrain, never hurts, gives no condition, and doesn't age away. The brush, Undo and Spell area work on floors as on everything else, and a floor sits under the environment module's terrain, so ice over a grass floor is still ice.

Players never see floors, whatever the world setting, and hovering a square never names one for them. You see them on the Floors tab while it's open, or with the **Floors** button beside **Elements** in the token tools, which shows or hides them on your screen only and is off by default. Each floor's patch is named on its top-left square; hover any square for the rest. A square on fire shows a black-edged yellow flame for everyone, and its floor's color is left out, so a fire can be told from a wood floor without telling the colors apart.

Damaging ground is set by Combat Simulator ratings: plain hazards, burning ground, brambles and lava rate as a typical spell at levels 5, 9, 13 and 17, for two foes making one 25-foot Stride. Their damage doesn't change with level.

Painting oil where a creature stands gives it a card: Reflex or Acrobatics, or fall prone, as Grease.

## Each round

When a combat's round ends, the GM gets one card for what the ground does:

- Fire burns out after 3 rounds, puddles dry after 10, and steam fades after 2.
- Each burning square has a DC 11 flat check to catch each square of oil or plants next to it. Fire spreading into a square with something on top that it mixes with makes that mix instead, like a gale over a wood floor becoming an ember cloud.

Tick **Stays until something changes it** when painting something permanent, like a stream, and it won't run out. The numbers are world settings. Time only passes in combat.

Water effects' cards offer **Leave a puddle**.

## Creatures change the ground

A creature carries an element if it has that trait, an effect with that trait, or persistent damage of that type. Wet counts as water, Frozen as cold, Shocked as electricity and Limned as light, so a Wet creature thickens plants and puts out fires as it walks, unless it's only Wet from rain. Each square it moves through or starts its turn on reacts: a fire creature or a burning one lights plants and oil, boils water and melts ice, while bare ground doesn't change. Fliers leave the ground alone. It happens on its own unless someone else has to roll, and a world setting makes it ask first.

## With the environment module

It's optional. When it's on:

- Its heavy rain soaks unsheltered creatures, which stay Wet while it lasts, and any wet precipitation puts out fires at the end of the round and stops them spreading (GM Core: wet precipitation douses flames).
- Heavy rain or worse also leaves puddles on bare squares each round (3 by default, a world setting), on the round's card.
- Weather counts as its element on what's under the sky, on the round's card: wet precipitation acts as water, so plants and grass thicken, sand turns to mud and acid dilutes, and snow or severe cold acts as cold, so plants die back. Wet from rain doesn't change tiles as creatures walk, since the rain already did. Wind doesn't act as air beyond carrying clouds, and heat doesn't act as fire.
- Rain only falls under the sky: squares open to the map's edge past the walls, and not in Foundry's Suppress Weather regions. Inside, creatures stay dry and fires keep burning. A map walled right round counts as indoors.
- Its terrain counts as surfaces: ice, undergrowth and hedges, and flames can change, with a hole cut in its region where they do. Its deep and flowing water conducts lightning but doesn't change.

See `docs/design.md` for how it works.

## States that reward setting things up

- **Oil:** moving through oil, starting a turn in it, or having it painted under you adds a stack. A stack of any size is a −5-foot status penalty to Speeds. The next fire damage turns every stack into 1d6 persistent fire each, so 3 stacks is 3d6. Water washes it off. Casting Grease or throwing Oil (1 pint) offers to make it: Grease has no area in PF2e's data, so its card lays 4 squares at your target, or you paint them.
- **Wet + lightning:** a Wet creature takes double conducted damage, and anyone who fails is Shocked (−2 to AC and saves against electricity for 2 rounds).
- **Wet + cold:** Reflex, or Frozen 1, 2 or 4 by degree. Frozen is a −5-foot status penalty to Speeds per point; an Interact lowers it by 4 (the Frozen card has a button for it, for its owner or a player with a creature next to it), and fire thaws it at once.
- **Light:** Limned, so it can't be concealed: Concealed is taken off if it's added, or already there. Hidden stays (cover still hides it), and the GMs get a note to check it. Darkness removes Limned.
- **On fire:** water puts out persistent fire.

## Forced movement on ice

A forced move that begins on ice goes as far again, on a card. A GM's drag of a creature out of its turn gets the card too, in case it was forced.

## Clouds and air

Ember, poison, death, frost and dust clouds and steam sit at every height and fade after 3 rounds (a world setting). Air moves the whole cloud 10 feet away from its source, or scatters it if there isn't one, and the environment module's wind carries them each round. Water turns embers to steam, fire explodes a poison cloud, and life or healing clears a death cloud. A gale is difficult terrain for fliers and −1 to ranged attacks from inside it.

## Leaving surfaces, Sow and Harvest

An area effect's card offers to leave its element's surface: Sow for wood and plants, rubble for earth, ice for cold, and so on. This works for any spell with the trait. A wood or plant effect on standing plants offers Harvest: thorns burst from them for piercing damage, basic Reflex, and the plants are gone. **Items** makes Sowing Seeds, a Harvest Charm and a flask for each surface.

## Objects

**Objects** has a barrel and something natural for each of 15 elements, like an oil barrel and a pitch pine, or a poison barrel and a choke fungus. Each is a PF2e hazard with real Hardness and Hit Points (Hardness 5 and 20 HP, or Hardness 10 and 40 HP for stone), so ordinary hits rarely break one. The right element bursts it every time, even for 1 damage, and so does reaching 0 Hit Points, however that happens: its surface goes down at once, the object is gone, and what it reaches that it sets off bursts too. A spell's area that's only been placed doesn't burst anything yet, since the player may still move it: its card waits for your Apply. A card follows for the basic Reflex save of those nearby and its damage. Set its level in the Objects tab, which starts at your party's: its damage and DC follow that level, so a burst catching 2 creatures rates about as a typical spell of that level in the Combat Simulator's scale, and one catching 3 does better. A burst can set off the next object.

## Elemental weather

**Weather** picks lightning, meteors, hail, acid rain, whirlwinds, tremors, thorns, poison, death, sunbeams or a firestorm. Reckoning marks one more square each round for spirit damage, and a solar flare hits 15 feet for fire and dazzled on a failure. Strikes, lit oil, Harvest and exploding clouds all scale with the party's level, unless a world setting picks a fixed damage category (then strikes deal double it). Each new round, marked squares under the sky are hit and new ones are marked, so everyone has a round to get clear or lure someone in. The environment module's thunderstorm brings lightning by itself.

Some kinds have no marks. Each acts under the sky:

- **Gusts:** each round the wind pushes everything 5 feet, all the same way.
- **Hurricane:** the same, with Fortitude: 30 feet on a failure (prone on a critical failure), 5 on a success, none on a critical success. With **Look** on Automatic it shows Foundry's rain storm on the scene, and the scene's own look comes back when it ends, unless you've picked another one since. While the environment module shows a look of its own, that one stays.
- **Biting swarm:** at the end of each creature's turn, a 50% chance of piercing damage by level and 1d4 bleed.
- **Madness:** each round each creature has a 25% chance of a Will save, or it's confused until the end of its next turn.
- **Holy day:** the whole scene is a holy field: a light field that heals half a creature's level (at least 1) at the end of its turn, unless it's undead.
- **Wandering twisters:** each round a new twister appears and those there wander 10 feet. A twister deals 1d2 bludgeoning on entering and at each turn's start.

**Starting ground** on the same tab scatters overgrowth, fires, a flood, an oil spill, rubble or a lava pool over the bare squares, with one click. Snow and severe cold freeze standing water, severe heat dries it twice as fast, and a firestorm's fires don't burn out.

## Elemental fields

**Fields** covers the whole scene or a marked area you paint. A square holds one field, and a marked one takes over from the scene's inside it. Inside, an element's effects deal half your level (at least 1) more as a status bonus, and you get that much resistance to it and that much weakness to whatever beats it on the element chart: a fire field means water and earth hurt more. A **neutral field** removes all weaknesses and resistances inside it. Fields can cycle through elements every few rounds, so holding the right ground is worth fighting for.

## Weakness to the ground

A creature weak to a surface's trait takes damage equal to that weakness when it moves through the surface or starts its turn there, on a card (its highest such weakness, for each square moved through, or once for a turn). Ground that deals damage has this on its own card instead: its highest weakness and resistance to the damage type or the ground's traits count for each square entered. So wood resistance helps in brambles, and poison or acid resistance helps in an acid pool. That covers fields too. Personal Rain Cloud does the same for water; extending it to every surface is homebrew.

| Surface | Traits |
| --- | --- |
| Water, steam | Water |
| Ice | Cold, water |
| Mud | Water, earth |
| Rubble | Earth |
| Plants, thicket | Plant, wood |
| Metal | Metal |
| Light | Light |
| Living ground | Vitality |
| Sand | Earth |
| Snow, frost fog | Cold, water |
| Brambles, tall grass, flowers | Plant, wood |
| Gale | Air |
| Dust cloud | Earth, air |
| Acid pool | Poison |
| Broken glass | Earth |
| Straw | Plant, wood |
| Sewage | Water, poison |
| Wood furniture | Wood |
| Stone furniture | Earth |
| Metal furniture | Metal |

Burning, ember, poison and deathly ground have those damage types, so the same counting applies to them. Floors never do this.

## Undoing a move

Ctrl-Z on a move puts back the squares a creature's trail changed and removes that move's unapplied cards. Damage and conditions already applied stay, and the record of moves lasts until the page reloads.

## Credits

Elemental interactions adapted from Battlezoo Eldamon (Pathfinder) © 2024, Skyscraper Studios, Inc.; Author: Mark Seifter. Used under the ORC License. This module contains none of its text or art.

## Install

It needs [PF2e Automation Core](https://github.com/Theholycole/PF2e-Automation-Core) 0.7.8 or later.
