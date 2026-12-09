// scene.js — winter night environment in three.js: sky, fog, stars, moon, aurora,
// snowfall, hills, pines, ground, lighting.
// Owner: scene agent (branch `scene`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// scene.js must not import from other game modules (three.js itself is fine).

import * as THREE from 'three';

export function initScene(scene) {
  // Stub mood: dark night lighting so the village reads; the real version
  // owns the full environment (gradient sky dome, stars, aurora shader,
  // snowfall Points, hills, pines, ground detail, fog).
  scene.background = new THREE.Color(0x0a1026);
  scene.fog = new THREE.Fog(0x0a1026, 18, 60);

  scene.add(new THREE.AmbientLight(0x28324d, 1.4));
  const moonlight = new THREE.DirectionalLight(0x8fa3c8, 1.6);
  moonlight.position.set(-6, 10, 6);
  scene.add(moonlight);

  // snowy ground
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(24, 48),
    new THREE.MeshStandardMaterial({ color: 0xcfdcec, roughness: 0.95 })
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // stub moon
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(1.2, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xf5f2e3 })
  );
  moon.position.set(-9, 10, -24);
  scene.add(moon);
}

export function updateScene(dt, state) {
  // stub: star twinkle, aurora uniforms (intensity follows state.progress),
  // snowfall movement and everything else the real environment animates
}
