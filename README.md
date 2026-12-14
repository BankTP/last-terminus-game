# Last Terminus — Web Demo

Roguelite resource-management game about a steam-powered land ship crossing a collapsed world.
This repository holds the web demo: Three.js + TypeScript, single page, localStorage saves,
all assets built from primitive geometry in code. The full game is planned for Godot, so the
demo favours simple code over long-lived architecture.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production build into dist/
```

## Controls

| Action | Input |
| --- | --- |
| Speed gear up / down | W / S (or the lever buttons) |
| Zoom | Mouse wheel |
| Pan camera | Hold right mouse button and drag |
| Recenter camera | F |
| Pause | Space |
| Headlight | L |
| Select crew | Click a crew member or their portrait |
| Send crew to a room | Click a room (or drag the portrait onto it) |
| Crew presets: travel / combat / repair | 1 / 2 / 3 |
| Cutaway / exterior view | C |
| Vent steam | V (needs someone in the boiler room) |
| Steam blast (clears Rustmites on the hull, costs 35 pressure) | Q |
| Steam split engine ↔ turrets | Slider under the gauge |
| Landing: queue resources to gather | Click resource piles (click again to remove) |
| Landing: team, recall, take off | Landing panel on the left |
| Sound on / off | M (or the settings button, bottom right) |
| Bloom / glow on / off (turn off on slow machines) | G (or the settings button) |

## Goal

Drive from Station A to Station B and buy one upgrade at B's shipyard. Hull 0 or losing the whole crew ends the run.

## Day and night

A full day lasts 7 minutes. At night the fog closes in, lamps and furnaces glow, and more
Rustmites and raiders come. Sound is generated live with WebAudio (no audio files); browsers
only start it after your first click or key press.

## Build order

1. Scene, isometric camera, lighting, ship driving over scrolling ground chunks
2. Rooms, walkable crew, steam pressure
3. Travel and auto-battle
4. Landing / scavenge scene
5. Station, market, upgrades
6. Polish, audio, balance

## Layout

- `src/main.ts` — renderer, main loop, input
- `src/scene/` — isometric camera, lighting, day/night cycle, bloom/vignette post-processing
- `src/audio/sound.ts` — procedural engine/steam/wind loops and sound effects
- `src/world/` — scrolling terrain chunks, particle puffs
- `src/ship/` — the land ship model and animation
- `src/ship/layout.ts` — rooms, doors, crew roster and presets (edit here to change the ship)
- `src/crew/` — crew figures, walking between rooms, assignment rules
- `src/sim/shipSim.ts` — steam pressure, fuel, room damage and repair; all numbers in `TUNING`
- `src/game/route.ts` — the demo route: nodes, distances, events, Ash Desert stretch
- `src/combat/combat.ts` — Rustmites, raider buggies, auto turrets, chase gauge; numbers in `COMBAT`
- `src/landing/landing.ts` — landing/scavenging: resource nodes, ground crew jobs, exposure, noise waves; numbers in `LANDING`
- `src/game/economy.ts` — station prices, the 4 demo upgrades and their effects
- `src/ui/` — HUD, pressure gauge, crew bar, room labels, route bar, dialogs
- `src/save.ts` — versioned localStorage save
