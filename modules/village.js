// village.js — gingerbread houses and decorations in three.js.
// Owner: village agent (branch `village`). Export signatures are fixed (see ARCHITECTURE.md).
// Village module: build everything from three.js primitives + CanvasTexture.
// No imports from sibling modules.
//
// Design carried over from the canvas version:
//   0 — classic gable cottage
//   1 — tall steep-gabled cottage with candy finial and door awning
//   2 — wide gambrel manor with round attic window
// Warm amber windows, icing trim, snow-capped roofs, candy canes, gumdrops,
// wreaths and faint chimney smoke. Per-house decor is seeded from position so
// the village feels hand-made but is stable frame to frame.

import * as THREE from 'three';

// Six houses on the ground plane (y=0), spread across x ∈ [-6, 6],
// z ∈ [-1, 2.5]. w/d = footprint, h = body height (roof adds more on top).
export const VILLAGE = [
  { x: -5.4, z: 0.8, w: 1.9, h: 2.0, d: 1.6, variant: 0 },
  { x: -3.2, z: 1.9, w: 1.6, h: 1.7, d: 1.4, variant: 1 },
  { x: -0.8, z: -0.4, w: 2.2, h: 2.4, d: 1.8, variant: 2 },
  { x: 1.8, z: 1.5, w: 1.8, h: 1.9, d: 1.5, variant: 0 },
  { x: 3.9, z: 0.1, w: 2.0, h: 2.2, d: 1.6, variant: 1 },
  { x: 5.8, z: 1.8, w: 1.5, h: 1.6, d: 1.3, variant: 2 },
];

// ---- palette ----
const C = {
  wall: 0xb0683c,
  wallDark: 0x7a4224,
  icing: 0xfff6e8,
  icingCool: 0xdce6f4,
  roof: 0x7a3a2b,
  snow: 0xeef4ff,
  snowLit: 0xfff2dc,
  door: 0x5f3520,
  shutter: 0x3a2416,
  trim: 0x6a3d24,
  green: 0x2f7d43,
  greenDark: 0x225c33,
  red: 0xd23c3c,
  amber: 0xffb14d,
  caneStripeA: '#e85050',
  caneStripeB: '#fbf7f0',
};

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFor(house) {
  const n = ((Math.round(house.x * 100) * 73856093) ^
             (Math.round(house.z * 100) * 19349663) ^
             ((house.variant + 1) * 83492791)) >>> 0;
  return n || 1;
}

const GEO = {
  box: new Map(),
  sph: new Map(),
  cyl: new Map(),
};
function boxGeo(w, h, d) {
  const k = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  let g = GEO.box.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); GEO.box.set(k, g); }
  return g;
}
function sphereGeo(r, seg = 10) {
  const k = r.toFixed(3) + '|' + seg;
  let g = GEO.sph.get(k);
  if (!g) { g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)); GEO.sph.set(k, g); }
  return g;
}
function cylGeo(rt, rb, h, seg = 8) {
  const k = `${rt.toFixed(3)}|${rb.toFixed(3)}|${h.toFixed(3)}|${seg}`;
  let g = GEO.cyl.get(k);
  if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); GEO.cyl.set(k, g); }
  return g;
}

function stdMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...opts });
}

function radialTexture(inner, outer, size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

let _caneTex = null;
function caneTexture() {
  if (_caneTex) return _caneTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = C.caneStripeB;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = C.caneStripeA;
  g.lineWidth = 14;
  for (let i = -64; i < 96; i += 26) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 64, 64);
    g.stroke();
  }
  _caneTex = new THREE.CanvasTexture(cv);
  _caneTex.wrapS = _caneTex.wrapT = THREE.RepeatWrapping;
  _caneTex.repeat.set(1, 2);
  _caneTex.needsUpdate = true;
  return _caneTex;
}

// ---------------------------------------------------------------------------
// per-instance bookkeeping
// ---------------------------------------------------------------------------

const houseGroups = [];
const houseStates = [];   // { windowMat, light, poolMat, decor, smoke[], finialMat, phase, ... }
let sceneRef = null;

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      // geometries are shared from GEO caches — do not dispose those
      mats.forEach((m) => {
        if (m && m.__own) {
          // geometries come from shared GEO caches; textures (canes) are shared too
          m.dispose();
        }
      });
    }
  });
}

// ---------------------------------------------------------------------------
// roof profile (x/y points, left eave -> ridge -> right eave)
// ---------------------------------------------------------------------------

function roofProfile(house, ox) {
  const halfW = house.w / 2 + ox;
  const h = house.h;
  let rh;
  if (house.variant === 0) rh = Math.min(house.w * 0.55, h * 0.75);
  else if (house.variant === 1) rh = Math.min(house.w * 0.85, h * 1.0, 1.9);
  else rh = house.w * 0.5;

  if (house.variant === 2) {
    const w = house.w;
    return {
      rh,
      halfW,
      pts: [
        { x: -halfW, y: h },
        { x: -w * 0.26, y: h + rh * 0.52 },
        { x: -w * 0.08, y: h + rh },
        { x: w * 0.08, y: h + rh },
        { x: w * 0.26, y: h + rh * 0.52 },
        { x: halfW, y: h },
      ],
    };
  }
  return {
    rh,
    halfW,
    pts: [
      { x: -halfW, y: h },
      { x: 0, y: h + rh },
      { x: halfW, y: h },
    ],
  };
}

// ---------------------------------------------------------------------------
// building one house
// ---------------------------------------------------------------------------

function addMesh(parent, geometry, material, pos, rot, scale) {
  const m = new THREE.Mesh(geometry, material);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  parent.add(m);
  return m;
}

function makeWindow(house, parent, i, mat, wx, wy, ww, wh, zFront, shutters) {
  const frameMat = stdMat(C.icing, { roughness: 0.75 });
  frameMat.__own = true;
  addMesh(parent, boxGeo(ww + 0.12, wh + 0.12, 0.05), frameMat, [wx, wy, zFront]);
  addMesh(parent, boxGeo(ww, wh, 0.06), mat, [wx, wy, zFront + 0.03]);
  // mullions
  const mulMat = stdMat(C.trim, { roughness: 0.8 });
  mulMat.__own = true;
  addMesh(parent, boxGeo(0.03, wh, 0.02), mulMat, [wx, wy, zFront + 0.062]);
  addMesh(parent, boxGeo(ww, 0.03, 0.02), mulMat, [wx, wy, zFront + 0.062]);
  if (shutters) {
    const shMat = stdMat(C.shutter, { roughness: 0.9 });
    shMat.__own = true;
    const sw = ww * 0.42;
    addMesh(parent, boxGeo(sw, wh, 0.05), shMat, [wx - ww / 2 - sw / 2 - 0.03, wy, zFront]);
    addMesh(parent, boxGeo(sw, wh, 0.05), shMat, [wx + ww / 2 + sw / 2 + 0.03, wy, zFront]);
  }
  // sill with a little snow
  const sillMat = stdMat(C.icing, { roughness: 0.75 });
  sillMat.__own = true;
  addMesh(parent, boxGeo(ww + 0.2, 0.05, 0.09), sillMat, [wx, wy - wh / 2 - 0.07, zFront + 0.02]);
}

function makeDoor(house, parent, i, zFront, variant, decor) {
  const doorW = Math.min(house.w * 0.28, 0.5);
  const doorH = Math.min(house.h * 0.42, doorW * 1.9);
  const y = doorH / 2;
  const frameMat = stdMat(C.icing, { roughness: 0.75 });
  frameMat.__own = true;
  addMesh(parent, boxGeo(doorW + 0.14, doorH + 0.1, 0.05), frameMat, [0, y + 0.02, zFront]);
  const doorMat = stdMat(C.door, { roughness: 0.9 });
  doorMat.__own = true;
  addMesh(parent, boxGeo(doorW, doorH, 0.06), doorMat, [0, y, zFront + 0.03]);
  // knob
  const knobMat = stdMat(0xffd98a, { roughness: 0.4, metalness: 0.3 });
  knobMat.__own = true;
  addMesh(parent, sphereGeo(0.035), knobMat, [doorW * 0.3, y, zFront + 0.07]);

  // wreath on the door (part of the decor group so it appears when lit)
  const wreath = new THREE.Group();
  const wreathMat = stdMat(C.green, { roughness: 0.7, emissive: 0x0d3a1c, emissiveIntensity: 0.2 });
  wreathMat.__own = true;
  const ring = addMesh(wreath, new THREE.TorusGeometry(doorW * 0.28, 0.05, 8, 18), wreathMat,
    [0, y + doorH * 0.22, zFront + 0.09]);
  ring.rotation.x = 0;
  const berryMat = stdMat(C.red, { roughness: 0.5, emissive: 0x5a0f0f, emissiveIntensity: 0.3 });
  berryMat.__own = true;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.5;
    addMesh(wreath, sphereGeo(0.028), berryMat,
      [Math.cos(a) * doorW * 0.22, y + doorH * 0.22 + Math.sin(a) * doorW * 0.22, zFront + 0.1]);
  }
  const bowMat = stdMat(C.red, { roughness: 0.5, emissive: 0x6a1010, emissiveIntensity: 0.4 });
  bowMat.__own = true;
  addMesh(wreath, sphereGeo(0.05), bowMat, [0, y + doorH * 0.22 - doorW * 0.24, zFront + 0.1]);
  decor.add(wreath);

  // variant 1: candy-striped awning over the door
  if (variant === 1) {
    const awMat = stdMat(C.red, { roughness: 0.7, emissive: 0x3a0808, emissiveIntensity: 0.15 });
    awMat.__own = true;
    addMesh(parent, boxGeo(doorW + 0.34, 0.06, 0.42), awMat,
      [0, doorH + 0.18, zFront + 0.2], [-0.35, 0, 0]);
  }
}

function addCandyCane(parent, i, x, z, scale, worldY) {
  const grp = new THREE.Group();
  const tex = caneTexture();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: 0x331111, emissiveIntensity: 0.12 });
  mat.__own = true;
  const shaft = addMesh(grp, cylGeo(0.045, 0.045, 0.55, 10), mat, [0, 0.275, 0]);
  shaft.rotation.z = 0;
  const hook = addMesh(grp, new THREE.TorusGeometry(0.12, 0.045, 8, 14, Math.PI), mat, [0.12, 0.55, 0]);
  hook.rotation.z = Math.PI; // open downward, hook curls over the top
  grp.position.set(x, worldY, z);
  grp.scale.setScalar(scale);
  parent.add(grp);
}

function makeChimney(house, parent, profile, decor, smokeList, phase) {
  const sideX = profile.halfW * 0.45;
  const roofY = profile.pts[1] ? profile.pts[1].y : house.h + profile.rh;
  // roof surface height at sideX for the front gable
  const t = Math.min(1, Math.abs(sideX) / profile.halfW);
  const surfaceY = house.h + profile.rh * (1 - t);
  const ch = 0.5;
  const z = -house.d * 0.12;
  const brickMat = stdMat(C.wallDark, { roughness: 0.95 });
  brickMat.__own = true;
  addMesh(parent, boxGeo(0.26, ch, 0.26), brickMat, [sideX, surfaceY + ch / 2 - 0.08, z]);
  const capMat = stdMat(C.snow, { roughness: 0.8 });
  capMat.__own = true;
  addMesh(parent, boxGeo(0.32, 0.08, 0.32), capMat, [sideX, surfaceY + ch - 0.04, z]);

  // smoke puffs (animated in updateVillage)
  const puffMat = new THREE.MeshBasicMaterial({ color: 0xdfe6ef, transparent: true, opacity: 0.0, depthWrite: false });
  puffMat.__own = true;
  for (let k = 0; k < 3; k++) {
    const puff = addMesh(decor, sphereGeo(0.1, 8), puffMat.clone(), [sideX, surfaceY + ch, z]);
    puff.material.__own = true;
    smokeList.push({ mesh: puff, offset: k / 3, phase });
  }
}

function addFinial(house, parent, profile, zFront) {
  const topY = house.h + profile.rh;
  const poleMat = stdMat(0x8a6a3a, { roughness: 0.6, metalness: 0.2 });
  poleMat.__own = true;
  addMesh(parent, cylGeo(0.02, 0.02, 0.22, 6), poleMat, [0, topY + 0.11, zFront - 0.02]);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdd6e, emissive: C.amber, emissiveIntensity: 0.0, roughness: 0.4,
  });
  starMat.__own = true;
  const star = addMesh(parent, new THREE.OctahedronGeometry(0.1, 0), starMat, [0, topY + 0.26, zFront - 0.02]);
  return starMat;
}

function buildDecor(house, group, decor, i, profile, zFront, variant, rng) {
  const gumColors = [0xe8574b, 0x5cb85c, 0xf2a33c, 0xf0dd5a, 0xe77fb0, 0x8fd0e8, 0xb57bd6];
  const gumN = 4 + Math.floor(rng() * 3);
  const shift = Math.floor(rng() * gumColors.length);
  const gumMatCache = new Map();
  const gumMat = (c) => {
    if (!gumMatCache.has(c)) {
      const m = stdMat(c, { roughness: 0.45, emissive: c, emissiveIntensity: 0.28 });
      m.__own = true;
      gumMatCache.set(c, m);
    }
    return gumMatCache.get(c);
  };
  // gumdrop row along the front eave line
  const ex0 = -profile.halfW + 0.14;
  const ex1 = profile.halfW - 0.14;
  for (let k = 0; k < gumN; k++) {
    const x = ex0 + ((ex1 - ex0) * k) / Math.max(1, gumN - 1) + (rng() - 0.5) * 0.06;
    const g = addMesh(decor, sphereGeo(0.062, 10), gumMat(gumColors[(k + shift) % gumColors.length]),
      [x, house.h + 0.02, zFront + 0.03], null, [1, 0.85, 1]);
    g.castShadow = false;
  }
  // a couple of gumdrops in the snow at the front
  const snowCandy = 2 + Math.floor(rng() * 2);
  for (let k = 0; k < snowCandy; k++) {
    const x = -house.w * 0.4 + (house.w * 0.8 * (k + 0.5)) / snowCandy + (rng() - 0.5) * 0.2;
    addMesh(decor, sphereGeo(0.07, 10), gumMat(gumColors[(k + shift + 3) % gumColors.length]),
      [x, 0.07, house.d * 0.5 + 0.35], null, [1, 0.85, 1]);
  }
  // candy canes flanking the door
  if (rng() < 0.85) {
    const s = 0.9 + rng() * 0.3;
    addCandyCane(decor, i, -house.w * 0.24, zFront + 0.06, s, 0.0);
    addCandyCane(decor, i, house.w * 0.24, zFront + 0.06, s, 0.0);
  }

  const smoke = [];
  makeChimney(house, group, profile, decor, smoke, rng() * Math.PI * 2);

  // round attic window for the gambrel manor
  let atticMat = null;
  if (variant === 2) {
    const ay = house.h + profile.rh * 0.48;
    const gableZ = zFront - 0.02;
    atticMat = houseStates[i].windowMat;
    addMesh(group, new THREE.TorusGeometry(0.16, 0.035, 8, 18), stdMat(C.icing, { roughness: 0.7 }),
      [0, ay, gableZ + 0.02]);
    addMesh(group, new THREE.CircleGeometry(0.16, 18), atticMat, [0, ay, gableZ + 0.01]);
  }

  return { decor, smoke, atticMat };
}

function buildHouse(scene, house, i) {
  const rng = mulberry32(seedFor(house));
  const group = new THREE.Group();
  group.position.set(house.x, 0, house.z);

  const ox = 0.14;
  const oz = 0.12;
  const profile = roofProfile(house, ox);
  const zFront = house.d / 2 + oz;       // front face of roof/gable
  const wallFront = house.d / 2;         // body front face

  // --- fake soft contact shadow on the snow ---
  const shadowMat = new THREE.MeshBasicMaterial({
    map: radialTexture('rgba(8,12,28,0.45)', 'rgba(8,12,28,0)'),
    transparent: true, depthWrite: false, opacity: 0.85,
  });
  shadowMat.__own = true;
  const shadow = addMesh(group, new THREE.CircleGeometry(Math.max(house.w, house.d) * 0.95, 24),
    shadowMat, [0, 0.012, 0.1], [-Math.PI / 2, 0, 0]);
  shadow.renderOrder = 1;

  // --- warm light pool on the snow (visible when lit) ---
  const poolMat = new THREE.MeshBasicMaterial({
    map: radialTexture('rgba(255,176,86,0.8)', 'rgba(255,150,60,0)'),
    transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide,
  });
  poolMat.__own = true;
  const pool = addMesh(group, new THREE.CircleGeometry(Math.max(house.w, house.d) * 1.2, 32),
    poolMat, [0, 0.02, house.d * 0.4], [-Math.PI / 2, 0, 0]);
  pool.renderOrder = 2;

  // --- body ---
  const bodyMat = stdMat(C.wall, { roughness: 0.95, emissive: 0x241309, emissiveIntensity: 0.45 });
  bodyMat.__own = true;
  addMesh(group, boxGeo(house.w, house.h, house.d), bodyMat, [0, house.h / 2, 0]);

  // --- roof slopes (brown core + white snow slab) ---
  const roofMat = stdMat(C.roof, { roughness: 0.9, emissive: 0x160b05, emissiveIntensity: 0.4 });
  roofMat.__own = true;
  const snowMat = stdMat(C.snow, { roughness: 0.85 });
  snowMat.__own = true;
  const D = house.d + 2 * oz;
  const tRoof = 0.15;
  for (let s = 0; s < profile.pts.length - 1; s++) {
    const p0 = profile.pts[s];
    const p1 = profile.pts[s + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const L = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const nx = -dy / L;
    const ny = dx / L;
    const mx = (p0.x + p1.x) / 2;
    const my = (p0.y + p1.y) / 2;
    // snowy roof slab (sits on the profile line)
    addMesh(group, boxGeo(L + 0.02, tRoof, D + 0.04), snowMat,
      [mx + nx * (tRoof / 2), my + ny * (tRoof / 2), 0], [0, 0, ang]);
    // brown soffit under the overhang so it still reads as gingerbread
    addMesh(group, boxGeo(L + 0.02, 0.06, D + 0.05), roofMat,
      [mx - nx * 0.005, my - ny * 0.005, 0], [0, 0, ang]);
  }
  // brown ridge board
  addMesh(group, boxGeo(0.1, 0.09, D + 0.05), roofMat, [0, house.h + profile.rh + 0.05, 0]);

  // eave fascia (gingerbread board under each eave)
  const fasciaMat = stdMat(C.trim, { roughness: 0.85 });
  fasciaMat.__own = true;
  addMesh(group, boxGeo(0.07, 0.1, D), fasciaMat, [-profile.halfW + 0.02, house.h + 0.02, 0]);
  addMesh(group, boxGeo(0.07, 0.1, D), fasciaMat, [profile.halfW - 0.02, house.h + 0.02, 0]);

  // --- front gable face (gingerbread plate) ---
  const shape = new THREE.Shape();
  const pts = profile.pts;
  shape.moveTo(pts[0].x, pts[0].y);
  for (let k = 1; k < pts.length; k++) shape.lineTo(pts[k].x, pts[k].y);
  shape.closePath();
  const gableMat = stdMat(C.wall, { roughness: 0.95, emissive: 0x241309, emissiveIntensity: 0.45 });
  gableMat.__own = true;
  const gableZ = zFront - 0.045; // just behind the snowy roof edge
  addMesh(group, new THREE.ShapeGeometry(shape), gableMat, [0, 0, gableZ]);
  // back gable plate
  addMesh(group, new THREE.ShapeGeometry(shape), gableMat.clone(), [0, 0, -gableZ]).rotation.y = Math.PI;

  // --- icing scallops across the front wall eave seam (high contrast on brown) ---
  const scallopMat = stdMat(C.icing, { roughness: 0.7 });
  scallopMat.__own = true;
  const scallopY = house.h - 0.02;
  const sx0 = -profile.halfW + 0.1;
  const sx1 = profile.halfW - 0.1;
  const scallops = Math.max(6, Math.round((sx1 - sx0) / 0.16));
  for (let k = 0; k <= scallops; k++) {
    const x = sx0 + ((sx1 - sx0) * k) / scallops;
    addMesh(group, sphereGeo(0.05, 9), scallopMat, [x, scallopY, house.d / 2 + 0.02], null, [1, 0.7, 1]);
  }

  // --- icing piped along the gable's sloped edges ---
  for (let s = 0; s < pts.length - 1; s++) {
    const a = pts[s];
    const b = pts[s + 1];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(3, Math.round(L / 0.15));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      addMesh(group, sphereGeo(0.048, 9), scallopMat,
        [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, gableZ + 0.02], null, [1, 0.7, 1]);
    }
  }

  // --- windows (one shared emissive material per house) ---
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x1a1630, emissive: C.amber, emissiveIntensity: 0.0, roughness: 0.35, metalness: 0.05,
  });
  winMat.__own = true;
  houseStates[i] = { windowMat: winMat, glow: 0, phase: rng() * Math.PI * 2 };

  const zWin = wallFront + 0.02;
  if (house.variant === 0) {
    const ww = house.w * 0.2, wh = house.h * 0.2, wy = house.h * 0.62;
    makeWindow(house, group, i, winMat, -house.w * 0.24, wy, ww, wh, zWin, true);
    makeWindow(house, group, i, winMat, house.w * 0.24, wy, ww, wh, zWin, true);
  } else if (house.variant === 1) {
    const ww = house.w * 0.26, wh = house.h * 0.26, wy = house.h * 0.66;
    makeWindow(house, group, i, winMat, 0, wy, ww, wh, zWin, true);
    const ww2 = house.w * 0.16, wh2 = house.h * 0.16, wy2 = house.h * 0.4;
    makeWindow(house, group, i, winMat, -house.w * 0.3, wy2, ww2, wh2, zWin, false);
    makeWindow(house, group, i, winMat, house.w * 0.3, wy2, ww2, wh2, zWin, false);
  } else {
    const ww = house.w * 0.19, wh = house.h * 0.28, wy = house.h * 0.56;
    makeWindow(house, group, i, winMat, -house.w * 0.26, wy, ww, wh, zWin, true);
    makeWindow(house, group, i, winMat, house.w * 0.26, wy, ww, wh, zWin, true);
  }

  // --- decorations group (wreath + candies, shown when lit) ---
  const decor = new THREE.Group();
  group.add(decor);

  // --- door (+ wreath) ---
  makeDoor(house, group, i, wallFront + 0.03, house.variant, decor);

  // --- lit-only decorations (candies, chimney smoke, attic round window) ---
  const built = buildDecor(house, group, decor, i, profile, zFront, house.variant, rng);
  houseStates[i].decor = built.decor;
  houseStates[i].smoke = built.smoke;

  // finial for the tall variant
  if (house.variant === 1) {
    houseStates[i].finialMat = addFinial(house, group, profile, zFront);
  }

  // --- point light (one per house, off until lit) ---
  const light = new THREE.PointLight(0xffb46b, 0, 6.5, 2);
  light.position.set(0, house.h * 0.6, zFront + 0.7);
  group.add(light);
  houseStates[i].light = light;
  houseStates[i].poolMat = poolMat;

  // tag every child mesh for picking
  group.traverse((o) => { o.userData.houseIndex = i; });
  scene.add(group);
  houseGroups.push(group);
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function initVillage(scene, state) {
  // clean up any previous build
  for (const g of houseGroups) {
    scene.remove(g);
    disposeGroup(g);
  }
  houseGroups.length = 0;
  houseStates.length = 0;
  sceneRef = scene;

  state.houses.forEach((house, i) => buildHouse(scene, house, i));
}

export function updateVillage(dt, state) {
  const houses = state.houses;
  const time = state.time || 0;
  for (let i = 0; i < houses.length; i++) {
    const hs = houseStates[i];
    if (!hs) continue;
    const house = houses[i];
    const target = house.lit ? 1 : 0;
    hs.glow += (target - hs.glow) * Math.min(1, dt * 5);

    const g = hs.glow;
    if (hs.windowMat) {
      hs.windowMat.emissiveIntensity = g * (1.5 + Math.sin(time * 2.2 + hs.phase) * 0.12);
    }
    if (hs.light) hs.light.intensity = g * 2.6;
    if (hs.poolMat) hs.poolMat.opacity = g * 0.6;
    if (hs.finialMat) hs.finialMat.emissiveIntensity = g * 1.7;
    if (hs.decor) hs.decor.visible = g > 0.03;

    // chimney smoke drifts up and fades when lit
    if (hs.smoke && g > 0.03) {
      for (const p of hs.smoke) {
        const tt = (time * 0.35 + p.offset + p.phase) % 1;
        const baseY = p.mesh.userData.baseY ?? (p.mesh.userData.baseY = p.mesh.position.y);
        p.mesh.position.y = baseY + tt * 0.9;
        p.mesh.position.x = p.mesh.userData.baseX ?? (p.mesh.userData.baseX = p.mesh.position.x);
        p.mesh.position.x = p.mesh.userData.baseX + Math.sin(tt * 4 + p.phase) * 0.12;
        const sc = 0.5 + tt * 1.4;
        p.mesh.scale.setScalar(sc);
        p.mesh.material.opacity = (1 - tt) * 0.28 * g;
      }
    }
  }
}

const raycaster = new THREE.Raycaster();

export function pickHouse(ndcX, ndcY, camera, state) {
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const hits = raycaster.intersectObjects(houseGroups, true);
  if (!hits.length) return null;
  for (const h of hits) {
    const idx = h.object.userData.houseIndex;
    if (idx !== undefined && state.houses[idx]) {
      return { house: state.houses[idx], point: h.point };
    }
  }
  return null;
}
