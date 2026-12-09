// village.js — gingerbread houses, decorations and hit-testing.
// Owner: village agent (branch `village`). Export signatures are fixed (see ARCHITECTURE.md).
// This is a runnable stub — replace the bodies, keep the exports and their meaning.
// village.js must not import from other game modules.

// Six houses spread across the 1280x720 scene; y is the top of the house body,
// houses stand on the snow around y=600-620.
export const VILLAGE = [
  { x: 90,   y: 430, w: 160, h: 180, variant: 0 },
  { x: 300,  y: 470, w: 140, h: 150, variant: 1 },
  { x: 500,  y: 410, w: 180, h: 200, variant: 2 },
  { x: 730,  y: 460, w: 150, h: 160, variant: 0 },
  { x: 940,  y: 430, w: 170, h: 190, variant: 1 },
  { x: 1140, y: 480, w: 130, h: 140, variant: 2 },
];

export function renderVillage(ctx, state) {
  for (const house of state.houses) {
    const { x, y, w, h, lit } = house;
    // body
    ctx.fillStyle = '#8a5a33';
    ctx.fillRect(x, y, w, h);
    // roof
    ctx.beginPath();
    ctx.moveTo(x - 14, y);
    ctx.lineTo(x + w / 2, y - h * 0.42);
    ctx.lineTo(x + w + 14, y);
    ctx.closePath();
    ctx.fillStyle = lit ? '#b8472e' : '#6e3a22';
    ctx.fill();
    // windows
    ctx.fillStyle = lit ? '#ffd98a' : '#2a1c12';
    ctx.fillRect(x + w * 0.18, y + h * 0.3, w * 0.2, h * 0.22);
    ctx.fillRect(x + w * 0.62, y + h * 0.3, w * 0.2, h * 0.22);
  }
}

export function houseAt(px, py, state) {
  for (const house of state.houses) {
    const roofTop = house.y - house.h * 0.42;
    if (px >= house.x - 14 && px <= house.x + house.w + 14 &&
        py >= roofTop && py <= house.y + house.h) {
      return house;
    }
  }
  return null;
}
