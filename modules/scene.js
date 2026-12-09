// scene.js — winter night environment in three.js: sky, fog, stars, moon, aurora,
// snowfall, hills, pines, ground, lighting.
// Owner: scene agent (branch `scene`). Export signatures are fixed (see ARCHITECTURE.md).
// scene.js must not import from other game modules; three.js itself is fine.

import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------------------------
let t = 0;                       // seconds accumulated from updateScene(dt)
let skyMat = null;
let auroraMat = null;
let starMat = null;
let groundSparkleMat = null;
let snowMats = [];
let warmLight = null;
let moonGroup = null;
let haloMat = null;

// ---- interaction (pointer-driven) + distant droid statue -----------------------------------
let sceneRef = null;
let terrainMesh = null;
let lastState = null;
let listenersAttached = false;

const STATUE = { x: 1.5, z: -28.0 };

// pointer NDC kept in sync by window listeners; smoothed toward a target each frame
const pointer = { x: 0, y: 0, active: false };
const pointerTarget = { x: 0, y: 0, active: false };

// shooting-star pool (sprites, additive streak)
const shootPool = [];
let shootTexture = null;
let nextShootAt = 8;
let statueGroup = null;
let statueBaseY = 0;
let statueGlow = null;

const raycaster = new THREE.Raycaster();
const _proj = new THREE.Vector3();

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------------------------------------
// Small deterministic RNG so the sky/pines are stable.
// ---------------------------------------------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t2 = Math.imul(a ^ (a >>> 15), 1 | a);
    t2 = (t2 + Math.imul(t2 ^ (t2 >>> 7), 61 | t2)) ^ t2;
    return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------
function mergeGeos(list) {
  const positions = [];
  const normals = [];
  for (const g of list) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.attributes.position.array;
    const n = ng.attributes.normal.array;
    for (let i = 0; i < p.length; i++) positions.push(p[i]);
    for (let i = 0; i < n.length; i++) normals.push(n[i]);
    if (ng !== g) ng.dispose();
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

// Height of the snowy terrain at a world (x, z). Flat (0) in and in front of the
// village; rises into rolling hills behind it, then a taller far wall.
function terrainHeight(x, z) {
  if (z > -4) return 0;
  const d = -4 - z;                                    // distance behind the village
  const rise = THREE.MathUtils.smoothstep(d, 0.0, 15.0);
  const roll =
    Math.sin(x * 0.16) * 0.9 +
    Math.sin(x * 0.068 + 1.3) * 1.6 +
    Math.sin((x * 0.11 + z * 0.19)) * 0.7;
  const base = (roll + 2.2) * rise * 0.85;
  const far = THREE.MathUtils.smoothstep(d, 22.0, 62.0) * 7.0 * (0.55 + 0.45 * Math.sin(x * 0.045 + 2.0));
  return Math.max(0, base + far);
}

// ---------------------------------------------------------------------------------------------
// Textures generated in JS (no external assets)
// ---------------------------------------------------------------------------------------------
function makeMoonTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const cx = s / 2;
  const disc = s * 0.47;
  const grad = g.createRadialGradient(s * 0.40, s * 0.38, disc * 0.1, cx, cx, disc);
  grad.addColorStop(0, '#fffdf4');
  grad.addColorStop(0.62, '#f3efdd');
  grad.addColorStop(1, '#d6deea');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cx, disc, 0, Math.PI * 2);
  g.fill();
  // craters
  const craters = [[-0.30, -0.20, 0.19], [0.22, 0.10, 0.25], [-0.06, 0.42, 0.13], [0.35, -0.40, 0.10], [0.05, -0.05, 0.08]];
  for (const [dx, dy, r] of craters) {
    g.fillStyle = 'rgba(176,184,200,0.45)';
    g.beginPath();
    g.arc(cx + dx * disc, cx + dy * disc, r * disc, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeHaloTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(210,228,255,0.85)');
  grad.addColorStop(0.25, 'rgba(176,204,250,0.35)');
  grad.addColorStop(0.6, 'rgba(130,166,225,0.10)');
  grad.addColorStop(1, 'rgba(120,160,220,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// warm radial glow (droid beacon)
function makeGlowTexture(r, gc, b) {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, `rgba(${r},${gc},${b},0.9)`);
  grad.addColorStop(0.3, `rgba(${r},${gc},${b},0.4)`);
  grad.addColorStop(0.7, `rgba(${r},${gc},${b},0.08)`);
  grad.addColorStop(1, `rgba(${r},${gc},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// shooting-star streak: bright comet head fading to a soft tail
function makeStreakTexture() {
  const w = 256, h = 64;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  // horizontal brightness: transparent tail → bright head
  const gh = g.createLinearGradient(0, 0, w, 0);
  gh.addColorStop(0.0, 'rgba(170,200,255,0)');
  gh.addColorStop(0.45, 'rgba(190,215,255,0.18)');
  gh.addColorStop(0.78, 'rgba(235,245,255,0.75)');
  gh.addColorStop(0.95, 'rgba(255,255,255,0.98)');
  gh.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = gh;
  g.fillRect(0, 0, w, h);
  // soften top/bottom edges into a round streak
  g.globalCompositeOperation = 'destination-in';
  const gv = g.createLinearGradient(0, 0, 0, h);
  gv.addColorStop(0, 'rgba(0,0,0,0)');
  gv.addColorStop(0.5, 'rgba(0,0,0,1)');
  gv.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gv;
  g.fillRect(0, 0, w, h);
  // bright head bloom
  g.globalCompositeOperation = 'lighter';
  const hg = g.createRadialGradient(w * 0.9, h / 2, 0, w * 0.9, h / 2, h * 0.6);
  hg.addColorStop(0, 'rgba(255,255,255,0.95)');
  hg.addColorStop(0.5, 'rgba(220,235,255,0.35)');
  hg.addColorStop(1, 'rgba(200,225,255,0)');
  g.fillStyle = hg;
  g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// initScene — build the full environment
// ---------------------------------------------------------------------------------------------
export function initScene(scene) {
  t = 0;

  scene.background = new THREE.Color(0x05070f);
  const fogColor = 0x172445;
  scene.fog = new THREE.Fog(fogColor, 30, 115);

  // ---- sky dome (gradient shader, brakes for no fog) ---------------------------------------
  const skyUniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uZenith: { value: new THREE.Color(0x04060f) },
    uMid: { value: new THREE.Color(0x0d1a3c) },
    uHorizon: { value: new THREE.Color(0x22365f) },
    uWarm: { value: new THREE.Color(0xff9a55) },
    uCool: { value: new THREE.Color(0x3a6a9c) },
  };
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uWarm;
      uniform vec3 uCool;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        // the camera looks near the horizon, so compress the gradient into the
        // visible band of sky (h ~ 0..0.38) rather than the whole dome
        float sky = clamp(h / 0.38, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.60, sky));
        col = mix(col, uZenith, smoothstep(0.45, 1.0, sky));
        // slow cool breathing high in the sky
        float breathe = 0.5 + 0.5 * sin(uTime * 0.12);
        col += uCool * (0.03 + 0.03 * breathe) * smoothstep(0.2, 0.9, sky);
        // warm village glow hugging the horizon, grows with progress
        float horizon = 1.0 - smoothstep(0.0, 0.10, h);
        col += uWarm * pow(horizon, 2.0) * (0.05 + uProgress * 0.18);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 20), skyMat);
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---- aurora (shader plane far behind the village) ---------------------------------------
  const auroraUniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uGreen: { value: new THREE.Color(0x60ffb0) },
    uTeal: { value: new THREE.Color(0x60d8ff) },
    uViolet: { value: new THREE.Color(0xb884ff) },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uPointerActive: { value: 0 },
  };
  auroraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: auroraUniforms,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uGreen;
      uniform vec3 uTeal;
      uniform vec3 uViolet;
      uniform vec2 uPointer;
      uniform float uPointerActive;

      // pointer proximity in screen-ish space (0 = far, ~1 = at cursor)
      float pointerProx(vec2 uv) {
        vec2 pv = uPointer * 0.5 + 0.5;
        vec2 d = vec2((uv.x - pv.x) * 1.7, uv.y - pv.y);
        return uPointerActive * exp(-dot(d, d) * 7.0);
      }

      float ribbon(vec2 uv, float cy, float th, float freq, float sp, float ph) {
        float prox = pointerProx(uv);
        // ribbons bend vertically toward the cursor near it
        float bend = prox * (uPointer.y * 0.5 + 0.5 - uv.y) * 0.09;
        float wob = sin(uv.x * freq + uTime * sp + ph) * 0.055
                  + sin(uv.x * freq * 2.3 - uTime * sp * 1.7 + ph * 1.9) * 0.022
                  + bend;
        float y = abs(uv.y - (cy + wob)) / th;
        float body = pow(smoothstep(1.0, 0.0, y), 1.6);
        // broad, irregular vertical folds (not a regular barcode)
        float rays = 0.55 + 0.45
          * (0.5 + 0.5 * sin(uv.x * 34.0 + uTime * 0.45 + ph))
          * (0.6 + 0.4 * sin(uv.x * 13.0 - uTime * 0.32 + ph * 2.0));
        return body * rays * (1.0 + prox * 0.85);
      }
      void main() {
        vec2 uv = vUv;
        float prox = pointerProx(uv);
        float intensity = 0.08 + 0.92 * pow(clamp(uProgress, 0.0, 1.0), 0.9);
        float g = ribbon(uv, 0.44, 0.19, 6.0, 0.35, 0.0);
        float c = ribbon(uv, 0.57, 0.17, 7.5, 0.50, 1.9);
        float v = ribbon(uv, 0.70, 0.15, 5.0, 0.28, 3.6);
        vec3 col = uGreen * g + uTeal * c * 0.80 + uViolet * v * 0.70;
        col *= intensity * 0.95;
        // a soft bloom of light right around the cursor
        col += (uGreen * 0.35 + uTeal * 0.4) * prox * 0.09;
        // soft edges so the plane never shows a hard border
        float edge = smoothstep(0.0, 0.10, uv.x) * smoothstep(1.0, 0.90, uv.x);
        edge *= smoothstep(0.0, 0.14, uv.y) * smoothstep(1.0, 0.72, uv.y);
        col *= edge;
        float a = max(max(g, c), v) * intensity * edge;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const aurora = new THREE.Mesh(new THREE.PlaneGeometry(120, 24), auroraMat);
  aurora.position.set(0, 14.0, -95);
  aurora.renderOrder = 1;
  aurora.frustumCulled = false;
  scene.add(aurora);

  // ---- stars (Points, twinkle shader) -------------------------------------------------------
  const starCount = 1500;
  const starGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(starCount * 3);
  const sSize = new Float32Array(starCount);
  const sPhase = new Float32Array(starCount);
  const sSpeed = new Float32Array(starCount);
  const sColor = new Float32Array(starCount * 3);
  const rng = mulberry32(0x51a2f);
  const warm = new THREE.Color(0xffe9c9);
  const cool = new THREE.Color(0xe8f0ff);
  const tmpCol = new THREE.Color();
  let si = 0;
  let guard = 0;
  while (si < starCount && guard < starCount * 20) {
    guard++;
    // The camera looks slightly down, so the visible sky is a horizon band of
    // directions (dir.y ~ 0..0.2). Concentrate stars there so the sky reads.
    const dirY = 0.03 + Math.pow(rng(), 0.65) * 0.26;
    const theta = rng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - dirY * dirY));
    const dirX = r * Math.cos(theta);
    const dirZ = r * Math.sin(theta);
    const R = 120;
    sPos[si * 3] = dirX * R;
    sPos[si * 3 + 1] = dirY * R;
    sPos[si * 3 + 2] = dirZ * R;
    const bright = Math.pow(rng(), 1.4);
    sSize[si] = 1.8 + bright * 4.2;
    sPhase[si] = rng() * Math.PI * 2;
    sSpeed[si] = 0.4 + rng() * 2.2;
    tmpCol.copy(rng() < 0.18 ? warm : cool).multiplyScalar(1.0 + bright * 0.8);
    sColor[si * 3] = tmpCol.r;
    sColor[si * 3 + 1] = tmpCol.g;
    sColor[si * 3 + 2] = tmpCol.b;
    si++;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(sSpeed, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(sColor, 3));

  starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPointerActive: { value: 0 },
    },
    vertexShader: /* glsl */`
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec2 uPointer;
      uniform float uPointerActive;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        vColor = aColor;
        vTw = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec2 ndc = clip.xy / max(0.0001, clip.w);
        // stars near the cursor twinkle brighter and grow
        float prox = uPointerActive * smoothstep(0.42, 0.0, distance(ndc, uPointer));
        vTw = min(1.5, vTw + prox * 0.85);
        gl_PointSize = aSize * uPixelRatio * (0.72 + 0.55 * vTw) * (1.0 + prox * 1.3);
        gl_Position = clip;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying float vTw;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float core = smoothstep(0.5, 0.02, d);
        float glow = pow(core, 2.4);
        float a = glow * vTw;
        if (a < 0.02) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // ---- moon + halo --------------------------------------------------------------------------
  moonGroup = new THREE.Group();
  moonGroup.position.set(15.5, 10.6, -62);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeMoonTexture(), transparent: true, depthWrite: false, fog: false,
  }));
  moon.scale.set(6.4, 6.4, 1);
  moon.renderOrder = 6;
  moonGroup.add(moon);
  haloMat = new THREE.SpriteMaterial({
    map: makeHaloTexture(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.8, fog: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(30, 30, 1);
  halo.renderOrder = 6;
  moonGroup.add(halo);
  moonGroup.renderOrder = 5;
  scene.add(moonGroup);

  // ---- terrain: ground + rolling hills ------------------------------------------------------
  const terrW = 200, terrD = 130, segX = 150, segZ = 96;
  const terrGeo = new THREE.PlaneGeometry(terrW, terrD, segX, segZ);
  terrGeo.rotateX(-Math.PI / 2);
  terrGeo.translate(0, 0, -45);       // spans roughly z ∈ [-110, 20]
  {
    const pos = terrGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, terrainHeight(x, z));
    }
    pos.needsUpdate = true;
    terrGeo.computeVertexNormals();
  }
  const ground = new THREE.Mesh(terrGeo, new THREE.MeshStandardMaterial({
    color: 0xd7e5f7, roughness: 1.0, metalness: 0.0,
  }));
  ground.receiveShadow = false;
  ground.userData.sceneOwned = true;
  terrainMesh = ground;
  scene.add(ground);

  // ---- pines (instanced: foliage, snow caps, trunks) ---------------------------------------
  const rng2 = mulberry32(0x7e3a1);
  const placements = [];
  // side clusters
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (8.5 + rng2() * 15);
    const z = -2 - rng2() * 22;
    placements.push({ x, z, s: 0.9 + rng2() * 0.9, rot: rng2() * Math.PI * 2 });
  }
  // distant treeline behind the village
  for (let i = 0; i < 16; i++) {
    const x = -34 + rng2() * 68;
    const z = -24 - rng2() * 34;
    placements.push({ x, z, s: 0.8 + rng2() * 1.0, rot: rng2() * Math.PI * 2 });
  }
  // a couple framing the foreground edges
  placements.push({ x: -9.5, z: 5.5, s: 1.5, rot: 0.6 });
  placements.push({ x: 10.5, z: 6.0, s: 1.35, rot: 2.1 });
  // keep a clear clearing around the droid statue so it always reads
  const cleared = placements.filter(
    (pl) => (pl.x - STATUE.x) ** 2 + (pl.z - STATUE.z) ** 2 > 6.0 ** 2
  );
  placements.length = 0;
  placements.push(...cleared);

  // one pine geometry: 3 conical tiers + trunk; snow caps as a second geometry
  const tiers = [
    { base: 0.55, r: 0.95, h: 1.20 },
    { base: 1.15, r: 0.74, h: 1.00 },
    { base: 1.68, r: 0.50, h: 0.82 },
  ];
  const folParts = [];
  const snowParts = [];
  for (const tier of tiers) {
    const cone = new THREE.ConeGeometry(tier.r, tier.h, 7);
    cone.translate(0, tier.base + tier.h / 2, 0);
    folParts.push(cone);
    const cap = new THREE.ConeGeometry(tier.r * 0.82, tier.h * 0.58, 7);
    cap.translate(0, tier.base + tier.h * 0.42 + (tier.h * 0.58) / 2, 0);
    snowParts.push(cap);
  }
  const foliageGeo = mergeGeos(folParts);
  const snowGeo = mergeGeos(snowParts);
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.15, 0.62, 6);
  trunkGeo.translate(0, 0.31, 0);

  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1d3a4d, roughness: 0.95 });
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xdfeafc, roughness: 0.9 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2a3446, roughness: 0.95 });

  const folMesh = new THREE.InstancedMesh(foliageGeo, foliageMat, placements.length);
  const snowMesh = new THREE.InstancedMesh(snowGeo, snowCapMat, placements.length);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const sc = new THREE.Vector3();
  placements.forEach((pl, i) => {
    const y = terrainHeight(pl.x, pl.z);
    v3.set(pl.x, y, pl.z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pl.rot);
    sc.set(pl.s, pl.s, pl.s);
    m4.compose(v3, q, sc);
    folMesh.setMatrixAt(i, m4);
    snowMesh.setMatrixAt(i, m4);
    trunkMesh.setMatrixAt(i, m4);
  });
  folMesh.instanceMatrix.needsUpdate = true;
  snowMesh.instanceMatrix.needsUpdate = true;
  trunkMesh.instanceMatrix.needsUpdate = true;
  folMesh.frustumCulled = false;
  snowMesh.frustumCulled = false;
  trunkMesh.frustumCulled = false;
  scene.add(trunkMesh, folMesh, snowMesh);

  // ---- ground sparkles (tiny twinkling glints on the snow) ---------------------------------
  const sparkN = 220;
  const spGeo = new THREE.BufferGeometry();
  const spPos = new Float32Array(sparkN * 3);
  const spSize = new Float32Array(sparkN);
  const spPhase = new Float32Array(sparkN);
  const spSpeed = new Float32Array(sparkN);
  const spColor = new Float32Array(sparkN * 3);
  for (let i = 0; i < sparkN; i++) {
    const x = (rng2() * 2 - 1) * 26;
    const z = 12 - rng2() * 50;
    spPos[i * 3] = x;
    spPos[i * 3 + 1] = terrainHeight(x, z) + 0.04;
    spPos[i * 3 + 2] = z;
    spSize[i] = 0.6 + rng2() * 1.2;
    spPhase[i] = rng2() * Math.PI * 2;
    spSpeed[i] = 0.6 + rng2() * 1.8;
    spColor[i * 3] = 0.82; spColor[i * 3 + 1] = 0.9; spColor[i * 3 + 2] = 1.0;
  }
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  spGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
  spGeo.setAttribute('aPhase', new THREE.BufferAttribute(spPhase, 1));
  spGeo.setAttribute('aSpeed', new THREE.BufferAttribute(spSpeed, 1));
  spGeo.setAttribute('aColor', new THREE.BufferAttribute(spColor, 3));
  groundSparkleMat = starMat.clone();
  groundSparkleMat.uniforms = THREE.UniformsUtils.clone(starMat.uniforms);
  groundSparkleMat.uniforms.uTime.value = 0;
  const sparkles = new THREE.Points(spGeo, groundSparkleMat);
  sparkles.frustumCulled = false;
  scene.add(sparkles);

  // ---- snowfall (two GPU-animated Points layers) -------------------------------------------
  snowMats = [];
  const snowVert = /* glsl */`
    attribute float aSpeed;
    attribute float aPhase;
    attribute float aSize;
    uniform float uTime;
    uniform float uHeight;
    uniform float uPixelRatio;
    uniform float uPersp;
    uniform float uSway;
    uniform vec2 uPointer;
    uniform float uPointerActive;
    varying float vAlpha;
    void main() {
      vec3 p = position;
      float y = mod(p.y - uTime * aSpeed, uHeight);
      p.y = y;
      p.x += sin(uTime * 0.5 + aPhase) * uSway;
      p.z += cos(uTime * 0.4 + aPhase * 1.3) * uSway * 0.5;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vec4 clip = projectionMatrix * mv;
      vec2 ndc = clip.xy / max(0.0001, clip.w);
      // flakes near the cursor swirl and get nudged aside
      float prox = uPointerActive * smoothstep(0.4, 0.0, distance(ndc, uPointer));
      float ang = aPhase + uTime * 2.0;
      clip.xy += prox * vec2(cos(ang), sin(ang)) * 0.06 * clip.w;
      gl_PointSize = aSize * uPersp * uPixelRatio / max(0.6, -mv.z) * (1.0 + prox * 0.5);
      gl_Position = clip;
      vAlpha = 0.55 + 0.45 * (0.5 + 0.5 * sin(uTime * 0.8 + aPhase)) + prox * 0.4;
    }
  `;
  const snowFrag = /* glsl */`
    varying float vAlpha;
    void main() {
      vec2 p = gl_PointCoord - 0.5;
      float d = length(p);
      float a = smoothstep(0.5, 0.12, d);
      if (a < 0.03) discard;
      gl_FragColor = vec4(vec3(0.93, 0.96, 1.0) * a, a * vAlpha);
    }
  `;

  function makeSnowLayer({ count, size, box, sway, speed }) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = box.x0 + rng2() * (box.x1 - box.x0);
      pos[i * 3 + 1] = rng2() * (box.y1 - box.y0) + box.y0;
      pos[i * 3 + 2] = box.z0 + rng2() * (box.z1 - box.z0);
      speeds[i] = speed[0] + rng2() * (speed[1] - speed[0]);
      phases[i] = rng2() * Math.PI * 2;
      sizes[i] = size[0] + rng2() * (size[1] - size[0]);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uHeight: { value: box.y1 - box.y0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uPersp: { value: 1000 },
        uSway: { value: sway },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uPointerActive: { value: 0 },
      },
      vertexShader: snowVert,
      fragmentShader: snowFrag,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 10;
    scene.add(pts);
    snowMats.push(mat);
  }

  // background: sparse, small, slow, far — behind and around the houses
  makeSnowLayer({
    count: 1100,
    size: [0.04, 0.10],
    box: { x0: -34, x1: 34, y0: 0, y1: 24, z0: -46, z1: 8 },
    sway: 0.5,
    speed: [1.1, 2.4],
  });
  // foreground: denser, larger, faster, near the camera
  makeSnowLayer({
    count: 620,
    size: [0.05, 0.10],
    box: { x0: -18, x1: 18, y0: 0, y1: 16, z0: -2, z1: 9 },
    sway: 0.9,
    speed: [3.2, 6.0],
  });

  // ---- lighting rig ------------------------------------------------------------------------
  scene.add(new THREE.HemisphereLight(0x6288bd, 0x1a2438, 1.7));
  scene.add(new THREE.AmbientLight(0x25324f, 1.15));

  const moonlight = new THREE.DirectionalLight(0xc8d8f4, 3.4);
  moonlight.position.set(15.5, 10.6, -62);
  moonlight.target.position.set(0, 0, 0);
  scene.add(moonlight);
  scene.add(moonlight.target);

  // cool fill from the camera side so house fronts are not black
  const fill = new THREE.DirectionalLight(0x8aa8d4, 1.1);
  fill.position.set(-7, 5, 12);
  scene.add(fill);

  // warm glow that grows with progress (village lights spilling on the snow)
  warmLight = new THREE.PointLight(0xffb060, 0, 20, 2);
  warmLight.position.set(0, 2.2, 2.2);
  scene.add(warmLight);

  // ---- distant Droid statue: the Guildmas droid icon as emissive orange cubes -----------------
  // 7x7 pixel matrix (rows top->bottom), standing on a hill well behind the village.
  const DROID = [
    [3],
    [3],
    [2, 3, 4],
    [0, 1, 2, 3, 4, 5, 6],
    [2, 3, 4],
    [3],
    [3],
  ];
  const cell = 0.38;
  const rows = DROID.length;
  const filled = [];
  for (let r = 0; r < rows; r++) for (const c of DROID[r]) filled.push({ r, c });

  const cubeGeo = new THREE.BoxGeometry(cell * 0.94, cell * 0.94, cell * 0.7);
  const droidMat = new THREE.MeshStandardMaterial({
    color: 0xff5a00, emissive: 0xff5a00, emissiveIntensity: 1.35,
    roughness: 0.5, metalness: 0.05,
  });
  const droid = new THREE.InstancedMesh(cubeGeo, droidMat, filled.length);
  const dm = new THREE.Matrix4();
  filled.forEach((fx, i) => {
    const localX = (fx.c - 3) * cell;
    const localY = (rows - 1 - fx.r) * cell + cell / 2;
    dm.makeTranslation(localX, localY, 0);
    droid.setMatrixAt(i, dm);
  });
  droid.instanceMatrix.needsUpdate = true;
  droid.frustumCulled = false;
  droid.userData.sceneOwned = true;

  // snow dusting on pixels whose cell above is empty
  const topPixels = [];
  for (let r = 0; r < rows; r++) {
    for (const c of DROID[r]) {
      const above = r > 0 ? DROID[r - 1] : [];
      if (!above.includes(c)) topPixels.push({ r, c });
    }
  }
  const dustGeo = new THREE.BoxGeometry(cell * 0.88, cell * 0.2, cell * 0.62);
  const dustMat = new THREE.MeshStandardMaterial({
    color: 0xeaf2ff, roughness: 0.9, emissive: 0x1b2636, emissiveIntensity: 0.25,
  });
  const dust = new THREE.InstancedMesh(dustGeo, dustMat, topPixels.length);
  topPixels.forEach((fx, i) => {
    const localX = (fx.c - 3) * cell;
    const localY = (rows - 1 - fx.r) * cell + cell * 0.9;
    dm.makeTranslation(localX, localY, 0);
    dust.setMatrixAt(i, dm);
  });
  dust.instanceMatrix.needsUpdate = true;
  dust.frustumCulled = false;

  statueGroup = new THREE.Group();
  statueGroup.add(droid, dust);
  statueBaseY = terrainHeight(STATUE.x, STATUE.z);
  statueGroup.position.set(STATUE.x, statueBaseY, STATUE.z);
  statueGroup.rotation.y = -0.32;   // face roughly toward the camera
  statueGroup.userData.sceneOwned = true;
  scene.add(statueGroup);

  // soft warm beacon: modest point light + additive halo
  const droidLight = new THREE.PointLight(0xff7a2a, 6, 7, 2);
  droidLight.position.set(STATUE.x, statueBaseY + 1.0, STATUE.z + 0.5);
  scene.add(droidLight);
  statueGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(255, 122, 42), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.55, fog: false,
  }));
  statueGlow.scale.set(4.2, 4.2, 1);
  statueGlow.position.set(STATUE.x, statueBaseY + 0.95, STATUE.z);
  statueGlow.renderOrder = 7;
  scene.add(statueGlow);

  // ---- shooting stars (sprite streak pool) --------------------------------------------------
  shootTexture = makeStreakTexture();
  shootPool.length = 0;
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.SpriteMaterial({
      map: shootTexture, transparent: true, depthWrite: false,
      depthTest: false,   // distant sky phenomenon — never hide behind the treeline
      blending: THREE.AdditiveBlending, fog: false, opacity: 0,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(18, 0.9, 1);
    sp.visible = false;
    sp.renderOrder = 8;
    sp.userData = { active: false, age: 0, dur: 1, from: new THREE.Vector3(), to: new THREE.Vector3() };
    scene.add(sp);
    shootPool.push(sp);
  }
  nextShootAt = 6 + Math.random() * 8;

  // ---- pointer listeners (interactivity; documented in notes) --------------------------------
  sceneRef = scene;
  attachListeners();
}

// ---------------------------------------------------------------------------------------------
// Pointer interaction helpers
// ---------------------------------------------------------------------------------------------
function attachListeners() {
  if (typeof window === 'undefined' || listenersAttached) return;
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onSkyPointerDown);
  window.addEventListener('blur', () => { pointerTarget.active = false; });
  listenersAttached = true;
}

function onPointerMove(e) {
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  pointerTarget.x = (e.clientX / w) * 2 - 1;
  pointerTarget.y = -(e.clientY / h) * 2 + 1;
  pointerTarget.active = true;
}

// Spawn a shooting star only for clicks that land on empty sky: not on the HUD,
// not below the horizon, not on a house, the statue, the terrain, or a candy.
function onSkyPointerDown(e) {
  const game = window.__game;
  if (!game || !game.camera || !sceneRef) return;
  const dom = game.renderer && game.renderer.domElement;
  if (dom && e.target && e.target !== dom) return;  // ignore HUD / DOM overlay clicks
  if (e.button !== undefined && e.button !== 0) return;

  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const ndc = { x: (e.clientX / w) * 2 - 1, y: -(e.clientY / h) * 2 + 1 };

  const cam = game.camera;
  cam.updateMatrixWorld();
  raycaster.setFromCamera(ndc, cam);
  if (raycaster.ray.direction.y < 0.02) return;   // points at/below the horizon

  // occlusion: houses (village tags meshes with houseIndex), terrain, statue
  const blockers = [];
  sceneRef.traverse((o) => {
    if (o.userData && o.userData.houseIndex !== undefined) blockers.push(o);
  });
  if (terrainMesh) blockers.push(terrainMesh);
  if (statueGroup) blockers.push(statueGroup);
  if (blockers.length && raycaster.intersectObjects(blockers, true).length) return;

  // candy clicks: gameplay picks candy by screen-space proximity
  const st = lastState;
  if (st && st.spawned) {
    for (const c of st.spawned) {
      if (!c.mesh) continue;
      _proj.copy(c.mesh.position).project(cam);
      if (Math.abs(_proj.x - ndc.x) < 0.07 && Math.abs(_proj.y - ndc.y) < 0.07) return;
    }
  }
  spawnShootingStar();
}

function spawnShootingStar() {
  const game = window.__game;
  const cam = game && game.camera;
  if (!cam) return;
  const s = shootPool.find((p) => !p.userData.active);
  if (!s) return;
  cam.updateMatrixWorld();

  // place it in the world sky band the camera actually sees (dir.y ~ 0.10..0.18),
  // not in camera-local space — the camera is pitched down.
  const sx = (Math.random() * 2 - 1) * 35;
  const sy = 13 + Math.random() * 4;
  const sz = -100 - Math.random() * 6;
  const from = new THREE.Vector3(sx, sy, sz);
  const to = new THREE.Vector3(
    sx + (6 + Math.random() * 8),
    sy - (4 + Math.random() * 3),
    sz,
  );

  // screen angle so the streak lies along its motion
  const a = from.clone().project(cam);
  const b = to.clone().project(cam);
  const angle = Math.atan2(
    (b.y - a.y) * (window.innerHeight || 1),
    (b.x - a.x) * (window.innerWidth || 1),
  );
  s.material.rotation = angle;
  const len = from.distanceTo(to) * 2.4;
  s.scale.set(Math.max(9, len), 1.4, 1);
  s.position.copy(from);
  s.visible = true;
  s.material.opacity = 0;
  Object.assign(s.userData, {
    active: true, age: 0, dur: 0.8 + Math.random() * 0.45, from, to,
  });
}

function updateShootingStars(dt) {
  for (const s of shootPool) {
    const u = s.userData;
    if (!u.active) continue;
    u.age += dt;
    const k = u.age / u.dur;
    if (k >= 1) {
      u.active = false;
      s.visible = false;
      continue;
    }
    s.position.lerpVectors(u.from, u.to, k);
    const op = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    s.material.opacity = Math.max(0, op) * 0.95;
  }
}

const _pv = new THREE.Vector2();

// ---------------------------------------------------------------------------------------------
// updateScene
// ---------------------------------------------------------------------------------------------
export function updateScene(dt, state) {
  t += dt;
  lastState = state;
  const p = clamp01(state && typeof state.progress === 'number' ? state.progress : 0);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const persp = (window.innerHeight || 800) / (2 * Math.tan(THREE.MathUtils.degToRad(22.5)));

  // smoothly chase the pointer so the environment eases rather than snaps
  const ease = 1 - Math.pow(0.008, dt);
  pointer.x += (pointerTarget.x - pointer.x) * ease;
  pointer.y += (pointerTarget.y - pointer.y) * ease;
  pointer.active = pointerTarget.active;
  const pAct = pointer.active ? 1 : 0;
  _pv.set(pointer.x, pointer.y);

  if (skyMat) {
    skyMat.uniforms.uTime.value = t;
    skyMat.uniforms.uProgress.value = p;
  }
  if (auroraMat) {
    auroraMat.uniforms.uTime.value = t;
    auroraMat.uniforms.uProgress.value = p;
    auroraMat.uniforms.uPointer.value.copy(_pv);
    auroraMat.uniforms.uPointerActive.value = pAct;
  }
  if (starMat) {
    starMat.uniforms.uTime.value = t;
    starMat.uniforms.uPixelRatio.value = pixelRatio;
    starMat.uniforms.uPointer.value.copy(_pv);
    starMat.uniforms.uPointerActive.value = pAct;
  }
  if (groundSparkleMat) {
    groundSparkleMat.uniforms.uTime.value = t;
    groundSparkleMat.uniforms.uPixelRatio.value = pixelRatio;
    groundSparkleMat.uniforms.uPointer.value.copy(_pv);
    groundSparkleMat.uniforms.uPointerActive.value = pAct;
  }
  for (const m of snowMats) {
    m.uniforms.uTime.value = t;
    m.uniforms.uPixelRatio.value = pixelRatio;
    m.uniforms.uPersp.value = persp;
    m.uniforms.uPointer.value.copy(_pv);
    m.uniforms.uPointerActive.value = pAct;
  }
  if (warmLight) warmLight.intensity = p * p * 14;
  if (haloMat) haloMat.opacity = 0.72 + 0.07 * Math.sin(t * 0.5);
  if (moonGroup) moonGroup.rotation.z = Math.sin(t * 0.05) * 0.01;

  // droid statue: gentle bob + slow turn, halo pulse
  if (statueGroup) {
    statueGroup.position.y = statueBaseY + Math.sin(t * 0.9) * 0.045;
    statueGroup.rotation.y = -0.32 + Math.sin(t * 0.45) * 0.14;
  }
  if (statueGlow) statueGlow.material.opacity = 0.5 + 0.08 * Math.sin(t * 1.4);

  // occasional shooting star on its own timer
  if (t >= nextShootAt) {
    spawnShootingStar();
    nextShootAt = t + 8 + Math.random() * 12;
  }
  updateShootingStars(dt);
}
