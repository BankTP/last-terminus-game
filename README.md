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

## Controls (so far)

| Action | Input |
| --- | --- |
| Speed gear up / down | W / S (or the lever buttons) |
| Zoom | Mouse wheel |
| Pan camera | Hold right mouse button and drag |
| Recenter camera | F |
| Pause | Space |
| Headlight | L |

## Build order

1. Scene, isometric camera, lighting, ship driving over scrolling ground chunks
2. Rooms, walkable crew, steam pressure
3. Travel and auto-battle
4. Landing / scavenge scene
5. Station, market, upgrades
6. Polish, audio, balance

## Layout

- `src/main.ts` — renderer, main loop, input
- `src/scene/` — isometric camera, lighting
- `src/world/` — scrolling terrain chunks, particle puffs
- `src/ship/` — the land ship model and animation
- `src/ui/` — HUD
- `src/save.ts` — versioned localStorage save
