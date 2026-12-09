// village.js — gingerbread houses and decorations in three.js.
// Owner: village agent (branch `village`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// village.js must not import from other game modules (three.js itself is fine).

import * as THREE from 'three';

// Six houses on the ground plane (y=0), spread across the village band
// x ∈ [-6, 6], z ∈ [-1, 2.5]. w/d = footprint, h = body height (roof adds more).
export const VILLAGE = [
  { x: -5.4, z: 0.8, w: 1.9, h: 2.0, d: 1.6, variant: 0 },
  { x: -3.2, z: 1.9, w: 1.6, h: 1.7, d: 1.4, variant: 1 },
  { x: -0.8, z: -0.4, w: 2.2, h: 2.4, d: 1.8, variant: 2 },
  { x: 1.8, z: 1.5, w: 1.8, h: 1.9, d: 1.5, variant: 0 },
  { x: 3.9, z: 0.1, w: 2.0, h: 2.2, d: 1.6, variant: 1 },
  { x: 5.8, z: 1.8, w: 1.5, h: 1.6, d: 1.3, variant: 2 },
];

const houseGroups = [];
const windowMats = [];

export function initVillage(scene, state) {
  houseGroups.length = 0;
  windowMats.length = 0;
  state.houses.forEach((house, i) => {
    const g = new THREE.Group();
    g.position.set(house.x, 0, house.z);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(house.w, house.h, house.d),
      new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.9 })
    );
    body.position.y = house.h / 2;
    g.add(body);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(house.w, house.d) * 0.78, house.h * 0.6, 4),
      new THREE.MeshStandardMaterial({ color: 0x6e3a22, roughness: 0.9 })
    );
    roof.position.y = house.h + (house.h * 0.6) / 2;
    roof.rotation.y = Math.PI / 4;
    g.add(roof);

    // window material reacts to `lit` in updateVillage
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x2a1c12,
      emissive: 0xffb14d,
      emissiveIntensity: 0,
    });
    windowMats[i] = winMat;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.06), winMat);
    win.position.set(-house.w * 0.22, house.h * 0.55, house.d / 2 + 0.01);
    g.add(win);

    g.traverse((m) => { m.userData.houseIndex = i; });
    scene.add(g);
    houseGroups.push(g);
  });
}

export function updateVillage(dt, state) {
  // stub: sync lit visuals each frame; the real version adds smoke, glow pulse,
  // decoration shimmer and whatever else makes lit houses feel warm
  state.houses.forEach((house, i) => {
    const mat = windowMats[i];
    if (mat) mat.emissiveIntensity = house.lit ? 1.8 : 0;
  });
}

const raycaster = new THREE.Raycaster();

export function pickHouse(ndcX, ndcY, camera, state) {
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const hits = raycaster.intersectObjects(houseGroups, true);
  if (!hits.length) return null;
  const idx = hits[0].object.userData.houseIndex;
  if (idx === undefined || !state.houses[idx]) return null;
  return { house: state.houses[idx], point: hits[0].point };
}
