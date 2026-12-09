// gameplay.js — game state, candy economy, HUD, effects, win and restart.
// Owner: gameplay agent (branch `gameplay`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// gameplay.js may import VILLAGE and houseAt from ./village.js, nothing else.

import { VILLAGE, houseAt } from './village.js';

const HOUSE_COSTS = [8, 10, 12, 14, 16, 18];
const CANDY_TYPES = [
  { kind: 'gumdrop', value: 1, color: '#7ecb6f' },
  { kind: 'cane', value: 2, color: '#e05a5a' },
  { kind: 'star', value: 3, color: '#ffe066' },
];
const CLICK_RADIUS = 34;
const SPAWN_EVERY = 1.1; // seconds

let spawnTimer = 0;

export function createState() {
  return {
    time: 0,
    progress: 0,
    candies: 0,
    totalCollected: 0,
    houses: VILLAGE.map((h, i) => ({ ...h, lit: false, cost: HOUSE_COSTS[i] ?? 12 })),
    spawned: [],
    effects: [],
    won: false,
    hint: 'Collect falling candy, then click a dark house to light it up',
  };
}

export function updateGame(dt, state) {
  if (state.won) return;
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnTimer = SPAWN_EVERY * (0.7 + Math.random() * 0.6);
    const r = Math.random();
    const type = r < 0.62 ? CANDY_TYPES[0] : r < 0.92 ? CANDY_TYPES[1] : CANDY_TYPES[2];
    state.spawned.push({
      x: 40 + Math.random() * 1200,
      y: -30,
      vy: 60 + Math.random() * 40,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 1.5 + Math.random() * 2,
      type,
    });
  }
  for (const c of state.spawned) {
    c.y += c.vy * dt;
    c.sway += c.swaySpeed * dt;
    c.x += Math.sin(c.sway) * 24 * dt;
  }
  state.spawned = state.spawned.filter((c) => c.y < 760);
}

export function onPointerDown(x, y, state) {
  if (state.won) {
    Object.assign(state, createState());
    return;
  }
  // 1) collect a candy
  let best = null;
  let bestD = CLICK_RADIUS;
  for (const c of state.spawned) {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d <= bestD) {
      best = c;
      bestD = d;
    }
  }
  if (best) {
    state.spawned = state.spawned.filter((c) => c !== best);
    state.candies += best.type.value;
    state.totalCollected += best.type.value;
    return;
  }
  // 2) light a house
  const house = houseAt(x, y, state);
  if (house && !house.lit && state.candies >= house.cost) {
    state.candies -= house.cost;
    house.lit = true;
    state.progress = state.houses.filter((h) => h.lit).length / state.houses.length;
    if (state.houses.every((h) => h.lit)) {
      state.won = true;
      state.wonAt = state.time;
    }
  }
}

export function renderCandies(ctx, state) {
  for (const c of state.spawned) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 13, 0, Math.PI * 2);
    ctx.fillStyle = c.type.color;
    ctx.fill();
  }
}

export function renderEffects(ctx, state) {
  // stub: house-lighting sparkles and win fireworks land here
}

export function renderHUD(ctx, state) {
  ctx.font = '22px Georgia, serif';
  ctx.fillStyle = '#f4ead8';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(`Candy: ${state.candies}`, 24, 20);
  ctx.textAlign = 'right';
  ctx.fillText(`Houses lit: ${state.houses.filter((h) => h.lit).length}/${state.houses.length}`, 1256, 20);
  ctx.textAlign = 'center';
  if (state.won) {
    ctx.font = '42px Georgia, serif';
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText('The village is aglow! Click anywhere to play again', 640, 300);
  } else {
    ctx.font = '18px Georgia, serif';
    ctx.fillStyle = 'rgba(244, 234, 216, 0.75)';
    ctx.fillText(state.hint, 640, 690);
  }
}
