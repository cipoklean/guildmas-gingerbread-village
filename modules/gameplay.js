// gameplay.js — game state, candy economy, HUD, effects, win and restart (three.js).
// Owner: gameplay agent (branch `gameplay`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// gameplay.js may import VILLAGE from ./village.js, nothing else (three.js itself is fine).

import * as THREE from 'three';
import { VILLAGE } from './village.js';

const HOUSE_COSTS = [8, 10, 12, 14, 16, 18];
const CANDY_TYPES = [
  { kind: 'gumdrop', value: 1, color: 0x7ecb6f },
  { kind: 'cane', value: 2, color: 0xe05a5a },
  { kind: 'star', value: 3, color: 0xffe066 },
];
const CLICK_RADIUS_NDC = 0.045;
const SPAWN_EVERY = 1.1; // seconds

let spawnTimer = 0;
let sceneRef = null;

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

export function initGameplay(scene, state) {
  sceneRef = scene;
}

export function updateGame(dt, state, camera) {
  if (state.won) return;
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnTimer = SPAWN_EVERY * (0.7 + Math.random() * 0.6);
    const r = Math.random();
    const type = r < 0.62 ? CANDY_TYPES[0] : r < 0.92 ? CANDY_TYPES[1] : CANDY_TYPES[2];
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 12),
      new THREE.MeshStandardMaterial({
        color: type.color, emissive: type.color, emissiveIntensity: 0.3,
      })
    );
    mesh.position.set(-6 + Math.random() * 12, 9 + Math.random() * 2, -1 + Math.random() * 3.5);
    if (sceneRef) sceneRef.add(mesh);
    state.spawned.push({
      mesh, vy: 1.1 + Math.random() * 0.6,
      sway: Math.random() * Math.PI * 2, swaySpeed: 1.2 + Math.random(), type,
    });
  }
  for (const c of state.spawned) {
    c.mesh.position.y -= c.vy * dt;
    c.sway += c.swaySpeed * dt;
    c.mesh.position.x += Math.sin(c.sway) * 0.25 * dt;
    c.mesh.rotation.z = Math.sin(c.sway) * 0.3;
  }
  state.spawned = state.spawned.filter((c) => {
    if (c.mesh.position.y < 0.15) {
      if (sceneRef) sceneRef.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh.material.dispose();
      return false;
    }
    return true;
  });
}

function removeCandy(c) {
  if (sceneRef) sceneRef.remove(c.mesh);
  c.mesh.geometry.dispose();
  c.mesh.material.dispose();
}

const _v = new THREE.Vector3();

export function onPointerDown(state, ndc, camera, pickHouse) {
  if (state.won) {
    state.spawned.forEach(removeCandy);
    Object.assign(state, createState());
    return;
  }
  // 1) collect the candy nearest the tap in screen space
  let best = null;
  let bestD = CLICK_RADIUS_NDC;
  for (const c of state.spawned) {
    _v.copy(c.mesh.position).project(camera);
    const d = Math.hypot(_v.x - ndc.x, _v.y - ndc.y);
    if (d <= bestD) {
      best = c;
      bestD = d;
    }
  }
  if (best) {
    state.spawned = state.spawned.filter((c) => c !== best);
    removeCandy(best);
    state.candies += best.type.value;
    state.totalCollected += best.type.value;
    return;
  }
  // 2) light a house
  const hit = pickHouse(ndc.x, ndc.y, camera, state);
  if (hit && !hit.house.lit && state.candies >= hit.house.cost) {
    state.candies -= hit.house.cost;
    hit.house.lit = true;
    state.progress = state.houses.filter((h) => h.lit).length / state.houses.length;
    if (state.houses.every((h) => h.lit)) {
      state.won = true;
      state.wonAt = state.time;
    }
  }
}

export function updateHUD(state) {
  const candyEl = document.getElementById('hud-candy');
  const housesEl = document.getElementById('hud-houses');
  const hintEl = document.getElementById('hud-hint');
  const winEl = document.getElementById('hud-win');
  if (candyEl) candyEl.textContent = `Candy: ${state.candies}`;
  if (housesEl) {
    housesEl.textContent =
      `Houses lit: ${state.houses.filter((h) => h.lit).length}/${state.houses.length}`;
  }
  if (hintEl) hintEl.textContent = state.won ? '' : state.hint;
  if (winEl) winEl.hidden = !state.won;
}
