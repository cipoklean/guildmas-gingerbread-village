# Architecture — Gingerbread Village: Night of Lights (three.js)

A one-page 3D mini-game for Factory Guildmas Stop O, built with three.js
(vendored at `vendor/three.module.js`, loaded via import map — no CDN, no
network at runtime, no build step). Plain ES modules served as static files
(GitHub Pages). The whole visible page is a full-window WebGL canvas; the HUD
is a DOM overlay.

## Modules and ownership

| file                | owner     | responsibility                                                          |
|---------------------|-----------|-------------------------------------------------------------------------|
| main.js             | integrator | renderer, camera, loop, resize, pointer NDC. Agents never edit this file. |
| modules/scene.js    | scene agent | environment: sky, fog, stars, moon, aurora, snowfall, hills, pines, ground, lighting |
| modules/village.js  | village agent | house layout, 3D houses/decorations, lit-state visuals, raycast picking |
| modules/gameplay.js | gameplay agent | state, candy spawning/collection, economy, HUD, effects, win/restart |
| index.html, style.css | integrator | page shell, import map, HUD DOM |
| vendor/three.module.js | integrator | three.js r170, vendored — never edit |

## World layout (fixed)

- Ground plane at y=0. Six houses from `VILLAGE` stand on it, spread
  x ∈ [-6, 6], z ∈ [-1, 2.5]. `w`/`d` are footprint, `h` is body height
  (roof adds more on top).
- Camera: fixed diorama view, `PerspectiveCamera(45, aspect, 0.1, 200)` at
  `(0, 4.2, 12.5)` looking at `(0, 1.3, 0)`. No orbit controls; clicks matter.
- Candies fall from y≈9-11 to the ground inside the same x/z range.

## Shared state (created by gameplay.createState())

```js
{
  time: 0,              // seconds since start (main.js advances it)
  progress: 0,          // 0..1 fraction of houses lit — drives aurora intensity
  candies: 0,           // spendable currency
  totalCollected: 0,    // lifetime candy value collected
  houses: [{ x, z, w, d, h, variant, lit, cost }],
  spawned: [],          // active falling candies ({ mesh, vy, sway, ... })
  effects: [],          // transient effects (sparkle bursts, fireworks)
  won: false,
  hint: '...'
}
```

## Module contracts (exact signatures)

### scene.js — must not import sibling modules (three.js itself is fine)
- `initScene(scene)` — build everything once; own the lighting/mood
  (ambient + moonlight at minimum so houses read)
- `updateScene(dt, state)` — advance stars, aurora (intensity should follow
  state.progress), snowfall; nothing that edits game state

### village.js — must not import sibling modules
- `export const VILLAGE` — 6 descriptors `{ x, z, w, d, h, variant }` (keep the
  spread/band above if you adjust positions)
- `initVillage(scene, state)` — build house meshes/groups; tag every child
  mesh with `userData.houseIndex` so picking works
- `updateVillage(dt, state)` — per-frame visuals (chimney smoke, glow pulse,
  syncing emissive materials to `house.lit`)
- `pickHouse(ndcX, ndcY, camera, state)` — raycast against your house meshes;
  return `{ house, point }` (house = the state object) or `null`

### gameplay.js — may import VILLAGE from ./village.js, nothing else
- `createState()` — initial state (houses from VILLAGE plus lit/cost)
- `initGameplay(scene, state)` — one-time setup (candy pool, effect systems)
- `updateGame(dt, state, camera)` — spawn/move candies, age effects
- `onPointerDown(state, ndc, camera, pickHouse)` — collect candy
  (screen-space proximity: project candy world positions to NDC, nearest
  within ~0.045 wins) / light a house via `pickHouse` / restart when won
- `updateHUD(state)` — update the DOM HUD (`#hud-candy`, `#hud-houses`,
  `#hud-hint`, `#hud-win`)

## Game design (unchanged)

- Candies fall from the night sky: gumdrop +1, candy cane +2, star candy +3
  (rare). Click/tap to collect. Candy collection beats house clicks.
- Clicking a dark house lights it up if you can afford it (per-house
  escalating cost 8..18). Lit houses glow and get decorated.
- state.progress = fraction of houses lit; the aurora and sky respond to it.
- All houses lit → win: fireworks, message, click to restart.
- Target playthrough: 2–4 minutes. Mood: winter night.

## Rules for agents

- Edit only your own module. Helper files may go under `modules/<name>/`.
- Keep the exact export signatures; main.js depends on them.
- The stubs in each module keep the app runnable — replace their bodies, not
  the contract.
- three.js r170 (vendored, import as `import * as THREE from 'three'`).
  No other dependencies, no network, no loaders for external assets — build
  geometry and materials in code (CanvasTexture generated in JS is fine).
- Dispose meshes/geometries/materials you remove (the stubs show the pattern).
- `window.__game = { renderer, scene, camera, state }` is exposed in main.js
  for testing — use it in your browser verification, but never write game
  logic against it.
- Test in a real browser before opening your PR (see README); zero console
  errors is a hard requirement.

## Branch workflow

- Branch names: `scene`, `village`, `gameplay` (one per agent).
- Branch from the current main (three.js scaffold). Commit your module, push,
  open a PR against main, and message the orchestrator with the PR link.
