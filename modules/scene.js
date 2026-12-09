// scene.js — winter night atmosphere: sky, aurora, stars, moon, snowfall, hills, pines, ground.
// Owner: scene agent (branch `scene`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// scene.js must not import from other game modules.

let W = 1280, H = 720;

export function initScene(width, height) {
  W = width;
  H = height;
}

export function updateScene(dt, state) {
  // stub: animations (snowfall, twinkle, aurora drift) land here
}

export function renderSky(ctx, state) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a0f26');
  g.addColorStop(1, '#1b2a4a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

export function renderAurora(ctx, state) {
  // stub: aurora whose intensity scales with state.progress (0..1)
}

export function renderCelestial(ctx, state) {
  // stub: a handful of static stars and a plain moon
  ctx.fillStyle = '#e8f0ff';
  [[120, 80], [300, 140], [520, 60], [760, 110], [980, 70], [1180, 150],
   [200, 220], [900, 210], [640, 40], [80, 260]].forEach(([x, y]) => {
    ctx.fillRect(x, y, 2, 2);
  });
  ctx.beginPath();
  ctx.arc(1060, 120, 36, 0, Math.PI * 2);
  ctx.fillStyle = '#f5f2e3';
  ctx.fill();
}

export function renderBackdrop(ctx, state) {
  // stub: flat snowy ground; the real version needs hills, pines and depth
  ctx.fillStyle = '#dfe8f5';
  ctx.fillRect(0, 600, W, H - 600);
}

export function renderForeground(ctx, state) {
  // stub: foreground snowfall overlay (rendered in front of the houses)
}
