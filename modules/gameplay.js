// gameplay.js — game state, candy economy, HUD, effects, win and restart (three.js).
// Owner: gameplay agent (branch `gameplay`). Export signatures are fixed (see ARCHITECTURE.md).
// gameplay.js may import VILLAGE from ./village.js, nothing else (three.js itself is fine).
//
// Candies are real 3D meshes with hand-built geometry (no external assets).
// Collection is screen-space: project candy positions to NDC and pick the
// nearest to the tap. The HUD is the DOM overlay; floating "+N" labels and the
// "Need N more candy" bubble are DOM nodes created here and positioned by
// projecting world points through the camera each frame.

import * as THREE from 'three';
import { VILLAGE } from './village.js';

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

// Per-house costs escalate 8..18 (sum 78): a well-played run lands in 2–4 min.
const HOUSE_COSTS = [8, 10, 12, 14, 16, 18];

// Candy mix — EV ≈ 1.47 candy per drop.
const CANDY_TYPES = [
  { kind: 'gumdrop', value: 1, weight: 0.62, colors: [0xff7fbf, 0x7ed6a5, 0xffd166, 0xb892ff, 0xff9f80] },
  { kind: 'cane', value: 2, weight: 0.29, colors: [0xffffff] },
  { kind: 'star', value: 3, weight: 0.09, colors: [0xffd35c] },
];

const SPAWN_INTERVAL_MIN = 1.90;   // seconds between drops (ramps down with progress)
const SPAWN_INTERVAL_MAX = 2.60;
const FALL_SPEED_MIN = 1.15;       // world units / second
const FALL_SPEED_MAX = 1.70;
const SWAY_AMP_MIN = 0.10;
const SWAY_AMP_MAX = 0.32;
const SPAWN_X_MIN = -6;
const SPAWN_X_MAX = 6;
const SPAWN_Z_MIN = -1;
const SPAWN_Z_MAX = 2.5;
const GLIDE_TO_GROUND_Y = 0.2;

const CLICK_RADIUS_NDC = 0.045;    // screen-space grab radius (contract)
const WIN_FIREWORK_SECONDS = 7.0;
const HINT_SECONDS = 1.6;

// ---------------------------------------------------------------------------
// Module-scoped refs (one game instance per page)
// ---------------------------------------------------------------------------

let sceneRef = null;
let caneTexture = null;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function weightedType() {
  const r = Math.random();
  let acc = 0;
  for (const t of CANDY_TYPES) {
    acc += t.weight;
    if (r <= acc) return t;
  }
  return CANDY_TYPES[0];
}

function fmtTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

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
    wonAt: 0,
    hint: 'Collect falling candy, then click a dark house to light it up',
    // internal bookkeeping kept on state so a restart is always clean
    spawnTimer: 0.9,
    fireworkTimer: 0,
  };
}

// ---------------------------------------------------------------------------
// One-time setup: styles + candy texture
// ---------------------------------------------------------------------------

function ensureStyles() {
  if (document.getElementById('gm-style')) return;
  const style = document.createElement('style');
  style.id = 'gm-style';
  style.textContent = `
    .gm-float {
      position: fixed; pointer-events: none; z-index: 20;
      font: 700 26px Georgia, "Times New Roman", serif;
      color: #ffe9a8; text-shadow: 0 2px 6px rgba(0,0,0,.85), 0 0 14px rgba(255,210,120,.45);
      transform: translate(-50%, -50%); will-change: transform, opacity;
    }
    .gm-hint {
      position: fixed; pointer-events: none; z-index: 20;
      transform: translate(-50%, -50%);
      font: 600 16px Georgia, "Times New Roman", serif;
      color: #ffe0a8; background: rgba(28,20,34,.86);
      border: 1px solid rgba(255,200,120,.6); border-radius: 10px;
      padding: 7px 13px; white-space: nowrap;
      box-shadow: 0 4px 16px rgba(0,0,0,.5);
      will-change: transform, opacity;
    }
    .gm-win-title { font-size: 44px; color: #ffe9a8; }
    .gm-win-stats { font-size: 19px; margin-top: 8px; color: #ffd9a0; }
    .gm-win-cta { font-size: 18px; margin-top: 14px; color: #f4ead8; opacity: .92; font-style: italic; }
  `;
  document.head.appendChild(style);
}

function makeCaneTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fdf8ef';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#e04a4a';
  ctx.lineWidth = 0;
  for (let i = -64; i < 128; i += 22) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 11, 0);
    ctx.lineTo(i + 11 + 64, 64);
    ctx.lineTo(i + 64, 64);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function initGameplay(scene, state) {
  sceneRef = scene;
  ensureStyles();
  if (!caneTexture) caneTexture = makeCaneTexture();
}

// ---------------------------------------------------------------------------
// Candy meshes
// ---------------------------------------------------------------------------

function buildGumdrop(type) {
  const color = type.colors[Math.floor(Math.random() * type.colors.length)];
  const geo = new THREE.SphereGeometry(0.19, 16, 12);
  geo.scale(1, 0.82, 1);
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 0.35, metalness: 0.05,
    emissive: color, emissiveIntensity: 0.28,
  });
  const mesh = new THREE.Mesh(geo, mat);
  // sugar-dusted tip so the silhouette reads as a gumdrop, not a ball
  const tipGeo = new THREE.ConeGeometry(0.085, 0.10, 10);
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.12,
  });
  const tip = new THREE.Mesh(tipGeo, tipMat);
  tip.position.y = 0.19;
  const group = new THREE.Group();
  group.add(mesh, tip);
  return group;
}

function buildCane(type) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    map: caneTexture, roughness: 0.45, metalness: 0.02,
    emissive: 0x442222, emissiveIntensity: 0.25,
  });
  // straight shaft
  const shaftGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.56, 12, 1, false);
  const shaft = new THREE.Mesh(shaftGeo, mat);
  shaft.position.y = -0.08;
  // hook: half torus curling over the top (endpoints level with the shaft top)
  const hookGeo = new THREE.TorusGeometry(0.16, 0.06, 8, 18, Math.PI);
  const hook = new THREE.Mesh(hookGeo, mat);
  hook.position.set(0.16, 0.2, 0);
  // short downward stub on the open side, so it reads as a candy cane "J"
  const stubGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12, 1, false);
  const stub = new THREE.Mesh(stubGeo, mat);
  stub.position.set(0.32, 0.12, 0);
  group.add(shaft, hook, stub);
  return group;
}

function starShape(outer, inner, spikes) {
  const shape = new THREE.Shape();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = Math.PI / 2 + (i * Math.PI) / spikes;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function buildStar(type) {
  const color = type.colors[0];
  const geo = new THREE.ExtrudeGeometry(starShape(0.24, 0.105, 5), {
    depth: 0.07, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2,
  });
  geo.center();
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 0.3, metalness: 0.25,
    emissive: 0xffc94a, emissiveIntensity: 0.6,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

function buildCandy(type) {
  const group = type.kind === 'cane' ? buildCane(type)
    : type.kind === 'star' ? buildStar(type)
      : buildGumdrop(type);
  group.userData.type = type;
  return group;
}

function disposeObject(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

function removeCandy(state, candy) {
  if (sceneRef && candy.mesh.parent) sceneRef.remove(candy.mesh);
  disposeObject(candy.mesh);
}

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------

function currentInterval(state) {
  const ramp = 1.10 - 0.24 * state.progress;
  return rand(SPAWN_INTERVAL_MIN, SPAWN_INTERVAL_MAX) * ramp;
}

function spawnCandy(state) {
  const type = weightedType();
  const mesh = buildCandy(type);
  const x = rand(SPAWN_X_MIN, SPAWN_X_MAX);
  mesh.position.set(x, rand(9.2, 11.0), rand(SPAWN_Z_MIN, SPAWN_Z_MAX));
  mesh.scale.setScalar(1);
  if (sceneRef) sceneRef.add(mesh);

  state.spawned.push({
    mesh,
    type,
    vy: rand(FALL_SPEED_MIN, FALL_SPEED_MAX),
    x0: x,
    swayPhase: rand(0, Math.PI * 2),
    swaySpeed: rand(1.0, 1.9),
    swayAmp: rand(SWAY_AMP_MIN, SWAY_AMP_MAX),
    spinSpeed: rand(-0.8, 0.8),
    drop: 0,
  });
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

function makePointsBurst(origin, opts) {
  const {
    count = 18, speedMin = 0.8, speedMax = 1.9, gravity = -1.6,
    size = 0.09, dur = 0.9, colors = [0xfff3d6], spread = 0.06,
  } = opts || {};
  const positions = new Float32Array(count * 3);
  const colorArr = new Float32Array(count * 3);
  const parts = [];
  const tmpColor = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3(
      origin.x + rand(-spread, spread),
      origin.y + rand(-spread, spread),
      origin.z + rand(-spread, spread),
    );
    const a = rand(0, Math.PI * 2);
    const incline = rand(-0.8, 1.1);
    const sp = rand(speedMin, speedMax);
    const v = new THREE.Vector3(Math.cos(a) * sp, incline * sp, Math.sin(a) * sp * 0.6);
    parts.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z });
    positions[i * 3] = p.x;
    positions[i * 3 + 1] = p.y;
    positions[i * 3 + 2] = p.z;
    tmpColor.setHex(colors[i % colors.length]);
    colorArr[i * 3] = tmpColor.r;
    colorArr[i * 3 + 1] = tmpColor.g;
    colorArr[i * 3 + 2] = tmpColor.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  const mat = new THREE.PointsMaterial({
    size, vertexColors: true, transparent: true, opacity: 1,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  if (sceneRef) sceneRef.add(pts);
  return { kind: 'burst', pts, geo, mat, parts, t: 0, dur, gravity };
}

function addPopBurst(state, worldPos, type) {
  const colors = type.kind === 'star' ? [0xfff0b0, 0xffd35c, 0xffffff]
    : type.kind === 'cane' ? [0xffffff, 0xe04a4a]
      : [0xffd6ef, type.colors[0]];
  state.effects.push(makePointsBurst(worldPos, {
    count: 16, speedMin: 0.6, speedMax: 1.7, gravity: -2.2,
    size: 0.08, dur: 0.6, colors, spread: 0.02,
  }));
}

function addHouseSparkle(state, house) {
  const cx = house.x;
  const cy = house.h * 0.65;
  const cz = house.z;
  state.effects.push(makePointsBurst(new THREE.Vector3(cx, cy, cz), {
    count: 46, speedMin: 0.7, speedMax: 2.6, gravity: -0.9,
    size: 0.11, dur: 1.2, spread: Math.max(house.w, house.d) * 0.35,
    colors: [0xfff3c4, 0xffd166, 0xff9d5c, 0xffffff],
  }));
}

function launchFirework(state) {
  const origin = new THREE.Vector3(rand(-5.5, 5.5), rand(4.5, 8.5), rand(-5, -1));
  const hue = [0xffd166, 0xff8fab, 0x9be7ff, 0xc4f1a3, 0xffb3d9][Math.floor(rand(0, 5))];
  state.effects.push(makePointsBurst(origin, {
    count: 64, speedMin: 1.6, speedMax: 4.2, gravity: -2.4,
    size: 0.13, dur: 1.7, colors: [hue, 0xfff6df, hue], spread: 0.05,
  }));
}

function addFloatLabel(state, worldPos, value, type) {
  const el = document.createElement('div');
  el.className = 'gm-float';
  el.textContent = `+${value}`;
  el.style.color = type.kind === 'star' ? '#ffe9a8' : type.kind === 'cane' ? '#ffd0d0' : '#ffd6ef';
  document.body.appendChild(el);
  state.effects.push({
    kind: 'float', el, t: 0, dur: 1.0,
    world: worldPos.clone(),
  });
}

function addHintBubble(state, house, text) {
  const el = document.createElement('div');
  el.className = 'gm-hint';
  el.textContent = text;
  document.body.appendChild(el);
  state.effects.push({
    kind: 'hint', el, t: 0, dur: HINT_SECONDS,
    world: new THREE.Vector3(house.x, house.h + 0.75, house.z),
  });
}

// Place a fixed-position DOM node at the projection of a world point.
function positionDom(el, worldPos, camera, dyScreen) {
  _v.copy(worldPos).project(camera);
  const behind = _v.z > 1;
  const x = (_v.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-_v.y * 0.5 + 0.5) * window.innerHeight + (dyScreen || 0);
  el.style.left = `${x.toFixed(1)}px`;
  el.style.top = `${y.toFixed(1)}px`;
  el.style.display = behind ? 'none' : '';
}

function removeEffect(state, e) {
  if (e.el && e.el.parentNode) e.el.parentNode.removeChild(e.el);
  if (e.pts) {
    if (sceneRef && e.pts.parent) sceneRef.remove(e.pts);
    e.geo.dispose();
    e.mat.dispose();
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

export function updateGame(dt, state, camera) {
  ageEffects(dt, state, camera);

  if (state.won) {
    state.fireworkTimer -= dt;
    if (state.fireworkTimer <= 0 && state.time - state.wonAt < WIN_FIREWORK_SECONDS) {
      state.fireworkTimer = rand(0.3, 0.6);
      launchFirework(state);
    }
    // let any candy already in the air settle quietly
    moveCandies(dt, state);
    return;
  }

  // spawn
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    state.spawnTimer = currentInterval(state);
    spawnCandy(state);
  }

  moveCandies(dt, state);

  // contextual hint line
  const litCount = state.houses.filter((h) => h.lit).length;
  const next = state.houses.filter((h) => !h.lit).sort((a, b) => a.cost - b.cost)[0];
  if (litCount === 0) {
    state.hint = 'Click the falling candy to collect it — then light a house!';
  } else if (next && state.candies >= next.cost) {
    state.hint = 'You can light a house — click a dark one!';
  } else if (next) {
    state.hint = `Collect ${next.cost - state.candies} more candy to light the next house`;
  } else {
    state.hint = 'The whole village is aglow!';
  }
}

function moveCandies(dt, state) {
  for (const c of state.spawned) {
    const m = c.mesh;
    c.drop = (c.drop || 0) + dt;
    m.position.y -= c.vy * dt;
    c.swayPhase += c.swaySpeed * dt;
    m.position.x = c.x0 + Math.sin(c.swayPhase) * c.swayAmp;
    m.position.z += Math.cos(c.swayPhase * 0.7) * 0.05 * dt;
    m.rotation.y += c.spinSpeed * dt;
    m.rotation.z = Math.sin(c.swayPhase) * 0.35;
  }
  state.spawned = state.spawned.filter((c) => {
    if (c.mesh.position.y < GLIDE_TO_GROUND_Y) {
      removeCandy(state, c);
      return false;
    }
    return true;
  });
}

function ageEffects(dt, state, camera) {
  for (const e of state.effects) {
    e.t += dt;
    if (e.kind === 'burst') {
      const arr = e.geo.attributes.position.array;
      for (let i = 0; i < e.parts.length; i++) {
        const p = e.parts[i];
        p.vy += e.gravity * dt;
        p.vx *= (1 - 1.1 * dt);
        p.vz *= (1 - 1.1 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        arr[i * 3] = p.x;
        arr[i * 3 + 1] = p.y;
        arr[i * 3 + 2] = p.z;
      }
      e.geo.attributes.position.needsUpdate = true;
      e.mat.opacity = clamp(1 - e.t / e.dur, 0, 1);
    } else if (e.kind === 'float' && camera) {
      const k = e.t / e.dur;
      positionDom(e.el, e.world, camera, -52 * k);
      e.el.style.opacity = String(clamp(1 - Math.max(0, (k - 0.4) / 0.6), 0, 1).toFixed(2));
    } else if (e.kind === 'hint' && camera) {
      const k = e.t / e.dur;
      positionDom(e.el, e.world, camera, -8 * k);
      e.el.style.opacity = String(clamp(1 - Math.max(0, (k - 0.6) / 0.4), 0, 1).toFixed(2));
    }
  }
  const keep = [];
  for (const e of state.effects) {
    if (e.t < e.dur) keep.push(e);
    else removeEffect(state, e);
  }
  state.effects = keep;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export function onPointerDown(state, ndc, camera, pickHouse) {
  // win screen: click anywhere restarts
  if (state.won) {
    clearGame(state);
    Object.assign(state, createState());
    return;
  }

  // 1) candies take priority over houses (screen-space proximity)
  let best = null;
  let bestD = CLICK_RADIUS_NDC;
  for (const c of state.spawned) {
    _v.copy(c.mesh.position).project(camera);
    if (_v.z > 1) continue; // behind the camera
    const d = Math.hypot(_v.x - ndc.x, _v.y - ndc.y);
    if (d <= bestD) {
      best = c;
      bestD = d;
    }
  }
  if (best) {
    const worldPos = best.mesh.position.clone();
    state.spawned = state.spawned.filter((c) => c !== best);
    removeCandy(state, best);
    state.candies += best.type.value;
    state.totalCollected += best.type.value;
    addPopBurst(state, worldPos, best.type);
    addFloatLabel(state, worldPos, best.type.value, best.type);
    return;
  }

  // 2) houses
  const hit = pickHouse ? pickHouse(ndc.x, ndc.y, camera, state) : null;
  if (hit && hit.house && !hit.house.lit) {
    const house = hit.house;
    if (state.candies >= house.cost) {
      state.candies -= house.cost;
      house.lit = true;
      state.progress = state.houses.filter((h) => h.lit).length / state.houses.length;
      addHouseSparkle(state, house);
      if (state.houses.every((h) => h.lit)) {
        state.won = true;
        state.wonAt = state.time;
        state.fireworkTimer = 0;
        state.hint = 'The whole village is aglow!';
      }
    } else {
      addHintBubble(state, house, `Need ${house.cost - state.candies} more candy`);
    }
  }
}

// Tear down everything this module put into the scene/DOM (used by restart).
function clearGame(state) {
  for (const c of state.spawned) removeCandy(state, c);
  state.spawned.length = 0;
  for (const e of state.effects) removeEffect(state, e);
  state.effects.length = 0;
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

let lastCandyText = '';
let lastHousesText = '';
let lastHintText = '';

export function updateHUD(state) {
  const candyEl = document.getElementById('hud-candy');
  const housesEl = document.getElementById('hud-houses');
  const hintEl = document.getElementById('hud-hint');
  const winEl = document.getElementById('hud-win');

  if (candyEl) {
    const text = `Candy: ${state.candies}`;
    if (text !== lastCandyText) { candyEl.textContent = text; lastCandyText = text; }
  }
  if (housesEl) {
    const lit = state.houses.filter((h) => h.lit).length;
    const text = `Houses lit: ${lit}/${state.houses.length}`;
    if (text !== lastHousesText) { housesEl.textContent = text; lastHousesText = text; }
  }
  if (hintEl) {
    const text = state.won ? '' : state.hint;
    if (text !== lastHintText) { hintEl.textContent = text; lastHintText = text; }
  }

  if (winEl) {
    winEl.hidden = !state.won;
    if (state.won) {
      const key = `${Math.round(state.wonAt)}|${state.totalCollected}`;
      if (winEl.dataset.gmKey !== key) {
        winEl.dataset.gmKey = key;
        const lit = state.houses.length;
        winEl.innerHTML =
          `<div class="gm-win-title">The village is aglow!</div>`
          + `<div class="gm-win-stats">All ${lit} houses lit in ${fmtTime(state.wonAt)} · ${state.totalCollected} candy gathered</div>`
          + `<div class="gm-win-cta">Click anywhere to play again</div>`;
      }
    } else {
      winEl.dataset.gmKey = '';
    }
  }
}
