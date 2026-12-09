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

      float ribbon(vec2 uv, float cy, float th, float freq, float sp, float ph) {
        float wob = sin(uv.x * freq + uTime * sp + ph) * 0.055
                  + sin(uv.x * freq * 2.3 - uTime * sp * 1.7 + ph * 1.9) * 0.022;
        float y = abs(uv.y - (cy + wob)) / th;
        float body = pow(smoothstep(1.0, 0.0, y), 1.6);
        // broad, irregular vertical folds (not a regular barcode)
        float rays = 0.55 + 0.45
          * (0.5 + 0.5 * sin(uv.x * 34.0 + uTime * 0.45 + ph))
          * (0.6 + 0.4 * sin(uv.x * 13.0 - uTime * 0.32 + ph * 2.0));
        return body * rays;
      }
      void main() {
        vec2 uv = vUv;
        float intensity = 0.08 + 0.92 * pow(clamp(uProgress, 0.0, 1.0), 0.9);
        float g = ribbon(uv, 0.44, 0.19, 6.0, 0.35, 0.0);
        float c = ribbon(uv, 0.57, 0.17, 7.5, 0.50, 1.9);
        float v = ribbon(uv, 0.70, 0.15, 5.0, 0.28, 3.6);
        vec3 col = uGreen * g + uTeal * c * 0.80 + uViolet * v * 0.70;
        col *= intensity * 0.95;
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
    },
    vertexShader: /* glsl */`
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        vColor = aColor;
        vTw = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (0.72 + 0.55 * vTw);
        gl_Position = projectionMatrix * mv;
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
    varying float vAlpha;
    void main() {
      vec3 p = position;
      float y = mod(p.y - uTime * aSpeed, uHeight);
      p.y = y;
      p.x += sin(uTime * 0.5 + aPhase) * uSway;
      p.z += cos(uTime * 0.4 + aPhase * 1.3) * uSway * 0.5;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = aSize * uPersp * uPixelRatio / max(0.6, -mv.z);
      gl_Position = projectionMatrix * mv;
      vAlpha = 0.55 + 0.45 * (0.5 + 0.5 * sin(uTime * 0.8 + aPhase));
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
}

// ---------------------------------------------------------------------------------------------
// updateScene
// ---------------------------------------------------------------------------------------------
export function updateScene(dt, state) {
  t += dt;
  const p = clamp01(state && typeof state.progress === 'number' ? state.progress : 0);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const persp = (window.innerHeight || 800) / (2 * Math.tan(THREE.MathUtils.degToRad(22.5)));

  if (skyMat) {
    skyMat.uniforms.uTime.value = t;
    skyMat.uniforms.uProgress.value = p;
  }
  if (auroraMat) {
    auroraMat.uniforms.uTime.value = t;
    auroraMat.uniforms.uProgress.value = p;
  }
  if (starMat) {
    starMat.uniforms.uTime.value = t;
    starMat.uniforms.uPixelRatio.value = pixelRatio;
  }
  if (groundSparkleMat) {
    groundSparkleMat.uniforms.uTime.value = t;
    groundSparkleMat.uniforms.uPixelRatio.value = pixelRatio;
  }
  for (const m of snowMats) {
    m.uniforms.uTime.value = t;
    m.uniforms.uPixelRatio.value = pixelRatio;
    m.uniforms.uPersp.value = persp;
  }
  if (warmLight) warmLight.intensity = p * p * 14;
  if (haloMat) haloMat.opacity = 0.72 + 0.07 * Math.sin(t * 0.5);
  if (moonGroup) moonGroup.rotation.z = Math.sin(t * 0.05) * 0.01;
}
