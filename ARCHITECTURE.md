# Architecture — Gingerbread Village: Night of Lights

A one-page canvas mini-game for Factory Guildmas Stop O. No build step, no
external assets, no network calls, no dependencies. Plain ES modules served as
static files (GitHub Pages). Logical resolution is 1280×720, scaled by CSS;
pointer coordinates are mapped in main.js.

## Modules and ownership

| file                | owner     | responsibility                                                          |
|---------------------|-----------|-------------------------------------------------------------------------|
| main.js             | integrator | game loop, input routing, render order. Agents never edit this file.   |
| modules/scene.js    | scene agent | night sky, aurora, stars, moon, snowfall, hills, pines, ground         |
| modules/village.js  | village agent | house layout, house and decoration drawing, hit-testing             |
| modules/gameplay.js | gameplay agent | state, candy spawning/collection, economy, HUD, effects, win/restart |
| index.html, style.css | integrator | page shell                                                            |

## Shared state (created by gameplay.createState())

```js
{
  time: 0,              // seconds since start (main.js advances it)
  progress: 0,          // 0..1 fraction of houses lit — drives aurora intensity
  candies: 0,           // spendable currency
  totalCollected: 0,    // lifetime candy value collected
  houses: [{ x, y, w, h, variant, lit, cost }],  // geometry from VILLAGE
  spawned: [],          // active falling candies
  effects: [],          // transient visual effects (sparkles, fireworks)
  won: false,
  hint: '...'
}
```

## Render order (fixed in main.js)

sky → aurora → celestial (stars, moon) → backdrop (hills, pines, ground) →
village → candies → effects → foreground snow → HUD

## Module contracts

### scene.js — must not import from sibling modules
- `initScene(W, H)` — called once with the logical canvas size
- `updateScene(dt, state)` — advance animations (snow, twinkle, aurora drift)
- `renderSky(ctx, state)` — full-canvas background layer
- `renderAurora(ctx, state)` — aurora; intensity should scale with state.progress
- `renderCelestial(ctx, state)` — stars and moon
- `renderBackdrop(ctx, state)` — distant hills, pine trees, snowy ground
- `renderForeground(ctx, state)` — foreground snowfall overlay (in front of houses)

### village.js — must not import from sibling modules
- `export const VILLAGE` — array of 6 house descriptors `{ x, y, w, h, variant }`
- `renderVillage(ctx, state)` — draw every house from state.houses; lit houses
  get warm glowing windows and candy decorations
- `houseAt(x, y, state)` — returns the house object from state.houses under the
  point, or null

### gameplay.js — may import VILLAGE and houseAt from ./village.js, nothing else
- `createState()` — builds the initial state (houses from VILLAGE plus lit/cost)
- `updateGame(dt, state)` — spawn and move candies, age effects
- `onPointerDown(x, y, state)` — collect candy / light a house / restart when won
- `renderCandies(ctx, state)`, `renderEffects(ctx, state)`, `renderHUD(ctx, state)`

## Game design

- Candies fall from the sky: gumdrop +1, candy cane +2, star candy +3 (rare).
  Click/tap to collect.
- Clicking a dark house lights it up if you can afford it (per-house escalating
  cost). Lit houses glow and get decorated.
- state.progress = fraction of houses lit; the aurora and sky respond to it.
- All houses lit → win: fireworks, message, click to restart.
- Target playthrough: 2–4 minutes.
- Mood: winter night — deep blues, warm amber window light, snow everywhere.

## Rules for agents

- Edit only your own module. Helper files may go under `modules/<name>/` and be
  imported by your module.
- Keep the exact export signatures; main.js depends on them.
- The stubs in each module keep the app runnable — replace their bodies, not
  the contract.
- Vanilla canvas 2D only. No dependencies, external fonts, or images. Must run
  offline.
- Test in a real browser before opening your PR (see README). Include a
  screenshot of your module in action in your report message.

## Branch workflow

- Branch names: `scene`, `village`, `gameplay` (one per agent).
- Commit to your branch, push, open a PR against main, and message the
  orchestrator with the PR link.
